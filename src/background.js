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
		case 'mobalytics.gg': return /^\/poe(?:-2)?\/builds\/[\w-]+\/?$/.test(pathname);
		case 'pobb.in': return /^\/(?:~[\w-]+\/)?[\w-]+\/?$/.test(pathname) && !/^\/(login|account|privacy)\/?$/.test(pathname);
		case 'poe.ninja': return /^\/(?:[^/]+\/)?(?:poe[12]\/)?(?:pob\/[\w-]+\/?$|(?:builds|profile)\/.+\/character\/.+)/.test(pathname);
		case 'maxroll.gg': return /^\/poe2?\/(?:pob|build-guides|planner)\/[\w-]+\/?$/.test(pathname);
		// Solved Exile replaces shared /b/ links with the live planner URL.
		case 'app.solvedexile.com': return pathname === '/' || /^\/(?:poe[12](?:\/ptr)?|b\/[\w-]+)\/?$/.test(pathname);
		default: return false;
	}
}

function showAction(tabId, visible) {
	if (firefox) return visible ? browser.pageAction.show(tabId) : browser.pageAction.hide(tabId);
	return visible ? browser.action.enable(tabId) : browser.action.disable(tabId);
}

async function updateButton(tab) {
	if (tab.discarded || !tab.url) return;
	const prefs = buildPage(tab.url) ? await readPreferences() : null;
	const addressBar = prefs?.placement === 'address';
	const floating = addressBar ? null : prefs;
	await Promise.all([
		showAction(tab.id, addressBar),
		browser.scripting.executeScript({
			target: { tabId: tab.id }, func: setFloatingButton, args: [tab.url, floating, floating ? await logo : null]
		})
	]);
}

// Route changes within a site can reuse the same document and tab.
function onTabUpdated(id, change, tab) {
	if (!change.url && change.status !== 'complete') return;
	// Chrome has no URL filter for this event. Ignore tabs outside our host permissions.
	if (!tab.url || !sites.some(site => tab.url.startsWith(site.slice(0, -1)))) return;
	updateButton(tab).catch(() => {});
}
if (firefox) browser.tabs.onUpdated.addListener(onTabUpdated, { urls: sites, properties: ['url', 'status'] });
else browser.tabs.onUpdated.addListener(onTabUpdated);

async function refreshButtons() {
	const tabs = await browser.tabs.query({ url: sites });
	await Promise.allSettled(tabs.map(updateButton));
}
browser.runtime.onInstalled.addListener(refreshButtons);
browser.runtime.onStartup.addListener(refreshButtons);
browser.storage.local.onChanged.addListener(refreshButtons);

// The web API accepts requests from pob.codes. Hand off to the one destination
// tab using a short-lived nonce. Keep the build out of URLs and disk storage.
function handleMessage(message, sender) {
	if (sender.frameId !== 0 || !sender.tab) return;
	if (buildPage(sender.url)) {
		if (message?.type === 'options') return browser.runtime.openOptionsPage();
		if (message?.type === 'open-build') return importBuild(sender.tab, message.background);
		return;
	}
	if (message?.type !== 'take-build' || sender.url !== home + '#' + message.key) return;
	const job = pending.get(message.key);
	if (!job) return;
	return job.tab.then(tab => {
		if (sender.tab?.id !== tab.id || !pending.delete(message.key)) return;
		return job.payload;
	});
}

// The callback form keeps the channel open on Chrome versions without Promise replies.
browser.runtime.onMessage.addListener((message, sender, respond) => {
	const result = handleMessage(message, sender);
	if (!result) return;
	Promise.resolve(result).then(value => respond(value ?? null), () => respond(null));
	return true;
});

async function openBuild(tab, payload, background) {
	const options = { active: tab.active && !background, openerTabId: tab.id, index: tab.index + 1, windowId: tab.windowId };
	if (/^https:\/\/pob\.codes\/b\/[\w-]+$/.test(payload)) {
		return browser.tabs.create({ ...options, url: payload });
	}
	const key = 'pob-import-' + crypto.randomUUID();
	const destination = browser.tabs.create({ ...options, url: home + '#' + key });
	pending.set(key, { tab: destination, payload });
	setTimeout(() => pending.delete(key), 30000);
	try {
		return await destination;
	} catch (error) {
		pending.delete(key);
		throw error;
	}
}

function reportError(message) {
	const notice = document.createElement('div');
	notice.setAttribute('role', 'alert');
	notice.style.cssText = 'position:fixed;z-index:2147483647;right:18px;top:16px;padding:14px 18px;max-width:400px;background:#191b22;color:#fff;border:1px solid #d4a857;border-radius:8px;font:15px/1.5 system-ui';
	notice.textContent = 'PoB Codes - ' + message;
	document.documentElement.append(notice);
	setTimeout(() => notice.remove(), 8500);
}

async function importBuild(tab, forceBackground) {
	if (!buildPage(tab.url) || working.has(tab.id)) return;
	working.add(tab.id);
	const target = { tabId: tab.id };
	try {
		const url = new URL(tab.url);
		const planner = url.hostname === 'mobalytics.gg' && url.pathname.startsWith('/poe-2/builds/');
		const maxroll = url.hostname === 'maxroll.gg' && /^\/poe2\/(planner|build-guides)\//.test(url.pathname);
		const files = ['source.js'];
		if (planner || maxroll) files.unshift(maxroll ? 'maxroll.js' : 'planner.js');
		const [frame] = await browser.scripting.executeScript({ target, files });
		const { payload, error, page } = frame.result || {};
		if (error) throw Error(error);
		const current = await browser.tabs.get(tab.id);
		if (!payload || page !== tab.url || current.url !== page) throw Error('The build changed. Wait for it to load and click again.');
		const prefs = await readPreferences();
		await openBuild(current, payload, forceBackground || prefs.background);
	} catch (error) {
		await browser.scripting.executeScript({ target, func: reportError, args: [error.message] }).catch(() => {});
	} finally {
		working.delete(tab.id);
	}
}

if (firefox) browser.pageAction.onClicked.addListener((tab, click) => {
	const background = click.button === 1 || click.modifiers.some(key => key === 'Ctrl' || key === 'Command');
	return importBuild(tab, background);
});
else browser.action.onClicked.addListener(tab => importBuild(tab, false));
