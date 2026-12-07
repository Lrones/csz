# Prototype M0: freehand drawing, metal complexes, chemistry core

Goal of M0: test the two biggest risks before building the real editor, and choose the chemistry core.

1. **Easy drawing**: freehand sketch → structure, and element entry by hovering an atom and pressing a key (two quick keys for two-letter symbols: `C` `l` → Cl). Group abbreviations as recommended by IUPAC (GR-2.3) are typed the same way (`o` `m` `e` → OMe, `c` `o` `2` `m` `e` → CO2Me, `t` `m` `s` → TMS); they count fully in formula and mass, are written reversed when the bond comes from the right (MeO, MeO2C) and are expanded to the full structure for SMILES and MOL export. Typed `Ac` and `Pr` mean acetyl and propyl; actinium and praseodymium are in the periodic table.
2. **Metal complexes**: dative (coordination) bonds, η^n (haptic) bonds such as ferrocene, correct formulas and masses, and a readable 2D layout of coordination centres.

## Chemistry core decision: RDKit.js

Both candidates are BSD-3-Clause and run fully in the browser. They were compared on the same test set
(Node 22, `@rdkit/rdkit` 2026.9.3, `openchemlib` 9.26.0):

| Test | RDKit.js | OpenChemLib JS |
| --- | --- | --- |
| Cisplatin `N->[Pt](Cl)(Cl)<-N` | dative bonds kept: `[NH3]->[Pt](<-[NH3])([Cl])[Cl]` | dative bonds dropped, complex falls apart: `Cl[Pt]Cl.N.N` |
| Wilkinson's catalyst (3 × P→Rh) | kept as one complex | split into 4 fragments |
| [Co(NH3)6]3+ exact mass | 161.0908 (electron mass of the 3+ ion accounted for) | 161.0925 (electrons ignored) |
| Molfile V3000 dative bonds (type 9) | read and written | written for the remaining bond only |
| η bonds (V3000 `ENDPTS`) | read (as dative bond to a dummy atom) | not supported |
| CIP R/S and E/Z | yes (new CIP labeller): (S)-alanine, (E)-but-2-ene | yes |
| 2D layout | CoordGen (handles macrocycles and metals well) | own layout |
| Size | 7.5 MB WebAssembly (2.5 MB gzip) | 1.1 MB JavaScript |
| Load time (Node) | ~120 ms | ~0 (plain JS) |

**Decision: RDKit.js.** Coordination chemistry is in scope, and OpenChemLib's SMILES handling loses
coordination bonds, which would corrupt organometallic structures on round-trips. RDKit's larger
download is acceptable because it is bundled locally and lazy-loaded on first use (the UI works
before it has loaded; formula and masses are computed by CSZ itself).

CSZ keeps its own document model (`.csz`) as the source of truth. RDKit is used for SMILES input and output,
CIP labels, 2D layout of imported structures and as a cross-check for masses (tests compare CSZ's own
formula/mass calculation with RDKit's for organic and organometallic molecules).

## What the prototype does

- **Drawing** (one tool, no mode switching): straight drag of about one bond = one bond in the drawn direction (snaps to 120° to existing bonds only
  within 20°, otherwise a 15° grid), about two bonds = two bonds at 180°, three or more = zigzag chain of
  matching length (n ≈ length / cos 30°, so the chain is as long as the stroke); a long stroke that
  bends is tracked as one zigzag along the whole path (straight part keeps its length, the bend is built
  from 120° angles); a live badge shows how many atoms will be added; a sketched
  zigzag = chain with 120° bond angles (only a nearly straight stroke stays linear); a closed shape = regular ring (fused automatically when drawn on an existing bond);
  sketching over a bond raises its order; a small circle inside a ring makes it aromatic (Kekulé);
  a line from a metal into a ring = η^n bond.
- **Hover + key**: element symbols (`N`, `O`, `C` `l`, `F` `e`, `Z` `n`…), `+`/`-` charge; on bonds `1`–`3`,
  `W` wedge, `H` hash, `D` dative (pressing again flips the direction).
- **Right-click menu** on atoms: element, charge, partial charge δ+/δ−, isotope, explicit H count.
- **Double bond placement**: clicking a double bond with the double-bond tool cycles the second line
  through one side, centred and the other side (stored in `.csz`; default is automatic).
- **Hotkeys tab**: complete overview of all shortcuts (also with `?`), generated from one list in `src/hotkeys.ts`.
- **Optional classic toolbar**: tools, bond types, ring templates, examples. Elements: H C N O S P fixed,
  three slots that adapt to the user's usage (start F Cl Br; decayed counts of element symbols only,
  stored in the browser's localStorage), and `…` opening a fold-out periodic table (search by typing a symbol).
- **Metal complexes**: dative arrows (can be switched to plain lines), η bonds drawn to the ring centroid with
  a delocalisation circle, coordination centres tidied to linear / trigonal / square-planar / octahedral layouts.
- **Journal styles**: ACS 1996, Angewandte, Nature, RSC, with values read from the publishers' ChemDraw style sheets.
  Monochrome or element colours (Jmol colours darkened for readability on white). Bonds stay black by
  default; half-coloured bonds can be switched on per atom (atom menu) or per bond (bond menu).
  Wedges and hashes start at the normal line width, never thinner.
- **Properties**: Hill formula, molecular weight, exact mass, canonical SMILES, R/S and E/Z labels.
- **Files** (all local): `.csz` (JSON), SVG with the `.csz` data embedded (reopens for editing), Molfile V3000
  with dative and η bonds. Round-trip tests cover all three.
- **Privacy**: production builds carry a Content Security Policy; the single-file build uses
  `connect-src` limited to PubChem and CAS Common Chemistry, used only by the online structure search
  (on an explicit click, sending only the typed text); nothing else can leave the page. The RDKit binary is inlined.

## Findings and open points

- Implicit hydrogens on η-bonded atoms: an η attachment counts as one bond for atoms drawn without a
  multiple bond. This gives the right formula however the π system is drawn (Cp with circle or Kekulé
  lines = C5H5, η2-ethylene drawn as C=C = C2H4, η3-allyl = C3H5).
- SMILES cannot express η bonds; CSZ shows no SMILES rather than a wrong one. A future option is CXSMILES
  coordinate bonds.
- Bulky ligands (PPh3) clash when idealising the geometry; the layout step then keeps RDKit's layout.
- Charges of complex ions: done in M1. A square bracket writes the net ionic charge of the atoms inside
  (`[Co(NH3)6]3+`); formal (circled) charges stay on their atoms.
- Label placement: done in M1. Widths, kerning and cap height come from the built-in fonts; bonds end at a
  fixed gap from the outline hull of the letters.
- Not in M0: reactions and arrows, isotope patterns, CDX, filled rings, touch/stylus gestures, PWA install.
