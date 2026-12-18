import { makeDraggable } from './editor/draggable';
import type { Editor } from './editor/editor';
import type { Geometry3D } from './chem/geometry3d';
import { createViewer } from './chem/viewer3d';
import { molblock3D, perceiveBonds, type Perceived } from './chem/perceive';
import { molblock3DToMolecule } from './chem/rdkit';
import { broaden, HARTREE_KCAL, shiftFromShielding, type QcOutput } from './io/qc-output';

/**
 * Floating window for a Gaussian or ORCA output file: status, energies and thermochemistry,
 * the final structure (into the drawing, with stereo from 3D), a 3D view with animated normal
 * modes, the IR or Raman spectrum (scaling factor, line width) and NMR shifts from GIAO
 * shieldings against a reference. The file is read in this browser only.
 */

const PREF_KEY = 'csz.qcout.v1';

interface Prefs {
  kind: 'ir' | 'raman';
  scale: number;
  fwhm: number;
  /** σ of the reference (TMS) per element, by route (method/basis) — "" key = any. */
  refs: Record<string, Record<string, number>>;
}

function loadPrefs(): Prefs {
  const def: Prefs = { kind: 'ir', scale: 1, fwhm: 10, refs: {} };
  try {
    const p = { ...def, ...JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}') } as Prefs;
    if (!(p.scale > 0.5 && p.scale < 1.5)) p.scale = 1;
    if (!(p.fwhm > 0 && p.fwhm < 200)) p.fwhm = 10;
    if (p.kind !== 'raman') p.kind = 'ir';
    if (!p.refs || typeof p.refs !== 'object') p.refs = {};
    return p;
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

/** Method and basis without the job keywords, to remember NMR references per level of theory. */
function levelOf(route: string): string {
  return route
    .split(/\s+/)
    .filter((w) => !/^(opt|freq|nmr|sp|tightopt|verytightopt|scf|int|pop|geom|guess|iop|output|nosymm|%)/i.test(w))
    .join(' ')
    .toLowerCase();
}

export interface QcOutputPanel {
  open(out: QcOutput, name: string): void;
}

export function initQcOutputPanel(editor: Editor, host: HTMLElement, status: (text: string) => void): QcOutputPanel {
  const prefs = loadPrefs();
  const el = document.createElement('div');
  el.className = 'ms-panel qc-panel qcout-panel';
  el.id = 'qcout-panel';
  el.hidden = true;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Quantum-chemistry output');
  makeDraggable(el, { gripOnly: true, window: true });
  el.innerHTML = `
    <div class="ms-head">
      <b>QC output</b>
      <span class="ms-scope" data-no-i18n></span>
      <button type="button" class="ms-close" title="Close" aria-label="Close">×</button>
    </div>
    <dl class="an-props qo-summary"></dl>
    <div class="qc-warn qo-warn" hidden></div>
    <div class="ms-tools">
      <button type="button" class="qo-insert" title="Add the final structure to the drawing: bonds from the distances, stereo from the 3D coordinates">Insert structure</button>
      <label title="Animate a normal mode in the 3D view">Mode <select class="qo-mode"><option value="">none</option></select></label>
    </div>
    <div class="qc-view-wrap"><canvas class="qc-view" aria-label="3D view: drag to turn, wheel to zoom, double-click to reset"></canvas></div>
    <section class="qo-vib an-section">
      <h4>Vibrational spectrum</h4>
      <div class="ms-controls">
        <label><select class="qo-kind"><option value="ir">IR</option><option value="raman">Raman</option></select></label>
        <label title="Frequencies are multiplied by this factor (e.g. 0.96–0.97 for B3LYP)">Scale <input class="qo-scale" type="text" inputmode="decimal" size="5" /></label>
        <label title="Line width (full width at half maximum, Lorentzian)">FWHM <input class="qo-fwhm" type="text" inputmode="decimal" size="3" /> cm⁻¹</label>
      </div>
      <div class="ms-plot-wrap"><svg class="ms-plot qo-plot" aria-label="Calculated vibrational spectrum"></svg></div>
      <div class="ms-table-wrap"><table class="ms-table qo-table"><thead><tr><th>#</th><th>ν̃ / cm⁻¹</th><th title="Scaled">scaled</th><th class="qo-int-head">IR / km mol⁻¹</th></tr></thead><tbody></tbody></table></div>
      <div class="ms-tools"><span class="ms-hint">Click a line to animate the mode</span><button type="button" class="qo-copy-vib">Copy list</button></div>
    </section>
    <section class="qo-nmr an-section">
      <h4>NMR shieldings</h4>
      <p class="note qo-nmr-hint"></p>
      <div class="ms-controls qo-refs"></div>
      <div class="ms-table-wrap"><table class="ms-table qo-nmr-table"><thead><tr><th>Atom</th><th>σ / ppm</th><th>δ / ppm</th></tr></thead><tbody></tbody></table></div>
      <div class="ms-tools"><button type="button" class="qo-tms" hidden title="This file is a reference compound (TMS): remember its mean shieldings as the reference for this method and basis">Use as reference</button><button type="button" class="qo-copy-nmr">Copy list</button></div>
    </section>
    <p class="ms-note note">Read in this browser only; nothing is uploaded.</p>`;
  host.appendChild(el);

  const q = <T extends Element>(s: string) => el.querySelector(s) as T;
  const viewer = createViewer(q<HTMLCanvasElement>('.qc-view'));
  const modeSel = q<HTMLSelectElement>('.qo-mode');
  const kindSel = q<HTMLSelectElement>('.qo-kind');
  const scaleIn = q<HTMLInputElement>('.qo-scale');
  const fwhmIn = q<HTMLInputElement>('.qo-fwhm');
  const plot = q<SVGSVGElement>('.qo-plot');
  const vibBody = q<HTMLTableSectionElement>('.qo-table tbody');
  const nmrBody = q<HTMLTableSectionElement>('.qo-nmr-table tbody');
  kindSel.value = prefs.kind;
  scaleIn.value = String(prefs.scale);
  fwhmIn.value = String(prefs.fwhm);

  let out: QcOutput | null = null;
  let perceived: Perceived | null = null;
  let geom: Geometry3D | null = null;
  /** Output atom index → atom id in the drawing (after Insert structure). */
  let idOf = new Map<number, number>();
  let anim = 0;

  /** Rotation of the view: principal axes of the molecule, largest spread across the screen. */
  let axes: number[][] = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  const turn = (v: readonly number[]) => axes.map((ax) => ax[0] * v[0] + ax[1] * v[1] + ax[2] * v[2]) as [number, number, number];

  function centred(o: QcOutput): Geometry3D {
    const n = o.atoms.length || 1;
    const c = o.atoms.reduce((s, a) => ({ x: s.x + a.x / n, y: s.y + a.y / n, z: s.z + a.z / n }), { x: 0, y: 0, z: 0 });
    const pts = o.atoms.map((a) => [a.x - c.x, a.y - c.y, a.z - c.z]);
    axes = principalAxes(pts);
    return {
      atoms: o.atoms.map((a, i) => {
        const [x, y, z] = turn(pts[i]);
        return { ...a, x, y, z };
      }),
      bonds: (perceived?.bonds ?? []).map((b) => ({ a: b.a, b: b.b, order: b.order })),
      method: 'UFF',
      energy: 0,
      tried: 0,
      centres: [],
      notes: [],
    };
  }

  function fillSummary(o: QcOutput, name: string): void {
    q<HTMLSpanElement>('.ms-scope').textContent = `· ${name}`;
    const prog = o.program === 'gaussian' ? `Gaussian ${o.version}` : `ORCA ${o.version}`;
    const eh = (v: number | null) => (v === null ? null : `${v.toFixed(6)} Eh`);
    const rows: [string, string | null, string?][] = [
      ['Program', prog.trim()],
      ['Route', o.route || null],
      ['Ended', o.normal ? 'normally ✓' : 'not normally ✗ (error or still running)'],
      ['Optimisation', o.converged === null ? null : o.converged ? 'converged ✓' : 'not converged ✗'],
      ['Charge, multiplicity', o.charge === null ? null : `${o.charge}, ${o.multiplicity}`],
      ['Atoms', `${o.atoms.length}${o.geometries > 1 ? ` (${o.geometries} geometries, last shown)` : ''}`],
      ['Energy (SCF)', eh(o.energy), 'Last SCF / final single-point energy'],
      ['ZPE correction', o.zpe === null ? null : `${o.zpe.toFixed(6)} Eh (${(o.zpe * HARTREE_KCAL).toFixed(2)} kcal/mol)`],
      ['Enthalpy H', eh(o.enthalpy)],
      ['Gibbs energy G', eh(o.gibbs)],
    ];
    q<HTMLDListElement>('.qo-summary').innerHTML = rows
      .filter(([, v]) => v !== null)
      .map(([k, v, t]) => `<dt${t ? ` title="${esc(t)}"` : ''}>${esc(k)}</dt><dd class="mono copyable" title="Click to copy" data-no-i18n>${esc(v!)}</dd>`)
      .join('');
    const warn: string[] = [];
    const imag = o.vibrations.filter((v) => v.freq < 0);
    if (imag.length) warn.push(`${imag.length} imaginary frequenc${imag.length === 1 ? 'y' : 'ies'} (${imag.map((v) => `${v.freq.toFixed(1)}i`).join(', ')} cm⁻¹): not a minimum${imag.length === 1 ? ' (a transition state?)' : ''}.`);
    if (!o.normal) warn.push('The job did not end normally: values may be from an unfinished step.');
    if (perceived?.chargeMismatch) warn.push('The bonds found do not add up to the charge of the calculation: check charges in the inserted structure.');
    const w = q<HTMLDivElement>('.qo-warn');
    w.hidden = !warn.length;
    w.textContent = warn.join(' ');
  }

  // ---------------------------------------------------------------- vibrations

  const scale = () => {
    const v = Number(scaleIn.value.replace(',', '.'));
    return v > 0.5 && v < 1.5 ? v : 1;
  };
  const fwhm = () => {
    const v = Number(fwhmIn.value.replace(',', '.'));
    return v > 0 && v < 200 ? v : 10;
  };
  const intensity = (v: QcOutput['vibrations'][number]) => (kindSel.value === 'raman' ? v.raman : v.ir);

  function fillVibrations(): void {
    const o = out!;
    const sec = q<HTMLElement>('.qo-vib');
    sec.hidden = !o.vibrations.length;
    if (!o.vibrations.length) return;
    const hasRaman = o.vibrations.some((v) => v.raman !== undefined);
    kindSel.querySelector<HTMLOptionElement>('option[value="raman"]')!.disabled = !hasRaman;
    if (!hasRaman) kindSel.value = 'ir';
    q<HTMLTableCellElement>('.qo-int-head').textContent = kindSel.value === 'raman' ? 'Raman / Å⁴ amu⁻¹' : 'IR / km mol⁻¹';
    const f = scale();
    vibBody.innerHTML = o.vibrations
      .map((v, i) => {
        const y = intensity(v);
        return `<tr data-i="${i}"${String(i) === modeSel.value ? ' class="active"' : ''}><td>${i + 1}</td><td class="mono">${v.freq < 0 ? `${Math.abs(v.freq).toFixed(1)}i` : v.freq.toFixed(1)}</td><td class="mono">${v.freq < 0 ? '–' : (v.freq * f).toFixed(1)}</td><td class="mono">${y === undefined ? '–' : y.toFixed(2)}</td></tr>`;
      })
      .join('');
    drawSpectrum();
  }

  function drawSpectrum(): void {
    const o = out;
    const W = Math.max(240, plot.clientWidth || 440);
    const H = Math.max(120, plot.clientHeight || 170);
    plot.setAttribute('viewBox', `0 0 ${W} ${H}`);
    if (!o?.vibrations.length) {
      plot.innerHTML = '';
      return;
    }
    const f = scale();
    const sticks = o.vibrations.filter((v) => v.freq > 0 && intensity(v) !== undefined).map((v) => ({ x: v.freq * f, y: intensity(v)! }));
    const hi = Math.max(4000, ...sticks.map((s) => s.x + 100));
    const lo = 400;
    const curve = broaden(sticks, fwhm(), lo, hi, 2);
    const max = Math.max(...sticks.map((s) => s.y), 1e-9);
    const pad = { l: 16, r: 14, t: 10, b: 22 };
    const pw = W - pad.l - pad.r;
    const ph = H - pad.t - pad.b;
    // Wavenumbers fall to the right, as in IR spectra; IR as transmittance (bands point down).
    const X = (x: number) => pad.l + ((hi - x) / (hi - lo)) * pw;
    const down = kindSel.value === 'ir';
    const Y = (y: number) => (down ? pad.t + y * ph : pad.t + ph - y * ph);
    const parts: string[] = [];
    for (let t = Math.ceil(lo / 500) * 500; t <= hi; t += 500) parts.push(`<line class="grid" x1="${X(t)}" x2="${X(t)}" y1="${pad.t}" y2="${pad.t + ph}"/><text class="tick" x="${X(t)}" y="${H - 6}" text-anchor="middle">${t}</text>`);
    parts.push(`<line class="axis" x1="${pad.l}" x2="${pad.l + pw}" y1="${Y(0)}" y2="${Y(0)}"/>`);
    for (const s of sticks) parts.push(`<line class="fine" x1="${X(s.x)}" x2="${X(s.x)}" y1="${Y(0)}" y2="${Y(s.y / max)}"/>`);
    parts.push(`<path class="profile" d="${curve.map(([x, y], i) => `${i ? 'L' : 'M'}${X(x).toFixed(1)},${Y(y).toFixed(1)}`).join('')}"/>`);
    plot.innerHTML = parts.join('');
  }

  function animate(): void {
    cancelAnimationFrame(anim);
    const i = modeSel.value === '' ? -1 : Number(modeSel.value);
    const v = out?.vibrations[i];
    if (!geom || !v?.mode || el.hidden) {
      if (geom) viewer.update(geom);
      return;
    }
    const base = geom;
    const mode = v.mode.map(turn);
    const amp = 0.6 / Math.max(...mode.map((d) => Math.hypot(...d)), 1e-6);
    const start = performance.now();
    const step = (now: number) => {
      if (el.hidden || modeSel.value !== String(i)) return;
      const s = Math.sin(((now - start) / 900) * 2 * Math.PI) * amp * 0.5;
      viewer.update({ ...base, atoms: base.atoms.map((a, k) => ({ ...a, x: a.x + mode[k][0] * s, y: a.y + mode[k][1] * s, z: a.z + mode[k][2] * s })) });
      anim = requestAnimationFrame(step);
    };
    anim = requestAnimationFrame(step);
  }

  // ---------------------------------------------------------------- NMR

  function refFor(elSym: string): number | null {
    const level = levelOf(out?.route ?? '');
    return prefs.refs[level]?.[elSym] ?? null;
  }

  function fillNmr(): void {
    const o = out!;
    const sec = q<HTMLElement>('.qo-nmr');
    sec.hidden = !o.shieldings.length;
    if (!o.shieldings.length) return;
    const elements = [...new Set(o.shieldings.map((s) => s.el))].filter((e) => ['H', 'C', 'N', 'F', 'P', 'Si', 'B'].includes(e));
    const level = levelOf(o.route);
    q<HTMLParagraphElement>('.qo-nmr-hint').textContent = `δ = σ(reference) − σ. Reference shieldings are remembered for “${level || 'this method'}”: compute the reference (TMS for ¹H and ¹³C) at the same level and open it here, or type its σ.`;
    q<HTMLDivElement>('.qo-refs').innerHTML = elements
      .map((e) => `<label>σ<sub>ref</sub>(${e}) <input type="text" inputmode="decimal" size="7" data-el="${e}" value="${refFor(e) ?? ''}" placeholder="–" /></label>`)
      .join('');
    // TMS: Si bonded to four carbons, only C, H and Si.
    const isTms = o.atoms.length === 17 && o.atoms.filter((a) => a.el === 'Si').length === 1 && o.atoms.filter((a) => a.el === 'C').length === 4;
    q<HTMLButtonElement>('.qo-tms').hidden = !isTms;
    nmrBody.innerHTML = o.shieldings
      .map((s, i) => {
        const ref = refFor(s.el);
        const d = ref === null ? '–' : shiftFromShielding(s.iso, { kind: 'reference', sigma: ref }).toFixed(s.el === 'H' ? 2 : 1);
        return `<tr data-i="${i}"><td>${esc(s.el)}${s.atom + 1}</td><td class="mono">${s.iso.toFixed(2)}</td><td class="mono">${d}</td></tr>`;
      })
      .join('');
  }

  q<HTMLDivElement>('.qo-refs').addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    const sym = t.dataset.el;
    if (!sym || !out) return;
    const v = Number(t.value.replace(',', '.'));
    const level = levelOf(out.route);
    prefs.refs[level] ??= {};
    if (t.value.trim() && Number.isFinite(v)) prefs.refs[level][sym] = v;
    else delete prefs.refs[level][sym];
    savePrefs(prefs);
    const keep = t.selectionStart;
    fillNmr();
    const again = q<HTMLDivElement>('.qo-refs').querySelector<HTMLInputElement>(`input[data-el="${sym}"]`);
    again?.focus();
    if (keep !== null) again?.setSelectionRange(keep, keep);
  });
  q<HTMLButtonElement>('.qo-tms').addEventListener('click', () => {
    if (!out) return;
    const level = levelOf(out.route);
    prefs.refs[level] ??= {};
    for (const e of ['H', 'C']) {
      const list = out.shieldings.filter((s) => s.el === e);
      if (list.length) prefs.refs[level][e] = list.reduce((s, x) => s + x.iso, 0) / list.length;
    }
    savePrefs(prefs);
    fillNmr();
    status(`Reference shieldings for “${level}” saved in this browser.`);
  });
  nmrBody.addEventListener('pointerover', (e) => {
    const tr = (e.target as HTMLElement).closest('tr');
    const s = tr ? out?.shieldings[Number(tr.dataset.i)] : undefined;
    const id = s ? idOf.get(s.atom) : undefined;
    editor.setPanelMarks(id === undefined ? null : { atoms: [id] });
  });
  nmrBody.addEventListener('pointerleave', () => editor.setPanelMarks(null));

  // ---------------------------------------------------------------- structure

  async function insertStructure(): Promise<void> {
    if (!out?.atoms.length || !perceived) return;
    const mol = await molblock3DToMolecule(molblock3D(out.atoms, perceived, 'QC output'));
    if (!mol) {
      status('RDKit could not take this structure (unusual bonding); the 3D view still shows it.');
      return;
    }
    // Ids of the new atoms follow the non-hydrogen atoms of the output (hydrogens go to their atom).
    const before = new Set(editor.mol.atoms.keys());
    const heavy = out.atoms.map((a, i) => ({ a, i })).filter(({ a }) => a.el !== 'H');
    const ids = [...mol.atoms.keys()];
    editor.insert(mol);
    const added = [...editor.mol.atoms.keys()].filter((id) => !before.has(id));
    idOf = new Map();
    if (added.length === ids.length && heavy.length === ids.length) heavy.forEach(({ i }, k) => idOf.set(i, added[k]));
    // Hydrogens point at their heavy atom.
    for (const b of perceived.bonds) {
      const [h, x] = out.atoms[b.a].el === 'H' ? [b.a, b.b] : out.atoms[b.b].el === 'H' ? [b.b, b.a] : [-1, -1];
      if (h >= 0 && idOf.has(x)) idOf.set(h, idOf.get(x)!);
    }
    status('Structure inserted: bonds from the distances, stereo from the 3D coordinates. Check bond orders and charges.');
  }

  // ---------------------------------------------------------------- events

  q<HTMLButtonElement>('.qo-insert').addEventListener('click', () => void insertStructure());
  modeSel.addEventListener('change', () => {
    fillVibrations();
    animate();
  });
  vibBody.addEventListener('click', (e) => {
    const tr = (e.target as HTMLElement).closest('tr');
    if (!tr) return;
    modeSel.value = modeSel.value === tr.dataset.i ? '' : tr.dataset.i!;
    fillVibrations();
    animate();
  });
  kindSel.addEventListener('change', () => {
    prefs.kind = kindSel.value as Prefs['kind'];
    savePrefs(prefs);
    fillVibrations();
  });
  for (const inp of [scaleIn, fwhmIn])
    inp.addEventListener('input', () => {
      prefs.scale = scale();
      prefs.fwhm = fwhm();
      savePrefs(prefs);
      fillVibrations();
    });
  const copy = (btn: HTMLButtonElement, text: string) =>
    void navigator.clipboard?.writeText(text).then(
      () => {
        const old = btn.textContent;
        btn.textContent = 'Copied';
        window.setTimeout(() => (btn.textContent = old), 1200);
      },
      () => undefined,
    );
  q<HTMLButtonElement>('.qo-copy-vib').addEventListener('click', (e) => {
    if (!out) return;
    const f = scale();
    const head = `#\tfreq/cm-1\tscaled (×${f})\t${kindSel.value === 'raman' ? 'Raman activity/A^4 amu^-1' : 'IR intensity/km mol^-1'}`;
    copy(e.currentTarget as HTMLButtonElement, [head, ...out.vibrations.map((v, i) => `${i + 1}\t${v.freq.toFixed(2)}\t${(v.freq * f).toFixed(1)}\t${intensity(v)?.toFixed(3) ?? ''}`)].join('\n'));
  });
  q<HTMLButtonElement>('.qo-copy-nmr').addEventListener('click', (e) => {
    if (!out) return;
    copy(
      e.currentTarget as HTMLButtonElement,
      ['atom\tsigma/ppm\tdelta/ppm', ...out.shieldings.map((s) => {
        const ref = refFor(s.el);
        return `${s.el}${s.atom + 1}\t${s.iso.toFixed(3)}\t${ref === null ? '' : (ref - s.iso).toFixed(2)}`;
      })].join('\n'),
    );
  });
  q<HTMLDListElement>('.qo-summary').addEventListener('click', (e) => {
    const dd = (e.target as HTMLElement).closest('dd');
    if (dd?.textContent) void navigator.clipboard?.writeText(dd.textContent);
  });
  q<HTMLButtonElement>('.ms-close').addEventListener('click', () => {
    el.hidden = true;
    cancelAnimationFrame(anim);
    editor.setPanelMarks(null);
  });
  new ResizeObserver(() => {
    viewer.resize();
    drawSpectrum();
  }).observe(el);

  return {
    open(o, name) {
      out = o;
      idOf = new Map();
      perceived = o.atoms.length ? perceiveBonds(o.atoms, o.charge ?? 0) : null;
      geom = o.atoms.length ? centred(o) : null;
      el.hidden = false;
      fillSummary(o, name);
      q<HTMLButtonElement>('.qo-insert').disabled = !o.atoms.length;
      modeSel.innerHTML = '<option value="">none</option>' + o.vibrations.map((v, i) => (v.mode ? `<option value="${i}">${i + 1}: ${v.freq < 0 ? `${Math.abs(v.freq).toFixed(0)}i` : v.freq.toFixed(0)} cm⁻¹</option>` : '')).join('');
      modeSel.disabled = !o.vibrations.some((v) => v.mode);
      // An imaginary mode is shown moving straight away.
      const imag = o.vibrations.findIndex((v) => v.freq < 0 && v.mode);
      modeSel.value = imag >= 0 ? String(imag) : '';
      viewer.show(geom);
      fillVibrations();
      fillNmr();
      animate();
    },
  };
}

/** Eigenvectors of the coordinate covariance (Jacobi), largest spread first: rows of a rotation. */
function principalAxes(pts: number[][]): number[][] {
  const a = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  for (const p of pts) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) a[i][j] += p[i] * p[j];
  const v = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  for (let sweep = 0; sweep < 30; sweep++) {
    let off = 0;
    for (let p = 0; p < 3; p++) for (let q = p + 1; q < 3; q++) off += a[p][q] ** 2;
    if (off < 1e-18) break;
    for (let p = 0; p < 3; p++)
      for (let q = p + 1; q < 3; q++) {
        if (Math.abs(a[p][q]) < 1e-15) continue;
        const th = 0.5 * Math.atan2(2 * a[p][q], a[q][q] - a[p][p]);
        const c = Math.cos(th);
        const s = Math.sin(th);
        for (let k = 0; k < 3; k++) {
          const akp = a[k][p];
          const akq = a[k][q];
          a[k][p] = c * akp - s * akq;
          a[k][q] = s * akp + c * akq;
        }
        for (let k = 0; k < 3; k++) {
          const apk = a[p][k];
          const aqk = a[q][k];
          a[p][k] = c * apk - s * aqk;
          a[q][k] = s * apk + c * aqk;
        }
        for (let k = 0; k < 3; k++) {
          const vkp = v[k][p];
          const vkq = v[k][q];
          v[k][p] = c * vkp - s * vkq;
          v[k][q] = s * vkp + c * vkq;
        }
      }
  }
  const order = [0, 1, 2].sort((i, j) => a[j][j] - a[i][i]);
  const rows = order.map((i) => [v[0][i], v[1][i], v[2][i]]);
  // Right-handed (a proper rotation keeps the configuration).
  const [x, y] = rows;
  rows[2] = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
  return rows;
}
