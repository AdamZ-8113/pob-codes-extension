# PoB Codes extension privacy

## When you visit a supported page

Firefox and Chrome give PoB Codes access to Mobalytics, pobb.in, poe.ninja, Maxroll, and Solved Exile so it can recognize build URLs and display the button. It reads the build when you click. Your button and tab preferences stay in your browser's local extension storage.

## When you open a build

The extension looks for a displayed export, a supported link, or a planner it can convert locally.

- On poe.ninja and pobb.in, the extension reads the displayed export without making another request to the source site.
- On Mobalytics, it can request the current guide again if the embedded data is missing or stale. On Maxroll, it can request a linked PoB export from Maxroll.
- On Solved Exile, it uses the planner's share controls to read the current PoB code. The site controls any requests made by those controls.

If the source already links to a PoB Codes build, the extension opens that page directly. Otherwise, it passes the export or supported link to a new tab on [pob.codes](https://pob.codes/). The tab sends it to `https://api.pob.codes/pob` to create a shareable build page. The import request omits credentials.

A build can include character names, guide author usernames, equipment, skills, passive choices, notes and the source URL. **Anyone with the resulting link may be able to view the build.** Only import content you are comfortable sharing.

## Storage

The extension holds a pending import in memory until the destination takes it or the 30-second handoff expires. It does not keep a build history, read the clipboard, or include analytics. Your browser may record visited URLs in browser history. The PoB Codes service handles storage of imported builds separately from the extension.

## What happens on pob.codes

PoB Codes receives the submitted build or link to provide the build page. Its hosting and security systems process request data. The service temporarily keeps hashed IP information to limit abuse. When you share a new PoE2 build, the service also saves details about unique items to improve its item database. Those separate item records omit names of players and characters, build URLs and notes.

The website measures usage and reliability separately from the extension. Measurements can include a temporary session identifier, referring site, device and performance details, pages and features used, and sometimes a build identifier. See the [website's privacy notice](https://pob.codes/content/terms) for details. For questions about a stored build or to request removal, [contact PoB Codes](https://pob.codes/content/contact). Avoid posting private builds in public GitHub issues.

## Chrome Limited Use

The PoB Codes extension uses and transfers information received through Chrome APIs in accordance with the [Chrome Web Store User Data Policy, including its Limited Use requirements](https://developer.chrome.com/docs/webstore/program-policies/limited-use). It uses supported site URLs to recognize build pages and processes the selected content to open the requested build. The extension does not sell this information or use it for advertising or credit decisions.
