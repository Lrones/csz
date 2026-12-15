# CSZ

**CSZ** is a free, browser-based editor for drawing chemical structures that are correct, beautiful and easy to read.

- **Correct:** follows IUPAC recommendations for structure depiction and stereochemistry (R/S, E/Z).
- **Beautiful:** publication-ready output with journal styles (Angewandte Chemie, Nature, JACS), element colour schemes and clean typography.
- **Convertible:** easy exchange between formats and representations (SMILES, MOL/SDF, CDX/CDXML, SVG, PNG and more).
- **Private by design:** runs entirely in your browser as an installable web app (PWA). Your structures never leave your device unless you explicitly choose to send them.

Focus: organic, organometallic and coordination chemistry; single molecules and reaction schemes with mechanism arrows.

> **Status:** public beta (`0.1.0-beta`). What is new in each beta: [docs/release-notes.md](docs/release-notes.md). Chemistry core = RDKit.js (choice explained in [docs/prototype-m0.md](docs/prototype-m0.md)).

## Try the beta

- **In the browser:** https://lrones.github.io/csz/ (latest beta).
- **Offline:** download `csz-<version>.html` from the [latest release](https://github.com/Lrones/csz/releases)
  and open it in Chrome, Edge, Firefox or Safari. It is one self-contained file and works offline.
  Read the [notes for testers](docs/beta-testing.md) for a quick tour and how to give feedback.
- **From source** (Node.js 22+):

  ```sh
  npm install
  npm run dev          # development server at http://localhost:5173
  npm test             # unit and round-trip tests
  npm run build:single # self-contained dist-single/index.html
  ```

## License

Licensed under the [Apache License 2.0](LICENSE).
