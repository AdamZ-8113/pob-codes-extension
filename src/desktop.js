'use strict';

// Injected only on the original build page. The browser gives
// no reliable success signal for external apps. Always leave a real link for
// a second click, even when the initial launch is denied without an error.
function launchDesktop(page, uri, code, viewer, active) {
	if (location.href !== page) return false;
	const id = 'pob-codes-desktop';
	document.getElementById(id)?.remove();
	const host = document.createElement('div');
	host.id = id;
	host.style.cssText = 'all:initial!important;position:fixed!important;z-index:2147483647!important;right:16px!important;top:16px!important';
	const shadow = host.attachShadow({ mode: 'closed' });
	const panel = document.createElement('div');
	panel.style.cssText = 'background:#191b22;color:white;border:1px solid #d4a857;border-radius:8px;padding:16px;font:15px/1.5 system-ui;max-width:min(380px,calc(100vw - 72px))';
	const title = document.createElement('strong');
	title.textContent = 'PoB Codes - Desktop PoB';
	const status = document.createElement('div');
	status.setAttribute('role', 'status');
	status.style.cssText = 'margin:6px 0 12px;color:#c3c9d3';
	const autoLaunch = uri && active && document.hasFocus();
	if (!uri) status.textContent = viewer ? 'Local builds can only open in the local viewer.'
		: 'Desktop import didn’t finish. You can still copy the build code.';
	else status.textContent = autoLaunch ? 'If Path of Building didn’t open, try again or choose another option.'
		: 'Your build is ready. Choose how to open it.';
	const controls = document.createElement('div');
	controls.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;padding-right:16px';
	const countdown = document.createElement('span');
	countdown.setAttribute('role', 'timer');
	countdown.style.cssText = 'position:absolute;right:12px;bottom:10px;color:#c3c9d3;font:12px/1 system-ui;font-variant-numeric:tabular-nums';
	function control(label, href) {
		const element = document.createElement(href ? 'a' : 'button');
		if (href) element.href = href;
		else element.type = 'button';
		element.textContent = label;
		element.style.cssText = 'padding:6px 10px;border:1px solid #536071;border-radius:6px;background:#232933;color:white;font:inherit;text-decoration:none;cursor:pointer';
		controls.append(element);
		return element;
	}
	const current = () => host.isConnected && location.href === page;
	const desktop = uri && control('Open in Desktop PoB', uri);
	if (desktop) {
		desktop.style.cssText += ';background:#352e21;color:#ffcf60;border-color:#c99e49';
		desktop.addEventListener('click', event => {
			if (!current()) event.preventDefault();
		});
	}
	const web = control('Open in PoB Codes', viewer);
	const copy = control('Copy PoB code');
	control('Dismiss').addEventListener('click', dismiss);
	if (viewer) {
		web.target = '_blank';
		web.rel = 'noopener noreferrer';
		web.addEventListener('click', event => {
			if (!current()) event.preventDefault();
		});
	} else {
		web.addEventListener('click', async event => {
			if (!event.isTrusted || !current() || web.disabled || !code) return;
			web.disabled = true;
			const opened = await browser.runtime.sendMessage({ type: 'open-web', page, code }).catch(() => false);
			if (opened) dismiss();
			else {
				status.textContent = 'Check access to pob.codes in settings, then try again.';
				web.disabled = false;
			}
		});
	}
	copy.addEventListener('click', async event => {
		if (!event.isTrusted || !current() || !code || !document.hasFocus()) return;
		try {
			await navigator.clipboard.writeText(code);
			status.textContent = 'PoB code copied';
		} catch {
			status.textContent = 'Could not copy. Allow clipboard writes in PoB Codes settings and try again.';
		}
	});
	panel.append(title, status, controls, countdown);
	shadow.append(panel);
	document.documentElement.append(host);
	const expires = performance.now() + 4000;
	let timer;
	function dismiss() {
		clearTimeout(timer);
		code = null;
		host.remove();
	}
	function tick() {
		const remaining = expires - performance.now();
		if (remaining <= 0 || !host.isConnected) return dismiss();
		const seconds = Math.ceil(remaining / 1000);
		countdown.textContent = seconds + 's';
		timer = setTimeout(tick, remaining - (seconds - 1) * 1000);
	}
	tick();
	if (autoLaunch) {
		try { desktop.click(); } catch { /* Keep the manual launch link available. */ }
	}
	return true;
}
