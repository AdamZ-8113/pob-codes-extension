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

function ninjaPage(...links) {
	return { querySelectorAll(selector) {
		return links.filter(href => selector === 'a[href^="' + href.split('?')[0] + '?"]').map(href => ({ href }));
	} };
}

test('poe.ninja character links preserve the native encoding and ignore search fragments', async () => {
	for (const [game, scheme, name, snapshot] of [['poe2', 'pob2', '跳跳虎', ''], ['poe1', 'pob', 'Example', 'day-2']]) {
		const payload = game === 'poe1' ? encode('<PathOfBuilding><Build level="90"/></PathOfBuilding>') : code;
		const user = 'Test-1234';
		const page = 'https://poe.ninja/' + game + '/builds/example/character/' + user + '/' + encodeURIComponent(name) +
			(snapshot ? '?snapshot=' + snapshot : '') + '#i=6&search=items%3DHeroic%2BTragedy';
		const query = 'account=' + user + '&name=' + encodeURIComponent(encodeURIComponent(name)) +
			'&overview=example' + (snapshot ? '&snapshot=' + snapshot : '');
		const link = scheme + '://poeninja/overview/code?' + query;
		const calls = [];
		const result = await extract(page, ninjaPage(link), undefined, undefined, {
			async fetch(url, init) {
				calls.push([url, init.credentials, init.redirect]);
				return new Response(payload + '\n');
			}
		});
		assert.deepEqual(calls, [['https://poe.ninja/' + game + '/pob/raw/overview/code?' + query, 'omit', 'error']]);
		assert.equal(result.game, game);
		assert.equal(background().desktopUri(result.desktopSource, result.game), link);
		assert.equal(result.page, page);
		assert.equal(result.payload, payload);
	}
});

test('poe.ninja PoE1 preserves the ladder type and time machine selection for desktop and web imports', async () => {
	const base = 'https://poe.ninja/poe1/builds/covens/character/Test-1412/Example';
	const query = 'account=Test-1412&name=Example&overview=covens&type=';
	const payload = encode('<PathOfBuilding><Build level="100" ascendClassName="Elementalist"/></PathOfBuilding>');
	const { desktopUri, sameGuide } = background();
	for (const [search, suffix] of [['', 'exp'], ['?timemachine=week-1', 'exp&timeMachine=week-1'],
		['?type=depthsolo&timemachine=day-2', 'depthsolo&timeMachine=day-2']]) {
		const page = base + search + '#i=3&search=class%3DElementalist';
		const link = 'pob://poeninja/overview/code?' + query + suffix;
		const raw = 'https://poe.ninja/poe1/pob/raw/overview/code?' + query + suffix;
		const result = await extract(page, ninjaPage(link), undefined, undefined, {
			setTimeout: fn => fn(), fetch: async url => { assert.equal(url, raw); return new Response(payload); }
		});
		assert.equal(result.payload, payload);
		assert.equal(result.game, 'poe1');
		assert.equal(desktopUri(result.desktopSource, result.game), link);
		assert.equal(sameGuide(page, base + search), true);
	}
	assert.equal(sameGuide(base, base + '?timemachine=day-2'), false);
	assert.equal(sameGuide(base, base + '?type=depthsolo'), false);
	const invalid = ['exp&timeMachine=day-1', 'depthsolo&timeMachine=day-2', 'exp&type=exp&timeMachine=day-2',
		'exp&timeMachine=day-2&timeMachine=day-2', 'exp&timeMachine=day-2&redirect=other', 'exp'];
	const stale = ninjaPage(...invalid.map(suffix => 'pob://poeninja/overview/code?' + query + suffix));
	const result = await extract(base + '?timemachine=day-2', stale, undefined, undefined, { setTimeout: fn => fn() });
	assert.match(result.error, /No PoB code/);
});

test('poe.ninja ignores mismatched links and never forwards an invalid response or changed character', async () => {
	const page = 'https://poe.ninja/poe2/builds/example/character/Test-1234/Character';
	const link = 'pob2://poeninja/overview/code?account=Test-1234&name=Character&overview=example';
	const historical = link + '&timeMachine=day-2';
	const past = await extract(page + '?timemachine=day-2', ninjaPage(link, historical), undefined, undefined, {
		setTimeout: fn => fn(), fetch: async () => new Response(code)
	});
	assert.equal(background().desktopUri(past.desktopSource, past.game), historical);
	const calls = [];
	const stale = ninjaPage(historical, link + '&type=exp', link.replace('Character', 'Other'), link.replace('Test-', 'Wrong-'),
		link + '&snapshot=day-2', link + '&name=Other', link.replace('pob2:', 'pob:'),
		link.replace('poeninja/', 'poeninja.example/'), link + '&redirect=other');
	const absent = await extract(page, stale, undefined, undefined, {
		setTimeout: fn => fn(), fetch: url => calls.push(url)
	});
	assert.match(absent.error, /No PoB code/);
	assert.deepEqual(calls, []);
	for (const bad of ['https://pobb.in/example', '<html>Verification</html>', encode('<Wrong>Invalid export example</Wrong>')]) {
		const result = await extract(page, ninjaPage(link), undefined, undefined, { fetch: async () => new Response(bad) });
		assert.equal(result.payload, undefined);
		assert.ok(result.error);
	}
	const location = new URL(page);
	const changed = await extract(page, ninjaPage(link), undefined, undefined, {
		location, fetch: async () => { location.pathname = '/other'; return new Response(code); }
	});
	assert.match(changed.error, /page changed/);
});

test('rejects compressed text that is not a build', async () => {
	const value = encode('<Example>This is just a sample document</Example>');
	const result = await extract('https://pobb.in/example', { querySelectorAll: () => [{ value }] });
	assert.match(result.error, /does not contain a Path of Building build/);
	assert.equal(result.payload, undefined);
});

test('a truncated stream, incomplete XML or oversized export cannot be copied or opened', async () => {
	const long = '<PathOfBuilding2><Build level="83"/><Notes>' + 'build notes'.repeat(12000) + '</Notes>';
	const valid = long + '</PathOfBuilding2>';
	const readPage = value => extract('https://pobb.in/example', { querySelectorAll: () => [{ value }] });
	assert.equal((await readPage(encode(valid))).payload, encode(valid));
	for (const invalid of [deflateSync(valid).subarray(0, -2).toString('base64url'),
		encode(long), encode(long + '</PathOfBuilding>'), encode(valid.replace(long, long + ' '.repeat(8000000)))]) {
		const result = await readPage(invalid);
		assert.equal(result.payload, undefined);
		assert.match(result.error, /incomplete or damaged|too large/);
		const { context, floating, writes, notices, opened } = copyFixture('https://pobb.in/example');
		context.fetch = async () => new Response(invalid);
		await floating({ shift: true });
		assert.match(notices[0][0], /linked PoB code/);
		assert.deepEqual(writes, []);
		assert.deepEqual(opened, []);
	}
});

function mobalyticsGuide(pobCode) {
	const slug = 'pohx-righteous-fire-chieftain';
	const data = [{ game: { documents: { userGeneratedDocumentBySlug: { data: { data: { pobCode } } } } } }];
	const queries = [{ queryKey: ['builds', slug], state: { data } }];
	const text = 'window.__PRELOADED_STATE__=' + JSON.stringify({ poeState: { apollo: { graphqlV2: { queries } } } });
	return extract('https://mobalytics.gg/poe/builds/' + slug, { scripts: [{ text }] });
}

test('Mobalytics PoE1 hands the matching author link to the destination', async () => {
	const link = 'https://pobb.in/Ba_RuRYb0Y_f';
	const result = await mobalyticsGuide(link);
	assert.equal(result.payload, link);
});

test('Mobalytics accepts a doubled PoB export only when both copies match and one is complete', async () => {
	const build = encode('<PathOfBuilding><Build level="97" className="Shadow"/></PathOfBuilding>');
	for (const value of [build, build + build]) {
		const result = await mobalyticsGuide(value);
		assert.equal(result.payload, build);
		assert.equal(result.game, 'poe1');
	}
	const other = encode('<PathOfBuilding><Build level="98" className="Shadow"/></PathOfBuilding>');
	for (const value of [build + other, build + build.slice(0, -4), build.slice(0, -4).repeat(2)]) {
		const result = await mobalyticsGuide(value);
		assert.equal(result.payload, undefined);
		assert.ok(result.error);
	}
});

function mobalyticsTrees(...trees) {
	const values = trees.map((passiveTree, id) => ({ id, passiveTree }));
	const doc = {
		tags: { data: [{ groupSlug: 'class', name: 'Mercenary' }] }, content: [],
		data: { name: 'Test Guide', buildVariants: { values } }
	};
	const data = [{ game: { documents: { userGeneratedDocumentBySlug: { data: doc } } } }];
	const queries = [{ queryKey: ['example'], state: { data } }];
	const text = 'window.__PRELOADED_STATE__=' + JSON.stringify({ poe2State: { apollo: { graphqlV2: { queries } } } });
	return convert('https://mobalytics.gg/poe-2/builds/example', text, 'planner.js');
}

test('Mobalytics keeps shared paths out of weapon sets and preserves each exclusive branch', async () => {
	const branch = (...ids) => ({ selectedSlugs: ids.map(id => 'node-' + id) });
	const passiveTree = {
		mainTree: branch(59915, 97),
		set1Tree: branch(59915, 7741, 42500),
		set2Tree: branch(59915, 2455, 48588),
		set3Tree: branch(97, 52442)
	};
	const xml = await mobalyticsTrees(passiveTree);
	assert.match(xml, /<Spec [^>]*nodes="97,2455,7741,42500,48588,50986,52442,59915"/);
	assert.match(xml, /<WeaponSet1 nodes="7741,42500"\/><WeaponSet2 nodes="2455,48588"\/><WeaponSet3 nodes="52442"\/>/);
});

test('Mobalytics preserves Aspect of the Sisters before and after travel point refunds', async () => {
	const path = [59915, 7741, 42500, 59881, 28556, 16489, 48568, 26786, 42250, 16484,
		18923, 24922, 34201, 20952, 23209, 53835, 48549, 24344, 29530];
	const full = [...path, 37973, 49778, 47939, 38463, 23162];
	const tree = ids => ({ mainTree: { selectedSlugs: ids.map(n => 'node-' + n) } });
	const xml = await mobalyticsTrees(tree(path), tree(full));
	const specs = [...xml.matchAll(/<Spec [^>]*nodes="([^"]*)"/g)].map(m => m[1].split(',').map(Number));
	assert.deepEqual(specs, [path, full].map(ids => [...ids, 50986].sort((a, b) => a - b)));
	assert.doesNotMatch(xml, /passives omitted|Missing or disconnected/);
});

test('Mobalytics keeps source allocations even when the bundled tree cannot connect them', async () => {
	const xml = await mobalyticsTrees({ mainTree: { selectedSlugs: ['node-59915', 'node-43155', 'node-46882'] } });
	assert.match(xml, /<Spec [^>]*nodes="43155,46882,50986,59915"/);
	assert.match(xml, /Check missing or disconnected passives: 43155, 46882/);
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
				{ activeSkill: { name: 'War Banner' }, weaponSet: 'all' },
				{ activeSkill: { name: 'Herald of Ice' }, weaponSet: 'set1' },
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
	assert.match(xml, /set1="true" set2="true" set3="true"[^>]*><Gem nameSpec="War Banner"/);
	assert.match(xml, /set1="true" set2="false" set3="false"[^>]*><Gem nameSpec="Herald of Ice"/);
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
		passives: { variants: [{ history: [59915, { id: 7741, set: 1 }, { id: 2455, set: 2 }] }] },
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
	assert.match(xml, /<WeaponSet1 nodes="7741"\/><WeaponSet2 nodes="2455"\/>/);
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
		commands: { onCommand: overrides.command || event },
		tabs: { onUpdated: event, onActivated: event, ...overrides.tabs },
		permissions: { onAdded: event, contains: async () => true, ...overrides.permissions },
		scripting: overrides.scripting,
		...(manifest.page_action ? { pageAction: overrides.action || { onClicked: event } } :
			{ action: overrides.action || { onClicked: event } })
	};
	const context = vm.createContext({
		browser, crypto, URL, URLSearchParams, AbortSignal, Blob, DecompressionStream, TextDecoder, atob,
		setTimeout, clearTimeout, fetch: async file => new Response(read(file)),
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

function copyFixture(payload = code, game = 'poe2') {
	const tab = { id: 7, active: true, url: 'https://mobalytics.gg/poe/builds/guide' };
	const writes = [], notices = [], opened = [];
	let click, command, reads = 0;
	const context = background({
		command: { addListener(fn) { command = fn; } },
		action: { onClicked: { addListener(fn) { click = fn; } } },
		tabs: { get: async () => tab, query: async () => [tab], create: async options => {
			const destination = { ...options, id: 8 };
			opened.push(destination);
			return destination;
		} },
		scripting: { executeScript: async ({ files, func, args }) => {
			if (files) {
				reads++;
				return [{ result: { page: tab.url, payload, game } }];
			}
			if (func === context.reportResult) notices.push([...args]);
			else return [{ result: await func(...args) }];
		} }
	});
	Object.assign(context, {
		location: new URL(tab.url), document: { hasFocus: () => true, getElementById: () => null },
		navigator: { clipboard: { writeText: async value => writes.push(value) } },
		setTimeout() {}
	});
	const press = (modifiers, button = 0) => click(tab, { button, modifiers });
	const floating = options => context.handleMessage({ type: 'open-build', ...options }, { tab, url: tab.url, frameId: 0 });
	return { context, press, floating, writes, notices, opened, tab, command, reads: () => reads };
}

test('store builds keep the 1.4 permissions and site access, with optional writes only', () => {
	assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
	assert.deepEqual(manifest.permissions, ['scripting', 'storage']);
	assert.equal(manifest.optional_host_permissions, undefined);
	assert.deepEqual(manifest.optional_permissions, ['clipboardWrite']);
	assert.deepEqual(manifest.host_permissions, ['https://mobalytics.gg/*', 'https://pobb.in/*', 'https://poe.ninja/*',
		'https://maxroll.gg/*', 'https://app.solvedexile.com/*']);
	if (!localPackage) assert.deepEqual(manifest.content_scripts.map(script => script.matches), [['https://pob.codes/']]);
	if (manifest.page_action) assert.deepEqual(manifest.browser_specific_settings.gecko.data_collection_permissions.required,
		['websiteContent', 'browsingActivity']);
});

test('desktop links use only known site IDs for the game in the export', async () => {
	const { desktopUri } = background();
	for (const [game, tag, scheme] of [['poe1', 'PathOfBuilding', 'pob'], ['poe2', 'PathOfBuilding2', 'pob2']]) {
		const value = encode('<' + tag + '><Build level="83"/></' + tag + '>');
		const source = await extract('https://pobb.in/~player/a-B_1', { querySelectorAll: () => [{ value }] });
		assert.equal(source.game, game);
		assert.equal(desktopUri(source.page, source.game), scheme + '://pobbin/a-B_1');
		assert.equal(desktopUri('https://pob.codes/b/Example', game), scheme + '://pobcodes/Example');
		assert.equal(desktopUri('https://poe.ninja/' + game + '/pob/id', game), scheme + '://poeninja/id');
		const path = '/' + (game === 'poe1' ? 'poe' : 'poe2');
		const href = 'https://maxroll.gg' + path + '/pob/ID-5';
		const link = { href, pathname: path + '/pob/ID-5', origin: 'https://maxroll.gg',
			closest: () => null, textContent: 'Open in PoB' };
		const guide = await extract('https://maxroll.gg' + path + '/build-guides/x', {
			querySelectorAll: selector => selector.startsWith('main ') ? [link] : []
		}, undefined, undefined, { fetch: async () => new Response(value) });
		assert.equal(guide.desktopSource, href);
		assert.equal(desktopUri(guide.desktopSource, guide.game), scheme + '://maxroll/ID-5');
	}
	for (const url of ['https://pobb.in.example.com/x', 'https://other@pobb.in/x', 'https://pobb.in/a%2Fb',
		'https://maxroll.gg/poe/pob/id', 'https://poe.ninja/poe1/pob/id', 'https://pob.codes/b/a/other',
		'https://poe.ninja/poe2/pob/raw/overview/code?name=test&account=a&overview=1&name=other',
		'https://poe.ninja/poe2/pob/raw/overview/code?name=test&account=a&overview=1&redirect=x']) {
		assert.equal(desktopUri(url, 'poe2'), undefined);
	}
});

test('direct desktop actions skip uploads and the clipboard, including remapped browser clicks', async () => {
	const { context, tab, floating, press, opened, writes } = copyFixture('https://pobb.in/~user/example');
	const launches = [];
	context.fetch = async url => {
		assert.equal(url, 'https://pobb.in/pob/example');
		return new Response(code);
	};
	context.launchDesktop = (...args) => { launches.push(args); return true; };
	await floating({ alt: true });
	if (manifest.page_action) await press(['Alt']);
	context.browser.storage.local.get = async defaults => ({ ...defaults, clickAction: 'desktop' });
	await press([]);
	assert.equal(launches.length, manifest.page_action ? 3 : 2);
	for (const args of launches) assert.deepEqual(args, [tab.url, 'pob2://pobbin/example', code, null, true]);
	assert.deepEqual(opened, []);
	assert.deepEqual(writes, []);
	context.fetch = async () => new Response('broken');
	await floating({ alt: true });
	assert.equal(launches.length, manifest.page_action ? 3 : 2);
	assert.deepEqual(opened, []);
});

test('desktop upload is bound to an inactive tab and closes it before launching on the original page', async () => {
	for (const scenario of ['success', 'hidden URL', 'switched', 'navigated', 'repurposed', 'closed', 'invalid', 'timeout']) {
		const { context, floating, opened, writes, tab } = copyFixture();
		const events = [];
		let expire, removed;
		context.setTimeout = fn => { expire = fn; };
		context.launchDesktop = (...args) => events.push(args);
		const tabs = context.browser.tabs;
		tabs.onRemoved = {
			addListener(fn) { removed = fn; },
			removeListener(fn) { assert.equal(fn, removed); removed = null; }
		};
		tabs.get = async id => id === tab.id ? tab : scenario === 'hidden URL' ? { id } : opened[0];
		tabs.remove = async id => events.push(id);
		const click = floating({ alt: true });
		await new Promise(setImmediate);
		assert.equal(opened.length, 1);
		const [helper] = opened;
		assert.equal(helper.active, false);
		assert.ok(!helper.url.includes(code));
		const key = new URL(helper.url).hash.slice(1);
		const send = (type, id = helper.id) => context.handleMessage({
			type, key, id: scenario === 'invalid' ? 'bad/id' : 'example'
		}, { frameId: 0, tab: { id }, url: helper.url });
		tabs.sendMessage = async (id, msg, opts) => id === helper.id && opts.frameId === 0 &&
			msg.type === 'verify-upload' && msg.key === key;
		assert.equal(await send('take-build', 9), undefined);
		assert.equal(await send('desktop-result'), undefined);
		assert.deepEqual(structuredClone(await send('take-build')), { payload: code, desktop: true });
		assert.equal(await send('take-build'), undefined);
		assert.equal(await send('desktop-result', 9), undefined);
		if (scenario === 'switched') tab.active = false;
		if (scenario === 'navigated') tab.url += '/other';
		if (scenario === 'repurposed') helper.url = home + 'b/other';
		if (scenario === 'closed') {
			tabs.get = async id => { if (id === tab.id) return tab; throw Error('Closed'); };
			removed(helper.id);
		} else if (['repurposed', 'timeout'].includes(scenario)) expire();
		else assert.equal(await send('desktop-result'), true);
		await click;
		assert.equal(removed, null);
		assert.equal(await send('desktop-result'), undefined);
		const failed = ['invalid', 'timeout', 'closed', 'repurposed'].includes(scenario);
		const expected = ['repurposed', 'closed'].includes(scenario) ? [] : [helper.id];
		if (scenario !== 'navigated') expected.push([tab.url, localPackage || failed ? null : 'pob2://pobcodes/example',
			code, failed ? null : home + 'b/example', tab.active]);
		assert.deepEqual(events, expected, scenario);
		assert.deepEqual(writes, []);
	}
});

test('desktop notification counts down to a four-second deadline even after a delayed tick', () => {
	const { context, tab } = copyFixture();
	let now = 0, tick, next, timer, host, dismiss;
	context.performance = { now: () => now };
	context.setTimeout = (fn, delay) => { tick = fn; next = now + delay; return 1; };
	context.clearTimeout = () => { next = null; };
	context.document.documentElement = { append(node) { host = node; } };
	context.document.createElement = () => ({
		style: {}, isConnected: true, attachShadow() { return this; }, append() {},
		remove() { this.isConnected = false; },
		setAttribute(name, value) { if (value === 'timer') timer = this; },
		addEventListener(type, fn) { if (this.textContent === 'Dismiss') dismiss = fn; }
	});
	const show = () => context.launchDesktop(tab.url, 'pob2://pobbin/example', code, null, false);
	show();
	for (const [time, text, deadline] of [[0, '4s', 1000], [1000, '3s', 2000], [2350, '2s', 3000], [3000, '1s', 4000]]) {
		now = time;
		if (time) tick();
		assert.equal(timer.textContent, text);
		assert.equal(next, deadline);
		assert.ok(host.isConnected);
	}
	now = 4000;
	tick();
	assert.equal(host.isConnected, false);
	assert.equal(next, null);
	show();
	dismiss();
	assert.equal(host.isConnected, false);
	assert.equal(next, null);
});

test('the desktop web fallback requires the original page and a complete code', async () => {
	const { context, tab, opened, reads } = copyFixture();
	const sender = { frameId: 0, url: tab.url, tab };
	const message = { type: 'open-web', page: tab.url, code };
	assert.equal(await context.handleMessage(message, { ...sender, frameId: 1 }), undefined);
	assert.equal(await context.handleMessage({ ...message, page: tab.url + '-changed' }, sender), undefined);
	assert.equal(await context.handleMessage({ ...message, code: 'pob2://untrusted/id' }, sender), false);
	assert.equal(opened.length, 0);
	assert.equal(await context.handleMessage(message, sender), true);
	assert.equal(reads(), 0);
	assert.equal(opened.length, 1);
	const key = new URL(opened[0].url).hash.slice(1);
	assert.equal(await context.handleMessage({ type: 'take-build', key },
		{ frameId: 0, tab: opened[0], url: opened[0].url }), code);
});

test('the temporary upload page returns only a public ID or failure and verifies its URL before cleanup', async () => {
	for (const id of ['Ba_RuRYb0Y_', 'bad/id', null]) {
		const key = 'pob-import-' + crypto.randomUUID();
		const location = new URL(home + '#' + key);
		const calls = [];
		let verify;
		const runtime = {
			onMessage: { addListener(fn) { verify = fn; } },
			async sendMessage(message) {
				if (message.type === 'take-build') return { payload: code, desktop: true };
				calls.push(structuredClone(message));
			}
		};
		await vm.runInNewContext(read('destination.js'), {
			location, AbortSignal, document: { documentElement: { style: {} } },
			browser: { runtime }, window: { stop() {} },
			async fetch(url, options) {
				calls.push(options.body);
				return Response.json({ id }, { status: id ? 200 : 500 });
			}
		});
		assert.deepEqual(calls, [code, { type: 'desktop-result', key, id: id === 'Ba_RuRYb0Y_' ? id + '0' : null }]);
		const replies = [];
		const check = key => verify({ type: 'verify-upload', key }, {}, value => replies.push(value));
		check('wrong');
		check(key);
		location.hash = 'changed';
		check(key);
		assert.deepEqual(replies, [true]);
	}
});

test('site setup opens once for missing sites, even when install and startup overlap', async () => {
	let install, startup, shown = 0;
	const saved = {};
	const context = background({
		runtime: {
			onInstalled: { addListener(fn) { install = fn; } },
			onStartup: { addListener(fn) { startup = fn; } },
			openOptionsPage: async () => { shown++; }
		},
		tabs: { query: async () => [] }
	});
	context.browser.storage.local.get = async defaults => ({ ...defaults, ...saved });
	context.browser.storage.local.set = async data => Object.assign(saved, data);
	await install();
	assert.equal(shown, 0);
	const missing = ['https://poe.ninja/*', ...manifest.content_scripts[0].matches.map(match =>
		manifest.page_action ? new URL(match).origin + '/*' : match)];
	context.browser.permissions.contains = async ({ origins }) => !missing.includes(origins[0]);
	assert.deepEqual([...await context.missingSites()].sort(), missing.sort());
	await Promise.all([install(), startup()]);
	assert.equal(shown, 1);
	await startup();
	await install();
	assert.equal(shown, 1);
});

test('missing viewer access opens settings without a temporary link and still allows copying', async () => {
	const { context, floating, opened, notices, writes } = copyFixture();
	let shown = 0;
	context.browser.runtime.openOptionsPage = async () => { shown++; };
	context.browser.permissions.contains = async ({ origins }) => new URL(origins[0]).hostname !== new URL(home).hostname;
	await floating({});
	assert.equal(shown, 1);
	assert.equal(opened.length, 0);
	assert.ok(notices[0][0].includes('Allow ' + new URL(home).hostname));
	await floating({ shift: true });
	assert.equal(shown, 1);
	assert.deepEqual(writes, [code]);
	context.browser.permissions.contains = async () => true;
	await floating({});
	assert.equal(opened.length, 1);
	assert.ok(opened[0].url.startsWith(home + '#pob-import-'));
});

test('an expired import clears the temporary URL and explains how to retry', async () => {
	const messages = [];
	let path;
	const context = {
		location: { hash: '#pob-import-' + crypto.randomUUID() },
		browser: { runtime: { sendMessage: async () => null } },
		document: {
			documentElement: { style: { removeProperty() {} }, replaceChildren() {} },
			createElement: () => ({ style: {}, append(...args) { messages.push(...args); } })
		},
		window: { stop() {} }, history: { replaceState(a, b, url) { path = url; } }
	};
	await vm.runInNewContext(read('destination.js'), context);
	assert.equal(path, '/');
	assert.match(messages.join(' '), /expired.*Return to the build/);
});

test('1.3 background preference survives upgrade until the user picks a new action', async () => {
	const { context, floating, opened } = copyFixture();
	const legacy = { placement: 'address', size: 64, corner: 'top-left', background: true };
	context.browser.storage.local.get = async defaults => ({ ...defaults, ...legacy });
	const prefs = await context.readPreferences();
	assert.equal(prefs.size, 64);
	assert.equal(prefs.placement, 'address');
	assert.equal(prefs.corner, 'top-left');
	await floating({});
	legacy.clickAction = 'open';
	await floating({});
	assert.deepEqual(opened.map(tab => tab.active), [false, true]);
});

test('Firefox restores the button on an existing character tab after activation or site access', { skip: !manifest.page_action }, async () => {
	const tab = { id: 9, url: 'https://poe.ninja/poe2/builds/conquerorsofwraeclast/character/ExpressoMug-3071/MUGCREATURE#i=1&search=items%3DHeroic%2BTragedy' };
	const calls = [];
	let activate, grant;
	const context = background({
		tabs: { onActivated: { addListener(fn) { activate = fn; } },
			get: async id => id === tab.id ? tab : { id }, query: async () => [tab] },
		permissions: { onAdded: { addListener(fn) { grant = fn; } } },
		action: { onClicked: { addListener() {} }, hide() {} },
		scripting: { executeScript: async request => calls.push(request) }
	});
	await activate({ tabId: 7 });
	await grant({ permissions: ['clipboardWrite'] });
	assert.equal(calls.length, 0);
	await activate({ tabId: tab.id });
	await grant({ origins: ['https://poe.ninja/*'] });
	assert.equal(calls.length, 2);
	for (const { func, args } of calls) {
		assert.equal(func, context.setFloatingButton);
		assert.equal(args[0], tab.url);
		assert.equal(args[1].placement, 'floating');
	}
});

test('browser icon uses the saved action and shows only supported gestures', async () => {
	let title, enabled;
	const context = background({ action: {
		onClicked: { addListener() {} },
		setTitle: async options => { title = options.title; },
		show: async () => { enabled = true; }, hide: async () => { enabled = false; },
		enable: async () => { enabled = true; }, disable: async () => { enabled = false; }
	} });
	const prefs = { ...await context.readPreferences(), placement: 'address', clickAction: 'copy' };
	await context.showAction(1, prefs);
	assert.equal(enabled, true);
	if (manifest.page_action) assert.match(title, /Shift \+ click - Copy PoB code/);
	else assert.equal(title, 'Copy PoB code');
	await context.showAction(1, { ...prefs, clickAction: 'disabled' });
	assert.equal(enabled, Boolean(manifest.page_action));
	if (manifest.page_action) assert.doesNotMatch(title, /Left-click/);
	else assert.equal(title, 'Disabled');
	await context.showAction(1, null);
	assert.equal(enabled, false);
});

test('keyboard commands work independently of click preferences and ignore unrelated pages', async () => {
	assert.equal(manifest.commands['open-build'].suggested_key.default, 'Alt+P');
	assert.equal(manifest.commands['copy-code'].suggested_key.default, 'Alt+C');
	const { context, command, tab, opened, writes, reads } = copyFixture();
	context.browser.storage.local.get = async defaults => ({ ...defaults, clickAction: 'disabled' });
	await command('open-build', tab);
	await command('copy-code');
	await command('unknown', tab);
	await command('open-build', { ...tab, url: 'https://pobb.in/account' });
	await command('copy-code', { id: 8 });
	assert.equal(reads(), 2);
	assert.deepEqual(opened.map(tab => tab.active), [true]);
	assert.deepEqual(writes, [code]);
});

test('click mappings and tooltips follow settings, including disabled gestures', async () => {
	const { context, press, floating, opened, writes, reads } = copyFixture();
	let prefs = await context.readPreferences();
	assert.match(context.buttonTitle(prefs, true), /Shift \+ click - Copy PoB code/);
	assert.match(context.buttonTitle(prefs, true), /Alt \+ click - Open in Desktop PoB/);
	const storage = context.browser.storage.local;
	storage.get = async defaults => ({ ...defaults, altAction: 'disabled' });
	assert.doesNotMatch(context.buttonTitle(await context.readPreferences(), true), /Alt/);
	await floating({ alt: true });
	assert.equal(reads(), 0);
	await floating({ middle: true });
	await floating({});
	assert.deepEqual(opened.map(tab => tab.active), [false, true]);
	prefs = { ...prefs, clickAction: 'disabled', shiftAction: 'background', ctrlAction: 'open',
		altAction: 'copy', middleAction: 'copy' };
	context.browser.storage.local.get = async () => prefs;
	assert.match(context.buttonTitle(prefs, true), /Alt \+ click - Copy PoB code/);
	assert.match(context.buttonTitle(prefs, true), /Right-click - Settings/);
	assert.doesNotMatch(context.buttonTitle(prefs, false), /Left-click|Right-click|Disabled/);
	await floating({});
	await press([]);
	assert.equal(reads(), 2);
	await floating({ shift: true, ctrl: true });
	await floating({ ctrl: true });
	await floating({ alt: true });
	await floating({ middle: true });
	assert.deepEqual(opened.map(tab => tab.active), [false, true, false, true]);
	assert.deepEqual(writes, [code, code]);
	if (manifest.page_action) {
		await press(['Command']);
		await press(['Shift']);
		await press(['Alt']);
		await press([], 1);
		assert.deepEqual(opened.slice(4).map(tab => tab.active), [true, false]);
		assert.equal(writes.length, 4);
	}
});

test('Shift-click copies once, and the saved action applies to both buttons without opening a tab', async () => {
	const { context, press, floating, writes, notices, opened } = copyFixture();
	await floating({ shift: true });
	if (manifest.page_action) await press(['Shift']);
	context.browser.storage.local.get = async defaults => ({ ...defaults, clickAction: 'copy', background: true });
	await press([]);
	await floating({});
	const count = manifest.page_action ? 4 : 3;
	assert.deepEqual(writes, Array(count).fill(code));
	assert.deepEqual(notices, Array(count).fill(['PoB code copied', true]));
	assert.equal(opened.length, 0);
	await floating({ ctrl: true });
	assert.equal(opened.length, 1);
	assert.equal(opened[0].active, false);
	assert.equal(writes.length, count);
});

test('copy resolves only the linked export, without credentials or an upload', async () => {
	for (const [link, raw] of [
		['https://pobb.in/~user/build', 'https://pobb.in/pob/build'],
		['https://poe.ninja/poe2/pob/build', 'https://poe.ninja/poe2/pob/raw/build'],
		['https://maxroll.gg/poe/pob/build', 'https://maxroll.gg/poe/api/pob/build'],
		['https://pob.codes/b/example', 'https://api.pob.codes/example/raw']
	]) {
		const { context, floating, writes, opened } = copyFixture(link);
		context.fetch = async (url, options) => {
			assert.equal(url, raw);
			assert.equal(options.credentials, 'omit');
			assert.equal(options.redirect, 'error');
			assert.equal(options.body, undefined);
			return new Response(code + '\n');
		};
		await floating({ shift: true });
		assert.deepEqual(writes, [code]);
		assert.equal(opened.length, 0);
	}
});

test('invalid links, navigation and loss of focus never fall back to sharing', async () => {
	const { context, floating, writes, opened, notices } = copyFixture('https://pobb.in/example');
	context.fetch = async () => new Response(encode('<Example>This is just a sample document</Example>'));
	await floating({ shift: true });
	assert.match(notices.pop()[0], /linked PoB code/);
	context.fetch = async () => new Response(code);
	context.location.hash = 'other';
	await floating({ shift: true });
	context.location.hash = '';
	context.document.hasFocus = () => false;
	await floating({ shift: true });
	assert.equal(notices.length, 2);
	for (const [message, success] of notices) {
		assert.match(message, /Could not copy/);
		assert.ok(!success);
	}
	assert.deepEqual(writes, []);
	assert.deepEqual(opened, []);
});

test('copy confirmation needs a fresh trusted click in the original tab and expires', async () => {
	for (const scenario of ['confirm', 'expired', 'changed', 'denied', 'dismissed']) {
		const { context, floating, writes, opened } = copyFixture();
		let confirm, dismiss, expire;
		context.setTimeout = (fn, ms) => { if (ms === 30000) expire = fn; };
		context.document.documentElement = { append() {} };
		context.document.createElement = () => ({
			style: {}, isConnected: true, attachShadow({ mode }) { assert.equal(mode, 'closed'); return this; },
			setAttribute() {}, remove() { this.isConnected = false; },
			addEventListener(type, listener) {
				if (this.textContent === 'Copy PoB code') confirm = listener;
				else dismiss = listener;
			},
			append(...args) { assert.ok(!args.includes(code)); }
		});
		context.navigator.clipboard.writeText = async () => { throw Error('Denied'); };
		await floating({ shift: true });
		if (scenario !== 'denied') context.navigator.clipboard.writeText = async value => writes.push(value);
		await confirm({ isTrusted: false });
		assert.deepEqual(writes, []);
		if (scenario === 'changed') context.location.hash = 'other';
		if (scenario === 'expired') expire();
		if (scenario === 'dismissed') dismiss();
		await confirm({ isTrusted: true, stopPropagation() {} });
		await confirm({ isTrusted: true, stopPropagation() {} });
		assert.deepEqual(writes, scenario === 'confirm' ? [code] : []);
		assert.deepEqual(opened, []);
	}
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
	const context = background(browser);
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
	let settings = 0;
	context.browser.runtime.openOptionsPage = async () => { settings++; };
	context.browser.permissions.contains = async ({ origins }) => origins[0] !== 'https://mobalytics.gg/*';
	connect({ ...port, sender });
	await start({ url });
	assert.match(sent.pop().error, /Allow mobalytics\.gg/);
	assert.equal(settings, 1);
	assert.equal(created.length, 0);
	context.browser.permissions.contains = async () => true;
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
