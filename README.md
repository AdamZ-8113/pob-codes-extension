<img src="src/pobfavicon.svg" width="64" height="64" align="right" alt="PoB Codes logo">

# PoB Codes

Open Path of Exile 1 and 2 builds on [pob.codes](https://pob.codes/) or in the Path of Building desktop app. You can also copy the PoB code directly from a guide or planner to your clipboard. No data is collected other than the build code.

Official Links : [Chrome Extension](https://chromewebstore.google.com/detail/pob-codes/jkcchjcpcldfhjfacjnggiicpjjpccpe) | [Firefox Extension](https://addons.mozilla.org/en-US/firefox/addon/pob-codes/)

## Open or copy a build

Look for the PoB Codes button in the bottom-right corner of a supported build page. **Right-click** the icon to open settings.

| Action | Default click | Shortcut |
| --- | --- | --- |
| Open on pob.codes | Click | `Alt+P` |
| Copy the PoB code | Shift-click | `Alt+C` |
| Open in desktop PoB | Alt-click | |
| Open in a background tab | Middle-click or Ctrl/Cmd-click | |

**Missing the button?**
Open PoB Codes settings from your browser’s extensions menu. Under **Site permissions**, allow the build site and **pob.codes**, then refresh the build page.

## Supported sites

- **Mobalytics and Maxroll** guides with PoB exports, plus supported PoE2 guides and planners.
- **poe.ninja** character pages with a PoB code or **Open in PoB** link, plus shared builds with a code.
- **pobb.in** shared builds.
- **Solved Exile** planners. Use the button in the planner to include unsaved edits.

For converted PoE2 planners, check the build’s **Notes** tab for estimates or missing details.

## Installation

### Option 1 : Install the official extensions : [Chrome Extension](https://chromewebstore.google.com/detail/pob-codes/jkcchjcpcldfhjfacjnggiicpjjpccpe) | [Firefox Addon](https://addons.mozilla.org/en-US/firefox/addon/pob-codes/)

### Option 2 : Download your browser’s ZIP from [GitHub Releases](https://github.com/AdamZ-8113/pob-codes-extension/releases).

#### Chrome 148+

Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked** and select the `Chrome-unpacked-<version>` folder in `dist/` or the extracted release folder.

#### Firefox 140+

Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on** and select `PoB-Codes-Firefox-<version>.zip` in `dist/`. Leave it zipped and skip the `Source` ZIP. Firefox removes temporary extensions on restart.

### Option 3 : Build from source

Feel free to ask your preferred LLM to review the code for security and to better understand the permissions before running any scripts.

1. Install [Python 3.10+](https://www.python.org/downloads/) and [Node.js 22+](https://nodejs.org/en/download).
2. [Download the source ZIP](https://github.com/AdamZ-8113/pob-codes-extension/archive/refs/heads/main.zip) and extract it.
3. Open a terminal in the folder containing `package.py`. Run `python package.py` (or `python3 package.py`). The files appear in `dist/`.

## Support and credits

[Report an issue](https://github.com/AdamZ-8113/pob-codes-extension/issues) | [Contributing](CONTRIBUTING.md) | [Privacy policy](PRIVACY.md)

The [MIT License](LICENSE) covers the extension code. The PoB Codes name and [logo](src/pobfavicon.svg) are reserved for this project.

Game data comes from [Path of Building Community for PoE2](https://github.com/PathOfBuildingCommunity/) ([license](licenses/PoB-LICENSE.txt)). Path of Exile and its game content belong to Grinding Gear Games. This project is neither affiliated with nor endorsed by Grinding Gear Games.
