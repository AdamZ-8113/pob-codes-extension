// Never send the page or its embedded state to the caller.
'use strict';

function localGuidePage(url) {
	if (url.length > 2048 || !/^https:\/\/(?:mobalytics\.gg|maxroll\.gg|poe\.ninja|pobb\.in|app\.solvedexile\.com)\//.test(url)) return false;
	if (url.startsWith('https://app.solvedexile.com/')) return /^https:\/\/app\.solvedexile\.com\/b\/[\w-]{1,80}$/.test(url);
	return buildPage(url);
}

function sameGuide(url, requested) {
	if (!url) return false;
	const actual = new URL(url);
	const expected = new URL(requested);
	if (actual.origin !== expected.origin || actual.pathname.replace(/\/$/, '') !== expected.pathname) return false;
	if (actual.hostname !== 'poe.ninja') return true;
	if (actual.searchParams.get('snapshot') !== expected.searchParams.get('snapshot')) return false;
	if (actual.searchParams.get('timemachine') !== expected.searchParams.get('timemachine')) return false;
	return !actual.pathname.includes('/poe1/') ||
		(actual.searchParams.get('type') ?? 'exp') === (expected.searchParams.get('type') ?? 'exp');
}

// Solved Exile replaces /b/<id> with the planner path. The original navigation
// survives replaceState. Never read an unrelated planner or a failed import.
async function solvedPage(tab, request, ready) {
	if (!request.url.startsWith('https://app.solvedexile.com/b/') ||
		!/^https:\/\/app\.solvedexile\.com\/(?:poe[12](?:\/ptr)?\/?)?(?:[?#].*)?$/.test(tab.url)) return false;
	const [frame] = await browser.scripting.executeScript({
		target: { tabId: tab.id }, injectImmediately: true, args: [request.url, ready],
		func: (url, ready) => {
			const navigation = performance.getEntriesByType('navigation')[0]?.name;
			const id = url.split('/').at(-1);
			if (location.hash.startsWith('#b=') && location.hash !== '#b=' + id) return false;
			if (navigation !== url && !['poe1', 'poe2'].some(game => navigation === location.origin + '/' + game + '#b=' + id)) return false;
			return !ready || Boolean(document.querySelector('[data-testid="shared-guide-banner"]') &&
				document.querySelector('[data-testid="desk-share-button"]:enabled'));
		}
	});
	return frame?.result === true;
}

// Pass the pasted variant to the same converter and source.js validation
// as the button. The fresh tab's canonical URL does not contain the variant.
function selectLocalVariant(request) {
	const convert = globalThis.pobCodesPlanner;
	globalThis.pobCodesPlanner = path => {
		if (location.origin + path.replace(/\/$/, '') !== request.url) throw Error('The guide changed. Try again.');
		return convert(path, request);
	};
}

async function readLocalGuide(tabId, request, cancelled, onWaiting) {
	const target = { tabId };
	let waiting = false, activatedPlanner = false;
	const opened = Date.now();
	while (!cancelled()) {
		const tab = await browser.tabs.get(tabId);
		// Firefox can report a complete blank tab before the first navigation starts.
		const initial = (!tab.url || tab.url === 'about:blank') && Date.now() - opened < 3000;
		const solved = request.url.startsWith('https://app.solvedexile.com/');
		const matches = sameGuide(tab.url, request.url);
		if (!initial && tab.status === 'complete' && !matches && !(await solvedPage(tab, request, false))) {
			return { error: 'This link redirected away from the build. Open the guide and use its PoB Codes button.' };
		}
		if (solved || !request.url.startsWith('https://mobalytics.gg/')) {
			const ready = solved ? !initial && await solvedPage(tab, request, true) : matches && tab.status === 'complete';
			// Firefox can suspend Solved Exile's calculation until the planner
			// becomes visible. Only activate our own, still-matching share once.
			if (solved && firefox && !ready && !activatedPlanner && !tab.active && tab.status === 'complete' &&
				Date.now() - opened >= 4000 && await solvedPage(tab, request, false) && !cancelled()) {
				activatedPlanner = true;
				await browser.tabs.update(tabId, { active: true });
			}
			if (ready && !cancelled()) {
				const files = sourceFiles(new URL(request.url));
				const [frame] = await browser.scripting.executeScript({ target, files });
				const source = frame?.result;
				const current = await browser.tabs.get(tabId);
				if (!source || source.page !== current.url || !(solved ? await solvedPage(current, request, true) : sameGuide(current.url, request.url))) {
					throw Error('The build changed. Try again.');
				}
				return source.payload ? { code: source.payload } : { error: source.error || 'No PoB export found.' };
			}
		} else if (matches) {
			// Embedded planner data is ready before ads and video finish loading.
			const [check] = await browser.scripting.executeScript({
				target, injectImmediately: true, func: () => {
					if (document.readyState === 'loading') return null;
					if ([...document.scripts].some(s => s.text.startsWith('window.__PRELOADED_STATE__='))) return true;
					if (document.querySelector('#challenge-running, #challenge-form, [src*="challenges.cloudflare.com"]') ||
						/just a moment|security verification|verify you are human/i.test(document.title)) return false;
					return document.readyState === 'complete' ? 'unsupported' : null;
				}
			}).catch(error => {
				if (tab.status === 'loading') return [];
				throw error;
			});
			if (cancelled()) return;
			if (check?.result === 'unsupported') {
				return { error: 'No Mobalytics build data found. Open a public guide and try its PoB Codes button.' };
			}
			if (check?.result === true) {
				if (request.url.startsWith('https://mobalytics.gg/poe-2/')) {
					await browser.scripting.executeScript({ target, injectImmediately: true, files: ['planner.js'] });
					await browser.scripting.executeScript({ target, injectImmediately: true, func: selectLocalVariant, args: [request] });
				}
				const [frame] = await browser.scripting.executeScript({ target, injectImmediately: true, files: ['source.js'] });
				const source = frame?.result;
				if (!sameGuide(source?.page, request.url) || !sameGuide((await browser.tabs.get(tabId)).url, request.url)) {
					throw Error('The guide changed. Try again.');
				}
				return source.payload ? { code: source.payload } : { error: source.error || 'No PoB export found.' };
			}
			// Leave any browser verification to the user. Never reload or resubmit the page.
			if (check?.result === false && !waiting) {
				waiting = true;
				onWaiting();
				await browser.tabs.update(tabId, { active: true });
			}
		}
		await new Promise(resolve => setTimeout(resolve, waiting ? 1500 : 300));
	}
}

browser.runtime.onConnect.addListener(port => {
	const sender = port.sender;
	if (port.name !== 'local-guide' || sender?.frameId !== 0 || !sender.tab ||
		!/^https:\/\/pob\.codes\/(?:[?#].*)?$/.test(sender.url)) return;
	let started = false, closed = false;
	port.onDisconnect.addListener(() => { closed = true; });
	port.onMessage.addListener(async request => {
		if (started || closed) return;
		started = true;
		if (typeof request?.url !== 'string' || !localGuidePage(request.url) ||
			(request.variant !== undefined && (typeof request.variant !== 'string' || !/^[\w-]{1,256}$/.test(request.variant)))) {
			port.postMessage({ error: 'Unsupported build link.' });
			return;
		}
		let tab, timer, result, verifying = false;
		try {
			const origin = new URL(request.url).origin + '/*';
			if (!await hasSiteAccess(origin)) {
				await browser.runtime.openOptionsPage();
				result = { error: 'Allow ' + new URL(origin).hostname + ' in PoB Codes settings, then try again.' };
				return;
			}
			if (closed) return;
			tab = await browser.tabs.create({
				url: request.url, active: false, openerTabId: sender.tab.id, windowId: sender.tab.windowId
			});
			result = await Promise.race([
				readLocalGuide(tab.id, request, () => closed, () => {
					verifying = true;
					port.postMessage({ waiting: true });
				}),
				new Promise(resolve => {
					timer = setTimeout(() => resolve({ error: verifying
						? 'Mobalytics verification timed out. Open the guide, finish verification and click its PoB Codes button.'
						: 'Import timed out. Open the build and use its PoB Codes button.' }), 90000);
				})
			]);
		} catch {
			const open = tab && await browser.tabs.get(tab.id).catch(() => null);
			result = { error: tab && !open ? 'The build tab was closed. Keep it open until the import finishes.'
				: 'Could not read the build. Allow PoB Codes access to the build site and try again.' };
		} finally {
			clearTimeout(timer);
			const disconnected = closed;
			closed = true;
			if (tab) {
				// Never close a tab the user has navigated elsewhere.
				const current = await browser.tabs.get(tab.id).catch(() => null);
				if (sameGuide(current?.pendingUrl || current?.url, request.url) ||
					(current && !current.pendingUrl && await solvedPage(current, request, false).catch(() => false))) {
					await browser.tabs.remove(tab.id).catch(() => {});
				}
			}
			if (!disconnected && result) port.postMessage(result);
		}
	});
});
