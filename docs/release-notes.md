**CSZ 1.0 release candidate.** Open it at https://lrones.github.io/csz/ or download `csz-<version>.html` below and open it in a current browser (Chrome, Edge,
Firefox, Safari; PC or tablet). It is one self-contained file, works offline and never uploads your drawings.

Please read the [notes for testers](https://github.com/Lrones/csz/blob/main/docs/beta-testing.md) for a quick
tour, known limitations and how to give feedback.

New in 1.0.0-rc.2 (updates of the installed app):
- The online version and the installed app (PWA) now pick up a new version reliably: it is fetched past the browser's cache and taken at the next start when nothing would be lost (otherwise the "Reload" bar asks as before). When the app comes back from the background it looks for a new version too
- If your browser or installed app still shows an older version (e.g. beta 6): open https://lrones.github.io/csz/, wait for the bar "A new version of CSZ is ready" and choose **Reload** once; from then on updates arrive by themselves

New in 1.0.0-rc.1 (version 1.0: confidentiality check, help and examples):
- **Help** (top bar, F1): getting started, drawing, labels and stereo, schemes and mechanisms, styles and colours, files and formats, tablet and offline use, privacy, and About (version, licence, sources)
- **Examples** (Help or File → Examples…): a reaction scheme with conditions, an SN2 mechanism with curved arrows, metal complexes (ferrocene, Zeise's anion, cisplatin, Wilkinson's catalyst), stereochemistry with R/S and E/Z, colours and filled rings
- **Confidentiality check**: the single-file version now runs only its own script (checked by hash), so even a manipulated file could not run code; every value read from .csz, SVG, PNG, CDXML, CDX and Molfile files is checked or escaped; a browser check confirms that a whole session makes no request to any other host ([privacy](https://github.com/Lrones/csz/blob/main/docs/privacy.md))
- Settings → Privacy → **Delete data in this browser**: removes the backup, your templates, styles, colour schemes, the CAS token and all settings (e.g. on a shared computer)
- **.csz version 1**: the file format is now fixed and [described](https://github.com/Lrones/csz/blob/main/docs/csz-format.md); files of all betas keep opening. Files saved with 1.0 cannot be opened by the betas
- Prepared for more languages: every text of the interface is collected for translators ([localisation](https://github.com/Lrones/csz/blob/main/docs/localization.md)); the interface stays English
- Acceptance list: every Muss requirement has a test or a documented check ([acceptance](https://github.com/Lrones/csz/blob/main/docs/acceptance-1.0.md))

New in beta 8 (milestone M5, 3D and input for Gaussian and ORCA, and the backlog after beta 7):
- File → Export → 3D, Gaussian, ORCA… (also "3D / QC" in Properties): 3D coordinates of the selection or the drawing, pre-optimised with a force field, in a 3D view (drag turns, wheel zooms)
- Organic molecules: conformers from OpenChemLib, relaxed with MMFF94s, the lowest kept; R/S and E/Z stay as drawn
- Metal complexes, η ligands (ferrocene), dative bonds, boron and other elements without MMFF94 parameters: UFF, with the polyhedron at each metal taken from the drawing (square planar, octahedral, cis/trans as drawn)
- Input files for ORCA (.inp) and Gaussian (.gjf): job (optimisation, frequencies, single point), method, basis set, dispersion, solvent (SMD, CPCM), charge and multiplicity from the drawing (editable), cores and memory; the file can be edited before saving. Also XYZ and a 3D Molfile
- Everything is computed in the browser; nothing leaves the device
- Draw tool: a click on an atom or bond selects it; a click on another atom then bonds the two, a second click on the same atom adds a bond in its free direction; a double click on a bond changes its order
- Ring tool: press on an atom and drag to place a new ring bonded to it in the drag direction; press on an empty spot and drag onto an atom to bond the ring to that atom
- Bold double and triple bonds (B on the bond or the bold tool keeps the order), also in CDXML and CDX
- Settings: automatic H on new carbon atoms and on new hetero atoms can be switched off separately; group labels coloured for all elements or the head atom only
- Labels: charges, mass numbers, H and the units of group labels keep an even gap measured at the letter outlines; bonds end at the letter and keep a white gap to charges
- Reference structures: morphinan template after the Blue Book drawing; small counterions placed next to the opposite charge; complexes from SMILES without stereo come out as the most symmetric isomer (trans), @SP and @OH read
- ChemDraw: groups (Ctrl+G) and the stacking order (to front, to back…) are now written to and read from CDXML and CDX. **Testers with ChemDraw:** please check whether ChemDraw shows grouped objects as one group and objects in front or behind as in CSZ (see the [ChemDraw check](https://github.com/Lrones/csz/blob/main/docs/chemdraw-check.md), part E)
- Much faster with large drawings: only the parts that changed are drawn again (dragging and panning in a drawing with 700 atoms went from about 0.6 s to under 10 ms)

New in beta 7 (quality before milestone M5):
- Copy and paste with other programs: Ctrl+C puts the selection (or everything) on the clipboard as a vector picture (SVG, Edge and Chrome; Word and PowerPoint paste it at its true size) and as a sharp PNG (300 dpi, transparent), cut tight round the drawing; Firefox copies the PNG only. File → Export → SMILES / InChI copy the identifiers as text
- Ctrl+V reads SMILES, Molfiles (V2000/V3000), CDXML and CSZ from other programs; a picture copied from CSZ becomes the drawing again
- Automatic backup in this browser: the last drawing comes back after a closed tab or a crash (Settings → Drawing to switch off); a warning before closing with unsaved changes; the example drawing only at the very first start
- Scaling: a handle at the corner of the selection or Arrange → Scale (%); Journal size sets the selection back to the style's bond length
- Groups (Ctrl+G, Ctrl+Shift+G): grouped objects are selected and moved together; Arrange lists every group (pointer over a button marks it), a double click opens a group for single parts
- Stacking: to front, one level forward, one level back, to back (Arrange, object menus, Page up/down, with Shift to the very front/back)
- Esc goes back one step per press, last to the Select tool
- Settings → Privacy → Strictly offline: no online search, every outside connection blocked
- Fully coloured bonds between atoms of different colours fade into the other colour at its end (Settings → Bonds → Gradient (full))
- "Snap to grid" (was Align bonds); British spelling throughout; ⌘ shown on Mac and iPad
- Faster with large drawings: SMILES, InChI and R/S only computed while Properties is open (or R/S shown)
- Fixed: Save no longer names the file structure.csz.json; Install app only shown where the browser offers it

New in beta 6 (milestone M4, tablet, installable app and offline, and ChemDraw CDX):
- Installable app: on the web version, File → Install app… (Chrome, Edge; Safari: Share → Add to Home Screen). After one visit it works without a connection; a bar offers to reload when a new version is ready. Installed, it opens .csz, .cdxml, .cdx and .mol files
- ChemDraw binary CDX: export (File → Export → CDX) and open, with the same content as CDXML
- Tablet: tap an atom for an element bubble (recent elements, + bond, … for the periodic table), long press for the context menu; with a pen, the palm is ignored and fingers move the drawing (Settings → Drawing); larger buttons for touch; up to 1024 px the side bar is a drawer over the canvas
- Preview before placing: rings, templates and bonds at an atom show a faint grey preview first (Settings → Drawing to switch off); templates follow the pointer, a click places them
- Shift+mouse wheel or Tab / Shift+Tab turn the preview in 30° steps (finer when zoomed in) and skip places where nothing new would be drawn; on a bond they switch the ring side. On a tablet, press shows the preview, drag aims, release places
- Zoom control (− % + Fit) at the right of the top bar; snapping and picking get finer when zoomed in, zoom up to 400 %
- Clean keeps a square-planar centre square planar (also the square-planar template)
- Showing or hiding a side bar moves only the windows lying right next to it; Arrange and Properties start closed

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
