# CSZ

**CSZ** is a free, browser-based editor for drawing chemical structures that are correct, beautiful and easy to
convert. It is made for research and publications in organic, organometallic and coordination chemistry.

**Open it:** https://lrones.github.io/csz/ · or download the single file `csz-<version>.html` from the
[releases](https://github.com/Lrones/csz/releases) and open it in any current browser, also without internet.

## Why CSZ

- **Correct.** Depiction and stereo descriptors follow the IUPAC recommendations. Valence errors are marked at once;
  R/S and E/Z come from RDKit. What is drawn and the chemistry always agree (formula, masses, SMILES, InChI).
- **Beautiful.** Journal styles at a click (ACS 1996/JACS, Angewandte Chemie, Nature, RSC, Beilstein), labels set
  with real font metrics, element colour schemes, coloured and filled rings, built-in fonts so that a figure looks
  the same everywhere.
- **Fast to draw.** Freehand sketches become chains and rings, hover + key sets elements (two keys for Cl, Br, Fe…),
  group labels like OMe, CO2Et, PPh3 are understood chemically, a right-click on an atom sets charge, partial charge,
  isotope, radical and lone pairs. Works with mouse, pen and touch.
- **Complete figures.** Reaction schemes with conditions, curved electron-pushing arrows, compound numbers, brackets,
  shapes and text, lined up with one click.
- **Easy to convert.** Open and save .csz, ChemDraw CDXML and CDX, Molfile and SDF; export SVG, PNG, PDF and EPS
  (SVG and PNG open again for editing); SMILES and InChI; 3D coordinates and input files for Gaussian and ORCA; the
  system clipboard for Word and PowerPoint.
- **Private by design.** Everything runs on your device: no server, no account, no tracking. Unpublished structures
  never leave the device unless you export, copy or send them yourself. See [privacy](docs/privacy.md).

## Use it

- **In the browser:** https://lrones.github.io/csz/. File → Install app puts it on your PC or tablet as an app with
  its own window, working offline.
- **As one file:** `csz-<version>.html` from the [latest release](https://github.com/Lrones/csz/releases) runs from
  the disk, a USB stick or an e-mail attachment, without any connection.
- **Help** is in the app (top bar → Help, or F1), with example drawings. Testers: [notes for testers](docs/beta-testing.md).
  What is new: [release notes](docs/release-notes.md).

Status: release candidate of version 1.0 (`1.0.0-rc.1`). Every Muss requirement has a test or a documented check:
[acceptance list](docs/acceptance-1.0.md).

## Documentation

- [Privacy and confidentiality](docs/privacy.md): what stays on the device, the only ways data can leave it, how
  that is enforced and checked
- [The .csz format](docs/csz-format.md), version 1
- [Localisation](docs/localization.md): how a language is added
- [Rendering](docs/rendering.md), [input files for Gaussian and ORCA](docs/qc-input.md),
  [ChemDraw check](docs/chemdraw-check.md), [chemistry core decision](docs/prototype-m0.md)

## Develop

Node.js 22 or newer:

```sh
npm install
npm run dev          # development server at http://localhost:5173
npm test             # unit, round-trip and privacy tests
npm run build        # hosted build (dist/), installable app
npm run build:single # self-contained dist-single/index.html
node scripts/privacy-check.mjs   # after both builds: network check in Chromium (needs Playwright)
```

Contributions are welcome; please keep dependencies under licences compatible with Apache-2.0 (no GPL).

## License

Licensed under the [Apache License 2.0](LICENSE). Third-party components: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
