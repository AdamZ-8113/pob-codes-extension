'use strict';

// Runs in the extension's isolated world. Reading the build still requires a user click.
function setFloatingButton(page, prefs, logoSvg, title) {
	if (location.href !== page) return;
	const id = 'pob-codes-floating-button';
	globalThis.pobCodesButtonObserver?.disconnect();
	delete globalThis.pobCodesButtonObserver;
	const previous = document.getElementById(id);
	if (!prefs) {
		previous?.remove();
		return;
	}

	const [vertical, horizontal] = prefs.corner.split('-');
	const host = document.createElement('div');
	host.id = id;
	host.style.cssText = 'all:initial!important;position:fixed!important;z-index:2147483647!important;';
	host.style.setProperty(vertical, '20px', 'important');
	host.style.setProperty(horizontal, '20px', 'important');
	const shadow = host.attachShadow({ mode: 'closed' });
	const style = document.createElement('style');
	style.textContent = `
		button {
			display: block; box-sizing: border-box; padding: 3px; cursor: pointer;
			border: 1px solid #c8a955; border-radius: 23%; background: black;
			box-shadow: 0 3px 14px #0008, 0 0 0 1px #0007;
		}
		svg { width: 100%; height: 100%; display: block; pointer-events: none; }
		button:hover, button:focus-visible { outline: 2px solid #ffd700; outline-offset: 2px; }
		button:active { transform: scale(.96); }
		button[aria-busy=true] { opacity: .65; cursor: progress; }
	`;
	const button = document.createElement('button');
	button.type = 'button';
	button.setAttribute('aria-label', 'PoB Codes. ' + title);
	button.title = title;
	button.style.width = button.style.height = prefs.size + 'px';
	// Import the packaged artwork without exposing an extension URL to the page.
	const logo = new DOMParser().parseFromString(logoSvg, 'image/svg+xml').documentElement;
	button.append(document.importNode(logo, true));
	shadow.append(style, button);

	async function activate(event) {
		if (!event.isTrusted || button.hasAttribute('aria-busy')) return;
		event.preventDefault();
		event.stopPropagation();
		button.setAttribute('aria-busy', 'true');
		try {
			await browser.runtime.sendMessage({
				type: event.type === 'contextmenu' ? 'options' : 'open-build',
				shift: event.shiftKey, ctrl: event.ctrlKey || event.metaKey,
				alt: event.altKey, middle: event.button === 1
			});
		} finally {
			button.removeAttribute('aria-busy');
		}
	}
	button.addEventListener('click', activate);
	button.addEventListener('auxclick', event => { if (event.button === 1) activate(event); });
	button.addEventListener('contextmenu', activate);
	if (previous) previous.replaceWith(host);
	else document.documentElement.append(host);

	// A character page can rebuild its root after load. Watch only direct
	// children and restore the button once, without scanning the page.
	if (location.hostname === 'poe.ninja') {
		const observer = new MutationObserver(() => {
			if (host.isConnected) return;
			observer.disconnect();
			if (location.href === page && !document.getElementById(id)) document.documentElement.append(host);
		});
		observer.observe(document.documentElement, { childList: true });
		globalThis.pobCodesButtonObserver = observer;
	}
}
