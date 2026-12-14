# PoB Codes extension privacy

## When you visit a supported page

Firefox and Chrome give PoB Codes access to Mobalytics, pobb.in, poe.ninja, Maxroll, and Solved Exile so it can recognize build URLs and display the button. It reads the build when you click. Your button and tab preferences stay in your browser's local extension storage.

## When you open a build

The extension looks for a displayed export, a supported link, or a planner it can convert locally.

- On poe.ninja and pobb.in, the extension reads the displayed export without making another request to the source site.
- On Mobalytics, it can request the current guide again if the embedded data is missing or stale. On Maxroll, it can request a linked PoB export from Maxroll.
- On Solved Exile, it uses the planner's share controls to read the current PoB code. The site controls any requests made by those controls.

If the source already links to a PoB Codes build, the extension opens that page directly. Otherwise, it passes the export or supported link to a new tab on [pob.codes](https://pob.codes/). The tab sends it to `https://api.pob.codes/pob` to create a shareable build page. The import request omits credentials.

A build can contain names, equipment, skills, passive choices, notes, and the source URL. **Anyone with the resulting link may be able to view the build.** Only import content you are comfortable sharing.

The extension uses page content and build URLs solely to open the requested build. It does not sell this data or use it for advertising.

## Storage

The extension holds a pending import in memory until the destination takes it or the 30-second handoff expires. It does not keep a build history, read the clipboard, or include analytics. Your browser may record visited URLs in browser history. The PoB Codes service handles storage of imported builds separately from the extension.
