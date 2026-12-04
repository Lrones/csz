import { beforeEach, describe, expect, it } from 'vitest';
import { Molecule } from '../src/model/molecule';
import {
  deleteTemplate,
  exportTemplates,
  importTemplates,
  loadTemplates,
  renameTemplate,
  saveTemplate,
  templateCategories,
  templateMolecule,
  userTemplates,
} from '../src/io/user-templates';

class MemStorage {
  data = new Map<string, string>();
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
}

function pyridine(): Molecule {
  const m = new Molecule();
  const ids = ['N', 'C', 'C', 'C', 'C', 'C'].map((el, i) => m.addAtom(el, Math.cos((i * Math.PI) / 3), Math.sin((i * Math.PI) / 3)).id);
  ids.forEach((id, i) => m.addBond(id, ids[(i + 1) % 6], i % 2 ? 1 : 2));
  return m;
}

describe('template library', () => {
  beforeEach(() => {
    (globalThis as { localStorage?: unknown }).localStorage = new MemStorage();
    loadTemplates();
  });

  it('saves, groups, renames and deletes templates in browser storage', () => {
    expect(saveTemplate('Pyridine', pyridine(), 'Ligands')).toBe(true);
    saveTemplate('Ring', pyridine());
    expect(loadTemplates().map((t) => t.name)).toEqual(['Pyridine', 'Ring']);
    expect(templateCategories()).toEqual(['Ligands']);
    expect(templateMolecule(userTemplates()[0]).atoms.size).toBe(6);
    renameTemplate('Ring', 'Benzene-like', 'Rings');
    expect(loadTemplates().map((t) => [t.name, t.category])).toEqual([
      ['Pyridine', 'Ligands'],
      ['Benzene-like', 'Rings'],
    ]);
    deleteTemplate('Pyridine');
    expect(loadTemplates().map((t) => t.name)).toEqual(['Benzene-like']);
  });

  it('exports the whole library as one file and imports it again (round trip)', () => {
    saveTemplate('Pyridine', pyridine(), 'Ligands');
    saveTemplate('Other', pyridine());
    const file = exportTemplates();
    (globalThis as { localStorage?: unknown }).localStorage = new MemStorage();
    loadTemplates();
    expect(importTemplates(file)).toBe(2);
    expect(userTemplates().map((t) => [t.name, t.category])).toEqual([
      ['Pyridine', 'Ligands'],
      ['Other', undefined],
    ]);
    expect(templateMolecule(userTemplates()[0]).bonds.size).toBe(6);
    expect(() => importTemplates('{"format":"something"}')).toThrow();
  });
});
