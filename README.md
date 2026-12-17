<img src="src/pobfavicon.svg" width="64" height="64" align="right" alt="PoB Codes logo">

# PoB Codes for Firefox and Chrome

Click the PoB Codes icon on a supported Path of Exile build, or paste a public build URL on [pob.codes](https://pob.codes/) and choose **Open Build**. The extension reads the export or converts a supported PoE2 planner locally.

To rebuild the submission packages offline, extract the source, open a terminal beside `package.py` and run `python package.py --test` with Python 3.14.2 and Node.js 24.22.2. The packages appear in `dist/`. See [the build instructions](CONTRIBUTING.md#package-the-extension) for details.

**Before you import**, remember that an export or source link can be sent to PoB Codes to create a shareable build page. See [what the extension reads and shares](PRIVACY.md).

## Installation

Choose [Firefox](#firefox) or [Google Chrome](#google-chrome) on desktop. Each browser has its own package. GitHub's **Code > Download ZIP** contains the source code. If you only have the source, [create the browser packages](CONTRIBUTING.md#package-the-extension) first.

### Firefox

Firefox 140 or later requires a [Mozilla signature](https://extensionworkshop.com/documentation/publish/signing-and-distribution-overview/) to keep the extension installed after a restart.

**Permanent install with a signed `.xpi`**

1. Download the Mozilla-signed PoB Codes `.xpi` from the publisher when available.
2. Open `about:addons` in Firefox. Click the gear icon and choose **Install Add-on From File**.
3. Select the `.xpi`, review the requested permissions, and click **Add**.

**Try the unsigned preview**

1. Keep the packaged `PoB-Codes-Firefox-1.3.0.zip` compressed.
2. Open `about:debugging#/runtime/this-firefox` and click **Load Temporary Add-on**.
3. Select the Firefox ZIP. Firefox [removes this temporary installation](https://extensionworkshop.com/documentation/develop/temporary-installation-in-firefox/) when you restart it.

### Google Chrome

Use the [Chrome Web Store](https://chromewebstore.google.com/detail/pob-codes/jkcchjcpcldfhjfacjnggiicpjjpccpe) with desktop Chrome 148 or later. For a [manual installation](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked) you will need Developer mode.

1. Extract `PoB-Codes-Chrome-1.3.0.zip` into a folder you plan to keep.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the extracted folder containing `manifest.json`.
4. Keep that folder in place. To update manually, replace its contents with the new Chrome package and click **Reload** on the PoB Codes card.

### Open your first build

Open a [supported build](#supported-sites) and click the PoB Codes icon in the bottom-right corner. A new tab should open directly on the build. If the icon is missing, check site access in `about:addons` (Firefox) or `chrome://extensions` (Chrome) and reload the build page.

### Paste a build link

With version 1.3.0 or later, refresh [pob.codes](https://pob.codes/) after installing or updating. Paste a supported URL and click **Open Build** or press Enter. A temporary tab loads the build. Complete any verification in that tab and leave it open until the import finishes. Use the button on the original page for unsaved Solved Exile edits.

## Supported sites

| Site | What you can open |
| --- | --- |
| [Mobalytics](https://mobalytics.gg/) | Build guides with a PoB export or a supported PoE2 planner |
| [pobb.in](https://pobb.in/) | Shared builds with a displayed PoB code |
| [poe.ninja](https://poe.ninja/) | Character pages and shared builds with a displayed PoB code |
| [Maxroll](https://maxroll.gg/) | PoB exports, linked builds, and supported PoE2 guide or planner profiles |
| [Solved Exile](https://app.solvedexile.com/) | The current build in the planner, including local edits |

When a guide uses its own planner, the extension can create a PoE2 build locally. A conversion can omit unsupported modifiers or disconnected passives, and some levels are estimates. Check the **Notes** tab in the resulting build for details.

## Controls

- Click the **48 px** button in the bottom-right corner of the page to open a build.
- Right-click the floating button to change its corner, resize it from 32 to 96 px, or switch to the Firefox address bar or Chrome toolbar. In Chrome, pin PoB Codes from the Extensions menu to keep the toolbar icon visible.
- To keep reading the guide, middle-click or Ctrl-click the floating button (Command-click on macOS). You can make background tabs the default in settings.

## Privacy

The extension reads build content when you click the button or submit a supported link. Your button and tab preferences stay in your browser. Read the [privacy policy](PRIVACY.md) for details on data handling and [Chrome Limited Use](PRIVACY.md#chrome-limited-use).

## Help and feedback

[Report a problem](https://github.com/AdamZ-8113/pob-codes-extension/issues) with your browser and extension versions, the site, and what happened. Share only public examples. Leave private build codes and account details out of issues.

For development and testing, see [Contributing](CONTRIBUTING.md).

## License and credits

The original extension code is available under the [MIT License](LICENSE). The PoB Codes name and [logo](src/pobfavicon.svg) are reserved for the project. The code license does not grant branding rights.

Game data comes from [Path of Building Community for PoE2](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2). Its [copyright and license notice](licenses/PoB-LICENSE.txt) ships in the extension. Path of Exile and its game content belong to Grinding Gear Games.

This product isn't affiliated with or endorsed by Grinding Gear Games in any way.
