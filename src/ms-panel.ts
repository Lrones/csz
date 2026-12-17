import { makeDraggable } from './editor/draggable';
import type { Editor } from './editor/editor';
import { fragmentsOf, MAX_CUTS, type Fragment } from './chem/fragments';
import { formula } from './model/chemistry';
import { element } from './model/elements';
import {
  adductLabel,
  adductsFor,
  compositionOf,
  ionFormula,
  isotopePattern,
  makeIon,
  monoisotopicMz,
  prettyIsotopeLabel,
  simulate,
  type Adduct,
  type Ion,
  type Peak,
  type Spectrum,
  type Stick,
} from './chem/mass-spectrum';

/**
 * Floating panel with the simulated high-resolution mass spectrum of the selected structure
 * (or the whole drawing): polarity, ion type, resolving power, profile and centroid plot, m/z
 * list. Fragments (Leon 2026-12-17): bonds marked in the drawing as cleavage sites give
 * fragments, listed in the same table with an ion type per row and a switch to simulate them in
 * the spectrum (at an arbitrary, uniform height: there are no intensities).
 * Everything is computed in the browser; nothing is sent anywhere.
 */

const PREF_KEY = 'csz.ms';
const RESOLUTIONS: [number, string][] = [
  [5000, '5 000 (quadrupole-TOF, low)'],
  [10000, '10 000'],
  [30000, '30 000 (TOF)'],
  [60000, '60 000'],
  [120000, '120 000 (Orbitrap)'],
  [240000, '240 000'],
  [500000, '500 000'],
  [1000000, '1 000 000 (FT-ICR)'],
  [Infinity, '∞ isotopic fine structure'],
];

type Mode = '+' | '-';
/** Which ion-type preference applies: neutral species, drawn ion, selected fragment. */
type Kind = 'n' | 'c' | 'f';

interface Prefs {
  mode: Mode;
  /** Ion type per kind and mode, e.g. "n+" → "M+H". */
  ion: Record<string, string>;
  /** Default ion type of neutral fragment rows per mode. */
  fragIon: Record<Mode, string>;
  hShift: boolean;
  resolution: number;
}

const DEFAULT_ION: Record<string, string> = { 'n+': 'M+H', 'n-': 'M-H', 'c+': 'M', 'c-': 'M', 'f+': 'F+', 'f-': 'F-' };

function loadPrefs(): Prefs {
  const def: Prefs = { mode: '+', ion: { ...DEFAULT_ION }, fragIon: { '+': 'F+', '-': 'F-' }, hShift: false, resolution: 60000 };
  try {
    const p = JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}');
    return {
      mode: p.mode === '-' ? '-' : '+',
      ion: { ...def.ion, ...(p.ion && typeof p.ion === 'object' ? p.ion : {}) },
      fragIon: { ...def.fragIon, ...(p.fragIon && typeof p.fragIon === 'object' ? p.fragIon : {}) },
      hShift: p.hShift === true,
      resolution: p.resolution === null ? Infinity : typeof p.resolution === 'number' ? p.resolution : def.resolution,
    };
  } catch {
    return def;
  }
}

function savePrefs(p: Prefs): void {
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify({ ...p, resolution: Number.isFinite(p.resolution) ? p.resolution : null }));
  } catch {
    /* storage may be blocked */
  }
}

/** Height of a simulated fragment's most abundant isotopologue, relative to the parent ion's. */
const FRAGMENT_HEIGHT = 0.5;

const zOf = (a: Adduct, charge: number) => a.k * charge + a.dz;

/** Ion types offered in a polarity mode; all of them when none fits (an ion of the other sign). */
function adductsInMode(charge: number, fragment: boolean, mode: Mode): Adduct[] {
  const all = adductsFor(charge, fragment);
  const s = mode === '+' ? 1 : -1;
  const fit = all.filter((a) => Math.sign(zOf(a, charge)) === s);
  return fit.length ? fit : all;
}

/** Ion types for a fragment row: one molecule, singly charged, the fragment ion itself first. */
function fragmentAdducts(charge: number, mode: Mode): Adduct[] {
  const s = mode === '+' ? 1 : -1;
  return adductsFor(charge, true).filter((a) => a.k === 1 && a.id !== 'M.+' && a.id !== 'M.-' && zOf(a, charge) === s);
}

/** "[M+H]+" → "[F+H]+" for fragment rows. */
const fragmentLabel = (a: Adduct, charge: number) => adductLabel(a, charge).replace(/^\[M/, '[F');

interface FragmentRow {
  key: string;
  fragment: Fragment;
  options: Adduct[];
  adduct: Adduct | null;
  ion: Ion | null;
  mz: number;
  on: boolean;
  error?: string;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** C9H9O4+ → HTML with sub- and superscripts. */
function formulaHtml(f: string): string {
  return esc(f)
    .replace(/\^(\d+)/g, '<sup>$1</sup>')
    .replace(/([A-Za-z])(\d+)/g, '$1<sub>$2</sub>')
    .replace(/(\d*[+−])$/, '<sup>$1</sup>');
}

/** "[M+NH4]2+" → HTML. */
function ionLabelHtml(label: string): string {
  const m = /^(\[.*\])(\d*[+−]•?)$/.exec(label);
  const body = esc(m ? m[1] : label).replace(/([A-Za-z])(\d+)/g, '$1<sub>$2</sub>');
  return m ? `${body}<sup>${m[2]}</sup>` : body;
}


export interface MassSpectrumPanel {
  toggle: () => void;
  refresh: () => void;
  /** Opens the window and starts marking cleavage sites. */
  fragments: () => void;
}

export function initMassSpectrumPanel(editor: Editor, host: HTMLElement): MassSpectrumPanel {
  const prefs = loadPrefs();
  const el = document.createElement('div');
  el.className = 'ms-panel';
  el.id = 'ms-panel';
  el.hidden = true;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Mass spectrum simulation');
  // Movable by its grip (the plot itself reacts to the pointer).
  makeDraggable(el, { gripOnly: true, window: true });
  el.innerHTML = `
    <div class="ms-head">
      <b>HRMS simulation</b>
      <span class="ms-scope"></span>
      <button type="button" class="ms-close" title="Close" aria-label="Close">×</button>
    </div>
    <div class="ms-controls">
      <label title="Polarity: positive or negative ions, for the structure and its fragments">Mode <select class="ms-mode"><option value="+">+ (positive)</option><option value="-">− (negative)</option></select></label>
      <label>Ion <select class="ms-adduct" title="Ion type: adduct or the drawn ion"></select></label>
      <label title="Resolving power R = m/Δm (FWHM), taken as constant across the pattern">R <select class="ms-res">${RESOLUTIONS.map(
        ([r, t]) => `<option value="${Number.isFinite(r) ? r : 'inf'}">${t}</option>`,
      ).join('')}</select></label>
    </div>
    <div class="ms-summary"></div>
    <div class="ms-plot-wrap"><svg class="ms-plot" aria-label="Simulated mass spectrum"></svg></div>
    <div class="ms-tools">
      <button type="button" class="ms-full" title="Show the whole spectrum">Whole spectrum</button>
      <span class="ms-hint">Click a peak to zoom in · wheel zooms</span>
      <button type="button" class="ms-copy" title="Copy the peak and fragment lists as a table (tab separated)">Copy list</button>
    </div>
    <div class="ms-tools ms-frag-tools">
      <button type="button" class="ms-mark" aria-pressed="false" title="Fragments: click bonds in the drawing to mark or unmark them as possible cleavage sites; click this button again (or Esc) to finish">Mark bonds</button>
      <button type="button" class="ms-clear" title="Remove all cleavage marks">Clear</button>
      <label title="Also list each fragment with one hydrogen more and one less at a cleavage site (H transfer, e.g. McLafferty rearrangement)"><input type="checkbox" class="ms-hshift" /> ±H</label>
      <span class="ms-frag-summary ms-hint"></span>
    </div>
    <div class="ms-table-wrap"><table class="ms-table">
      <thead><tr class="ms-peak-head"></tr></thead>
      <tbody class="ms-peaks"></tbody>
      <tbody class="ms-frags"></tbody>
    </table></div>
    <p class="ms-note note"></p>`;
  host.appendChild(el);

  const q = <T extends Element>(s: string) => el.querySelector(s) as T;
  const modeSel = q<HTMLSelectElement>('.ms-mode');
  const adductSel = q<HTMLSelectElement>('.ms-adduct');
  const resSel = q<HTMLSelectElement>('.ms-res');
  const svg = q<SVGSVGElement>('.ms-plot');
  const peakHead = q<HTMLTableRowElement>('.ms-peak-head');
  const peakBody = q<HTMLTableSectionElement>('.ms-peaks');
  const fragBody = q<HTMLTableSectionElement>('.ms-frags');
  const summary = q<HTMLDivElement>('.ms-summary');
  const fragSummary = q<HTMLSpanElement>('.ms-frag-summary');
  const note = q<HTMLParagraphElement>('.ms-note');
  const markBtn = q<HTMLButtonElement>('.ms-mark');
  const hShiftBox = q<HTMLInputElement>('.ms-hshift');
  modeSel.value = prefs.mode;
  hShiftBox.checked = prefs.hShift;
  resSel.value = Number.isFinite(prefs.resolution) ? String(prefs.resolution) : 'inf';
  if (!resSel.value) resSel.value = '60000';

  let ion: Ion | null = null;
  let parentSticks: Stick[] = [];
  let parentKey = '';
  let spec: Spectrum = { profile: [], peaks: [], stickScale: 0 };
  let charge = 0;
  let lastCharge = 0;
  let kind: Kind = 'n';
  let view: [number, number] | null = null; // zoomed m/z range, null = whole spectrum
  let lastKey = '';
  /** Fragment rows of the marked bonds; `species` k ≥ 1 of the spectrum = rows[k − 1] shown. */
  let fragRows: FragmentRow[] = [];
  let shown: FragmentRow[] = [];
  /** Choices per fragment row (in spectrum, ion type), kept while marks change. */
  const fragState = new Map<string, { on: boolean; adduct?: string }>();
  const fragPatterns = new Map<string, Stick[]>();

  const mode = (): Mode => (modeSel.value === '-' ? '-' : '+');
  const resolution = () => (resSel.value === 'inf' ? Infinity : Number(resSel.value));
  const digits = () => (Number.isFinite(resolution()) ? 4 : 5);

  function fullRange(): [number, number] {
    const list0 = spec.peaks.filter((p) => p.rel >= 0.5);
    const list = list0.length ? list0 : spec.peaks;
    if (!list.length) return [0, 1];
    const lo = list[0].mz;
    const hi = list[list.length - 1].mz;
    const pad = Math.max(0.6 / Math.abs(ion?.z || 1), (hi - lo) * 0.08);
    return [lo - pad, hi + pad];
  }

  // ---------------------------------------------------------------- fragments

  function setMarking(on: boolean): void {
    editor.bondPicker = on
      ? (id) => {
          if (editor.cutMarks.has(id)) editor.cutMarks.delete(id);
          else if (editor.cutMarks.size >= MAX_CUTS) {
            fragSummary.textContent = `At most ${MAX_CUTS} cleavage sites (${2 ** MAX_CUTS} combinations).`;
            return;
          } else editor.cutMarks.add(id);
          editor.renderView();
          refresh();
        }
      : null;
    markBtn.classList.toggle('active', on);
    markBtn.setAttribute('aria-pressed', String(on));
    markBtn.textContent = on ? 'Done marking' : 'Mark bonds';
  }

  function computeFragments(): void {
    for (const id of [...editor.cutMarks]) if (!editor.mol.bonds.has(id)) editor.cutMarks.delete(id);
    const res = fragmentsOf(editor.mol, editor.cutMarks, { hShift: hShiftBox.checked });
    const m = mode();
    fragRows = res.fragments
      // The intact structure is the parent ion already.
      .filter((f) => !(f.intact && !f.hShift))
      .map((f) => {
        const key = `${f.formula}|${f.hShift}`;
        const st = fragState.get(key) ?? { on: false };
        const options = fragmentAdducts(f.charge, m);
        const want = st.adduct ?? (f.charge ? 'M' : prefs.fragIon[m]);
        const adduct = options.find((a) => a.id === want) ?? options[0] ?? null;
        const row: FragmentRow = { key, fragment: f, options, adduct, ion: null, mz: 0, on: st.on && !!adduct };
        if (!adduct) {
          row.error = `no ${m === '+' ? 'positive' : 'negative'} ion`;
          return row;
        }
        const made = makeIon(f.composition, f.charge, adduct);
        if (typeof made === 'string') row.error = made;
        else (row.ion = made), (row.mz = monoisotopicMz(made));
        if (!row.ion) row.on = false;
        return row;
      });
    fragRows.sort((a, b) => b.mz - a.mz);
    if (!res.cuts.length) {
      fragSummary.textContent = editor.mol.bonds.size ? 'Fragments: mark the bonds that may break.' : '';
    } else {
      const n = res.cuts.length;
      fragSummary.textContent = `${n} site${n === 1 ? '' : 's'} · ${res.combinations} combinations · ${fragRows.length} fragments`;
    }
  }

  function fragmentSticks(r: FragmentRow): Stick[] {
    const ionKey = `${ionFormula(r.ion!.composition, r.ion!.z)}`;
    let st = fragPatterns.get(ionKey);
    if (!st) {
      st = isotopePattern(r.ion!, { minRelative: 1e-4, maxPeaks: 2000 });
      if (fragPatterns.size > 400) fragPatterns.clear();
      fragPatterns.set(ionKey, st);
    }
    return st;
  }

  // ---------------------------------------------------------------- refresh

  function clearAll(message: string): void {
    lastKey = '';
    ion = null;
    parentSticks = [];
    parentKey = '';
    spec = { profile: [], peaks: [], stickScale: 0 };
    shown = [];
    q<HTMLSpanElement>('.ms-scope').textContent = '';
    summary.innerHTML = message;
    note.textContent = '';
    drawPlot();
    fillTable();
  }

  function refresh(): void {
    if (el.hidden) return;
    const target = editor.massSpectrumTarget();
    if (!target) {
      fragRows = [];
      fragSummary.textContent = '';
      clearAll('<span class="note">Draw or select a structure.</span>');
      return;
    }
    const f = formula(target.mol);
    charge = f.charge;
    // A drawn ion switches the mode to its own sign.
    if (charge && Math.sign(charge) !== Math.sign(lastCharge)) {
      const m: Mode = charge > 0 ? '+' : '-';
      if (m !== modeSel.value) {
        modeSel.value = m;
        fragState.forEach((s) => delete s.adduct);
      }
    }
    lastCharge = charge;
    const fragmentScope = target.scope === 'fragment';
    kind = charge ? 'c' : fragmentScope ? 'f' : 'n';
    const m = mode();
    const options = adductsInMode(charge, fragmentScope, m);
    const want = prefs.ion[kind + m] ?? DEFAULT_ION[kind + m];
    const optKey = options.map((a) => a.id).join() + charge;
    if (adductSel.dataset.key !== optKey) {
      adductSel.innerHTML = options
        .map((a) => `<option value="${a.id}">${esc(adductLabel(a, charge))}${a.id === 'M' ? ' (as drawn)' : a.fragmentOnly ? ' (fragment ion)' : ''}</option>`)
        .join('');
      adductSel.dataset.key = optKey;
    }
    adductSel.value = options.some((a) => a.id === want) ? want : options[0].id;
    const adduct = options.find((a) => a.id === adductSel.value)!;
    const made = makeIon(compositionOf(f.parts), charge, adduct);
    const scopeText = { fragment: 'selected fragment', selection: 'selection', drawing: 'whole drawing' }[target.scope];
    q<HTMLSpanElement>('.ms-scope').textContent = `· ${scopeText}`;

    computeFragments();
    const notes: string[] = [];
    if (target.scope === 'fragment') notes.push('Fragment as selected: its atoms keep the hydrogens they have in the whole structure; cut bonds add none.');
    if (target.structures > 1) notes.push(`${target.structures} separate structures are counted as one species: select one structure to simulate it alone.`);
    const pseudo = [...target.mol.atoms.values()].filter((a) => !a.abbr && !element(a.el));
    if (pseudo.length) notes.push(`Labels without a mass are ignored: ${[...new Set(pseudo.map((a) => a.el))].join(', ')}.`);
    if (fragRows.length)
      notes.push(
        `Fragments: monoisotopic m/z, electron mass included; they keep the hydrogens their atoms have in the structure. In the spectrum each fragment is drawn at ${Math.round(FRAGMENT_HEIGHT * 100)} % of the parent ion: the height is arbitrary, there are no intensities. The marks are not saved with the drawing.`,
      );
    notes.push('Computed locally from natural isotope abundances (NIST); nothing leaves this device.');
    note.textContent = notes.join(' ');
    if (typeof made === 'string') {
      clearAll(`<span class="ms-error">${esc(made)}</span>`);
      q<HTMLSpanElement>('.ms-scope').textContent = `· ${scopeText}`;
      fillFragments();
      return;
    }
    shown = fragRows.filter((r) => r.on && r.ion);
    const pKey = `${ionFormula(made.composition, made.z)}|${adduct.id}`;
    const key = `${pKey}|${resSel.value}|${shown.map((r) => `${r.key}:${r.adduct?.id}`).join(';')}`;
    if (key === lastKey) {
      fillFragments();
      return;
    }
    const sameSpecies = lastKey.split('|').slice(0, 2).join('|') === pKey && lastKey.split('|').slice(3).join('|') === key.split('|').slice(3).join('|');
    lastKey = key;
    ion = made;
    if (pKey !== parentKey) {
      parentSticks = isotopePattern(ion);
      parentKey = pKey;
    }
    if (!sameSpecies) view = null;
    // Each species scaled to its own most abundant isotopologue; fragments at a fixed fraction.
    const scaled = (list: Stick[], height: number, species: number) => {
      const top = list.reduce((a, s) => Math.max(a, s.p), 0) || 1;
      return list.map((s) => ({ ...s, p: (s.p / top) * height, species }));
    };
    const sticks = scaled(parentSticks, 1, 0);
    shown.forEach((r, i) => sticks.push(...scaled(fragmentSticks(r), FRAGMENT_HEIGHT, i + 1)));
    sticks.sort((a, b) => a.mz - b.mz);
    spec = simulate(sticks, resolution());
    const mono = monoisotopicMz(ion);
    const top = spec.peaks.filter((p) => !p.species).reduce<Peak | null>((a, b) => (!a || b.rel > a.rel ? b : a), null);
    const avg = parentSticks.reduce((s, x) => s + x.mz * x.p, 0) / parentSticks.reduce((s, x) => s + x.p, 0);
    summary.innerHTML = `
      <div><span class="ms-ion">${ionLabelHtml(ion.label)}</span> ${formulaHtml(ionFormula(ion.composition, ion.z))}</div>
      <dl>
        <dt title="Most abundant isotope of every element, electron mass included">Monoisotopic m/z</dt><dd>${mono.toFixed(5)}</dd>
        <dt>Most intense peak</dt><dd>${top ? top.mz.toFixed(digits()) : '–'}</dd>
        <dt title="Abundance-weighted mean over all isotopologues">Average m/z</dt><dd>${avg.toFixed(4)}</dd>
      </dl>`;
    drawPlot();
    fillTable();
  }

  // ---------------------------------------------------------------- plot

  const PAD = { l: 30, r: 8, t: 16, b: 22 };

  function niceStep(span: number, n: number): number {
    const raw = span / n;
    const p = 10 ** Math.floor(Math.log10(raw));
    const m = raw / p;
    return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
  }

  function drawPlot(): void {
    const W = Math.max(200, svg.clientWidth || 340);
    const H = Math.max(120, svg.clientHeight || 180);
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    if (!ion || !spec.peaks.length) {
      svg.innerHTML = '';
      return;
    }
    const [x0, x1] = view ?? fullRange();
    const pw = W - PAD.l - PAD.r;
    const ph = H - PAD.t - PAD.b;
    const X = (mz: number) => PAD.l + ((mz - x0) / (x1 - x0)) * pw;
    // Zoomed in, the intensity axis follows the highest visible peak, so small peaks show.
    let yTop = 100;
    if (view) {
      yTop = 0;
      for (const p of spec.peaks) if (p.mz >= x0 && p.mz <= x1) yTop = Math.max(yTop, p.rel);
      for (const [mz, y] of spec.profile) if (mz >= x0 && mz <= x1) yTop = Math.max(yTop, y);
      yTop = yTop > 0 ? Math.min(100, yTop * 1.08) : 100;
    }
    const Y = (rel: number) => PAD.t + ph - (rel / yTop) * ph;
    const parts: string[] = [];
    // Axes and ticks.
    const step = niceStep(x1 - x0, Math.max(2, Math.floor(pw / 70)));
    const dec = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
    for (let t = Math.ceil(x0 / step) * step; t <= x1; t += step) {
      const x = X(t);
      parts.push(`<line class="grid" x1="${x}" x2="${x}" y1="${PAD.t}" y2="${PAD.t + ph}"/><text class="tick" x="${x}" y="${H - 6}" text-anchor="middle">${t.toFixed(dec)}</text>`);
    }
    const yStep = niceStep(yTop, 2);
    const yDec = Math.max(0, -Math.floor(Math.log10(yStep) + 1e-9));
    for (let r = 0; r <= yTop + 1e-9; r += yStep) parts.push(`<text class="tick" x="${PAD.l - 4}" y="${Y(r) + 3}" text-anchor="end">${r.toFixed(yDec)}</text>`);
    parts.push(`<line class="axis" x1="${PAD.l}" x2="${PAD.l + pw}" y1="${Y(0)}" y2="${Y(0)}"/>`);
    parts.push(`<clipPath id="ms-clip"><rect x="${PAD.l}" y="0" width="${pw}" height="${H}"/></clipPath><g clip-path="url(#ms-clip)">`);
    const inView = (mz: number) => mz >= x0 && mz <= x1;
    if (spec.profile.length) {
      let d = '';
      let started = false;
      for (const [mz, y] of spec.profile) {
        if (mz < x0 - (x1 - x0) || mz > x1 + (x1 - x0)) {
          started = false;
          continue;
        }
        d += `${started ? 'L' : 'M'}${X(mz).toFixed(1)},${Y(y).toFixed(1)}`;
        started = true;
      }
      parts.push(`<path class="profile" d="${d}"/>`);
    } else {
      for (const p of spec.peaks) if (inView(p.mz)) parts.push(`<line class="stick${p.species ? ' frag' : ''}" x1="${X(p.mz)}" x2="${X(p.mz)}" y1="${Y(0)}" y2="${Y(p.rel)}"/>`);
    }
    parts.push('</g>');
    // Labels on the larger visible peaks, without overlaps.
    const visible = spec.peaks.filter((p) => inView(p.mz)).sort((a, b) => b.rel - a.rel);
    const taken: [number, number][] = [];
    const dg = view ? digits() : 4;
    for (const p of visible.slice(0, 16)) {
      if (p.rel < yTop * 0.02) break;
      const x = X(p.mz);
      const text = p.mz.toFixed(dg);
      const w = text.length * 5.6;
      if (taken.some(([a, b]) => x + w / 2 > a && x - w / 2 < b)) continue;
      taken.push([x - w / 2, x + w / 2]);
      parts.push(`<text class="peak-label${p.species ? ' frag' : ''}" x="${x}" y="${Math.max(10, Y(p.rel) - 3)}" text-anchor="middle">${text}</text>`);
    }
    svg.innerHTML = parts.join('');
  }

  // ---------------------------------------------------------------- tables

  let peakRows: Peak[] = [];

  const speciesHtml = (k: number | undefined) => {
    if (!k) return ion ? ionLabelHtml(ion.label) : '';
    const r = shown[k - 1];
    return r?.ion ? `${ionLabelHtml(r.ion.label.replace(/^\[M/, '[F'))} ${formulaHtml(r.fragment.formula)}` : '';
  };

  function fillTable(): void {
    const withSpecies = shown.length > 0;
    peakHead.innerHTML = `<th>m/z</th><th>Rel. %</th><th>Isotopes</th>${withSpecies ? '<th>Species</th>' : '<th></th>'}`;
    peakRows = spec.peaks.filter((p) => p.rel >= 0.1).slice(0, 300);
    const dg = digits();
    peakBody.innerHTML = peakRows
      .map(
        (p, i) =>
          `<tr data-i="${i}"${p.species ? ' class="frag"' : ''}><td class="mono">${p.mz.toFixed(dg)}</td><td>${p.rel >= 10 ? p.rel.toFixed(1) : p.rel.toFixed(2)}</td><td>${
            esc(prettyIsotopeLabel(p.label)) || '<span class="note">monoisotopic</span>'
          }${p.merged ? ` <span class="note" title="Isotopologues not resolved at this resolving power">+${p.merged}</span>` : ''}</td><td>${withSpecies ? speciesHtml(p.species) : ''}</td></tr>`,
      )
      .join('');
    fillFragments();
  }

  function fillFragments(): void {
    if (!fragRows.length) {
      fragBody.innerHTML = '';
      return;
    }
    const m = mode();
    const allOn = fragRows.every((r) => r.on || !r.ion);
    const defaults = fragmentAdducts(0, m);
    const head = `<tr class="ms-subhead"><th>Fragment m/z</th><th title="Simulate in the spectrum (arbitrary, uniform height)"><label><input type="checkbox" class="ms-frag-all"${allOn ? ' checked' : ''}/> In spectrum</label></th><th><select class="ms-frag-ion-all" title="Ion type of all neutral fragments">${defaults
      .map((a) => `<option value="${a.id}"${a.id === prefs.fragIon[m] ? ' selected' : ''}>${esc(fragmentLabel(a, 0))}</option>`)
      .join('')}</select></th><th title="Places in the structure that give this formula">Fragment (sites)</th></tr>`;
    fragBody.innerHTML =
      head +
      fragRows
        .map((r, i) => {
          const f = r.fragment;
          const shift = f.hShift ? ` <span class="note">(${f.hShift > 0 ? '+H' : '−H'})</span>` : '';
          const sel = r.options.length
            ? `<select class="ms-frag-ion" title="Ion type of this fragment">${r.options
                .map((a) => `<option value="${a.id}"${a.id === r.adduct?.id ? ' selected' : ''}>${esc(fragmentLabel(a, f.charge))}</option>`)
                .join('')}</select>`
            : '';
          return `<tr data-f="${i}" class="frag-row"><td class="mono">${r.ion ? r.mz.toFixed(4) : '–'}</td><td><input type="checkbox" class="ms-frag-on"${r.on ? ' checked' : ''}${r.ion ? '' : ' disabled'} aria-label="Show in spectrum"/></td><td>${sel}${
            r.error ? ` <span class="note">${esc(r.error)}</span>` : ''
          }</td><td>${formulaHtml(f.formula)}${shift} <span class="note">(${f.places.length})</span></td></tr>`;
        })
        .join('');
  }

  function markFragment(r: FragmentRow | undefined): void {
    editor.setPanelMarks(r ? { atoms: r.fragment.places.flatMap((p) => p.atoms) } : null);
  }

  function zoomTo(mz: number): void {
    const z = Math.abs(ion?.z || 1);
    // Around one nominal mass: wide enough for its whole fine structure.
    const half = Number.isFinite(resolution()) ? Math.max(0.06 / z, (mz / resolution()) * 6) : 0.06 / z;
    view = [mz - half, mz + half];
    drawPlot();
  }

  // ---------------------------------------------------------------- events

  peakBody.addEventListener('click', (e) => {
    const tr = (e.target as HTMLElement).closest('tr');
    const p = tr ? peakRows[Number(tr.dataset.i)] : undefined;
    if (p) zoomTo(p.mz);
  });
  peakBody.addEventListener('pointerover', (e) => {
    const tr = (e.target as HTMLElement).closest('tr');
    const p = tr ? peakRows[Number(tr.dataset.i)] : undefined;
    markFragment(p?.species ? shown[p.species - 1] : undefined);
  });
  peakBody.addEventListener('pointerleave', () => markFragment(undefined));
  fragBody.addEventListener('pointerover', (e) => {
    const tr = (e.target as HTMLElement).closest('tr');
    markFragment(tr?.dataset.f !== undefined ? fragRows[Number(tr.dataset.f)] : undefined);
  });
  fragBody.addEventListener('pointerleave', () => markFragment(undefined));
  fragBody.addEventListener('click', (e) => {
    // A click on the m/z zooms the spectrum to the fragment when it is shown.
    const td = (e.target as HTMLElement).closest('td');
    const tr = td?.closest('tr');
    const r = tr?.dataset.f !== undefined ? fragRows[Number(tr!.dataset.f)] : undefined;
    if (r?.on && r.ion && td === tr!.firstElementChild) zoomTo(r.mz);
  });
  fragBody.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement | HTMLSelectElement;
    if (t.classList.contains('ms-frag-all')) {
      const on = (t as HTMLInputElement).checked;
      for (const r of fragRows) if (r.ion) fragState.set(r.key, { ...fragState.get(r.key), on });
    } else if (t.classList.contains('ms-frag-ion-all')) {
      prefs.fragIon[mode()] = t.value;
      savePrefs(prefs);
      for (const r of fragRows) if (!r.fragment.charge) fragState.set(r.key, { on: fragState.get(r.key)?.on ?? false });
    } else {
      const tr = t.closest('tr');
      const r = tr?.dataset.f !== undefined ? fragRows[Number(tr.dataset.f)] : undefined;
      if (!r) return;
      const st = { on: false, ...fragState.get(r.key) };
      if (t.classList.contains('ms-frag-on')) st.on = (t as HTMLInputElement).checked;
      else if (t.classList.contains('ms-frag-ion')) st.adduct = t.value;
      fragState.set(r.key, st);
    }
    refresh();
  });

  modeSel.addEventListener('change', () => {
    prefs.mode = mode();
    savePrefs(prefs);
    // Per-row ion types belong to one polarity.
    fragState.forEach((s) => delete s.adduct);
    refresh();
  });
  adductSel.addEventListener('change', () => {
    prefs.ion[kind + mode()] = adductSel.value;
    savePrefs(prefs);
    refresh();
  });
  resSel.addEventListener('change', () => {
    prefs.resolution = resolution();
    savePrefs(prefs);
    refresh();
  });
  hShiftBox.addEventListener('change', () => {
    prefs.hShift = hShiftBox.checked;
    savePrefs(prefs);
    refresh();
  });
  markBtn.addEventListener('click', () => setMarking(!editor.bondPicker));
  q<HTMLButtonElement>('.ms-clear').addEventListener('click', () => {
    editor.cutMarks.clear();
    fragState.clear();
    editor.renderView();
    refresh();
  });
  q<HTMLButtonElement>('.ms-close').addEventListener('click', () => toggle(false));
  q<HTMLButtonElement>('.ms-full').addEventListener('click', () => {
    view = null;
    drawPlot();
  });
  q<HTMLButtonElement>('.ms-copy').addEventListener('click', () => {
    if (!ion) return;
    const dg = digits();
    const lines = [`# ${ion.label} ${ionFormula(ion.composition, ion.z)}, R = ${Number.isFinite(resolution()) ? resolution() : '∞'}`, `m/z\tRel. %\tIsotopes${shown.length ? '\tSpecies' : ''}`];
    for (const p of spec.peaks.filter((x) => x.rel >= 0.1)) {
      const sp = !shown.length ? '' : p.species ? `\t${shown[p.species - 1].ion!.label.replace(/^\[M/, '[F')} ${shown[p.species - 1].fragment.formula}` : `\t${ion.label}`;
      lines.push(`${p.mz.toFixed(dg)}\t${p.rel.toFixed(2)}\t${prettyIsotopeLabel(p.label) || 'monoisotopic'}${sp}`);
    }
    if (fragRows.length) {
      lines.push('', `# Fragments (${mode() === '+' ? 'positive' : 'negative'} mode, monoisotopic)`, 'm/z\tIon\tFragment\tSites\tIn spectrum');
      for (const r of fragRows) {
        const f = r.fragment;
        lines.push(
          `${r.ion ? r.mz.toFixed(4) : ''}\t${r.ion ? ionFormula(r.ion.composition, r.ion.z) : (r.error ?? '')}\t${f.formula}${f.hShift ? (f.hShift > 0 ? ' (+H)' : ' (−H)') : ''}\t${f.places.length}\t${r.on ? 'yes' : 'no'}`,
        );
      }
    }
    const btn = q<HTMLButtonElement>('.ms-copy');
    void navigator.clipboard?.writeText(lines.join('\n')).then(
      () => {
        btn.textContent = 'Copied';
        window.setTimeout(() => (btn.textContent = 'Copy list'), 1200);
      },
      () => undefined,
    );
  });

  const plotX = (e: { clientX: number }) => {
    const r = svg.getBoundingClientRect();
    const [x0, x1] = view ?? fullRange();
    return x0 + ((e.clientX - r.left - PAD.l) / (r.width - PAD.l - PAD.r)) * (x1 - x0);
  };
  /** Nearest peak within 4 % of the range, weighted towards larger peaks. */
  function peakAt(e: { clientX: number }): Peak | null {
    if (!spec.peaks.length) return null;
    const mz = plotX(e);
    const [x0, x1] = view ?? fullRange();
    let best: Peak | null = null;
    let bestScore = Infinity;
    for (const p of spec.peaks) {
      const d = Math.abs(p.mz - mz) / (x1 - x0);
      if (d > 0.04) continue;
      const score = d - p.rel / 5000;
      if (score < bestScore) (bestScore = score), (best = p);
    }
    return best;
  }
  svg.addEventListener('click', (e) => {
    const best = peakAt(e);
    if (best) zoomTo(best.mz);
  });
  svg.addEventListener('pointermove', (e) => {
    if (!shown.length) return;
    const p = peakAt(e);
    markFragment(p?.species ? shown[p.species - 1] : undefined);
  });
  svg.addEventListener('pointerleave', () => markFragment(undefined));
  svg.addEventListener(
    'wheel',
    (e) => {
      if (!spec.peaks.length) return;
      e.preventDefault();
      const [x0, x1] = view ?? fullRange();
      const at = plotX(e);
      const f = e.deltaY > 0 ? 1.25 : 0.8;
      const full = fullRange();
      const span = Math.min((x1 - x0) * f, (full[1] - full[0]) * 1.5);
      const t = (at - x0) / (x1 - x0);
      view = [at - t * span, at + (1 - t) * span];
      drawPlot();
    },
    { passive: false },
  );
  new ResizeObserver(() => drawPlot()).observe(svg);

  // Drag the panel by its head (not on narrow screens, where it is a bottom sheet).
  const head = q<HTMLDivElement>('.ms-head');
  head.addEventListener('pointerdown', (e) => {
    if ((e.target as HTMLElement).closest('button') || window.matchMedia('(max-width: 760px)').matches) return;
    const r = el.getBoundingClientRect();
    const hr = host.getBoundingClientRect();
    const dx = e.clientX - r.left;
    const dy = e.clientY - r.top;
    head.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const x = Math.min(Math.max(0, ev.clientX - hr.left - dx), hr.width - 60);
      const y = Math.min(Math.max(0, ev.clientY - hr.top - dy), hr.height - 30);
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
      el.style.right = 'auto';
    };
    const up = () => {
      head.removeEventListener('pointermove', move);
      head.removeEventListener('pointerup', up);
    };
    head.addEventListener('pointermove', move);
    head.addEventListener('pointerup', up);
  });

  // Esc ends marking.
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && editor.bondPicker && !el.hidden) setMarking(false);
  });

  function toggle(force?: boolean): void {
    const show = force ?? el.hidden === true;
    el.hidden = !show;
    document.querySelectorAll('[data-cmd="hrms"]').forEach((b) => b.classList.toggle('active', show));
    if (show) {
      lastKey = '';
      refresh();
    } else {
      setMarking(false);
      editor.cutMarks.clear();
      fragState.clear();
      editor.setPanelMarks(null);
      editor.renderView();
    }
  }

  return {
    toggle: () => toggle(),
    refresh,
    fragments: () => {
      if (el.hidden) toggle(true);
      setMarking(true);
    },
  };
}
