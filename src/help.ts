import { esc } from './editor/editor-shared';
import { EXAMPLES } from './examples/gallery';
import { N_, t } from './i18n/i18n';

/**
 * The user guide: the Help window (top bar → Help, F1) and the short "How to draw" list in the
 * side bar. Each paragraph is one translatable text (docs/localization.md) with a small markup:
 * **bold**, [[Key]] for a key, [text](https://…) for a link that opens in a new tab.
 */
export interface HelpSection {
  id: string;
  title: string;
  paragraphs: string[];
  /** Shown as a list instead of paragraphs. */
  list?: boolean;
}

/** The short list in the side bar ("How to draw"), also the start of the Drawing section. */
export const QUICK_HELP: string[] = [
  N_('**Straight drag**: about 1 bond long = one bond, about 2 = straight line (180°), 3 or more = zigzag chain of that length. The badge shows how many atoms you will add. **Sketch** a zigzag = chain (120°), a closed shape = ring.'),
  N_('Sketch over a bond = higher order; a small circle inside a ring = aromatic.'),
  N_('Line from a metal into a ring = η bond (e.g. ferrocene). Right-click the η bond to show the ring flat or in perspective.'),
  N_('**Click** an atom = select it; then click another atom = bond between the two, click the atom again = new bond. **Click** a bond = change it with the bond tool (or hover + [[1]]–[[3]]). Click an empty spot = new bond. [[Esc]] deselects.'),
  N_('**Ring**: click an atom or bond = ring on it; drag from an atom = ring bonded to it; drag from an empty spot onto an atom = ring there, bonded to that atom. A faint preview shows where a ring, bond or template goes; [[Shift]]+wheel or [[Tab]] turns it, a short drag aims it.'),
  N_('**Tablet**: tap an atom to choose its element, long press = right-click, the pen draws (a resting hand is ignored), two fingers move and zoom.'),
  N_('**Hover + key** sets the element: N, O, S… Two quick keys for two letters: C l = Cl, B r = Br, F e = Fe, P t = Pt.'),
  N_('Hover atom: [[+]]/[[-]] charge. Hover bond: [[1]]–[[3]] order, [[W]] wedge, [[H]] hash, [[Y]] wavy, [[B]] bold, [[D]] dative (again = flip), [[-]] dashed, [[.]] dotted.'),
  N_('**Schemes**: pick an arrow under Scheme and drag (or click) to draw it. Double-click an arrow to choose its kind and write the conditions above and below; drag its ends to change it.'),
  N_('**Figures**: **1, 2** numbers the structures in bold (consecutively, renumbered on their own), **+** places plus signs, **Arrange** (top bar) lines up a row of structures, arrows and + signs and aligns, spaces or mirrors the selected objects. With the arrow tool, drag an arrow’s body to bend it. Frames, ellipses and lines are under Scheme too.'),
  N_('**Mechanisms**: with a curved arrow (Scheme), drag from the electrons (an atom with its lone pair, or a bond) to where they go. It stays attached; drag it to bend it.'),
  N_('**Tools and actions**: buttons under Tool (including Ring), Scheme, Bond and Element stay on until you pick another; Actions run once on the selection (or everything).'),
  N_('**Properties** (top bar): formula, masses, SMILES and InChI of the selection or drawing, click a value to copy it; Label writes the ticked properties under the structure; MS opens the mass spectrum; Analysis gives the elemental analysis (calculated and found, tolerance per element, % or ppm, journal sentence), logP, TPSA and the rule of five, typical IR bands of the functional groups, and finds duplicates, stereoisomers and tautomers; in the MS window choose + or − mode and the charge z; Mark bonds there lists the fragments of the bonds you mark as cleavage sites under the spectrum, each with its own ion type, charge and an intensity in % to simulate it in the spectrum (0 = not shown).'),
  N_('[[Del]] deletes, right-click for more, [[Ctrl]]+[[Z]]/[[Y]] undo/redo, wheel zooms.'),
];

export const HELP_SECTIONS: HelpSection[] = [
  {
    id: 'start',
    title: N_('Getting started'),
    paragraphs: [
      N_('CSZ draws chemical structures that are correct (IUPAC recommendations for depiction and stereo descriptors) and ready for a paper. Everything runs in this browser: nothing is installed and nothing is uploaded.'),
      N_('**1. Draw.** Drag from an empty spot to draw a bond or a chain, or sketch freehand: a zigzag becomes a chain, a closed shape a ring. Or paste a structure with [[Ctrl]]+[[V]] (SMILES, Molfile, ChemDraw CDXML) or type a SMILES under File → Insert SMILES.'),
      N_('**2. Set elements.** Point at an atom and press its key: [[N]], [[O]], [[S]]…; two quick keys for two letters ([[C]] [[l]] = Cl). Right-click an atom for charge, isotope, radical, lone pairs, partial charge and H count.'),
      N_('**3. Make it clean.** Clean (Actions) gives standard bond lengths and angles. Settings → Style sets the journal style (ACS 1996, Angewandte Chemie, Nature, RSC, Beilstein).'),
      N_('**4. Check it.** Atoms with a wrong valence get a red dashed circle. Properties shows formula, masses, SMILES and InChI; R/S and E/Z labels come from RDKit.'),
      N_('**5. Save and export.** File → Save (.csz) keeps everything. Export writes SVG, PNG, PDF, EPS, CDXML, CDX, Molfile, SMILES and InChI; SVG and PNG from CSZ open again in CSZ for editing.'),
      N_('Try the **Examples** in this window to see what a finished figure looks like, and the **Hotkeys** tab in the side bar for every shortcut ([[?]]).'),
    ],
  },
  { id: 'draw', title: N_('Drawing structures'), list: true, paragraphs: QUICK_HELP },
  {
    id: 'chem',
    title: N_('Labels, charges and stereo'),
    paragraphs: [
      N_('**Group labels** such as Me, Et, Ph, OMe, CO2Et, Boc, PPh3 are understood chemically (formula, SMILES, masses). Type them on an atom quickly ([[O]] [[M]] [[e]]) or with the atom menu. **Label** (Actions) turns a selected substituent into a label and expands a label back into skeletal formula.'),
      N_('**Charges**: a circled charge (⊕ ⊖) is a formal charge, a plain one (+ −) an ionic charge; each charge can be switched in the atom menu. A charge on a whole complex goes on its square bracket (Tool → Brackets, right-click the bracket).'),
      N_('**Stereo**: wedge, hashed wedge and wavy bonds (Bond, or hover + [[W]] [[H]] [[Y]]); the narrow end is where you started. Settings → Show → R/S, E/Z shows the CIP descriptors. Bold bonds and crossings with a gap give perspective drawings.'),
      N_('**Metal complexes**: dative bonds ([[D]] on a bond) point from donor to acceptor; a line from a metal into a ring makes an η bond. Complexes from SMILES get square-planar or octahedral layouts with straight axes.'),
      N_('Carbon atoms without a label carry as many H as their valence needs; a written "C" label means carbon without H (Settings → Auto H). What is drawn and the chemistry always agree.'),
    ],
  },
  {
    id: 'schemes',
    title: N_('Schemes and mechanisms'),
    paragraphs: [
      N_('**Arrows** (Scheme): reaction, equilibrium, resonance, retrosynthesis, failed or planned steps. Double-click an arrow for its kind and the conditions above and below; bend it by dragging its body.'),
      N_('**Curved arrows** show where electrons go: drag from a lone pair (atom) or a bond to an atom or bond. Full head = electron pair, half head = one electron.'),
      N_('**Compound numbers** (1, 2 under Actions) are bold, consecutive and renumbered automatically; the same compound keeps its number. **Arrange** lines up structures, arrows and + signs on one row.'),
      N_('Text boxes (Tool → Text) take _2 subscript, ^+ superscript, _{12}, ^{2+}, *italic* and Greek letters with \\alpha, \\beta… or the character pad.'),
    ],
  },
  {
    id: 'style',
    title: N_('Styles, colours and figures'),
    paragraphs: [
      N_('**Journal styles** set bond length, line widths, font and sizes exactly as the journals ask (Settings → Style). Your own styles are kept in this browser and can be saved with a drawing.'),
      N_('**Colours**: element colours (Settings → Colours) with your own schemes, bonds half or fully in the element colour, coloured atoms, bonds and arrows, highlighter colours, and filled rings (right-click inside a ring).'),
      N_('**Arrange** (top bar): align, space, group ([[Ctrl]]+[[G]]), stack, scale and mirror. Frames, ellipses and lines are under Scheme.'),
      N_('Exported text is turned into outlines of the built-in fonts (Arimo, Tinos), so a figure looks the same everywhere and no font is missing.'),
    ],
  },
  {
    id: 'files',
    title: N_('Files, formats and the clipboard'),
    paragraphs: [
      N_('**.csz** is CSZ’s own file (open JSON, described in the documentation): it keeps everything exactly as drawn, and files of older versions keep opening.'),
      N_('**Open**: .csz, SVG and PNG made by CSZ, ChemDraw CDXML and CDX, Molfile (V2000 and V3000) and SDF. **Export**: SVG (vector, editable in CSZ), PNG at 300 or 600 dpi (editable in CSZ), PDF and EPS (vector), CDXML and CDX for ChemDraw, Molfile V3000, SMILES and InChI.'),
      N_('**Clipboard**: [[Ctrl]]+[[C]] copies the selection (or everything) as a picture (SVG and PNG) for Word, PowerPoint and other programs, and as data for CSZ. [[Ctrl]]+[[V]] reads SMILES, Molfiles, CDXML and CSZ.'),
      N_('**3D and quantum chemistry**: File → Export → 3D, Gaussian, ORCA… makes force-field pre-optimised 3D coordinates and input files (.gjf, .inp, XYZ), computed in the browser. Move atoms lets you drag atoms in the 3D view (turn the view for depth), undo, and relax again with the moved atoms held. File → Open reads Gaussian and ORCA output (.log, .out): energies, final structure with stereo, animated normal modes, IR/Raman spectrum and NMR shifts.'),
      N_('**Backup**: the last drawing is kept in this browser and comes back after a closed tab or a crash (Settings → Drawing). It is a safety net, not a replacement for saving files.'),
    ],
  },
  {
    id: 'tablet',
    title: N_('Tablet, pen and offline use'),
    paragraphs: [
      N_('**Tablet**: tap an atom to choose its element, long press = right-click menu, the pen draws and a resting hand is ignored, one finger moves the drawing once a pen was used, two fingers zoom. The tool bars fold away for more room.'),
      N_('**Offline**: once opened, CSZ works without internet. File → Install app puts it on the device as an app with its own window. The single-file version (csz-<version>.html) works from a USB stick or an e-mail attachment, without any connection.'),
      N_('Phones can open and view drawings; drawing on a phone comes in a later version.'),
    ],
  },
  {
    id: 'privacy',
    title: N_('Privacy'),
    paragraphs: [
      N_('**Your drawings stay on this device.** CSZ has no server, no account, no tracking and no error reporting. The app’s security policy blocks every connection to other hosts.'),
      N_('Data leaves the device only when you do it yourself: saving or exporting a file, copying to the clipboard, sending an e-mail from your own mail program, or the online structure search (File menu), which sends only the text you type there to PubChem or CAS Common Chemistry.'),
      N_('Settings → Privacy → **Strictly offline** switches the online search off and blocks every outside connection. **Delete data in this browser** removes the backup, your templates, styles, colour schemes, the CAS token and all settings.'),
      N_('SVG and PNG files exported from CSZ contain the drawing data so that they open again for editing. Export a PDF or EPS when a picture should carry only the picture.'),
    ],
  },
];

/** Inline markup of a help text → HTML (escaped). */
export function helpMarkup(text: string): string {
  return esc(text)
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/\[\[(.+?)\]\]/g, '<kbd>$1</kbd>')
    .replace(/\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
}

/** The side bar list ("How to draw"). */
export function quickHelpHtml(): string {
  return `<ul>${QUICK_HELP.map((p) => `<li>${helpMarkup(t(p))}</li>`).join('')}</ul>`;
}

function sectionHtml(s: HelpSection): string {
  const body = s.list ? `<ul>${s.paragraphs.map((p) => `<li>${helpMarkup(t(p))}</li>`).join('')}</ul>` : s.paragraphs.map((p) => `<p>${helpMarkup(t(p))}</p>`).join('');
  return `<section class="help-section" id="help-${s.id}"><h2>${esc(t(s.title))}</h2>${body}</section>`;
}

function examplesHtml(): string {
  return `<section class="help-section" id="help-examples"><h2>${esc(t('Examples'))}</h2><p>${esc(t('Each example opens as a drawing of its own (Undo brings your drawing back). Change it, take it apart, or save it as a starting point.'))}</p><div class="example-grid">${EXAMPLES.map(
    (e) => `<button type="button" class="example-card" data-example="${esc(e.key)}"><b>${esc(t(e.title))}</b><span>${esc(t(e.description))}</span></button>`,
  ).join('')}</div></section>`;
}

/** The About section: version, licence, sources and how to give feedback. */
function aboutHtml(version: string): string {
  const p = [
    t('CSZ {version} · chemical structure drawing in the browser.', { version }),
    N_('Free software under the [Apache License 2.0](https://github.com/Lrones/csz/blob/main/LICENSE). Source code, documentation and releases: [github.com/Lrones/csz](https://github.com/Lrones/csz).'),
    N_('Built with RDKit.js and OpenChemLib (BSD licences), opentype.js (MIT) and the fonts Arimo and Tinos (SIL Open Font License); all of them run locally. Details: [third-party notices](https://github.com/Lrones/csz/blob/main/THIRD_PARTY_NOTICES.md).'),
    N_('Found a mistake or missing something? Tell us in the [issue tracker](https://github.com/Lrones/csz/issues) and mention the version above. Please do not attach confidential structures there.'),
    N_('More: [privacy](https://github.com/Lrones/csz/blob/main/docs/privacy.md) · [the .csz format](https://github.com/Lrones/csz/blob/main/docs/csz-format.md).'),
  ];
  return `<section class="help-section" id="help-about"><h2>${esc(t('About CSZ'))}</h2>${p.map((x, i) => `<p>${i === 0 ? esc(x) : helpMarkup(t(x))}</p>`).join('')}</section>`;
}

/** Table of contents and all sections of the Help window. */
export function helpWindowHtml(version: string): string {
  const toc: [string, string][] = [
    ...HELP_SECTIONS.slice(0, 1).map((s): [string, string] => [s.id, t(s.title)]),
    ['examples', t('Examples')],
    ...HELP_SECTIONS.slice(1).map((s): [string, string] => [s.id, t(s.title)]),
    ['about', t('About CSZ')],
  ];
  const body = [sectionHtml(HELP_SECTIONS[0]), examplesHtml(), ...HELP_SECTIONS.slice(1).map(sectionHtml), aboutHtml(version)].join('');
  return `<div class="help-head"><b>${esc(t('Help'))}</b><button type="button" class="ms-close" data-help-close title="${esc(t('Close (Esc)'))}" aria-label="${esc(t('Close'))}">×</button></div>
<div class="help-body"><nav class="help-toc" aria-label="${esc(t('Contents'))}">${toc.map(([id, title]) => `<a href="#help-${id}" data-help-goto="${id}">${esc(title)}</a>`).join('')}</nav><div class="help-content" tabindex="0">${body}</div></div>`;
}
