import { GENERIC_MARK, isElementSymbol, shownSymbol } from '../model/elements';
import { Molecule, type BondOrder, type BondStereo } from '../model/molecule';

/**
 * MDL Molfile V3000 reader/writer.
 * - Dative bonds use bond type 9 (donor -> acceptor).
 * - η^n bonds use the BIOVIA convention: a "*" atom at the centroid, bonded with type 9
 *   to the metal, with ENDPTS=(n a1 ... an) ATTACH=ALL.
 * Molfiles are y-up; CSZ is y-down, so y is mirrored on the way in and out.
 */
const SCALE = 1.5; // bond length in molfile units (Å-like)

const STEREO_TO_CFG: Record<BondStereo, number> = { none: 0, wedge: 1, wavy: 2, hash: 3, bold: 0 };

export function toMolfileV3000(mol: Molecule, title = ''): string {
  const index = new Map<number, number>();
  const atomLines: string[] = [];
  const bondLines: string[] = [];
  const fmt = (v: number) => (Math.round(v * 1e4) / 1e4).toFixed(4);
  for (const a of mol.atoms.values()) {
    index.set(a.id, index.size + 1);
    // Free text labels with blanks are quoted (V3000: "" inside a quoted string).
    // A generic group named like an element (Ar = aryl) is quoted, so that it is not read as the element.
    const shown = shownSymbol(a.el);
    const sym = /[\s"]/.test(a.el) || shown !== a.el ? `"${shown.replace(/"/g, '""')}"` : a.el;
    let line = `M  V30 ${index.size} ${sym} ${fmt(a.x * SCALE)} ${fmt(-a.y * SCALE)} 0 0`;
    if (a.charge) line += ` CHG=${a.charge}`;
    if (a.isotope) line += ` MASS=${a.isotope}`;
    // RAD: 2 = doublet (one unpaired electron), 3 = triplet (two).
    if (a.radical) line += ` RAD=${a.radical === 1 ? 2 : 3}`;
    // A set H count (0 for atoms drawn without automatic H): VAL fixes the valence, so that
    // other programs (RDKit: SMILES, InChI) add no more hydrogens. VAL = bond orders + H; −1 = 0.
    if (a.hCount !== undefined && !a.abbr && isElementSymbol(a.el)) {
      const bonds = mol.bondsOf(a.id);
      if (bonds.every((b) => b.kind === 'covalent' || b.kind === 'dashed' || b.kind === 'dotted') && !mol.hapticsOf(a.id).length) {
        const v = bonds.reduce((n, b) => n + (b.kind === 'covalent' ? b.order : 0), 0) + a.hCount;
        line += ` VAL=${v || -1}`;
      }
    }
    atomLines.push(line);
  }
  let bondNo = 0;
  for (const b of mol.bonds.values()) {
    // 9 = coordination, 10 = hydrogen bond (used for dashed and dotted bonds).
    const type = b.kind === 'dative' ? 9 : b.kind === 'dashed' || b.kind === 'dotted' ? 10 : b.order;
    let line = `M  V30 ${++bondNo} ${type} ${index.get(b.a)} ${index.get(b.b)}`;
    const cfg = STEREO_TO_CFG[b.stereo];
    if (cfg && b.kind === 'covalent') line += ` CFG=${cfg}`;
    bondLines.push(line);
  }
  for (const h of mol.haptics.values()) {
    const c = mol.centroid(h.atoms);
    const dummy = atomLines.length + 1;
    atomLines.push(`M  V30 ${dummy} * ${fmt(c.x * SCALE)} ${fmt(-c.y * SCALE)} 0 0`);
    const ends = h.atoms.map((id) => index.get(id)).join(' ');
    bondLines.push(`M  V30 ${++bondNo} 9 ${dummy} ${index.get(h.metal)} ENDPTS=(${h.atoms.length} ${ends}) ATTACH=ALL`);
  }
  return [
    title,
    '  CSZ',
    '',
    '  0  0  0     0  0            999 V3000',
    'M  V30 BEGIN CTAB',
    `M  V30 COUNTS ${atomLines.length} ${bondLines.length} 0 0 0`,
    'M  V30 BEGIN ATOM',
    ...atomLines,
    'M  V30 END ATOM',
    'M  V30 BEGIN BOND',
    ...bondLines,
    'M  V30 END BOND',
    'M  V30 END CTAB',
    'M  END',
    '',
  ].join('\n');
}

/** Joins V3000 continuation lines ("-" at the end) and strips the "M  V30 " prefix. */
function v30Lines(text: string): string[] {
  const out: string[] = [];
  let carry = '';
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.startsWith('M  V30 ')) continue;
    let body = raw.slice(7);
    if (body.endsWith('-')) {
      carry += body.slice(0, -1);
      continue;
    }
    body = carry + body;
    carry = '';
    out.push(body.trim());
  }
  return out;
}

/** Splits a V3000 line into tokens, keeping parenthesised lists together. */
function tokens(line: string): string[] {
  return line.match(/\S+=\([^)]*\)|\([^)]*\)|"(?:[^"]|"")*"|\S+/g) ?? [];
}

function props(toks: string[]): Record<string, string> {
  const p: Record<string, string> = {};
  for (const t of toks) {
    const i = t.indexOf('=');
    if (i > 0) p[t.slice(0, i).toUpperCase()] = t.slice(i + 1);
  }
  return p;
}

export function fromMolfileV3000(text: string): Molecule {
  if (!text.includes('V3000')) throw new Error('Only V3000 molfiles are supported in the prototype');
  const lines = v30Lines(text);
  const mol = new Molecule();
  const ids = new Map<number, number>();
  const dummies = new Set<number>();
  let section = '';
  const raw: { a: number; b: number; type: number; cfg: number; endpts?: number[] }[] = [];
  const coords = new Map<number, { x: number; y: number }>();
  for (const line of lines) {
    if (line.startsWith('BEGIN ')) {
      section = line.slice(6).trim();
      continue;
    }
    if (line.startsWith('END ')) {
      section = '';
      continue;
    }
    const t = tokens(line);
    if (section === 'ATOM') {
      const [idx, raw, x, y] = t;
      const quoted = raw.startsWith('"') ? raw.slice(1, -1).replace(/""/g, '"') : null;
      const el = quoted === null ? raw : isElementSymbol(quoted) ? `${quoted}${GENERIC_MARK}` : quoted;
      const p = props(t.slice(6));
      const n = Number(idx);
      coords.set(n, { x: Number(x), y: -Number(y) });
      if (el === '*' || el === 'R#') {
        dummies.add(n);
        continue;
      }
      const atom = mol.addAtom(el, 0, 0, { charge: p.CHG ? Number(p.CHG) : 0 });
      if (p.MASS) atom.isotope = Number(p.MASS);
      if (p.RAD === '2') atom.radical = 1;
      else if (p.RAD === '3' || p.RAD === '1') atom.radical = 2;
      ids.set(n, atom.id);
    } else if (section === 'BOND') {
      const [, type, a, b] = t.map(Number);
      const p = props(t.slice(4));
      const ends = p.ENDPTS ? p.ENDPTS.replace(/[()]/g, '').trim().split(/\s+/).map(Number).slice(1) : undefined;
      raw.push({ a, b, type, cfg: p.CFG ? Number(p.CFG) : 0, endpts: ends });
    }
  }
  // Normalise to bond length 1 using the median real bond length.
  const lengths = raw
    .filter((r) => !dummies.has(r.a) && !dummies.has(r.b))
    .map((r) => Math.hypot(coords.get(r.a)!.x - coords.get(r.b)!.x, coords.get(r.a)!.y - coords.get(r.b)!.y))
    .filter((l) => l > 1e-6)
    .sort((p, q) => p - q);
  const scale = lengths.length ? 1 / lengths[Math.floor(lengths.length / 2)] : 1 / SCALE;
  for (const [n, id] of ids) {
    const c = coords.get(n)!;
    const atom = mol.atom(id);
    atom.x = c.x * scale;
    atom.y = c.y * scale;
  }
  for (const r of raw) {
    if (r.endpts && (dummies.has(r.a) || dummies.has(r.b))) {
      const metal = dummies.has(r.a) ? r.b : r.a;
      mol.addHaptic(ids.get(metal)!, r.endpts.map((e) => ids.get(e)!));
      continue;
    }
    if (!ids.has(r.a) || !ids.has(r.b)) continue;
    const stereo: BondStereo = r.cfg === 1 ? 'wedge' : r.cfg === 3 ? 'hash' : r.cfg === 2 ? 'wavy' : 'none';
    if (r.type === 9) mol.addBond(ids.get(r.a)!, ids.get(r.b)!, 1, { kind: 'dative' });
    else if (r.type === 10) mol.addBond(ids.get(r.a)!, ids.get(r.b)!, 1, { kind: 'dashed' });
    else {
      const order = (r.type >= 1 && r.type <= 3 ? r.type : 1) as BondOrder;
      mol.addBond(ids.get(r.a)!, ids.get(r.b)!, order, { stereo });
    }
  }
  return mol;
}
