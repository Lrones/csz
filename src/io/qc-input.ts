/**
 * Input files for quantum-chemistry programs from a 3D geometry: XYZ, Gaussian (.gjf) and ORCA
 * (.inp), plus a 3D Molfile. Everything is written in this browser.
 */
import type { Geometry3D } from '../chem/geometry3d';
import { isotopeMass } from '../model/elements';

export type Program = 'gaussian' | 'orca';
export type JobType = 'opt' | 'opt-freq' | 'sp' | 'freq' | 'nmr';
export type Dispersion = 'none' | 'D3BJ' | 'D3' | 'D4';
export type SolventModel = 'CPCM' | 'SMD';

export interface QcSettings {
  program: Program;
  job: JobType;
  method: string;
  basis: string;
  dispersion: Dispersion;
  /** Solvent id from SOLVENTS, '' = gas phase. */
  solvent: string;
  solventModel: SolventModel;
  charge: number;
  multiplicity: number;
  cores: number;
  /** Total memory for the job in GB. */
  memoryGB: number;
  /** Title (Gaussian) / comment (ORCA); also the base of the file names. */
  title: string;
  /** More keywords for the route line (Gaussian) or the ! line (ORCA), written as typed. */
  extra: string;
}

export interface MethodInfo {
  id: string;
  label: string;
  gaussian?: string;
  orca?: string;
  /** Composite method with its own basis set and corrections (ORCA r2SCAN-3c...). */
  composite?: boolean;
  /** Dispersion correction built in (ωB97X-D): none is added. */
  ownDispersion?: boolean;
}

export const METHODS: MethodInfo[] = [
  { id: 'B3LYP', label: 'B3LYP', gaussian: 'B3LYP', orca: 'B3LYP' },
  { id: 'PBE0', label: 'PBE0', gaussian: 'PBE1PBE', orca: 'PBE0' },
  { id: 'M06-2X', label: 'M06-2X', gaussian: 'M062X', orca: 'M062X' },
  { id: 'wB97X-D', label: 'ωB97X-D', gaussian: 'wB97XD', orca: 'wB97X-D3', ownDispersion: true },
  { id: 'TPSSh', label: 'TPSSh', gaussian: 'TPSSh', orca: 'TPSSh' },
  { id: 'BP86', label: 'BP86', gaussian: 'BP86', orca: 'BP86' },
  { id: 'r2SCAN-3c', label: 'r²SCAN-3c (ORCA, composite)', orca: 'r2SCAN-3c', composite: true, ownDispersion: true },
  { id: 'B97-3c', label: 'B97-3c (ORCA, composite)', orca: 'B97-3c', composite: true, ownDispersion: true },
  { id: 'HF', label: 'Hartree–Fock', gaussian: 'HF', orca: 'HF' },
  { id: 'MP2', label: 'MP2', gaussian: 'MP2', orca: 'MP2', ownDispersion: true },
];

export interface BasisInfo {
  id: string;
  gaussian: string;
  orca: string;
  /** Highest atomic number the basis set covers. */
  maxZ: number;
}

export const BASIS_SETS: BasisInfo[] = [
  { id: 'def2-SVP', gaussian: 'Def2SVP', orca: 'def2-SVP', maxZ: 86 },
  { id: 'def2-TZVP', gaussian: 'Def2TZVP', orca: 'def2-TZVP', maxZ: 86 },
  { id: 'def2-TZVPP', gaussian: 'Def2TZVPP', orca: 'def2-TZVPP', maxZ: 86 },
  { id: 'def2-QZVP', gaussian: 'QZVP', orca: 'def2-QZVP', maxZ: 86 },
  { id: '6-31G(d)', gaussian: '6-31G(d)', orca: '6-31G(d)', maxZ: 36 },
  { id: '6-31+G(d,p)', gaussian: '6-31+G(d,p)', orca: '6-31+G(d,p)', maxZ: 36 },
  { id: '6-311+G(d,p)', gaussian: '6-311+G(d,p)', orca: '6-311+G(d,p)', maxZ: 36 },
  { id: 'cc-pVDZ', gaussian: 'cc-pVDZ', orca: 'cc-pVDZ', maxZ: 36 },
  { id: 'cc-pVTZ', gaussian: 'cc-pVTZ', orca: 'cc-pVTZ', maxZ: 36 },
  { id: 'aug-cc-pVTZ', gaussian: 'Aug-cc-pVTZ', orca: 'aug-cc-pVTZ', maxZ: 36 },
];

/** Solvents with their names in Gaussian (SCRF) and ORCA (CPCM/SMD). */
export const SOLVENTS: { id: string; label: string; gaussian: string; orca: string }[] = [
  { id: 'water', label: 'Water', gaussian: 'Water', orca: 'water' },
  { id: 'methanol', label: 'Methanol', gaussian: 'Methanol', orca: 'methanol' },
  { id: 'ethanol', label: 'Ethanol', gaussian: 'Ethanol', orca: 'ethanol' },
  { id: 'acetonitrile', label: 'Acetonitrile', gaussian: 'Acetonitrile', orca: 'acetonitrile' },
  { id: 'dcm', label: 'Dichloromethane', gaussian: 'Dichloromethane', orca: 'dichloromethane' },
  { id: 'chloroform', label: 'Chloroform', gaussian: 'Chloroform', orca: 'chloroform' },
  { id: 'thf', label: 'THF', gaussian: 'TetraHydroFuran', orca: 'tetrahydrofuran' },
  { id: 'toluene', label: 'Toluene', gaussian: 'Toluene', orca: 'toluene' },
  { id: 'dmso', label: 'DMSO', gaussian: 'DiMethylSulfoxide', orca: 'dimethylsulfoxide' },
  { id: 'acetone', label: 'Acetone', gaussian: 'Acetone', orca: 'acetone' },
  { id: 'benzene', label: 'Benzene', gaussian: 'Benzene', orca: 'benzene' },
  { id: 'hexane', label: 'n-Hexane', gaussian: 'n-Hexane', orca: 'n-hexane' },
];

export const DEFAULT_SETTINGS: QcSettings = {
  program: 'orca',
  job: 'opt-freq',
  method: 'B3LYP',
  basis: 'def2-SVP',
  dispersion: 'D3BJ',
  solvent: '',
  solventModel: 'SMD',
  charge: 0,
  multiplicity: 1,
  cores: 4,
  memoryGB: 8,
  title: 'structure',
  extra: '',
};

const SYMBOLS =
  'H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn'.split(
    ' ',
  );
const atomicNumber = (el: string) => SYMBOLS.indexOf(el) + 1;

const coord = (v: number) => v.toFixed(8).padStart(14);

/** Safe file and title text: letters, digits, - and _. */
export function baseName(title: string): string {
  return title.trim().replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'structure';
}

export function toXyz(g: Geometry3D, comment = ''): string {
  const lines = [String(g.atoms.length), comment.replace(/[\r\n]+/g, ' ')];
  for (const a of g.atoms) lines.push(`${a.el.padEnd(2)} ${coord(a.x)} ${coord(a.y)} ${coord(a.z)}`);
  return lines.join('\n') + '\n';
}

/** Warnings about the settings for this structure (shown in the dialog, not written). */
export function checkSettings(g: Geometry3D, s: QcSettings): string[] {
  const out: string[] = [];
  const method = METHODS.find((m) => m.id === s.method);
  const basis = BASIS_SETS.find((b) => b.id === s.basis);
  if (method && !method[s.program]) out.push(`${method.label} is not available in ${s.program === 'gaussian' ? 'Gaussian' : 'ORCA'}: choose another method.`);
  const maxZ = Math.max(...g.atoms.map((a) => atomicNumber(a.el)));
  if (basis && !method?.composite && maxZ > basis.maxZ) {
    const el = g.atoms.find((a) => atomicNumber(a.el) > basis.maxZ)!.el;
    out.push(`${basis.id} has no functions for ${el}: use a def2 basis set.`);
  }
  if (maxZ > 36 && basis?.id.startsWith('def2') && !method?.composite)
    out.push(
      s.program === 'orca'
        ? 'ORCA adds the def2 effective core potentials for elements beyond Kr by itself.'
        : 'Elements beyond Kr: check in the Gaussian output that the def2 pseudopotentials were used ("Pseudopotential Parameters").',
    );
  if (s.program === 'gaussian' && s.dispersion === 'D4' && !method?.ownDispersion) out.push('Gaussian has no D4 correction: D3(BJ) is written instead.');
  if ((s.multiplicity - 1) % 2 !== (electrons(g, s.charge) % 2)) out.push(`Charge ${s.charge} and multiplicity ${s.multiplicity} do not fit ${electrons(g, s.charge)} electrons.`);
  return out;
}

export function electrons(g: Geometry3D, charge: number): number {
  return g.atoms.reduce((n, a) => n + atomicNumber(a.el), 0) - charge;
}

const JOB_GAUSSIAN: Record<JobType, string> = { opt: 'Opt', 'opt-freq': 'Opt Freq', sp: 'SP', freq: 'Freq', nmr: 'NMR=GIAO' };
const JOB_ORCA: Record<JobType, string> = { opt: 'Opt', 'opt-freq': 'Opt Freq', sp: 'SP', freq: 'Freq', nmr: 'NMR' };

export function toGaussian(g: Geometry3D, s: QcSettings): string {
  const method = METHODS.find((m) => m.id === s.method);
  const basis = BASIS_SETS.find((b) => b.id === s.basis);
  const name = baseName(s.title);
  const route: string[] = [`#P ${method?.gaussian ?? s.method}/${basis?.gaussian ?? s.basis}`];
  if (!method?.ownDispersion && s.dispersion !== 'none') route.push(`EmpiricalDispersion=${s.dispersion === 'D3' ? 'GD3' : 'GD3BJ'}`);
  route.push(JOB_GAUSSIAN[s.job]);
  const solvent = SOLVENTS.find((x) => x.id === s.solvent);
  if (solvent) route.push(`SCRF=(${s.solventModel === 'SMD' ? 'SMD' : 'CPCM'},Solvent=${solvent.gaussian})`);
  if (s.extra.trim()) route.push(s.extra.trim());
  const lines = [
    `%nprocshared=${Math.max(1, Math.round(s.cores))}`,
    `%mem=${Math.max(1, Math.round(s.memoryGB))}GB`,
    `%chk=${name}.chk`,
    route.join(' '),
    '',
    `${s.title.trim().replace(/[\r\n]+/g, ' ') || name} (3D from CSZ, ${g.method} pre-optimised)`,
    '',
    `${s.charge} ${s.multiplicity}`,
  ];
  for (const a of g.atoms) {
    const el = a.isotope ? `${a.el}(Iso=${a.isotope})` : a.el;
    lines.push(`${el.padEnd(2)} ${coord(a.x)} ${coord(a.y)} ${coord(a.z)}`);
  }
  // Gaussian needs a blank line after the molecule specification.
  lines.push('', '');
  return lines.join('\n');
}

export function toOrca(g: Geometry3D, s: QcSettings): string {
  const method = METHODS.find((m) => m.id === s.method);
  const basis = BASIS_SETS.find((b) => b.id === s.basis);
  const words: string[] = [method?.orca ?? s.method];
  if (!method?.composite) words.push(basis?.orca ?? s.basis);
  if (!method?.ownDispersion && s.dispersion !== 'none') words.push(s.dispersion === 'D3' ? 'D3ZERO' : s.dispersion);
  words.push(JOB_ORCA[s.job]);
  const solvent = SOLVENTS.find((x) => x.id === s.solvent);
  if (solvent) words.push(`CPCM(${solvent.orca})`);
  if (s.extra.trim()) words.push(s.extra.trim());
  const cores = Math.max(1, Math.round(s.cores));
  // %maxcore is per core (MB); ORCA may use more than that, so leave a quarter free.
  const maxcore = Math.max(500, Math.floor((s.memoryGB * 1024 * 0.75) / cores));
  const lines = [`# ${s.title.trim().replace(/[\r\n]+/g, ' ') || 'structure'} (3D from CSZ, ${g.method} pre-optimised)`, `! ${words.join(' ')}`];
  if (cores > 1) lines.push(`%pal nprocs ${cores} end`);
  lines.push(`%maxcore ${maxcore}`);
  if (solvent && s.solventModel === 'SMD') lines.push('%cpcm', '  smd true', `  SMDsolvent "${solvent.orca}"`, 'end');
  lines.push('', `* xyz ${s.charge} ${s.multiplicity}`);
  for (const a of g.atoms) {
    let line = `${a.el.padEnd(2)} ${coord(a.x)} ${coord(a.y)} ${coord(a.z)}`;
    if (a.isotope) line += ` M = ${isotopeMass(a.el, a.isotope).toFixed(6)}`;
    lines.push(line);
  }
  lines.push('*', '');
  return lines.join('\n');
}

/** MDL Molfile V2000 with the 3D coordinates; bonds as drawn (Kekulé), η attachments left out. */
export function toMolfile3D(g: Geometry3D, title = ''): string {
  const bonds = g.bonds.filter((b) => b.order > 0);
  const f = (v: number) => v.toFixed(4).padStart(10);
  const n3 = (v: number) => String(v).padStart(3);
  const lines = [title.slice(0, 80), '  CSZ       3D', '', `${n3(g.atoms.length)}${n3(bonds.length)}  0  0  0  0  0  0  0  0999 V2000`];
  for (const a of g.atoms) lines.push(`${f(a.x)}${f(a.y)}${f(a.z)} ${a.el.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`);
  for (const b of bonds) lines.push(`${n3(b.a + 1)}${n3(b.b + 1)}${n3(b.order)}  0`);
  const chg = g.atoms.map((a, i) => [i + 1, a.charge] as const).filter(([, c]) => c);
  for (let k = 0; k < chg.length; k += 8) {
    const part = chg.slice(k, k + 8);
    lines.push(`M  CHG${n3(part.length)}${part.map(([i, c]) => ` ${n3(i)} ${n3(c!)}`).join('')}`);
  }
  const iso = g.atoms.map((a, i) => [i + 1, a.isotope] as const).filter(([, m]) => m);
  for (let k = 0; k < iso.length; k += 8) {
    const part = iso.slice(k, k + 8);
    lines.push(`M  ISO${n3(part.length)}${part.map(([i, m]) => ` ${n3(i)} ${n3(m!)}`).join('')}`);
  }
  lines.push('M  END', '');
  return lines.join('\n');
}
