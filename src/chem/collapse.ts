import { ABBREVIATIONS, abbreviation, attachmentElement, parsedLabel } from '../model/abbreviations';
import { implicitHydrogens } from '../model/chemistry';
import { Molecule, type Atom, type Bond, type CollapsedGroup } from '../model/molecule';
import { toMolfileV3000 } from '../io/molfile';
import { cleanStructure, expandAbbreviations, loadRDKit } from './rdkit';

/**
 * Collapsing a drawn substituent into a text label at its attachment point (CO2Et, NO2,
 * CH2CH2OH...) and expanding a label back into the skeletal formula (Leon, reference check B20).
 *
 * A label is only offered when it means exactly the drawn group: the group and the label are
 * both turned into canonical SMILES by RDKit and compared. Known abbreviations (IUPAC 2008
 * GR-2.3) come first; otherwise a condensed label is written along the chain and read back
 * by the label parser before it is used.
 */

const HALOGENS = new Set(['F', 'Cl', 'Br', 'I']);
/** Group names used inside a condensed label (alkyl groups are written out instead). */
const INNER_GROUPS = ['Ph', 'CO2Me', 'CO2Et', 'CO2H', 'CN', 'CF3', 'OMe', 'OEt', 'OAc', 'NO2', 'Ts', 'Ms', 'Tf', 'Boc', 'TMS', 'TBS'];

export interface CollapsePlan {
  /** The selected atom bonded to the rest of the drawing; it keeps its id and gets the label. */
  head: number;
  label: string;
  /** Selected atoms other than the head, removed by the collapse. */
  remove: number[];
}

type Canon = (molfile: string) => Promise<string | null>;

async function canonicaliser(): Promise<{ fromMolfile: Canon; fromSmiles: (s: string) => Promise<string | null> }> {
  const R = await loadRDKit();
  const run = (input: string): string | null => {
    const m = R.get_mol(input);
    if (!m) return null;
    try {
      return m.get_smiles();
    } finally {
      m.delete();
    }
  };
  return { fromMolfile: async (mb) => run(mb), fromSmiles: async (s) => run(s) };
}

const abbrCanon = new Map<string, string | null>();

/** Canonical SMILES of a group written with "*" for the bond to the drawing. */
async function groupCanon(label: string, smiles: string, fromSmiles: (s: string) => Promise<string | null>): Promise<string | null> {
  if (!abbrCanon.has(label)) abbrCanon.set(label, await fromSmiles(`*${smiles}`));
  return abbrCanon.get(label)!;
}

/**
 * The part of the drawing made of `ids` as a separate molecule, with a "*" atom in place of the
 * outside neighbour of `head` (or without one when `outside` is null). Hydrogens are fixed as
 * they are in the drawing.
 */
function fragment(mol: Molecule, ids: Set<number>, head: number, outside: number | null): Molecule {
  const f = new Molecule();
  for (const id of ids) {
    const a = mol.atom(id);
    f.atoms.set(id, { ...a, hCount: a.abbr ? undefined : implicitHydrogens(mol, a), highlight: undefined });
  }
  for (const b of mol.bonds.values()) if (ids.has(b.a) && ids.has(b.b)) f.bonds.set(b.id, { ...b, altForm: undefined });
  if (outside !== null) {
    const o = mol.atom(outside);
    const star = f.addAtom('*', o.x, o.y);
    f.addBond(head, star.id, 1);
  }
  return f;
}

/** Works out whether (and as what) the selected atoms can be collapsed into a label. */
export async function planCollapse(mol: Molecule, selected: Iterable<number>): Promise<CollapsePlan | { error: string }> {
  const ids = new Set([...selected].filter((id) => mol.atoms.has(id)));
  if (ids.size < 2) return { error: 'Select the atoms of a substituent (at least two) to turn them into a label.' };
  const crossing = [...mol.bonds.values()].filter((b) => ids.has(b.a) !== ids.has(b.b));
  if (crossing.length !== 1) {
    return { error: crossing.length ? 'The selection must be joined to the rest by exactly one bond.' : 'Select a substituent of a larger structure, not a whole molecule.' };
  }
  const link = crossing[0];
  if (link.kind !== 'covalent' || link.order !== 1) return { error: 'A label can only hang on a single covalent bond.' };
  const head = ids.has(link.a) ? link.a : link.b;
  const outside = head === link.a ? link.b : link.a;
  for (const h of mol.haptics.values()) if (ids.has(h.metal) || h.atoms.some((x) => ids.has(x))) return { error: 'Groups with η bonds cannot be written as a label.' };
  const inner = [...mol.bonds.values()].filter((b) => ids.has(b.a) && ids.has(b.b));
  if (inner.some((b) => b.kind !== 'covalent')) return { error: 'Groups with dative, dashed or dotted bonds cannot be written as a label.' };
  if (inner.some((b) => b.stereo === 'wedge' || b.stereo === 'hash' || b.stereo === 'wavy')) return { error: 'A label cannot show stereochemistry: remove the wedges first.' };
  if ([...ids].some((id) => mol.atom(id).partial || mol.atom(id).radical)) return { error: 'Partial charges and radicals cannot be written in a label.' };
  // Connected?
  const seen = new Set([head]);
  const todo = [head];
  while (todo.length) {
    const id = todo.pop()!;
    for (const n of mol.neighbors(id)) if (ids.has(n.id) && !seen.has(n.id)) (seen.add(n.id), todo.push(n.id));
  }
  if (seen.size !== ids.size) return { error: 'The selected atoms must form one connected group.' };

  const { fromMolfile, fromSmiles } = await canonicaliser();
  const frag = await expandAbbreviations(fragment(mol, ids, head, outside));
  const target = await fromMolfile(toMolfileV3000(frag));
  if (!target) return { error: 'RDKit could not read the selected group.' };
  const remove = [...ids].filter((id) => id !== head);
  for (const a of ABBREVIATIONS) if ((await groupCanon(a.label, a.smiles, fromSmiles)) === target) return { head, label: a.label, remove };
  const label = await condensedLabel(mol, ids, head, fromMolfile, fromSmiles);
  if (label) {
    const p = parsedLabel(label);
    if (p && (await fromSmiles(`*${p.smiles}`)) === target) return { head, label, remove };
  }
  return { error: 'No text label says exactly what this group is (rings and some branches cannot be written); it stays drawn.' };
}

/**
 * Condensed label written from the head along the chain: CH2CH2OH, CH(CH3)2, CH2C(=O)OCH3,
 * (CH2)_9CH3. Known groups inside (Ph, CO2Et...) are used by name. Returns null for rings that
 * are not a named group.
 */
async function condensedLabel(mol: Molecule, ids: Set<number>, head: number, fromMolfile: Canon, fromSmiles: (s: string) => Promise<string | null>): Promise<string | null> {
  const subtree = (root: number, from: number): Set<number> => {
    const out = new Set([root]);
    const todo = [root];
    while (todo.length) {
      const id = todo.pop()!;
      for (const n of mol.neighbors(id)) if (ids.has(n.id) && n.id !== from && !out.has(n.id)) (out.add(n.id), todo.push(n.id));
    }
    return out;
  };
  const named = async (root: number, from: number): Promise<string | null> => {
    const part = subtree(root, from);
    if (part.size < 2) return null;
    const c = await fromMolfile(toMolfileV3000(fragment(mol, part, root, from)));
    for (const label of INNER_GROUPS) {
      const a = abbreviation(label);
      if (a && (await groupCanon(label, a.smiles, fromSmiles)) === c) return label;
    }
    return null;
  };
  const visited = new Set<number>();
  const write = async (id: number, from: number | null): Promise<string | null> => {
    if (visited.has(id)) return null; // ring
    visited.add(id);
    const a = mol.atom(id);
    if (a.abbr) return mol.neighbors(id).some((n) => ids.has(n.id) && n.id !== from) ? null : a.abbr;
    const h = implicitHydrogens(mol, a);
    let s = `${a.isotope ? `^{${a.isotope}}` : ''}${a.el}${h ? `H${h > 1 ? h : ''}` : ''}`;
    const children = mol.neighbors(id).filter((n) => ids.has(n.id) && n.id !== from);
    const bondTo = (n: Atom): Bond => mol.bondBetween(id, n.id)!;
    const sign = (n: Atom) => (bondTo(n).order === 2 ? '=' : bondTo(n).order === 3 ? '≡' : '');
    const isLeaf = (n: Atom) => mol.neighbors(n.id).filter((x) => ids.has(x.id)).length === 1;
    // Halogens on this atom: CCl3, CHClCH3.
    const hal = children.filter((n) => HALOGENS.has(n.el) && isLeaf(n) && bondTo(n).order === 1 && !n.charge && !n.isotope);
    const halCount = new Map<string, number>();
    for (const n of hal) halCount.set(n.el, (halCount.get(n.el) ?? 0) + 1);
    for (const [el, n] of halCount) s += `${el}${n > 1 ? n : ''}`;
    hal.forEach((n) => visited.add(n.id));
    const rest = children.filter((n) => !hal.includes(n));
    // Each remaining branch: by name when it is a known group, else written out.
    const parts: { text: string; size: number }[] = [];
    for (const n of rest) {
      const name = bondTo(n).order === 1 ? await named(n.id, id) : null;
      if (name) {
        subtree(n.id, id).forEach((x) => visited.add(x));
        parts.push({ text: name, size: subtree(n.id, id).size });
        continue;
      }
      const t = await write(n.id, id);
      if (t === null) return null;
      parts.push({ text: sign(n) + t, size: subtree(n.id, id).size });
    }
    if (!parts.length) return s;
    // The largest branch continues the chain; the others go in parentheses, equal ones counted.
    // On a tie a terminal =O stays a side branch: CH2C(=O)CH3.
    const rank = (p: { text: string; size: number }) => p.size * 2 + (/^[=≡][A-Z][a-z]?$/.test(p.text) ? 0 : 1);
    const main = parts.reduce((x, y) => (rank(y) > rank(x) ? y : x));
    const side = parts.filter((p) => p !== main).map((p) => p.text);
    const counts = new Map<string, number>();
    for (const t of side) counts.set(t, (counts.get(t) ?? 0) + 1);
    for (const [t, n] of counts) s += `(${t})${n > 1 ? `_${n}` : ''}`;
    return s + main.text;
  };
  const raw = await write(head, null);
  if (raw === null || visited.size !== ids.size) return null;
  return compressRepeats(raw);
}

/**
 * Runs of three or more CH2 are counted: CH2CH2CH2CH2CH3 → CH2(CH2)_3CH3. The head atom stays
 * written out, since the bond to the drawing goes to it.
 */
export function compressRepeats(label: string): string {
  return label.replace(/(?:CH2){3,}/g, (m, at: number) => {
    const n = m.length / 3;
    return at === 0 ? `CH2(CH2)_${n - 1}` : `(CH2)_${n}`;
  });
}

/** Carries out a planned collapse; the drawn group is kept on the label for expanding. */
export function applyCollapse(mol: Molecule, plan: CollapsePlan): void {
  const head = mol.atom(plan.head);
  const ids = new Set([plan.head, ...plan.remove]);
  const outside = mol.neighbors(plan.head).find((n) => !ids.has(n.id))!;
  const stored: CollapsedGroup = {
    head: plan.head,
    angle: Math.atan2(head.y - outside.y, head.x - outside.x),
    atoms: [...ids].map((id) => {
      const a = mol.atom(id);
      return { ...a, x: a.x - head.x, y: a.y - head.y };
    }),
    bonds: [...mol.bonds.values()].filter((b) => ids.has(b.a) && ids.has(b.b)).map((b) => ({ ...b })),
  };
  for (const id of plan.remove) mol.removeAtom(id);
  const group = abbreviation(plan.label)!;
  head.el = attachmentElement(group);
  head.abbr = group.label;
  head.charge = 0;
  head.isotope = undefined;
  head.hCount = undefined;
  head.showLabel = undefined;
  head.hAngle = undefined;
  head.chargeAngle = undefined;
  head.isoAngle = undefined;
  head.collapsed = stored;
}

/**
 * Expands a label back into the skeletal formula. A label made by collapsing returns to the
 * drawing it came from (turned to the bond's present direction); any other label gets the
 * group's structure from RDKit, cleaned onto the attachment bond. Returns the new atom ids.
 */
export async function expandLabel(mol: Molecule, atomId: number): Promise<number[]> {
  const atom = mol.atom(atomId);
  if (!atom.abbr) return [];
  const outside = mol.neighbors(atomId)[0];
  const stored = atom.collapsed;
  if (stored) {
    const now = outside ? Math.atan2(atom.y - outside.y, atom.x - outside.x) : stored.angle;
    const rot = now - stored.angle;
    const [c, s] = [Math.cos(rot), Math.sin(rot)];
    const map = new Map<number, number>();
    for (const a of stored.atoms) {
      if (a.id === stored.head) {
        const { id: _id, x: _x, y: _y, collapsed: _c, ...props } = a;
        Object.assign(atom, { ...props, abbr: undefined, collapsed: undefined });
        map.set(a.id, atomId);
        continue;
      }
      const { id: _id, x, y, ...props } = a;
      const n = mol.addAtom(a.el, atom.x + x * c - y * s, atom.y + x * s + y * c, props);
      map.set(a.id, n.id);
    }
    for (const b of stored.bonds) {
      const { id: _id, a, b: bb, ...props } = b;
      mol.addBond(map.get(a)!, map.get(bb)!, b.order, props);
    }
    return [...map.values()].filter((id) => id !== atomId);
  }
  const before = new Set(mol.atoms.keys());
  const expanded = await expandAbbreviations(mol);
  // expandAbbreviations works on a copy and expands every label: take over only this one.
  const fresh: number[] = [];
  const keep = new Set<number>([atomId]);
  // Atoms added for this label are those bonded (through new atoms) to atomId.
  const todo = [atomId];
  while (todo.length) {
    const id = todo.pop()!;
    for (const n of expanded.neighbors(id)) if (!before.has(n.id) && !keep.has(n.id)) (keep.add(n.id), todo.push(n.id), fresh.push(n.id));
  }
  const ea = expanded.atom(atomId);
  Object.assign(atom, { el: ea.el, charge: ea.charge, abbr: undefined, hCount: ea.hCount, collapsed: undefined });
  const map = new Map<number, number>([[atomId, atomId]]);
  for (const id of fresh) {
    const a = expanded.atom(id);
    map.set(id, mol.addAtom(a.el, a.x, a.y, { charge: a.charge }).id);
  }
  for (const b of expanded.bonds.values()) {
    if (map.has(b.a) && map.has(b.b) && (fresh.includes(b.a) || fresh.includes(b.b))) mol.addBond(map.get(b.a)!, map.get(b.b)!, b.order, { kind: b.kind });
  }
  const added = fresh.map((id) => map.get(id)!);
  if (added.length > 1) {
    try {
      await cleanStructure(mol, [atomId, ...added]);
    } catch {
      // Keeps the layout of expandAbbreviations.
    }
  }
  relieveClashes(mol, atomId, added);
  return added;
}

/**
 * Turns a freshly expanded group about its attachment atom (up to 45° either way, or mirrored
 * across the attachment bond) when its atoms crowd the rest of the drawing, e.g. the phenyl
 * rings of PPh3 next to the cis ligands of a metal. The smallest turn that clears it wins.
 */
export function relieveClashes(mol: Molecule, head: number, added: number[]): void {
  if (!added.length) return;
  const h = mol.atom(head);
  const mine = new Set([head, ...added]);
  const others = [...mol.atoms.values()].filter((a) => !mine.has(a.id));
  if (!others.length) return;
  const outside = mol.neighbors(head).find((n) => !mine.has(n.id));
  const start = added.map((id) => ({ id, x: mol.atom(id).x - h.x, y: mol.atom(id).y - h.y }));
  const axis = outside ? Math.atan2(h.y - outside.y, h.x - outside.x) : 0;
  const place = (deg: number, mirror: boolean) =>
    start.map((p) => {
      let { x, y } = p;
      if (mirror) {
        // Reflect across the line through the head along the attachment bond.
        const c = Math.cos(2 * axis);
        const s = Math.sin(2 * axis);
        [x, y] = [x * c + y * s, x * s - y * c];
      }
      const r = (deg * Math.PI) / 180;
      return { id: p.id, x: h.x + x * Math.cos(r) - y * Math.sin(r), y: h.y + x * Math.sin(r) + y * Math.cos(r) };
    });
  const penalty = (pts: { x: number; y: number }[]) => {
    let s = 0;
    for (const p of pts) for (const o of others) {
      const d = Math.hypot(p.x - o.x, p.y - o.y);
      if (d < 1.2) s += (1.2 - d) ** 2;
    }
    return s;
  };
  let best = { pts: place(0, false), cost: penalty(place(0, false)) };
  if (best.cost < 1e-6) return;
  for (const mirror of [false, true]) {
    for (let deg = -45; deg <= 45; deg += 5) {
      const pts = place(deg, mirror);
      // A small preference for the layout as it is.
      const cost = penalty(pts) + Math.abs(deg) * 0.001 + (mirror ? 0.01 : 0);
      if (cost < best.cost - 1e-9) best = { pts, cost };
    }
  }
  for (const p of best.pts) Object.assign(mol.atom(p.id), { x: p.x, y: p.y });
}
