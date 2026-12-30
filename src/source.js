// Executed in the clicked tab's isolated world.
(async () => {
	'use strict';
	const page = location.href;
	const path = location.pathname;
	let desktopSource;
	const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
	const exportLink = /^https:\/\/(?:pob\.codes\/b\/[\w-]+|pobb\.in\/(?:~[\w-]+\/)?[\w-]+|poe\.ninja\/poe[12]\/pob\/[\w-]+|maxroll\.gg\/poe\/pob\/[\w-]+)\/?$/;
	const maxPath = /^\/(poe2?)\/pob\/([\w-]+)\/?$/;

	function fields() {
		for (const field of document.querySelectorAll('textarea[readonly],input[readonly]')) {
			const text = field.value.trim();
			if (looksLikeCode(text)) return text;
		}
	}

	async function waitForExport(read, message, attempts = 36) {
		for (let n = 0; n < attempts; n++) {
			if (location.href !== page) throw Error('The page changed. Click again on the desired build.');
			const value = read();
			if (value) return value;
			await sleep(250);
		}
		throw Error(message);
	}

	// New character pages expose "Open in PoB" instead of a code field.
	// Follow the same fixed raw route as PoB's protocol handler. Compare
	// identifiers against the page so a stale link can't select another build.
	function ninjaCharacterExport() {
		const character = path.match(/\/(poe[12])\/(?:builds|profile)\/.+\/character\/([^/]+)\/([^/]+)\/?$/);
		if (!character) return;
		const [, game, account, name] = character;
		const scheme = game === 'poe2' ? 'pob2' : 'pob';
		const prefix = scheme + '://poeninja/overview/code?';
		const selection = new URLSearchParams(location.search);
		for (const link of document.querySelectorAll('a[href^="' + prefix + '"]')) {
			if (!link.href.startsWith(prefix)) continue;
			const query = link.href.slice(prefix.length);
			const params = ninjaExportParams(game, query);
			if (!params || params.get('snapshot') !== selection.get('snapshot')) continue;
			// Both games capitalize timeMachine only in the export link.
			if (params.get('timeMachine') !== selection.get('timemachine')) continue;
			// PoE1 omits the default experience ladder from the page URL.
			if (game === 'poe1' && (params.get('type') ?? 'exp') !== (selection.get('type') ?? 'exp')) continue;
			try {
				// The native link may encode non-ASCII names a second time.
				if (decodeURIComponent(params.get('account')) !== decodeURIComponent(account) ||
					decodeURIComponent(params.get('name')) !== decodeURIComponent(name)) continue;
			} catch {
				continue;
			}
			return 'https://poe.ninja/' + game + '/pob/raw/overview/code?' + query;
		}
	}

	async function poeNinja() {
		const value = await waitForExport(() => fields() || ninjaCharacterExport(),
			'No PoB code or Open in PoB link found. Wait for the character to load and try again.');
		if (looksLikeCode(value)) return value;
		const response = await fetch(value, {
			credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(12000)
		});
		if (!response.ok) throw Error('poe.ninja could not return the build. Try Copy PoB code on the character page.');
		const code = (await response.text()).trim();
		if (location.href !== page) throw Error('The page changed. Click again on the desired build.');
		if (!looksLikeCode(code)) throw Error('poe.ninja did not return a PoB code. Try Copy PoB code on the character page.');
		desktopSource = value;
		return code;
	}

	function linkedExport() {
		const content = document.querySelector('article') || document.querySelector('main');
		for (const link of content?.querySelectorAll('a[href]') || []) {
			if (exportLink.test(link.href) && !link.closest('[hidden],aside,nav')) return link.href.replace(/\/$/, '');
		}
	}

	async function maxroll() {
		const convert = globalThis.pobCodesPlanner;
		delete globalThis.pobCodesPlanner;
		const direct = path.match(maxPath);
		if (!direct && !/^\/poe2?\/(build-guides|planner)\//.test(path)) throw Error('Open a Maxroll build first.');
		const displayed = fields();
		if (displayed) return displayed;
		// Maxroll guides can have multiple variants. Prefer their main visible
		// PoB export widget over inline references to other setups.
		const source = direct || await waitForExport(() => {
			const links = [...document.querySelectorAll('main a[href*="/pob/"]')].filter(a =>
				a.origin === location.origin && maxPath.test(a.pathname) && !a.closest('[hidden],aside,nav'));
			const primary = links.find(a => a.closest('[class*="PobExport" i]') || /open in pob/i.test(a.textContent));
			return (primary || links[0])?.pathname.match(maxPath) || fields() || linkedExport() || convert;
		}, 'This Maxroll page has no PoB export. Look for a guide with an "Open in PoB" link.', 10);
		if (typeof source === 'function') return source(path);
		if (typeof source === 'string') return source;
		const [, game, id] = source;
		const response = await fetch('/' + game + '/api/pob/' + id, {
			credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(12000)
		});
		if (response.ok) {
			const raw = (await response.text()).trim();
			if (looksLikeCode(raw)) {
				desktopSource = 'https://maxroll.gg/' + game + '/pob/' + id;
				return raw;
			}
		}
		return waitForExport(fields, 'Maxroll did not return a PoB export for this build.');
	}

	async function mobalytics() {
		if (/^\/poe-2\/(?:profile\/[\w-]+\/)?builds\/[\w-]+\/?$/.test(path)) {
			const convert = globalThis.pobCodesPlanner;
			delete globalThis.pobCodesPlanner;
			return convert(path);
		}
		const slug = path.match(/^\/poe\/builds\/([\w-]+)\/?$/)?.[1];
		if (!slug) throw Error('Open a Mobalytics build guide first.');
		const marker = 'window.__PRELOADED_STATE__=';
		function read(text) {
			if (!text) return;
			const state = JSON.parse(text.slice(text.indexOf('=') + 1, text.lastIndexOf('}') + 1));
			for (const query of state.poeState?.apollo?.graphqlV2?.queries || []) {
				if (!query.queryKey?.includes(slug)) continue;
				for (const value of query.state?.data || []) {
					const docs = value?.game?.documents;
					const guide = (docs?.userGeneratedDocumentBySlug ?? docs?.userGeneratedDocumentBySlugifiedName)?.data?.data;
					if (guide?.pobCode) return guide.pobCode.trim();
				}
			}
		}
		const embedded = read([...document.scripts].find(s => s.text.startsWith(marker))?.text);
		if (embedded) return embedded;
		const visible = fields() || linkedExport();
		if (visible) return visible;
		const response = await fetch(path, { signal: AbortSignal.timeout(12000) });
		const html = await response.text();
		const start = html.indexOf(marker);
		return start < 0 ? null : read(html.slice(start, html.indexOf('</script>', start)));
	}

	async function solvedExile() {
		// The planner can export the active build even if the share is SEB1 or SEJ1.
		const ready = () => document.querySelector('[data-testid="desk-share-button"]:enabled');
		await waitForExport(ready,
			'Wait for the Solved Exile build to finish loading, then try again.', 80);
		// When the planner reports an incomplete import, preserve the author's
		// native export instead of re-exporting the incomplete copy. Never close
		// the warning, or substitute a saved share for someone's edited planner.
		if (document.querySelector('[data-testid="import-left-out"][role="dialog"]') &&
			document.querySelector('[data-testid="shared-guide-banner"]')) {
			const navigation = performance.getEntriesByType('navigation')[0]?.name;
			const id = /^https:\/\/app\.solvedexile\.com\/(?:b\/|poe[12]#b=)([\w-]{1,80})$/.exec(navigation)?.[1];
			if (id) {
				const response = await fetch('/b/' + id, { credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(12000) });
				if (response.ok) {
					const marker = 'window.__SE_SHARED_BUILD__=';
					const script = (await response.text()).split(marker)[1]?.split('</script>')[0];
					const ref = /"ref":\{"kind":"short","slug":"([\w-]+)"\}/.exec(script)?.[1];
					const original = /"code":"([\w+\/=-]+)"/.exec(script)?.[1];
					if (ref === id && looksLikeCode(original)) return original;
				}
			}
			throw Error('Solved Exile left out some parts. Review its warning before exporting.');
		}
		// Some public creator links open a blocking Library preview over the
		// loaded build. Don't dismiss the user's own Library or setup dialogs.
		const library = document.querySelector('[data-testid="library"][role="dialog"]');
		if (library?.querySelector('[data-testid="profile-build-row"][aria-pressed="true"] [data-testid="profile-build-linked"]')) {
			library.querySelector('[data-testid="library-close"]')?.click();
			await waitForExport(() => !library.isConnected, 'Close the Solved Exile Library and try again.', 12);
		}
		if (document.querySelector('[role="dialog"][aria-modal="true"]')) {
			throw Error('Open the desired build in the Solved Exile planner and close any dialogs first.');
		}
		const selector = '[data-testid="share-popover"]';
		const existing = document.querySelector(selector);
		const hide = document.createElement('style');
		hide.textContent = selector + ' { opacity: 0 !important; pointer-events: none !important; }';
		let more, toggle;
		try {
			if (!existing) {
				document.documentElement.append(hide);
				const share = await waitForExport(ready, 'Wait for the build to finish loading and try again.', 12);
				share.click();
			}
			const control = id => waitForExport(() => document.querySelector(selector + ' [data-testid="' + id + '"]:enabled'),
				'Could not open the Solved Exile export. Close any other dialogs and try again.', 16);
			const expand = async id => {
				const button = await control(id);
				if (button.getAttribute('aria-expanded') === 'true') return;
				button.click();
				return button;
			};
			more = await expand('share-popover-more');
			const format = await waitForExport(() => document.querySelector(selector + ' [data-testid="build-export-toggle-code"]') ||
				document.querySelector(selector + ' [data-testid="build-export-download"]:enabled'),
				'Solved Exile did not offer a PoB export.', 16);
			if (format.dataset?.testid === 'build-export-download') {
				const xml = await browser.runtime.sendMessage({ type: 'solved-xml', page });
				if (location.href !== page || typeof xml !== 'string' || xml.length > 8000000 ||
					!/^\s*(?:<\?xml[^>]*>\s*)?<PathOfBuilding2?(?:\s|>)/.test(xml)) {
					throw Error('Solved Exile did not generate a PoB XML export.');
				}
				const stream = new Blob([xml]).stream().pipeThrough(new CompressionStream('deflate'));
				// As in the PoE2 converter, slice a local copy. Firefox can deny
				// access to a stream buffer's constructor across script worlds.
				const bytes = Array.from(new Uint8Array(await new Response(stream).arrayBuffer()));
				let binary = '';
				for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.slice(i, i + 8192));
				return btoa(binary).replaceAll('+', '-').replaceAll('/', '_');
			}
			toggle = await expand('build-export-toggle-code');
			return await waitForExport(() => document.querySelector(selector + ' textarea[readonly][data-testid="build-export-code"]')?.value.trim(),
				'Solved Exile did not generate a PoB code for this build.');
		} finally {
			if (!existing) document.querySelector(selector + ' [data-testid="share-popover-close"]')?.click();
			else {
				toggle?.click();
				more?.click();
			}
			hide.remove();
		}
	}

	async function readBuild() {
		switch (location.hostname) {
			case 'mobalytics.gg': return mobalytics();
			case 'maxroll.gg': return maxroll();
			case 'app.solvedexile.com': return solvedExile();
			case 'pobb.in':
				if (!/^\/(?:~[\w-]+\/)?[\w-]+\/?$/.test(path)) throw Error('Open a specific pobb.in build.');
				return waitForExport(fields, 'No build code found on this pobb.in page.');
			case 'poe.ninja': return poeNinja();
			default: throw Error('Unsupported source.');
		}
	}

	// Never forward arbitrary input values or unrecognized links.
	async function validate(value) {
		if (value && exportLink.test(value)) return { payload: value.replace(/\/$/, '') };
		return validateBuildCode(value);
	}

	try {
		const result = await validate(await readBuild());
		return { page, ...result, desktopSource };
	} catch (error) {
		return { page, error: error.message };
	}
})();
