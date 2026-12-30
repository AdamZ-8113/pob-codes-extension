# Contributing to PoB Codes

For manual GitHub releases and store submissions, see the [release guide](https://github.com/AdamZ-8113/pob-codes-extension/blob/main/RELEASING.md).

## Package the extension

Use Python 3.10+ and Node.js 22+. The reference build uses Python 3.14.2 and Node.js 24.22.2. Both use only their standard libraries.

1. [Download the source](https://github.com/AdamZ-8113/pob-codes-extension/archive/refs/heads/main.zip) and extract it, or clone the repository.
2. Open a terminal in the folder containing `package.py`.
3. Run `python package.py`. If your system uses `python3`, run `python3 package.py` instead.

The command creates `PoB-Codes-Firefox-1.5.0.zip`, `PoB-Codes-Chrome-1.5.0.zip`, `Chrome-unpacked-1.5.0/` and `PoB-Codes-Firefox-Source-1.5.0.zip` in `dist/`. Follow the [installation steps](README.md#installation) for your browser. The version comes from [manifest.json](src/manifest.json).

Packaging works offline with the checked-in lookup tables. A separate Path of Building checkout is only needed to [refresh the game data](data/README.md).

### Local button and URL tests

Run `python package.py --local --test` for separate **PoB Codes (Local)** packages.
Load the unpacked `dist/PoB-Codes-Chrome-1.5.0-local/` folder in Chrome or the
`dist/PoB-Codes-Firefox-1.5.0-local.zip` temporary add-on in Firefox.
Disable the store copy while testing so the two buttons do not overlap.
Refresh `http://localhost:3000/`, paste a supported public build URL and click
**Open Build** or press Enter. The extension opens the requested build in a
temporary tab. Complete browser verification there if prompted. The local
button opens the same localhost viewer and uses the Worker on port 8787.
Compare the same selected variant on each path. A shared URL can only
recreate saved changes. Use the button for unsaved edits in Solved Exile.

After rebuilding, reload the local extension and refresh localhost.
Import a PoE2 Mobalytics guide again to get the updated build. The converter
includes authored notes from linked guide sections and variants in PoB Notes.
It skips comments and unlinked widgets, and marks text shortened at 96 KiB.
The viewer uses the level and ascendancy on each marked tree for its local
estimate. When the guide has several skills, the converter prefers a named
attack or spell and then the group with the most supports. If a unique is
missing from the lookup table, only a matching name and item level in the
guide's embedded PoB can supply it.

For Maxroll, compare the same named stage and notes on both import paths. Check the
main skill and each skill's weapon set. Enabling a warcry on both sets can
change damage even when the gear and passive tree match.

The test packages accept the development and test homepages on localhost or
127.0.0.1 at ports 3000 and 3001. Do not submit them to either store.
The standard packages accept imports only from the https://pob.codes/ homepage.

## Run the tests

Run `python package.py --test` to rebuild both ZIPs and run the offline tests against each package. For changes to a site integration, add a small synthetic example to [the tests](tests/import.test.mjs).

For button or permission changes, test an upgrade in an isolated profile in each browser. Set a custom corner, size and background opening in 1.3.0, then load the new package under the same extension ID. Reload the unpacked extension in Chrome's extensions manager after replacing its files. Check that it stays enabled and opens builds with the saved preferences before granting clipboard access.

Check Shift + click by pasting into an empty field. Test denying, granting and removing clipboard write access, and confirm a failed copy never opens a share tab. Remap the clicks, check the tooltip and reset the button settings. Verify both browser commands and the shortcut manager independently of the button settings.

Check upgrades from 1.4.0 with a saved Alt action and with untouched defaults. Test Alt + click with PoE1 and PoE2 links, then with a converted build. Direct links should skip the share API. For conversions, verify the upload tab stays in the background and closes before the prompt. Cancel the prompt and check retry, web and copy on the original page. Opening the new share on the web should reuse the uploaded ID. The local package offers the local viewer for newly hosted builds because the desktop handlers only resolve public IDs. Test public ID routing with the store build and a test protocol handler in an isolated profile.

## Source files

- [desktop.js](src/desktop.js) handles the external app link and retry, web and copy controls. The background script injects it on the original build page for both direct links and newly shared builds.
- [preferences.js](src/preferences.js) defines click actions, defaults, tooltips and compatibility with older settings. [options.js](src/options.js) manages the settings page, browser shortcuts and optional clipboard access.
- [background.js](src/background.js) handles supported URLs, button placement, copying codes and the handoff to the new tab. [validate.js](src/validate.js) checks both extracted and linked codes and is bundled into the reader and background scripts.
- [guide-form.js](src/guide-form.js) checks the submitted URL and user interaction. [guide-background.js](src/guide-background.js) manages the temporary tab and runs the same converters as the button.
- [chrome-worker.js](src/chrome-worker.js) loads the shared scripts in Chrome and reads the Maxroll profile when the original page script is gone. Chrome 148 provides the shared browser API namespace. The PNG toolbar icons in [src/icons](src/icons) are sized copies of the project logo.
- [source.js](src/source.js) reads and validates the export. [poe2.js](src/poe2.js) and [maxroll.js](src/maxroll.js) handle planner conversions.
- [destination.js](src/destination.js) imports the payload, then navigates to the web build or returns the share ID for a desktop launch.
- [package.py](package.py) assembles the converter scripts with the [game data](data/README.md) and packages the extension.
