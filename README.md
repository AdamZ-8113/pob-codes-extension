<img src="src/pobfavicon.svg" width="64" height="64" align="right" alt="PoB Codes logo">

# PoB Codes for Firefox

Open a Path of Exile build on [pob.codes](https://pob.codes/) in one click. Visit a supported build, click the PoB Codes icon, and the build opens in a new tab. There is no copy and paste step.

**Firefox 140 or later** is required. This repository contains the extension source. The build produced here is unsigned and intended for local testing.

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
- Right-click the floating button to change its corner, resize it from 32 to 96 px, or move it to the address bar. You can also access settings through PoB Codes in Firefox's Add-ons Manager.
- To keep reading the guide, middle-click or Ctrl-click (Command-click on macOS). You can make background tabs the default in settings.

## Privacy

Clicking the button can send the build or a supported share link to PoB Codes to create a shareable page. Review the [data and permissions](PRIVACY.md) before importing a private build.

## Build and test

Use Python 3.10+ and Node.js 22+ with their standard libraries. The reference build uses Python 3.14.2 and Node.js 24.22.2. No package installation, network access, or separate Path of Building checkout is needed to build.

```sh
python package.py --test
```

This creates `dist/PoB-Codes-1.2.0.zip` and runs offline tests against the files inside it. Run `python package.py` to build only. The version comes from [manifest.json](src/manifest.json).

To try the build in Firefox, open `about:debugging#/runtime/this-firefox`, select **Load Temporary Add-on**, and choose the ZIP in `dist/`. Grant access to the supported sites you want to use. Firefox removes [temporary add-ons](https://extensionworkshop.com/documentation/develop/temporary-installation-in-firefox/) when it restarts. The GitHub source ZIP has a different layout and cannot be loaded directly.

## Contributing

[Report a problem](https://github.com/AdamZ-8113/pob-codes-extension/issues) with the site, browser and extension versions, what you expected, and what happened. Share only public examples. Leave private build codes and account details out of issues.

- [background.js](src/background.js) handles supported URLs, button placement and the handoff to the new tab.
- [source.js](src/source.js) reads and validates the export. [poe2.js](src/poe2.js) and [maxroll.js](src/maxroll.js) handle planner conversions.
- [destination.js](src/destination.js) imports the payload and navigates to the resulting build.
- [package.py](package.py) assembles the converter scripts with the [game data](data/README.md) and packages the extension.

For changes to a site integration, add a small synthetic example to [the tests](tests/import.test.mjs) and run the command above.

## License and credits

The original extension code is available under the [MIT License](LICENSE). The PoB Codes name and [logo](src/pobfavicon.svg) are reserved for the project. The code license does not grant branding rights.

Game data comes from [Path of Building Community for PoE2](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2). Its [copyright and license notice](licenses/PoB-LICENSE.txt) ships in the extension. Path of Exile and its game content belong to Grinding Gear Games.

This product isn't affiliated with or endorsed by Grinding Gear Games in any way.
