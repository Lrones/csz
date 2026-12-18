# Third-party notices

CSZ is licensed under the Apache License 2.0. It bundles or uses:

| Component | License | Use |
| --- | --- | --- |
| [RDKit](https://github.com/rdkit/rdkit) (`@rdkit/rdkit`, RDKit MinimalLib for WebAssembly) | BSD-3-Clause | Chemistry core (bundled in builds); also the source of the generated element table `src/model/element-data.ts` |
| [chemical-elements](https://github.com/cheminfo/chemical-elements) (dev only) | MIT | Source of the generated isotope table `src/model/isotope-data.ts` (isotope masses and natural abundances from NIST, public domain) |
| [Revvity open-source ChemDraw file format library](https://github.com/Glysade/chemdraw) (reference only, no code bundled) | BSD-3-Clause | Source of the CDX property tags, data types and enumeration values in `src/io/cdx.ts` |
| [OpenChemLib JS](https://github.com/cheminfo/openchemlib-js) (`openchemlib`) | BSD-3-Clause | 3D conformers and MMFF94s pre-optimisation (bundled, loaded on first use of the 3D window). Its torsion tables come from the Crystallography Open Database (public domain / CC0) |
| [cclib](https://github.com/cclib/cclib) (reference only, no code bundled) | BSD-3-Clause | Description of the Gaussian and ORCA output formats read by `src/io/qc-output.ts` |
| Covalent radii (Cordero et al., *Dalton Trans.* 2008, 2832) | Published data | Bonds from 3D coordinates (`src/chem/perceive.ts`) |
| UFF atom parameters (Rappé et al., *J. Am. Chem. Soc.* 1992, 114, 10024), as tabulated in RDKit (`Code/ForceField/UFF/Params.cpp`) | BSD-3-Clause (RDKit) | `src/chem/uff-params.ts`, pre-optimisation of metal complexes |
| [opentype.js](https://github.com/opentypejs/opentype.js) | MIT | Glyph outlines and metrics of the built-in fonts (labels, text as outlines in exports) |
| [Arimo and Tinos](https://fontsource.org/) (`@fontsource/arimo`, `@fontsource/tinos`) | SIL Open Font License 1.1 | Built-in fonts (bundled), so that drawings look the same everywhere |
| Standard atomic weights, IUPAC CIAAW 2021 (Prohaska et al., *Pure Appl. Chem.* 2022, 94, 573) with the 2024 revisions of Zr, Gd and Lu, as tabulated in [periodictable](https://github.com/python-periodictable/periodictable) (`mass.py`) | Public domain | `src/model/atomic-weights.ts`: molar masses and elemental analysis |
| Jmol element colours | Public colour values from the Jmol project | "Element colours" scheme |

Development-only tools (not shipped): Vite (MIT), vite-plugin-singlefile (MIT), Vitest (MIT), happy-dom (MIT), TypeScript (Apache-2.0).
