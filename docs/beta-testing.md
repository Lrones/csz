# CSZ beta: notes for testers

Thank you for trying CSZ! This is an early beta. Things will break, and your feedback decides what gets fixed first.

## Getting started

1. Open **https://lrones.github.io/csz/** in your browser, or download `csz-<version>.html` from the
   [latest release](https://github.com/Lrones/csz/releases) to use it offline.
2. Open the file in a current Chrome, Edge, Firefox or Safari (desktop or tablet). Double-click is enough: it is one
   self-contained file and works offline. The web version is the same app; it also runs entirely in your browser. The first chemistry action may take a second while the chemistry engine loads.
3. Press `?` or open the **Hotkeys** tab for all shortcuts.

Quick tour:
- Draw bonds by dragging, chains by zigzag strokes, rings by drawing a closed shape.
- Hover an atom and type an element symbol (`N`, `O`, `C` `l`, `F` `e` …) or `+`/`-` for charges.
- Right-click (long press on tablets) an atom, bond or ring for more options. On a tablet, tap an atom to pick an element.
- Install it as an app from File → Install app… on the web version; it then works offline.
- Paste or type a SMILES, or search PubChem / CAS by name, CAS number or InChI.
- **MS** shows the simulated high-resolution mass spectrum of the selection.
- Save as `.csz`; export SVG or PNG (both reopen for editing), PDF, EPS, CDXML, CDX (ChemDraw binary) or Molfile.

## Privacy

Everything runs in your browser. Your drawings are never uploaded. The only network access is the optional
structure search: when you click *Search*, only the text you typed is sent to PubChem (or to CAS Common Chemistry
if you entered your own CAS token, which is stored only in your browser). The page's Content Security Policy
blocks every other connection.

## Known limitations of this beta

- Not yet available: name → structure. CDXML and CDX files have not been checked in ChemDraw itself yet.
- The layout is made for PC and tablet; phones only get a basic layout.
- Files saved with a beta may need to be opened again in a later version if the `.csz` format changes; keep your
  important structures also as Molfile.

## Giving feedback

Please report bugs and wishes as a [GitHub issue](https://github.com/Lrones/csz/issues/new/choose)
(or, if you have no GitHub account, to the person who sent you the beta). Helpful to include:

- the version shown next to the CSZ logo (e.g. `v0.1.0-beta.1`), your browser and device;
- what you did, what you expected and what happened;
- if possible the structure as `.csz` or SMILES and a screenshot.

**Do not attach confidential structures to public issues.** GitHub issues are public.
