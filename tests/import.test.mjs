// Run against the extracted package with python package.py --test.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { deflateSync, inflateSync } from 'node:zlib';

const read = file => readFileSync(file, 'utf8');
const manifest = JSON.parse(read('manifest.json'));
const encode = xml => deflateSync(xml).toString('base64url');
const code = encode('<PathOfBuilding2><Build level="83"/></PathOfBuilding2>');
const quietPage = { scripts: [], querySelector: () => null, querySelectorAll: () => [] };

async function extract(url, document, planner) {
	const context = vm.createContext({
		document: { ...quietPage, ...document }, location: new URL(url),
		AbortSignal, Blob, CompressionStream, DecompressionStream, Response, TextDecoder,
		URLSearchParams, atob, btoa, structuredClone,
		// No network or browser profile is available to these fixtures.
		fetch() { throw Error('Unexpected network request'); }
	});
	if (planner) vm.runInContext(read(planner), context);
	return vm.runInContext(read('source.js'), context);
}

async function convert(url, text, file) {
	const result = await extract(url, { scripts: [{ text }] }, file);
	assert.equal(result.error, undefined);
	return inflateSync(Buffer.from(result.payload, 'base64url')).toString();
}

test('manifest scripts and local assets are present', () => {
	const background = manifest.background.scripts || [manifest.background.service_worker, 'preferences.js', 'button.js', 'background.js'];
	const scripts = [...background, ...manifest.content_scripts.flatMap(s => s.js),
		'options.js', 'source.js', 'planner.js', 'maxroll.js'];
	for (const file of scripts) new vm.Script(read(file), { filename: file });
	for (const file of [manifest.options_ui.page, ...Object.values(manifest.icons), 'options.css', 'PoB-LICENSE.txt']) {
		assert.ok(read(file).length);
	}
});

for (const url of ['https://poe.ninja/poe2/builds/league/character/example/test', 'https://pobb.in/example']) {
	test(new URL(url).hostname + ' imports the displayed code without a second request', async () => {
		const result = await extract(url, { querySelectorAll: () => [{ value: code }] });
		assert.equal(result.payload, code);
		assert.equal(result.page, url);
	});
}

test('rejects compressed text that is not a build', async () => {
	const value = encode('<Example>This is just a sample document</Example>');
	const result = await extract('https://pobb.in/example', { querySelectorAll: () => [{ value }] });
	assert.match(result.error, /does not contain a Path of Building build/);
	assert.equal(result.payload, undefined);
});

test('Mobalytics uses the selected variant and keeps both trees', async () => {
	const doc = {
		tags: { data: [{ groupSlug: 'class', name: 'Mercenary' }] }, content: [],
		data: { name: 'Test Guide', buildVariants: { values: ['a', 'b'].map(id => ({
			id, passiveTree: { mainTree: { selectedSlugs: ['node-59915'] } }
		})) } }
	};
	const data = [{ game: { documents: { userGeneratedDocumentBySlug: { data: doc } } } }];
	const queries = [{ queryKey: ['example'], state: { data } }];
	const text = 'window.__PRELOADED_STATE__=' + JSON.stringify({ poe2State: { apollo: { graphqlV2: { queries } } } });
	const xml = await convert('https://mobalytics.gg/poe-2/builds/example?tab=activeVariantId,b', text, 'planner.js');
	assert.match(xml, /<Tree activeSpec="2">/);
	assert.equal(xml.match(/<Spec /g).length, 2);
	assert.match(xml, /nodes="50986,59915"/);
});

test('Maxroll converts a planner without a PoB export, including an item stat', async () => {
	const profile = {
		name: 'Test', class: 'StrDexFour', level: 80,
		passives: { variants: [{ history: [59915] }] },
		equipment: { variants: [{ items: { Amulet: 'item1' } }] }
	};
	const item1 = { base: 'Metadata/Items/Amulets/FourAmulet1', stats: { explicit: { base_maximum_life: 42 } } };
	const planner = { id: 'example', name: 'Test', data: { profiles: [profile], items: { item1 } } };
	const loaderData = { 'poe2-planner-by-id': { profile: planner } };
	const text = 'window.__remixContext = ' + JSON.stringify({ state: { loaderData } });
	const xml = await convert('https://maxroll.gg/poe2/planner/example', text, 'maxroll.js');
	assert.match(xml, /level="80"/);
	assert.match(xml, /Crimson Amulet/);
	assert.match(xml, /\+42 to maximum Life/);
});

test('Solved Exile reads the current export and leaves an expanded share menu open', async () => {
	const expanded = { getAttribute: () => 'true' };
	const document = {
		createElement: () => ({ remove() {} }),
		querySelector(selector) {
			if (selector.includes('build-export-code')) return { value: code };
			if (selector.includes('share-popover') || selector.includes('desk-share-button')) return expanded;
			return null;
		}
	};
	const result = await extract('https://app.solvedexile.com/poe2', document);
	assert.equal(result.payload, code);
});

test('the destination posts the code once and navigates directly to the returned build', async () => {
	const calls = [];
	const location = { hash: '#pob-import-' + crypto.randomUUID(), replace(url) { calls.push(url); } };
	const context = {
		location, AbortSignal, browser: { runtime: { sendMessage: async () => code } },
		document: { documentElement: { style: {} } }, window: { stop() {} }, history: { replaceState() {} },
		async fetch(url, options) {
			calls.push([url, options.method, options.body, options.credentials]);
			return Response.json({ id: 'example' });
		}
	};
	await vm.runInNewContext(read('destination.js'), context);
	assert.deepEqual(calls, [['https://api.pob.codes/pob', 'POST', code, 'omit'], 'https://pob.codes/b/example']);
});

test('browser action opens a new tab and hands the export to that tab once', async () => {
	const tab = { id: 7, index: 1, windowId: 2, active: true, url: 'https://pobb.in/example' };
	const listeners = [];
	const event = { addListener() {} };
	let click, destination;
	const action = { onClicked: { addListener(fn) { click = fn; } } };
	const browser = {
		runtime: {
			getManifest: () => manifest, getURL: path => path, onInstalled: event, onStartup: event,
			onMessage: { addListener(fn) { listeners.push(fn); } }
		},
		storage: { local: { onChanged: event, get: async defaults => defaults } },
		tabs: {
			onUpdated: event, get: async () => tab,
			create: async options => (destination = { ...options, id: 8 })
		},
		scripting: { executeScript: async () => [{ result: { page: tab.url, payload: code } }] },
		...(manifest.page_action ? { pageAction: action } : { action })
	};
	const context = vm.createContext({
		browser, crypto, URL, setTimeout() {}, fetch: async file => new Response(read(file)),
		importScripts: (...files) => files.forEach(file => vm.runInContext(read(file), context))
	});
	context.importScripts(...(manifest.background.scripts || [manifest.background.service_worker]));
	await click(tab, manifest.page_action ? { button: 0, modifiers: ['Ctrl'] } : undefined);
	assert.equal(destination.active, !manifest.page_action);
	assert.equal(destination.openerTabId, tab.id);
	assert.match(destination.url, /^https:\/\/pob\.codes\/#pob-import-[a-f0-9-]{36}$/);
	const request = { type: 'take-build', key: new URL(destination.url).hash.slice(1) };
	const take = id => new Promise(resolve => {
		const sender = { frameId: 0, tab: { id }, url: destination.url };
		if (!listeners.some(fn => fn(request, sender, resolve) === true)) resolve(null);
	});
	assert.equal(await take(destination.id), code);
	assert.equal(await take(destination.id), null);
});
