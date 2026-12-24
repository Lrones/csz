/**
 * Reads output files of Gaussian (.log/.out) and ORCA (.out): final geometry, charge and
 * multiplicity, energies and thermochemistry, vibrations (frequencies, IR intensities, Raman
 * activities, normal modes) and NMR shieldings. Own parser; the text formats follow the
 * programs' printouts (cclib, BSD-3, served as a reference for them). Nothing leaves the browser.
 */
import type { Atom3D } from '../chem/geometry3d';

const SYMBOLS = [
  '', 'H', 'He', 'Li', 'Be', 'B', 'C', 'N', 'O', 'F', 'Ne', 'Na', 'Mg', 'Al', 'Si', 'P', 'S', 'Cl', 'Ar', 'K', 'Ca', 'Sc', 'Ti', 'V', 'Cr', 'Mn', 'Fe',
  'Co', 'Ni', 'Cu', 'Zn', 'Ga', 'Ge', 'As', 'Se', 'Br', 'Kr', 'Rb', 'Sr', 'Y', 'Zr', 'Nb', 'Mo', 'Tc', 'Ru', 'Rh', 'Pd', 'Ag', 'Cd', 'In', 'Sn', 'Sb',
  'Te', 'I', 'Xe', 'Cs', 'Ba', 'La', 'Ce', 'Pr', 'Nd', 'Pm', 'Sm', 'Eu', 'Gd', 'Tb', 'Dy', 'Ho', 'Er', 'Tm', 'Yb', 'Lu', 'Hf', 'Ta', 'W', 'Re', 'Os',
  'Ir', 'Pt', 'Au', 'Hg', 'Tl', 'Pb', 'Bi', 'Po', 'At', 'Rn', 'Fr', 'Ra', 'Ac', 'Th', 'Pa', 'U',
];

export type QcProgram = 'gaussian' | 'orca';

export interface Vibration {
  /** Wavenumber in cm⁻¹ (negative = imaginary). */
  freq: number;
  /** IR intensity in km/mol. */
  ir?: number;
  /** Raman activity in Å⁴/amu. */
  raman?: number;
  /** Cartesian displacement of every atom (same order as the atoms). */
  mode?: [number, number, number][];
}

export interface Shielding {
  /** Atom index (0-based, order of the output). */
  atom: number;
  el: string;
  /** Isotropic shielding in ppm. */
  iso: number;
}

export interface QcOutput {
  program: QcProgram;
  version: string;
  /** The job ended with "Normal termination" / "ORCA TERMINATED NORMALLY". */
  normal: boolean;
  /** Method and basis as written in the output (route line or ! line). */
  route: string;
  charge: number | null;
  multiplicity: number | null;
  /** Last geometry printed (Å). */
  atoms: Atom3D[];
  /** Number of geometries printed (optimisation steps). */
  geometries: number;
  /** Last SCF / final single-point energy (Eh). */
  energy: number | null;
  /** Zero-point energy correction, enthalpy and Gibbs free energy (Eh), from a frequency job. */
  zpe: number | null;
  enthalpy: number | null;
  gibbs: number | null;
  /** Optimisation converged (Gaussian "Stationary point found", ORCA "OPTIMIZATION RUN DONE"). */
  converged: boolean | null;
  vibrations: Vibration[];
  shieldings: Shielding[];
}

const num = (s: string | undefined): number => (s === undefined ? NaN : Number(s.replace(/D/i, 'E')));

/** Gaussian, ORCA or neither. */
export function detectQcProgram(text: string): QcProgram | null {
  const head = text.slice(0, 20000);
  if (/Entering Gaussian System|Gaussian, Inc\.|Gaussian \d\d:/.test(head)) return 'gaussian';
  if (/\* O\s+R\s+C\s+A \*|O\s+R\s+C\s+A\s*\n|Program Version \d+\.\d+.*ORCA|ORCA SCF/.test(head) || /\bORCA\b/.test(head.slice(0, 4000))) return 'orca';
  return null;
}

export function parseQcOutput(text: string): QcOutput | null {
  const program = detectQcProgram(text);
  if (!program) return null;
  const lines = text.split(/\r?\n/);
  return program === 'gaussian' ? parseGaussian(lines) : parseOrca(lines);
}

function empty(program: QcProgram): QcOutput {
  return {
    program,
    version: '',
    normal: false,
    route: '',
    charge: null,
    multiplicity: null,
    atoms: [],
    geometries: 0,
    energy: null,
    zpe: null,
    enthalpy: null,
    gibbs: null,
    converged: null,
    vibrations: [],
    shieldings: [],
  };
}

// ---------------------------------------------------------------- Gaussian

function parseGaussian(lines: string[]): QcOutput {
  const out = empty('gaussian');
  let vib: Vibration[] = [];
  let inFreqBlock = false;
  let shield: Shielding[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const v = /^\s*Gaussian (\d\d):\s+(\S+)/.exec(line);
    if (v && !out.version) out.version = `${v[1]} ${v[2].replace(/-$/, '')}`;
    if (!out.route && /^\s#/.test(line)) {
      // The route can continue over several lines until a dashed line.
      let r = line.trim();
      for (let j = i + 1; j < lines.length && !/^\s*-{5,}/.test(lines[j]); j++) r += lines[j].trim();
      out.route = r.replace(/^#[PNTpnt]?\s*/, '');
    }
    const cm = /Charge\s*=\s*(-?\d+)\s+Multiplicity\s*=\s*(\d+)/.exec(line);
    if (cm && out.charge === null) {
      out.charge = Number(cm[1]);
      out.multiplicity = Number(cm[2]);
    }
    if (/^\s*(Standard|Input) orientation:/.test(line)) {
      // Standard orientation wins (frequencies refer to it); Input orientation when NoSymm.
      const standard = /Standard/.test(line);
      const atoms: Atom3D[] = [];
      let j = i + 5;
      for (; j < lines.length && !/^\s*-{5,}/.test(lines[j]); j++) {
        const p = lines[j].trim().split(/\s+/);
        if (p.length < 6) break;
        atoms.push({ el: SYMBOLS[Number(p[1])] ?? 'X', x: num(p[p.length - 3]), y: num(p[p.length - 2]), z: num(p[p.length - 1]) });
      }
      if (atoms.length && (standard || !lines.slice(i + 1, i + 40 + atoms.length * 2).some((l) => /Standard orientation:/.test(l)))) {
        out.atoms = atoms;
        out.geometries++;
      }
      i = j;
      continue;
    }
    const scf = /^\s*SCF Done:\s+E\(\S+\)\s*=\s*(-?\d+\.\d+)/.exec(line);
    if (scf) out.energy = num(scf[1]);
    if (/Stationary point found/.test(line)) out.converged = true;
    else if (/Optimization stopped|Number of steps exceeded/.test(line)) out.converged = false;
    const zpe = /Zero-point correction=\s*(-?\d+\.\d+)/.exec(line);
    if (zpe) out.zpe = num(zpe[1]);
    const h = /Sum of electronic and thermal Enthalpies=\s*(-?\d+\.\d+)/.exec(line);
    if (h) out.enthalpy = num(h[1]);
    const g = /Sum of electronic and thermal Free Energies=\s*(-?\d+\.\d+)/.exec(line);
    if (g) out.gibbs = num(g[1]);
    // Vibrations (default-precision block; a second block, e.g. after HPModes, starts over).
    if (/^\s*Harmonic frequencies \(cm\*\*-1\)/.test(line)) {
      vib = [];
      inFreqBlock = true;
    }
    if (inFreqBlock) {
      const fr = /^\s*Frequencies --\s+(.*)$/.exec(line);
      if (fr) {
        const freqs = fr[1].trim().split(/\s+/).map(num);
        const start = vib.length;
        for (const f of freqs) vib.push({ freq: f });
        // Following lines of this group: intensities, then the displacements.
        for (let j = i + 1; j < lines.length; j++) {
          const l = lines[j];
          const vals = (re: RegExp) => {
            const m = re.exec(l);
            return m ? m[1].trim().split(/\s+/).map(num) : null;
          };
          const ir = vals(/^\s*IR Inten\s+--\s+(.*)$/);
          if (ir) ir.forEach((x, k) => (vib[start + k].ir = x));
          const ra = vals(/^\s*Raman Activ\s+--\s+(.*)$/);
          if (ra) ra.forEach((x, k) => (vib[start + k].raman = x));
          if (/^\s*Atom\s+AN\s+X\s+Y\s+Z/.test(l)) {
            const modes: [number, number, number][][] = freqs.map(() => []);
            let k = j + 1;
            for (; k < lines.length; k++) {
              const p = lines[k].trim().split(/\s+/);
              if (p.length < 5 || !/^\d+$/.test(p[0])) break;
              for (let m = 0; m < freqs.length; m++) modes[m].push([num(p[2 + 3 * m]), num(p[3 + 3 * m]), num(p[4 + 3 * m])]);
            }
            modes.forEach((md, m) => (vib[start + m].mode = md));
            i = k - 1;
            break;
          }
          if (/^\s*$/.test(l) || /Frequencies --/.test(l)) {
            i = j - 1;
            break;
          }
        }
        continue;
      }
      if (/^\s*-{3,}\s*$/.test(line) && /Thermochemistry/.test(lines[i + 1] ?? '')) inFreqBlock = false;
    }
    if (/SCF GIAO Magnetic shielding tensor/.test(line)) shield = [];
    const sh = /^\s*(\d+)\s+([A-Z][a-z]?)\s+Isotropic\s*=\s*(-?\d+\.\d+)/.exec(line);
    if (sh) shield.push({ atom: Number(sh[1]) - 1, el: sh[2], iso: num(sh[3]) });
    if (/^\s*Normal termination of Gaussian/.test(line)) out.normal = true;
    if (/^\s*Error termination/.test(line)) out.normal = false;
  }
  out.vibrations = vib;
  out.shieldings = shield;
  return out;
}

// ---------------------------------------------------------------- ORCA

function parseOrca(lines: string[]): QcOutput {
  const out = empty('orca');
  let freqs: number[] = [];
  const ir = new Map<number, number>();
  const raman = new Map<number, number>();
  let modes: number[][] = []; // [3N rows][3N modes]
  let shield: Shielding[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const v = /Program Version (\d+\.\d+\.\d+)/.exec(line);
    if (v && !out.version) out.version = v[1];
    if (!out.route && /^\s*\|\s*\d+>\s*!/.test(line)) out.route = line.replace(/^\s*\|\s*\d+>\s*!\s*/, '').trim();
    const tc = /^\s*Total Charge\s+Charge\s+\.\.\.\.\s+(-?\d+)/.exec(line);
    if (tc) out.charge = Number(tc[1]);
    const mu = /^\s*Multiplicity\s+Mult\s+\.\.\.\.\s+(\d+)/.exec(line);
    if (mu) out.multiplicity = Number(mu[1]);
    if (/^CARTESIAN COORDINATES \(ANGSTROEM\)/.test(line)) {
      const atoms: Atom3D[] = [];
      let j = i + 2;
      for (; j < lines.length; j++) {
        const p = lines[j].trim().split(/\s+/);
        if (p.length !== 4 || !/^[A-Z][a-z]?/.test(p[0])) break;
        // "Fe>" marks an embedding potential (not an atom).
        if (p[0].endsWith('>')) continue;
        atoms.push({ el: p[0].replace(/\d+$/, ''), x: num(p[1]), y: num(p[2]), z: num(p[3]) });
      }
      if (atoms.length) {
        out.atoms = atoms;
        out.geometries++;
      }
      i = j;
      continue;
    }
    const e = /^FINAL SINGLE POINT ENERGY\s+(-?\d+\.\d+)/.exec(line);
    if (e) out.energy = num(e[1]);
    if (/THE OPTIMIZATION HAS CONVERGED/.test(line)) out.converged = true;
    else if (/The optimization did not converge/i.test(line)) out.converged = false;
    const zpe = /^\s*Zero point energy\s+\.\.\.\s+(-?\d+\.\d+)\s+Eh/.exec(line);
    if (zpe) out.zpe = num(zpe[1]);
    const h = /^\s*Total Enthalpy\s+\.\.\.\s+(-?\d+\.\d+)\s+Eh/.exec(line);
    if (h) out.enthalpy = num(h[1]);
    const g = /^\s*Final Gibbs free en(?:ergy|thalpy)\s+\.\.\.\s+(-?\d+\.\d+)\s+Eh/.exec(line);
    if (g) out.gibbs = num(g[1]);
    if (/^VIBRATIONAL FREQUENCIES/.test(line)) {
      freqs = [];
      let j = i + 1;
      for (; j < lines.length; j++) {
        const m = /^\s*(\d+):\s+(-?\d+\.\d+)\s+cm\*\*-1/.exec(lines[j]);
        if (m) freqs[Number(m[1])] = num(m[2]);
        else if (freqs.length) break;
      }
      i = j - 1;
      continue;
    }
    if (/^NORMAL MODES/.test(line) && freqs.length) {
      const n = freqs.length; // 3N
      modes = Array.from({ length: n }, () => new Array(n).fill(0));
      let j = i + 1;
      while (j < lines.length) {
        const head = lines[j].trim().split(/\s+/);
        if (head.length && head.every((x) => /^\d+$/.test(x)) && head.length <= 6 && lines[j].trim()) {
          const cols = head.map(Number);
          for (let r = 0; r < n; r++) {
            const p = (lines[j + 1 + r] ?? '').trim().split(/\s+/);
            cols.forEach((c, k) => (modes[r][c] = num(p[1 + k])));
          }
          j += n + 1;
          if (cols[cols.length - 1] >= n - 1) break;
        } else j++;
        if (j - i > 20 + n * (n / 6 + 2)) break;
      }
      i = j;
      continue;
    }
    if (/^IR SPECTRUM/.test(line)) {
      // ORCA 5/6: Mode freq eps Int T**2 ... ; ORCA 4: Mode freq T**2 ...
      let intCol = -1;
      for (let j = i + 1; j < lines.length && j < i + 8; j++) {
        if (/Mode\s+freq/.test(lines[j])) {
          const cols = lines[j].replace('(cm**-1)', '').trim().split(/\s+/);
          intCol = cols.indexOf('Int');
          if (intCol < 0) intCol = cols.indexOf('T**2');
        }
      }
      for (let j = i + 1; j < lines.length; j++) {
        const m = /^\s*(\d+):\s+(.*)$/.exec(lines[j]);
        if (m) {
          const p = m[2].trim().split(/\s+/);
          // Columns after "Mode": freq is index 0 of p; "Int" is at header column intCol (header starts with Mode).
          const val = intCol > 0 ? num(p[intCol - 1]) : num(p[1]);
          ir.set(Number(m[1]), val);
        } else if (ir.size && !/^\s*-{3,}/.test(lines[j])) {
          i = j;
          break;
        }
      }
      continue;
    }
    if (/^RAMAN SPECTRUM/.test(line)) {
      for (let j = i + 1; j < lines.length; j++) {
        const m = /^\s*(\d+):\s+(-?\d+\.\d+)\s+(\d+\.\d+)/.exec(lines[j]);
        if (m) raman.set(Number(m[1]), num(m[3]));
        else if (raman.size && !/^\s*-{3,}/.test(lines[j])) {
          i = j;
          break;
        }
      }
      continue;
    }
    if (/^CHEMICAL SHIELDING SUMMARY \(ppm\)/.test(line)) {
      shield = [];
      for (let j = i + 1; j < lines.length; j++) {
        const m = /^\s*(\d+)\s+([A-Z][a-z]?)\s+(-?\d+\.\d+)\s+(-?\d+\.\d+)/.exec(lines[j]);
        if (m) shield.push({ atom: Number(m[1]), el: m[2], iso: num(m[3]) });
        else if (shield.length && /^\s*$/.test(lines[j])) {
          i = j;
          break;
        }
      }
      continue;
    }
    if (/ORCA TERMINATED NORMALLY/.test(line)) out.normal = true;
  }
  // Rotations and translations (0.00 cm⁻¹) are left out.
  const nat = out.atoms.length;
  for (let k = 0; k < freqs.length; k++) {
    const f = freqs[k];
    if (f === undefined || f === 0) continue;
    const vib: Vibration = { freq: f };
    if (ir.has(k)) vib.ir = ir.get(k);
    if (raman.has(k)) vib.raman = raman.get(k);
    if (modes.length === 3 * nat) vib.mode = Array.from({ length: nat }, (_, a) => [modes[3 * a][k], modes[3 * a + 1][k], modes[3 * a + 2][k]] as [number, number, number]);
    out.vibrations.push(vib);
  }
  out.shieldings = shield;
  return out;
}

// ---------------------------------------------------------------- spectra

/** Hartree in kJ/mol and kcal/mol (CODATA 2018). */
export const HARTREE_KJ = 2625.4996394799;
export const HARTREE_KCAL = 627.5094740631;

/**
 * Broadened spectrum (Lorentzian, FWHM in cm⁻¹) of stick values at the scaled wavenumbers,
 * sampled from `from` to `to` (cm⁻¹) every `step`; normalised to a maximum of 1.
 */
export function broaden(sticks: { x: number; y: number }[], fwhm: number, from = 400, to = 4000, step = 1): [number, number][] {
  const g = fwhm / 2;
  const out: [number, number][] = [];
  let max = 0;
  for (let x = from; x <= to; x += step) {
    let y = 0;
    for (const s of sticks) y += s.y * ((g * g) / ((x - s.x) ** 2 + g * g));
    out.push([x, y]);
    max = Math.max(max, y);
  }
  if (max > 0) for (const p of out) p[1] /= max;
  return out;
}

/** Chemical shift from an isotropic shielding: δ = σ(ref) − σ, or linear scaling δ = (intercept − σ) / −slope. */
export function shiftFromShielding(sigma: number, ref: { kind: 'reference'; sigma: number } | { kind: 'scaling'; slope: number; intercept: number }): number {
  return ref.kind === 'reference' ? ref.sigma - sigma : (ref.intercept - sigma) / -ref.slope;
}
