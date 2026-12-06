# Third-party notices

CSZ is licensed under the Apache License 2.0. It bundles or uses:

| Component | License | Use |
| --- | --- | --- |
| [RDKit](https://github.com/rdkit/rdkit) (`@rdkit/rdkit`, RDKit MinimalLib for WebAssembly) | BSD-3-Clause | Chemistry core (bundled in builds); also the source of the generated element table `src/model/element-data.ts` |
| [chemical-elements](https://github.com/cheminfo/chemical-elements) (dev only) | MIT | Source of the generated isotope table `src/model/isotope-data.ts` (isotope masses and natural abundances from NIST, public domain) |
| Jmol element colours | Public colour values from the Jmol project | "Element colours" scheme |

Development-only tools (not shipped): Vite (MIT), vite-plugin-singlefile (MIT), Vitest (MIT), TypeScript (Apache-2.0).
