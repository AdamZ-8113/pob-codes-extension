// Packaged inside the shared PoE2 converter. Use Maxroll's embedded profile only.
const itemData = '__MAXROLL_DATA__';

async function readProfile() {
	const marker = 'window.__remixContext = ';
	const script = [...document.scripts].find(s => s.text.startsWith(marker))?.text;
	// After hydration the inline script can disappear. Firefox exposes the page
	// object directly, while Chrome reads the profile with a packaged function.
	const routes = script ? JSON.parse(script.slice(marker.length, script.lastIndexOf('}') + 1)).state.loaderData
		: window.wrappedJSObject?.__remixContext?.state?.loaderData;
	if (!routes && browser.runtime.getManifest().action) {
		const profile = await browser.runtime.sendMessage({ type: 'maxroll-profile', page: location.href });
		if (profile) return profile;
	}
	if (!routes) throw Error('Reload this Maxroll page to load its planner data.');
	const slug = path.split('/').filter(Boolean).at(-1);
	const post = routes['branch-posts']?.post;
	const planner = routes['poe2-planner-by-id']?.profile;
	if (planner?.id === slug) return structuredClone(planner);
	if (post?.slug === slug && post.gutenbergBlock) {
		const profiles = [];
		for (let i = 0; i < post.gutenbergBlock.length; i++) {
			const profile = post.gutenbergBlock[i].plannerProfile;
			if (profile) profiles.push(structuredClone(profile));
		}
		const id = document.querySelector('[data-poe2-profile]')?.dataset.poe2Profile;
		return profiles.find(p => p.id === id) || profiles[0];
	}
	throw Error('Reload this Maxroll guide to get the current build.');
}

// Maxroll uses the game's raw stat values. Match the English PoB stat rules
// before applying units, signs and placeholders (including paired damage rolls).
function describe(stats, rules, notables, warn) {
	const lines = [];
	const used = new Set();
	for (const key of Object.keys(stats || {})) {
		// Blackflame's cosmetic effect has no stat line. The Withered line
		// is present in PoB's unique definition but absent in its stat table.
		if (key === 'use_unique_blackflame_ignite_effect') continue;
		if (key === 'wither_inflicted_also_does_fire' && stats[key]) {
			lines.push('Withered you inflict also increases Fire Hit Damage Taken');
			continue;
		}
		const rule = rules.get(key);
		if (!rule) {
			warn('Unmapped item stat ' + key);
			continue;
		}
		if (used.has(rule)) continue;
		used.add(rule);
		const [keys, choices] = rule;
		const values = keys.map(k => Number(stats[k] ?? 0));
		const match = choices.find(([, limits]) => values.every((v, i) => {
			const lo = limits[2*i], hi = limits[2*i+1];
			return lo === '!' ? v !== hi : (lo === '#' || v >= lo) && (hi === '#' || v <= hi);
		}));
		if (!match) continue;
		const [template, , transforms] = match;
		let supported = true;
		for (const [kind, index] of transforms) {
			const i = index - 1;
			if (kind === 'passive_hash' && notables[values[i]]) values[i] = notables[values[i]];
			else if (kind === 'negate') values[i] *= -1;
			else if (kind === 'double') values[i] *= 2;
			else if (kind === 'invert_chance') values[i] = 100 - values[i];
			else if (kind === 'per_minute_to_per_second') values[i] = Math.floor(values[i] / 6) / 10;
			else {
				const unit = kind.match(/^(per_minute_to_per_second|divide_by_one_hundred|milliseconds_to_seconds|divide_by_ten)(?:_(\d)dp)?(?:_if_required)?$/);
				if (!unit) { supported = false; break; }
				const divisor = { per_minute_to_per_second: 60, divide_by_one_hundred: 100,
					milliseconds_to_seconds: 1000, divide_by_ten: 10 }[unit[1]];
				values[i] = Number((values[i] / divisor).toFixed(Number(unit[2] ?? 4)));
			}
		}
		if (!supported) {
			warn('Check special item stat ' + key);
			continue;
		}
		const line = template.replace(/\{(\d*)(?::([+-]?)d)?\}/g, (_, index, sign) => {
			const value = values[Number(index)];
			return (sign === '+' && value >= 0 ? '+' : '') + value;
		}).replaceAll('%%', '%');
		lines.push(...line.split(/\\n|\n/).map(clean).filter(Boolean));
	}
	return lines;
}

function itemRaw(item, data, rules, warn) {
	const base = data.bases[item.base];
	if (!base) {
		warn('Unknown base ' + item.base);
		return;
	}
	const rarity = item.rarity?.toUpperCase() || 'NORMAL';
	const name = data.uniques[item.unique] || clean(item.name);
	const header = ['Rarity: ' + rarity];
	if (rarity === 'UNIQUE' || rarity === 'RARE') header.push(name || 'Maxroll Gear');
	header.push(base, 'Quality: ' + (Number(item.quality) || 0));
	if (item.ilvl) header.push('Item Level: ' + Number(item.ilvl));
	const stats = item.stats || {};
	const lines = key => describe(stats[key], rules, data.notables, warn);
	const implicit = [
		...lines('enchant').map(s => '{enchant}' + s),
		...lines('rune').map(s => '{enchant}{rune}' + s),
		...lines('implicit')
	];
	const explicit = ['explicit', 'fractured', 'crafted'].flatMap(lines);
	if (stats.notablePassives) warn('Check radius jewel effects on ' + base);
	return [...header, 'Implicits: ' + implicit.length, ...implicit, ...explicit].join('\n');
}

// Temporary IDs still used by Maxroll's 1.0 preview skill steps.
const previewGems = {
	tEayHXDX: 'Viper Strike', eaVHnbde: 'Ethereal Knives', '7FsyMDjK': 'Shroud',
	'8Pyp6yj9': 'Whispers of the Damned', nXLTFCXW: 'Pestilent Volley',
	Y88ptYwV: 'Blade of Night', '5c3DkDIQ': 'Blade Vortex', Prg6n7t5: 'Decay'
};

function gemGroups(step, db, names, warn) {
	function gem(entry) {
		const id = entry?.id;
		if (!id) return;
		const name = names.get(id.split('/').at(-1)) || previewGems[id.split('preview10-gem-')[1]];
		if (!name || !db.gems[name]) {
			warn('Unknown gem ' + id);
			return;
		}
		const max = db.gems[name][3].length || 1;
		return { name, gemSlug: name, level: Math.min(max, Number(entry.level) || 1), quality: entry.quality };
	}
	const groups = [];
	for (const skill of step?.skills || []) {
		const [first, ...rest] = skill.gems || [];
		const activeSkill = gem(first);
		if (!activeSkill) continue;
		const weaponSet = [1, 2, 3].includes(skill.weaponSet) ? 'set' + skill.weaponSet : undefined;
		groups.push({ activeSkill, subSkills: rest.map(gem).filter(Boolean), weaponSet });
	}
	return groups;
}

function tagsFor(profile, db) {
	const classes = { StrFour: 'Warrior', DexFour: 'Ranger', IntFour: 'Witch', IntFourb: 'Sorceress',
		DexFourb: 'Huntress', StrDexFour: 'Mercenary', StrDexFourb: 'Duelist', DexIntFour: 'Shadow',
		DexIntFourb: 'Monk', StrIntFour: 'Druid' };
	for (const [name, cls] of Object.entries(db.classes)) {
		for (const [ascendancy, [, start, id]] of Object.entries(cls.asc)) {
			if (id && id === profile.ascendancy) return { class: name, ascendancy, start };
		}
	}
	const name = classes[profile.class];
	if (!name || profile.ascendancy) throw Error('Unrecognized Maxroll class or ascendancy.');
	return { class: name };
}

function treeFor(variant, tags, db, addItem, warn) {
	const nodes = new Map();
	function add(entry) {
		const id = Number(entry?.id ?? entry);
		if (id) nodes.set(id, Number(entry.set) || 0);
	}
	for (const entry of variant?.history || []) {
		if (entry?.remove) for (const id of entry.remove) nodes.delete(Number(id.id ?? id));
		if (entry?.add) entry.add.forEach(add);
		else if (entry != null) add(entry);
	}
	if (!nodes.size) throw Error('No passive tree found in this Maxroll profile.');
	const branch = ids => ({ selectedSlugs: ids.map(id => 'node-' + id) });
	const passiveTree = {
		mainTree: branch([...nodes.keys()]),
		attributeNodes: Object.entries(variant.attributes || {}).map(([id, value]) =>
			({ nodeSlug: 'node-' + id, attribute: ['str', 'dex', 'int'][value] }))
	};
	if (tags.start && db.links[tags.start]?.some(id => nodes.has(id))) passiveTree.ascendancyTree = branch([tags.start]);
	for (const set of [1, 2, 3]) {
		passiveTree['set' + set + 'Tree'] = branch([...nodes.keys()].filter(id => nodes.get(id) === set));
	}
	if (Object.keys(variant.masteries || {}).length) warn('Check passive choice nodes.');
	const socketItems = [];
	for (const [node, ref] of Object.entries(variant.jewels || {})) {
		const itemId = addItem(ref);
		if (!itemId) continue;
		if (nodes.has(+node)) socketItems.push({ nodeId: +node, itemId });
		else warn('Jewel for unallocated socket ' + node + ' left in inventory.');
	}
	return { passiveTree, socketItems };
}

const slots = { BodyArmour: 'Body Armour', Helm: 'Helmet', Belt: 'Belt', Gloves: 'Gloves', Boots: 'Boots',
	Amulet: 'Amulet', Ring: 'Ring 1', Ring2: 'Ring 2', Ring3: 'Ring 3', Weapon: 'Weapon 1', Offhand: 'Weapon 2',
	Weapon2: 'Weapon 1 Swap', Offhand2: 'Weapon 2 Swap', Weapon3: 'Weapon 1 Set 3', Offhand3: 'Weapon 2 Set 3',
	Flask1: 'Flask 1', Flask2: 'Flask 2', Charm1: 'Charm 1', Charm2: 'Charm 2', Charm3: 'Charm 3' };

function loadouts(profile, selectedTabs) {
	// Maxroll's three lists can have different lengths. Pair matching labels
	// and preserve each other option alongside the profile's selected sets.
	const lists = [profile.equipment?.variants || [], profile.skills?.steps || [], profile.passives?.variants || []];
	const indexes = [profile.equipment?.active, profile.skills?.step, profile.passives?.active];
	const current = lists.map((list, i) => list.find(v => selectedTabs.includes(v.name)) || list[indexes[i]] || list[0]);
	const result = [current];
	for (const [i, list] of lists.entries()) {
		for (const choice of list) {
			if (result.some(sets => sets[i] === choice)) continue;
			if (i === 0 && !Object.keys(choice.items || {}).length) continue;
			if (i === 1 && !choice.skills?.length) continue;
			if (i === 2 && !choice.history?.length) continue;
			result.push(lists.map((options, index) => index === i ? choice :
				(choice.name && options.find(v => v.name === choice.name)) || current[index]));
		}
	}
	return result;
}

async function maxrollCode() {
	const doc = await readProfile();
	if (doc?.public === false) throw Error('This planner is private.');
	const data = typeof doc?.data === 'string' ? JSON.parse(doc.data) : doc?.data;
	if (!data?.profiles?.length) throw Error('This guide has no supported Maxroll PoE2 planner or PoB export.');
	const db = await lookups();
	const bytes = Uint8Array.from(atob(itemData), c => c.charCodeAt(0));
	const catalog = JSON.parse(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'))).text());
	const rules = new Map();
	for (const rule of catalog.rules) for (const stat of rule[0]) rules.set(stat, rule);
	const names = new Map(Object.entries(db.gems).filter(([, g]) => g[0]).map(([name, g]) => [g[0].split('/').at(-1), name]));
	const tabs = [...document.querySelectorAll('[role="tab"][aria-selected="true"],[role="radio"][aria-checked="true"]')]
		.map(tab => tab.textContent.trim().replace(/\s*\(Lv\..*$/, ''));
	const activeName = document.querySelector('[role="radio"][aria-checked="true"] [class*="BuildVariants__label"]')?.textContent.trim();
	const profiles = data.profiles.filter(p => !p.hidden);
	const current = profiles.find(p => p.name === activeName) || profiles.find(p => tabs.includes(p.name))
		|| profiles.find(p => p === data.profiles[data.activeProfile]) || profiles[0];
	const notes = new Set([clean(doc.name), 'https://maxroll.gg' + path,
		'Converted from Maxroll. Check travel attributes, quest choices and socket effects. Level follows the selected profile.']);
	const trees = [], skills = [], items = [], sets = [], configs = [];
	const itemIds = new Map(), titles = new Set();
	let active;
	for (const profile of profiles) {
		const tags = tagsFor(profile, db);
		const choices = loadouts(profile, profile === current ? tabs : []);
		for (const selection of choices) {
			const [gear, step, spec] = selection;
			if (!spec?.history?.length) {
				notes.add('Skipped empty tree in ' + clean(profile.name));
				continue;
			}
			const id = sets.length + 1;
			const extra = selection.find((v, i) => v !== choices[0][i]);
			const label = extra || (profile.skills?.steps?.length > 1 && step);
			const parts = [profile.name || 'Profile ' + id, label?.name];
			if (gear?.name !== step?.name && profile.equipment?.variants?.length > 1 && !extra) parts.push(gear?.name);
			let title = [...new Set(parts.filter(Boolean).map(clean))].join(' - ');
			while (titles.has(title)) title += ' (' + id + ')';
			titles.add(title);
			const warn = msg => notes.add(title + ' - ' + msg);
			function addItem(ref) {
				if (itemIds.has(ref)) return itemIds.get(ref);
				const item = data.items?.[ref];
				if (!item?.base) return;
				const raw = itemRaw(item, catalog, rules, warn);
				if (!raw) return;
				const id = items.length + 1;
				items.push(element('Item', { id }, escape(raw)));
				itemIds.set(ref, id);
				return id;
			}
			const variant = treeFor(spec, tags, db, addItem, warn);
			const tree = makeTree(db, tags, variant, title, warn, 'maxroll', profile.level);
			const level = tree.level;
			const groups = gemGroups(step, db, names, warn);
			// PoB uses a single mainSocketGroup across every loadout. Keep the
			// named skill first even when the guide changes the display order.
			const words = value => ' ' + clean(value).toLowerCase().replace(/[^a-z0-9]+/g, ' ') + ' ';
			const matches = groups.filter(g => words(doc.name).includes(words(g.activeSkill.name)));
			if (matches.length === 1 && matches[0] !== groups[0]) {
				groups.unshift(groups.splice(groups.indexOf(matches[0]), 1)[0]);
			}
			if (profile === current && !active) {
				active = { id, level, className: tags.class, ascendClassName: tree.ascendancy, mainSocketGroup: 1 };
			}
			const equipped = [];
			for (const [slot, ref] of Object.entries(gear?.items || {})) {
				const itemId = addItem(ref);
				if (slots[slot] && itemId) equipped.push(element('Slot', { name: slots[slot], itemId }));
			}
			trees.push(tree.xml);
			skills.push(element('SkillSet', { id, title }, makeSkills(db, groups, level, warn)));
			sets.push(element('ItemSet', { id, title, weaponSet: 1 }, equipped.join('')));
			configs.push(element('ConfigSet', { id, title }));
		}
	}
	if (!active) throw Error('The selected Maxroll profile has no usable passive tree.');
	const { id, ...attributes } = active;
	const build = [
		element('Build', { ...attributes, targetVersion: '0_1', characterLevelAutoMode: false, viewMode: 'TREE' }),
		element('Tree', { activeSpec: id }, trees.join('')),
		element('Skills', { activeSkillSet: id }, skills.join('')),
		element('Items', { activeItemSet: id }, items.join('') + sets.join('')),
		element('Config', { activeConfigSet: id }, configs.join('')),
		element('Notes', {}, escape([[...notes].join('\n'), maxrollNotes(data, profiles)].filter(Boolean).join('\n\n')))
	];
	return compress('<?xml version="1.0" encoding="UTF-8"?>\n' + element('PathOfBuilding2', {}, build.join('\n')));
}

return maxrollCode();
