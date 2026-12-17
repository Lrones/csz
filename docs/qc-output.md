# Gaussian and ORCA output (M6, block 3)

File → Open (or **Open output…** in the 3D / QC window) reads a Gaussian `.log`/`.out` or ORCA `.out` file in the browser and shows it in the **QC output** window. Nothing is uploaded.

| Shown | Gaussian | ORCA |
| --- | --- | --- |
| Program, route / ! line | `Gaussian 16:` line, route section | `Program Version`, input `!` line |
| Status | `Normal termination`, `Stationary point found` | `ORCA TERMINATED NORMALLY`, `THE OPTIMIZATION HAS CONVERGED` |
| Charge, multiplicity | `Charge = … Multiplicity = …` | `Total Charge`, `Multiplicity` |
| Geometry | last `Standard orientation` (else `Input orientation`) | last `CARTESIAN COORDINATES (ANGSTROEM)` |
| Energies | last `SCF Done`, zero-point correction, H and G (thermochemistry) | `FINAL SINGLE POINT ENERGY`, `Zero point energy`, `Total Enthalpy`, `Final Gibbs free energy` |
| Vibrations | `Frequencies --`, `IR Inten`, `Raman Activ`, displacements | `VIBRATIONAL FREQUENCIES`, `NORMAL MODES`, `IR SPECTRUM` (ORCA 4–6), `RAMAN SPECTRUM` |
| NMR | `SCF GIAO Magnetic shielding tensor` (isotropic) | `CHEMICAL SHIELDING SUMMARY` |

- **Insert structure**: bonds from the distances (covalent radii of Cordero et al. 2008 + 0.45 Å), bond orders from the valences (Kekulé structures by matching), formal charges where the valences need them (nitro N⁺/O⁻, ammonium, carboxylate), carbonyl ligands as M←C≡O with C⁻/O⁺, other donor bonds to metals dative. RDKit takes R/S and E/Z from the 3D coordinates; hydrogens are folded into their atoms; CSZ lays out the 2D drawing. η-bonded ligands come in as single metal–carbon bonds.
- **3D view** along the principal axes; **Mode** animates a normal mode (an imaginary mode is shown at once, with a warning).
- **Vibrational spectrum**: IR (as transmittance, bands down) or Raman, Lorentzian lines (FWHM), frequencies multiplied by a scaling factor; list to copy.
- **NMR**: δ = σ(reference) − σ. The reference shielding per element is typed or taken from a TMS output at the same level ("Use as reference"); it is remembered in this browser per method and basis. The 3D / QC window writes NMR jobs (`NMR=GIAO` for Gaussian, `NMR` for ORCA).
