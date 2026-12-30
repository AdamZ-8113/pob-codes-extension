'use strict';

const toolbar = Boolean(browser.runtime.getManifest().action);
if (toolbar) {
	document.getElementById('action-label').textContent = 'Toolbar';
	const url = document.querySelector('.url');
	url.after(url.querySelector('img'));
}
const form = document.querySelector('form');
const fields = form.elements;
const sample = document.getElementById('sample');
const statusText = document.getElementById('saved');
for (const [key, label] of Object.entries(gestures)) {
	const row = document.createElement('label');
	const select = document.createElement('select');
	select.name = key;
	for (const [value, name] of Object.entries(actions)) select.add(new Option(name, value));
	row.append(label, select);
	document.getElementById('clicks').append(row);
}

function preview() {
	const floating = fields.placement.value === 'floating';
	const size = fields.size.valueAsNumber;
	const [vertical, horizontal] = fields.corner.value.split('-');
	document.querySelector('.preview').classList.toggle('address', !floating);
	fields.corners.disabled = fields.size.disabled = !floating;
	document.getElementById('pixels').value = size + ' px';
	sample.style.cssText = `width:${size}px;height:${size}px;${vertical}:20px;${horizontal}:20px`;
	document.getElementById('tip').textContent = floating
		? 'Right-click the floating button on a build page to return to these settings.'
		: toolbar ? 'Pin PoB Codes in the Chrome Extensions menu to keep it on the toolbar.'
		: 'Firefox controls the size and position of the address bar icon.';
	for (const key of Object.keys(gestures)) {
		fields[key].parentElement.hidden = toolbar && !floating && key !== 'clickAction';
	}
	document.getElementById('desktop-help').hidden = !Object.keys(gestures).some(key =>
		!fields[key].parentElement.hidden && fields[key].value === 'desktop');
	const title = buttonTitle(clickPreferences(), floating);
	sample.title = title;
	document.querySelector('.bar img').title = toolbar ? actions[fields.clickAction.value] : title;
}

function clickPreferences() {
	return Object.fromEntries(Object.keys(gestures).map(key => [key, fields[key].value]));
}

function display(prefs) {
	fields.placement.value = prefs.placement;
	fields.corner.value = prefs.corner;
	fields.size.value = prefs.size;
	for (const key of Object.keys(gestures)) fields[key].value = prefs[key];
	preview();
}

async function save() {
	try {
		await browser.storage.local.set({
			placement: fields.placement.value,
			corner: fields.corner.value,
			size: fields.size.valueAsNumber,
			...clickPreferences()
		});
		statusText.textContent = 'Settings saved';
	} catch {
		statusText.textContent = 'Could not save settings';
	}
}

form.addEventListener('input', preview);
form.addEventListener('change', save);
document.getElementById('reset').addEventListener('click', () => {
	display(defaults);
	save();
});
readPreferences().then(display);

const siteAccess = document.getElementById('site-access');
const siteList = document.getElementById('site-list');
const allowSites = document.getElementById('allow-sites');
const siteResult = document.getElementById('site-result');
let missing = [];

async function refreshSites() {
	const previous = missing;
	missing = await missingSites();
	if (missing.some(origin => !previous.includes(origin))) {
		siteAccess.open = true;
		siteResult.textContent = '';
	}
	siteAccess.classList.toggle('missing', missing.length > 0);
	document.getElementById('site-count').textContent =
		(permissionOrigins.length - missing.length) + ' of ' + permissionOrigins.length + ' allowed';
	allowSites.hidden = missing.length < 2;
	const viewer = new URL(viewerOrigins[0]).hostname;
	document.getElementById('site-help').textContent = missing.includes(viewerOrigins[0])
		? 'Allow ' + viewer + ' to open builds. Allow each build site where you want the button.'
		: 'Allow access on the sites where you want the PoB Codes button.';
	siteList.replaceChildren();
	for (const origin of permissionOrigins) {
		const row = document.createElement('div');
		const name = new URL(origin).hostname;
		const needsAccess = missing.includes(origin);
		const control = document.createElement(needsAccess ? 'button' : 'span');
		control.textContent = needsAccess ? 'Allow' : 'Allowed';
		if (needsAccess) {
			control.type = 'button';
			control.setAttribute('aria-label', 'Allow ' + name);
			control.addEventListener('click', () => requestSites([origin]));
		}
		row.append(name, control);
		siteList.append(row);
	}
}

async function requestSites(origins) {
	try {
		const granted = await browser.permissions.request({ origins });
		await refreshSites();
		siteResult.textContent = !granted ? 'Site access unchanged.'
			: missing.includes(viewerOrigins[0]) ? 'Access granted. Allow ' + new URL(viewerOrigins[0]).hostname + ' to open builds.'
			: 'Access granted. Return to the build and try again.';
	} catch {
		siteResult.textContent = 'Check site access in your browser’s extension settings.';
		await refreshSites();
	}
}
allowSites.addEventListener('click', () => requestSites(missing));
function onSiteChange({ origins }) {
	if (origins?.length) refreshSites();
}
browser.permissions.onAdded.addListener(onSiteChange);
browser.permissions.onRemoved.addListener(onSiteChange);

const clipboard = document.getElementById('clipboard');
const permission = { permissions: ['clipboardWrite'] };
const permissionStatus = document.getElementById('permission-status');
let allowed = false;
async function refreshAccess() {
	allowed = await browser.permissions.contains(permission);
	clipboard.textContent = allowed ? 'Remove clipboard access' : 'Allow clipboard writes';
	clipboard.disabled = false;
}
clipboard.addEventListener('click', async () => {
	clipboard.disabled = true;
	try {
		const changed = await (allowed ? browser.permissions.remove(permission) : browser.permissions.request(permission));
		permissionStatus.textContent = changed ? '' : 'Clipboard access unchanged.';
	} catch {
		permissionStatus.textContent = 'Could not change clipboard access.';
	} finally {
		await refreshAccess();
	}
});

async function refreshShortcuts() {
	for (const { name, shortcut } of await browser.commands.getAll()) {
		if (name === 'open-build' || name === 'copy-code') {
			document.getElementById(name).textContent = shortcut || 'Unassigned';
		}
	}
}
document.getElementById('shortcuts').addEventListener('click', async () => {
	try {
		if (toolbar) await browser.tabs.create({ url: 'chrome://extensions/shortcuts' });
		else await browser.commands.openShortcutSettings();
	} catch {
		const help = document.getElementById('shortcut-help');
		help.textContent = toolbar ? 'Open chrome://extensions/shortcuts in Chrome.'
			: 'In Firefox, open Add-ons and themes, then choose Manage Extension Shortcuts from the gear menu.';
		help.hidden = false;
	}
});
function refreshBrowserSettings() {
	refreshSites();
	refreshShortcuts();
	refreshAccess();
}
window.addEventListener('focus', refreshBrowserSettings);
// Returning from the browser's shortcut editor can activate the settings
// tab without changing window focus.
browser.tabs.getCurrent().then(tab => {
	if (!tab) return;
	browser.tabs.onActivated.addListener(({ tabId }) => {
		if (tabId === tab.id) refreshBrowserSettings();
	});
});
refreshBrowserSettings();
