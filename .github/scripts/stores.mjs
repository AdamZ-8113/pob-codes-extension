// Only called by the manually dispatched store jobs. No third-party dependencies.
import { createHmac, randomUUID } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const chromeId = 'jkcchjcpcldfhjfacjnggiicpjjpccpe';
const amoId = 'open-build@pob.codes';
const amoListing = 3165733;
const versionPattern = /^\d+\.\d+\.\d+$/;

function check(ok, message) {
	if (!ok) throw Error(message);
}

function required(key) {
	check(process.env[key]?.trim(), 'Configure ' + key + ' in the store environment.');
	return process.env[key].trim();
}

function report(message) {
	console.log(message);
	if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, message + '\n\n');
}

function newer(version, previous) {
	check(versionPattern.test(previous), 'Unknown store version format. Check the listing.');
	const old = previous.split('.').map(Number);
	const change = version.split('.').map((x, i) => Number(x) - old[i]).find(x => x !== 0);
	check(change > 0, 'Version ' + previous + ' already exists or is newer. Nothing uploaded.');
}

// Only send credentials to fixed store origins. No retries on writes, redirects
// or API response bodies in public logs.
function client(base, auth) {
	return async (path, method = 'GET', body) => {
		const headers = { Authorization: auth() };
		if (body && !(body instanceof FormData)) {
			if (Buffer.isBuffer(body)) headers['Content-Type'] = 'application/zip';
			else {
				headers['Content-Type'] = 'application/json';
				body = JSON.stringify(body);
			}
		}
		const response = await fetch(base + path, {
			method, headers, body, redirect: 'error', signal: AbortSignal.timeout(60000)
		});
		check(response.ok, method + ' ' + path + ' returned HTTP ' + response.status + '. Check the store dashboard.');
		return response.json();
	};
}

function amoAuth() {
	const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
	const iat = Math.floor(Date.now() / 1000);
	const claims = { iss: required('AMO_JWT_ISSUER'), jti: randomUUID(), iat, exp: iat + 180 };
	const token = encode({ alg: 'HS256', typ: 'JWT' }) + '.' + encode(claims);
	const signature = createHmac('sha256', required('AMO_JWT_SECRET')).update(token).digest('base64url');
	return 'JWT ' + token + '.' + signature;
}

async function poll(read) {
	for (let attempt = 0; attempt < 60; attempt++) {
		const result = await read();
		if (result) return result;
		await sleep(5000);
	}
	throw Error('Upload still processing. Check the store before retrying.');
}

export async function chrome(api, publisher, mode, version, zip) {
	check(/^[\w-]+$/.test(publisher), 'Invalid publisher ID.');
	const item = '/v2/publishers/' + publisher + '/items/' + chromeId;
	const status = () => api(item + ':fetchStatus');
	const current = await status();
	const published = current.publishedItemRevisionStatus;
	const submitted = current.submittedItemRevisionStatus;
	check(published || submitted, 'No Chrome listing or pending submission returned.');
	for (const revision of [published, submitted]) {
		if (!revision) continue;
		const versions = revision.distributionChannels?.map(channel => channel.crxVersion) ?? [];
		report('Chrome ' + revision.state + ' ' + versions.join(', '));
		if (mode === 'submit') {
			check(versions.length, 'Missing Chrome version. Inspect the dashboard.');
			for (const previous of versions) newer(version, previous);
		}
	}
	if (mode === 'status') return;
	check(mode === 'submit' && published && (!submitted || submitted.state === 'REJECTED'),
		'Expected a published item with no outstanding submission.');
	check(current.lastAsyncUploadState !== 'IN_PROGRESS', 'Another Chrome upload is running.');
	const upload = await api('/upload' + item + ':upload', 'POST', zip);
	let state = upload.uploadState;
	if (state === 'IN_PROGRESS') {
		state = await poll(async () => {
			const value = (await status()).lastAsyncUploadState;
			return value === 'IN_PROGRESS' ? null : value;
		});
	} else check(upload.crxVersion === version, 'Chrome did not confirm the expected version.');
	check(state === 'SUCCEEDED', 'Chrome upload failed. No publish request sent.');
	const result = await api(item + ':publish', 'POST', { publishType: 'DEFAULT_PUBLISH' });
	check(['PENDING_REVIEW', 'PUBLISHED', 'STAGED'].includes(result.state), 'Check Chrome submission status.');
	report('Chrome ' + version + ' ' + result.state);
}

export async function firefox(api, mode, version, zip, source, notes) {
	const versions = '/addons/addon/' + amoId + '/versions/';
	const list = await api(versions + '?filter=all_without_unlisted&page_size=25');
	check(list.results?.length, 'Could not verify the existing listed extension.');
	for (const item of list.results) {
		if (item === list.results[0] || item.version === version || item.file?.status === 'awaiting_review') {
			report('Firefox ' + item.version + ' ' + item.file?.status);
		}
		if (mode === 'submit') newer(version, item.version);
	}
	if (mode === 'status') return;
	check(!list.results.some(item => item.file?.status === 'awaiting_review'), 'Firefox has a pending review.');
	check(mode === 'submit' && notes.trim() && source.length, 'Missing source, notes or submit instruction.');
	const archive = bytes => new Blob([bytes], { type: 'application/zip' });
	const form = new FormData();
	form.set('channel', 'listed');
	form.set('upload', archive(zip), 'PoB-Codes-Firefox-' + version + '.zip');
	const { uuid } = await api('/addons/upload/', 'POST', form);
	check(/^[a-f0-9-]{32,36}$/i.test(uuid), 'Missing AMO upload ID.');
	const upload = await poll(async () => {
		// Without the existing listing AMO checks for a new add-on and rejects our own ID.
		const result = await api('/addons/upload/' + uuid + '/?full_check=true&addon=' + amoListing);
		return result.processed && result;
	});
	if (!upload.valid) {
		const codes = (upload.validation?.messages ?? [])
			.filter(m => m.type === 'error' || m.id?.[0] === 'submission')
			.map(m => Array.isArray(m.id) ? m.id.join('.') : m.id)
			.filter(id => typeof id === 'string' && /^[a-zA-Z0-9_.-]{1,100}$/.test(id));
		if (codes.length) report('AMO validation codes: ' + codes.slice(0, 10).join(', '));
	}
	check(upload.valid && !upload.submitted && upload.channel === 'listed' && upload.version === version,
		'AMO did not validate the expected listed version. No version created.');
	const create = new FormData();
	create.set('upload', uuid);
	create.set('source', archive(source), 'PoB-Codes-Firefox-Source-' + version + '.zip');
	const created = await api(versions, 'POST', create);
	check(created.version === version && created.channel === 'listed', 'Check the created version on AMO.');
	report('Firefox ' + version + ' submitted with source. ' + created.file?.status);
	// AMO accepts the source as multipart and translated release notes as JSON.
	await api(versions + version + '/', 'PATCH', {
		release_notes: { 'en-US': notes.trim() },
		approval_notes: 'Run python package.py --test in the source archive. See CONTRIBUTING.md for the build tools and instructions. No network access is needed.'
	});
	report('Firefox release and reviewer notes saved.');
}

async function main() {
	const [store] = process.argv.slice(2);
	const mode = required('MODE');
	const version = required('VERSION');
	check(['submit', 'status'].includes(mode) && versionPattern.test(version), 'Invalid action or version.');
	check(process.env.GITHUB_EVENT_NAME === 'workflow_dispatch' && process.env.GITHUB_REF === 'refs/heads/main'
		&& process.env.GITHUB_REPOSITORY_ID === '1495683121', 'Only manual runs from the original main branch.');
	const read = target => mode === 'submit' ? readFileSync('dist/PoB-Codes-' + target + '-' + version + '.zip') : null;
	if (store === 'chrome') {
		const api = client('https://chromewebstore.googleapis.com', () => 'Bearer ' + required('CWS_ACCESS_TOKEN'));
		return chrome(api, required('CWS_PUBLISHER_ID'), mode, version, read('Chrome'));
	}
	check(store === 'firefox', 'Unknown store.');
	const api = client('https://addons.mozilla.org/api/v5', amoAuth);
	return firefox(api, mode, version, read('Firefox'), read('Firefox-Source'),
		mode === 'submit' ? readFileSync('releases/' + version + '.md', 'utf8') : null);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	main().catch(error => {
		console.error(error.message);
		process.exitCode = 1;
	});
}
