	// BEGIN shared PoE2 converter
	const pathPattern = /^\/poe-2\/(?:profile\/[\w-]+\/)?builds\/([a-z0-9_-]+)\/?$/i;
	const key = value => String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
	const clean = text => String(text ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
	const escape = s => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
	const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

	function element(name, attrs, children = '') {
		const fields = Object.entries(attrs).map(([k, v]) => ' ' + k + '="' + escape(v) + '"').join('');
		return '<' + name + fields + (children ? '>' + children + '</' + name + '>' : '/>');
	}

	function base64(bytes) {
		let binary = '';
		for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.slice(i, i + 8192));
		return btoa(binary).replaceAll('+', '-').replaceAll('/', '_');
	}

	async function compress(xml) {
		const stream = new Blob([xml]).stream().pipeThrough(new CompressionStream('deflate'));
		// Copy the stream's bytes into this script's realm before slicing them in Firefox.
		return base64(Array.from(new Uint8Array(await new Response(stream).arrayBuffer())));
	}

	async function lookups() {
		const bytes = Uint8Array.from(atob(lookupData), c => c.charCodeAt(0));
		const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
		const db = JSON.parse(await new Response(stream).text());
		db.attributes = new Set(db.attrs);
		db.runeNames = new Map(Object.keys(db.runes).map(name => [key(name), name]));
		db.gemNames = new Map(Object.keys(db.gems).map(name => [key(name), name]));
		// Old names such as Galvanic Shards still occur in guides after a rename.
		for (const [name, [gameId]] of Object.entries(db.gems)) {
			const oldName = key(gameId?.split('/').at(-1)?.replace(/^(SkillGem|SupportGem)/, ''));
			if (oldName && !db.gemNames.has(oldName)) db.gemNames.set(oldName, name);
		}
		return db;
	}

	function findGuide(script, slug) {
		if (!script) return;
		const state = JSON.parse(script.slice(script.indexOf('=') + 1, script.lastIndexOf('}') + 1));
		for (const query of state.poe2State?.apollo?.graphqlV2?.queries || []) {
			if (!query.queryKey?.includes(slug)) continue;
			for (const result of query.state?.data || []) {
				const documents = result?.game?.documents;
				const doc = (documents?.userGeneratedDocumentBySlug ?? documents?.userGeneratedDocumentBySlugifiedName)?.data;
				if (doc?.data) return doc;
			}
		}
	}

	async function guideFor(path, freshTab) {
		const slug = path.match(pathPattern)[1];
		const marker = 'window.__PRELOADED_STATE__=';
		const embedded = [...document.scripts].find(s => s.text.startsWith(marker));
		const current = findGuide(embedded?.text, slug);
		if (current) return current;
		if (freshTab) throw Error('Could not find the requested guide. Try its .build file.');
		// Client-side navigation may leave the first guide's script in the document.
		const response = await fetch(path, { credentials: 'same-origin' });
		if (response.ok) {
			const html = await response.text();
			const start = html.indexOf(marker);
			const next = start >= 0 && findGuide(html.slice(start, html.indexOf('</script>', start)), slug);
			if (next) return next;
		}
		throw Error('Reload the Mobalytics guide and try again.');
	}

	function selectedVariant(variants) {
		const choices = new URLSearchParams(location.search);
		const ids = [];
		choices.forEach(value => {
			const id = /^activeVariantId,([\w-]+)$/.exec(value)?.[1];
			if (id) ids.push(id);
		});
		if (ids.length) return variants.findIndex(v => String(v.id) === ids[0]);
		for (const tab of document.querySelectorAll('[role="tab"][aria-selected="true"][data-key]')) {
			ids.push(tab.dataset.key);
		}
		for (const id of ids) {
			const index = variants.findIndex(v => String(v.id) === id);
			if (index >= 0) return index;
		}
		return 0;
	}

	function makeTree(db, tags, variant, title, warn, guideSource, suppliedLevel) {
		const cls = db.classes[tags.class];
		if (!cls) throw Error('This guide has no recognized PoE2 class.');
		const p = variant.passiveTree || {};
		const idOf = slug => {
			const id = Number(slug?.match(/^node-(\d+)$/)?.[1]);
			return id <= 65535 ? id : undefined; // Two bytes per passive in the tree URL.
		};
		const group = name => (p[name]?.selectedSlugs || []).map(idOf).filter(Boolean);
		const main = group('mainTree');
		const ascNodes = group('ascendancyTree');
		const asc = ascNodes.length ? cls.asc[tags.ascendancy] : [0, null, ''];
		if (!asc) throw Error('Unrecognized ascendancy for ' + tags.class + '.');
		// Mobalytics repeats shared path nodes in its weapon branches. Marking
		// those as exclusive disconnects everything beyond them in PoB.
		// Maxroll's mainTree is the union, so its explicit sets take priority.
		const mobalytics = guideSource === 'mobalytics';
		const shared = mobalytics ? new Set([...main, ...ascNodes, cls.start, asc[1]]) : null;
		const sets = [1, 2, 3].map(i => group('set' + i + 'Tree').filter(id => !shared?.has(id)));
		const wanted = new Set([...main, ...ascNodes, ...sets.flat()]);
		const connected = new Set([cls.start, asc[1]].filter(Boolean));
		for (const id of connected) {
			for (const other of db.links[id] || []) if (wanted.has(other)) connected.add(other);
		}
		// Preserve the final Mobalytics selection even if the guide author
		// refunded travel nodes or our bundled tree differs from the guide.
		const allocated = mobalytics ? new Set([...connected, ...wanted]) : connected;
		const missing = [...wanted].filter(id => !connected.has(id));
		if (missing.length) {
			const message = mobalytics ? 'Check missing or disconnected passives: ' : 'Missing or disconnected passives omitted: ';
			warn(message + missing.join(', '));
		}
		if (p.jewels && Object.keys(p.jewels).length) warn('Check jewel sockets manually.');
		if (p.choiceNodes && Object.keys(p.choiceNodes).length) warn('Check passive choices manually.');
		const attrs = { str: [], dex: [], int: [] };
		for (const choice of p.attributeNodes || []) {
			const id = idOf(choice.nodeSlug);
			if (allocated.has(id) && db.attributes.has(id)) attrs[choice.attribute]?.push(id);
		}
		const nodes = [...allocated].sort((a, b) => a - b);
		const skills = nodes.filter(id => id !== cls.start && id !== asc[1]);
		const url = base64(Uint8Array.from([0, 0, 0, 6, cls.id, asc[0], skills.length,
			...skills.flatMap(id => [id >> 8, id & 255]), 0, 0]));
		const children = [element('URL', {}, 'https://www.pathofexile.com/passive-skill-tree/' + url)];
		const counts = sets.map((set, i) => {
			const chosen = set.filter(id => allocated.has(id));
			if (chosen.length) children.push(element('WeaponSet' + (i + 1), { nodes: chosen }));
			return chosen.length;
		});
		const sockets = (variant.socketItems || []).filter(s => allocated.has(s.nodeId)).map(s => element('Socket', s));
		children.push(element('Sockets', {}, sockets.join('')), element('Overrides', {}, element('AttributeOverride',
			{ strNodes: attrs.str, dexNodes: attrs.dex, intNodes: attrs.int })));
		const points = skills.length - ascNodes.filter(id => allocated.has(id)).length
			- counts.reduce((a, b) => a + b, 0) + Math.max(...counts);
		let level = 1;
		for (const [i, act] of db.acts.entries()) {
			level = Math.min(100, Math.max(points + 1 - act.questPoints, act.level));
			if (!db.acts[i + 1] || level <= db.acts[i + 1].level) break;
		}
		if (Number.isInteger(suppliedLevel) && suppliedLevel >= 1 && suppliedLevel <= 100) level = suppliedLevel;
		const ascendancy = asc[0] ? tags.ascendancy : 'None';
		const guide = guideSource ? { guideSource, plannerLevel: level, guideAscendancy: ascendancy } : {};
		const xml = element('Spec', { title, treeVersion: db.version, classId: cls.id, classInternalId: cls.internal,
			ascendClassId: asc[0], ascendancyInternalId: asc[2], secondaryAscendClassId: 0, nodes, masteryEffects: '', ...guide }, children.join(''));
		return { xml, level, ascendancy };
	}

	function gemName(db, entry) {
		return db.gemNames.get(key(entry.gemSlug)) || db.gemNames.get(key(entry.name));
	}

	// Mobalytics lists groups in display order. PoB calculates group one.
	// Prefer a named attack/spell, then the most supported one, preserving ties.
	function primaryGroup(db, groups, title, equipment) {
		const words = value => ' ' + clean(value).toLowerCase().replace(/[^a-z0-9]+/g, ' ') + ' ';
		let best = -1, index = 0, set = 1;
		for (const [i, group] of groups.entries()) {
			const name = gemName(db, group.activeSkill);
			const effect = db.gems[name]?.[2];
			const weapons = db.damageSkills[effect];
			if (!weapons) continue;
			const score = (words(title).includes(words(name)) ? 100 : 0) + (group.subSkills?.filter(Boolean).length || 0);
			if (score <= best) continue;
			best = score;
			index = i;
			set = [1, 2, 3].find(n => weapons.some(w => key(w) === key(equipment?.mainHand?.['set' + n]?.commonItem?.itemClassSlug))) || 1;
		}
		if (index) groups.unshift(groups.splice(index, 1)[0]);
		return Number(groups[0]?.weaponSet?.match(/^set([123])$/)?.[1]) || set;
	}

	function makeSkills(db, groups, level, warn) {
		function gem(entry) {
			const name = gemName(db, entry);
			const fallback = clean(entry.name || entry.gemSlug?.replaceAll('-', ' '));
			if (!name) warn('Unrecognized gem ' + fallback);
			const [gemId, variantId, skillId, requirements] = db.gems[name] || [null, null, null, []];
			const auto = entry.gemType === 'SUPPORT' ? 1 : requirements.findLastIndex(min => min <= level) + 1;
			return element('Gem', { nameSpec: name || fallback, ...(gemId ? { gemId, variantId, skillId } : {}),
				level: Number(entry.level) || auto || 1, quality: Number(entry.quality) || 0, enabled: true });
		}
		return groups.map(g => {
			const enabled = n => !g.weaponSet || g.weaponSet === 'all' || g.weaponSet === 'set' + n;
			return element('Skill', { enabled: true, set1: enabled(1), set2: enabled(2), set3: enabled(3), mainActiveSkill: 1 },
				[g.activeSkill, ...(g.subSkills || [])].filter(Boolean).map(gem).join(''));
		}).join('');
	}

	// Some 1.0 uniques are missing from the bundled catalogue. The guide can
	// include the author's PoB too. Only reuse an equipped unique with the
	// same name and item level. Never merge trees, unrelated gear or stats.
	async function guideUniques(code, db) {
		const matches = new Map();
		if (typeof code !== 'string' || code.length > 262144 || !/^e[\w+/-]+={0,2}$/.test(code)) return matches;
		try {
			const bytes = Uint8Array.from(atob(code.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
			const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
			const chunks = [];
			let size = 0;
			const reader = stream.getReader();
			for (;;) {
				const { value, done } = await reader.read();
				if (done) break;
				size += value.length;
				if (size > 4194304) {
					await reader.cancel();
					return matches;
				}
				chunks.push(value);
			}
			const xml = await new Blob(chunks).text();
			if (/<!DOCTYPE/i.test(xml)) return matches;
			const items = new DOMParser().parseFromString(xml, 'application/xml').querySelector('PathOfBuilding2 > Items');
			if (!items) return matches;
			const active = items.getAttribute('activeItemSet') || '1';
			const set = [...items.querySelectorAll('ItemSet')].find(s => s.getAttribute('id') === active);
			const equipped = new Set([...set?.querySelectorAll('Slot') || []].map(slot => slot.getAttribute('itemId')));
			for (const item of items.querySelectorAll(':scope > Item')) {
				if (!equipped.has(item.getAttribute('id'))) continue;
				const lines = item.firstChild?.nodeValue?.trim().split(/\r?\n/);
				if (lines?.[0] !== 'Rarity: UNIQUE' || db.uniques[lines[1]] || !db.bases[lines[2]]) continue;
				const level = lines.find(line => line.startsWith('Item Level: '))?.slice(12);
				const index = lines.findIndex(line => line.startsWith('Implicits: '));
				if (!level || index < 0) continue;
				const mods = lines.slice(index + 1);
				const count = Number(lines[index].slice(11));
				if (!Number.isInteger(count) || count < 0 || count > mods.length) continue;
				const implicit = mods.slice(0, count).filter(line => !line.includes('{rune}'));
				const key = lines[1] + ':' + level;
				const raw = [...lines.slice(0, 3), 'Implicits: ' + implicit.length, ...implicit, ...mods.slice(count)].join('\n');
				matches.set(key, matches.has(key) && matches.get(key) !== raw ? null : raw);
			}
		} catch {
			// An optional linked export must not prevent conversion of the planner.
			matches.clear();
		}
		return matches;
	}

	function itemText(db, entry, warn) {
		const it = entry.commonItem;
		const name = clean(it.name);
		const stats = Object.fromEntries((it.stats || []).map(s => [s.name, Number(s.value)]));
		const unique = it.isUnique && (db.uniques[name] || db.guideUniques.get(name + ':' + stats['Item Level']));
		if (it.isUnique && !unique) {
			warn('Missing unique item ' + name);
			return;
		}
		const baseName = unique ? unique.split('\n')[2] : name;
		const base = db.bases[baseName];
		if (!base && !unique) warn('Unrecognized base ' + name);
		const [implicit, broad, specific] = base || [''];
		const mods = (it.explicitDescriptions || []).map(m => clean(m.description)).filter(Boolean);
		const magic = ['flask', 'charm'].includes(specific);
		const quality = 'Quality: ' + (stats.Quality || 0);
		const lines = [];
		if (unique) {
			lines.push(...unique.split('\n').filter(s => !/^(Quality|Armour|Energy Shield|Evasion|LevelReq|Item Level):/.test(s)));
		} else {
			if (!mods.length) lines.push('Rarity: NORMAL', name);
			else if (magic) lines.push('Rarity: MAGIC', name);
			// PoB2 requires both the rare name and base. The guide supplies only the base.
			else lines.push('Rarity: RARE', name, name);
			const implicits = implicit.split('\n').filter(Boolean);
			lines.push('Implicits: ' + implicits.length, ...implicits, ...mods);
		}
		const properties = [quality];
		for (const [field, label] of Object.entries({ 'Item Level': 'Item Level', Armour: 'Armour', 'Evasion Rating': 'Evasion', 'Energy Shield': 'Energy Shield' })) {
			if (stats[field]) properties.push(label + ': ' + stats[field]);
		}
		const runes = [];
		for (const r of entry.runes || []) {
			const rune = db.runeNames.get(key(r?.slug));
			if (rune) runes.push(rune);
			else if (r?.slug) warn('Unrecognized rune ' + r.slug);
		}
		const index = lines.findIndex(s => s.startsWith('Implicits: '));
		if (index < 0) throw Error('Could not read ' + name + '.');
		if (runes.length) {
			properties.push('Sockets: ' + runes.map(() => 'S').join(' '), ...runes.map(r => 'Rune: ' + r));
			const runeMods = runes.flatMap(r => [broad, specific].flatMap(slot => db.runes[r][slot] || []));
			lines[index] = 'Implicits: ' + (Number(lines[index].slice(11)) + runeMods.length);
			lines.splice(index + 1, 0, ...runeMods.map(m => '{enchant}{rune}' + m));
		}
		lines.splice(index, 0, ...properties);
		return lines.join('\n');
	}

	function makeGear(db, equipment, groups, items, warn) {
		const slots = [];
		function equip(slot, entry) {
			if (!entry?.commonItem) return;
			const text = itemText(db, entry, warn);
			if (!text) return;
			const id = items.length + 1;
			items.push(element('Item', { id }, escape(text)));
			slots.push(element('Slot', { name: slot, itemId: id }));
		}
		const names = { amulet: 'Amulet', belt: 'Belt', body: 'Body Armour', boots: 'Boots', gloves: 'Gloves',
			helmet: 'Helmet', leftRing: 'Ring 1', rightRing: 'Ring 2', extraRing: 'Ring 3', flask1: 'Flask 1', flask2: 'Flask 2' };
		for (const [field, name] of Object.entries(names)) equip(name, equipment[field]);
		for (let i = 1; i <= 6; i++) equip('Charm ' + i, equipment['charm' + i]);
		for (const [i, hand] of ['mainHand', 'offHand'].entries()) {
			const weapon = equipment[hand];
			if (!weapon) continue;
			const slot = 'Weapon ' + (i + 1);
			equip(slot, weapon.set1);
			const shared = groups.some(g => g.weaponSet === 'set2') && !equipment.mainHand?.set2?.commonItem;
			equip(slot + ' Swap', shared && !weapon.set2?.commonItem ? weapon.set1 : weapon.set2);
			equip(slot + ' Set 3', weapon.set3);
		}
		return slots.join('');
	}

	function makeConfig(db, title, choices) {
		const act = Number(title.match(/^Act (\d+)/i)?.[1]) || 6;
		return db.quests.map(([stage, name, area, options]) => {
			if (!options) return element('Input', { name, boolean: stage <= act });
			const rewards = choices.filter(c => c.reward && key(c.quest?.area).includes(key(area)));
			const option = options.find(o => rewards.some(c => key(c.reward.bakedDescription) === key(o)));
			return element('Input', { name, string: stage <= act && option ? option : 'None' });
		}).join('');
	}

	async function plannerCode(doc, variants, selected, path) {
		const db = await lookups();
		db.guideUniques = await guideUniques(doc.data.pobCode, db);
		const tags = Object.fromEntries(doc.tags.data.map(t => [t.groupSlug, t.name]));
		const labels = new Map(doc.content.flatMap(w => w.data?.childrenVariants || []).map(v => [String(v.id), v.title]));
		const titles = new Map();
		const used = new Set();
		const items = [], skills = [], sets = [], configs = [], trees = [];
		const notes = [clean(doc.data.name) + ' by ' + clean(doc.author?.name), 'https://mobalytics.gg' + path, '',
			'Select a loadout to switch stages. Missing levels are estimated from the tree. Unspecified rolls use PoB defaults.'];
		let active;
		for (const [index, v] of variants.entries()) {
			const id = index + 1;
			let title = clean(labels.get(String(v.id))).replace(/[{}]/g, '') || 'Variant ' + id;
			if (used.has(title)) title += ' (' + id + ')';
			used.add(title);
			titles.set(String(v.id), title);
			const warn = message => notes.push(title + ' - ' + message);
			const tree = makeTree(db, tags, v, title, warn, 'mobalytics');
			if (index === selected) active = tree;
			const groups = (v.skillGems?.gems || []).filter(g => g?.activeSkill);
			const weaponSet = primaryGroup(db, groups, title + ' ' + doc.data.name, v.equipment);
			trees.push(tree.xml);
			skills.push(element('SkillSet', { id, title }, makeSkills(db, groups, tree.level, warn)));
			sets.push(element('ItemSet', { id, title, weaponSet }, makeGear(db, v.equipment || {}, groups, items, warn)));
			configs.push(element('ConfigSet', { id, title }, makeConfig(db, title, doc.data.questRewards?.quests || [])));
		}
		const id = selected + 1;
		const build = [
			element('Build', { className: tags.class, ascendClassName: active.ascendancy, level: active.level, targetVersion: '0_1',
				characterLevelAutoMode: true, viewMode: 'TREE', mainSocketGroup: 1 }),
			element('Tree', { activeSpec: id }, trees.join('')),
			element('Skills', { activeSkillSet: id, defaultGemLevel: 'characterLevel' }, skills.join('')),
			element('Items', { activeItemSet: id }, items.join('') + sets.join('')),
			element('Config', { activeConfigSet: id }, configs.join('')),
			element('Notes', {}, escape([[...new Set(notes)].join('\n'), guideNotes(doc, titles)].filter(Boolean).join('\n\n')))
		];
		return compress('<?xml version="1.0" encoding="UTF-8"?>\n' + element('PathOfBuilding2', {}, build.join('\n')));
	}

	async function guideCode(path, request) {
		const doc = await guideFor(path, Boolean(request));
		if (location.pathname !== path) throw Error('The guide changed. Click again.');
		const variants = doc.data.buildVariants?.values || [];
		const selected = request?.variant === undefined ? selectedVariant(variants)
			: variants.findIndex(v => String(v.id) === request.variant);
		if (selected < 0) throw Error('This guide variant is unavailable.');
		const current = variants[selected];
		const hasPlanner = current?.passiveTree?.mainTree?.selectedSlugs?.length || current?.skillGems?.gems?.some(g => g?.activeSkill)
			|| Object.values(current?.equipment || {}).some(s => s?.commonItem || s?.set1?.commonItem);
		return hasPlanner ? plannerCode(doc, variants, selected, path) : doc.data.pobCode?.trim();
	}
