'use strict';

const defaults = { placement: 'floating', corner: 'bottom-right', size: 48, background: false };
const readPreferences = () => browser.storage.local.get(defaults);
