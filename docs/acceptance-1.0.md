# Acceptance list for CSZ 1.0

Acceptance criterion of version 1.0 (milestone plan): **every Muss requirement has a test or a
documented check.** This list maps the Muss requirements of the scope document (v1.2, 44
requirements) to the automated tests in `test/` (run in CI on every pull request: `npm test`) and
to the documented checks done by hand.

Status of the checks by hand on 2026-12-16: marked *open* where the result is still outstanding.

| No. | Requirement (Muss) | Automated tests | Documented check |
| --- | --- | --- | --- |
| 1 | Fast, easy, intuitive drawing | sketch, place, keys, selection, nudge, erase, backlog-b7 | [Tester tasks 1–6](beta-testing.md) (beta testers, ongoing) |
| 2 | Chemically correct, valence errors visible at once | chemistry, wavy-valence, rdkit, carbon-label, label-case | – |
| 3 | Beautiful without rework, following IUPAC | label-metrics, label-collisions, crowding, h-position, clean, cages, coordination, cumulated-label, perspective | Reference check with 30 structures from the IUPAC books (rounds 1 and 2 done; final acceptance by Leon *open*) |
| 4 | Saved files open exactly the same | roundtrip, csz-format, cdxml, cdx, cdx-groups, export-formats | [ChemDraw check](chemdraw-check.md) by testers with ChemDraw (*open*, until 31 Dec) |
| 5 | Free, in the browser, no installation | pwa; `scripts/privacy-check.mjs` opens both builds in Chromium | Opening https://lrones.github.io/csz/ and the single file in Chrome, Edge, Firefox, Safari (beta testers) |
| 6 | Freehand drawing | sketch | – |
| 7 | Element by key, Cl/Br with two keys | keys, recent-elements, periodic | – |
| 8 | Right-click menu at the atom (charge, partial charge, isotope…) | charge-kind, charge-form, partial-placement, electrons, highlight | – |
| 9 | Classic toolbar, can be shown | draggable | Toolbar handle and drawers on PC and tablet (tester tasks 1 and 12) |
| 10 | Bonds and chains at fixed angles, ring templates | sketch, place, templates, user-templates | – |
| 11 | Wedges, hashed wedges, wavy bonds | wavy-valence, perspective, rdkit (stereo from drawing) | – |
| 12 | Recognise and show R/S and E/Z | rdkit (CIP) | – |
| 13 | Labels with charge, δ, isotope, radical, lone pairs | charge-kind, partial-placement, electrons, label-parser, label-collisions | – |
| 15 | Clean up structures with one click | clean, align | – |
| 16 | Free text with sub- and superscript, Greek | text-boxes, text-complex-charge | – |
| 17 | Reaction schemes, conditions, several steps | arrows, scheme-layout, bundle-backlog, shapes | – |
| 18 | Electron-pushing arrows | curves | – |
| 21 | Organometallics and complexes | coordination, abbreviations, collapse, text-complex-charge, brackets | – |
| 23 | Element colour schemes, own scheme | ring-fill-schemes (own colour schemes), style-settings | – |
| 24 | Bond colours, half in the element colour | bond-colors | – |
| 25 | Fill rings in colour | ring-fill-schemes | – |
| 26 | Structure from SMILES | rdkit, coordination, cages | – |
| 28 | Output SMILES, InChI, MOL, CDXML | inchi, roundtrip (Molfile), cdxml, quality-bundle (clipboard) | ChemDraw check (see 4) |
| 29 | Input for Gaussian and ORCA with 3D | qc-input, geometry3d | Run the files in Gaussian and ORCA without editing (Leon, *open*) |
| 30 | Journal styles by click | style-settings | Compared with the ChemDraw journal templates (reference values in the style table) |
| 31 | Image export SVG, PDF, PNG, EPS | export-formats, outline-text | – |
| 34 | Formula, mass, exact mass, isotope pattern | chemistry, mass-spectrum | – |
| 36 | User interface in English | i18n (all texts collected in src/i18n/strings.json, page translatable) | – |
| 40 | Confidentiality: nothing leaves the device without consent | privacy, privacy-injection, structure-search | [privacy.md](privacy.md): network check in a real browser (`scripts/privacy-check.mjs`, passed 2026-12-16: 0 outside requests, 0 policy violations, both controls refused) |
| 41 | Tablet: tap, long press, pen | pwa, draggable | Tablet acceptance with pen (Leon, *open*; tester task 12) |
| 43 | Devices PC, tablet, smartphone (phone: view) | – | PC and tablet by testers; phone opens and shows drawings (manual check) |

Requirements of the stages Soll and Kann (14, 19, 20, 22, 27, 32, 33, 35, 37, 38, 39, 42, 44)
are not part of the 1.0 acceptance; several are already done (see the milestone plan).

## Also for 1.0

- **.csz version 1**, described in [csz-format.md](csz-format.md), with a migration layer: files of
  the betas keep opening (test: csz-format).
- **Help and examples**: Help window (top bar, F1) with getting started, drawing, labels and
  stereo, schemes, styles, files and formats, tablet and offline use, privacy, about; five example
  drawings (test: examples).
- **Texts ready for translation**: [localization.md](localization.md) (test: i18n).
