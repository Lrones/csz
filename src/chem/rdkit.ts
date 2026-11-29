/**
 * Chemistry core: RDKit.js (BSD-3-Clause), lazy-loaded on first use.
 * The WebAssembly binary is bundled with the app; nothing is fetched from the network.
 */
import type { MainModule as RDKitModule } from '@rdkit/rdkit';
import { Molecule } from '../model/molecule';
import { fromMolfileV3000, toMolfileV3000 } from '../io/molfile';
import { abbreviation } from '../model/abbreviations';
import { tidyMetalCentres } from '../model/layout';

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
    atom.hCount = undefined;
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
    const warning = mol.haptics.size ? 'No SMILES: η bonds cannot be expressed in SMILES.' : undefined;
    return { smiles, atomCip, bondCip, warning };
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
    rd.set_new_coords(true);
    const mol = fromMolfileV3000(rd.get_v3Kmolblock());
    tidyMetalCentres(mol);
    return mol;
  } finally {
    rd.delete();
  }
}
