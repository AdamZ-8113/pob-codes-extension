	// BEGIN shared PoE2 converter
	const pathPattern = /^\/poe-2\/builds\/([a-z0-9_-]+)\/?$/i;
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
				const doc = result?.game?.documents?.userGeneratedDocumentBySlug?.data;
				if (doc?.data) return doc;
			}
		}
	}

	async function guideFor(path) {
		const slug = path.match(pathPattern)[1];
		const marker = 'window.__PRELOADED_STATE__=';
		const embedded = [...document.scripts].find(s => s.text.startsWith(marker));
		const current = findGuide(embedded?.text, slug);
		if (current) return current;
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
			if (value.startsWith('activeVariantId,')) ids.push(value.split(',')[1]);
		});
		for (const tab of document.querySelectorAll('[role="tab"][aria-selected="true"][data-key]')) {
			ids.push(tab.dataset.key);
		}
		for (const id of ids) {
			const index = variants.findIndex(v => String(v.id) === id);
			if (index >= 0) return index;
		}
		return 0;
	}

	function makeTree(db, tags, variant, title, warn) {
		const cls = db.classes[tags.class];
		if (!cls) throw Error('This guide has no recognized PoE2 class.');
		const p = variant.passiveTree || {};
		const idOf = slug => Number(slug?.match(/^node-(\d+)$/)?.[1]);
		const group = name => (p[name]?.selectedSlugs || []).map(idOf).filter(Boolean);
		const sets = [1, 2, 3].map(i => group('set' + i + 'Tree'));
		const ascNodes = group('ascendancyTree');
		const asc = ascNodes.length ? cls.asc[tags.ascendancy] : [0, null, ''];
		if (!asc) throw Error('Unrecognized ascendancy for ' + tags.class + '.');
		const wanted = new Set([...group('mainTree'), ...ascNodes, ...sets.flat()]);
		const connected = new Set([cls.start, asc[1]].filter(Boolean));
		// Traverse only selected edges. An old passive can leave a disconnected island.
		for (const id of connected) {
			for (const other of db.links[id] || []) if (wanted.has(other)) connected.add(other);
		}
		const dropped = [...wanted].filter(id => !connected.has(id));
		if (dropped.length) warn('Missing or disconnected passives omitted: ' + dropped.join(', '));
		if (p.jewels && Object.keys(p.jewels).length) warn('Check jewel sockets manually.');
		if (p.choiceNodes && Object.keys(p.choiceNodes).length) warn('Check passive choices manually.');
		const attrs = { str: [], dex: [], int: [] };
		for (const choice of p.attributeNodes || []) {
			const id = idOf(choice.nodeSlug);
			if (connected.has(id) && db.attributes.has(id)) attrs[choice.attribute]?.push(id);
		}
		const nodes = [...connected].sort((a, b) => a - b);
		const skills = nodes.filter(id => id !== cls.start && id !== asc[1]);
		const url = base64(Uint8Array.from([0, 0, 0, 6, cls.id, asc[0], skills.length,
			...skills.flatMap(id => [id >> 8, id & 255]), 0, 0]));
		const children = [element('URL', {}, 'https://www.pathofexile.com/passive-skill-tree/' + url)];
		const counts = sets.map((set, i) => {
			const chosen = set.filter(id => connected.has(id));
			if (chosen.length) children.push(element('WeaponSet' + (i + 1), { nodes: chosen }));
			return chosen.length;
		});
		const sockets = (variant.socketItems || []).filter(s => connected.has(s.nodeId)).map(s => element('Socket', s));
		children.push(element('Sockets', {}, sockets.join('')), element('Overrides', {}, element('AttributeOverride',
			{ strNodes: attrs.str, dexNodes: attrs.dex, intNodes: attrs.int })));
		const xml = element('Spec', { title, treeVersion: db.version, classId: cls.id, classInternalId: cls.internal,
			ascendClassId: asc[0], ascendancyInternalId: asc[2], secondaryAscendClassId: 0, nodes, masteryEffects: '' }, children.join(''));
		const points = skills.length - ascNodes.filter(id => connected.has(id)).length
			- counts.reduce((a, b) => a + b, 0) + Math.max(...counts);
		let level = 1;
		for (const [i, act] of db.acts.entries()) {
			level = Math.min(100, Math.max(points + 1 - act.questPoints, act.level));
			if (!db.acts[i + 1] || level <= db.acts[i + 1].level) break;
		}
		return { xml, level, ascendancy: asc[0] ? tags.ascendancy : 'None' };
	}

	function makeSkills(db, groups, level, warn) {
		function gem(entry) {
			const name = db.gemNames.get(key(entry.gemSlug)) || db.gemNames.get(key(entry.name));
			const fallback = clean(entry.name || entry.gemSlug?.replaceAll('-', ' '));
			if (!name) warn('Unrecognized gem ' + fallback);
			const [gemId, variantId, skillId, requirements] = db.gems[name] || [null, null, null, []];
			const auto = entry.gemType === 'SUPPORT' ? 1 : requirements.findLastIndex(min => min <= level) + 1;
			return element('Gem', { nameSpec: name || fallback, ...(gemId ? { gemId, variantId, skillId } : {}),
				level: Number(entry.level) || auto || 1, quality: Number(entry.quality) || 0, enabled: true });
		}
		return groups.map(g => {
			const enabled = n => !g.weaponSet || g.weaponSet === 'set' + n;
			return element('Skill', { enabled: true, set1: enabled(1), set2: enabled(2), set3: enabled(3), mainActiveSkill: 1 },
				[g.activeSkill, ...(g.subSkills || [])].filter(Boolean).map(gem).join(''));
		}).join('');
	}

	function itemText(db, entry, title, warn) {
		const it = entry.commonItem;
		const name = clean(it.name);
		const stats = Object.fromEntries((it.stats || []).map(s => [s.name, Number(s.value)]));
		const unique = it.isUnique && db.uniques[name];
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
			else lines.push('Rarity: RARE', title, name);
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

	function makeGear(db, equipment, groups, title, items, warn) {
		const slots = [];
		function equip(slot, entry) {
			if (!entry?.commonItem) return;
			const text = itemText(db, entry, title, warn);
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
		const tags = Object.fromEntries(doc.tags.data.map(t => [t.groupSlug, t.name]));
		const titles = new Map(doc.content.flatMap(w => w.data?.childrenVariants || []).map(v => [v.id, v.title]));
		const used = new Set();
		const items = [], skills = [], sets = [], configs = [], trees = [];
		const notes = [clean(doc.data.name) + ' by ' + clean(doc.author?.name), 'https://mobalytics.gg' + path, '',
			'Select a loadout to switch stages. Missing levels are estimated from the tree. Unspecified rolls use PoB defaults.'];
		let active;
		for (const [index, v] of variants.entries()) {
			const id = index + 1;
			let title = clean(titles.get(v.id)).replace(/[{}]/g, '') || 'Variant ' + id;
			if (used.has(title)) title += ' (' + id + ')';
			used.add(title);
			const warn = message => notes.push(title + ' - ' + message);
			const tree = makeTree(db, tags, v, title, warn);
			if (index === selected) active = tree;
			const groups = (v.skillGems?.gems || []).filter(g => g?.activeSkill);
			const weaponSet = groups[0]?.weaponSet?.match(/^set([123])$/)?.[1] || 1;
			trees.push(tree.xml);
			skills.push(element('SkillSet', { id, title }, makeSkills(db, groups, tree.level, warn)));
			sets.push(element('ItemSet', { id, title, weaponSet }, makeGear(db, v.equipment || {}, groups, title, items, warn)));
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
			element('Notes', {}, escape([...new Set(notes)].join('\n')))
		];
		return compress('<?xml version="1.0" encoding="UTF-8"?>\n' + element('PathOfBuilding2', {}, build.join('\n')));
	}

	async function guideCode(path) {
		const doc = await guideFor(path);
		if (location.pathname !== path) throw Error('The guide changed. Click again.');
		const variants = doc.data.buildVariants?.values || [];
		const selected = selectedVariant(variants);
		const current = variants[selected];
		const hasPlanner = current?.passiveTree?.mainTree?.selectedSlugs?.length || current?.skillGems?.gems?.some(g => g?.activeSkill)
			|| Object.values(current?.equipment || {}).some(s => s?.commonItem || s?.set1?.commonItem);
		return hasPlanner ? plannerCode(doc, variants, selected, path) : doc.data.pobCode?.trim();
	}
