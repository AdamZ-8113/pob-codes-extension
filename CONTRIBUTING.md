# Contributing to PoB Codes

## Package the extension

Use Python 3.10+ and Node.js 22+. The reference build uses Python 3.14.2 and Node.js 24.22.2. Both use only their standard libraries.

1. [Download the source](https://github.com/AdamZ-8113/pob-codes-extension/archive/refs/heads/main.zip) and extract it, or clone the repository.
2. Open a terminal in the folder containing `package.py`.
3. Run `python package.py`. If your system uses `python3`, run `python3 package.py` instead.

The command creates `PoB-Codes-Firefox-1.2.2.zip` and `PoB-Codes-Chrome-1.2.2.zip` in `dist/`. Follow the [installation steps](README.md#installation) for your browser. The version comes from [manifest.json](src/manifest.json).

Packaging works offline with the checked-in lookup tables. A separate Path of Building checkout is only needed to [refresh the game data](data/README.md).

## Run the tests

Run `python package.py --test` to rebuild both ZIPs and run the offline tests against each package. For changes to a site integration, add a small synthetic example to [the tests](tests/import.test.mjs).

## Source files

- [background.js](src/background.js) handles supported URLs, button placement and the handoff to the new tab.
- [chrome-worker.js](src/chrome-worker.js) loads the shared scripts in Chrome and reads the Maxroll profile when the original page script is gone. Chrome 148 provides the shared browser API namespace. The PNG toolbar icons in [src/icons](src/icons) are sized copies of the project logo.
- [source.js](src/source.js) reads and validates the export. [poe2.js](src/poe2.js) and [maxroll.js](src/maxroll.js) handle planner conversions.
- [destination.js](src/destination.js) imports the payload and navigates to the resulting build.
- [package.py](package.py) assembles the converter scripts with the [game data](data/README.md) and packages the extension.
