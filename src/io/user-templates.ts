import { parseCsz, serializeCsz } from './csz';
import type { Molecule } from '../model/molecule';

/**
 * The user's own templates: drawings saved under a name, kept in this browser only
 * (localStorage). They never leave the device, except as a file the user exports on purpose
 * (to keep a copy or move them to another browser) and imports again.
 */
export interface UserTemplate {
  name: string;
  /** Group in the library ("Ligands", "Protecting groups"...); empty = no group. */
  category?: string;
  /** The drawing as a .csz document. */
  csz: string;
}

const STORE = 'csz.templates';
export const TEMPLATES_FORMAT = 'csz-templates';

let templates: UserTemplate[] = [];

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** Only entries that hold a readable drawing with at least one atom. */
function valid(list: unknown): UserTemplate[] {
  if (!Array.isArray(list)) return [];
  const out: UserTemplate[] = [];
  for (const t of list) {
    if (!t || typeof t !== 'object') continue;
    const { name, csz, category } = t as Partial<UserTemplate>;
    if (typeof name !== 'string' || !name.trim() || typeof csz !== 'string') continue;
    try {
      if (!parseCsz(csz).molecule.atoms.size) continue;
    } catch {
      continue;
    }
    const cat = typeof category === 'string' ? category.trim().slice(0, 40) : '';
    out.push({ name: name.trim().slice(0, 60), ...(cat ? { category: cat } : {}), csz });
  }
  return out;
}

export function loadTemplates(): UserTemplate[] {
  try {
    templates = valid(JSON.parse(storage()?.getItem(STORE) ?? '[]'));
  } catch {
    templates = [];
  }
  return templates;
}

export function userTemplates(): UserTemplate[] {
  return templates;
}

function persist(): boolean {
  try {
    storage()?.setItem(STORE, JSON.stringify(templates));
    return true;
  } catch {
    return false; // storage full or blocked: the templates stay for this session
  }
}

/** Saves a drawing under a name; a template of the same name is replaced. Returns false when it could not be stored permanently. */
export function saveTemplate(name: string, mol: Molecule, category = ''): boolean {
  const n = name.trim().slice(0, 60);
  if (!n || !mol.atoms.size) return false;
  const cat = category.trim().slice(0, 40);
  const entry: UserTemplate = { name: n, ...(cat ? { category: cat } : {}), csz: serializeCsz(mol) };
  const i = templates.findIndex((t) => t.name === n);
  if (i >= 0) templates[i] = entry;
  else templates.push(entry);
  return persist();
}

/** Renames a template and/or moves it to another group; a template already called `name` is replaced. */
export function renameTemplate(old: string, name: string, category = ''): boolean {
  const t = templates.find((x) => x.name === old);
  const n = name.trim().slice(0, 60);
  if (!t || !n) return false;
  const cat = category.trim().slice(0, 40);
  templates = templates.filter((x) => x === t || x.name !== n);
  t.name = n;
  if (cat) t.category = cat;
  else delete t.category;
  return persist();
}

/** The groups in use, sorted. */
export function templateCategories(): string[] {
  return [...new Set(templates.map((t) => t.category).filter((c): c is string => !!c))].sort((a, b) => a.localeCompare(b));
}

export function deleteTemplate(name: string): void {
  templates = templates.filter((t) => t.name !== name);
  persist();
}

export function templateMolecule(t: UserTemplate): Molecule {
  return parseCsz(t.csz).molecule;
}

/** The whole library (every template with its group) as one file the user can keep or take to another browser. */
export function exportTemplates(): string {
  return JSON.stringify({ format: TEMPLATES_FORMAT, version: 1, templates }, null, 1);
}

/** Adds the templates of an exported file; same names are replaced. Returns how many were read. */
export function importTemplates(text: string): number {
  const doc = JSON.parse(text) as { format?: string; templates?: unknown };
  if (doc?.format !== TEMPLATES_FORMAT) throw new Error('Not a CSZ templates file');
  const list = valid(doc.templates);
  for (const t of list) {
    const i = templates.findIndex((x) => x.name === t.name);
    if (i >= 0) templates[i] = t;
    else templates.push(t);
  }
  persist();
  return list.length;
}
