'use strict';

const home = 'https://pob.codes/';
const pending = new Map();
const working = new Set();
const manifest = browser.runtime.getManifest();
const sites = manifest.host_permissions;
const firefox = Boolean(manifest.page_action);
const logo = fetch(browser.runtime.getURL('pobfavicon.svg')).then(response => response.text());

function buildPage(url) {
	if (!url) return false;
	const { protocol, hostname, pathname } = new URL(url);
	if (protocol !== 'https:') return false;
	switch (hostname) {
		case 'mobalytics.gg': return /^\/(?:poe|poe-2(?:\/profile\/[\w-]+)?)\/builds\/[\w-]+\/?$/.test(pathname);
		case 'pobb.in': return /^\/(?:~[\w-]+\/)?[\w-]+\/?$/.test(pathname) && !/^\/(login|account|privacy)\/?$/.test(pathname);
		case 'poe.ninja': return /^\/(?:[^/]+\/)?(?:poe[12]\/)?(?:pob\/[\w-]+\/?$|(?:builds|profile)\/.+\/character\/.+)/.test(pathname);
		case 'maxroll.gg': return !/^\/poe2\/planner\/community-builds\/?$/.test(pathname) && /^\/poe2?\/(?:pob|build-guides|planner)\/[\w-]+\/?$/.test(pathname);
		// Solved Exile replaces shared /b/ links with the live planner URL.
		case 'app.solvedexile.com': return pathname === '/' || /^\/(?:poe[12](?:\/ptr)?|b\/[\w-]+)\/?$/.test(pathname);
		default: return false;
	}
}

async function showAction(tabId, prefs) {
	const action = firefox ? browser.pageAction : browser.action;
	if (prefs?.placement !== 'address') {
		if (firefox) return action.hide(tabId);
		await action.setTitle({ tabId, title: 'PoB Codes' });
		return action.disable(tabId);
	}
	await action.setTitle({ tabId, title: firefox ? buttonTitle(prefs, false) : actions[prefs.clickAction] });
	if (firefox) return action.show(tabId);
	return prefs.clickAction === 'disabled' ? action.disable(tabId) : action.enable(tabId);
}

async function updateButton(tab) {
	if (tab.discarded || !tab.url) return;
	const prefs = buildPage(tab.url) ? await readPreferences() : null;
	const addressBar = prefs?.placement === 'address';
	const floating = addressBar ? null : prefs;
	await Promise.all([
		showAction(tab.id, prefs),
		browser.scripting.executeScript({
			target: { tabId: tab.id }, func: setFloatingButton,
			args: [tab.url, floating, floating ? await logo : null, floating ? buttonTitle(floating, true) : null]
		})
	]);
}

// Route changes within a site can reuse the same document and tab.
function refreshTab(tab) {
	// Chrome has no URL filter for this event. Ignore tabs outside our host permissions.
	if (!tab.url || !sites.some(site => tab.url.startsWith(site.slice(0, -1)))) return;
	return updateButton(tab).catch(() => {});
}
function onTabUpdated(id, change, tab) {
	if (change.url || change.status === 'complete') return refreshTab(tab);
}
if (firefox) {
	browser.tabs.onUpdated.addListener(onTabUpdated, { urls: sites, properties: ['url', 'status'] });
	// Returning to an already loaded tab after reloading the add-on or
	// granting site access doesn't necessarily produce a navigation event.
	browser.tabs.onActivated.addListener(({ tabId }) =>
		browser.tabs.get(tabId).then(refreshTab).catch(() => {}));
} else {
	browser.tabs.onUpdated.addListener(onTabUpdated);
}

async function refreshButtons() {
	const tabs = await browser.tabs.query({ url: sites });
	await Promise.allSettled(tabs.map(updateButton));
}
browser.permissions.onAdded.addListener(({ origins }) => {
	if (origins?.length) return refreshButtons();
});

// The browser requires a user click for permissions.request(). Show the
// settings prompt once, only if install or startup finds missing site access.
let checkingAccess;
async function checkSiteSetup() {
	const { promptedForSites } = await browser.storage.local.get({ promptedForSites: false });
	if (promptedForSites || !(await missingSites()).length) return;
	await browser.runtime.openOptionsPage();
	await browser.storage.local.set({ promptedForSites: true });
}
function initializeButtons() {
	checkingAccess ??= checkSiteSetup().finally(() => { checkingAccess = null; });
	return Promise.allSettled([refreshButtons(), checkingAccess]);
}
browser.runtime.onInstalled.addListener(initializeButtons);
browser.runtime.onStartup.addListener(initializeButtons);
browser.storage.local.onChanged.addListener(changes => {
	if (Object.keys(changes).some(key => Object.hasOwn(defaults, key) || key === 'background')) return refreshButtons();
});

async function requireSiteAccess(origin) {
	if (await hasSiteAccess(origin)) return;
	await browser.runtime.openOptionsPage();
	throw Error('Allow ' + new URL(origin).hostname + ' in PoB Codes settings, then try again.');
}

// The current planner exports a detached XML download. Only consume the
// planner's new XML blob when that exact URL is used for a .xml download.
// Run in the page world for this one share action, restoring both methods
// before reading the file. Leave other links, downloads and the clipboard alone.
async function solvedXml(page) {
	if (location.href !== page || location.hostname !== 'app.solvedexile.com') return;
	const button = document.querySelector('[data-testid="share-popover"] [data-testid="build-export-download"]:enabled');
	if (!button) return;
	const urls = new Map();
	const create = URL.createObjectURL;
	const anchors = HTMLAnchorElement.prototype;
	const original = Object.getOwnPropertyDescriptor(anchors, 'click');
	const click = anchors.click;
	let finish, timer, file;
	const pendingXml = new Promise(resolve => { finish = resolve; });
	function track(blob) {
		const url = create.call(URL, blob);
		if (blob instanceof Blob && /^(application|text)\/xml\b/i.test(blob.type) && blob.size <= 8000000) urls.set(url, blob);
		return url;
	}
	function download() {
		const blob = urls.get(this.href);
		if (!blob || !/\.xml$/i.test(this.download) || location.href !== page) return click.call(this);
		finish(blob);
	}
	try {
		URL.createObjectURL = track;
		anchors.click = download;
		timer = setTimeout(() => finish(null), 4000);
		button.click();
		file = await pendingXml;
	} finally {
		clearTimeout(timer);
		if (URL.createObjectURL === track) URL.createObjectURL = create;
		if (anchors.click === download) {
			if (original) Object.defineProperty(anchors, 'click', original);
			else delete anchors.click;
		}
	}
	return file?.text();
}

// The web API accepts requests from pob.codes. Hand off to the one destination
// tab using a short-lived nonce. Keep the build out of URLs and disk storage.
function handleMessage(message, sender) {
	if (sender.frameId !== 0 || !sender.tab) return;
	if (buildPage(sender.url)) {
		if (message?.type === 'solved-xml' && sender.url === message.page &&
			new URL(sender.url).hostname === 'app.solvedexile.com') {
			return browser.scripting.executeScript({
				target: { tabId: sender.tab.id }, world: 'MAIN', func: solvedXml, args: [sender.url]
			}).then(([frame]) => frame?.result);
		}
		if (message?.type === 'options') return browser.runtime.openOptionsPage();
		if (message?.type === 'open-web' && message.page === sender.url) {
			// Use the exact export behind the desktop link, even if the planner
			// has changed since the first click.
			return validateBuildCode(message.code).then(({ payload }) => openBuild(sender.tab, payload, 'open'))
				.then(() => true, () => false);
		}
		if (message?.type === 'open-build') return activateButton(sender.tab, message);
		return;
	}
	if (!['take-build', 'desktop-result'].includes(message?.type) || sender.url !== home + '#' + message.key) return;
	const job = pending.get(message.key);
	if (!job) return;
	return job.tab.then(tab => {
		if (sender.tab.id !== tab.id || pending.get(message.key) !== job) return;
		if (message.type === 'desktop-result') {
			if (!job.finish || job.payload) return;
			pending.delete(message.key);
			job.finish(typeof message.id === 'string' && /^[\w-]{1,128}$/.test(message.id) ? message.id : null);
			return true;
		}
		if (!job.payload) return;
		const payload = job.payload;
		if (!job.finish) {
			pending.delete(message.key);
			return payload;
		}
		job.payload = null;
		return { payload, desktop: true };
	});
}

// The callback form keeps the channel open on Chrome versions without Promise replies.
browser.runtime.onMessage.addListener((message, sender, respond) => {
	const result = handleMessage(message, sender);
	if (!result) return;
	Promise.resolve(result).then(value => respond(value ?? null), () => respond(null));
	return true;
});

async function closeUploadTab(id, key) {
	// Never close a tab that has navigated away, even to another page on pob.codes.
	const current = await browser.tabs.get(id).catch(() => null);
	if (!current) return;
	const url = current.pendingUrl || current.url;
	if (url) {
		if (url !== home + '#' + key) return;
	} else {
		// Chrome can hide the URL for a content-script-only origin.
		const verified = await browser.tabs.sendMessage(id, { type: 'verify-upload', key }, { frameId: 0 }).catch(() => false);
		if (verified !== true) return;
	}
	await browser.tabs.remove(id).catch(() => {});
}

async function openBuild(tab, payload, action) {
	const desktop = action === 'desktop';
	const options = { active: tab.active && action === 'open', openerTabId: tab.id, index: tab.index + 1, windowId: tab.windowId };
	if (!desktop && home === 'https://pob.codes/' && /^https:\/\/pob\.codes\/b\/[\w-]+$/.test(payload)) {
		return browser.tabs.create({ ...options, url: payload });
	}
	// Without the homepage receiver the temporary fragment would never be consumed.
	await requireSiteAccess(viewerOrigins[0]);
	const key = 'pob-import-' + crypto.randomUUID();
	const url = home + '#' + key;
	const job = { tab: browser.tabs.create({ ...options, url }), payload };
	const result = desktop && new Promise(resolve => { job.finish = resolve; });
	pending.set(key, job);
	const timer = setTimeout(() => {
		pending.delete(key);
		job.finish?.(null);
	}, 30000);
	let destination;
	const removed = id => {
		if (id === destination.id || id === tab.id) job.finish(null);
	};
	try {
		destination = await job.tab;
		if (!desktop) return destination;
		browser.tabs.onRemoved.addListener(removed);
		return await result;
	} finally {
		if (desktop || !destination) {
			clearTimeout(timer);
			pending.delete(key);
		}
		if (desktop && destination) {
			browser.tabs.onRemoved.removeListener(removed);
			await closeUploadTab(destination.id, key);
		}
	}
}

function reportResult(message, success = false) {
	const notice = document.createElement('div');
	notice.setAttribute('role', success ? 'status' : 'alert');
	notice.style.cssText = 'position:fixed;z-index:2147483647;right:18px;top:16px;padding:14px 18px;max-width:400px;background:#191b22;color:#fff;border:1px solid #d4a857;border-radius:8px;font:15px/1.5 system-ui';
	notice.textContent = 'PoB Codes - ' + message;
	document.documentElement.append(notice);
	setTimeout(() => notice.remove(), success ? 2500 : 8500);
}

// Resolve a linked export without submitting it to the share API.
async function linkedCode(link) {
	const url = new URL(link);
	const id = url.pathname.split('/').at(-1);
	const game = url.pathname.split('/')[1];
	const raw = {
		'pobb.in': 'https://pobb.in/pob/' + id,
		'poe.ninja': 'https://poe.ninja/' + game + '/pob/raw/' + id,
		'maxroll.gg': 'https://maxroll.gg/poe/api/pob/' + id,
		'pob.codes': 'https://api.pob.codes/' + id + '/raw'
	}[url.hostname];
	try {
		if (!raw) throw Error();
		const response = await fetch(raw, { credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(12000) });
		if (!response.ok) throw Error();
		return await validateBuildCode((await response.text()).trim());
	} catch {
		throw Error('Could not read the linked PoB code. Open the build link and try again.');
	}
}

// PoB's desktop handlers accept site identifiers, not arbitrary URLs or XML.
// Only reuse an export when its game matches the validated build.
function desktopUri(source, game) {
	if (game !== 'poe1' && game !== 'poe2') return;
	const url = new URL(source);
	if (url.protocol !== 'https:' || url.port || url.username || url.password) return;
	const scheme = game === 'poe2' ? 'pob2://' : 'pob://';
	const path = url.pathname;
	if (url.hostname === 'pobb.in') {
		const id = path.match(/^\/(?:~[\w-]+\/)?([\w-]{1,128})\/?$/)?.[1];
		if (id) return scheme + 'pobbin/' + id;
	}
	if (url.hostname === 'pob.codes') {
		const id = path.match(/^\/b\/([\w-]{1,128})\/?$/)?.[1];
		if (id) return scheme + 'pobcodes/' + id;
	}
	if (url.hostname === 'maxroll.gg') {
		const match = path.match(/^\/(poe2?)\/pob\/([\w-]{1,128})\/?$/);
		if (match && (match[1] === 'poe2') === (game === 'poe2')) return scheme + 'maxroll/' + match[2];
	}
	if (url.hostname === 'poe.ninja') {
		const match = path.match(/^\/(poe[12])\/pob\/([\w-]{1,128})\/?$/);
		if (match?.[1] === game) return scheme + 'poeninja/' + match[2];
		// source.js has matched these fields to the current character and snapshot.
		if (path === '/' + game + '/pob/raw/overview/code' && ninjaExportParams(game, url.search.slice(1))) {
			return scheme + 'poeninja/overview/code' + url.search;
		}
	}
}

// Chrome's service worker has no clipboard. Write from the original tab in
// the extension's isolated world, and only while it is still the selected build.
async function copyCode(page, code) {
	const current = () => location.href === page && document.hasFocus();
	if (!current()) return false;
	const id = 'pob-codes-confirm-copy';
	document.getElementById(id)?.remove();
	try {
		await navigator.clipboard.writeText(code);
		return true;
	} catch {
		if (!current()) return false;
	}

	// A browser icon click or a slow export may lack page activation. Keep
	// the code in the isolated world until a fresh click, never in the DOM.
	const host = document.createElement('div');
	host.id = id;
	host.style.cssText = 'all:initial!important;position:fixed!important;z-index:2147483647!important;right:16px!important;top:16px!important';
	const shadow = host.attachShadow({ mode: 'closed' });
	const panel = document.createElement('div');
	panel.style.cssText = 'background:#191b22;color:white;border:1px solid #d4a857;border-radius:8px;padding:12px;font:15px/1.5 system-ui;max-width:320px';
	panel.setAttribute('role', 'status');
	const confirm = document.createElement('button');
	confirm.type = 'button';
	confirm.textContent = 'Copy PoB code';
	confirm.style.cssText = 'margin-left:12px;padding:6px 12px;border:1px solid #c99e49;border-radius:6px;background:#352e21;color:#ffcf60;font:inherit;cursor:pointer';
	const dismiss = document.createElement('button');
	dismiss.type = 'button';
	dismiss.textContent = 'Dismiss';
	dismiss.style.cssText = 'padding:6px;border:none;background:none;color:#d8dee8;font:inherit;cursor:pointer';
	const expire = () => {
		code = null;
		host.remove();
	};
	dismiss.addEventListener('click', expire);
	confirm.addEventListener('click', async event => {
		if (!event.isTrusted || !code || !host.isConnected || confirm.disabled) return;
		event.stopPropagation();
		confirm.disabled = true;
		if (!current()) return expire();
		try {
			await navigator.clipboard.writeText(code);
			panel.textContent = 'PoB Codes - PoB code copied';
			setTimeout(() => host.remove(), 2500);
		} catch {
			panel.textContent = 'Could not copy. Allow clipboard writes in PoB Codes settings and try again.';
		} finally {
			code = null;
		}
	});
	panel.append('PoB Codes', confirm, dismiss);
	shadow.append(panel);
	document.documentElement.append(host);
	setTimeout(expire, 30000);
	return 'confirm';
}

function sourceFiles(url) {
	const files = ['source.js'];
	if (url.hostname === 'mobalytics.gg' && url.pathname.startsWith('/poe-2/')) files.unshift('planner.js');
	if (url.hostname === 'maxroll.gg' && /^\/poe2\/(planner|build-guides)\//.test(url.pathname)) files.unshift('maxroll.js');
	return files;
}

async function activateButton(tab, { shift, ctrl, alt, middle } = {}) {
	const prefs = await readPreferences();
	const key = shift ? 'shiftAction' : ctrl ? 'ctrlAction' : alt ? 'altAction' : middle ? 'middleAction' : 'clickAction';
	return importBuild(tab, prefs[key]);
}

async function importBuild(tab, action) {
	if (!['open', 'background', 'copy', 'desktop'].includes(action) || !buildPage(tab?.url) || working.has(tab.id)) return;
	working.add(tab.id);
	const target = { tabId: tab.id };
	try {
		const url = new URL(tab.url);
		const files = sourceFiles(url);
		const [frame] = await browser.scripting.executeScript({ target, files });
		const { payload, error, page, game, desktopSource } = frame.result || {};
		if (error) throw Error(error);
		const current = await browser.tabs.get(tab.id);
		if (!payload || page !== tab.url || current.url !== page) throw Error('The build changed. Wait for it to load and click again.');
		if (action === 'copy' || action === 'desktop') {
			const linked = payload.startsWith('https://');
			const build = linked ? await linkedCode(payload) : { payload, game };
			const code = build.payload;
			if (action === 'desktop') {
				if (!['poe1', 'poe2'].includes(build.game)) throw Error('Could not identify the game for Desktop PoB.');
				let uri = desktopUri(linked ? payload : desktopSource || page, build.game);
				let viewer;
				if (!uri) {
					const latest = await browser.tabs.get(tab.id);
					if (!latest.active || latest.url !== page) throw Error('Return to the build and try again.');
					const id = await openBuild(latest, code, action);
					if (id) {
						viewer = home + 'b/' + id;
						// Only public IDs can be resolved by the desktop handlers.
						uri = desktopUri(viewer, build.game);
					}
				}
				const source = await browser.tabs.get(tab.id);
				if (source.url !== page || (source.pendingUrl && source.pendingUrl !== page)) return;
				const args = [page, uri || null, code, viewer || null, source.active];
				await browser.scripting.executeScript({ target, func: launchDesktop, args });
				return;
			}
			const [result] = await browser.scripting.executeScript({ target, func: copyCode, args: [page, code] });
			if (result?.result === 'confirm') return;
			if (!result?.result) throw Error('Could not copy the PoB code. Keep this tab active and retry, or allow clipboard access in PoB Codes settings.');
			await browser.scripting.executeScript({ target, func: reportResult, args: ['PoB code copied', true] });
		} else {
			await openBuild(current, payload, action);
		}
	} catch (error) {
		await browser.scripting.executeScript({ target, func: reportResult, args: [error.message] }).catch(() => {});
	} finally {
		working.delete(tab.id);
	}
}

if (firefox) browser.pageAction.onClicked.addListener((tab, { button, modifiers }) => {
	return activateButton(tab, {
		shift: modifiers.includes('Shift'), ctrl: modifiers.includes('Ctrl') || modifiers.includes('Command'),
		alt: modifiers.includes('Alt'), middle: button === 1
	});
});
else browser.action.onClicked.addListener(tab => activateButton(tab));

browser.commands.onCommand.addListener(async (command, tab) => {
	if (command !== 'open-build' && command !== 'copy-code') return;
	if (!tab) [tab] = await browser.tabs.query({ active: true, currentWindow: true });
	return importBuild(tab, command === 'copy-code' ? 'copy' : 'open');
});
