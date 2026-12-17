// Run at document start, only for a destination opened by this extension.
// Use the site's first-party API, never its form, clipboard or page scripts.
(async () => {
	'use strict';
	const key = location.hash.slice(1);
	if (!/^pob-import-[a-f0-9-]{36}$/.test(key)) return;
	const root = document.documentElement;
	root.style.visibility = 'hidden';
	try {
		const payload = await browser.runtime.sendMessage({ type: 'take-build', key });
		if (!payload) {
			root.style.removeProperty('visibility');
			return;
		}
		window.stop();
		history.replaceState(null, '', '/');
		document.title = 'Opening build - PoB Codes';
		const response = await fetch('https://api.pob.codes/pob', {
			method: 'POST',
			headers: { 'x-pobcodes-client': 'web' },
			body: payload,
			credentials: 'omit',
			redirect: 'error',
			signal: AbortSignal.timeout(30000)
		});
		const result = await response.json().catch(() => null);
		if (!response.ok || typeof result?.id !== 'string' || !/^[\w-]{1,128}$/.test(result.id)) {
			throw Error(result?.error || 'PoB Codes could not import this build (HTTP ' + response.status + ').');
		}
		// Match the viewer's publicBuildId spelling for 11/20-character IDs.
		const id = /^(?:[\w-]{10}|[\w-]{19})_$/.test(result.id) ? result.id + '0' : result.id;
		location.replace('https://pob.codes/b/' + id);
	} catch (error) {
		const body = document.createElement('body');
		body.style.cssText = 'max-width:36rem;margin:15vh auto;padding:24px;font:16px/1.6 system-ui;background:#14151a;color:#f5f5f5';
		const heading = document.createElement('h2');
		heading.textContent = 'PoB Codes could not open this build';
		body.append(heading, error.message, document.createElement('p'), 'Return to the build and try again.');
		root.replaceChildren(body);
		document.title = 'Import failed - PoB Codes';
		root.style.removeProperty('visibility');
	}
})();
