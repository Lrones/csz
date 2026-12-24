/**
 * Chemistry core: RDKit.js (BSD-3-Clause), lazy-loaded on first use.
 * The WebAssembly binary is bundled with the app; nothing is fetched from the network.
 */
import type { MainModule as RDKitModule } from '@rdkit/rdkit';
import { Molecule } from '../model/molecule';
import { fromMolfileV3000, toMolfileV3000 } from '../io/molfile';
import { parseMetalStereo, stereoShape } from './metal-stereo';
import { abbreviation, isParsed } from '../model/abbreviations';
import { isMetal, isPlaceholder, shownSymbol } from '../model/elements';
import { clearMassNumbers, components, straightenCumulated, lineUpParts, placeCounterions, relieveCrowding, resolveOverlaps, rigidTransform, rotateAtoms, separateParts, straightenAngle } from '../model/layout';
import { isCentre, layoutCoordinationCentres, metallacyclopropanesToEta2, type CentreStereo } from '../model/coordination';
import { layoutCages } from '../model/cages';

let modulePromise: Promise<RDKitModule> | null = null;

function decodeDataUrl(url: string): Uint8Array {
  const b64 = url.slice(url.indexOf(',') + 1);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export function loadRDKit(): Promise<RDKitModule> {
  modulePromise ??= (async () => {
    const { default: init } = await import('@rdkit/rdkit');
    if (typeof window === 'undefined') return (init as (o?: unknown) => Promise<RDKitModule>)();
    const { default: wasmUrl } = await import('@rdkit/rdkit/RDKit_minimal.wasm?url');
    // Single-file builds inline the binary as a data: URL; instantiate it directly so that no
    // fetch is needed (works from file:// and under connect-src 'none').
    const options = wasmUrl.startsWith('data:')
      ? {
          instantiateWasm: (imports: WebAssembly.Imports, done: (i: WebAssembly.Instance) => void) => {
            void WebAssembly.instantiate(decodeDataUrl(wasmUrl) as BufferSource, imports).then((r) => done(r.instance));
            return {};
          },
        }
      : { locateFile: () => wasmUrl };
    return (init as (o?: unknown) => Promise<RDKitModule>)(options);
  })();
  return modulePromise;
}

export function isRDKitLoaded(): boolean {
  return modulePromise !== null;
}

export interface Analysis {
  smiles: string;
  /** CIP descriptors by CSZ atom id. */
  atomCip: Map<number, string>;
  /** E/Z descriptors by CSZ bond id. */
  bondCip: Map<number, string>;
  /** Standard InChI and InChIKey (IUPAC); empty where the structure has none (placeholders, η bonds). */
  inchi?: string;
  inchiKey?: string;
  warning?: string;
}

const groupCache = new Map<string, Molecule>();

/** Group structure laid out by RDKit, attachment atom first (ids in SMILES order). */
async function groupMolecule(label: string): Promise<Molecule> {
  const cached = groupCache.get(label);
  if (cached) return cached;
  const group = abbreviation(label);
  const mol = group ? await smilesToMolecule(group.smiles) : null;
  if (!mol) throw new Error(`Unknown group abbreviation ${label}`);
  groupCache.set(label, mol);
  return mol;
}

/**
 * Replaces every group abbreviation by its full structure, for analysis and export. The
 * abbreviated atom keeps its id and becomes the attachment atom; the other atoms are added
 * with new ids, laid out pointing away from the rest of the molecule.
 */
export async function expandAbbreviations(mol: Molecule): Promise<Molecule> {
  if (![...mol.atoms.values()].some((a) => a.abbr)) return mol;
  const out = mol.clone();
  for (const atom of [...out.atoms.values()]) {
    if (!atom.abbr) continue;
    const def = abbreviation(atom.abbr);
    const g = await groupMolecule(atom.abbr);
    const gAtoms = [...g.atoms.values()];
    const anchor = gAtoms[0];
    // Rotate the group so that it points from the attachment atom away from the neighbours.
    const others = gAtoms.slice(1);
    const gc = others.length ? g.centroid(others.map((a) => a.id)) : { x: anchor.x + 1, y: anchor.y };
    const gAngle = Math.atan2(gc.y - anchor.y, gc.x - anchor.x);
    const nb = out.neighbors(atom.id);
    const away = nb.length ? Math.atan2(atom.y - out.centroid(nb.map((a) => a.id)).y, atom.x - out.centroid(nb.map((a) => a.id)).x) : 0;
    const rot = away - gAngle;
    const [c, sn] = [Math.cos(rot), Math.sin(rot)];
    const idMap = new Map<number, number>([[anchor.id, atom.id]]);
    atom.el = anchor.el;
    atom.charge = anchor.charge;
    atom.abbr = undefined;
    // A composite label states the hydrogens of its head atom (CH2CH2OH: two).
    atom.hCount = def && isParsed(def) ? def.headH : undefined;
    for (const ga of others) {
      const dx = ga.x - anchor.x;
      const dy = ga.y - anchor.y;
      const na = out.addAtom(ga.el, atom.x + dx * c - dy * sn, atom.y + dx * sn + dy * c, { charge: ga.charge });
      idMap.set(ga.id, na.id);
    }
    for (const gb of g.bonds.values()) {
      out.addBond(idMap.get(gb.a)!, idMap.get(gb.b)!, gb.order, { kind: gb.kind, stereo: 'none' });
    }
  }
  return out;
}

/** Runs RDKit on the drawing: canonical SMILES and CIP labels (new CIP labeller). */
export async function analyse(mol: Molecule): Promise<Analysis | null> {
  if (mol.atoms.size === 0) return { smiles: '', atomCip: new Map(), bondCip: new Map() };
  const pseudo = [...new Set([...mol.atoms.values()].filter((a) => !a.abbr && isPlaceholder(a.el)).map((a) => shownSymbol(a.el)))];
  if (pseudo.length) {
    const list = pseudo.slice(0, 4).join(', ') + (pseudo.length > 4 ? ', …' : '');
    return {
      smiles: '',
      atomCip: new Map(),
      bondCip: new Map(),
      warning: `No SMILES: the drawing has placeholders or text labels (${list}). Hover one and type a symbol to make it a real atom.`,
    };
  }
  const R = await loadRDKit();
  const full = (await expandAbbreviations(mol)).clone();
  // Dashed / dotted bonds (hydrogen bonds, partial bonds) are not part of the structure.
  for (const b of [...full.bonds.values()]) if (b.kind === 'dashed' || b.kind === 'dotted') full.removeBond(b.id);
  const rd = R.get_mol(toMolfileV3000(full));
  if (!rd) return null;
  try {
    // Group atoms added by the expansion come after the drawn atoms and get no labels here.
    const atomIds = [...full.atoms.keys()];
    const atomCip = new Map<number, string>();
    const bondCip = new Map<number, string>();
    const tags = JSON.parse(rd.get_stereo_tags()) as { CIP_atoms: [number, string][]; CIP_bonds: [number, number, string][] };
    for (const [idx, label] of tags.CIP_atoms) atomCip.set(atomIds[idx], label.replace(/[()]/g, ''));
    for (const [i, j, label] of tags.CIP_bonds) {
      const bond = mol.bondBetween(atomIds[i], atomIds[j]);
      if (bond) bondCip.set(bond.id, label.replace(/[()]/g, ''));
    }
    // η bonds have no SMILES representation; rather show nothing than a wrong structure.
    const smiles = mol.haptics.size ? '' : rd.get_smiles();
    const warning = mol.haptics.size ? 'No SMILES or InChI: η bonds cannot be expressed in them.' : undefined;
    let inchi = '';
    let inchiKey = '';
    if (!mol.haptics.size) {
      try {
        inchi = rd.get_inchi();
        inchiKey = inchi ? R.get_inchikey_for_inchi(inchi) : '';
      } catch {
        /* no InChI for this structure */
      }
    }
    return { smiles, atomCip, bondCip, inchi, inchiKey, warning };
  } finally {
    rd.delete();
  }
}

/** Largest relative deviation of a bond length from the median bond length (0 = all equal). */
function bondSpread(mol: Molecule): number {
  // Bonds to metals are laid out longer on purpose (coordination templates) and do not count.
  const l = [...mol.bonds.values()].filter((b) => !isMetal(mol.atom(b.a).el) && !isMetal(mol.atom(b.b).el)).map((b) => Math.hypot(mol.atom(b.a).x - mol.atom(b.b).x, mol.atom(b.a).y - mol.atom(b.b).y)).sort((x, y) => x - y);
  if (!l.length) return 0;
  const med = l[l.length >> 1] || 1;
  return Math.max(...l.map((x) => Math.abs(x / med - 1)));
}

/**
 * New 2D coordinates from RDKit. CoordGen is preferred (nicer rings and chains), but it can fail
 * on large fused macrocycles and leave bonds several times too long (Leon 2026-12-10); then
 * RDKit's own depictor is used when it does better.
 */
function freshLayout(rd: { set_new_coords(useCoordGen?: boolean): boolean; get_v3Kmolblock(): string }): Molecule {
  rd.set_new_coords(true);
  const coordgen = fromMolfileV3000(rd.get_v3Kmolblock());
  const bad = bondSpread(coordgen);
  if (bad < 0.8) return coordgen; // small distortions (crowded complexes) are fixed later
  rd.set_new_coords(false);
  const plain = fromMolfileV3000(rd.get_v3Kmolblock());
  return bondSpread(plain) < bad - 0.3 ? plain : coordgen;
}

/**
 * A Molfile (V2000 or V3000) with its own coordinates, e.g. pasted from another program.
 * V3000 is read directly; V2000 goes through RDKit. Returns null when it cannot be read.
 */
export async function molblockToMolecule(text: string): Promise<Molecule | null> {
  if (/\bV3000\b/.test(text)) {
    try {
      const m = fromMolfileV3000(text);
      if (m.atoms.size) return m;
    } catch {
      /* try RDKit */
    }
  }
  const R = await loadRDKit();
  const rd = R.get_mol(text);
  if (!rd) return null;
  try {
    const mol = fromMolfileV3000(rd.get_v3Kmolblock());
    // A Molfile without coordinates (all at 0,0) gets a fresh layout.
    const flat = [...mol.atoms.values()].every((a) => Math.abs(a.x) < 1e-6 && Math.abs(a.y) < 1e-6);
    return flat && mol.atoms.size > 1 ? freshLayout(rd) : mol;
  } finally {
    rd.delete();
  }
}

/** Parses SMILES and lays it out with RDKit's CoordGen. Returns null on a parse error. */
export async function smilesToMolecule(smiles: string): Promise<Molecule | null> {
  const R = await loadRDKit();
  const rd = R.get_mol(smiles.trim());
  if (!rd) return null;
  try {
    return layoutRd(rd, smiles);
  } finally {
    rd.delete();
  }
}

/**
 * A 3D structure (V3000 Molfile with all atoms, e.g. from perceive.ts) as a drawing: stereo
 * taken from the 3D coordinates, hydrogens folded into their atoms, new 2D layout. Atom ids
 * follow the order of the non-hydrogen atoms of the Molfile. Null when RDKit refuses it.
 */
export async function molblock3DToMolecule(molblock: string): Promise<Molecule | null> {
  const R = await loadRDKit();
  const rd = R.get_mol(molblock);
  if (!rd) return null;
  try {
    rd.remove_hs_in_place();
    return layoutRd(rd);
  } finally {
    rd.delete();
  }
}

/** New 2D layout of an RDKit molecule with CSZ's rules (coordination centres, cages, salts). */
function layoutRd(rd: NonNullable<ReturnType<RDKitModule['get_mol']>>, smiles = ''): Molecule {
  const mol = freshLayout(rd);
  layoutCages(mol);
  metallacyclopropanesToEta2(mol); // changes bonds: the index starts after it
  mol.indexed(() => finishLayout(mol, smiles));
  return mol;
}

/** Second half of the SMILES layout: metal centres, overlaps, straight bonds, salts side by side. */
function finishLayout(mol: Molecule, smiles: string): void {
  straightenCumulated(mol);
  const laidOut = layoutCoordinationCentres(mol, undefined, false, centreStereo(mol, smiles));
  clearMassNumbers(mol);
  straightenCumulated(mol);
  // Nearly vertical or horizontal bonds become exactly so (centres laid out on their template
  // already are).
  // Organic parts too (CoordGen sets fused rings such as caffeine's slightly askew).
  for (const part of components(mol, mol.atoms.keys())) {
    // Branches that run into each other (phenyls of neighbouring PPh3) are turned apart; the
    // metals and their donor atoms keep the template geometry.
    resolveOverlaps(mol, part, metalShell(mol, part));
    relieveCrowding(mol, part, metalShell(mol, part), 30, true);
    if (part.some((id) => laidOut.has(id))) continue;
    rotateAtoms(mol, part, straightenAngle(mol, part));
  }
  // Salts and mixtures: CoordGen packs the parts tightly, so that ions touch; they are
  // set side by side in the order written.
  const parts = components(mol, mol.atoms.keys()).sort((a, b) => Math.min(...a) - Math.min(...b));
  lineUpParts(mol, parts);
  placeCounterions(mol, parts);
}

/** @SP / @OH stereo of the SMILES, by atom id (atoms come in SMILES order, ids in that order). */
function centreStereo(mol: Molecule, smiles: string): Map<number, CentreStereo> | undefined {
  const marks = parseMetalStereo(smiles);
  if (!marks.length) return undefined;
  const ids = [...mol.atoms.keys()];
  const out = new Map<number, CentreStereo>();
  for (const st of marks) {
    const shape = stereoShape(st);
    const metal = ids[st.atom];
    if (!shape || metal === undefined) continue;
    const id = (k: number) => (st.neighbours[k] >= 0 ? ids[st.neighbours[k]] : -1);
    const trans = shape.trans.map(([x, y]) => [id(x), id(y)] as [number, number]).filter(([x, y]) => x >= 0 && y >= 0);
    const three = shape.chiral?.three.map(id) as [number, number, number] | undefined;
    out.set(metal, { trans, ...(shape.chiral && three && three.every((x) => x >= 0) ? { chiral: { ids: three, sign: shape.chiral.sign } } : {}) });
  }
  return out;
}

/**
 * "Clean structure": new 2D coordinates from RDKit (CoordGen) for the atoms `ids` (all
 * atoms when omitted), part by part. Selected metal centres are first set on their
 * coordination template; then metal centres with their directly bound atoms, and
 * selected atoms bonded to unselected ones, stay where they are; the other atoms are fitted
 * onto them (or, without such anchors, turned and moved to match their old place); stereo wedges are re-placed by RDKit for the new layout,
 * E/Z and R/S stay as drawn. Parts with η bonds keep their shape. A part that is cleaned
 * as a whole is then turned slightly (at most 15°, rigidly, metal geometry included) so that
 * nearly vertical or horizontal bonds become straight. Finally parts that now overlap are pushed apart. Returns how many parts were cleaned and skipped.
 */
export async function cleanStructure(mol: Molecule, ids?: Iterable<number>): Promise<{ cleaned: number; skipped: number }> {
  const R = await loadRDKit();
  return mol.indexed(() => cleanWith(R, mol, ids));
}

function cleanWith(R: RDKitModule, mol: Molecule, ids?: Iterable<number>): { cleaned: number; skipped: number } {
  const sel = new Set([...(ids ?? mol.atoms.keys())].filter((id) => mol.atoms.has(id)));
  // Each connected part touched by the selection is cleaned; with a partial selection RDKit lays
  // out only the selected atoms, and only the movable ones take the new positions.
  const parts = components(mol, mol.atoms.keys()).filter((p) => p.some((id) => sel.has(id)));
  let cleaned = 0;
  let skipped = 0;
  for (const part of parts) {
    if (part.length < 2) continue;
    const set = new Set(part);
    // A whole part (nothing outside the selection holds it) may be turned to straighten it.
    const whole = part.every((id) => sel.has(id));
    const straighten = () => {
      if (whole) rotateAtoms(mol, part, straightenAngle(mol, part));
    };
    // η-bound complexes: the metal and the bound π atoms (the ring) keep their drawn shape,
    // substituents on the rings and other ligands are laid out normally.
    const haptics = [...mol.haptics.values()].filter((h) => set.has(h.metal) || h.atoms.some((x) => set.has(x)));
    // Pinned atoms keep their place: everything outside the selection, selected atoms bonded
    // to unselected ones, and every metal centre with its directly bound atoms (the drawn
    // coordination geometry stays as it is).
    // Selected coordination centres (hand-drawn complexes too, and the placeholder M) are first
    // set on their template, with the longer M–L bonds (Leon 2026-12-08); then they stay put.
    const centres = new Set(part.filter((id) => sel.has(id) && isCentre(mol.atom(id).el)));
    if (centres.size && !haptics.length) layoutCoordinationCentres(mol, centres, true);
    const pinned = new Set<number>();
    for (const id of part) {
      const nb = mol.neighbors(id).map((a) => a.id);
      if (!sel.has(id) || nb.some((n) => !sel.has(n))) pinned.add(id);
      if (isCentre(mol.atom(id).el) && nb.length) {
        pinned.add(id);
        for (const n of nb) pinned.add(n);
      }
    }
    for (const h of haptics) {
      pinned.add(h.metal);
      for (const x of h.atoms) pinned.add(x);
      for (const n of mol.neighbors(h.metal)) pinned.add(n.id);
    }
    const free = part.filter((id) => !pinned.has(id));
    if (!free.length) {
      straighten();
      skipped++;
      continue;
    }
    // Only the selection is laid out (Leon 2026-12-08): unselected parts of the molecule do not
    // shape the new layout. The unselected atoms bonded directly to the selection come along as
    // anchors (they say which way the selection points), nothing further out.
    const shell = new Set(part.filter((id) => sel.has(id)));
    for (const id of [...shell]) for (const n of mol.neighbors(id)) shell.add(n.id);
    const sub = mol.subset(whole ? part : part.filter((id) => shell.has(id)));
    // RDKit has no η bonds: the rings are laid out on their own and only serve as anchors.
    sub.haptics.clear();
    // Hydrogen bonds and other dashed/dotted bonds are not part of the structure.
    for (const b of [...sub.bonds.values()]) if (b.kind === 'dashed' || b.kind === 'dotted') sub.removeBond(b.id);
    const order = [...sub.atoms.keys()];
    const rd = R.get_mol(toMolfileV3000(sub));
    if (!rd) {
      skipped++;
      continue;
    }
    let fresh: Molecule;
    try {
      fresh = freshLayout(rd);
    } finally {
      rd.delete();
    }
    const freshAtoms = [...fresh.atoms.values()];
    if (freshAtoms.length !== order.length) {
      skipped++;
      continue;
    }
    const idOf = new Map(freshAtoms.map((a, i) => [a.id, order[i]]));
    const freshPos = new Map(order.map((id, i) => [id, { x: freshAtoms[i].x, y: freshAtoms[i].y }]));
    const mirrored = new Set<number>();
    // Each connected group of movable atoms is fitted onto the pinned atoms it is bound to.
    for (const group of components(mol, free)) {
      const anchors = [...new Set(group.flatMap((id) => mol.neighbors(id).map((a) => a.id)).filter((n) => pinned.has(n) && set.has(n)))];
      // A group hanging on one pinned atom (a ligand's phenyls on its P, bound to the metal) is
      // turned so that the anchor's bonds to other pinned atoms keep their direction: the group
      // then points away from the metal as in the fresh layout, instead of into it.
      const outer = anchors.length === 1 ? mol.neighbors(anchors[0]).map((a) => a.id).filter((n) => pinned.has(n) && set.has(n) && !group.includes(n) && freshPos.has(n)) : [];
      const fitIds = anchors.length >= 2 ? anchors : outer.length ? [...anchors, ...outer] : [...group, ...anchors];
      const tryMirror = anchors.length >= 2 || outer.length > 0;
      let best: { pos: Map<number, { x: number; y: number }>; err: number; mirror: boolean } | null = null;
      for (const mirror of [false, true]) {
        const fp = (id: number) => {
          const p = freshPos.get(id)!;
          return mirror ? { x: p.x, y: -p.y } : p;
        };
        const f = rigidTransform(
          fitIds.map((id) => mol.atom(id)),
          fitIds.map(fp),
        );
        // One anchor: orientation from the whole group, then the anchor exactly in place.
        let shift = { x: 0, y: 0 };
        if (anchors.length === 1) {
          const q = f(fp(anchors[0]));
          shift = { x: mol.atom(anchors[0]).x - q.x, y: mol.atom(anchors[0]).y - q.y };
        }
        const pos = new Map(group.map((id) => {
          const q = f(fp(id));
          return [id, { x: q.x + shift.x, y: q.y + shift.y }] as const;
        }));
        // Prefer the orientation (or its mirror image) that does not run into the fixed atoms
        // (the metal of a complex, the rest of a ring), then the one closest to the drawing.
        let err = 0;
        for (const id of group) err += (pos.get(id)!.x - mol.atom(id).x) ** 2 + (pos.get(id)!.y - mol.atom(id).y) ** 2;
        for (const id of group) {
          const q = pos.get(id)!;
          for (const o of part) {
            if (!pinned.has(o) || anchors.includes(o)) continue;
            const dd = Math.hypot(q.x - mol.atom(o).x, q.y - mol.atom(o).y);
            if (dd < 1) err += 100 * (1 - dd) ** 2;
          }
        }
        if (!best || err < best.err - 1e-9) best = { pos, err, mirror };
        if (!tryMirror) break; // mirroring only matters when the group's orientation is fixed by two or more atoms
      }
      for (const [id, q] of best!.pos) {
        const a = mol.atom(id);
        a.x = q.x;
        a.y = q.y;
        // A fresh flat layout: depth left by a 3D rotation no longer applies.
        delete a.z;
        if (best!.mirror) mirrored.add(id);
      }
    }
    // Wedges: RDKit chooses them for the new layout (only where wedges or hashes were drawn,
    // and only at movable stereocentres); a mirrored group swaps wedge and hash. Wedges and
    // hashes at atoms that are no stereocentre (RDKit wedges nothing there) show perspective,
    // e.g. methyl groups on an arene in front of a metal: they stay as drawn (Leon 2026-12-10).
    const stereoCentres = new Set([...fresh.bonds.values()].filter((fb) => fb.stereo === 'wedge' || fb.stereo === 'hash').map((fb) => idOf.get(fb.a)!));
    for (const fb of fresh.bonds.values()) {
      const a = idOf.get(fb.a)!;
      const b = idOf.get(fb.b)!;
      if (pinned.has(a)) continue;
      const bond = mol.bondBetween(a, b);
      if (!bond || (bond.stereo !== 'wedge' && bond.stereo !== 'hash' && fb.stereo === 'none')) continue;
      if (bond.stereo !== 'wedge' && bond.stereo !== 'hash' && bond.stereo !== 'none') continue;
      if ((bond.stereo === 'wedge' || bond.stereo === 'hash') && fb.stereo === 'none' && !stereoCentres.has(bond.a)) continue;
      let st: 'wedge' | 'hash' | 'none' = fb.stereo === 'wedge' || fb.stereo === 'hash' ? fb.stereo : 'none';
      if (mirrored.has(a) && st !== 'none') st = st === 'wedge' ? 'hash' : 'wedge';
      bond.stereo = st;
      if (bond.stereo !== 'none') [bond.a, bond.b] = [a, b];
    }
    // Overlaps left after the layout (bulky ligands on a pinned metal centre) are turned apart.
    resolveOverlaps(mol, part, new Set([...pinned, ...metalShell(mol, part)]));
    relieveCrowding(mol, part, new Set([...pinned, ...metalShell(mol, part)]), 30, true);
    straighten();
    cleaned++;
  }
  // Parts of the drawing that now touch are moved apart (only when cleaning everything,
  // so a cleaned selection does not shove the rest around).
  if (!ids) separateParts(mol, components(mol, mol.atoms.keys()));
  return { cleaned, skipped };
}

/** Metal atoms of a part with their directly bound atoms (kept in place when resolving overlaps). */
function metalShell(mol: Molecule, part: number[]): Set<number> {
  const out = new Set<number>();
  for (const id of part) {
    if (!isMetal(mol.atom(id).el)) continue;
    out.add(id);
    for (const n of mol.neighbors(id)) out.add(n.id);
  }
  return out;
}

/** The drawing as RDKit sees it (groups expanded, hydrogen and partial bonds left out), or null. */
async function rdkitMol(mol: Molecule): Promise<{ R: RDKitModule; rd: NonNullable<ReturnType<RDKitModule['get_mol']>> } | null> {
  if (!mol.atoms.size || mol.haptics.size) return null;
  if ([...mol.atoms.values()].some((a) => !a.abbr && isPlaceholder(a.el))) return null;
  const R = await loadRDKit();
  const full = (await expandAbbreviations(mol)).clone();
  for (const b of [...full.bonds.values()]) if (b.kind === 'dashed' || b.kind === 'dotted') full.removeBond(b.id);
  const rd = R.get_mol(toMolfileV3000(full));
  return rd ? { R, rd } : null;
}

/**
 * Substructure matches of each SMARTS pattern, as atom ids of the drawing (atoms added by
 * expanding group labels are left out); null where RDKit cannot take the structure.
 */
export async function substructureMatches(mol: Molecule, patterns: string[]): Promise<number[][][] | null> {
  if (!mol.atoms.size || mol.haptics.size) return null;
  if ([...mol.atoms.values()].some((a) => !a.abbr && isPlaceholder(a.el))) return null;
  const R = await loadRDKit();
  const full = (await expandAbbreviations(mol)).clone();
  for (const b of [...full.bonds.values()]) if (b.kind === 'dashed' || b.kind === 'dotted') full.removeBond(b.id);
  const rd = R.get_mol(toMolfileV3000(full));
  if (!rd) return null;
  const ids = [...full.atoms.keys()];
  try {
    return patterns.map((smarts) => {
      const qm = R.get_qmol(smarts);
      if (!qm) return [];
      try {
        const raw = JSON.parse(rd.get_substruct_matches(qm)) as { atoms: number[] }[] | Record<string, never>;
        if (!Array.isArray(raw)) return [];
        return raw.map((m) => m.atoms.map((i) => ids[i]).filter((id) => id !== undefined && mol.atoms.has(id))).filter((m) => m.length);
      } finally {
        qm.delete();
      }
    });
  } finally {
    rd.delete();
  }
}

/** Molecular properties from RDKit (Crippen logP and MR, TPSA, H-bond donors and acceptors...). */
export interface Descriptors {
  logP: number;
  mr: number;
  tpsa: number;
  hbd: number;
  hba: number;
  lipinskiHbd: number;
  lipinskiHba: number;
  rotatable: number;
  heavyAtoms: number;
  fsp3: number;
  rings: number;
  aromaticRings: number;
  stereocentres: number;
  unspecifiedStereocentres: number;
  amw: number;
}

/** RDKit descriptors of the structure, or null where RDKit cannot take it (η bonds, placeholders). */
export async function descriptors(mol: Molecule): Promise<Descriptors | null> {
  const got = await rdkitMol(mol);
  if (!got) return null;
  try {
    const d = JSON.parse(got.rd.get_descriptors()) as Record<string, number>;
    return {
      logP: d.CrippenClogP,
      mr: d.CrippenMR,
      tpsa: d.tpsa,
      hbd: d.NumHBD,
      hba: d.NumHBA,
      lipinskiHbd: d.lipinskiHBD,
      lipinskiHba: d.lipinskiHBA,
      rotatable: d.NumRotatableBonds,
      heavyAtoms: d.NumHeavyAtoms,
      fsp3: d.FractionCSP3,
      rings: d.NumRings,
      aromaticRings: d.NumAromaticRings,
      stereocentres: d.NumAtomStereoCenters,
      unspecifiedStereocentres: d.NumUnspecifiedAtomStereoCenters,
      amw: d.amw,
    };
  } finally {
    got.rd.delete();
  }
}

/** Identity keys of one structure, for finding duplicates, stereoisomers and tautomers. */
export interface StructureKeys {
  /** Canonical isomeric SMILES: equal = the same compound. */
  smiles: string;
  /** Canonical SMILES without stereo: equal = stereoisomers (or the same compound). */
  flat: string;
  /** Standard InChI (mobile H for heteroatom tautomers). */
  inchi: string;
  /** Non-standard InChI with keto-enol and 1,5-tautomerism (-KET -15T). */
  inchiTaut: string;
  /** Canonical SMILES of the heavy-atom skeleton with single bonds: equal + same formula = H and double bonds moved. */
  skeleton: string;
}

export async function structureKeys(mol: Molecule): Promise<StructureKeys | null> {
  const got = await rdkitMol(mol);
  if (!got) return null;
  const { R, rd } = got;
  try {
    const keys: StructureKeys = { smiles: rd.get_smiles(), flat: rd.get_smiles(JSON.stringify({ doIsomericSmiles: false })), inchi: '', inchiTaut: '', skeleton: '' };
    try {
      keys.inchi = rd.get_inchi();
      keys.inchiTaut = rd.get_inchi('-KET -15T');
    } catch {
      /* no InChI for this structure */
    }
    const flatMol = (await expandAbbreviations(mol)).clone();
    for (const b of [...flatMol.bonds.values()]) {
      if (b.kind === 'dashed' || b.kind === 'dotted') flatMol.removeBond(b.id);
      else (b.order = 1), (b.stereo = 'none');
    }
    for (const a of flatMol.atoms.values()) (a.hCount = undefined), (a.radical = undefined);
    const sk = R.get_mol(toMolfileV3000(flatMol));
    if (sk) {
      keys.skeleton = sk.get_smiles(JSON.stringify({ doIsomericSmiles: false }));
      sk.delete();
    }
    return keys;
  } finally {
    rd.delete();
  }
}
