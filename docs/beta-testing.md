# CSZ: notes for testers

Thank you for trying CSZ! This is the release candidate of version 1.0. Things may still break, and your feedback decides what gets fixed first.

## Getting started

1. Open **https://lrones.github.io/csz/** in your browser, or download `csz-<version>.html` from the
   [latest release](https://github.com/Lrones/csz/releases) to use it offline.
2. Open the file in a current Chrome, Edge, Firefox or Safari (desktop or tablet). Double-click is enough: it is one
   self-contained file and works offline. The web version is the same app; it also runs entirely in your browser. The first chemistry action may take a second while the chemistry engine loads.
3. Press `?` or open the **Hotkeys** tab for all shortcuts. **Help** in the top bar (F1) explains everything and has
   example drawings to start from.

Quick tour:
- Draw bonds by dragging, chains by zigzag strokes, rings by drawing a closed shape.
- Hover an atom and type an element symbol (`N`, `O`, `C` `l`, `F` `e` …) or `+`/`-` for charges.
- Right-click (long press on tablets) an atom, bond or ring for more options. On a tablet, tap an atom to pick an element.
- Install it as an app from File → Install app… on the web version; it then works offline.
- Paste or type a SMILES, or search PubChem / CAS by name, CAS number or InChI.
- **MS** shows the simulated high-resolution mass spectrum of the selection.
- Save as `.csz`; export SVG or PNG (both reopen for editing), PDF, EPS, CDXML, CDX (ChemDraw binary) or Molfile.

## Test tasks (about 30 minutes)

Please work through as many tasks as you like, in any order. Try each one first **without** reading the help: where
you get stuck is the most useful thing you can tell us. For each task, note **worked**, **worked, but…** or
**stuck**, and a sentence on what happened. Use your own chemistry where a task leaves room; only use structures
that are not confidential if you send them along.

1. **First drawing.** Without any help, draw ethyl acetate. Then draw a molecule from your own work. Where did you
   hesitate?
2. **Elements and charges by keyboard.** Hover an atom and type `O`, `N`, `C` `l`, `B` `r`; add a charge with `+` or
   `-`. Does the label sit where you expect?
3. **Atom menu.** Right-click (tablet: long press) an atom: give it a ¹³C label, a partial charge and a lone pair.
4. **Stereochemistry.** Draw (S)-ibuprofen with a wedge. Switch on Settings → R/S, E/Z. Is the descriptor right?
   Do the same for an E/Z double bond.
5. **SMILES and search.** File → Insert SMILES: `CN1C=NC2=C1C(=O)N(C(=O)N2C)C` (caffeine). Then use File → Online structure
   search with a name or CAS number (only the text you type is sent, see Privacy). Press **Clean**. Is the layout tidy?
6. **Freehand.** Sketch a six-membered ring and a zigzag chain with the mouse or a pen. Is it recognised?
7. **Reaction scheme.** Draw two structures, put a reaction arrow between them with conditions above and below,
   and add a curved electron arrow from a lone pair to a bond. Line the scheme up with **Arrange**.
8. **Organometallics.** Draw a metal complex you know (e.g. from **Templates**, or a SMILES such as
   `N->[Pt](Cl)(Cl)<-N`). Are the bonds, ligands and charges shown the way you would publish them?
9. **Style and export.** Pick a journal style in Settings, export **SVG**, **PNG** and **PDF**, and look at the files
   in another program. Open the PNG again in CSZ (File → Open): can you still edit it?
10. **Properties.** Open **Properties**: are formula, mass and exact mass right? Look at the mass spectrum (**MS**).
11. **Save and reopen.** Save as `.csz`, reload the page, open the file again. Is everything still there?
12. **Tablet** (if you have one): tap an atom to pick an element, long press for the menu, draw with the pen.
13. **ChemDraw** (if you have it): export **CDXML** and **CDX** and open them in ChemDraw, and open one of your
    ChemDraw files in CSZ. Try grouped objects (Ctrl+G) and objects sent to the front or back too. For a thorough
    check, follow the [ChemDraw check](chemdraw-check.md).
14. **3D and quantum chemistry** (if you use Gaussian or ORCA): select a structure, File → Export → **3D, Gaussian,
    ORCA…**. Turn the 3D view: does the geometry look sensible (also for a metal complex)? Save an input file and
    start it in your program. Did it run without editing?

At the end, three short questions help a lot:
- What were the three most annoying things?
- What is missing that you would need to use CSZ for real work?
- Would you use CSZ instead of your current program (1 = never, 5 = right away), and why?

## Privacy

Everything runs in your browser. Your drawings are never uploaded. The only network access is the optional
structure search: when you click *Search*, only the text you typed is sent to PubChem (or to CAS Common Chemistry
if you entered your own CAS token, which is stored only in your browser). The page's Content Security Policy
blocks every other connection. Settings → Privacy → *Strictly offline* switches the search off too, and *Delete data in
this browser* removes everything CSZ keeps there. Details: [privacy](privacy.md).

## Known limitations

- Not yet available: name → structure. CDXML and CDX files, including groups and the stacking order, have not been
  checked in ChemDraw itself yet (task 13 helps).
- The 3D structures are a force-field starting point for an optimisation, not a final geometry. The Gaussian and
  ORCA files have not yet been run in the real programs (task 14 helps).
- The layout is made for PC and tablet; phones only get a basic layout.
- The `.csz` format is fixed since 1.0 (version 1, [described here](csz-format.md)): files of the betas open in 1.0,
  but files saved with 1.0 do not open in the old betas.

## Giving feedback

Two ways, whichever is easier for you:

- **By email** to the person who invited you: reply to the invitation, copy the form below and fill it in. Files
  (`.csz`, screenshots) can go along as attachments, and nothing becomes public.
- **As a GitHub issue:** [choose a form](https://github.com/Lrones/csz/issues/new/choose) for a bug, a wish or your
  whole test report. **GitHub issues are public: do not attach confidential structures.**

```text
CSZ version (next to the CSZ logo):
Browser and device:
ChemDraw version (only for task 13):
Gaussian / ORCA version (only for task 14):

Task | worked / worked, but… / stuck | what happened
1    |                              |
2    |                              |
...

Three most annoying things:
Missing for real work:
Would use CSZ instead of my current program (1–5), why:
```

For a single bug, please include what you did, what you expected and what happened, and if possible the structure
as `.csz` or SMILES and a screenshot.
