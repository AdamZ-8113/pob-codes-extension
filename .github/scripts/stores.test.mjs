import test from 'node:test';
import assert from 'node:assert/strict';
import { chrome, firefox } from './stores.mjs';

const version = '1.5.0';
const zip = Buffer.from('extension');
const source = Buffer.from('source');
const notes = 'Release notes';
const uuid = '11111111-2222-3333-4444-555555555555';
const revision = crxVersion => ({ state: 'PUBLISHED', distributionChannels: [{ crxVersion }] });
const status = { publishedItemRevisionStatus: revision('1.4.0') };
const listed = { results: [{ version: '1.4.0', file: { status: 'public' } }] };
const valid = { processed: true, valid: true, channel: 'listed', version };
const runChrome = api => chrome(api, 'publisher', 'submit', version, zip);
const runFirefox = api => firefox(api, 'submit', version, zip, source, notes);

function mock(...responses) {
	const calls = [];
	const api = async (path, method = 'GET', body) => {
		calls.push({ path, method, body });
		assert.ok(responses.length, 'Unexpected store call');
		return responses.shift();
	};
	return { api, calls };
}

test('status makes no writes and existing versions block uploads', async () => {
	const c = mock(status, { ...status, submittedItemRevisionStatus: revision(version) });
	const f = mock(listed, { results: [{ version }] });
	await chrome(c.api, 'publisher', 'status', version);
	await firefox(f.api, 'status', version);
	await assert.rejects(runChrome(c.api), /already exists/);
	await assert.rejects(runFirefox(f.api), /already exists/);
	assert.ok([...c.calls, ...f.calls].every(call => call.method === 'GET'));
});

test('Chrome polls asynchronous uploads before requesting publication', async () => {
	const { api, calls } = mock(status, { uploadState: 'IN_PROGRESS' },
		{ lastAsyncUploadState: 'SUCCEEDED' }, { state: 'PENDING_REVIEW' });
	await runChrome(api);
	const item = '/v2/publishers/publisher/items/jkcchjcpcldfhjfacjnggiicpjjpccpe';
	assert.deepEqual(calls.map(c => c.path), [item + ':fetchStatus', '/upload' + item + ':upload',
		item + ':fetchStatus', item + ':publish']);
	assert.equal(calls[1].body, zip);
	assert.deepEqual(calls[3].body, { publishType: 'DEFAULT_PUBLISH' });
});

test('Chrome never publishes a failed upload or an unexpected version', async () => {
	for (const upload of [{ uploadState: 'FAILED', crxVersion: version },
		{ uploadState: 'SUCCEEDED', crxVersion: '1.6.0' }]) {
		const { api, calls } = mock(status, upload);
		await assert.rejects(runChrome(api));
		assert.equal(calls.length, 2);
	}
});

test('Firefox sends the tested package, source, and then translated notes', async () => {
	const { api, calls } = mock(listed, { uuid }, valid, valid, {});
	await runFirefox(api);
	assert.deepEqual(calls.map(c => c.method), ['GET', 'POST', 'GET', 'POST', 'PATCH']);
	assert.equal(calls[1].body.get('channel'), 'listed');
	assert.equal(await calls[1].body.get('upload').text(), 'extension');
	assert.equal(calls[2].path, '/addons/upload/' + uuid + '/?full_check=true&addon=3165733');
	assert.equal(calls[3].body.get('upload'), uuid);
	assert.equal(await calls[3].body.get('source').text(), 'source');
	assert.equal(calls[3].path, '/addons/addon/open-build@pob.codes/versions/');
	assert.equal(calls[4].body.release_notes['en-US'], notes);
	assert.ok(calls[4].body.approval_notes);
});

test('Firefox never submits an invalid, reused, mismatched or unlisted upload', async () => {
	for (const bad of [{ valid: false }, { channel: 'unlisted' }, { submitted: true }, { version: '1.4.0' }]) {
		const { api, calls } = mock(listed, { uuid }, { ...valid, ...bad });
		await assert.rejects(runFirefox(api), /did not validate/);
		assert.equal(calls.length, 3);
	}
});
