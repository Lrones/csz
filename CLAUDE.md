# CLAUDE.md — CSZ project rules

CSZ: browser app (installable PWA) for drawing chemical structures that are correct (IUPAC), beautiful and easy to convert between formats.
Full scope and requirements (v1.1, German): Claude Doc "CSZ Umfang" (https://claude.ai/artifact/C7w8VeAZDQBFzwLnrZQFWC). Read it only when a task needs details beyond this file.

## Communication
- Talk to the owner (Leon) in **German**. Code, comments, commit messages, UI text and docs in the repo: **English**.

## Non-negotiable rules
1. **Confidentiality (Muss):** user drawings, structures and names never leave the device without explicit, per-action consent. No telemetry containing structure data. Strict CSP that blocks outbound connections by default.
2. **Local only:** every Muss feature works fully in the browser, no server. Heavy modules (e.g. OPSIN) are lazy-loaded locally on first use.
3. **License:** Apache-2.0. Only add dependencies with compatible licenses (MIT, BSD, Apache, ISC…). No GPL (e.g. Open Babel). LGPL tools only as separate programs.
4. **Correctness first:** chemistry must follow IUPAC recommendations (depiction, stereo R/S and E/Z). Struct→name generation is low priority (P3) and must follow the IUPAC Color Books.
5. **UI language:** English first; architecture must allow localization later.

## Priorities (Muss = first public version, Soll = second stage, Kann = later)
- Muss: easy, intuitive drawing; freehand sketch → structure recognition; hover + key to set element (two-key for Cl/Br); right-click atom menu (charge, partial charge, isotope…); optional classic toolbar; SMILES input; reaction schemes and mechanism arrows; mass / exact mass / isotope pattern; element colour schemes, bond colours, filled rings; journal styles (Angewandte, Nature, JACS); save + export incl. CDXML (ChemDraw XML).
- Soll: binary CDX export; name → structure (OPSIN, local); shapes and text boxes; tablet use (tap = element, long press = context menu, stylus freehand).
- Kann: Office clipboard, more UI languages, smartphone viewing / small edits.
- Chemical scope: organic, organometallic, coordination complexes. Not polymers or biomolecules.

## Architecture (agreed direction)
- Own format `.csz` (JSON) is the source of truth; embed CSZ data in exported SVG/PNG for round-trips.
- Chemistry core: RDKit.js or OpenChemLib (decided in prototype M0). Own renderer. CDX/CDXML via own converter following the CDX spec.
- Desktop shell (Tauri) only later, if needed.

## Working style
- Keep changes small and reviewable; open PRs, don't push to `main` directly.
- Add round-trip tests for every import/export format.
