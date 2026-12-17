# Analysis window (M6, block 1)

Properties → **Analysis** opens a window for the selected structure (or the whole drawing). Everything is computed in the browser; nothing is sent anywhere.

## Elemental analysis

- Mass fraction of every element in the formula: (number of atoms × standard atomic weight) / M.
- Standard atomic weights: IUPAC CIAAW 2021 (conventional values for elements with an interval, e.g. H 1.008, Li 6.94, S 32.06, Cl 35.45) with the 2024 revisions of Zr, Gd and Lu (`src/model/atomic-weights.ts`). The same weights now give the molar mass everywhere in CSZ.
- Atoms labelled with an isotope (D, ¹³C) count with the mass of that isotope and are listed under their element, as a combustion analyser sees them.
- No solvates: the analysis covers exactly what is selected. A drawn solvent molecule that is selected counts.
- Found values are typed per element. Each element has its own unit (% or ppm = mg/kg) and tolerance, absolute (in the row's unit) or relative (% of the calculated value). Defaults: ±0.40 percentage points (absolute) for C, H, N, S (journal practice), ±2 % relative for all other elements. Units and tolerances are remembered in this browser; measured values are not stored.
- The sentence below the table follows journal style: `Anal. Calcd for C9H8O4: C, 60.00; H, 4.48. Found: C, 59.87; H, 4.51.` The "Text" column chooses the elements it states (default C, H, N, S and every element with a found value).

## Properties

From RDKit: Crippen logP and molar refractivity, TPSA (N and O), H-bond donors and acceptors (RDKit and Lipinski definitions), rotatable bonds, heavy atoms, fraction of sp³ carbon, rings, stereocentres and Lipinski's rule of five. Not available for structures with η bonds or placeholders.

## Duplicates and tautomers

All separate structures of the drawing (single atoms left out) are compared with each other and with the user's own templates:

| Relation | Test |
| --- | --- |
| Identical | same canonical isomeric SMILES |
| Stereoisomers | same SMILES without stereo |
| Tautomers | same standard InChI (mobile H between heteroatoms) or same InChI with `-KET -15T` (keto-enol, 1,5-shifts) |
| Same skeleton | same formula and same heavy-atom skeleton with all bonds single: H atoms and multiple bonds placed differently (simple keto/enol pairs that InChI keeps apart, but also double-bond isomers) |

Hovering a line marks the structures in the drawing.

# MS fragments (M6, block 2)

In the HRMS window, **Mark bonds** turns the pointer into a marker: a click on a bond marks it as a possible cleavage site (red cut), a second click removes the mark; "Done marking" or Esc ends marking. At most 12 sites (4096 combinations). **Mode** (+ or −) at the top sets the polarity for the structure and its fragments.

- Every combination of the marked bonds is cut; the pieces are the fragments. Only structures with a marked bond take part. One cut in a ring changes nothing; two cuts open it.
- Fragments keep the hydrogens their atoms have in the structure (no H added at a cut). Option **±H**: each fragment also with one hydrogen more and one less at a cleavage site (H transfer such as the McLafferty rearrangement).
- The fragments are listed under the peak list, in the same table. Pieces with the same formula are listed once; the number in brackets counts the places they come from. Hovering a row (or a fragment peak in the plot) marks the atoms of all of them.
- Each row has its own ion type for the chosen mode: the fragment ion itself ([F]⁺ / [F]⁻) or an adduct ([F+H]⁺, [F+Na]⁺, [F−H]⁻ …); the select in the heading sets it for all neutral fragments. Pieces that carry a drawn charge are taken as they are. m/z is monoisotopic, electron mass included.
- **In spectrum** adds the fragment's isotope pattern to the simulated spectrum. There are no intensities: every fragment is drawn at 50 % of the parent ion's most abundant peak (arbitrary, the same for all). Off by default. Fragment peaks are labelled in orange; with fragments shown the peak list gets a Species column.
- The marks are not saved with the drawing and disappear when the window is closed. The whole intact structure is not listed again (it is the parent ion).
