<img src="src/pobfavicon.svg" width="64" height="64" align="right" alt="PoB Codes logo">

# PoB Codes

Open Path of Exile builds on [pob.codes](https://pob.codes/) directly from a build guide or planner.

## Installation

[Install for Firefox](https://addons.mozilla.org/en-US/firefox/addon/pob-codes/) or [install for Chrome](https://chromewebstore.google.com/detail/pob-codes/jkcchjcpcldfhjfacjnggiicpjjpccpe) on desktop.

### Try a pre-release

Choose a version on the [GitHub releases page](https://github.com/AdamZ-8113/pob-codes-extension/releases). Under **Assets**, download the ZIP for your browser. Skip the **Source code** archives. No build tools are needed.

If you already use PoB Codes, temporarily disable the store version while testing.

#### Chrome 148 or newer

1. Extract the `PoB-Codes-Chrome` ZIP into a folder you can keep.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the extracted folder containing `manifest.json`.

Chrome keeps the extension installed across restarts. To update it manually, replace the extracted files and click **Reload** on the extension card.

#### Firefox 140 or newer

1. Leave the `PoB-Codes-Firefox` ZIP compressed.
2. Open `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on** and select the ZIP.

Firefox removes the temporary add-on when it restarts. Repeat steps 2 and 3 to try it again.

#### Test a build

In **Site permissions**, allow the build site and **pob.codes**. Refresh any open build tabs. Click the floating button to open a build or Shift-click to copy its PoB code.

When you're done, remove the test copy from the same browser page and re-enable the store version for automatic updates.

## Open a build

- **From a build page**, click the PoB Codes icon in the bottom-right corner. The build opens in a new tab.
- **From a link**, paste a public build URL on [pob.codes](https://pob.codes/) and choose **Open Build**. If you already had pob.codes open when you installed the extension, refresh the page first.

## Site permissions

If access is missing at installation, update or browser startup, PoB Codes opens settings once. Under **Site permissions**, choose **Allow all missing sites** or allow individual sites. Clipboard access is separate and optional.

If the button is missing, open PoB Codes settings from your browser's extensions menu and allow the build site. Allow **pob.codes** to open builds, then retry from the original build page. A temporary `#pob-import-` URL expires after 30 seconds.

## Copy a PoB code

**Shift-click** the floating icon or the Firefox address bar icon to copy the build code without opening PoB Codes. Paste it into Path of Building.

Keep the build tab active until you see **PoB code copied**. If the browser needs another click, choose **Copy PoB code** on the page. You can allow clipboard writes in settings to skip that step and remove access at any time.

## Open in Desktop PoB

In 1.5.0, **Alt-click** the floating icon or Firefox address bar icon to open the build in your registered desktop app. Your browser may ask you to confirm. The extension chooses `pob://` for PoE1 or `pob2://` for PoE2 from the exported build.

Desktop PoB uses a supported existing link when possible. Otherwise the extension creates a **shareable build on pob.codes** in a temporary background tab, then closes that tab before launching the app. To keep a conversion local, use **Copy PoB code** instead.

The notification on the original page counts down for four seconds. During that time you can retry, open the build on the web or copy the code. If you miss it, Alt-click again.

If you saved click settings in 1.4.0, your Alt-click may still be **Disabled**. Choose **Open in Desktop PoB** under **Click actions** to enable it.

## Clicks and keyboard shortcuts

Right-click the floating icon to open settings. Under **Click actions**, you can change each gesture to open a build on the web, in the background or in Desktop PoB, copy its code or do nothing. Hover over the icon to see its current actions.

| Gesture | Default action |
| --- | --- |
| Left-click | Open in PoB Codes |
| Shift + click | Copy PoB code |
| Ctrl or Cmd + click | Open in background |
| Alt + click | Open in Desktop PoB |
| Middle-click | Open in background |

The Chrome toolbar icon uses the left-click setting. The floating icon and Firefox address bar icon support all five gestures. If you previously chose to open builds in the background, left-click keeps that preference.

On a supported build page, press **Alt+P** to open a build or **Alt+C** to copy its code. Settings shows the shortcuts your browser assigned. Choose **Manage shortcuts** to change them or assign a shortcut if another extension already uses it.

## Supported sites

| Site | Supported builds |
| --- | --- |
| Mobalytics | Guides with a PoB export or a supported PoE2 planner |
| pobb.in | Shared builds |
| poe.ninja | Character pages with a PoB code or an Open in PoB link, and shared builds with a PoB code |
| Maxroll | PoB exports, linked builds, and supported PoE2 guides and planners |
| Solved Exile | Planner builds. Use the button on the planner page to include unsaved edits. |

For converted PoE2 planners, check the build's **Notes** tab for estimates or omitted details.

## Privacy and support

All requests made by the extension originate from your browser.

Opening a build can send its export or source link to pob.codes to create a shareable page. Anyone with the resulting link may be able to view the build. Read the [extension privacy policy](PRIVACY.md) for details.

[Report an issue](https://github.com/AdamZ-8113/pob-codes-extension/issues) using a public example, or see [Contributing](CONTRIBUTING.md) for build and test instructions.

## License and credits

The original extension code is available under the [MIT License](LICENSE). The PoB Codes name and [logo](src/pobfavicon.svg) are reserved for the project. The code license does not grant branding rights.

Game data comes from [Path of Building Community for PoE2](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2). Its [copyright and license notice](licenses/PoB-LICENSE.txt) ships in the extension. Path of Exile and its game content belong to Grinding Gear Games.

This product isn't affiliated with or endorsed by Grinding Gear Games in any way.
