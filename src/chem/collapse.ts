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
const INNER_GROUPS = ABBREVIATIONS.map((a) => a.label).filter((l) => l !== 'CO' && l !== 'COOH');
/** Alkyl names: used for side branches (CMe2Ph), never for the chain itself. */
const ALKYL = new Set(['Me', 'Et', 'Pr', 'iPr', 'Bu', 'iBu', 'sBu', 'tBu']);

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
async function groupCanon(label: string, smiles: string, fromSmiles: (s: string) => Promise<string | null>, ligand = false): Promise<string | null> {
  // A ligand on a dative bond (PPh3 at a metal) is a whole molecule: compared without the "*".
  const k = ligand ? `${label}|ligand` : label;
  if (!abbrCanon.has(k)) abbrCanon.set(k, await fromSmiles(ligand ? smiles : `*${smiles}`));
  return abbrCanon.get(k)!;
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
  // The ids are taken over from the drawing: new atoms must not get one of them.
  f.syncNextId();
  if (outside !== null) {
    const o = mol.atom(outside);
    const star = f.addAtom('*', o.x, o.y);
    f.addBond(head, star.id, 1);
  }
  return f;
}

/**
 * Copy of the drawing with the drawn hydrogens of the group counted on their atoms (C with three
 * H atoms → CH3), as a label states them, and the ids of the group without them. Isotopes, charged
 * and otherwise special H atoms stay atoms.
 */
function foldHydrogens(mol: Molecule, ids: Set<number>): { mol: Molecule; ids: Set<number> } {
  const drawnH = new Map<number, number[]>();
  for (const id of ids) {
    const h = mol.atom(id);
    if (h.el !== 'H' || h.abbr || h.isotope || h.charge || h.partial || h.radical || h.hCount) continue;
    const bonds = mol.bondsOf(id);
    if (bonds.length !== 1 || bonds[0].kind !== 'covalent' || bonds[0].order !== 1) continue;
    const parent = mol.atom(bonds[0].a === id ? bonds[0].b : bonds[0].a);
    if (!ids.has(parent.id) || parent.el === 'H' || parent.abbr) continue;
    drawnH.set(parent.id, [...(drawnH.get(parent.id) ?? []), id]);
  }
  if (!drawnH.size) return { mol, ids };
  const out = mol.clone();
  const kept = new Set(ids);
  for (const [parent, hs] of drawnH) {
    const total = implicitHydrogens(mol, mol.atom(parent)) + hs.length;
    // One wedged H can define a stereocentre; with two or more H it is only perspective.
    if (total === 1 && mol.bondsOf(hs[0])[0].stereo !== 'none') continue;
    for (const h of hs) {
      out.removeAtom(h);
      kept.delete(h);
    }
    out.atom(parent).hCount = total;
  }
  return { mol: out, ids: kept };
}

/** Works out whether (and as what) the selected atoms can be collapsed into a label. */
export async function planCollapse(drawing: Molecule, selected: Iterable<number>): Promise<CollapsePlan | { error: string }> {
  const drawn = new Set([...selected].filter((id) => drawing.atoms.has(id)));
  // Hydrogens drawn as atoms mean the same as counted ones: CH3 with three H atoms is Me.
  const { mol, ids } = foldHydrogens(drawing, drawn);
  if (drawn.size < 2) return { error: 'Select the atoms of a substituent (at least two) to turn them into a label.' };
  const crossing = [...mol.bonds.values()].filter((b) => ids.has(b.a) !== ids.has(b.b));
  if (crossing.length !== 1) {
    return { error: crossing.length ? 'The selection must be joined to the rest by exactly one bond.' : 'Select a substituent of a larger structure, not a whole molecule.' };
  }
  const link = crossing[0];
  // A ligand bound by a dative bond (PPh3, NH3 at a metal) can be a label too.
  const ligand = link.kind === 'dative' && link.order === 1;
  if ((link.kind !== 'covalent' && !ligand) || link.order !== 1) return { error: 'A label can only hang on a single covalent or dative bond.' };
  const head = ids.has(link.a) ? link.a : link.b;
  if (ligand && link.a !== head) return { error: 'Only the donor side of a dative bond can be written as a label.' };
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
  const frag = await expandAbbreviations(fragment(mol, ids, head, ligand ? null : outside));
  const target = await fromMolfile(toMolfileV3000(frag));
  if (!target) return { error: 'RDKit could not read the selected group.' };
  const star = (smiles: string) => (ligand ? smiles : `*${smiles}`);
  const remove = [...drawn].filter((id) => id !== head);
  for (const a of ABBREVIATIONS) if ((await groupCanon(a.label, a.smiles, fromSmiles, ligand)) === target) return { head, label: a.label, remove };
  // The label the group was expanded from, when it still says what is drawn.
  const before = mol.atom(head).expandedFrom;
  if (before) {
    const g = abbreviation(before);
    if (g && (await fromSmiles(star(g.smiles))) === target) return { head, label: before, remove };
  }
  // Group names (Me, Ph, Ac...) where they fit, else written out as formulas.
  for (const names of [true, false]) {
    const label = await condensedLabel(mol, ids, head, fromMolfile, fromSmiles, names);
    const p = label ? parsedLabel(label) : null;
    if (p && (await fromSmiles(star(p.smiles))) === target) return { head, label: label!, remove };
  }
  return { error: 'No text label says exactly what this group is (rings and some branches cannot be written); it stays drawn.' };
}

/**
 * Condensed label written from the head along the chain: CH2CH2OH, CH(CH3)2, CH2C(=O)OCH3,
 * (CH2)_9CH3. Known groups inside (Ph, CO2Et...) are used by name. Returns null for rings that
 * are not a named group.
 */
async function condensedLabel(
  mol: Molecule,
  ids: Set<number>,
  head: number,
  fromMolfile: Canon,
  fromSmiles: (s: string) => Promise<string | null>,
  useNames = true,
): Promise<string | null> {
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
    if (!useNames) return null;
    const part = subtree(root, from);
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
    // Each remaining branch, with the group name it has (Me, Ph, CO2Et...), if any.
    const info: { n: Atom; size: number; name: string | null }[] = [];
    for (const n of rest) info.push({ n, size: subtree(n.id, id).size, name: bondTo(n).order === 1 ? await named(n.id, id) : null });
    if (!info.length) return s;
    // The largest branch continues the chain; on a tie a terminal =O stays a side branch
    // (CH2C(=O)CH3) and a named group is preferred as the end (CMe2Ph).
    const rank = (x: (typeof info)[number]) => x.size * 4 + (x.name ? 2 : 0) + (bondTo(x.n).order > 1 && isLeaf(x.n) ? 0 : 1);
    const main = info.reduce((x, y) => (rank(y) > rank(x) ? y : x));
    const text = async (x: (typeof info)[number], isMain: boolean): Promise<{ t: string; named: boolean } | null> => {
      // Group names are used wherever they fit; alkyl names not for the chain itself, which is
      // written out (CH2CH2CH3 stays a chain, not CH2Et).
      if (x.name && !(isMain && ALKYL.has(x.name))) {
        subtree(x.n.id, id).forEach((v) => visited.add(v));
        return { t: x.name, named: true };
      }
      const t = await write(x.n.id, id);
      return t === null ? null : { t: sign(x.n) + t, named: false };
    };
    // Side branches: names with a count directly (CMe2, NBn2), others in parentheses ((CH2OH)_2).
    const sides = new Map<string, { named: boolean; n: number }>();
    for (const x of info) {
      if (x === main) continue;
      const r = await text(x, false);
      if (!r) return null;
      const e = sides.get(r.t);
      if (e) e.n++;
      else sides.set(r.t, { named: r.named, n: 1 });
    }
    // A name starting in lower case (tBu, iPr) goes in parentheses: P(tBu)_2, not PtBu2 (= Pt).
    const sideText = () =>
      [...sides].map(([t, e]) => (e.named && /^[A-Z]/.test(t) ? t : `(${t})`) + (e.n > 1 ? `_${e.n}` : '')).join('');
    // The chain ends in the same group as a side branch: counted together (P(tBu)_2, CMe_3).
    if (main.name && sides.get(main.name)?.named) {
      subtree(main.n.id, id).forEach((v) => visited.add(v));
      sides.get(main.name)!.n++;
      return s + sideText();
    }
    s += sideText();
    const m = await text(main, true);
    if (!m) return null;
    return s + m.t;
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
  head.expandedFrom = undefined;
}

/**
 * Expands a label back into the skeletal formula. A label made by collapsing returns to the
 * drawing it came from (turned to the bond's present direction); any other label gets the
 * group's structure from RDKit, cleaned onto the attachment bond. Returns the new atom ids.
 */
export async function expandLabel(mol: Molecule, atomId: number): Promise<number[]> {
  const atom = mol.atom(atomId);
  if (!atom.abbr) return [];
  const label = atom.abbr;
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
        Object.assign(atom, { ...props, abbr: undefined, collapsed: undefined, expandedFrom: label });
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
  Object.assign(atom, { el: ea.el, charge: ea.charge, abbr: undefined, hCount: ea.hCount, collapsed: undefined, expandedFrom: label });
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
