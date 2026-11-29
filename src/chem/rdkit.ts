/**
 * Chemistry core: RDKit.js (BSD-3-Clause), lazy-loaded on first use.
 * The WebAssembly binary is bundled with the app; nothing is fetched from the network.
 */
import type { MainModule as RDKitModule } from '@rdkit/rdkit';
import { Molecule } from '../model/molecule';
import { fromMolfileV3000, toMolfileV3000 } from '../io/molfile';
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

/** Runs RDKit on the drawing: canonical SMILES and CIP labels (new CIP labeller). */
export async function analyse(mol: Molecule): Promise<Analysis | null> {
  if (mol.atoms.size === 0) return { smiles: '', atomCip: new Map(), bondCip: new Map() };
  const R = await loadRDKit();
  const rd = R.get_mol(toMolfileV3000(mol));
  if (!rd) return null;
  try {
    const atomIds = [...mol.atoms.keys()];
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
