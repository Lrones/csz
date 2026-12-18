import { makeDraggable } from './editor/draggable';
import type { Editor } from './editor/editor';
import { chargeAndSpin, generate3D, relaxGeometry, type Atom3D, type Geometry3D } from './chem/geometry3d';
import { createViewer } from './chem/viewer3d';
import { toMolfileV3000 } from './io/molfile';
import type { Molecule } from './model/molecule';
import {
  BASIS_SETS,
  baseName,
  checkSettings,
  DEFAULT_SETTINGS,
  METHODS,
  SOLVENTS,
  toGaussian,
  toMolfile3D,
  toOrca,
  toXyz,
  type QcSettings,
} from './io/qc-input';

/**
 * Floating window "3D and QC input": 3D coordinates of the selected structure (or the whole
 * drawing) with a force-field pre-optimisation, a turnable 3D view, and input files for
 * Gaussian and ORCA (method, basis set, job, solvent, charge, multiplicity, cores, memory).
 * Atoms can be moved by hand in the view (with undo) and the structure relaxed again with the
 * moved atoms held; the input files always use the geometry shown.
 * Everything is computed in the browser; files are only saved where the user saves them.
 */

const PREF_KEY = 'csz.qc';
/** Settings remembered between sessions; charge, multiplicity and title come from the drawing. */
type Prefs = Omit<QcSettings, 'charge' | 'multiplicity' | 'title'> & { conformers: number };

function loadPrefs(): Prefs {
  const { charge: _c, multiplicity: _m, title: _t, ...rest } = DEFAULT_SETTINGS;
  const def: Prefs = { ...rest, conformers: 10 };
  try {
    return { ...def, ...JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}') };
  } catch {
    return def;
  }
}

function savePrefs(p: Prefs): void {
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify(p));
  } catch {
    /* storage may be blocked */
  }
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const opts = (list: [string, string][]) => list.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('');

export function initQcPanel(
  editor: Editor,
  host: HTMLElement,
  download: (name: string, content: string, type: string) => void,
): { toggle: () => void; open: () => void; refresh: () => void } {
  const prefs = loadPrefs();
  const el = document.createElement('div');
  el.className = 'ms-panel qc-panel';
  el.id = 'qc-panel';
  el.hidden = true;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', '3D structure and QC input');
  makeDraggable(el, { gripOnly: true, window: true });
  el.innerHTML = `
    <div class="ms-head">
      <b>3D · Gaussian · ORCA</b>
      <span class="ms-scope"></span>
      <button type="button" class="ms-close" title="Close" aria-label="Close">×</button>
    </div>
    <div class="qc-stale" hidden>The drawing has changed. <button type="button" class="qc-update">Update 3D</button></div>
    <div class="qc-view-wrap"><canvas class="qc-view" aria-label="3D view: drag to turn, wheel to zoom, double-click to reset"></canvas><div class="qc-busy" hidden>Building 3D structure…</div></div>
    <div class="qc-info"></div>
    <div class="qc-tools">
      <label title="Conformers (organic molecules) or start geometries (metal complexes) tried; the lowest energy is kept">Tries <select class="qc-conf">${opts([
        ['1', '1'],
        ['10', '10'],
        ['30', '30'],
      ])}</select></label>
      <button type="button" class="qc-again" title="Build again from other random starts">New try</button>
      <span class="ms-hint qc-hint">Drag turns · wheel zooms</span>
    </div>
    <div class="qc-tools qc-edit">
      <button type="button" class="qc-move" aria-pressed="false" title="Move atoms: drag an atom to move it in the screen plane (its hydrogens come along). Turn the view to move it in depth.">Move atoms</button>
      <button type="button" class="qc-undo" title="Undo the last move or relaxation (Ctrl+Z)" disabled>Undo</button>
      <button type="button" class="qc-redo" title="Redo (Ctrl+Y)" disabled>Redo</button>
      <button type="button" class="qc-relax" title="Relax the structure with the force field; moved atoms stay where they are if 'Hold moved' is on" disabled>Relax</button>
      <label title="Moved atoms keep their place when relaxing (relaxed with UFF, as MMFF94s here cannot hold atoms)"><input type="checkbox" class="qc-hold" checked /> Hold moved</label>
    </div>
    <div class="qc-form">
      <label>Program <select data-k="program">${opts([
        ['orca', 'ORCA (.inp)'],
        ['gaussian', 'Gaussian (.gjf)'],
      ])}</select></label>
      <label>Job <select data-k="job">${opts([
        ['opt-freq', 'Optimisation + frequencies'],
        ['opt', 'Optimisation'],
        ['sp', 'Single point'],
        ['freq', 'Frequencies'],
        ['nmr', 'NMR shielding (GIAO)'],
      ])}</select></label>
      <label>Method <select data-k="method">${opts(METHODS.map((m) => [m.id, m.label]))}</select></label>
      <label>Basis set <select data-k="basis">${opts(BASIS_SETS.map((b) => [b.id, b.id]))}</select></label>
      <label>Dispersion <select data-k="dispersion">${opts([
        ['D3BJ', 'D3(BJ)'],
        ['D3', 'D3 (zero damping)'],
        ['D4', 'D4 (ORCA)'],
        ['none', 'none'],
      ])}</select></label>
      <label>Solvent <select data-k="solvent">${opts([['', 'gas phase'], ...SOLVENTS.map((s) => [s.id, s.label] as [string, string])])}</select></label>
      <label>Solvent model <select data-k="solventModel">${opts([
        ['SMD', 'SMD'],
        ['CPCM', 'CPCM'],
      ])}</select></label>
      <label title="Total charge, from the drawing">Charge <input data-k="charge" type="number" step="1" /></label>
      <label title="Spin multiplicity 2S+1, from the drawing (radical dots); check it for transition metals">Multiplicity <input data-k="multiplicity" type="number" min="1" step="1" /></label>
      <label>Cores <input data-k="cores" type="number" min="1" max="256" step="1" /></label>
      <label title="Total memory for the job">Memory (GB) <input data-k="memoryGB" type="number" min="1" max="4096" step="1" /></label>
      <label class="qc-wide">Title <input data-k="title" type="text" spellcheck="false" /></label>
      <label class="qc-wide" title="Written into the route line (Gaussian) or the ! line (ORCA) as typed, e.g. TightOpt, Int=UltraFine, def2/J RIJCOSX">More keywords <input data-k="extra" type="text" spellcheck="false" placeholder="e.g. TightOpt" /></label>
    </div>
    <p class="qc-warn" hidden></p>
    <textarea class="qc-preview mono" spellcheck="false" aria-label="Input file (can be edited before saving)" rows="9"></textarea>
    <div class="qc-actions">
      <button type="button" class="qc-save primary" title="Save the input file shown above">Save input</button>
      <button type="button" class="qc-copy" title="Copy the input file shown above">Copy</button>
      <button type="button" class="qc-xyz" title="Save the 3D coordinates as XYZ (Å)">XYZ</button>
      <button type="button" class="qc-mol" title="Save the 3D structure as Molfile (with bonds)">MOL 3D</button>
      <button type="button" data-cmd="open" title="Open a Gaussian (.log, .out) or ORCA (.out) output file: energies, final structure, IR/Raman spectrum, NMR shieldings">Open output…</button>
    </div>
    <p class="note qc-note">Computed in this browser; nothing leaves this device. The force-field geometry is a starting point for the optimisation.</p>`;
  host.appendChild(el);

  const q = <T extends Element>(s: string) => el.querySelector(s) as T;
  const viewer = createViewer(q<HTMLCanvasElement>('.qc-view'), { onMoved: (e) => moved(e.moved, e.before, e.atom) });
  const preview = q<HTMLTextAreaElement>('.qc-preview');
  const info = q<HTMLDivElement>('.qc-info');
  const warn = q<HTMLParagraphElement>('.qc-warn');
  const busy = q<HTMLDivElement>('.qc-busy');
  const stale = q<HTMLDivElement>('.qc-stale');
  const conf = q<HTMLSelectElement>('.qc-conf');
  conf.value = String(prefs.conformers);
  if (!conf.value) conf.value = '10';

  let geom: Geometry3D | null = null;
  let builtKey = '';
  let seed = 1;
  let settings: QcSettings = { ...DEFAULT_SETTINGS, ...prefs };
  let run = 0;
  /** Lines about the build, shown above the editing state. */
  let buildInfo = '';

  // Editing by hand: atoms moved since the build (held when relaxing) and undo/redo snapshots.
  interface Snapshot {
    atoms: Atom3D[];
    held: number[];
    method: Geometry3D['method'];
    energy: number;
    centres: string[];
    state: string;
  }
  let held = new Set<number>();
  let editState = '';
  let undoStack: Snapshot[] = [];
  let redoStack: Snapshot[] = [];
  const moveBtn = q<HTMLButtonElement>('.qc-move');
  const undoBtn = q<HTMLButtonElement>('.qc-undo');
  const redoBtn = q<HTMLButtonElement>('.qc-redo');
  const relaxBtn = q<HTMLButtonElement>('.qc-relax');
  const holdBox = q<HTMLInputElement>('.qc-hold');
  const hint = q<HTMLSpanElement>('.qc-hint');

  const snapshot = (): Snapshot => ({
    atoms: geom!.atoms.map((a) => ({ ...a })),
    held: [...held],
    method: geom!.method,
    energy: geom!.energy,
    centres: [...geom!.centres],
    state: editState,
  });
  function restore(s: Snapshot): void {
    geom = { ...geom!, atoms: s.atoms.map((a) => ({ ...a })), method: s.method, energy: s.energy, centres: [...s.centres] };
    held = new Set(s.held);
    editState = s.state;
    viewer.update(geom);
    viewer.setHeld(held);
    showInfo();
    writeOut();
  }
  function markButtons(): void {
    undoBtn.disabled = !undoStack.length;
    redoBtn.disabled = !redoStack.length;
    relaxBtn.disabled = !geom;
    moveBtn.disabled = !geom;
  }
  function resetEditing(): void {
    held = new Set();
    editState = '';
    undoStack = [];
    redoStack = [];
    viewer.setHeld(held);
    markButtons();
  }
  function showInfo(): void {
    info.innerHTML = buildInfo + (editState ? `<br><span class="qc-edit-state">${esc(editState)}</span>` : '');
    markButtons();
  }
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

  /** A drag has moved atoms: remember the state before it, hold the picked atom. */
  function moved(atoms: number[], before: [number, number, number][], picked: number): void {
    if (!geom) return;
    const prev = snapshot();
    atoms.forEach((i, k) => ([prev.atoms[i].x, prev.atoms[i].y, prev.atoms[i].z] = before[k]));
    undoStack.push(prev);
    redoStack = [];
    held.add(picked);
    viewer.setHeld(held);
    editState = `${plural(held.size, 'atom')} moved by hand · not relaxed (energy not updated)`;
    showInfo();
    writeOut();
  }

  async function relax(): Promise<void> {
    if (!geom) return;
    const keep = holdBox.checked ? [...held] : [];
    const before = snapshot();
    relaxBtn.disabled = true;
    busy.textContent = 'Relaxing…';
    busy.hidden = false;
    await new Promise((r) => setTimeout(r, 30));
    const my = run;
    const r = await relaxGeometry(geom, keep);
    busy.hidden = true;
    busy.textContent = 'Building 3D structure…';
    // A new build started meanwhile: drop the result.
    if (my !== run || !geom) return;
    undoStack.push(before);
    redoStack = [];
    geom = r.geometry;
    if (!keep.length) held = new Set();
    editState = `Relaxed with ${r.method}${keep.length ? `, ${plural(keep.length, 'moved atom')} held` : ''} · E = ${geom.energy.toFixed(1)} kcal/mol`;
    viewer.update(geom);
    viewer.setHeld(held);
    showInfo();
    writeOut();
  }

  const field = (k: keyof QcSettings) => q<HTMLInputElement | HTMLSelectElement>(`[data-k="${k}"]`);
  function fillForm(): void {
    for (const k of Object.keys(settings) as (keyof QcSettings)[]) {
      const f = field(k);
      if (f) f.value = String(settings[k]);
    }
  }

  function readForm(): void {
    const num = (k: keyof QcSettings, min: number, d: number) => {
      const v = Math.round(Number(field(k).value));
      return Number.isFinite(v) && v >= min ? v : d;
    };
    settings = {
      ...settings,
      program: field('program').value as QcSettings['program'],
      job: field('job').value as QcSettings['job'],
      method: field('method').value,
      basis: field('basis').value,
      dispersion: field('dispersion').value as QcSettings['dispersion'],
      solvent: field('solvent').value,
      solventModel: field('solventModel').value as QcSettings['solventModel'],
      charge: num('charge', -99, 0),
      multiplicity: num('multiplicity', 1, 1),
      cores: num('cores', 1, 1),
      memoryGB: num('memoryGB', 1, 1),
      title: field('title').value,
      extra: field('extra').value,
    };
    const { charge: _c, multiplicity: _m, title: _t, ...rest } = settings;
    Object.assign(prefs, rest, { conformers: Number(conf.value) });
    savePrefs(prefs);
  }

  /**
   * The structure the window works on, or a message why there is none. Only the selection is
   * computed; without one, only a drawing that holds a single structure (building 3D for several
   * molecules takes seconds). Ion pairs and the like: select all their pieces.
   */
  function target(): { mol: Molecule; scope: string } | string {
    const t = editor.massSpectrumTarget();
    if (!t) return 'Draw or select a structure.';
    if (t.scope === 'fragment') return 'The selection cuts bonds: select whole structures.';
    // Everything selected counts as a selection (the editor reports it as the whole drawing).
    const allSelected = t.scope === 'drawing' && [...editor.mol.atoms.keys()].every((id) => editor.selection.has(id));
    if (t.structures > 1 && t.scope === 'drawing' && !allSelected)
      return `${t.structures} structures are drawn: select the one to compute (for an ion pair or a complex with its counter-ion, select all its parts).`;
    return { mol: t.mol, scope: allSelected ? 'selection' : { selection: 'selection', drawing: 'whole drawing', fragment: '' }[t.scope] };
  }

  const keyOf = (m: Molecule) => toMolfileV3000(m) + `|${conf.value}|${seed}`;

  function writeOut(): void {
    readForm();
    if (!geom) {
      preview.value = '';
      warn.hidden = true;
      return;
    }
    preview.value = settings.program === 'gaussian' ? toGaussian(geom, settings) : toOrca(geom, settings);
    const w = checkSettings(geom, settings);
    warn.hidden = !w.length;
    warn.textContent = w.join(' ');
    const method = METHODS.find((m) => m.id === settings.method);
    field('basis').disabled = !!method?.composite;
    field('dispersion').disabled = !!method?.ownDispersion;
    field('solventModel').disabled = !settings.solvent;
  }

  async function build(): Promise<void> {
    const t = target();
    const my = ++run;
    stale.hidden = true;
    resetEditing();
    if (typeof t === 'string') {
      geom = null;
      builtKey = '';
      q<HTMLSpanElement>('.ms-scope').textContent = '';
      buildInfo = `<span class="note">${esc(t)}</span>`;
      showInfo();
      viewer.show(null);
      writeOut();
      return;
    }
    q<HTMLSpanElement>('.ms-scope').textContent = `· ${t.scope}`;
    const key = keyOf(t.mol);
    busy.hidden = false;
    // Let the "Building…" note paint before the work starts.
    await new Promise((r) => setTimeout(r, 30));
    const g = await generate3D(t.mol, { conformers: Number(conf.value), seed });
    if (my !== run) return;
    busy.hidden = true;
    builtKey = key;
    if (typeof g === 'string') {
      geom = null;
      buildInfo = `<span class="ms-error">${esc(g)}</span>`;
      showInfo();
      viewer.show(null);
      writeOut();
      return;
    }
    geom = g;
    const cs = chargeAndSpin(t.mol);
    settings.charge = cs.charge;
    settings.multiplicity = cs.multiplicity;
    if (!field('title').value || field('title').dataset.auto === '1') {
      settings.title = 'structure';
      field('title').dataset.auto = '1';
    }
    fillForm();
    const tried = g.method === 'MMFF94s' ? `${g.tried} conformer${g.tried === 1 ? '' : 's'}` : `${g.tried} start geometr${g.tried === 1 ? 'y' : 'ies'}`;
    const lines = [
      `<b>${g.atoms.length} atoms</b> · ${g.method} pre-optimised (lowest of ${tried}) · E = ${g.energy.toFixed(1)} kcal/mol`,
      ...(g.centres.length ? [`Metal geometry: ${esc(g.centres.join(', '))}`] : []),
      ...[...g.notes, ...cs.notes].map((n) => `<span class="note">${esc(n)}</span>`),
    ];
    buildInfo = lines.join('<br>');
    showInfo();
    viewer.show(g);
    writeOut();
  }

  function refresh(): void {
    if (el.hidden) return;
    const t = target();
    const key = typeof t === 'string' ? '' : keyOf(t.mol);
    // Building takes a moment: only on request once the window shows a structure.
    if (key !== builtKey) {
      if (!builtKey || typeof t === 'string') void build();
      else stale.hidden = false;
    }
  }

  function open(): void {
    el.hidden = false;
    fillForm();
    void build();
  }

  q<HTMLButtonElement>('.ms-close').addEventListener('click', () => (el.hidden = true));
  q<HTMLButtonElement>('.qc-update').addEventListener('click', () => void build());
  q<HTMLButtonElement>('.qc-again').addEventListener('click', () => {
    seed++;
    void build();
  });
  conf.addEventListener('change', () => {
    readForm();
    void build();
  });
  el.querySelector('.qc-form')!.addEventListener('input', (e) => {
    if ((e.target as HTMLElement).dataset.k === 'title') field('title').dataset.auto = '0';
    writeOut();
  });
  el.querySelector('.qc-form')!.addEventListener('change', writeOut);
  const ext = () => (settings.program === 'gaussian' ? 'gjf' : 'inp');
  q<HTMLButtonElement>('.qc-save').addEventListener('click', () => {
    if (geom) download(`${baseName(settings.title)}.${ext()}`, preview.value, 'text/plain');
  });
  q<HTMLButtonElement>('.qc-copy').addEventListener('click', () => {
    if (geom) void navigator.clipboard?.writeText(preview.value);
  });
  q<HTMLButtonElement>('.qc-xyz').addEventListener('click', () => {
    if (geom) download(`${baseName(settings.title)}.xyz`, toXyz(geom, `${settings.title} (CSZ, ${geom.method})`), 'text/plain');
  });
  q<HTMLButtonElement>('.qc-mol').addEventListener('click', () => {
    if (geom) download(`${baseName(settings.title)}.mol`, toMolfile3D(geom, settings.title), 'chemical/x-mdl-molfile');
  });
  window.addEventListener('resize', () => !el.hidden && viewer.resize());

  moveBtn.addEventListener('click', () => {
    const on = moveBtn.getAttribute('aria-pressed') !== 'true';
    moveBtn.setAttribute('aria-pressed', String(on));
    moveBtn.classList.toggle('active', on);
    viewer.setMoveMode(on);
    hint.textContent = on ? 'Drag an atom to move it · turn the view for depth' : 'Drag turns · wheel zooms';
  });
  const undo = () => {
    const s = undoStack.pop();
    if (!s || !geom) return;
    redoStack.push(snapshot());
    restore(s);
  };
  const redo = () => {
    const s = redoStack.pop();
    if (!s || !geom) return;
    undoStack.push(snapshot());
    restore(s);
  };
  undoBtn.addEventListener('click', undo);
  redoBtn.addEventListener('click', redo);
  relaxBtn.addEventListener('click', () => void relax());
  // Ctrl+Z / Ctrl+Y in the window undo the moves here, not the drawing (text fields keep theirs).
  el.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || (e.target as HTMLElement).closest('input, select, textarea')) return;
    const k = e.key.toLowerCase();
    const isUndo = k === 'z' && !e.shiftKey;
    const isRedo = k === 'y' || (k === 'z' && e.shiftKey);
    if (!isUndo && !isRedo) return;
    e.preventDefault();
    e.stopPropagation();
    if (isUndo) undo();
    else redo();
  });

  return {
    toggle: () => (el.hidden ? open() : (el.hidden = true)),
    open,
    refresh,
  };
}
