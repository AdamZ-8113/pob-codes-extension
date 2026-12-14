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
	document.getElementById('shortcut').hidden = (!floating && toolbar) || fields.tab.value === 'background';
}

function display(prefs) {
	fields.placement.value = prefs.placement;
	fields.corner.value = prefs.corner;
	fields.size.value = prefs.size;
	fields.tab.value = prefs.background ? 'background' : 'active';
	preview();
}

async function save() {
	try {
		await browser.storage.local.set({
			placement: fields.placement.value,
			corner: fields.corner.value,
			size: fields.size.valueAsNumber,
			background: fields.tab.value === 'background'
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
