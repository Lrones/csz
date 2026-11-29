# CSZ

**CSZ** is a free, browser-based editor for drawing chemical structures that are correct, beautiful and easy to read.

- **Correct:** follows IUPAC recommendations for structure depiction and stereochemistry (R/S, E/Z).
- **Beautiful:** publication-ready output with journal styles (Angewandte Chemie, Nature, JACS), element colour schemes and clean typography.
- **Convertible:** easy exchange between formats and representations (SMILES, MOL/SDF, CDX/CDXML, SVG, PNG and more).
- **Private by design:** runs entirely in your browser as an installable web app (PWA). Your structures never leave your device unless you explicitly choose to send them.

Focus: organic, organometallic and coordination chemistry; single molecules and reaction schemes with mechanism arrows.

> **Status:** prototype M0 (freehand drawing, element keys, metal complexes, chemistry core = RDKit.js).
> See [docs/prototype-m0.md](docs/prototype-m0.md).

## Try the prototype

- **Without installing anything:** download `csz-prototype` from the latest CI run (GitHub → Actions → CI → Artifacts),
  unzip and open `index.html` in Chrome, Edge or Firefox. It is one self-contained file and works offline.
- **From source** (Node.js 22+):

  ```sh
  npm install
  npm run dev          # development server at http://localhost:5173
  npm test             # unit and round-trip tests
  npm run build:single # self-contained dist-single/index.html
  ```

## License

Licensed under the [Apache License 2.0](LICENSE).
