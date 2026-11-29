import './style.css';
import { smilesToMolecule } from './chem/rdkit';
import { Editor, type Tool } from './editor/editor';
import type { BondTool } from './editor/sketch';
import { ferrocene, SMILES_EXAMPLES, zeise } from './examples';
import { hotkeysHtml } from './hotkeys';
import { isElementSymbol } from './model/elements';
import { parseCsz, serializeCsz } from './io/csz';
import { toMolfileV3000 } from './io/molfile';
import { Molecule } from './model/molecule';
import { cszMetadata, extractCszFromSvg } from './io/svg-embed';
import { renderSvgDocument } from './render/render';
import { STYLES } from './render/style';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;

const statusEl = $('#status');
const editor = new Editor($('#canvas') as unknown as SVGSVGElement, $('#context-menu'), {
  onChange: (info) => {
    $('#p-formula').innerHTML = info.formula;
    $('#p-mw').textContent = info.mw;
    $('#p-exact').textContent = info.exact;
    $('#p-smiles').textContent = info.smiles;
    $('#p-note').textContent = info.note;
  },
  onStatus: (text) => (statusEl.textContent = text),
});
editor.fit();

// ---------------------------------------------------------------- settings

const styleSelect = $<HTMLSelectElement>('#style-select');
for (const s of STYLES) styleSelect.add(new Option(s.name, s.id));
styleSelect.addEventListener('change', () => editor.updateSettings({ style: styleSelect.value }));
const colorSelect = $<HTMLSelectElement>('#color-select');
colorSelect.addEventListener('change', () => editor.updateSettings({ colors: colorSelect.value as 'mono' | 'jmol' }));
const dative = $<HTMLInputElement>('#dative-arrows');
dative.addEventListener('change', () => editor.updateSettings({ dativeArrows: dative.checked }));
const cip = $<HTMLInputElement>('#show-cip');
cip.addEventListener('change', () => editor.updateSettings({ showCip: cip.checked }));
const showToolbar = $<HTMLInputElement>('#show-toolbar');
showToolbar.addEventListener('change', () => {
  $('#toolbar').classList.toggle('hidden', !showToolbar.checked);
  editor.render();
});

function syncSettingsUi(): void {
  styleSelect.value = editor.settings.style;
  colorSelect.value = editor.settings.colors;
  dative.checked = editor.settings.dativeArrows;
  cip.checked = editor.settings.showCip;
}

// ---------------------------------------------------------------- toolbar

function activate(selector: string, btn: Element): void {
  document.querySelectorAll(selector).forEach((b) => b.classList.remove('active'));
  btn.classList.add('active');
}

function clearTemplates(): void {
  document.querySelectorAll('[data-ring].active, #element-buttons button.active').forEach((b) => b.classList.remove('active'));
  const other = document.querySelector('#element-buttons button:last-child');
  if (other && !(other as HTMLElement).dataset.el) other.textContent = '…';
}

document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((btn) =>
  btn.addEventListener('click', () => {
    editor.tool = btn.dataset.tool as Tool;
    activate('[data-tool]', btn);
    $('#canvas').classList.toggle('move', editor.tool === 'move');
  }),
);

document.querySelectorAll<HTMLButtonElement>('[data-bond]').forEach((btn) =>
  btn.addEventListener('click', () => {
    editor.bondTool = btn.dataset.bond as BondTool;
    editor.template = { kind: 'bond' };
    clearTemplates();
    activate('[data-bond]', btn);
    selectDraw();
  }),
);

document.querySelectorAll<HTMLButtonElement>('[data-ring]').forEach((btn) =>
  btn.addEventListener('click', () => {
    const r = btn.dataset.ring!;
    editor.template = r === 'benzene' ? { kind: 'ring', n: 6, aromatic: true } : { kind: 'ring', n: Number(r), aromatic: false };
    clearTemplates();
    btn.classList.add('active');
    selectDraw();
  }),
);

// Kept short on purpose: the ten most used elements. Everything else: hover + key, or "Other…".
const ELEMENTS = ['H', 'C', 'N', 'O', 'S', 'P', 'F', 'Cl', 'Br', 'I'];
const elementBox = $('#element-buttons');
for (const el of ELEMENTS) {
  const b = document.createElement('button');
  b.textContent = el;
  b.dataset.el = el;
  b.title = `Click atoms to make them ${el} (or hover an atom and type ${el})`;
  b.addEventListener('click', () => {
    if (b.classList.contains('active')) {
      b.classList.remove('active');
      editor.template = { kind: 'bond' };
      return;
    }
    editor.template = { kind: 'element', el };
    clearTemplates();
    b.classList.add('active');
    selectDraw();
  });
  elementBox.appendChild(b);
}

// "Other…": any element by symbol, without cluttering the toolbar.
const otherBtn = document.createElement('button');
otherBtn.textContent = '…';
otherBtn.title = 'Other element (or hover an atom and type its symbol)';
elementBox.appendChild(otherBtn);
const otherInput = $<HTMLInputElement>('#other-element');
otherBtn.addEventListener('click', () => {
  otherInput.hidden = !otherInput.hidden;
  if (!otherInput.hidden) otherInput.focus();
});
otherInput.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    otherInput.hidden = true;
    return;
  }
  if (e.key !== 'Enter') return;
  const raw = otherInput.value.trim();
  const el = raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
  if (!isElementSymbol(el)) {
    statusEl.textContent = `"${raw}" is not an element symbol.`;
    return;
  }
  editor.template = { kind: 'element', el };
  clearTemplates();
  otherBtn.classList.add('active');
  otherBtn.textContent = el;
  otherInput.value = '';
  otherInput.hidden = true;
  statusEl.textContent = `Click atoms to make them ${el}.`;
  selectDraw();
});

function selectDraw(): void {
  const btn = document.querySelector('[data-tool=draw]')!;
  editor.tool = 'draw';
  activate('[data-tool]', btn);
  $('#canvas').classList.remove('move');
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

document.querySelectorAll<HTMLButtonElement>('[data-example]').forEach((btn) =>
  btn.addEventListener('click', () => {
    const name = btn.dataset.example!;
    if (name === 'ferrocene') editor.setMolecule(ferrocene());
    else if (name === 'zeise') editor.setMolecule(zeise());
    else void insertSmiles(SMILES_EXAMPLES[name], true);
  }),
);

$('#smiles-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = $<HTMLInputElement>('#smiles-input');
  if (input.value.trim() && (await insertSmiles(input.value, false))) input.value = '';
});

// ---------------------------------------------------------------- files (all local)

function download(name: string, content: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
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
  if (!file) return;
  try {
    let text = await file.text();
    if (file.name.toLowerCase().endsWith('.svg')) {
      const embedded = extractCszFromSvg(text);
      if (!embedded) throw new Error('This SVG contains no CSZ data.');
      text = embedded;
    }
    const { molecule, settings } = parseCsz(text);
    if (settings) editor.updateSettings(settings);
    syncSettingsUi();
    editor.setMolecule(molecule);
  } catch (err) {
    statusEl.textContent = `Could not open file: ${(err as Error).message}`;
  }
});

const commands: Record<string, () => void> = {
  new: () => editor.setMolecule(new Molecule()),
  open: () => fileInput.click(),
  save: () => download('structure.csz', editor.serialize(), 'application/json'),
  'export-svg': () => {
    const json = serializeCsz(editor.mol, { ...editor.settings });
    const svg = renderSvgDocument(
      editor.mol,
      { style: editor.style, colors: editor.settings.colors, dativeArrows: editor.settings.dativeArrows },
      cszMetadata(json),
    );
    download('structure.svg', svg, 'image/svg+xml');
  },
  'export-mol': () => download('structure.mol', toMolfileV3000(editor.mol, 'CSZ export'), 'chemical/x-mdl-molfile'),
};
document.querySelectorAll<HTMLButtonElement>('[data-cmd]').forEach((btn) =>
  btn.addEventListener('click', () => commands[btn.dataset.cmd!]()),
);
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

// ---------------------------------------------------------------- tabs (Structure / Hotkeys)

$('#hotkeys-pane').innerHTML = hotkeysHtml();

function showTab(name: string): void {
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
  showTab(open ? 'structure' : 'hotkeys');
});

// Start with a small demo so the canvas is not empty.
editor.setMolecule(ferrocene());
