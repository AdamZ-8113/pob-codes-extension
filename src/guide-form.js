// A real form interaction authorizes a single request.
// String event details can cross Firefox's content script boundary.
(() => {
	'use strict';
	if (window !== top || !/^https:\/\/pob\.codes\/(?:[?#].*)?$/.test(location.href)) return;

	let input, busy = false;
	function authorize(event) {
		if (!event.isTrusted || busy) return;
		const field = event.type === 'click'
			? event.target.closest?.('.build-code-form-submit')?.form?.querySelector('.code-area')
			: event.key === 'Enter' && !event.shiftKey && !event.repeat && !event.isComposing &&
				event.target.closest?.('.build-code-form .code-area');
		if (!field) return;
		input = field.value.trim();
		setTimeout(() => { input = null; }, 0);
	}
	window.addEventListener('click', authorize, true);
	window.addEventListener('keydown', authorize, true);
	window.addEventListener('pob-codes:guide-version', () => {
		if (!input || busy || location.pathname !== '/') return;
		try {
			window.dispatchEvent(new CustomEvent('pob-codes:guide-ready', { detail: browser.runtime.getManifest().version }));
		} catch { /* A reloaded extension needs a fresh page. */ }
	});

	window.addEventListener('pob-codes:local-guide', event => {
		if (event.defaultPrevented || !input || busy || location.pathname !== '/' || typeof event.detail !== 'string') return;
		let request, url;
		try {
			request = JSON.parse(event.detail);
			url = new URL(input.includes('://') ? input : 'https://' + input);
		} catch { return; }
		if (!request || !/^[a-f0-9-]{36}$/.test(request.id) || url.protocol !== 'https:' ||
			url.username || url.password || url.port) return;
		const host = url.hostname.replace(/^www\./, '');
		const path = url.pathname.replace(/\/$/, '');
		let requested = 'https://' + host + path;
		let variant;
		if (host === 'mobalytics.gg') {
			url.searchParams.forEach(value => {
				variant ??= /^activeVariantId,([\w-]+)$/.exec(value)?.[1];
			});
		} else if (host === 'app.solvedexile.com' && (!path || /^\/poe[12](?:\/ptr)?$/.test(path))) {
			const id = /^#b=([\w-]{1,80})$/.exec(url.hash)?.[1];
			if (!id) return;
			requested = 'https://app.solvedexile.com/b/' + id;
		} else if (host === 'poe.ninja') {
			requested += url.search;
		} else if (!['app.solvedexile.com', 'maxroll.gg', 'pobb.in'].includes(host)) return;
		if (request.url !== requested || variant !== request.variant) return;

		input = null;
		busy = true;
		event.preventDefault();
		const reply = detail => window.dispatchEvent(new CustomEvent('pob-codes:local-result:' + request.id, { detail }));
		let port;
		function finish(value) {
			if (!busy) return;
			busy = false;
			window.removeEventListener('pagehide', cancel);
			try { port?.disconnect(); } catch { /* The extension may have reloaded. */ }
			reply(value);
		}
		function cancel() { finish('error:Import cancelled.'); }
		try {
			port = browser.runtime.connect({ name: 'local-guide' });
			window.addEventListener('pagehide', cancel);
			port.onDisconnect.addListener(() => finish('error:Extension disconnected. Reload PoB Codes and try again.'));
			port.onMessage.addListener(message => {
				if (message.waiting) reply('waiting');
				else finish(message.error ? 'error:' + message.error : message.code);
			});
			port.postMessage({ url: request.url, variant });
		} catch {
			finish('error:Refresh PoB Codes to reconnect the extension.');
		}
	});
})();
