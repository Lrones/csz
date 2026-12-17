import { makeDraggable } from './editor/draggable';
import type { Editor } from './editor/editor';
import { chargeAndSpin, generate3D, type Geometry3D } from './chem/geometry3d';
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
      <span class="ms-hint">Drag turns · wheel zooms</span>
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
  const viewer = createViewer(q<HTMLCanvasElement>('.qc-view'));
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

  /** The structure the window works on, or a message why there is none. */
  function target(): { mol: Molecule; scope: string } | string {
    const t = editor.massSpectrumTarget();
    if (!t) return 'Draw or select a structure.';
    if (t.scope === 'fragment') return 'The selection cuts bonds: select whole structures.';
    if (t.structures > 1 && editor.mol.arrows.size && t.scope === 'drawing') return 'The drawing is a scheme: select the structure to compute.';
    return { mol: t.mol, scope: { selection: 'selection', drawing: 'whole drawing', fragment: '' }[t.scope] };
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
    if (typeof t === 'string') {
      geom = null;
      builtKey = '';
      q<HTMLSpanElement>('.ms-scope').textContent = '';
      info.innerHTML = `<span class="note">${esc(t)}</span>`;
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
      info.innerHTML = `<span class="ms-error">${esc(g)}</span>`;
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
    info.innerHTML = lines.join('<br>');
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

  return {
    toggle: () => (el.hidden ? open() : (el.hidden = true)),
    open,
    refresh,
  };
}
