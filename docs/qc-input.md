# 3D coordinates and input for Gaussian and ORCA (milestone M5)

File → Export → **3D, Gaussian, ORCA…** (or **3D / QC** in Properties) opens a window that works on
the selection. Without a selection it takes the drawing only if that holds a single structure;
with several it asks to select one (building 3D for several molecules takes seconds; for an ion
pair or a complex with its counter-ion select all parts). A selection that cuts bonds is refused
(the cut atoms would become radicals).

## How the 3D structure is made (`src/chem/geometry3d.ts`)

1. Group labels are written out (as for SMILES), dashed and dotted bonds are dropped.
2. **Organic molecules** (no metal, no η or dative bonds): OpenChemLib's conformer generator
   builds conformers from its torsion library (COD statistics) with the stereo parities of the
   drawing; every conformer is relaxed with MMFF94s and the lowest is kept ("Tries", default 10).
3. **Everything else** (metals, η ligands, dative bonds, elements MMFF94 has no parameters for,
   or if OpenChemLib counts different hydrogens than the drawing): the drawing is lifted into 3D
   and relaxed with a small UFF (`src/chem/uff.ts`):
   - 1 bond = 1.5 Å, y up; a wedge puts its far atom about 50° in front of the plane, a hash
     behind; depth from a pseudo-3D rotation is kept; a little random depth breaks the plane.
   - Each η ring is turned to face its metal; the metal is held on the ring axis.
   - Hydrogens are added (as many as the drawing shows or implies) away from the neighbours.
   - UFF terms: bond stretch, angle bend, torsion, planarity of sp2 C/N/O (improper torsions
     instead of the UFF inversion term), van der Waals; analytic gradients, L-BFGS.
   - Angles at metals come from the ideal polyhedron that fits the drawing best (linear,
     trigonal planar, tetrahedral, square planar, trigonal bipyramidal, square pyramidal,
     octahedral, pentagonal bipyramidal), so cis/trans and fac/mer are kept as drawn. A flat
     drawing with 4 ligands is square planar for Pt, Pd, Au, Rh and Ir and tetrahedral otherwise;
     with 5 ligands trigonal bipyramidal. With wedges, the usual shape wins unless the other
     fits clearly better.
   - Up to 5 start geometries; the lowest energy whose stereocentres (atoms with wedges) keep
     their handedness is used.

The result is a starting geometry for a DFT optimisation, not a result of its own. Energies are
force-field energies (kcal/mol) and only compare conformers of the same method.

## Moving atoms by hand (`src/chem/viewer3d.ts`, `relaxGeometry` in `geometry3d.ts`)

**Move atoms** in the window switches the view to editing: a drag that starts on an atom moves it
in the screen plane, a drag elsewhere still turns the view. Depth is set by turning the view
first (the atom always moves parallel to the screen). A picked atom brings its end atoms along
(hydrogens, halogens, =O: neighbours with no other neighbour), unless it is an end atom itself.
Mouse, pen and finger work alike; two fingers zoom.

- Every moved atom is marked (orange ring) and counted as held. **Undo** / **Redo** (or Ctrl+Z /
  Ctrl+Y while the window has focus) step through moves and relaxations; a new build (Update 3D,
  New try, Tries) starts again without history.
- **Relax** minimises again. With **Hold moved** (default) the held atoms keep their coordinates
  exactly: UFF typed from the 3D structure itself, with the gradient of held atoms set to zero.
  OpenChemLib's MMFF94s has no way to hold atoms in its JavaScript build, so a held relaxation
  is always UFF. Without held atoms (or with Hold moved off) a MMFF94s structure is relaxed with
  MMFF94s again, a UFF one with UFF.
- The input files, XYZ and MOL 3D always use the geometry shown, moved or relaxed. Until it is
  relaxed, the energy shown is that of the build.

## Charge and multiplicity

Charge = sum of the atom charges; if they are all zero, the charge at a square bracket around
the structure (e.g. 3+). Multiplicity = drawn unpaired electrons (radical dots) + 1, corrected
to fit the parity of the electron count. With a transition metal the window reminds that the
lowest spin state is assumed. Both can be changed in the window.

## Input files (`src/io/qc-input.ts`)

- **ORCA (.inp)**: `! method basis dispersion job CPCM(solvent)`, `%pal nprocs n end` (n > 1),
  `%maxcore` = 75 % of the memory per core in MB, `%cpcm smd true SMDsolvent "…" end` for SMD,
  `* xyz charge multiplicity` block. Composite methods (r²SCAN-3c, B97-3c) without basis set.
  Isotopes as `M = mass`.
- **Gaussian (.gjf)**: `%nprocshared`, `%mem`, `%chk`, route `#P method/basis
  EmpiricalDispersion=GD3BJ|GD3 job SCRF=(SMD|CPCM,Solvent=…)`, title, `charge multiplicity`,
  coordinates, closing blank lines. Isotopes as `C(Iso=13)`. Gaussian has no D4 (D3(BJ) is
  written). Open-shell systems run unrestricted by default in both programs.
- **XYZ** (Å) and **MOL 3D** (Molfile V2000 with bonds, charges and isotopes).

Warnings in the window: method not available in the chosen program, basis set without functions
for an element (Pople and Dunning sets end at Kr), def2 ECPs beyond Kr, charge/multiplicity that
do not fit the electron count.

Acceptance (milestone plan): the files start in Gaussian and ORCA without editing. Round-trip
tests: `test/qc-input.test.ts`, geometry tests: `test/geometry3d.test.ts`.
