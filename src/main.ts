import { STRICT_OFFLINE_POLICY } from './pwa/csp';
import { initLocale } from './i18n/locales';
import { helpWindowHtml, quickHelpHtml } from './help';
import { exampleCsz } from './examples/gallery';
import './style.css';
import { analyse, expandAbbreviations, loadRDKit, molblockToMolecule, smilesToMolecule } from './chem/rdkit';
import { appleKeys, cszFromHtml, isApple, pastedKind, smilesWord } from './io/clipboard';
import { Editor, LABEL_FIELDS, type LabelField, type Tool } from './editor/editor';
import type { BondTool } from './editor/sketch';
import { BOND_GROUPS, BOND_GROUP_ORDER, BOND_GROUP_TITLES, BOND_ICONS, BOND_NAMES, BOND_TITLES, LAST_BONDS_KEY, bondGroupOf, parseLastBonds, withLastBond, type BondGroup, type LastBonds } from './editor/bond-tools';
import { arrangeWilkinson, ferrocene, SMILES_EXAMPLES, zeise } from './examples';
import { buildGeometry, GEOMETRIES, geometryIcon } from './templates';
import { hotkeysHtml } from './hotkeys';
import { keepWindowsInPlace, makeDraggable } from './editor/draggable';
import { PeriodicPicker } from './editor/periodic-picker';
import { FIXED_ELEMENTS, RecentElements } from './editor/recent-elements';
import { parseCsz, serializeCsz } from './io/csz';
import { hitLabel, resolveHit, searchStructures, type SearchHit } from './io/structure-search';
import { fromMolfileV3000, toMolfileV3000 } from './io/molfile';
import { parseCdx, toCdx } from './io/cdx';
import { parseCdxml, toCdxml } from './io/cdxml';
import { addPngData, readPngData } from './io/png';
import { toEps, toPdf } from './io/vector';
import { abbreviation } from './model/abbreviations';
import { defaultElementColor, elementColor, shownSymbol } from './model/elements';
import { ACTIVE_SCHEME_KEY, adoptScheme, cleanScheme, exportScheme, importScheme, loadSchemes, saveSchemes, uniqueName, type ColorScheme } from './io/color-schemes';
import { BRACKET_KINDS, Molecule, type BondColoring, type BracketKind } from './model/molecule';
import { cszMetadata, extractCszFromSvg } from './io/svg-embed';
import { renderSvgDocument, setLabelColorDefault } from './render/render';
import { setAutoHydrogens } from './model/chemistry';
import { arrowIconSvg } from './render/arrows';
import { arrowKindsHtml, bindArrowPanel } from './editor/arrow-panel';
import type { AlignMode } from './editor/align';
import { curveIconSvg } from './render/curves';
import { SHAPE_NAMES, shapeIconSvg } from './render/shapes';
import { TOOL_SHAPES, type ShapeKind } from './model/molecule';
import { registerFonts } from './render/fonts';
import { missingGlyphs, outlineText } from './render/outline';
import { initStyleDialog } from './style-dialog';
import { initMassSpectrumPanel } from './ms-panel';
import { initQcPanel } from './qc-panel';
import { initAnalysisPanel } from './analysis-panel';
import { initQcOutputPanel } from './qc-output-panel';
import { parseQcOutput } from './io/qc-output';
import { initPwa } from './pwa/register';
import { Autosave, backupAge, indexedDbStore } from './io/autosave';
import { deleteTemplate, exportTemplates, importTemplates, loadTemplates, renameTemplate, saveTemplate, templateCategories, templateMolecule, userTemplates, type UserTemplate } from './io/user-templates';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;

const statusEl = $('#status');
let storage: Storage | undefined;
try {
  storage = window.localStorage;
} catch {
  storage = undefined;
}
// "Strictly offline" (Settings, Leon 2026-12-13): no connection to any server at all. A second
// Content Security Policy is added to the page (policies only ever tighten), so even the
// online structure search cannot reach PubChem or CAS; switching it off needs a reload.
const STRICT_OFFLINE_KEY = 'csz.strictOffline.v1';
let strictOffline = storage?.getItem(STRICT_OFFLINE_KEY) === '1';
/** The online search is blocked in this page (Strictly offline was on at some point). */
let connectionsLocked = false;
function lockConnections(): void {
  if (connectionsLocked) return;
  connectionsLocked = true;
  const meta = document.createElement('meta');
  meta.httpEquiv = 'Content-Security-Policy';
  meta.content = STRICT_OFFLINE_POLICY;
  document.head.prepend(meta);
}
if (strictOffline) lockConnections();
const recent = new RecentElements(storage);
/** Backup of the drawing in this browser (set up further down, before the drawing starts). */
let autosave: Autosave | null = null;
// Language (English unless a catalogue for another one is chosen, see docs/localization.md).
void initLocale();
registerFonts();
const editor = new Editor($('#canvas') as unknown as SVGSVGElement, $('#context-menu'), {
  onChange: (info) => {
    $('#p-formula').innerHTML = info.formula;
    $('#p-mw').textContent = info.mw;
    $('#p-exact').textContent = info.exact;
    $('#p-smiles').textContent = info.smiles;
    $('#p-inchi').textContent = info.inchi;
    $('#p-inchikey').textContent = info.inchiKey;
    $('#p-note').textContent = info.note;
    queueMicrotask(updateUndoButtons); // also fires while the editor is being constructed
    queueMicrotask(() => msPanel.refresh());
    queueMicrotask(() => qcPanel.refresh());
    queueMicrotask(() => analysisPanel.refresh());
    queueMicrotask(() => markToolKinds()); // a bracket's menu sets the kind for new brackets
    queueMicrotask(showEmptyHint);
    queueMicrotask(() => refreshGroupList());
  },
  onStatus: (text) => (statusEl.textContent = text),
  onClipboard: () => queueMicrotask(updateUndoButtons),
  onCommit: () => autosave?.changed(),
  // SMILES, InChI and R/S only while the Properties window is open (or R/S is shown).
  analysisWanted: () => document.getElementById('props-panel')?.hidden === false,
  onArrowKind: () => markArrowKind(),
  onCurveKind: () => markArrowKind(),
  onPlacing: (key) => markPlacing(key),
  onSelectTool: () => useSelectTool(),
  onZoom: (z) => {
    const el = document.getElementById('zoom-level');
    if (el) el.textContent = `${Math.round(z * 100)} %`;
  },
  onAtomTap: (id, x, y) => openAtomBubble(id, x, y),
  onElementUsed: (el, replacesLast) => {
    const before = recent.dynamic().join();
    recent.use(el, replacesLast);
    if (recent.dynamic().join() !== before) renderElementButtons();
  },
});
// Development server only (never in a build): a handle for the render benchmark (scripts/bench-render.mjs).
if (import.meta.env.DEV) (window as { __cszBench?: unknown }).__cszBench = { editor };
// Simulated HRMS of the selection (refreshed from onChange, which runs its microtasks after this line).
const msPanel = initMassSpectrumPanel(editor, $('.canvas-wrap'));
// 3D structure and Gaussian/ORCA input (built on request; the download helper is hoisted).
const qcPanel = initQcPanel(editor, $('.canvas-wrap'), (name, content, type) => download(name, content, type));
// Elemental analysis, RDKit properties, duplicates and tautomers.
const analysisPanel = initAnalysisPanel(editor, $('.canvas-wrap'));
// Gaussian and ORCA output files (opened with File → Open).
const qcOutputPanel = initQcOutputPanel(editor, $('.canvas-wrap'), (text) => (statusEl.textContent = text));

// Structure properties: a movable window, opened from the top bar; closed at start.
const propsPanel = $('#props-panel');
const propsToggle = $<HTMLButtonElement>('#props-toggle');
makeDraggable(propsPanel, { window: true });
function showProps(show: boolean): void {
  propsPanel.hidden = !show;
  if (show) void editor.refreshAnalysis();
  propsToggle.classList.toggle('active', show);
  propsToggle.setAttribute('aria-pressed', String(show));
}
propsToggle.addEventListener('click', () => showProps(propsPanel.hidden === true));
$('#props-close').addEventListener('click', () => showProps(false));
showProps(false);
// Which properties the Label button writes (ticked in the window; remembered).
const LABEL_FIELDS_KEY = 'csz.labelFields.v1';
const labelBoxes = [...propsPanel.querySelectorAll<HTMLInputElement>('[data-label-field]')];
let savedFields: string[] = ['formula', 'mw'];
try {
  const v = JSON.parse(storage?.getItem(LABEL_FIELDS_KEY) ?? 'null');
  if (Array.isArray(v)) savedFields = v;
} catch {
  /* defaults */
}
for (const b of labelBoxes) {
  b.checked = savedFields.includes(b.dataset.labelField!);
  b.addEventListener('change', () => {
    try {
      storage?.setItem(LABEL_FIELDS_KEY, JSON.stringify(labelFields()));
    } catch {
      /* not remembered */
    }
  });
}
function labelFields(): LabelField[] {
  return LABEL_FIELDS.filter((k) => labelBoxes.some((b) => b.checked && b.dataset.labelField === k));
}
// A click on a value copies it (plain text) to the clipboard.
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}
propsPanel.querySelectorAll<HTMLElement>('dd.copyable').forEach((dd) => {
  const copy = async () => {
    const text = (dd.textContent ?? '').trim();
    if (!text || text === '–') return;
    const name = dd.previousElementSibling?.textContent?.trim() ?? 'Value';
    statusEl.textContent = (await copyText(text)) ? `${name} copied: ${text.length > 60 ? text.slice(0, 57) + '…' : text}` : 'Could not copy (clipboard blocked)';
    // Feedback: the field lights up green and shows a copy symbol and "Copied!" instead of the value.
    dd.querySelector('.copied-badge')?.remove();
    const badge = document.createElement('span');
    badge.className = 'copied-badge';
    badge.innerHTML = `<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/></svg>Copied!`;
    dd.appendChild(badge);
    dd.classList.add('copied');
    setTimeout(() => {
      dd.classList.remove('copied');
      badge.remove();
    }, 900);
  };
  dd.addEventListener('click', copy);
  dd.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      void copy();
    }
  });
});
// Redraw once the built-in fonts are ready (the first drawing may use a fallback font).
void document.fonts?.ready.then(() => editor.render());
editor.fit();

// ---------------------------------------------------------------- settings

const styleSelect = $<HTMLSelectElement>('#style-select');
const styleUi = initStyleDialog(editor, styleSelect, () => undefined);
const colorSelect = $<HTMLSelectElement>('#color-select');
// The user's own colour schemes (browser only). The one in use travels in each saved .csz.
const schemes: ColorScheme[] = loadSchemes(storage);
{
  const active = schemes.find((x) => x.name === storage?.getItem(ACTIVE_SCHEME_KEY));
  if (active) editor.updateSettings({ colors: 'jmol', colorScheme: active });
}
function rememberActiveScheme(): void {
  try {
    const name = editor.settings.colorScheme?.name;
    if (name) storage?.setItem(ACTIVE_SCHEME_KEY, name);
    else storage?.removeItem(ACTIVE_SCHEME_KEY);
  } catch {
    /* not persisted */
  }
}
function useScheme(s: ColorScheme | undefined): void {
  editor.updateSettings({ colors: s || editor.settings.colors === 'jmol' ? 'jmol' : editor.settings.colors, colorScheme: s });
  rememberActiveScheme();
  syncSettingsUi();
}
function fillColorSelect(): void {
  const cur = editor.settings.colorScheme;
  colorSelect.innerHTML =
    `<option value="mono">Monochrome</option><option value="jmol">Element colours</option>` +
    schemes.map((x, i) => `<option value="scheme:${i}">${x.name.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)}</option>`).join('');
  const idx = cur ? schemes.findIndex((x) => x.name === cur.name) : -1;
  colorSelect.value = editor.settings.colors === 'mono' ? 'mono' : idx >= 0 ? `scheme:${idx}` : 'jmol';
  const own = idx >= 0 && editor.settings.colors !== 'mono';
  for (const id of ['#scheme-rename', '#scheme-export', '#scheme-delete']) $<HTMLButtonElement>(id).disabled = !own;
}
colorSelect.addEventListener('change', () => {
  const v = colorSelect.value;
  if (v.startsWith('scheme:')) return useScheme(schemes[Number(v.slice(7))]);
  editor.updateSettings({ colors: v as 'mono' | 'jmol', ...(v === 'jmol' ? { colorScheme: undefined } : {}) });
  rememberActiveScheme();
  syncSettingsUi();
});
/** The scheme the periodic table edits: the one in use, or a new one. */
function editableScheme(): ColorScheme {
  const cur = editor.settings.colorScheme;
  const stored = cur && schemes.find((x) => x.name === cur.name);
  if (stored) return stored;
  const s = { name: uniqueName(schemes, 'My colours'), colors: {} };
  schemes.push(s);
  return s;
}
$('#scheme-new').addEventListener('click', () => {
  const s = { name: uniqueName(schemes, 'My colours'), colors: {} };
  schemes.push(s);
  saveSchemes(storage, schemes);
  useScheme(s);
  statusEl.textContent = `New colour scheme "${s.name}": open the periodic table (…) and click an element's colour to change it.`;
});
// Rename in place (no browser dialog): the button turns into a name field until Enter or Esc.
$('#scheme-rename').addEventListener('click', () => {
  const s = editableScheme();
  const btn = $<HTMLButtonElement>('#scheme-rename');
  const input = document.createElement('input');
  input.value = s.name;
  input.maxLength = 60;
  input.size = 14;
  input.title = 'Name of the colour scheme · Enter: rename, Esc: cancel';
  btn.hidden = true;
  btn.after(input);
  input.focus();
  input.select();
  let done = false;
  const finish = (apply: boolean) => {
    if (done) return;
    done = true;
    input.remove();
    btn.hidden = false;
    const name = input.value.trim();
    if (!apply || !name || name === s.name) return;
    s.name = uniqueName(schemes.filter((x) => x !== s), name);
    saveSchemes(storage, schemes);
    useScheme({ ...s, colors: { ...s.colors } });
  };
  input.addEventListener('keydown', (ev) => {
    ev.stopPropagation(); // typing a name must not reach the editor's hotkeys
    if (ev.key === 'Enter') finish(true);
    else if (ev.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
});
$('#scheme-export').addEventListener('click', () => {
  const s = editor.settings.colorScheme;
  if (s) download(`${s.name.replace(/[^\w.-]+/g, '_')}.csz-colors.json`, exportScheme(s), 'application/json');
});
const schemeFile = $<HTMLInputElement>('#scheme-file');
$('#scheme-import').addEventListener('click', () => schemeFile.click());
schemeFile.addEventListener('change', async () => {
  const file = schemeFile.files?.[0];
  schemeFile.value = '';
  if (!file) return;
  try {
    const s = adoptScheme(schemes, importScheme(await file.text()));
    saveSchemes(storage, schemes);
    useScheme({ ...s, colors: { ...s.colors } });
    statusEl.textContent = `Colour scheme "${s.name}" added.`;
  } catch (err) {
    statusEl.textContent = `Could not import the colour scheme: ${(err as Error).message}`;
  }
});
$('#scheme-delete').addEventListener('click', () => {
  const cur = editor.settings.colorScheme;
  const i = cur ? schemes.findIndex((x) => x.name === cur.name) : -1;
  if (i < 0) return;
  schemes.splice(i, 1);
  saveSchemes(storage, schemes);
  useScheme(undefined);
  statusEl.textContent = `Colour scheme "${cur!.name}" deleted; element colours in use.`;
});
const bondColoringSel = $<HTMLSelectElement>('#bond-coloring');
bondColoringSel.addEventListener('change', () => editor.updateSettings({ bondColoring: bondColoringSel.value as BondColoring }));
const gradient = $<HTMLInputElement>('#bond-gradient');
gradient.addEventListener('change', () => editor.updateSettings({ bondGradient: gradient.checked }));
const endGradient = $<HTMLInputElement>('#end-gradient');
endGradient.addEventListener('change', () => editor.updateSettings({ endGradient: endGradient.checked }));
const dative = $<HTMLInputElement>('#dative-arrows');
dative.addEventListener('change', () => editor.updateSettings({ dativeArrows: dative.checked }));
const aroCircles = $<HTMLInputElement>('#aromatic-circles');
const hapticSel = $<HTMLSelectElement>('#haptic-style');
aroCircles.addEventListener('change', () => editor.updateSettings({ aromaticCircles: aroCircles.checked }));
hapticSel.addEventListener('change', () => editor.updateSettings({ hapticStyle: hapticSel.value as 'circle' | 'dashed' | 'ionic' }));
const lonePairSel = $<HTMLSelectElement>('#lone-pairs');
lonePairSel.addEventListener('change', () => editor.updateSettings({ lonePairs: lonePairSel.value as 'off' | 'dots' | 'bar' }));
// Drawing preferences of this browser (not saved with drawings).
function prefCheckbox(sel: string, key: string, apply: (on: boolean) => void): void {
  const box = $<HTMLInputElement>(sel);
  box.checked = storage?.getItem(key) !== '0';
  apply(box.checked);
  box.addEventListener('change', () => {
    apply(box.checked);
    try {
      storage?.setItem(key, box.checked ? '1' : '0');
    } catch {
      /* not remembered */
    }
  });
}
// Automatic H saturation of new atoms and the default label colouring: for the whole app, remembered in this browser.
const hydrogenPref = { carbon: true, hetero: true };
prefCheckbox('#h-carbon', 'csz.autoHCarbon.v1', (on) => {
  hydrogenPref.carbon = on;
  setAutoHydrogens(hydrogenPref);
});
prefCheckbox('#h-hetero', 'csz.autoHHetero.v1', (on) => {
  hydrogenPref.hetero = on;
  setAutoHydrogens(hydrogenPref);
});
{
  const sel = $<HTMLSelectElement>('#label-colors');
  const LABEL_COLORS_KEY = 'csz.labelColors.v1';
  sel.value = storage?.getItem(LABEL_COLORS_KEY) === 'head' ? 'head' : 'all';
  setLabelColorDefault(sel.value === 'all');
  editor.render();
  sel.addEventListener('change', () => {
    setLabelColorDefault(sel.value === 'all');
    editor.render();
    try {
      storage?.setItem(LABEL_COLORS_KEY, sel.value);
    } catch {
      /* not remembered */
    }
  });
}
prefCheckbox('#ghost-preview', 'csz.ghostPreview.v1', (on) => (editor.ghostPreview = on));
prefCheckbox('#pen-fingers-pan', 'csz.penFingersPan.v1', (on) => (editor.penFingersPan = on));
const cip = $<HTMLInputElement>('#show-cip');
cip.addEventListener('change', () => editor.updateSettings({ showCip: cip.checked }));
// The toolbar (left) and the side bar (right) are shown and hidden with the handle on their
// inner edge; the state is remembered in this browser.
function sideHandle(handleSel: string, barSel: string, key: string, name: string, side: 'left' | 'right', overlay?: MediaQueryList): (hidden: boolean, remember?: boolean) => void {
  const handle = $<HTMLButtonElement>(handleSel);
  const bar = $(barSel);
  const set = (hidden: boolean, remember = true) => {
    bar.classList.toggle('hidden', hidden);
    handle.setAttribute('aria-expanded', String(!hidden));
    handle.title = hidden ? `Show the ${name}` : `Hide the ${name} (click the handle again to show it)`;
    handle.querySelector('span')!.textContent = hidden === (side === 'left') ? '›' : '‹';
    if (remember) {
      try {
        storage?.setItem(key, hidden ? '1' : '0');
      } catch {
        /* not remembered */
      }
    }
    editor.render();
  };
  // The drawing stays where it is on the screen when a bar opens or closes, and so do the
  // tool windows, except those lying right at that bar.
  const toggle = (hidden: boolean, remember = true) => keepWindowsInPlace(side, () => editor.keepInPlace(() => set(hidden, remember)));
  // While the bar lies over the canvas (tablets), it starts closed and its state is not remembered.
  handle.addEventListener('click', () => toggle(!bar.classList.contains('hidden'), !overlay?.matches));
  set(overlay?.matches ? true : storage?.getItem(key) === '1', false);
  return toggle;
}
// Up to tablet width (1024 px) the side bar lies over the canvas like a drawer and starts
// closed, so the drawing gets the whole screen; a handle opens it.
const overlayPanel = window.matchMedia('(max-width: 1024px) and (min-width: 761px)');
sideHandle('#toolbar-handle', '#toolbar', 'csz.toolbarHidden.v1', 'toolbar', 'left');
const setSidePanelHidden = sideHandle('#panel-handle', '#side-panel', 'csz.sidePanelHidden.v1', 'side bar', 'right', overlayPanel);
// Drawing on the canvas closes the side bar while it lies over the canvas (not remembered).
$('#canvas').addEventListener('pointerdown', () => {
  if (overlayPanel.matches && !$('#side-panel').classList.contains('hidden')) setSidePanelHidden(true, false);
});

function syncSettingsUi(): void {
  styleUi.fillSelect();
  fillColorSelect();
  dative.checked = editor.settings.dativeArrows;
  gradient.checked = !!editor.settings.bondGradient;
  endGradient.checked = !!editor.settings.endGradient;
  bondColoringSel.value = editor.settings.bondColoring ?? 'no';
  bondColoringSel.disabled = gradient.disabled = endGradient.disabled = editor.settings.colors !== 'jmol';
  cip.checked = editor.settings.showCip;
  aroCircles.checked = editor.settings.aromaticCircles !== false;
  hapticSel.value = editor.settings.hapticStyle ?? (editor.settings.aromaticCircles === false ? 'ionic' : 'circle');
  lonePairSel.value = editor.settings.lonePairs ?? 'off';
}
syncSettingsUi();

// ---------------------------------------------------------------- narrow screens

// On narrow screens (phones) the tool bar, the side panel and the settings are drawers that
// cover the canvas only while open; the canvas gets the whole width. (Groundwork only: a full
// smartphone layout is a later milestone.)
const narrow = window.matchMedia('(max-width: 760px)');
function toggleDrawer(name: string, force?: boolean): void {
  const cls = `show-${name}`;
  const on = force ?? !document.body.classList.contains(cls);
  for (const other of ['tools', 'panel']) if (other !== name) document.body.classList.remove(`show-${other}`);
  document.body.classList.toggle(cls, on);
  document.querySelectorAll<HTMLButtonElement>('[data-drawer]').forEach((b) => b.classList.toggle('active', document.body.classList.contains(`show-${b.dataset.drawer}`)));
}
document.querySelectorAll<HTMLButtonElement>('[data-drawer]').forEach((b) => b.addEventListener('click', () => toggleDrawer(b.dataset.drawer!)));
// Picking a tool, bond, ring or element closes the tools drawer, so the canvas is free again.
$('#toolbar').addEventListener('click', (e) => {
  if (!narrow.matches) return;
  const btn = (e.target as HTMLElement).closest('button');
  if (btn && !btn.closest('h3, .section-head')) toggleDrawer('tools', false);
});
// Starting to draw closes any open drawer.
$('#canvas').addEventListener('pointerdown', () => {
  if (narrow.matches) for (const n of ['tools', 'panel']) document.body.classList.remove(`show-${n}`);
  document.querySelectorAll('[data-drawer].active').forEach((b) => b.classList.remove('active'));
});

// ---------------------------------------------------------------- toolbar

function activate(selector: string, btn: Element): void {
  document.querySelectorAll(selector).forEach((b) => b.classList.remove('active'));
  btn.classList.add('active');
}

function clearTemplates(): void {
  document.querySelectorAll('[data-ring].active, #element-buttons button.active').forEach((b) => b.classList.remove('active'));
}

// Scheme arrows: one button for reaction arrows and one for curved (electron-pushing) arrows.
// Each shows the kind new arrows get; a click picks the tool and opens the choice of kinds.
const arrowButtons = $('#arrow-buttons');
arrowButtons.innerHTML =
  `<button data-arrow title="Reaction arrows: drag to draw (Shift: any angle), click for a standard arrow. The pop-up picks the kind; right-click an arrow to build your own." aria-haspopup="true"></button>` +
  `<button data-curve title="Curved (electron-pushing) arrows: drag from the electrons (an atom's lone pair or a bond) to where they go. Click this button again to choose electron pair or single electron." aria-haspopup="true"></button>` +
  `<button data-plus title="Plus sign between structures: click where it goes">+</button>` +
  TOOL_SHAPES.map((k) => `<button data-shape="${k}" title="${SHAPE_NAMES[k]}: drag to draw (Shift: ${k === 'line' ? 'angle grid' : k === 'ellipse' ? 'circle' : 'square'}); right-click for line style, colour and fill${k === 'rect' ? '; the handle in its corner rounds it' : ''}">${shapeIconSvg(k)}</button>`).join('') +
  '';
const actionButtons = $('#action-buttons');
actionButtons.insertAdjacentHTML(
  'beforeend',
  `<button data-numbers title="Compound numbers: a bold number under each selected structure (or every structure), consecutive in reading order; right-click a number to type your own (3a)"><b>1</b>, <b>2</b></button>`,
);
function markArrowKind(): void {
  const ab = arrowButtons.querySelector<HTMLButtonElement>('[data-arrow]')!;
  const { kind, ...own } = editor.arrowStyle;
  ab.innerHTML = arrowIconSvg(kind, own);
  ab.classList.toggle('active', editor.tool === 'arrow');
  const cb = arrowButtons.querySelector<HTMLButtonElement>('[data-curve]')!;
  cb.innerHTML = curveIconSvg(editor.curveKind);
  cb.classList.toggle('active', editor.tool === 'curve');
  arrowButtons.querySelector('[data-plus]')?.classList.toggle('active', editor.tool === 'plus');
  arrowButtons.querySelectorAll<HTMLButtonElement>('[data-shape]').forEach((b) => b.classList.toggle('active', editor.tool === 'shape' && b.dataset.shape === editor.shapeKind));
  markToolKinds();
}

// Select and Lasso share one button, the bracket kinds another; each shows the kind in use and
// opens a pop-up of kinds like the arrow buttons.
type SelectKind = 'select' | 'lasso';
const SELECT_ICONS: Record<SelectKind, string> = {
  select: `<svg class="tool-icon" viewBox="0 0 16 14" width="15" height="13" aria-hidden="true"><rect x="1.5" y="1.5" width="13" height="11" stroke-dasharray="2.4 1.7"/></svg>`,
  lasso: `<svg class="tool-icon" viewBox="0 0 16 14" width="15" height="13" aria-hidden="true"><ellipse cx="8" cy="5.5" rx="6.6" ry="4.2" stroke-dasharray="2.4 1.7"/><path d="M4.6 9.2 Q3.4 11.6 6.2 13"/></svg>`,
};
const SELECT_NAMES: Record<SelectKind, string> = { select: 'Select', lasso: 'Lasso' };
const BRACKET_GLYPHS: Record<BracketKind, string> = { square: '[ ]', round: '( )', curly: '{ }' };
const BRACKET_TITLES: Record<BracketKind, string> = { square: 'Square brackets [ ]: ions, complexes', round: 'Round brackets ( ): repeating unit', curly: 'Curly brackets { }: grouping' };
let selectKind: SelectKind = 'select';
/** Switches to the Select tool (rectangle or lasso, as last chosen) unless one is active. */
function useSelectTool(): void {
  if (editor.tool === 'select' || editor.tool === 'lasso') return;
  editor.tool = selectKind;
  activate('[data-tool]', selectBtn);
  markArrowKind();
}
const selectBtn = $<HTMLButtonElement>('#select-tool');
const bracketBtn = $<HTMLButtonElement>('#bracket-tool');
function markToolKinds(): void {
  if (editor.tool === 'select' || editor.tool === 'lasso') selectKind = editor.tool;
  selectBtn.dataset.tool = selectKind;
  selectBtn.innerHTML = `${SELECT_ICONS[selectKind]} ${SELECT_NAMES[selectKind]}`;
  selectBtn.classList.toggle('active', editor.tool === selectKind);
  bracketBtn.innerHTML = `${BRACKET_GLYPHS[editor.bracketKind]}<span class="subsup"><sup>+</sup><sub>n</sub></span>`;
}
markArrowKind();
actionButtons.querySelector('[data-numbers]')!.addEventListener('click', () => editor.addCompoundNumbers());
// Arrange window (top bar): align, space, mirror and line up a scheme; movable, stays open
// until closed and is closed at start, like Properties.
const ALIGN_ICON = (d: string) => `<svg class="tool-icon" viewBox="0 0 16 14" width="16" height="14" aria-hidden="true">${d}</svg>`;
const alignPop = document.createElement('div');
alignPop.className = 'align-pop ms-panel arrange-panel';
alignPop.id = 'arrange-panel';
alignPop.setAttribute('role', 'dialog');
alignPop.setAttribute('aria-label', 'Arrange');
alignPop.hidden = true;
alignPop.innerHTML = `
  <div class="ms-head"><b>Arrange</b><span class="ms-scope">selection, or everything</span><button type="button" class="ms-close" title="Close" aria-label="Close">×</button></div>
  <div class="row"><span>Scheme</span>
    <button data-arrange title="Line up the structures, arrows and + signs of each row on one centre line with even gaps. Selected atoms of a structure set its height.">⇹ Line up</button>
  </div>
  <div class="row"><span>Align</span>
    <button data-align="left" title="Align left edges">${ALIGN_ICON('<path d="M1.5 1V13"/><rect x="3" y="3" width="10" height="3"/><rect x="3" y="8" width="6" height="3"/>')}</button>
    <button data-align="centerX" title="Centre horizontally (one vertical axis)">${ALIGN_ICON('<path d="M8 1V13" stroke-dasharray="1.5 1.2"/><rect x="2" y="3" width="12" height="3"/><rect x="4.5" y="8" width="7" height="3"/>')}</button>
    <button data-align="right" title="Align right edges">${ALIGN_ICON('<path d="M14.5 1V13"/><rect x="3" y="3" width="10" height="3"/><rect x="7" y="8" width="6" height="3"/>')}</button>
  </div>
  <div class="row"><span></span>
    <button data-align="top" title="Align top edges">${ALIGN_ICON('<path d="M1 1.5H15"/><rect x="3" y="3" width="3" height="10"/><rect x="9" y="3" width="3" height="6"/>')}</button>
    <button data-align="centerY" title="Centre vertically (one horizontal axis)">${ALIGN_ICON('<path d="M1 7H15" stroke-dasharray="1.5 1.2"/><rect x="3" y="1.5" width="3" height="11"/><rect x="9" y="4" width="3" height="6"/>')}</button>
    <button data-align="bottom" title="Align bottom edges">${ALIGN_ICON('<path d="M1 12.5H15"/><rect x="3" y="1" width="3" height="10"/><rect x="9" y="5" width="3" height="6"/>')}</button>
  </div>
  <div class="row"><span>Space</span>
    <button data-distribute="x" title="Equal horizontal gaps (three or more objects)">${ALIGN_ICON('<rect x="1" y="4" width="3" height="6"/><rect x="6.5" y="4" width="3" height="6"/><rect x="12" y="4" width="3" height="6"/>')}</button>
    <button data-distribute="y" title="Equal vertical gaps (three or more objects)">${ALIGN_ICON('<rect x="5" y="0.5" width="6" height="3"/><rect x="5" y="5.5" width="6" height="3"/><rect x="5" y="10.5" width="6" height="3"/>')}</button>
  </div>
  <div class="row"><span>Group</span>
    <button data-group title="Group the selected objects: a click on one selects them all, and they move together (Ctrl+G)">Group</button>
    <button data-ungroup title="Dissolve the groups of the selection (Ctrl+Shift+G)">Ungroup</button>
  </div>
  <div class="row group-list-row" hidden><span>Groups</span><div class="group-list"></div></div>
  <div class="row"><span>Order</span>
    <button data-restack="1" title="Bring the selection to the front, over everything else (Shift+Page up)">To front</button>
    <button data-restack-step="1" title="One level forward (Page up)">Forward</button>
    <button data-restack-step="-1" title="One level back (Page down)">Backward</button>
    <button data-restack="-1" title="Send the selection to the back, under everything else (Shift+Page down)">To back</button>
  </div>
  <div class="row"><span>Scale</span>
    <input type="number" id="scale-pc" min="10" max="1000" step="5" value="100" aria-label="Scale in per cent" title="New size in % of the current one" /><span class="unit">%</span>
    <button data-scale title="Scale the selection (or everything) about its middle. Structures too: their bonds then differ from the journal style's bond length. The selection also has a corner handle to drag.">Apply</button>
    <button data-scale-reset title="Back to the journal style's size: the selected structures (or all) get the style's bond length again; arrows and texts of the selection follow">Journal size</button>
  </div>
  <div class="row"><span>Mirror</span>
    <button data-mirror="x" title="Mirror left ↔ right (selection or everything). True mirror image: stereocentres (R/S) and front/back of complexes are inverted.">${ALIGN_ICON('<path d="M8 0.5V13.5" stroke-dasharray="1.5 1.2"/><path d="M6 3L1.5 7L6 11Z"/><path d="M10 3L14.5 7L10 11Z" fill="none"/>')}</button>
    <button data-mirror="y" title="Mirror top ↔ bottom (selection or everything). True mirror image: stereocentres (R/S) and front/back of complexes are inverted.">${ALIGN_ICON('<path d="M1 7H15" stroke-dasharray="1.5 1.2"/><path d="M4 5.5L8 1L12 5.5Z"/><path d="M4 8.5L8 13L12 8.5Z" fill="none"/>')}</button>
  </div>`;
$('.canvas-wrap').appendChild(alignPop);
makeDraggable(alignPop, { window: true });
const arrangeToggle = $<HTMLButtonElement>('#arrange-toggle');
function showArrange(show: boolean): void {
  if (!show) editor.previewGroup(null);
  alignPop.hidden = !show;
  groupListKey = '';
  refreshGroupList();
  arrangeToggle.classList.toggle('active', show);
  arrangeToggle.setAttribute('aria-pressed', String(show));
}
arrangeToggle.addEventListener('click', () => showArrange(alignPop.hidden === true));
alignPop.querySelector('.ms-close')!.addEventListener('click', () => showArrange(false));
alignPop.querySelector('[data-arrange]')!.addEventListener('click', () => editor.arrange());
alignPop.querySelector('[data-scale-reset]')!.addEventListener('click', () => editor.resetScale());
alignPop.querySelector('[data-group]')!.addEventListener('click', () => editor.group());
/** One button per group of the drawing: a click selects that group. */
let groupListKey = '';
function refreshGroupList(): void {
  if (alignPop.hidden) return;
  const groups = editor.groupList();
  const key = groups.map((g) => `${g.id}:${g.objects}`).join();
  if (key === groupListKey) return;
  groupListKey = key;
  editor.previewGroup(null);
  const row = alignPop.querySelector<HTMLElement>('.group-list-row')!;
  row.hidden = !groups.length;
  const box = row.querySelector('.group-list')!;
  box.replaceChildren(
    ...groups.map((g, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = `${i + 1}`;
      b.title = `Select group ${i + 1} (${g.objects} object${g.objects === 1 ? '' : 's'})`;
      b.addEventListener('click', () => {
        useSelectTool();
        editor.selectGroup(g.id);
      });
      // Pointer over the button: the group's objects are marked lightly in the drawing.
      b.addEventListener('pointerenter', () => editor.previewGroup(g.id));
      b.addEventListener('pointerleave', () => editor.previewGroup(null));
      return b;
    }),
  );
}
alignPop.querySelector('[data-ungroup]')!.addEventListener('click', () => editor.ungroup());
alignPop.querySelectorAll<HTMLButtonElement>('[data-restack]').forEach((b) => b.addEventListener('click', () => editor.restack(Number(b.dataset.restack) as 1 | -1)));
alignPop.querySelectorAll<HTMLButtonElement>('[data-restack-step]').forEach((b) => b.addEventListener('click', () => editor.restackStep(Number(b.dataset.restackStep) as 1 | -1)));
const scaleInput = alignPop.querySelector<HTMLInputElement>('#scale-pc')!;
const applyScale = () => {
  const pc = Number(scaleInput.value);
  if (!Number.isFinite(pc) || pc < 10 || pc > 1000) {
    statusEl.textContent = 'Scale: give a size between 10 and 1000 %.';
    return;
  }
  editor.scale(pc / 100);
  scaleInput.value = '100';
};
alignPop.querySelector('[data-scale]')!.addEventListener('click', applyScale);
scaleInput.addEventListener('keydown', (e) => {
  e.stopPropagation();
  if (e.key === 'Enter') applyScale();
});
showArrange(false);
// Choice of arrow kinds under the two arrow buttons (same look as the Align pop-up).
const kindPop = document.createElement('div');
kindPop.className = 'align-pop kind-pop';
kindPop.hidden = true;
document.body.appendChild(kindPop);
let kindPopFor: HTMLButtonElement | null = null;
function fillKindPop(): void {
  if (kindPopFor === selectBtn) {
    kindPop.innerHTML = `<div class="kind-grid two">${(['select', 'lasso'] as SelectKind[]).map((k) => `<button data-sk="${k}" class="${selectKind === k ? 'active' : ''}" title="${k === 'select' ? 'Select with a rectangle' : 'Select with a freehand lasso'}">${SELECT_ICONS[k]} ${SELECT_NAMES[k]}</button>`).join('')}</div>`;
    kindPop.querySelectorAll<HTMLButtonElement>('[data-sk]').forEach((b) =>
      b.addEventListener('click', () => {
        selectKind = b.dataset.sk as SelectKind;
        editor.tool = selectKind;
        activate('[data-tool]', selectBtn);
        markArrowKind();
        kindPop.hidden = true;
      }),
    );
  } else if (kindPopFor?.dataset.bondGroup !== undefined) {
    const g = kindPopFor.dataset.bondGroup as BondGroup;
    const kinds = BOND_GROUPS[g];
    kindPop.innerHTML = `<div class="kind-grid bond-kinds ${kinds.length === 4 ? 'four' : 'three'}">${kinds
      .map((k) => `<button data-bt="${k}" class="bond-kind ${editor.bondTool === k ? 'active' : ''}" title="${BOND_TITLES[k]}">${BOND_ICONS[k]}<span>${BOND_NAMES[k]}</span></button>`)
      .join('')}</div>`;
    kindPop.querySelectorAll<HTMLButtonElement>('[data-bt]').forEach((b) =>
      b.addEventListener('click', () => {
        useBondTool(b.dataset.bt as BondTool);
        kindPop.hidden = true;
      }),
    );
  } else if (kindPopFor?.dataset.ring !== undefined) {
    const rb = kindPopFor;
    const n = Number(rb.dataset.n);
    kindPop.innerHTML = `<div class="kind-grid two">${(['saturated', 'aromatic'] as const)
      .map((k) => `<button data-rk="${k}" class="ring-kind ${rb.dataset.ring === k ? 'active' : ''}" title="${k === 'saturated' ? 'Saturated ring (single bonds)' : 'Unsaturated ring (alternating double bonds)'}">${ringIcon(n, k === 'aromatic')} ${ringName(n, k === 'aromatic')}</button>`)
      .join('')}</div>`;
    kindPop.querySelectorAll<HTMLButtonElement>('[data-rk]').forEach((b) =>
      b.addEventListener('click', () => {
        rb.dataset.ring = b.dataset.rk;
        setRingSize(rb, n);
        kindPop.hidden = true;
      }),
    );
  } else if (kindPopFor === bracketBtn) {
    kindPop.innerHTML = `<div class="kind-grid three">${BRACKET_KINDS.map((k) => `<button data-bk="${k}" class="bracket-kind ${editor.bracketKind === k ? 'active' : ''}" title="${BRACKET_TITLES[k]}">${BRACKET_GLYPHS[k]}</button>`).join('')}</div>`;
    kindPop.querySelectorAll<HTMLButtonElement>('[data-bk]').forEach((b) =>
      b.addEventListener('click', () => {
        editor.bracketKind = b.dataset.bk as BracketKind;
        editor.tool = 'bracket';
        activate('[data-tool]', bracketBtn);
        markArrowKind();
        kindPop.hidden = true;
      }),
    );
  } else if (kindPopFor?.dataset.arrow !== undefined) {
    kindPop.innerHTML = arrowKindsHtml(editor.arrowStyle);
    bindArrowPanel(
      kindPop,
      () => editor.arrowStyle,
      (st) => {
        editor.arrowStyle = st;
        markArrowKind();
        kindPop.hidden = true;
      },
    );
  } else {
    const k = editor.curveKind;
    kindPop.innerHTML = `<div class="kind-grid two"><button data-ck="pair" class="${k === 'pair' ? 'active' : ''}" title="Electron pair (full head)">${curveIconSvg('pair')}</button><button data-ck="single" class="${k === 'single' ? 'active' : ''}" title="One electron (half head, fishhook)">${curveIconSvg('single')}</button></div>`;
    kindPop.querySelectorAll<HTMLButtonElement>('[data-ck]').forEach((b) =>
      b.addEventListener('click', () => {
        editor.curveKind = b.dataset.ck as 'pair' | 'single';
        markArrowKind();
        kindPop.hidden = true;
      }),
    );
  }
}
function openKindPop(btn: HTMLButtonElement): void {
  kindPopFor = btn;
  fillKindPop();
  const r = btn.getBoundingClientRect();
  kindPop.style.left = `${Math.max(4, Math.min(r.left, window.innerWidth - 380))}px`;
  kindPop.style.top = `${r.bottom + 4}px`;
  kindPop.hidden = false;
}
document.addEventListener('pointerdown', (e) => {
  if (!kindPop.hidden && !kindPop.contains(e.target as Node) && !kindPopFor?.contains(e.target as Node)) kindPop.hidden = true;
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') kindPop.hidden = true;
});
alignPop.querySelectorAll<HTMLButtonElement>('[data-align]').forEach((b) => b.addEventListener('click', () => editor.align(b.dataset.align as AlignMode)));
alignPop.querySelectorAll<HTMLButtonElement>('[data-distribute]').forEach((b) => b.addEventListener('click', () => editor.distribute(b.dataset.distribute as 'x' | 'y')));
alignPop.querySelectorAll<HTMLButtonElement>('[data-mirror]').forEach((b) => b.addEventListener('click', () => editor.mirror(b.dataset.mirror as 'x' | 'y')));
arrowButtons.querySelector('[data-plus]')!.addEventListener('click', (e) => {
  editor.tool = 'plus';
  document.querySelectorAll('[data-tool]').forEach((b) => b.classList.remove('active'));
  markArrowKind();
  (e.currentTarget as HTMLElement).classList.add('active');
});
arrowButtons.querySelectorAll<HTMLButtonElement>('[data-arrow], [data-curve], [data-shape]').forEach((btn) =>
  btn.addEventListener('click', () => {
    if (btn.dataset.shape) {
      editor.tool = 'shape';
      editor.shapeKind = btn.dataset.shape as ShapeKind;
    } else {
      // A click picks the tool and opens the choice of kinds; a second click closes it.
      const tool = btn.dataset.arrow !== undefined ? 'arrow' : 'curve';
      editor.tool = tool;
      if (!kindPop.hidden && kindPopFor === btn) kindPop.hidden = true;
      else openKindPop(btn);
    }
    document.querySelectorAll('[data-tool]').forEach((b) => b.classList.remove('active'));
    markArrowKind();
  }),
);

document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((btn) =>
  btn.addEventListener('click', () => {
    // Another tool (Draw too) ends the ring tool: Draw then draws bonds again.
    if (editor.template.kind === 'ring') {
      clearTemplates();
      editor.template = { kind: 'bond' };
    }
    editor.tool = btn.dataset.tool as Tool;
    activate('[data-tool]', btn);
    markArrowKind();
    // Select/Lasso and Brackets: a click picks the tool and opens the choice of kinds; a second click closes it.
    if (btn === selectBtn || btn === bracketBtn) {
      if (!kindPop.hidden && kindPopFor === btn) kindPop.hidden = true;
      else openKindPop(btn);
    }
  }),
);

// Bond buttons: three groups like the arrow buttons (order, stereo, other). Each shows the bond
// of its group used last; a click picks that bond and opens the group's pop-up, a second click
// closes it.
const bondButtons = $('#bond-buttons');
let lastBonds: LastBonds = parseLastBonds(localStorage.getItem(LAST_BONDS_KEY));
bondButtons.innerHTML = BOND_GROUP_ORDER.map((g) => `<button data-bond-group="${g}" data-bond="${lastBonds[g]}" aria-haspopup="true"></button>`).join('');
function markBondButtons(): void {
  bondButtons.querySelectorAll<HTMLButtonElement>('[data-bond-group]').forEach((b) => {
    const g = b.dataset.bondGroup as BondGroup;
    const k = lastBonds[g];
    b.dataset.bond = k;
    b.innerHTML = BOND_ICONS[k];
    b.title = `${BOND_TITLES[k]} bond. Click again for the other ${BOND_GROUP_TITLES[g].charAt(0).toLowerCase()}${BOND_GROUP_TITLES[g].slice(1)}.`;
    b.setAttribute('aria-label', `${BOND_NAMES[k]} bond`);
  });
}
/** Makes `tool` the bond tool: its group's button shows it and is marked. */
function useBondTool(tool: BondTool): void {
  editor.bondTool = tool;
  lastBonds = withLastBond(lastBonds, tool);
  try {
    localStorage.setItem(LAST_BONDS_KEY, JSON.stringify(lastBonds));
  } catch {
    /* storage full or blocked: only this session remembers it */
  }
  markBondButtons();
  editor.template = { kind: 'bond' };
  clearTemplates();
  activate('[data-bond]', bondButtons.querySelector(`[data-bond-group="${bondGroupOf(tool)}"]`)!);
  selectDraw();
}
markBondButtons();
bondButtons.querySelector('[data-bond-group="order"]')!.classList.add('active');
bondButtons.querySelectorAll<HTMLButtonElement>('[data-bond-group]').forEach((btn) =>
  btn.addEventListener('click', () => {
    const open = !kindPop.hidden && kindPopFor === btn;
    useBondTool(btn.dataset.bond as BondTool);
    if (open) kindPop.hidden = true;
    else openKindPop(btn);
  }),
);

// Ring buttons: named rings (cyclohexane, benzene...), saturated or conjugated. Hovering a button, digits set the size
// (two quick digits for 10-12) and the mouse wheel steps it.
const RING_MIN = 3;
const RING_MAX = 12;
function ringIcon(n: number, aromatic: boolean): string {
  const pts = Array.from({ length: n }, (_, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n + (n % 2 ? 0 : Math.PI / n);
    return `${(Math.cos(a) * 8).toFixed(2)},${(Math.sin(a) * 8).toFixed(2)}`;
  }).join(' ');
  return `<svg class="ring-icon" viewBox="-10 -10 20 20" width="20" height="20" aria-hidden="true"><polygon points="${pts}"/>${aromatic ? '<circle r="4.2"/>' : ''}</svg>`;
}
const SATURATED_RINGS = ['Cyclopropane', 'Cyclobutane', 'Cyclopentane', 'Cyclohexane', 'Cycloheptane', 'Cyclooctane', 'Cyclononane', 'Cyclodecane', 'Cycloundecane', 'Cyclododecane'];
const CONJUGATED_RINGS = ['Cyclopropene', 'Cyclobutadiene', 'Cyclopentadiene', 'Benzene', 'Cycloheptatriene', 'Cyclooctatetraene', 'Cyclononatetraene', '[10]Annulene', 'Cycloundecapentaene', '[12]Annulene'];
/** Name of a ring template, so the saturated and the conjugated button read differently. */
function ringName(n: number, aromatic: boolean): string {
  return (aromatic ? CONJUGATED_RINGS : SATURATED_RINGS)[n - RING_MIN] ?? `${n}-ring`;
}
function setRingSize(btn: HTMLButtonElement, n: number): void {
  n = Math.max(RING_MIN, Math.min(RING_MAX, n));
  btn.dataset.n = String(n);
  const aro = btn.dataset.ring === 'aromatic';
  btn.innerHTML = `${ringIcon(n, aro)}<span>Ring</span>`;
  btn.title = `Ring: ${ringName(n, aro)} (${n}). Click places it; Shift+click places the ${aro ? 'saturated' : 'unsaturated'} ring. Hover and type a number or turn the wheel for another size.`;
  if (btn.classList.contains('active')) editor.template = { kind: 'ring', n, aromatic: btn.dataset.ring === 'aromatic' };
}
const RING_HOLD_MS = 380;
const RING_STEP_PX = 22;
const ringBubble = document.createElement('div');
ringBubble.className = 'ring-bubble';
ringBubble.hidden = true;
document.body.append(ringBubble);
function showRingBubble(btn: HTMLButtonElement): void {
  const r = btn.getBoundingClientRect();
  ringBubble.innerHTML = `<span>▲</span>${ringIcon(Number(btn.dataset.n), btn.dataset.ring === 'aromatic')}<b>${ringName(Number(btn.dataset.n), btn.dataset.ring === 'aromatic')} (${btn.dataset.n})</b><span>▼</span>`;
  ringBubble.hidden = false;
  ringBubble.style.left = `${r.left + r.width / 2}px`;
  ringBubble.style.top = `${r.top - 8}px`;
}
let hoveredRing: HTMLButtonElement | null = null;
let ringDigit = { text: '', time: 0 };
document.querySelectorAll<HTMLButtonElement>('[data-ring]').forEach((btn) => {
  setRingSize(btn, Number(btn.dataset.n));
  let suppressUntil = 0;
  btn.addEventListener('click', () => {
    if (performance.now() < suppressUntil) return;
    // A click picks the ring tool and opens the choice saturated / unsaturated; a second click closes it.
    if (!kindPop.hidden && kindPopFor === btn) {
      kindPop.hidden = true;
      return;
    }
    clearTemplates();
    editor.template = { kind: 'ring', n: Number(btn.dataset.n), aromatic: btn.dataset.ring === 'aromatic' };
    selectDraw();
    // The ring is a tool of its own: Draw is not highlighted with it.
    document.querySelector('[data-tool=draw]')!.classList.remove('active');
    btn.classList.add('active');
    openKindPop(btn);
  });
  btn.addEventListener('mouseenter', () => {
    hoveredRing = btn;
    ringDigit = { text: '', time: 0 };
  });
  btn.addEventListener('mouseleave', () => {
    if (hoveredRing === btn) hoveredRing = null;
  });
  // Touch and pen: press and hold, then drag up (larger) or down (smaller).
  let hold: { id: number; timer: number; y: number; n: number; active: boolean } | null = null;
  const endHold = () => {
    if (!hold) return;
    clearTimeout(hold.timer);
    if (hold.active) {
      btn.classList.remove('adjusting');
      ringBubble.hidden = true;
      btn.click();
      // The browser may still send its own click for this press.
      suppressUntil = performance.now() + 500;
    }
    hold = null;
  };
  btn.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    const timer = window.setTimeout(() => {
      if (!hold) return;
      hold.active = true;
      btn.classList.add('adjusting');
      showRingBubble(btn);
      navigator.vibrate?.(10);
    }, RING_HOLD_MS);
    hold = { id: e.pointerId, timer, y: e.clientY, n: Number(btn.dataset.n), active: false };
    btn.setPointerCapture(e.pointerId);
  });
  btn.addEventListener('pointermove', (e) => {
    if (!hold || e.pointerId !== hold.id) return;
    if (!hold.active) {
      if (Math.abs(e.clientY - hold.y) > 10) {
        clearTimeout(hold.timer);
        hold = null;
      }
      return;
    }
    e.preventDefault();
    const n = hold.n + Math.round((hold.y - e.clientY) / RING_STEP_PX);
    if (n !== Number(btn.dataset.n)) {
      setRingSize(btn, n);
      showRingBubble(btn);
    }
  });
  btn.addEventListener('pointerup', endHold);
  btn.addEventListener('pointercancel', endHold);
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
  btn.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      setRingSize(btn, Number(btn.dataset.n) + (e.deltaY < 0 ? 1 : -1));
    },
    { passive: false },
  );
});
window.addEventListener(
  'keydown',
  (e) => {
    if (!hoveredRing || !/^[0-9]$/.test(e.key)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const now = performance.now();
    const text = now - ringDigit.time < 800 && ringDigit.text === '1' ? ringDigit.text + e.key : e.key;
    ringDigit = { text, time: now };
    const n = Number(text);
    if (n >= RING_MIN) setRingSize(hoveredRing, n);
  },
  true,
);

// Collapsible toolbar sections; the state is remembered in this browser.
const COLLAPSE_KEY = 'csz.toolbarCollapsed.v1';
let collapsed: string[] = [];
try {
  collapsed = JSON.parse(localStorage.getItem(COLLAPSE_KEY) ?? '[]');
} catch {
  /* defaults */
}
document.querySelectorAll<HTMLElement>('#toolbar section').forEach((sec) => {
  const h = sec.querySelector('h3');
  if (!h) return;
  const name = h.textContent!.trim();
  h.classList.add('collapsible');
  h.tabIndex = 0;
  sec.classList.toggle('collapsed', collapsed.includes(name));
  const toggle = () => {
    sec.classList.toggle('collapsed');
    collapsed = sec.classList.contains('collapsed') ? [...collapsed, name] : collapsed.filter((x) => x !== name);
    try {
      localStorage.setItem(COLLAPSE_KEY, JSON.stringify(collapsed));
    } catch {
      /* not remembered */
    }
  };
  h.addEventListener('click', toggle);
  h.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      toggle();
    }
  });
});

// Element toolbar: H C N O S P fixed, three slots that adapt to what the user draws
// (start: F Cl Br), and a full-width "…" button for the periodic table.
const elementBox = $('#element-buttons');

function elementButton(el: string, adaptive: boolean): HTMLButtonElement {
  const b = document.createElement('button');
  b.textContent = shownSymbol(el);
  b.dataset.el = el;
  if (adaptive) b.classList.add('adaptive');
  b.title = `Click atoms to make them ${el} (or hover an atom and type ${el})${adaptive ? ' · adapts to your usage' : ''}`;
  if (editor.template.kind === 'element' && editor.template.el === el) b.classList.add('active');
  b.addEventListener('click', () => {
    if (b.classList.contains('active')) {
      b.classList.remove('active');
      editor.template = { kind: 'bond' };
      return;
    }
    pickElement(el);
  });
  return b;
}

function renderElementButtons(): void {
  elementBox.replaceChildren(
    ...FIXED_ELEMENTS.map((el) => elementButton(el, false)),
    ...recent.dynamic().map((el) => elementButton(el, true)),
    otherBtn,
  );
}

function pickElement(el: string): void {
  editor.template = { kind: 'element', el };
  clearTemplates();
  if (!elementBox.querySelector(`[data-el="${el}"]`)) {
    // Not in the toolbar yet: it joins the adaptive slots as soon as it is used.
    statusEl.textContent = `Click atoms to make them ${el}.`;
  }
  elementBox.querySelector(`[data-el="${el}"]`)?.classList.add('active');
  selectDraw();
}

const otherBtn = document.createElement('button');
otherBtn.textContent = '…';
otherBtn.title = 'All elements (periodic table)';
otherBtn.classList.add('wide');
// The periodic table can be moved by its grip and stays where it was put.
makeDraggable($('#periodic'), { gripOnly: true });
/** Atom tapped (finger or pen) whose element the periodic table sets next; null: the table picks a tool element. */
let tapAtom: number | null = null;
const periodic = new PeriodicPicker($('#periodic'), (el) => {
  if (tapAtom !== null) {
    editor.applyElementTo(tapAtom, el);
    tapAtom = null;
    periodic.close();
    return;
  }
  pickElement(el);
}, {
  get: (el) => elementColor(el, 'jmol'),
  set: (el, hex) => {
    // A changed colour goes into the scheme in use (a new "My colours" scheme if none is).
    const s = editableScheme();
    if (hex === null || hex.toLowerCase() === defaultElementColor(el)) delete s.colors[el];
    else s.colors[el] = hex.toLowerCase();
    saveSchemes(storage, schemes);
    // A colour only shows with element colours, so switch them on.
    useScheme({ ...s, colors: { ...s.colors } });
  },
});
periodic.togglers.add(otherBtn);
otherBtn.addEventListener('click', () => {
  tapAtom = null;
  periodic.toggle();
});

// Fingers and pens: a tap on an atom with the draw tool opens a small bubble of elements
// (hover + key needs a mouse and a keyboard). The bubble also adds a bond at that atom.
const atomBubble = document.createElement('div');
atomBubble.className = 'atom-bubble';
atomBubble.hidden = true;
atomBubble.setAttribute('role', 'menu');
atomBubble.setAttribute('aria-label', 'Element of this atom');
$('.canvas-wrap').append(atomBubble);
function openAtomBubble(id: number, clientX: number, clientY: number): void {
  const els = [...FIXED_ELEMENTS, ...recent.dynamic()];
  atomBubble.innerHTML = '';
  for (const el of els) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = shownSymbol(el);
    b.title = `Make this atom ${el}`;
    b.addEventListener('click', () => {
      atomBubble.hidden = true;
      editor.applyElementTo(id, el);
    });
    atomBubble.append(b);
  }
  const more = document.createElement('button');
  more.type = 'button';
  more.textContent = '…';
  more.title = 'All elements (periodic table)';
  more.addEventListener('click', () => {
    atomBubble.hidden = true;
    tapAtom = id;
    periodic.open();
  });
  const bond = document.createElement('button');
  bond.type = 'button';
  bond.className = 'bubble-bond';
  bond.textContent = '+ bond';
  bond.title = 'Add a bond at this atom (or drag from the atom to draw bonds and chains)';
  bond.addEventListener('click', () => {
    atomBubble.hidden = true;
    editor.extendAtom(id);
  });
  atomBubble.append(more, bond);
  const wrap = $('.canvas-wrap').getBoundingClientRect();
  atomBubble.hidden = false;
  const w = atomBubble.offsetWidth;
  const h = atomBubble.offsetHeight;
  atomBubble.style.left = `${Math.max(4, Math.min(clientX - wrap.left - w / 2, wrap.width - w - 4))}px`;
  // Above the finger, so the hand does not cover it (below when there is no room).
  const top = clientY - wrap.top - h - 28;
  atomBubble.style.top = `${top >= 4 ? top : clientY - wrap.top + 28}px`;
}
document.addEventListener('pointerdown', (e) => {
  if (!atomBubble.hidden && !atomBubble.contains(e.target as Node)) atomBubble.hidden = true;
});
renderElementButtons();

function selectDraw(): void {
  const btn = document.querySelector('[data-tool=draw]')!;
  editor.tool = 'draw';
  activate('[data-tool]', btn);
  markArrowKind();
}

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    clearTemplates();
    editor.template = { kind: 'bond' };
  }
});

// ---------------------------------------------------------------- examples & SMILES

async function insertSmiles(smiles: string, replace: boolean): Promise<boolean> {
  statusEl.textContent = 'Parsing SMILES (RDKit, local)…';
  try {
    const mol = await smilesToMolecule(smiles);
    if (!mol) {
      statusEl.textContent = 'Could not parse that SMILES.';
      return false;
    }
    if (replace) editor.setMolecule(mol);
    else editor.insert(mol);
    statusEl.textContent = '';
    return true;
  } catch (err) {
    statusEl.textContent = `Chemistry core failed: ${(err as Error).message}`;
    return false;
  }
}

/**
 * A template button: the template follows the pointer as a ghost and a click or tap on the
 * canvas puts it there (Shift + wheel or Tab turns it, a drag aims it). Pressing the same
 * button again inserts it next to the drawing, as before.
 */
function placeTemplate(part: Molecule, key: string): void {
  clearTemplates();
  if (!editor.armTemplate(part, key)) {
    editor.insertTemplate(part);
    return;
  }
  activate('[data-tool]', document.querySelector('[data-tool=draw]')!);
  markPlacing(key);
}
function markPlacing(key: string | null): void {
  document.querySelectorAll<HTMLElement>('[data-place]').forEach((b) => b.classList.toggle('active', b.dataset.place === key));
}

// Template library: coordination geometries (placeholders M and L) and molecules.
for (const g of GEOMETRIES) {
  const btn = document.createElement('button');
  btn.title = `${g.name} (CN ${g.cn})`;
  // Icon only: the name is in the tooltip (and aria-label).
  btn.innerHTML = geometryIcon(g);
  btn.setAttribute('aria-label', g.name);
  btn.dataset.place = `geo:${g.id}`;
  btn.addEventListener('click', () => placeTemplate(buildGeometry(g.id), `geo:${g.id}`));
  $('#geo-buttons').appendChild(btn);
}
// The user's own templates: kept in this browser only; export/import as a file on request.
loadTemplates();
/** Template being renamed in the save form (null: the form saves a new template). */
let editingTemplate: string | null = null;
function setTemplateForm(t: UserTemplate | null): void {
  editingTemplate = t?.name ?? null;
  $<HTMLInputElement>('#tpl-name').value = t?.name ?? '';
  $<HTMLInputElement>('#tpl-cat').value = t?.category ?? '';
  $('#tpl-submit').textContent = t ? 'Rename' : 'Save';
  $('#tpl-cancel').hidden = !t;
  if (t) $<HTMLInputElement>('#tpl-name').focus();
}
function templateTile(t: UserTemplate): HTMLElement {
  const tile = document.createElement('div');
  tile.className = 'tpl-tile';
  const btn = document.createElement('button');
  btn.title = `Insert ${t.name}`;
  let preview = '';
  try {
    preview = renderSvgDocument(templateMolecule(t), { style: editor.style, colors: editor.settings.colors, dativeArrows: editor.settings.dativeArrows, aromaticCircles: editor.settings.aromaticCircles, hapticStyle: editor.settings.hapticStyle });
  } catch {
    // unreadable: name only
  }
  btn.innerHTML = preview.replace(/<\?xml[^>]*>/, '');
  const label = document.createElement('span');
  label.textContent = t.name;
  btn.append(label);
  btn.dataset.place = `user:${t.name}`;
  btn.addEventListener('click', () => placeTemplate(templateMolecule(t), `user:${t.name}`));
  const small = (cls: string, text: string, title: string, fn: () => void) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.textContent = text;
    b.title = title;
    b.setAttribute('aria-label', title);
    b.addEventListener('click', fn);
    return b;
  };
  const edit = small('tpl-edit', '✎', `Rename ${t.name} or change its group`, () => setTemplateForm(t));
  const del = small('tpl-del', '×', `Delete template ${t.name}`, () => {
    deleteTemplate(t.name);
    if (editingTemplate === t.name) setTemplateForm(null);
    renderUserTemplates();
    statusEl.textContent = `Template ${t.name} deleted.`;
  });
  tile.append(btn, edit, del);
  return tile;
}
/** The library: templates without a group first, then one heading per group. */
function renderUserTemplates(): void {
  const box = $('#user-templates');
  box.innerHTML = '';
  const list = userTemplates();
  const cats = templateCategories();
  $('#tpl-cats').innerHTML = cats.map((c) => `<option value="${c.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')}"></option>`).join('');
  if (!list.length) {
    box.innerHTML = '<span class="tpl-empty">Select a structure (or nothing for all), name it and save.</span>';
    return;
  }
  for (const t of list.filter((x) => !x.category)) box.append(templateTile(t));
  for (const c of cats) {
    const h = document.createElement('div');
    h.className = 'tpl-cat';
    h.textContent = c;
    box.append(h);
    for (const t of list.filter((x) => x.category === c)) box.append(templateTile(t));
  }
}
renderUserTemplates();
$('#tpl-cancel').addEventListener('click', () => setTemplateForm(null));
$('#tpl-save').addEventListener('submit', (e) => {
  e.preventDefault();
  const nameEl = $<HTMLInputElement>('#tpl-name');
  const name = nameEl.value.trim();
  const cat = $<HTMLInputElement>('#tpl-cat').value;
  if (!name) {
    nameEl.focus();
    statusEl.textContent = 'Give the template a name.';
    return;
  }
  if (editingTemplate) {
    const old = editingTemplate;
    renameTemplate(old, name, cat);
    setTemplateForm(null);
    renderUserTemplates();
    statusEl.textContent = `Template ${old} updated.`;
    return;
  }
  const part = editor.templatePart();
  if (!part.atoms.size) {
    statusEl.textContent = 'Nothing to save: draw a structure first.';
    return;
  }
  const replaced = userTemplates().some((t) => t.name === name);
  const stored = saveTemplate(name, part, cat);
  setTemplateForm(null);
  renderUserTemplates();
  statusEl.textContent = stored
    ? `Template ${name} ${replaced ? 'replaced' : 'saved'} (in this browser only).`
    : `Template ${name} kept for this session only: the browser does not allow storing it.`;
});
$('#tpl-export').addEventListener('click', () => {
  if (!userTemplates().length) {
    statusEl.textContent = 'No templates to export yet.';
    return;
  }
  download('csz-template-library.json', exportTemplates(), 'application/json');
});
const tplFile = $<HTMLInputElement>('#tpl-file');
$('#tpl-import').addEventListener('click', () => tplFile.click());
tplFile.addEventListener('change', async () => {
  const f = tplFile.files?.[0];
  tplFile.value = '';
  if (!f) return;
  try {
    const n = importTemplates(await f.text());
    renderUserTemplates();
    statusEl.textContent = `${n} template${n === 1 ? '' : 's'} imported.`;
  } catch (err) {
    statusEl.textContent = `Import failed: ${(err as Error).message}`;
  }
});

$<HTMLSelectElement>('#tpl-molecule').addEventListener('change', async (e) => {
  const sel = e.target as HTMLSelectElement;
  const name = sel.value;
  sel.value = '';
  if (!name) return;
  let mol: Molecule | null;
  if (name === 'ferrocene') mol = ferrocene();
  else if (name === 'zeise') mol = zeise();
  else {
    statusEl.textContent = 'Loading chemistry core…';
    mol = await smilesToMolecule(SMILES_EXAMPLES[name]);
    if (mol && name === 'wilkinson') arrangeWilkinson(mol);
    statusEl.textContent = '';
  }
  if (mol) editor.insertTemplate(mol);
});

$('#smiles-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = $<HTMLInputElement>('#smiles-input');
  if (input.value.trim() && (await insertSmiles(input.value, false))) {
    input.value = '';
    $<HTMLDetailsElement>('#file-menu').open = false;
  }
});

// ---------------------------------------------------------------- CAS lookup (online, on click only)

const CAS_TOKEN_KEY = 'csz.casToken';
function casToken(): string {
  try {
    return storage?.getItem(CAS_TOKEN_KEY) ?? '';
  } catch {
    return '';
  }
}
function showCasSource(): void {
  const has = !!casToken();
  $('#cas-primary').textContent = has ? 'CAS Common Chemistry (fallback PubChem)' : 'PubChem';
  $<HTMLInputElement>('#cas-token').placeholder = has ? 'Token saved (enter a new one to replace it)' : 'CAS Common Chemistry API token';
}
showCasSource();

$('#cas-token-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $<HTMLInputElement>('#cas-token');
  const token = input.value.trim();
  if (!token) return;
  try {
    storage?.setItem(CAS_TOKEN_KEY, token);
    statusEl.textContent = 'CAS token saved in this browser. CAS is now the primary source.';
  } catch {
    statusEl.textContent = 'Could not save the token (browser storage is blocked).';
  }
  input.value = '';
  showCasSource();
});
$('#cas-token-clear').addEventListener('click', () => {
  try {
    storage?.removeItem(CAS_TOKEN_KEY);
  } catch {
    /* storage blocked: nothing saved */
  }
  $<HTMLInputElement>('#cas-token').value = '';
  statusEl.textContent = 'CAS token removed. PubChem is the source again.';
  showCasSource();
});

const strictBox = $<HTMLInputElement>('#strict-offline');
function showOnlineSearch(): void {
  const box = $('#online-search');
  box.querySelector('form')!.hidden = connectionsLocked;
  $('#cas-source').textContent = '';
  if (connectionsLocked) {
    $('#cas-source').textContent = strictOffline
      ? 'Strictly offline (Settings): the online search is switched off and the app connects to no server.'
      : 'Online search is off until the page is reloaded (Strictly offline was on).';
  } else {
    $('#cas-source').innerHTML = 'On click, only the text typed here is sent to <span id="cas-primary"></span>. Your drawing never leaves this device.';
    showCasSource();
  }
}
strictBox.checked = strictOffline;
strictBox.addEventListener('change', () => {
  strictOffline = strictBox.checked;
  try {
    storage?.setItem(STRICT_OFFLINE_KEY, strictOffline ? '1' : '0');
  } catch {
    /* not remembered */
  }
  if (strictOffline) lockConnections();
  showOnlineSearch();
  statusEl.textContent = strictOffline
    ? 'Strictly offline: the app now makes no connection to any server (online search off).'
    : 'Online search allowed again after reloading the page.';
});
showOnlineSearch();

const hitsEl = $('#search-hits');
function clearHits(): void {
  hitsEl.innerHTML = '';
  hitsEl.hidden = true;
}

async function insertHit(hit: SearchHit, note?: string): Promise<void> {
  try {
    const h = await resolveHit(hit, { token: casToken() });
    if (await insertSmiles(h.smiles!, false)) {
      clearHits();
      $<HTMLInputElement>('#cas-input').value = '';
      $<HTMLDetailsElement>('#file-menu').open = false;
      statusEl.textContent = `${hitLabel(h)} from ${h.source}${note ? ` · ${note}` : ''}`;
    }
  } catch (err) {
    statusEl.textContent = `Search failed: ${(err as Error).message}`;
  }
}

$('#cas-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  clearHits();
  const query = $<HTMLInputElement>('#cas-input').value;
  if (!query.trim() || connectionsLocked) return;
  const token = casToken();
  statusEl.textContent = `Searching ${token ? 'CAS Common Chemistry' : 'PubChem'}…`;
  try {
    const r = await searchStructures(query, { token });
    if (r.hits.length === 1) return void (await insertHit(r.hits[0], r.note));
    statusEl.textContent = `${r.hits.length} hits from ${r.source}${r.note ? ` · ${r.note}` : ''} · pick one`;
    for (const hit of r.hits) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = hitLabel(hit);
      btn.title = hit.smiles ?? hitLabel(hit);
      btn.addEventListener('click', () => insertHit(hit, r.note));
      hitsEl.appendChild(btn);
    }
    hitsEl.hidden = false;
  } catch (err) {
    statusEl.textContent = `Search failed: ${(err as Error).message}`;
  }
});

// ---------------------------------------------------------------- files (all local)

// Browsers may add their own extension for well-known types (application/json → .json), so file types
// without a registered MIME type (.csz) are saved as application/octet-stream.
function download(name: string, content: string | Uint8Array, type: string): void {
  const url = URL.createObjectURL(new Blob([content as BlobPart], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const fileInput = $<HTMLInputElement>('#file-input');
fileInput.addEventListener('change', async () => {
  const file = fileInput.files?.[0];
  fileInput.value = '';
  if (file) {
    await openFile(file);
    markFileState();
  }
});

/** Shows a .csz document (from a file, an SVG or PNG made by CSZ, or an example) with its settings. */
function openCszText(text: string): void {
  const { molecule, settings } = parseCsz(text);
  if (settings) {
    // A colour scheme saved with the drawing is used for it and kept in this browser.
    const scheme = cleanScheme(settings.colorScheme);
    if (scheme) {
      settings.colorScheme = { ...adoptScheme(schemes, scheme) };
      saveSchemes(storage, schemes);
    } else delete settings.colorScheme;
    editor.updateSettings(settings);
    rememberActiveScheme();
  }
  syncSettingsUi();
  editor.setMolecule(molecule);
}

/** Opens a drawing file (read in this browser only): .csz, CSZ-SVG/PNG, CDXML, CDX or Molfile. */
async function openFile(file: File): Promise<void> {
  try {
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.cdx')) {
      editor.setMolecule(parseCdx(new Uint8Array(await file.arrayBuffer()), editor.style));
      statusEl.textContent = `Opened ${file.name} (ChemDraw CDX).`;
      return;
    }
    if (lower.endsWith('.cdxml')) {
      editor.setMolecule(parseCdxml(await file.text(), editor.style));
      statusEl.textContent = `Opened ${file.name} (ChemDraw XML).`;
      return;
    }
    if (lower.endsWith('.log') || lower.endsWith('.out')) {
      const out = parseQcOutput(await file.text());
      if (!out) throw new Error('Not a Gaussian or ORCA output file.');
      qcOutputPanel.open(out, file.name);
      statusEl.textContent = `Opened ${file.name} (${out.program === 'gaussian' ? 'Gaussian' : 'ORCA'} output).`;
      return;
    }
    if (lower.endsWith('.mol') || lower.endsWith('.sdf')) {
      editor.setMolecule(fromMolfileV3000(await file.text()));
      return;
    }
    let text: string;
    if (lower.endsWith('.png')) {
      const embedded = readPngData(new Uint8Array(await file.arrayBuffer()));
      if (!embedded) throw new Error('This PNG contains no CSZ data (only pictures exported from CSZ can be opened).');
      text = embedded;
    } else text = await file.text();
    if (lower.endsWith('.svg')) {
      const embedded = extractCszFromSvg(text);
      if (!embedded) throw new Error('This SVG contains no CSZ data.');
      text = embedded;
    }
    openCszText(text);
  } catch (err) {
    statusEl.textContent = `Could not open file: ${(err as Error).message}`;
  }
}

function updateUndoButtons(): void {
  const u = document.querySelector<HTMLButtonElement>('[data-cmd=undo]');
  const r = document.querySelector<HTMLButtonElement>('[data-cmd=redo]');
  if (u) u.disabled = !editor.canUndo;
  if (r) r.disabled = !editor.canRedo;
  const p = document.querySelector<HTMLButtonElement>('[data-cmd=paste]');
  if (p) p.disabled = !editor.canPaste;
  const hasAtoms = editor.mol.atoms.size > 0;
  document.querySelectorAll<HTMLButtonElement>('[data-cmd=copy], [data-cmd=cut]').forEach((b) => (b.disabled = !hasAtoms));
}

/** The drawing as a stand-alone SVG with the CSZ data embedded (opens again in CSZ). */
function drawingSvg(mol: Molecule = editor.mol): string {
  const json = serializeCsz(mol, { ...editor.settings });
  // Letters as outlines in the built-in fonts: the file looks the same in every program.
  const svg = outlineText(renderSvgDocument(
    mol,
    { style: editor.style, colors: editor.settings.colors, dativeArrows: editor.settings.dativeArrows, aromaticCircles: editor.settings.aromaticCircles, hapticStyle: editor.settings.hapticStyle, bondGradient: editor.settings.bondGradient, endGradient: editor.settings.endGradient, bondColoring: editor.settings.bondColoring, lonePairs: editor.settings.lonePairs },
    cszMetadata(json),
    (editor.settings.exportScale ?? 100) / 100,
  ));
  const missing = missingGlyphs(svg);
  if (missing) statusEl.textContent = `Not in the built-in fonts, left out of the SVG: ${missing}`;
  return svg;
}

/**
 * The SVG cut tight round what is drawn (copying: no white space round the drawing), with
 * `margin` (pt) for line ends and stroke widths, which the geometric box leaves out.
 */
function tightSvg(svg: string, margin: number): string {
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:-10000px;top:0;visibility:hidden;pointer-events:none';
  host.innerHTML = svg;
  document.body.appendChild(host);
  try {
    const el = host.querySelector('svg');
    if (!el) return svg;
    const bb = el.getBBox();
    const vb = el.viewBox.baseVal;
    const k = vb.width > 0 ? parseFloat(el.getAttribute('width') ?? '') / vb.width : NaN;
    if (!(bb.width > 0 || bb.height > 0) || !Number.isFinite(k) || k <= 0) return svg;
    const m = margin / k;
    const [x, y, w, h] = [bb.x - m, bb.y - m, bb.width + 2 * m, bb.height + 2 * m];
    const f = (v: number) => String(Math.round(v * 100) / 100);
    return svg.replace(/^<svg[^>]*>/, (tag) =>
      tag
        .replace(/ width="[^"]*"/, ` width="${f(w * k)}pt"`)
        .replace(/ height="[^"]*"/, ` height="${f(h * k)}pt"`)
        .replace(/ viewBox="[^"]*"/, ` viewBox="${f(x)} ${f(y)} ${f(w)} ${f(h)}"`),
    );
  } catch {
    return svg;
  } finally {
    host.remove();
  }
}

/**
 * Sends the drawing by email through the user's own apps, only on this explicit click: the
 * system share sheet with the SVG attached where the browser offers it, otherwise the SVG is
 * downloaded and an empty email opens in the default mail program (mailto:), to attach it.
 * Nothing goes to any server of CSZ; the drawing leaves the device only when the user sends
 * the email.
 */
async function emailDrawing(): Promise<void> {
  if (!editor.mol.atoms.size && !editor.mol.texts.size) {
    statusEl.textContent = 'Nothing to send: the drawing is empty.';
    return;
  }
  const svg = drawingSvg();
  const subject = 'Chemical structure';
  const note = 'Drawn with CSZ. The attached structure.svg opens again in CSZ for editing (the drawing data is embedded).';
  const file = new File([svg], 'structure.svg', { type: 'image/svg+xml' });
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: subject, text: note });
      statusEl.textContent = 'Drawing handed to the app you chose.';
      return;
    }
  } catch (err) {
    if ((err as Error).name === 'AbortError') return; // share sheet closed
    // Otherwise fall back to download + mail program.
  }
  download('structure.svg', svg, 'image/svg+xml');
  const mail = document.createElement('a');
  mail.href = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(note)}`;
  mail.click();
  statusEl.textContent = 'structure.svg was downloaded: attach it to the email that opened in your mail program.';
}

/** Full structures of the group labels in the drawing (for formats that need the chemistry, e.g. CDXML). */
async function groupStructures(mol: Molecule): Promise<Map<string, Molecule>> {
  const out = new Map<string, Molecule>();
  for (const a of mol.atoms.values()) {
    if (!a.abbr || out.has(a.abbr)) continue;
    const def = abbreviation(a.abbr);
    const g = def ? await smilesToMolecule(def.smiles).catch(() => null) : null;
    if (g) out.set(a.abbr, g);
  }
  return out;
}

/** Size of an SVG document made by drawingSvg, in points. */
function svgSizePt(svg: string): { w: number; h: number } | null {
  const m = /width="([\d.]+)pt" height="([\d.]+)pt"/.exec(svg);
  return m ? { w: Number(m[1]), h: Number(m[2]) } : null;
}

/** An SVG made by drawingSvg as a PNG at `dpi` on white, with `csz` and the resolution embedded. */
async function svgToPng(svg: string, dpi: number, csz: string, transparent = false): Promise<Uint8Array> {
  const size = svgSizePt(svg);
  if (!size) throw new Error('the drawing has no size');
  const k = dpi / 72;
  const [w, h] = [Math.max(1, Math.round(size.w * k)), Math.max(1, Math.round(size.h * k))];
  if (w * h > 120e6) throw new Error('the drawing is too large for a PNG at this resolution; use PDF or SVG');
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext('2d')!;
    if (!transparent) {
      g.fillStyle = '#fff';
      g.fillRect(0, 0, w, h);
    }
    g.drawImage(img, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
    if (!blob) throw new Error('the browser could not make the picture');
    return addPngData(new Uint8Array(await blob.arrayBuffer()), csz, dpi);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The drawing as a PNG at `dpi` on white, with the drawing data and the resolution embedded. */
async function exportPng(dpi: number): Promise<void> {
  try {
    const png = await svgToPng(drawingSvg(), dpi, serializeCsz(editor.mol, { ...editor.settings }));
    download('structure.png', png, 'image/png');
  } catch (err) {
    statusEl.textContent = `PNG export failed: ${(err as Error).message}`;
  }
}

async function exportCdxml(): Promise<void> {
  const groups = await groupStructures(editor.mol);
  const text = toCdxml(editor.mol, { style: editor.style, groups: (l) => groups.get(l) ?? null, program: `CSZ ${__APP_VERSION__}` });
  download('structure.cdxml', text, 'chemical/x-cdxml');
}

async function exportCdx(): Promise<void> {
  const groups = await groupStructures(editor.mol);
  const bytes = toCdx(editor.mol, { style: editor.style, groups: (l) => groups.get(l) ?? null, program: `CSZ ${__APP_VERSION__}` });
  download('structure.cdx', bytes, 'chemical/x-cdx');
}

// ---------------------------------------------------------------- system clipboard

/**
 * Copy (Ctrl+C, the Copy button): the selection, or everything, goes to the app's clipboard and
 * to the system clipboard as a picture (SVG vector and PNG), so it can be
 * pasted into Word, PowerPoint or ChemDraw, plus the drawing data in a format of its own for
 * other CSZ windows. No text and no HTML: Word and PowerPoint prefer those over a picture, and
 * show nothing for a picture embedded in HTML. SMILES and InChI have their own copy commands.
 * Nothing leaves the device: the clipboard is local.
 */
const CSZ_TYPE = 'application/x-csz';
/**
 * The last picture copied from CSZ (its pixel size) with its drawing data, kept on this device:
 * the browser drops the data in the PNG, and reading the clipboard's own CSZ format would ask
 * for permission at every paste, so a pasted PNG of that size brings back the drawing.
 */
const LAST_COPY_KEY = 'csz.lastCopy.v1';
const pngSize = (b: Uint8Array) => (b.length > 24 ? `${(b[16] << 24) | (b[17] << 16) | (b[18] << 8) | b[19]}x${(b[20] << 24) | (b[21] << 16) | (b[22] << 8) | b[23]}` : '');
/** Also an SVG (vector) on the clipboard: Word and PowerPoint take it (Leon 2026-12-15, Edge; Firefox copies no SVG). */
const COPY_SVG_KEY = 'csz.copySvg.v1';
const copyVector = () => {
  try {
    return localStorage.getItem(COPY_SVG_KEY) !== '0';
  } catch {
    return true;
  }
};
const CSZ_WEB_TYPE = `web ${CSZ_TYPE}`;

/** Writes the selection (or everything) to the clipboards; `data` is the copy event's, if any. */
function copyToSystem(cut: boolean, data?: DataTransfer | null): boolean {
  const part = editor.copy();
  if (!part) {
    statusEl.textContent = 'Nothing to copy: the drawing is empty.';
    return false;
  }
  const csz = serializeCsz(part, { ...editor.settings });
  const svg = tightSvg(drawingSvg(part), editor.style.lineWidth);
  // Right away (works everywhere): the drawing data for CSZ windows.
  if (data) data.setData(CSZ_TYPE, csz);
  // Then, where the browser allows it, the picture (replaces the above, so it carries the data too).
  // SVG (vector, Office takes it) and PNG (transparent, for programs without SVG); the SVG can be
  // switched off in the settings.
  void (async () => {
    const done = cut ? 'Cut' : 'Copied';
    if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
      statusEl.textContent = `${done} for CSZ · this browser cannot put pictures on the clipboard: use File → Export (PNG, SVG)`;
      return;
    }
    const supports = (t: string) => (typeof ClipboardItem.supports === 'function' ? ClipboardItem.supports(t) : t === 'image/png');
    // 300 dpi (Leon 2026-12-15: 96 dpi is too blurred). A browser that drops the resolution
    // from the PNG makes Office paste it about three times too large; the SVG has the true size.
    const dpi = 300;
    const png = svgToPng(svg, dpi, csz, true).then((b) => {
      try {
        localStorage.setItem(LAST_COPY_KEY, JSON.stringify({ size: pngSize(b), csz }));
      } catch {
        /* too large to keep: a paste in CSZ then gets the picture only */
      }
      return new Blob([b as BlobPart], { type: 'image/png' });
    });
    const attempts: Record<string, Promise<Blob>>[] = [];
    const vector: Record<string, Promise<Blob>> = copyVector() && supports('image/svg+xml') ? { 'image/svg+xml': Promise.resolve(new Blob([svg], { type: 'image/svg+xml' })) } : {};
    if (supports(CSZ_WEB_TYPE)) attempts.push({ 'image/png': png, ...vector, [CSZ_WEB_TYPE]: Promise.resolve(new Blob([csz], { type: CSZ_TYPE })) });
    attempts.push({ 'image/png': png, ...vector });
    if (Object.keys(vector).length) attempts.push({ 'image/png': png });
    let error = '';
    // Last try with the finished picture: some browsers (Firefox) take no promised content.
    const ready = async () => ({ 'image/png': await png });
    for (const make of [...attempts.map((a) => async () => a), ready]) {
      try {
        const items = await make();
        await navigator.clipboard.write([new ClipboardItem(items as Record<string, Blob | Promise<Blob>>)]);
        const noVector = copyVector() && !Object.keys(items).includes('image/svg+xml') ? ' · this browser copies no SVG (vector): use Edge or Chrome, or File → Export → SVG' : '';
        statusEl.textContent = `${done}: picture (${Object.keys(items).includes('image/svg+xml') ? 'SVG + ' : ''}PNG, ${dpi} dpi) · paste into Word, PowerPoint, ChemDraw or another CSZ window${noVector}`;
        return;
      } catch (err) {
        error = `${(err as Error).name}: ${(err as Error).message}`;
      }
    }
    // The browser keeps the clipboard to itself (embedded page, no permission): only the CSZ
    // data written by the copy event stays.
    console.warn('CSZ copy: picture refused by the browser', error);
    statusEl.textContent = `${done} for CSZ only · the browser refused the picture (${error}): use File → Export (PNG, SVG)`;
  })();
  if (cut) editor.cut();
  return true;
}

/** SMILES (or InChI and InChIKey) of the selection, or of everything, as text on the clipboard. */
async function copyIdentifier(kind: 'smiles' | 'inchi'): Promise<void> {
  const part = editor.copyPart();
  if (!part?.atoms.size) {
    statusEl.textContent = 'Nothing to copy: no structure.';
    return;
  }
  statusEl.textContent = 'Working out the identifier (RDKit, local)…';
  const r = await analyse(part).catch(() => null);
  const text = kind === 'smiles' ? r?.smiles ?? '' : r?.inchi ? `${r.inchi}\n${r.inchiKey ?? ''}`.trim() : '';
  if (!text) {
    statusEl.textContent = r?.warning ?? `No ${kind === 'smiles' ? 'SMILES' : 'InChI'} for this drawing (see the note under Properties).`;
    return;
  }
  statusEl.textContent = (await copyText(text)) ? `${kind === 'smiles' ? 'SMILES' : 'InChI and InChIKey'} copied.` : 'Could not copy: the browser refused the clipboard.';
}

/** Inserts what the system clipboard holds; true when it was a structure. */
async function pasteFrom(text: string, html: string, files: File[], csz = ''): Promise<boolean> {
  const at = editor.pointerPosition ?? undefined;
  const fromCsz = (json: string) => editor.pasteMolecule(parseCsz(json).molecule, at);
  if (csz) return fromCsz(csz);
  // Another CSZ window (or this one): the drawing data carried in the HTML.
  const embedded = html ? cszFromHtml(html) : null;
  if (embedded) return fromCsz(embedded);
  for (const f of files) {
    if (f.type === 'image/png') {
      const bytes = new Uint8Array(await f.arrayBuffer());
      const data = readPngData(bytes);
      if (data) return fromCsz(data);
      // The picture last copied from CSZ (the browser dropped the data in it).
      try {
        const last = JSON.parse(localStorage.getItem(LAST_COPY_KEY) ?? 'null') as { size: string; csz: string } | null;
        if (last && last.size === pngSize(bytes)) return fromCsz(last.csz);
      } catch {
        /* nothing kept */
      }
    } else if (/\.(csz|cdxml|cdx|mol|sdf|svg)$/i.test(f.name)) {
      await openFile(f);
      return true;
    }
  }
  const kind = pastedKind(text);
  try {
    if (kind === 'csz') return fromCsz(text);
    if (kind === 'svg') {
      const data = extractCszFromSvg(text);
      if (data) return fromCsz(data);
      statusEl.textContent = 'This SVG contains no CSZ data.';
      return false;
    }
    if (kind === 'cdxml') return editor.pasteMolecule(parseCdxml(text, editor.style), at);
    if (kind === 'molfile') {
      statusEl.textContent = 'Reading the Molfile (RDKit, local)…';
      const mol = await molblockToMolecule(text);
      statusEl.textContent = mol ? '' : 'Could not read that Molfile.';
      return !!mol && editor.pasteMolecule(mol, at);
    }
    if (kind === 'inchi') {
      statusEl.textContent = 'InChI cannot be read locally; paste SMILES or a Molfile, or use the online search (File menu).';
      return false;
    }
    if (kind === 'smiles') {
      statusEl.textContent = 'Parsing SMILES (RDKit, local)…';
      const mol = await smilesToMolecule(smilesWord(text)!);
      if (!mol) {
        statusEl.textContent = 'The clipboard text is not a structure (SMILES, Molfile, CDXML or CSZ).';
        return false;
      }
      statusEl.textContent = '';
      return editor.pasteMolecule(mol, at);
    }
  } catch (err) {
    statusEl.textContent = `Could not paste: ${(err as Error).message}`;
    return false;
  }
  // Nothing readable outside: the app's own clipboard, if it holds something.
  if (editor.canPaste) return editor.paste(at);
  statusEl.textContent = text.trim() ? 'The clipboard text is not a structure (SMILES, Molfile, CDXML or CSZ).' : 'The clipboard holds no structure.';
  return false;
}

/** Paste button: reads the system clipboard where the browser allows it, else the app's own. */
async function pasteFromButton(): Promise<void> {
  try {
    if (!navigator.clipboard?.read) throw new Error('no clipboard access');
    const items = await navigator.clipboard.read();
    let text = '';
    let html = '';
    let csz = '';
    const files: File[] = [];
    for (const it of items) {
      if (it.types.includes(CSZ_WEB_TYPE)) csz = await (await it.getType(CSZ_WEB_TYPE)).text();
      if (it.types.includes('text/html')) html = await (await it.getType('text/html')).text();
      if (it.types.includes('text/plain')) text = await (await it.getType('text/plain')).text();
      if (it.types.includes('image/png')) files.push(new File([await it.getType('image/png')], 'clipboard.png', { type: 'image/png' }));
    }
    await pasteFrom(text, html, files, csz);
  } catch {
    if (!editor.paste()) statusEl.textContent = 'This browser does not let the button read the clipboard: press Ctrl+V over the drawing.';
  }
}

/** Typing in a field, or text marked on the page (help, properties): the browser's own copy and paste. */
function nativeClipboard(e: Event): boolean {
  const t = e.target as HTMLElement | null;
  if (t?.closest?.('input, textarea, select, [contenteditable="true"], dialog')) return true;
  const sel = window.getSelection();
  return !!sel && !sel.isCollapsed && sel.toString().trim() !== '';
}
document.addEventListener('copy', (e) => {
  if (nativeClipboard(e)) return;
  e.preventDefault();
  copyToSystem(false, e.clipboardData);
});
document.addEventListener('cut', (e) => {
  if (nativeClipboard(e)) return;
  e.preventDefault();
  copyToSystem(true, e.clipboardData);
});
document.addEventListener('paste', (e) => {
  const t = e.target as HTMLElement | null;
  if (t?.closest?.('input, textarea, select, [contenteditable="true"], dialog')) return;
  e.preventDefault();
  const d = e.clipboardData;
  void pasteFrom(d?.getData('text/plain') ?? '', d?.getData('text/html') ?? '', d ? [...d.files] : [], d?.getData(CSZ_TYPE) ?? '');
});

const commands: Record<string, () => void> = {
  undo: () => editor.undo(),
  redo: () => editor.redo(),
  // The buttons go through the same clipboard events as Ctrl+C / Ctrl+X (system clipboard too).
  copy: () => {
    if (!document.execCommand('copy')) void copyToSystem(false);
  },
  cut: () => {
    if (!document.execCommand('cut')) void copyToSystem(true);
  },
  paste: () => void pasteFromButton(),
  clean: () => void editor.clean(),
  collapse: () => void editor.toggleLabel(),
  new: () => editor.setMolecule(new Molecule()),
  examples: () => openHelp('examples'),
  open: () => fileInput.click(),
  save: () => {
    download('structure.csz', editor.serialize(), 'application/octet-stream');
    markFileState();
  },
  'export-svg': () => download('structure.svg', drawingSvg(), 'image/svg+xml'),
  'export-cdxml': () => void exportCdxml(),
  'export-cdx': () => void exportCdx(),
  'export-pdf': () => download('structure.pdf', toPdf(drawingSvg(), 'Chemical structure', `CSZ ${__APP_VERSION__}`), 'application/pdf'),
  'export-eps': () => download('structure.eps', toEps(drawingSvg(), 'Chemical structure', `CSZ ${__APP_VERSION__}`), 'application/postscript'),
  'export-png': () => void exportPng(300),
  'export-png-600': () => void exportPng(600),
  'copy-inchi': () => void copyIdentifier('inchi'),
  'copy-smiles': () => void copyIdentifier('smiles'),
  email: () => void emailDrawing(),
  formula: () => void editor.insertFormula(labelFields()),
  hrms: () => msPanel.toggle(),
  qc: () => qcPanel.open(),
  analysis: () => analysisPanel.toggle(),
  fragments: () => msPanel.fragments(),
  // Group abbreviations are written out in full (needs RDKit for their layout).
  'export-mol': async () =>
    download('structure.mol', toMolfileV3000(await expandAbbreviations(editor.mol), 'CSZ export'), 'chemical/x-mdl-molfile'),
};
document.querySelectorAll<HTMLButtonElement>('[data-cmd]').forEach((btn) =>
  btn.addEventListener('click', () => {
    // A command from a drop-down menu closes the menu (and its sub-menu).
    for (let d = btn.closest('details'); d; d = d.parentElement?.closest('details') ?? null) d.removeAttribute('open');
    commands[btn.dataset.cmd!]();
  }),
);
// Drop-down menus close on a click elsewhere.
document.addEventListener('pointerdown', (e) => {
  document.querySelectorAll<HTMLDetailsElement>('details.menu[open], details.submenu[open]').forEach((d) => {
    if (!d.contains(e.target as Node)) d.open = false;
  });
});
// Only one top-bar menu is open at a time; closing a menu closes its sub-menu.
document.querySelectorAll<HTMLDetailsElement>('details.menu').forEach((d) =>
  d.addEventListener('toggle', () => {
    if (d.open) document.querySelectorAll<HTMLDetailsElement>('details.menu[open]').forEach((o) => o !== d && (o.open = false));
    else d.querySelectorAll<HTMLDetailsElement>('details[open]').forEach((o) => (o.open = false));
  }),
);
// Esc closes the menus.
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') document.querySelectorAll<HTMLDetailsElement>('details.menu[open]').forEach((d) => (d.open = false));
});
window.addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || (e.target as HTMLElement).closest('input, select, textarea')) return;
  const k = e.key.toLowerCase();
  if (k === 's') {
    e.preventDefault();
    commands.save();
  } else if (k === 'o') {
    e.preventDefault();
    commands.open();
  }
});

// ---------------------------------------------------------------- side bar tabs (How to draw / Hotkeys)

$('#hotkeys-pane').innerHTML = hotkeysHtml();
$('#quick-help').innerHTML = quickHelpHtml();

// ---------------------------------------------------------------- Help window (top bar, F1)

const helpDialog = $<HTMLDialogElement>('#help-dialog');
/** Opens the Help window, at a section (start, examples, draw, files, privacy, about…). */
function openHelp(section = 'start'): void {
  if (!helpDialog.childElementCount) helpDialog.innerHTML = helpWindowHtml(__APP_VERSION__);
  for (const d of document.querySelectorAll<HTMLDetailsElement>('details.menu[open]')) d.open = false;
  if (!helpDialog.open) helpDialog.showModal();
  const target = helpDialog.querySelector<HTMLElement>(`#help-${section}`);
  target?.scrollIntoView({ block: 'start' });
  helpDialog.querySelector<HTMLElement>('.help-content')?.focus({ preventScroll: true });
}
$('#help-open').addEventListener('click', () => openHelp());
helpDialog.addEventListener('click', (e) => {
  const el = e.target as HTMLElement;
  if (el === helpDialog || el.closest('[data-help-close]')) return helpDialog.close();
  const go = el.closest<HTMLElement>('[data-help-goto]');
  if (go) {
    e.preventDefault();
    helpDialog.querySelector(`#help-${go.dataset.helpGoto}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    return;
  }
  const ex = el.closest<HTMLElement>('[data-example]');
  if (ex) {
    const text = exampleCsz(ex.dataset.example!);
    if (!text) return;
    openCszText(text);
    helpDialog.close();
    statusEl.textContent = 'Example opened · Ctrl+Z brings back your drawing';
  }
});
document.querySelectorAll<HTMLElement>('[data-open-help]').forEach((a) =>
  a.addEventListener('click', (e) => {
    e.preventDefault();
    openHelp(a.dataset.openHelp);
  }),
);
window.addEventListener('keydown', (e) => {
  if (e.key !== 'F1') return;
  e.preventDefault();
  if (helpDialog.open) helpDialog.close();
  else openHelp();
});

function showTab(name: string): void {
  if (name === 'hotkeys') setSidePanelHidden(false, !overlayPanel.matches);
  document.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => {
    const on = b.dataset.tab === name;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', String(on));
  });
  document.querySelectorAll<HTMLElement>('[data-pane]').forEach((p) => (p.hidden = p.dataset.pane !== name));
}

document.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab!)));
document.querySelectorAll<HTMLElement>('[data-open-tab]').forEach((a) =>
  a.addEventListener('click', (e) => {
    e.preventDefault();
    showTab(a.dataset.openTab!);
  }),
);
window.addEventListener('keydown', (e) => {
  if (e.key !== '?' || (e.target as HTMLElement).closest('input, select, textarea')) return;
  e.preventDefault();
  const open = !$('#hotkeys-pane').hidden;
  showTab(open ? 'help' : 'hotkeys');
});

// ---------------------------------------------------------------- start, backup and closing

/**
 * Start (Leon 2026-12-13): the very first start shows an example (ferrocene); later starts
 * bring back the drawing from the last session (backed up in this browser), or an empty
 * page with a short hint.
 */
const FIRST_START_KEY = 'csz.started.v1';
const AUTOSAVE_KEY = 'csz.autosave.v1';
/** The drawing as last saved to or opened from a file (or started with): no warning on close while unchanged. */
let fileState = '';
const drawingEmpty = () => !editor.mol.atoms.size && !editor.mol.texts.size && !editor.mol.arrows.size && !editor.mol.shapes.size;
autosave = new Autosave(indexedDbStore(), () => (drawingEmpty() ? null : editor.serialize()));
autosave.enabled = storage?.getItem(AUTOSAVE_KEY) !== '0';
const backups = autosave;
function markFileState(): void {
  fileState = editor.serialize();
}
function showEmptyHint(): void {
  const hint = document.getElementById('empty-hint');
  if (hint) hint.hidden = !drawingEmpty();
}
async function startDrawing(): Promise<void> {
  const backup = backups.enabled ? await backups.restore() : null;
  if (backup) {
    try {
      const { molecule, settings } = parseCsz(backup.csz);
      if (molecule.atoms.size || molecule.texts.size || molecule.arrows.size || molecule.shapes.size) {
        if (settings) {
          delete settings.colorScheme; // the scheme in use was restored from this browser's own list
          editor.updateSettings(settings);
          syncSettingsUi();
        }
        editor.setMolecule(molecule);
        editor.resetHistory();
        markFileState();
        statusEl.textContent = `Your last drawing (${backupAge(backup.time)}) is back · File → New for an empty page`;
        return;
      }
    } catch {
      /* unreadable backup: start as usual */
    }
  }
  let first = false;
  try {
    first = storage?.getItem(FIRST_START_KEY) !== '1';
    storage?.setItem(FIRST_START_KEY, '1');
  } catch {
    first = true;
  }
  if (first) editor.setMolecule(ferrocene());
  else editor.fit();
  editor.resetHistory();
  markFileState();
}
// Backup after every change (a moment later), and when the page is hidden or closed.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') void backups.flush();
});
// Closing the tab with changes that are not in a file: the browser asks first.
window.addEventListener('beforeunload', (e) => {
  void backups.flush();
  if (drawingEmpty() || editor.serialize() === fileState) return;
  e.preventDefault();
  e.returnValue = '';
});
const copySvgBox = $<HTMLInputElement>('#copy-svg');
copySvgBox.checked = copyVector();
copySvgBox.addEventListener('change', () => {
  try {
    localStorage.setItem(COPY_SVG_KEY, copySvgBox.checked ? '1' : '0');
  } catch {
    /* not remembered */
  }
});
const autosaveBox = $<HTMLInputElement>('#autosave');
autosaveBox.checked = backups.enabled;
autosaveBox.disabled = !backups.available;
autosaveBox.addEventListener('change', () => {
  backups.enabled = autosaveBox.checked;
  try {
    storage?.setItem(AUTOSAVE_KEY, autosaveBox.checked ? '1' : '0');
  } catch {
    /* not remembered */
  }
  if (backups.enabled) backups.changed();
  else void backups.clear();
  statusEl.textContent = backups.enabled ? 'The drawing is backed up in this browser and comes back on the next start.' : 'No backup: the drawing is gone when this page is closed (unless saved).';
});
// Settings → Privacy: remove everything CSZ keeps in this browser (shared computers).
$('#forget-data').addEventListener('click', async () => {
  const ok = window.confirm(
    'Delete everything CSZ keeps in this browser?\n\nThe backup of the drawing, your templates, styles and colour schemes, the CAS token and all settings are removed. This cannot be undone. The drawing on screen stays open until you close the page; save it first if you need it.',
  );
  if (!ok) return;
  backups.enabled = false; // no new backup of the drawing still on screen
  autosaveBox.checked = false;
  await backups.clear().catch(() => undefined);
  try {
    const keys: string[] = [];
    for (let i = 0; i < (storage?.length ?? 0); i++) {
      const k = storage!.key(i);
      if (k?.startsWith('csz.')) keys.push(k);
    }
    for (const k of keys) storage!.removeItem(k);
  } catch {
    /* storage blocked: nothing was kept */
  }
  statusEl.textContent = 'All CSZ data in this browser was deleted. The next start begins with the default settings.';
});
void startDrawing();
// The chemistry core loads while the app is idle, so the first SMILES, Clean or paste needs no wait.
const idle = (window as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
if (idle) idle(() => void loadRDKit(), { timeout: 4000 });
else setTimeout(() => void loadRDKit(), 1500);

// Zoom control (top bar, right): steps of about 25 %, click on the level for 100 %, Fit.
const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8];
function zoomStep(dir: 1 | -1): void {
  const z = editor.zoom;
  const next = dir > 0 ? ZOOM_STEPS.find((s) => s > z * 1.01) : [...ZOOM_STEPS].reverse().find((s) => s < z / 1.01);
  if (next) editor.setZoom(next);
}
$('#zoom-in').addEventListener('click', () => zoomStep(1));
$('#zoom-out').addEventListener('click', () => zoomStep(-1));
$('#zoom-level').addEventListener('click', () => editor.setZoom(1));
$('#zoom-fit').addEventListener('click', () => editor.fit());

// Installed app: offline copy, "Install app" in the File menu, updates, files opened with CSZ.
initPwa(
  {
    status: (t) => (statusEl.textContent = t),
    openFile: (f) => void openFile(f).then(markFileState),
    // An update reloads the page: fine for an empty drawing, or an unchanged one the autosave brings back.
    canReloadNow: () => drawingEmpty() || (backups.enabled && backups.available && editor.serialize() === fileState),
    beforeReload: () => backups.flush(),
  },
  $<HTMLButtonElement>('#install-app'),
);

// Apple devices: key names as on their keyboard (⌘Z instead of Ctrl+Z) in every text and
// tooltip, also in menus and status messages written later.
if (isApple(`${navigator.platform} ${navigator.userAgent}`)) {
  const fixNode = (n: Node) => {
    if (n.nodeType === Node.TEXT_NODE) {
      const t = n.textContent ?? '';
      if (t.includes('Ctrl')) n.textContent = appleKeys(t);
      return;
    }
    if (!(n instanceof Element)) return;
    for (const el of [n, ...n.querySelectorAll('[title], [aria-label], [placeholder]')]) {
      for (const attr of ['title', 'aria-label', 'placeholder']) {
        const v = el.getAttribute(attr);
        if (v?.includes('Ctrl')) el.setAttribute(attr, appleKeys(v));
      }
    }
    // Text, also <kbd>Ctrl</kbd>+<kbd>Z</kbd> (becomes <kbd>⌘</kbd>+<kbd>Z</kbd>).
    const walker = document.createTreeWalker(n, NodeFilter.SHOW_TEXT);
    for (let t = walker.nextNode(); t; t = walker.nextNode()) if (t.textContent?.includes('Ctrl')) t.textContent = appleKeys(t.textContent);
  };
  fixNode(document.body);
  new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'characterData') fixNode(r.target);
      else if (r.type === 'attributes') fixNode(r.target);
      else r.addedNodes.forEach(fixNode);
    }
  }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['title', 'aria-label', 'placeholder'] });
}

// Show the build version so beta testers can quote it in feedback.
const versionTag = document.getElementById('app-version');
if (versionTag) versionTag.textContent = `v${__APP_VERSION__}`;
