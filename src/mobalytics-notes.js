	// Render authored Lexical fields only. Unlinked widgets can be remnants
	// of older variants. Never serialize the page, comments or account data.
	function guideNotes(doc, titles) {
		const widgets = new Map(doc.content.map(widget => [widget.id, widget.data]));
		const seen = new Set();
		const sections = [];
		const list = value => Array.isArray(value) ? value : [];
		const text = value => typeof value === 'string' ? value : '';

		function rich(node, depth = 0) {
			if (!node || depth > 40) return '';
			if (node.type === 'text') return text(node.text);
			if (node.type === 'static-data-widget') return text(node.label);
			if (node.type === 'linebreak') return '\n';
			const parts = list(node.children).map(child => rich(child, depth + 1));
			if (node.type === 'list') {
				const ordered = node.listType === 'number' || node.tag === 'ol';
				return '\n' + parts.map((part, i) => {
					const prefix = ordered ? (Number(node.start) || 1) + i + '. ' : '- ';
					return part.trim() ? prefix + part.trim() : '';
				}).filter(Boolean).join('\n') + '\n';
			}
			const body = parts.join('');
			if (node.type === 'link' && /^https?:\/\//i.test(text(node.url)) && node.url !== body) {
				return body ? body + ' (' + node.url + ')' : node.url;
			}
			if (node.type === 'heading') return '\n' + body + '\n';
			return node.type === 'paragraph' ? body + '\n' : body;
		}

		function add(title, field) {
			const value = field?.value ?? field;
			const body = (text(value) || rich(value?.root)).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '')
				.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
			if (body) sections.push([title, body].filter(Boolean).join('\n'));
		}

		function visit(ids, stage = '', depth = 0) {
			if (depth > 40) return;
			for (const id of list(ids)) {
				const data = widgets.get(id);
				if (!data || seen.has(id)) continue;
				seen.add(id);
				const title = [stage, clean(data.title)].filter(Boolean).join(' - ');
				for (const [field, value] of Object.entries(data)) {
					if (/^(?:simplifiedContent|optionalSubTitleV2|(?:description|subTitle)Poe(?:2)?(?:Equipment|SkillGems|PassiveTree|AtlasTree|QuestRewards|Squire)|subTitleStrengthsAndWeaknesses)$/.test(field)) {
						add(title, value);
					}
				}
				add('Strengths', data.strengths);
				add('Weaknesses', data.weaknesses);
				if (/^https?:\/\//i.test(text(data.videoUrl))) add(title, data.videoUrl);
				visit(data.childrenIds, stage, depth + 1);
				for (const variant of list(data.childrenVariants)) {
					const name = titles.get(String(variant.id));
					if (!name) continue;
					add(name, variant.description);
					visit(variant.childrenIds, name, depth + 1);
				}
			}
		}
		visit(doc.data.childrenIds ?? [...widgets.keys()]);
		for (const variant of doc.data.buildVariants.values) {
			for (const item of list(variant.equipment?.priorityList)) {
				if (!item.isExcluded && item.notes) add(titles.get(String(variant.id)) + ' - ' + clean(item.name), item.notes);
			}
		}
		const notes = sections.join('\n\n');
		const limit = 96 * 1024;
		const bytes = new TextEncoder().encode(notes);
		if (bytes.length <= limit) return notes;
		return new TextDecoder().decode(bytes.subarray(0, limit), { stream: true }).trimEnd()
			+ '\n\nNotes shortened. See the original guide for the rest.';
	}
