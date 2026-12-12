**CSZ beta for testers.** Open it at https://lrones.github.io/csz/ or download `csz-<version>.html` below and open it in a current browser (Chrome, Edge,
Firefox, Safari; PC or tablet). It is one self-contained file, works offline and never uploads your drawings.

Please read the [notes for testers](https://github.com/Lrones/csz/blob/main/docs/beta-testing.md) for a quick
tour, known limitations and how to give feedback.

Coming in the next beta:
- ChemDraw binary CDX: export (File → Export → CDX) and open, with the same content as CDXML

New in beta 5 (milestone M3, formats and export, and many drawing fixes):
- Export menu: ChemDraw CDXML, PDF and EPS (vector, text as outlines), PNG at 300 or 600 dpi, SVG and MOL; InChI copy
- CDXML import and export: structures with group labels, η bonds, colours, double bond positions; scheme arrows (straight, arcs, free Bézier curves) with conditions; curved electron arrows; text, compound numbers, brackets, frames, ovals, lines and ring fills
- PNG pictures carry the drawing and open again in CSZ; Open also reads CDXML and Molfiles
- InChI and InChIKey under Properties (computed locally)
- Freehand: a chain drawn over an existing atom is bonded to it and goes on from there
- Tidier top bar: File menu (New, Open, Save, Export, Email) and Settings pop-up (style, colours, bonds, lone pairs, η rings, R/S and E/Z); the toolbar hides and shows with the handle on its edge
- Select and Lasso share one button, brackets [ ] ( ) { } are picked from a pop-up, like the arrows
- Properties (formula, masses, SMILES, InChI) in a movable window from the top bar: click a value to copy it, tick what the Label button writes, mass spectrum from there too; SMILES input and online search in the File menu, CAS token in Settings
- Side bar with How to draw and Hotkeys tabs, hidden and shown with its handle; one-off Actions (Label, Clean, 1, 2) set apart from the tools; showing or hiding the tool bar keeps the drawing in place
- New arrows: reversible reaction (two opposite full arrows) and equilibrium with open half heads; all two-line arrows use the retrosynthetic arrow's spacing
- Pseudo-3D rotation: while rotating the selection, hold Shift and drag to turn it about an axis in the plane (wedges and hashes swap when its back turns to the front, R/S stay)
- Ring tool next to Draw: pop-up for cyclohexane-type or benzene-type rings, Shift+click places the other one
- Arrange window in the top bar: line up a scheme, align, space evenly and mirror (only the selected part of a structure); tool windows open beside each other and the one in use lies on top
- Label button updates the label of the same selection instead of adding another; a partial selection is described on its own
- Double bonds keep a small gap to neighbouring bonds (cyclopropene); bold bonds no longer turn neighbouring lines into wedges and meet each other in a clean corner; the normal bond tool turns a bold bond back into a normal one
- R/S and E/Z labels off at start; metal templates shown as icons

New in beta 4:
- Wilkinson's catalyst from the library drawn symmetrically (PPh3 above, left and right, phenyl rings fanned out without overlap)
- Clean with a selection rearranges only the selected atoms; the rest of the molecule no longer influences the result
- "Structure to label" also works for ligands on dative bonds (PPh3 at a metal); the dative arrow stays

New in beta 3:
- Metal complexes from SMILES drawn on coordination templates (square planar, tetrahedral, octahedral…) with wedges, longer M–L bonds and exact vertical/horizontal ligands; chelates kept cis
- Wedge-shaped dative bonds (D, then W or H on a bond); η2 bonds drawn by hand (freehand line from the metal to the middle of a double or triple bond) and ending just before that bond
- Cages and bridged bicycles: adamantane and cubane from templates, norbornane/bicyclooctane as six-ring plus bridge, camphor-type bicycles in perspective
- Crossing bonds with a gap in the lower one (bond menu: in front / auto / behind); perspective rings with wedges running back
- Bold bonds meet other lines in one clean corner, rounded or sharp following the line-end setting
- Charge separation switchable per group (nitro, N-oxides, sulfoxides, ylides, azides…); H labels, charges and mass numbers can be dragged around their atom
- Groups can be collapsed to a text label and expanded again; label colours for hetero atoms in groups
- Selection: double click selects a ring or chain, triple click the whole molecule; Shift+Align turns only the selected part
- Library structures come in upright; bulky ligands (Wilkinson's catalyst) laid out without overlaps, also after Clean

New in beta 2:
- Wavy bonds (key Y), radicals (.) and lone pairs (:) from the keyboard; valence warnings
- Ring fills (right-click in a ring), your own element colour schemes (saved with the drawing)
- Text boxes with *italic* and Greek letters (\alpha); charges of complex ions written at the square bracket
- Label placement from real font metrics: bonds end at the letters; charges and mass numbers move out of the way of bonds
- Aromatic rings drawn with alternating double bonds by default (circles optional); η rings (ferrocene) have their own setting
- Carbons with two double bonds (O=C=N, C=C=C) labelled and drawn linear
- Salts from SMILES laid out side by side; metal–ligand bonds longer and straight
- Fixed: letters in exported SVG could be garbled

What is in this beta:
- Freehand drawing with structure recognition, hover + key element entry, right-click menus, optional toolbar
- Organometallics: dative bonds, η bonds with flat or perspective rings (sandwich ferrocene), templates for coordination geometries
- SMILES input/output, structure search (PubChem; CAS Common Chemistry with your own token)
- Formula, molecular weight, exact mass, R/S and E/Z labels, simulated HRMS with isotopic fine structure
- Journal styles (ACS 1996, Angewandte, Nature, RSC), element colours, half-coloured bonds
- Copy/paste, clean structure, rotation, two-finger pan and zoom, movable menus
- Save and open `.csz`, SVG (with embedded structure) and Molfile V3000
