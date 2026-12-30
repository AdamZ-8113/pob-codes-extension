# PoB Codes extension privacy

## When you visit a supported page

PoB Codes uses access to Mobalytics, pobb.in, poe.ninja, Maxroll, and Solved Exile to recognize build URLs and display the button. Access to the pob.codes homepage lets the extension receive imports and handle links you submit. It reads the build when you use a button action, invoke an extension keyboard shortcut or submit a supported link on pob.codes. Your browser's local extension storage keeps your button preferences and whether the site permissions prompt has been shown. Your browser manages the keyboard shortcuts.

## When you submit a URL on pob.codes

Clicking **Open Build** or pressing Enter lets the extension check the submitted field and tell the homepage its version. Pasting alone does not open a tab. For a supported build link the extension opens a temporary background tab using your browser. The source website receives a regular visit, including any cookies your browser normally sends. The tab may come to the front for verification or so Firefox can finish loading a Solved Exile planner. Complete any verification directly on the source website.

The extension returns the requested build export or supported link to the homepage. The export may include guide text, a source URL and selected variant. The extension does not send the full page, cookies or verification responses to PoB Codes. It closes the temporary tab on completion, cancellation or timeout if it still shows the requested build. The browser may keep the visit in its history.

## When you open or copy a build

The extension looks for a displayed export, a supported link, or a planner it can convert locally.

- On pobb.in and poe.ninja, the extension reads the displayed export when available. If a poe.ninja character page only provides an Open in PoB link, the extension requests the code from poe.ninja using the account, character, overview and any snapshot in that link, without credentials.
- On Mobalytics, it can request the current guide again if the embedded data is missing or stale. On Maxroll, it can request a linked PoB export from Maxroll.
- On Solved Exile, it uses the planner's share controls to read the current PoB code or convert the requested XML export in memory. If the planner warns that some parts of a shared build could not load, the extension requests that public share again to recover the original PoB export.

When you choose to copy, the extension writes the PoB code to your clipboard. For slow builds, you can grant optional clipboard write permission in settings and revoke it there. The extension never requests clipboard read access. If the guide only provides a link, the extension requests the existing export from pobb.in, poe.ninja, Maxroll or the PoB Codes API without credentials. Copying does not upload a build or create a share page.

When you choose to open a build, the extension opens any existing PoB Codes build link directly. Otherwise, [pob.codes](https://pob.codes/) sends the export or supported link to `https://api.pob.codes/pob` to create a shareable build page. The button uses a new tab. A submitted URL uses the existing homepage tab.

A build can include character names, guide author usernames, equipment, skills, passive choices, notes and the source URL. **Anyone with the resulting link may be able to view the build.** Only import content you are comfortable sharing.

## Desktop PoB

When you choose **Open in Desktop PoB**, the extension checks the export to identify the game. It can fetch a linked export as described above. It sends a supported build reference to the application registered for `pob://` or `pob2://`. The reference can include a site name, build ID or poe.ninja character and snapshot details. The desktop application may contact that site to load the build.

When no compatible link is available, the extension uses a temporary background tab to send the build to pob.codes and create a shareable page. It closes the upload tab and opens the desktop link from the original page using the resulting build ID. Declining a browser prompt to open the application does not undo that upload. The notification on the original page holds the code in memory so you can copy it until you dismiss the notification or it closes automatically after four seconds.

## Storage

The extension holds a pending button import in memory until the destination takes it or the 30-second handoff expires. If your browser requires another click to copy, the extension offers the code for up to 30 seconds on the original page. A submitted URL can wait up to 90 seconds for the temporary tab to return a build. The extension does not keep a build history, read the clipboard, or include analytics. The PoB Codes service handles storage of imported builds separately from the extension.

## What happens on pob.codes

PoB Codes receives the submitted build or link to provide the build page. Its hosting and security systems process request data. The service temporarily keeps hashed IP information to limit abuse. When you share a new PoE2 build, the service also saves details about unique items to improve its item database. Those separate item records omit names of players and characters, build URLs and notes.

The website measures usage and reliability separately from the extension. Measurements can include a temporary session identifier, referring site, device and performance details, pages and features used, and sometimes a build identifier. See the [website's privacy notice](https://pob.codes/content/terms) for details. For questions about a stored build or to request removal, [contact PoB Codes](https://pob.codes/content/contact). Avoid posting private builds in public GitHub issues.

## Chrome Limited Use

The PoB Codes extension uses and transfers information received through Chrome APIs in accordance with the [Chrome Web Store User Data Policy, including its Limited Use requirements](https://developer.chrome.com/docs/webstore/program-policies/limited-use). It uses supported site URLs to recognize build pages and processes the selected content to open the build or copy its code. The extension does not sell this information or use it for advertising or credit decisions.
