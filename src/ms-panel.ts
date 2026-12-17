import { makeDraggable } from './editor/draggable';
import type { Editor } from './editor/editor';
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
  type Ion,
  type Peak,
  type Spectrum,
  type Stick,
} from './chem/mass-spectrum';

/**
 * Floating panel with the simulated high-resolution mass spectrum of the selected structure
 * (or the whole drawing): ion type, resolving power, profile and centroid plot, m/z list.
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

interface Prefs {
  adduct: string;
  /** Adduct used for charged species (the drawn ion by default). */
  adductCharged: string;
  /** Adduct used for fragments (the fragment cation by default). */
  adductFragment: string;
  resolution: number;
}

function loadPrefs(): Prefs {
  const def: Prefs = { adduct: 'M+H', adductCharged: 'M', adductFragment: 'F+', resolution: 60000 };
  try {
    const p = JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}');
    return { ...def, ...p, resolution: p.resolution === null ? Infinity : (p.resolution ?? def.resolution) };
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

export function initMassSpectrumPanel(editor: Editor, host: HTMLElement): { toggle: () => void; refresh: () => void } {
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
      <label>Ion <select class="ms-adduct" title="Ion type: adduct or the drawn ion"></select></label>
      <label title="Resolving power R = m/Δm (FWHM), taken as constant across the pattern">R <select class="ms-res">${RESOLUTIONS.map(
        ([r, t]) => `<option value="${Number.isFinite(r) ? r : 'inf'}">${t}</option>`,
      ).join('')}</select></label>
    </div>
    <div class="ms-summary"></div>
    <div class="ms-plot-wrap"><svg class="ms-plot" aria-label="Simulated mass spectrum"></svg></div>
    <div class="ms-tools">
      <button type="button" class="ms-full" title="Show the whole isotope pattern">Whole pattern</button>
      <span class="ms-hint">Click a peak to zoom in · wheel zooms</span>
      <button type="button" data-cmd="fragments" title="Fragments: mark bonds that may break and get the m/z of every fragment">Fragments</button>
      <button type="button" class="ms-copy" title="Copy the peak list as a table (tab separated)">Copy list</button>
    </div>
    <div class="ms-table-wrap"><table class="ms-table"><thead><tr><th>m/z</th><th>Rel. %</th><th>Isotopes</th></tr></thead><tbody></tbody></table></div>
    <p class="ms-note note"></p>`;
  host.appendChild(el);

  const q = <T extends Element>(s: string) => el.querySelector(s) as T;
  const adductSel = q<HTMLSelectElement>('.ms-adduct');
  const resSel = q<HTMLSelectElement>('.ms-res');
  const svg = q<SVGSVGElement>('.ms-plot');
  const tbody = q<HTMLTableSectionElement>('tbody');
  const summary = q<HTMLDivElement>('.ms-summary');
  const note = q<HTMLParagraphElement>('.ms-note');
  resSel.value = Number.isFinite(prefs.resolution) ? String(prefs.resolution) : 'inf';
  if (!resSel.value) resSel.value = '60000';

  let ion: Ion | null = null;
  let sticks: Stick[] = [];
  let spec: Spectrum = { profile: [], peaks: [], stickScale: 0 };
  let charge = 0;
  let view: [number, number] | null = null; // zoomed m/z range, null = whole pattern
  let lastKey = '';
  let lastScope = '';

  const resolution = () => (resSel.value === 'inf' ? Infinity : Number(resSel.value));

  function fullRange(): [number, number] {
    const shown = spec.peaks.filter((p) => p.rel >= 0.5);
    const list = shown.length ? shown : spec.peaks;
    if (!list.length) return [0, 1];
    const lo = list[0].mz;
    const hi = list[list.length - 1].mz;
    const pad = Math.max(0.6 / Math.abs(ion?.z || 1), (hi - lo) * 0.08);
    return [lo - pad, hi + pad];
  }

  function refresh(): void {
    if (el.hidden) return;
    const target = editor.massSpectrumTarget();
    if (!target) {
      lastKey = '';
      ion = null;
      sticks = [];
      spec = { profile: [], peaks: [], stickScale: 0 };
      q<HTMLSpanElement>('.ms-scope').textContent = '';
      summary.innerHTML = '<span class="note">Draw or select a structure.</span>';
      note.textContent = '';
      drawPlot();
      fillTable();
      return;
    }
    const f = formula(target.mol);
    charge = f.charge;
    // Adduct list for neutral or charged species.
    const fragment = target.scope === 'fragment';
    lastScope = target.scope;
    const options = adductsFor(charge, fragment);
    const want = charge ? prefs.adductCharged : fragment ? prefs.adductFragment : prefs.adduct;
    const optKey = options.map((a) => a.id).join();
    if (adductSel.dataset.key !== optKey) {
      adductSel.innerHTML = options
        .map((a) => `<option value="${a.id}">${esc(adductLabel(a, charge))}${a.id === 'M' ? ' (as drawn)' : a.fragmentOnly ? ' (fragment ion)' : ''}</option>`)
        .join('');
      adductSel.dataset.key = optKey;
    }
    adductSel.value = options.some((a) => a.id === want) ? want : options[0].id;
    const adduct = options.find((a) => a.id === adductSel.value)!;
    const made = makeIon(compositionOf(f.parts), charge, adduct);
    const key = `${f.formula}|${adduct.id}|${resSel.value}`;
    const scopeText = { fragment: 'selected fragment', selection: 'selection', drawing: 'whole drawing' }[target.scope];
    q<HTMLSpanElement>('.ms-scope').textContent = `· ${scopeText}`;
    const notes: string[] = [];
    if (target.scope === 'fragment') notes.push('Fragment as selected: its atoms keep the hydrogens they have in the whole structure; cut bonds add none.');
    if (target.structures > 1) notes.push(`${target.structures} separate structures are counted as one species: select one structure to simulate it alone.`);
    const pseudo = [...target.mol.atoms.values()].filter((a) => !a.abbr && !element(a.el));
    if (pseudo.length) notes.push(`Labels without a mass are ignored: ${[...new Set(pseudo.map((a) => a.el))].join(', ')}.`);
    notes.push('Computed locally from natural isotope abundances (NIST); nothing leaves this device.');
    note.textContent = notes.join(' ');
    if (typeof made === 'string') {
      ion = null;
      sticks = [];
      spec = { profile: [], peaks: [], stickScale: 0 };
      summary.innerHTML = `<span class="ms-error">${esc(made)}</span>`;
      lastKey = '';
      drawPlot();
      fillTable();
      return;
    }
    if (key === lastKey) return;
    const sameIon = lastKey.split('|').slice(0, 2).join('|') === key.split('|').slice(0, 2).join('|');
    lastKey = key;
    ion = made;
    if (!sameIon) {
      sticks = isotopePattern(ion);
      view = null;
    }
    spec = simulate(sticks, resolution());
    const mono = monoisotopicMz(ion);
    const top = spec.peaks.reduce<Peak | null>((a, b) => (!a || b.rel > a.rel ? b : a), null);
    const avg = sticks.reduce((s, x) => s + x.mz * x.p, 0) / sticks.reduce((s, x) => s + x.p, 0);
    const digits = Number.isFinite(resolution()) ? 4 : 5;
    summary.innerHTML = `
      <div><span class="ms-ion">${ionLabelHtml(ion.label)}</span> ${formulaHtml(ionFormula(ion.composition, ion.z))}</div>
      <dl>
        <dt title="Most abundant isotope of every element, electron mass included">Monoisotopic m/z</dt><dd>${mono.toFixed(5)}</dd>
        <dt>Most intense peak</dt><dd>${top ? top.mz.toFixed(digits) : '–'}</dd>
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
      // Fine-structure sticks faintly under the profile, on the profile's scale.
      for (const s of sticks) if (inView(s.mz) && s.p * spec.stickScale > 0.05) parts.push(`<line class="fine" x1="${X(s.mz)}" x2="${X(s.mz)}" y1="${Y(0)}" y2="${Y(s.p * spec.stickScale)}"/>`);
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
      for (const p of spec.peaks) if (inView(p.mz)) parts.push(`<line class="stick" x1="${X(p.mz)}" x2="${X(p.mz)}" y1="${Y(0)}" y2="${Y(p.rel)}"/>`);
    }
    parts.push('</g>');
    // Labels on the larger visible peaks, without overlaps.
    const visible = spec.peaks.filter((p) => inView(p.mz)).sort((a, b) => b.rel - a.rel);
    const taken: [number, number][] = [];
    const digits = view ? (Number.isFinite(resolution()) ? 4 : 5) : 4;
    for (const p of visible.slice(0, 12)) {
      if (p.rel < yTop * 0.02) break;
      const x = X(p.mz);
      const text = p.mz.toFixed(digits);
      const w = text.length * 5.6;
      if (taken.some(([a, b]) => x + w / 2 > a && x - w / 2 < b)) continue;
      taken.push([x - w / 2, x + w / 2]);
      parts.push(`<text class="peak-label" x="${x}" y="${Math.max(10, Y(p.rel) - 3)}" text-anchor="middle">${text}</text>`);
    }
    svg.innerHTML = parts.join('');
  }

  function fillTable(): void {
    const digits = Number.isFinite(resolution()) ? 4 : 5;
    const rows = spec.peaks.filter((p) => p.rel >= 0.1).slice(0, 200);
    tbody.innerHTML = rows
      .map(
        (p, i) =>
          `<tr data-i="${i}"><td class="mono">${p.mz.toFixed(digits)}</td><td>${p.rel >= 10 ? p.rel.toFixed(1) : p.rel.toFixed(2)}</td><td>${
            esc(prettyIsotopeLabel(p.label)) || '<span class="note">monoisotopic</span>'
          }${p.merged ? ` <span class="note" title="Isotopologues not resolved at this resolving power">+${p.merged}</span>` : ''}</td></tr>`,
      )
      .join('');
    tbody.querySelectorAll('tr').forEach((tr, i) => tr.addEventListener('click', () => zoomTo(rows[i].mz)));
  }

  function zoomTo(mz: number): void {
    const z = Math.abs(ion?.z || 1);
    // Around one nominal mass: wide enough for its whole fine structure.
    const half = Number.isFinite(resolution()) ? Math.max(0.06 / z, (mz / resolution()) * 6) : 0.06 / z;
    view = [mz - half, mz + half];
    drawPlot();
  }

  // ---------------------------------------------------------------- events

  adductSel.addEventListener('change', () => {
    if (charge) prefs.adductCharged = adductSel.value;
    else if (lastScope === 'fragment') prefs.adductFragment = adductSel.value;
    else prefs.adduct = adductSel.value;
    savePrefs(prefs);
    refresh();
  });
  resSel.addEventListener('change', () => {
    prefs.resolution = resolution();
    savePrefs(prefs);
    refresh();
  });
  q<HTMLButtonElement>('.ms-close').addEventListener('click', () => toggle(false));
  q<HTMLButtonElement>('.ms-full').addEventListener('click', () => {
    view = null;
    drawPlot();
  });
  q<HTMLButtonElement>('.ms-copy').addEventListener('click', () => {
    if (!ion) return;
    const digits = Number.isFinite(resolution()) ? 4 : 5;
    const head = `# ${ion.label} ${ionFormula(ion.composition, ion.z)}, R = ${Number.isFinite(resolution()) ? resolution() : '∞'}\nm/z\tRel. %\tIsotopes`;
    const rows = spec.peaks.filter((p) => p.rel >= 0.1).map((p) => `${p.mz.toFixed(digits)}\t${p.rel.toFixed(2)}\t${prettyIsotopeLabel(p.label) || 'monoisotopic'}`);
    const btn = q<HTMLButtonElement>('.ms-copy');
    void navigator.clipboard?.writeText([head, ...rows].join('\n')).then(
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
  svg.addEventListener('click', (e) => {
    if (!spec.peaks.length) return;
    const mz = plotX(e);
    const [x0, x1] = view ?? fullRange();
    // Nearest peak within 3 % of the range, weighted towards larger peaks.
    let best: Peak | null = null;
    let bestScore = Infinity;
    for (const p of spec.peaks) {
      const d = Math.abs(p.mz - mz) / (x1 - x0);
      if (d > 0.04) continue;
      const score = d - p.rel / 5000;
      if (score < bestScore) (bestScore = score), (best = p);
    }
    if (best) zoomTo(best.mz);
  });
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

  function toggle(force?: boolean): void {
    const show = force ?? el.hidden === true;
    el.hidden = !show;
    document.querySelectorAll('[data-cmd="hrms"]').forEach((b) => b.classList.toggle('active', show));
    if (show) {
      lastKey = '';
      refresh();
    }
  }

  return { toggle: () => toggle(), refresh };
}
