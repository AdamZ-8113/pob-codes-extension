'use strict';

// Firefox exposes the homepage content script as a revocable site grant,
// even though its match is separate from the five build-site permissions.
const extensionManifest = browser.runtime.getManifest();
const viewerOrigins = extensionManifest.content_scripts[0].matches.map(match =>
	extensionManifest.page_action ? new URL(match).origin + '/*' : match);
const permissionOrigins = [...viewerOrigins, ...extensionManifest.host_permissions];

function hasSiteAccess(origin) {
	return browser.permissions.contains({ origins: [origin] });
}

async function missingSites() {
	const allowed = await Promise.all(permissionOrigins.map(hasSiteAccess));
	return permissionOrigins.filter((origin, i) => !allowed[i]);
}

const defaults = {
	placement: 'floating', corner: 'bottom-right', size: 48,
	clickAction: 'open', shiftAction: 'copy', ctrlAction: 'background',
	altAction: 'desktop', middleAction: 'background'
};
const gestures = {
	clickAction: 'Left-click', shiftAction: 'Shift + click', ctrlAction: 'Ctrl / Cmd + click',
	altAction: 'Alt + click', middleAction: 'Middle-click'
};
const actions = {
	open: 'Open in PoB Codes', background: 'Open in background', desktop: 'Open in Desktop PoB',
	copy: 'Copy PoB code', disabled: 'Disabled'
};

async function readPreferences() {
	// 1.3 stored the new-tab preference separately. Honor it until a
	// specific click action is saved, without rewriting storage on update.
	const { background, ...prefs } = await browser.storage.local.get({ ...defaults, clickAction: null, background: false });
	if (!prefs.clickAction) prefs.clickAction = background ? 'background' : defaults.clickAction;
	return prefs;
}

function buttonTitle(prefs, floating) {
	const lines = [];
	for (const [key, label] of Object.entries(gestures)) {
		if (prefs[key] !== 'disabled') lines.push(label + ' - ' + actions[prefs[key]] +
			(prefs[key] === 'desktop' ? ' (may create a share link)' : ''));
	}
	if (floating) lines.push('Right-click - Settings');
	return lines.join('\n') || 'PoB Codes';
}
