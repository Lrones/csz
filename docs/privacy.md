# Privacy and confidentiality

CSZ is made for research groups and publications: unpublished structures are confidential.
The rule (CLAUDE.md, requirement 40): **drawings, structures and names never leave the device
without an explicit action of the user for that one transfer.** CSZ has no server, no account,
no telemetry, no analytics and no error reporting.

This document lists every way data could leave the device, how it is controlled and how that is
checked. It is the documented check for requirement 40 in the [1.0 acceptance list](acceptance-1.0.md).

## What stays on the device

| Data | Where | Leaves the device |
| --- | --- | --- |
| The drawing while you work | memory of the browser tab | never |
| Backup of the last drawing (Settings → Drawing → Back up in this browser) | IndexedDB of this browser (`csz.autosave.v1`) | never |
| Your templates, styles, colour schemes, element colours, recently used elements, panel layout and other settings | localStorage of this browser (`csz.*` keys) | never |
| CAS Common Chemistry token (optional) | localStorage (`csz.casToken`) | only to CAS, with a search you start |
| Offline copy of the app (installed app only) | the service worker cache | never (it holds only the app's own files) |

Settings → Privacy → **Delete data in this browser** removes all of the above at once (after a
confirmation), e.g. on a shared computer.

## The only ways data can leave the device

All of them start with an explicit click by the user, and each one sends only what the user
sees being sent:

1. **Online structure search** (File menu). Only the text typed into the search field goes to
   PubChem (`https://pubchem.ncbi.nlm.nih.gov`) or, with a token, to CAS Common Chemistry
   (`https://commonchemistry.cas.org`). The drawing is never sent. The field is never filled
   from the drawing automatically. Settings → Privacy → **Strictly offline** switches the search
   off and adds a second policy that blocks every outside connection, also for the search.
2. **Saving and exporting files** (File menu, Ctrl+S): the file is written by the browser to the
   user's own disk. SVG and PNG files from CSZ contain the drawing data (so they open again in
   CSZ); this is said in the menu.
3. **Clipboard** (Ctrl+C, copy buttons): the selection or drawing goes to the system clipboard,
   from where only the user pastes it into another program.
4. **Email** (File → Email…): the system share sheet or the user's own mail program opens; the
   drawing is attached as an SVG file by the user and leaves only when the user sends the email.
   No CSZ server is involved; the mailto: link carries only a fixed subject and note.

Loading the app (the hosted version on GitHub Pages) downloads only the app's own files. The
single-file version (`csz-<version>.html`) needs no connection at all.

## How it is enforced

- **Content Security Policy** in every build ([src/pwa/csp.ts](../src/pwa/csp.ts)):
  `default-src 'none'`; connections only to the app itself and the two search hosts; images
  only from the app, `data:` and `blob:`; fonts only from the app; no frames, objects, form
  targets or base URL. Scripts only from the app's own files (hosted build) or, in the
  single-file build, only the one inline script, by its SHA-256 hash. Event handler attributes
  and injected scripts therefore never run. There is no `report-uri`: violations are not reported
  anywhere.
- **Strictly offline** adds `connect-src 'self'` as a second policy (policies only tighten); a
  reload is needed to switch it off again.
- **Files are checked when opened.** A .csz, SVG, PNG, CDXML, CDX or Molfile cannot place its own
  markup in the page: colours, kinds, numbers and the settings saved with a drawing are checked
  one by one (unknown settings are dropped), and every text is escaped before it is drawn.
- **Service worker** (installed app): answers only GET requests to the app's own address from
  its cache of the app's own files; requests to other hosts pass through untouched and nothing
  is ever stored from them.
- **Fonts are built in** (Arimo, Tinos), so neither the screen nor exported files load fonts from
  outside.

## Checks

Automated, in CI (`npm test`):

- [test/privacy.test.ts](../test/privacy.test.ts): the policy of both builds (closed by default,
  only the two search hosts, no inline scripts or `eval`); no inline scripts or event handler
  attributes in `index.html`; network APIs (`fetch`, `XMLHttpRequest`, `WebSocket`, `sendBeacon`,
  `EventSource`, `RTCPeerConnection`, `window.open`, workers, outside URLs) appear only in the
  structure search and the service worker; the search sends only the typed text and the CAS token
  goes only to CAS; the service worker handles only GET requests to the app itself.
- [test/privacy-injection.test.ts](../test/privacy-injection.test.ts): a markup payload is put
  into every single value of a CSZ document that uses every kind of object (each value replaced and appended), every
  attribute and text of a CDXML file and the atoms of a Molfile; the drawing, the SVG export and
  the CDXML export never contain it as an element or attribute.

In a real browser (`node scripts/privacy-check.mjs` after `npm run build` and
`npm run build:single`; needs Playwright with Chromium): opens the hosted build and the single
file, works through a session (SMILES, all examples, help, properties, mass spectrum, 3D, every
export, copy) and records every request and policy violation. As controls it injects an event
handler and a request to another host, which the policy must refuse.

Result for 1.0.0-rc.1 (2026-12-16, Chromium): hosted build and single file each 0 requests to
other hosts, 0 policy violations; both controls refused.

## Third-party code

All libraries are bundled and run locally: RDKit.js (BSD-3-Clause), OpenChemLib (BSD-3-Clause),
opentype.js (MIT), the Arimo and Tinos fonts (SIL Open Font License 1.1). None of them is allowed to connect
anywhere by the policy above. See [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md).
