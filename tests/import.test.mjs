// Run against the extracted package with python package.py --test.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { deflateSync, inflateSync } from 'node:zlib';

const read = file => readFileSync(file, 'utf8');
const manifest = JSON.parse(read('manifest.json'));
const localPackage = manifest.name.endsWith('(Local)');
const home = localPackage ? 'http://localhost:3000/' : 'https://pob.codes/';
const encode = xml => deflateSync(xml).toString('base64url');
const code = encode('<PathOfBuilding2><Build level="83"/></PathOfBuilding2>');
const quietPage = { scripts: [], querySelector: () => null, querySelectorAll: () => [] };

async function extract(url, document, planner, request, overrides = {}) {
	const context = vm.createContext({
		document: { ...quietPage, ...document }, location: new URL(url),
		AbortSignal, Blob, CompressionStream, DecompressionStream, Response, TextDecoder, TextEncoder,
		URLSearchParams, atob, btoa, structuredClone,
		// No network or browser profile is available to these fixtures.
		fetch() { throw Error('Unexpected network request'); },
		...overrides
	});
	if (planner) vm.runInContext(read(planner), context);
	if (request) return context.pobCodesPlanner(context.location.pathname, request);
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

test('Mobalytics PoE1 hands the matching author link to the destination', async () => {
	const link = 'https://pobb.in/Ba_RuRYb0Y_f';
	const slug = 'pohx-righteous-fire-chieftain';
	const data = [{ game: { documents: { userGeneratedDocumentBySlug: { data: { data: { pobCode: link } } } } } }];
	const queries = [{ queryKey: ['builds', slug], state: { data } }];
	const text = 'window.__PRELOADED_STATE__=' + JSON.stringify({ poeState: { apollo: { graphqlV2: { queries } } } });
	const result = await extract('https://mobalytics.gg/poe/builds/' + slug, { scripts: [{ text }] });
	assert.equal(result.payload, link);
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
	assert.equal(xml.match(/guideSource="mobalytics" plannerLevel="\d+" guideAscendancy="None"/g).length, 2);
	assert.equal(xml.match(/<Spec /g).length, 2);
	assert.match(xml, /nodes="50986,59915"/);
	const url = 'https://mobalytics.gg/poe-2/builds/example';
	const embedded = { scripts: [{ text }] };
	const local = await extract(url, embedded, 'planner.js', { variant: 'b' });
	assert.equal(inflateSync(Buffer.from(local, 'base64url')).toString(), xml);
	const profileUrl = 'https://mobalytics.gg/poe-2/profile/creator/builds/example';
	const profile = await extract(profileUrl + '?tab=activeVariantId,b', embedded, 'planner.js');
	assert.equal(profile.payload, await extract(profileUrl, embedded, 'planner.js', { variant: 'b' }));
	assert.match((await extract(url + '?tab=activeVariantId,missing', embedded, 'planner.js')).error, /variant is unavailable/);
	await assert.rejects(extract(url, embedded, 'planner.js', { variant: 'missing' }), /variant is unavailable/);
	await assert.rejects(extract(url, quietPage, 'planner.js', {}), /requested guide/);
});

test('Mobalytics preserves authored notes across linked variants and selects a supported attack', async () => {
	const docText = (...children) => ({ value: { root: { type: 'root', children: [{ type: 'paragraph', children }] } } });
	const text = value => ({ type: 'text', text: value });
	const variants = ['a', 'b'].map((id, index) => ({ id, title: 'Stage ' + (index + 1),
		description: docText(text('Tips for ' + id)), childrenIds: ['gear-' + id] }));
	const doc = {
		tags: { data: [{ groupSlug: 'class', name: 'Mercenary' }] },
		content: [
			{ id: 'overview', data: { title: 'Overview', simplifiedContent: docText(text('Use <this> & '),
				{ type: 'static-data-widget', label: 'Ice Shot', icon: 'unused' },
				{ type: 'link', url: 'https://example.com/tips', children: [text(' tips')] }) } },
			{ id: 'switch', data: { childrenVariants: variants } },
			...variants.map(v => ({ id: 'gear-' + v.id, data: { title: 'Gear', descriptionPoeEquipment: docText(text('Ring ' + v.id)) } })),
			{ id: 'old', data: { simplifiedContent: docText(text('unused')) } },
			{ id: 'comments', data: { payload: { text: 'unused' } } },
		],
		data: { name: 'Guide', childrenIds: ['overview', 'switch', 'comments'], buildVariants: {
			values: variants.map(({ id }) => ({ id, skillGems: { gems: [
				{ activeSkill: { name: 'War Banner' } },
				{ activeSkill: { name: 'Glacial Lance' }, subSkills: [{ name: 'Cold Attunement' }] }
			] }, equipment: { mainHand: { set2: { commonItem: { name: 'Seaglass Spear', itemClassSlug: 'spear' } } } } }))
		} }
	};
	const data = [{ game: { documents: { userGeneratedDocumentBySlug: { data: doc } } } }];
	const queries = [{ queryKey: ['example'], state: { data } }];
	const script = () => 'window.__PRELOADED_STATE__=' + JSON.stringify({ poe2State: { apollo: { graphqlV2: { queries } } } });
	const url = 'https://mobalytics.gg/poe-2/builds/example';
	const xml = await convert(url, script(), 'planner.js');
	assert.match(xml, /Use &lt;this&gt; &amp; Ice Shot tips \(https:\/\/example.com\/tips\)/);
	assert.match(xml, /Stage 1\nTips for a\n\nStage 1 - Gear\nRing a/);
	assert.match(xml, /Stage 2\nTips for b\n\nStage 2 - Gear\nRing b/);
	assert.doesNotMatch(xml, /unused/);
	assert.match(xml, /<ItemSet id="1" title="Stage 1" weaponSet="2">/);
	assert.ok(xml.indexOf('Glacial Lance') < xml.indexOf('War Banner'));
	doc.content[0].data.simplifiedContent = docText(text('界'.repeat(50000)));
	const long = await convert(url, script(), 'planner.js');
	assert.match(long, /Notes shortened/);
	assert.doesNotMatch(long, /\uFFFD/);
	assert.ok(Buffer.byteLength(long) < 110 * 1024);
});

test('Mobalytics keeps the stage title on the set and the item base on unnamed rare gear', async () => {
	const boots = { commonItem: { name: 'Iron Greaves', stats: [{ name: 'Armour', value: 57 }],
		explicitDescriptions: [{ description: '15% increased Movement Speed' }] } };
	const doc = {
		tags: { data: [{ groupSlug: 'class', name: 'Mercenary' }] },
		content: [{ data: { childrenVariants: [{ id: 'a', title: 'Act 2' }] } }],
		data: { name: 'Test Guide', buildVariants: { values: [{ id: 'a', equipment: { boots } }] } }
	};
	const data = [{ game: { documents: { userGeneratedDocumentBySlug: { data: doc } } } }];
	const queries = [{ queryKey: ['example'], state: { data } }];
	const text = 'window.__PRELOADED_STATE__=' + JSON.stringify({ poe2State: { apollo: { graphqlV2: { queries } } } });
	const xml = await convert('https://mobalytics.gg/poe-2/builds/example', text, 'planner.js');
	assert.match(xml, /<ItemSet id="1" title="Act 2"/);
	assert.match(xml, /Rarity: RARE\nIron Greaves\nIron Greaves\nQuality: 0\nArmour: 57\nImplicits: 0\n15% increased Movement Speed/);
	assert.match(xml, /<Slot name="Boots" itemId="1"/);
});

test('Maxroll preserves weapon assignments and calculates the named skill across stages', async () => {
	const gem = id => ({ id: 'Metadata/Items/Gems/' + id, level: 20 });
	const skills = [
		{ weaponSet: 1, gems: [gem('SkillGemEarthshatter')] },
		{ weaponSet: 1, gems: [gem('SkillGemBoneshatter'), gem('SupportGemHeavySwing')] },
		{ weaponSet: 2, gems: [gem('SkillGemInfernalCry')] },
		{ gems: [gem('SkillGemHeraldOfAsh')] },
	];
	const profile = { name: 'Mapping', class: 'StrFour', level: 100, passives: { variants: [{ history: [59915] }] },
		skills: { steps: [{ skills }] } };
	const planner = { id: 'example', name: 'Boneshatter Titan Leveling + Endgame', data: {
		profiles: [{ ...profile, name: 'Campaign', level: 40 }, profile, { ...profile, hidden: true }], activeProfile: 1
	} };
	const loaderData = { 'poe2-planner-by-id': { profile: planner } };
	const text = 'window.__remixContext = ' + JSON.stringify({ state: { loaderData } });
	const xml = await convert('https://maxroll.gg/poe2/planner/example', text, 'maxroll.js');
	assert.equal(xml.match(/<SkillSet /g).length, 2);
	assert.match(xml, /guideSource="maxroll" plannerLevel="40"/);
	assert.match(xml, /guideSource="maxroll" plannerLevel="100"/);
	assert.match(xml, /activeSkillSet="2"/);
	assert.match(xml, /<SkillSet id="2" title="Mapping"><Skill [^>]*set1="true" set2="false" set3="false"[^>]*><Gem nameSpec="Boneshatter"/);
	assert.match(xml, /<Gem nameSpec="Heavy Swing"[^>]*level="1"/);
	assert.match(xml, /set1="false" set2="true" set3="false"[^>]*><Gem nameSpec="Infernal Cry"/);
	assert.match(xml, /set1="true" set2="true" set3="true"[^>]*><Gem nameSpec="Herald of Ash"/);
});

test('Maxroll converts a planner without a PoB export, including an item stat', async () => {
	const profile = {
		name: 'Test', class: 'StrDexFour', level: 80,
		passives: { variants: [{ history: [59915] }] },
		equipment: { variants: [{ items: { Amulet: 'item1' } }] }
	};
	const item1 = { base: 'Metadata/Items/Amulets/FourAmulet1', stats: { explicit: { base_maximum_life: 42 } } };
	profile.widgetNotes = { skills: 'Skill rotation' };
	profile.equipment.variants[0].slotMetadata = { Amulet: { notes: 'Use life & resists' } };
	const planner = { id: 'example', name: 'Test', data: { profiles: [profile, { ...profile, hidden: true, name: 'Private' }],
		globalNotes: { overview: 'Starting tips' }, items: { item1 } } };
	const loaderData = { 'poe2-planner-by-id': { profile: planner } };
	const text = 'window.__remixContext = ' + JSON.stringify({ state: { loaderData } });
	const xml = await convert('https://maxroll.gg/poe2/planner/example', text, 'maxroll.js');
	assert.match(xml, /level="80"/);
	assert.match(xml, /Crimson Amulet/);
	assert.match(xml, /\+42 to maximum Life/);
	assert.match(xml, /Overview\nStarting tips/);
	assert.match(xml, /Test - Skills\nSkill rotation/);
	assert.match(xml, /Use life &amp; resists/);
	assert.doesNotMatch(xml, /Private/);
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

test('Solved Exile preserves a native export when the planner warns about omitted items', async () => {
	const original = encode('<PathOfBuilding><Build level="95"/><Items/></PathOfBuilding>');
	const document = { querySelector: selector => /desk-share-button|import-left-out|shared-guide-banner/.test(selector) ? {} : null };
	const readShare = slug => extract('https://app.solvedexile.com/', document, undefined, undefined, {
		performance: { getEntriesByType: () => [{ name: 'https://app.solvedexile.com/poe1#b=example' }] },
		fetch: async path => {
			assert.equal(path, '/b/example');
			const data = { ref: { kind: 'short', slug }, code: original, gameId: 'poe1' };
			return new Response('<script>window.__SE_SHARED_BUILD__=' + JSON.stringify(data) + ';</script>');
		}
	});
	assert.equal((await readShare('example')).payload, original);
	assert.match((await readShare('other')).error, /left out/);
});

test('Solved Exile compresses and validates native XML for both games', async () => {
	const expanded = { getAttribute: () => 'true' };
	const document = {
		createElement: () => ({ remove() {} }),
		querySelector(selector) {
			if (selector.includes('build-export-toggle-code')) return null;
			if (selector.includes('build-export-download')) return { dataset: { testid: 'build-export-download' } };
			return selector.includes('share-popover') || selector.includes('desk-share-button') ? expanded : null;
		}
	};
	class StreamBytes extends Uint8Array {
		subarray() { throw Error('Firefox denied cross-world buffer constructor access'); }
	}
	const readXml = xml => extract('https://app.solvedexile.com/poe2', document, undefined, undefined,
		{ Uint8Array: StreamBytes, browser: { runtime: { sendMessage: async () => xml } } });
	for (const tag of ['PathOfBuilding', 'PathOfBuilding2']) {
		const xml = '<' + tag + '><Build level="90"/></' + tag + '>';
		const result = await readXml(xml);
		assert.equal(inflateSync(Buffer.from(result.payload, 'base64url')).toString(), xml);
	}
	assert.match((await readXml('<html>Not a build</html>')).error, /XML export/);
});

for (const id of ['example', 'Ba_RuRYb0Y_', 'Ba_RuRYb0Y_0', 'A'.repeat(19) + '_']) {
	test('the destination posts once and opens the public URL for ' + id, async () => {
		const calls = [];
		const location = { hash: '#pob-import-' + crypto.randomUUID(), replace(url) { calls.push(url); } };
		const context = {
			location, AbortSignal, browser: { runtime: { sendMessage: async () => code } },
			document: { documentElement: { style: {} } }, window: { stop() {} }, history: { replaceState() {} },
			async fetch(url, options) {
				calls.push([url, options.method, options.body, options.credentials]);
				return Response.json({ id });
			}
		};
		await vm.runInNewContext(read('destination.js'), context);
		const expected = id.endsWith('_') ? id + '0' : id;
		assert.deepEqual(calls, [[localPackage ? 'http://localhost:8787/pob' : 'https://api.pob.codes/pob', 'POST', code, 'omit'], home + 'b/' + expected]);
	});
}

function background(overrides = {}) {
	const event = { addListener() {} };
	const browser = {
		runtime: { getManifest: () => manifest, getURL: path => path, onInstalled: event, onStartup: event,
			onConnect: event, onMessage: event, ...overrides.runtime },
		storage: { local: { onChanged: event, get: async defaults => defaults } },
		tabs: { onUpdated: event, ...overrides.tabs },
		scripting: overrides.scripting,
		...(manifest.page_action ? { pageAction: overrides.action || { onClicked: event } } :
			{ action: overrides.action || { onClicked: event } })
	};
	const context = vm.createContext({
		browser, crypto, URL, setTimeout, clearTimeout, fetch: async file => new Response(read(file)),
		importScripts: (...files) => files.forEach(file => vm.runInContext(read(file), context))
	});
	context.importScripts(...(manifest.background.scripts || [manifest.background.service_worker]));
	return context;
}

test('Solved Exile uses the new XML download only for the requested page and restores normal downloads', async () => {
	const context = background();
	const page = 'https://app.solvedexile.com/poe2';
	const xml = '<PathOfBuilding2><Build level="80"/></PathOfBuilding2>';
	let other = 0;
	class Link { click() { other++; } }
	class PageURL extends URL {}
	const original = Link.prototype.click;
	const create = PageURL.createObjectURL;
	Object.assign(context, { location: new URL(page), Blob, HTMLAnchorElement: Link, URL: PageURL,
		document: { querySelector: () => ({ click() {
			new Link().click();
			const href = PageURL.createObjectURL(new Blob([xml], { type: 'application/xml' }));
			Object.assign(new Link(), { href, download: 'Example.xml' }).click();
			PageURL.revokeObjectURL(href);
		} }) } });
	assert.equal(await context.solvedXml(page + '/other'), undefined);
	assert.equal(await context.solvedXml(page), xml);
	assert.equal(other, 1);
	assert.equal(Link.prototype.click, original);
	assert.equal(PageURL.createObjectURL, create);
});

test('browser action opens a new tab and hands the export to that tab once', async () => {
	const tab = { id: 7, index: 1, windowId: 2, active: true, url: 'https://pobb.in/example' };
	const listeners = [];
	let click, destination;
	const action = { onClicked: { addListener(fn) { click = fn; } } };
	const context = background({
		runtime: {
			onMessage: { addListener(fn) { listeners.push(fn); } }
		},
		tabs: {
			get: async () => tab,
			create: async options => (destination = { ...options, id: 8 })
		},
		scripting: { executeScript: async () => [{ result: { page: tab.url, payload: code } }] },
		action
	});
	context.setTimeout = () => {};
	await click(tab, manifest.page_action ? { button: 0, modifiers: ['Ctrl'] } : undefined);
	assert.equal(destination.active, !manifest.page_action);
	assert.equal(destination.openerTabId, tab.id);
	assert.equal(destination.url.split('#')[0], home);
	assert.match(destination.url, /#pob-import-[a-f0-9-]{36}$/);
	const request = { type: 'take-build', key: new URL(destination.url).hash.slice(1) };
	const take = id => new Promise(resolve => {
		const sender = { frameId: 0, tab: { id }, url: destination.url };
		if (!listeners.some(fn => fn(request, sender, resolve) === true)) resolve(null);
	});
	assert.equal(await take(destination.id), code);
	assert.equal(await take(destination.id), null);
});

test('only the matching homepage can request a temporary guide tab and receive its code', async () => {
	const url = 'https://mobalytics.gg/poe-2/builds/example';
	let connect, start, next, current = url;
	const sent = [], removed = [], created = [];
	const browser = {
		runtime: { onConnect: { addListener(fn) { connect = fn; } } },
		tabs: {
			create: async options => { created.push(options); return { id: 7 }; },
			get: async () => ({ status: 'complete', url: current }),
			remove: async id => removed.push(id)
		},
		scripting: { async executeScript(options) {
			assert.equal(options.target.tabId, 7);
			if (options.files?.[0] === 'source.js') return [{ result: { page: current, payload: current.includes('/poe/') ? 'https://pobb.in/example' : code } }];
			if (options.files) return [];
			if (!options.args) return [{ result: true }];
			assert.equal(options.args[0].variant, '3');
			if (next) current = next;
			return [{ result: { code } }];
		} }
	};
	background(browser);
	const port = {
		name: 'local-guide', onDisconnect: { addListener() {} },
		onMessage: { addListener(fn) { start = fn; } }, postMessage(reply) { sent.push(reply); }
	};
	const sender = { frameId: 0, tab: { id: 4, windowId: 3 }, url: home };
	connect({ ...port, sender: { ...sender, url: localPackage ? 'https://pob.codes/' : 'http://localhost:3000/' } });
	connect({ ...port, sender: { ...sender, url: home + 'b/example' } });
	connect({ ...port, sender: { ...sender, frameId: 1 } });
	connect({ ...port, sender: { ...sender, url: 'http://localhost:8000/' } });
	assert.equal(start, undefined);
	connect({ ...port, sender });
	await start({ url: 'https://mobalytics.gg/account' });
	assert.equal(created.length, 0);
	assert.match(sent.pop().error, /Unsupported/);
	connect({ ...port, sender });
	await start({ url, variant: '3' });
	await start({ url, variant: '3' });
	assert.equal(created.length, 1);
	assert.equal(created[0].active, false);
	assert.equal(created[0].url, url);
	assert.deepEqual(removed, [7]);
	assert.deepEqual(structuredClone(sent), [{ code }]);
	connect({ ...port, sender });
	next = url + '-another';
	await start({ url, variant: '3' });
	assert.ok(sent.pop().error);
	assert.deepEqual(removed, [7]);
	current = 'https://mobalytics.gg/poe/builds/example';
	connect({ ...port, sender });
	await start({ url: current });
	assert.equal(sent.pop().code, 'https://pobb.in/example');
	assert.deepEqual(removed, [7, 7]);
});

test('only public share URLs can use the same button scripts from the form', async () => {
	const calls = [];
	let url;
	const context = background({
		tabs: { get: async () => ({ id: 7, status: 'complete', url }) },
		scripting: { executeScript: async options => {
			calls.push(options.files.join(','));
			return [{ result: { page: url, payload: code } }];
		} }
	});
	for (const invalid of ['https://app.solvedexile.com/poe2', 'https://pobb.in/account',
		'https://maxroll.gg/poe2/planner/community-builds', 'https://poe.ninja/settings']) {
		assert.equal(context.localGuidePage(invalid), false);
	}
	for (url of ['https://maxroll.gg/poe2/planner/test', 'https://maxroll.gg/poe/build-guides/test',
		'https://pobb.in/~user/test', 'https://poe.ninja/poe2/builds/league/character/account/name?snapshot=day-2']) {
		assert.ok(context.localGuidePage(url));
		const result = await context.readLocalGuide(7, { url }, () => false);
		assert.equal(result.code, code);
	}
	assert.deepEqual(calls, ['maxroll.js,source.js', 'source.js', 'source.js', 'source.js']);
});

if (!localPackage) {
	test('store package does not register a localhost content script', () => {
		assert.deepEqual(manifest.content_scripts.flatMap(s => s.matches), ['https://pob.codes/']);
		for (const file of ['guide-form.js', 'guide-background.js', 'destination.js', 'background.js']) {
			assert.doesNotMatch(read(file), /localhost|127\\?\.0/);
		}
	});
}

test('the form requires one trusted action for the same URL and variant', async () => {
	assert.deepEqual(manifest.content_scripts[0].js, ['destination.js', 'guide-form.js']);
	const window = new EventTarget();
	const location = new URL(home);
	const sent = [];
	const browser = { runtime: {
		getManifest: () => manifest,
		connect: () => ({
			onDisconnect: { addListener() {} }, onMessage: { addListener() {} },
			postMessage(value) { sent.push(value); }
		})
	} };
	// Simulate the browser's trusted-event bit without modifying a native Event.
	const add = window.addEventListener.bind(window);
	let click;
	window.addEventListener = (name, fn, options) => {
		if (name === 'click') click = fn;
		else add(name, fn, options);
	};
	vm.runInNewContext(read('guide-form.js'), { window, top: window, browser, location, URL, CustomEvent, setTimeout });
	let version;
	add('pob-codes:guide-ready', event => { version = event.detail; });
	const url = 'https://mobalytics.gg/poe-2/builds/example';
	const field = { value: url + '?ws-id=activeVariantId%2C3' };
	const target = { closest: () => ({ form: { querySelector: () => field } }) };
	const submit = variant => window.dispatchEvent(new CustomEvent('pob-codes:local-guide', {
		cancelable: true, detail: JSON.stringify({ id: crypto.randomUUID(), url, variant })
	}));
	click({ type: 'click', target, isTrusted: false });
	window.dispatchEvent(new Event('pob-codes:guide-version'));
	assert.equal(version, undefined);
	assert.equal(submit('3'), true);
	click({ type: 'click', target, isTrusted: true });
	window.dispatchEvent(new Event('pob-codes:guide-version'));
	assert.equal(version, manifest.version);
	assert.equal(submit('2'), true);
	assert.equal(submit('3'), false);
	assert.equal(submit('3'), true);
	assert.deepEqual(structuredClone(sent), [{ url, variant: '3' }]);
});

test('Mobalytics verification needs user action and a missing guide fails promptly', async () => {
	const url = 'https://mobalytics.gg/poe-2/builds/example';
	let verification = false, activated = 0, notified = 0;
	const context = background({
		tabs: { get: async () => ({ id: 9, url, status: 'complete' }), update: async () => { activated++; } },
		scripting: { executeScript: async ({ func }) => [{ result: func() }] }
	});
	context.document = { readyState: 'complete', scripts: [], querySelector: () => verification, title: 'Missing' };
	const readGuide = () => context.readLocalGuide(9, { url }, () => activated > 0, () => { notified++; });
	assert.match((await readGuide()).error, /No Mobalytics build data/);
	assert.equal(notified, 0);
	verification = true;
	context.setTimeout = fn => fn();
	await readGuide();
	assert.equal(notified, 1);
	assert.equal(activated, 1);
});

test('only Firefox activates a stalled Solved Exile planner, once and only for the original share', async () => {
	const url = 'https://app.solvedexile.com/b/example';
	const planner = 'https://app.solvedexile.com/poe2#b=example';
	let activated = 0, time = 0;
	const context = background({
		tabs: { get: async () => ({ id: 7, url: planner, status: 'complete' }),
			update: async (id, props) => { assert.equal(id, 7); assert.equal(props.active, true); activated++; } },
		scripting: { executeScript: async ({ files, func, args }) => files
			? [{ result: { page: planner, payload: code } }] : [{ result: func(...args) }] }
	});
	Object.assign(context, {
		Date: { now: () => time }, setTimeout(fn) { time += 1000; fn(); },
		location: new URL(planner), performance: { getEntriesByType: () => [{ name: url }] },
		document: { querySelector: () => time >= 7000 }
	});
	assert.equal((await context.readLocalGuide(7, { url }, () => time > 8000)).code, code);
	assert.equal(activated, manifest.page_action ? 1 : 0);
	context.location.hash = '#b=unrelated';
	assert.equal(await context.solvedPage({ id: 7, url: context.location.href }, { url }, false), false);
});
