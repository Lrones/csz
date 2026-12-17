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

The HRMS window simulates only the selection (a structure or part of one); without a selection it asks for one, and changes in the drawing are simulated once editing pauses (150 ms). In the HRMS window, **Mark bonds** turns the pointer into a marker: a click on a bond marks it as a possible cleavage site (red cut), a second click removes the mark; "Done marking" or Esc ends marking. At most 12 sites (4096 combinations). **Mode** (+ or −) at the top sets the polarity for the structure and its fragments; **z** sets the charge number of the parent ion ([M+2H]²⁺, [M−2H]²⁻, [M]²⁺); it is fixed for drawn ions and for ion types with their own charge ([M+H+Na]²⁺, [2M+H]⁺).

- Every combination of the marked bonds is cut; the pieces are the fragments. Only structures with a marked bond take part. One cut in a ring changes nothing; two cuts open it.
- Fragments keep the hydrogens their atoms have in the structure (no H added at a cut). Option **±H**: each fragment also with one hydrogen more and one less at a cleavage site (H transfer such as the McLafferty rearrangement).
- The fragments are listed under the peak list, in the same table. Pieces with the same composition are listed once; ×n counts the places in the structure they come from. Hovering a row (or a fragment peak in the plot) marks the piece in the drawing with a background like the selection's, in amber; with several places they are shown one after the other (every 1.2 s, "2/3" in the row), the mouse wheel over the row steps through them by hand. A fragment that is in the spectrum also gets a marker in the plot (an arrow at the edge when it lies outside the zoom).
- Each row has its own ion type for the chosen mode: the fragment ion itself ([F]⁺ / [F]⁻) or an adduct ([F+H]⁺, [F+Na]⁺, [F−H]⁻ …), and a charge number z (the ion type taken z times: [F+2H]²⁺, [F]²⁺ …); the select in the heading sets the ion type for all neutral fragments. Pieces that carry a drawn charge are taken as they are. m/z is monoisotopic, electron mass included.
- **Int. %** adds the fragment's isotope pattern to the simulated spectrum at that height, in % of the parent ion's most abundant peak (0 = not shown, the default; above 100 the fragment becomes the base peak). There are no predicted intensities. Fragment peaks are labelled in orange; with fragments shown the peak list gets a Species column.
- **Clear** removes the marks in the selection (bonds with a selected end), or all marks when nothing is selected.
- The marks are not saved with the drawing. Closing the window hides them; when it is opened again in the same session, the marks of bonds that still exist come back, with the intensities and ion types of the fragments. Hovering a peak row (or the parent ion line above the plot) puts the plot marker on that peak, for the parent ion too. The whole intact structure is not listed again (it is the parent ion).

## IR bands

The Analysis window lists typical IR ranges (cm⁻¹, textbook values) of the functional groups
found in the structure by SMARTS (`src/chem/ir-bands.ts`), as a guide for assigning a measured
spectrum without a calculation. A more specific group hides a more general one on the same
atoms (ester C=O instead of ketone C=O). Hover a row to see the atoms. For calculated spectra
open a Gaussian or ORCA frequency job (`qc-output.md`).
