import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appleKeys, clipboardHtml, cszFromHtml, isApple, pastedKind, smilesWord } from '../src/io/clipboard';
import { Autosave, backupAge, type Backup, type BackupStore } from '../src/io/autosave';
import { parseCsz, serializeCsz } from '../src/io/csz';
import { resetScale, scaleObjects, selectionBox } from '../src/editor/align';
import { dropGroup, expandToGroups, groupSelection, listGroups, restack, restackStep, selectGroup, ungroupSelection, type SelectionSets } from '../src/editor/groups';
import { stackedLayers } from '../src/model/stacking';
import { Molecule } from '../src/model/molecule';
import { renderBody, textBoxExtent } from '../src/render/render';
import { STYLES } from '../src/render/style';
import { HISTORY_LIMIT } from '../src/editor/editor';

const style = STYLES[0];
const len = (m: Molecule, id: number) => {
  const b = m.bonds.get(id)!;
  return Math.hypot(m.atom(b.a).x - m.atom(b.b).x, m.atom(b.a).y - m.atom(b.b).y);
};

describe('system clipboard: what pasted text holds', () => {
  it('recognises CSZ, CDXML, SVG, Molfiles, InChI and SMILES', () => {
    expect(pastedKind(serializeCsz(new Molecule()))).toBe('csz');
    expect(pastedKind('<?xml version="1.0"?><CDXML CreationProgram="x"><page/></CDXML>')).toBe('cdxml');
    expect(pastedKind('<svg xmlns="http://www.w3.org/2000/svg"></svg>')).toBe('svg');
    expect(pastedKind('\n  RDKit\n\n  0  0  0  0  0  0  0  0  0  0999 V3000\nM  END\n')).toBe('molfile');
    expect(pastedKind('\n\n\n  2  1  0  0  0  0  0  0  0  0999 V2000\nM  END')).toBe('molfile');
    expect(pastedKind('InChI=1S/CH4/h1H4')).toBe('inchi');
    expect(pastedKind('CC(=O)Oc1ccccc1C(=O)O')).toBe('smiles');
    expect(pastedKind('  ')).toBe('none');
  });

  it('takes the SMILES word of a line and leaves names and prose alone', () => {
    expect(smilesWord('c1ccccc1C(=O)O benzoic acid')).toBe('c1ccccc1C(=O)O');
    expect(smilesWord('[Na+].[Cl-]')).toBe('[Na+].[Cl-]');
    expect(smilesWord('N->[Pt](Cl)(Cl)<-N')).toBe('N->[Pt](Cl)(Cl)<-N');
    expect(smilesWord('Cl')).toBe('Cl');
    expect(smilesWord('Hello world')).toBeNull();
    expect(smilesWord('Benzene')).toBeNull();
    expect(smilesWord('aspirin')).toBeNull();
    expect(smilesWord('12345')).toBeNull();
  });

  it('carries the CSZ data in the HTML picture, unchanged (another CSZ window gets it back)', () => {
    const m = new Molecule();
    const a = m.addAtom('C', 0, 0);
    const b = m.addAtom('O', 1, 0);
    m.addBond(a.id, b.id, 2);
    m.addText(0, 1, 'yield: 85 % – α "quoted" <b>');
    const csz = serializeCsz(m, { style: 'acs' });
    const html = clipboardHtml('data:image/png;base64,AAAA', 72, 36, csz, 'Chemical structure');
    expect(html).toContain('width="96" height="48"');
    expect(html).toContain('width:72.0pt');
    const back = cszFromHtml(`<meta charset="utf-8">${html}`);
    expect(back).toBe(csz);
    const mol = parseCsz(back!).molecule;
    expect(mol.atoms.size).toBe(2);
    expect([...mol.texts.values()][0].text).toBe('yield: 85 % – α "quoted" <b>');
    expect(cszFromHtml('<img src="x.png">')).toBeNull();
  });

  it('shows Apple key names on Apple devices only', () => {
    expect(isApple('MacIntel')).toBe(true);
    expect(isApple('iPad')).toBe(true);
    expect(isApple('Win32')).toBe(false);
    expect(appleKeys('Undo (Ctrl+Z) · Ctrl+Shift+G ungroups')).toBe('Undo (⌘Z) · ⌘Shift+G ungroups');
    expect(appleKeys('tangent: Ctrl/⌘ held')).toBe('tangent: ⌘ held');
    expect(appleKeys('Ctrl')).toBe('⌘');
  });
});

describe('autosave in this browser', () => {
  class MemoryStore implements BackupStore {
    data: Backup | null = null;
    writes = 0;
    async read() {
      return this.data;
    }
    async write(b: Backup) {
      this.writes++;
      this.data = b;
    }
    async clear() {
      this.data = null;
    }
  }
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('writes once after a burst of changes, and removes the backup of an empty drawing', async () => {
    const store = new MemoryStore();
    let drawing: string | null = 'A';
    const save = new Autosave(store, () => drawing, 500, () => 1000);
    save.changed();
    save.changed();
    drawing = 'B';
    save.changed();
    expect(store.writes).toBe(0);
    await vi.advanceTimersByTimeAsync(600);
    expect(store.writes).toBe(1);
    expect(store.data).toEqual({ csz: 'B', time: 1000 });
    // Unchanged drawing: no second write.
    save.changed();
    await vi.advanceTimersByTimeAsync(600);
    expect(store.writes).toBe(1);
    drawing = null;
    await save.flush();
    expect(store.data).toBeNull();
  });

  it('restores the last backup, and writes nothing while switched off', async () => {
    const store = new MemoryStore();
    store.data = { csz: 'old', time: 5 };
    const save = new Autosave(store, () => 'new', 100);
    expect(await save.restore()).toEqual({ csz: 'old', time: 5 });
    save.enabled = false;
    save.changed();
    await vi.advanceTimersByTimeAsync(200);
    expect(store.data?.csz).toBe('old');
    await save.clear();
    expect(store.data).toBeNull();
    expect(new Autosave(null, () => 'x').available).toBe(false);
  });

  it('says how old a backup is', () => {
    const now = new Date(2026, 11, 13, 14, 0).getTime();
    expect(backupAge(now - 20_000, now)).toBe('just now');
    expect(backupAge(now - 5 * 60_000, now)).toBe('5 min ago');
    expect(backupAge(new Date(2026, 11, 13, 9, 5).getTime(), now)).toBe('today 09:05');
    expect(backupAge(new Date(2026, 11, 12, 18, 30).getTime(), now)).toBe('yesterday 18:30');
  });
});

describe('undo history', () => {
  it('keeps a bounded number of steps', () => {
    expect(HISTORY_LIMIT).toBeGreaterThanOrEqual(100);
    expect(HISTORY_LIMIT).toBeLessThanOrEqual(1000);
  });
});

describe('scaling (structures too)', () => {
  function scene() {
    const m = new Molecule();
    const a = m.addAtom('C', 0, 0);
    const b = m.addAtom('C', 1, 0);
    const c = m.addAtom('O', 1.5, 0.866);
    const ab = m.addBond(a.id, b.id);
    m.addBond(b.id, c.id);
    const t = m.addText(3, 0, 'reflux');
    const ar = m.addArrow('forward', 4, 0, 6, 0);
    const sh = m.addShape('rect', -1, -1, 2, 2, { radius: 0.2 });
    return { m, a, b, c, ab, t, ar, sh };
  }

  it('scales bond lengths, arrows and shapes about the middle; letters keep their size', () => {
    const { m, ab, t, ar, sh } = scene();
    const w0 = (() => {
      const e = textBoxExtent(t, style);
      return e.x2 - e.x1;
    })();
    const r = scaleObjects(m, style, null, 1.5);
    expect(r.objects).toBeGreaterThan(0);
    expect(r.bonds).toBe(2);
    expect(len(m, ab.id)).toBeCloseTo(1.5, 6);
    expect(Math.hypot(ar.x2 - ar.x1, ar.y2 - ar.y1)).toBeCloseTo(3, 6);
    expect(sh.x2 - sh.x1).toBeCloseTo(4.5, 6);
    expect(sh.radius).toBeCloseTo(0.3, 6);
    const e = textBoxExtent(t, style);
    expect(e.x2 - e.x1).toBeCloseTo(w0, 6);
  });

  it('scales only the selection, about a given corner, within 10–1000 %', () => {
    const { m, a, b, c, ab, ar } = scene();
    const before = { ...ar };
    scaleObjects(m, style, { atoms: [a.id, b.id, c.id], arrows: [], texts: [], shapes: [] }, 2, { x: 0, y: 0 });
    expect(m.atom(a.id)).toMatchObject({ x: 0, y: 0 });
    expect(m.atom(b.id).x).toBeCloseTo(2, 6);
    expect(len(m, ab.id)).toBeCloseTo(2, 6);
    expect(ar.x1).toBe(before.x1);
    scaleObjects(m, style, { atoms: [a.id, b.id], arrows: [], texts: [], shapes: [] }, 0.0001, { x: 0, y: 0 });
    expect(len(m, ab.id)).toBeCloseTo(0.2, 6); // clamped to 10 %
    expect(selectionBox(m, style, { atoms: [], arrows: [ar.id], texts: [], shapes: [] })).not.toBeNull();
  });
});

describe('back to the journal size', () => {
  it('sets scaled structures back to the style bond length; the scheme around keeps its proportions', () => {
    const m = new Molecule();
    const a = m.addAtom('C', 0, 0);
    const b = m.addAtom('C', 1, 0);
    const ab = m.addBond(a.id, b.id);
    const ar = m.addArrow('forward', 2, 0, 4, 0);
    scaleObjects(m, style, null, 1.6);
    expect(len(m, ab.id)).toBeCloseTo(1.6, 6);
    expect(resetScale(m, style, null)).toBe(1);
    expect(len(m, ab.id)).toBeCloseTo(1, 6);
    expect(Math.hypot(ar.x2 - ar.x1, ar.y2 - ar.y1)).toBeCloseTo(2, 6);
    expect(resetScale(m, style, null)).toBe(0); // already journal size
  });

  it('structures of different sizes are each set back on their own', () => {
    const m = new Molecule();
    const a = m.addAtom('C', 0, 0);
    const b = m.addAtom('O', 2, 0);
    const c = m.addAtom('C', 5, 0);
    const d = m.addAtom('N', 5.5, 0);
    const ab = m.addBond(a.id, b.id);
    const cd = m.addBond(c.id, d.id);
    expect(resetScale(m, style, { atoms: [a.id, b.id, c.id, d.id], arrows: [], texts: [], shapes: [] })).toBe(2);
    expect(len(m, ab.id)).toBeCloseTo(1, 6);
    expect(len(m, cd.id)).toBeCloseTo(1, 6);
  });
});

describe('journal size with a selection', () => {
  it('scales only the selected atoms of a partly selected structure', () => {
    const m = new Molecule();
    const a = m.addAtom('C', 0, 0);
    const b = m.addAtom('C', 2, 0);
    const c = m.addAtom('C', 4, 0);
    const ab = m.addBond(a.id, b.id);
    const bc = m.addBond(b.id, c.id);
    const other = m.addAtom('N', 10, 0);
    const o2 = m.addAtom('O', 12, 0);
    const no = m.addBond(other.id, o2.id);
    expect(resetScale(m, style, { atoms: [a.id, b.id], arrows: [], texts: [], shapes: [] })).toBe(1);
    expect(len(m, ab.id)).toBeCloseTo(1, 6);
    expect(m.atom(c.id).x).toBe(4); // not selected: stays
    expect(len(m, no.id)).toBe(2);
    expect(len(m, bc.id)).not.toBeCloseTo(1, 3);
  });
});

describe('one level forward and back', () => {
  it('moves past one object at a time; the structures are one fixed level', () => {
    const m = new Molecule();
    const a = m.addAtom('C', 0, 0);
    const t1 = m.addText(0, 0, 'a'); // over (1)
    const t2 = m.addText(1, 0, 'b'); // over (1), after t1
    const sh = m.addShape('rect', 0, 0, 1, 1); // under (−1)
    const one = (texts: number[], shapes: number[] = []) => ({ atoms: [], texts, arrows: [], shapes });
    const seq = () =>
      stackedLayers(m, (k, o) => `${k}${(o as { id: number }).id}`);
    expect(restackStep(m, one([], [sh.id]), 1)).toBe(1); // shape passes the structures
    expect(seq().under).toEqual([]);
    expect(seq().over[0]).toBe(`shape${sh.id}`);
    expect(restackStep(m, one([], [sh.id]), 1)).toBe(1); // then passes t1
    expect(seq().over).toEqual([`text${t1.id}`, `shape${sh.id}`, `text${t2.id}`]);
    expect(restackStep(m, one([t2.id]), 1)).toBe(0); // already in front
    expect(restackStep(m, { atoms: [a.id], texts: [], arrows: [], shapes: [] }, 1)).toBe(1); // structures pass t1
    expect(seq().under).toEqual([`text${t1.id}`]);
  });
});

describe('opened groups', () => {
  it('an opened group is not expanded, others still are', () => {
    const m = new Molecule();
    const t1 = m.addText(0, 0, 'a');
    const t2 = m.addText(1, 0, 'b');
    const t3 = m.addText(3, 0, 'c');
    const t4 = m.addText(4, 0, 'd');
    const mk = (...ids: number[]): SelectionSets => ({ atoms: new Set(), texts: new Set(ids), arrows: new Set(), shapes: new Set(), curves: new Set() });
    const g1 = groupSelection(m, mk(t1.id, t2.id), 2)!;
    groupSelection(m, mk(t3.id, t4.id), 2);
    const sel = mk(t1.id, t3.id);
    expandToGroups(m, sel, g1);
    expect([...sel.texts].sort()).toEqual([t1.id, t3.id, t4.id].sort());
  });
});

describe('groups and stacking order', () => {
  it('lists the groups with their object count and selects one', () => {
    const m = new Molecule();
    const a = m.addAtom('C', 0, 0);
    const b = m.addAtom('O', 1, 0);
    m.addBond(a.id, b.id);
    const t = m.addText(0, 1, 'x');
    const ar = m.addArrow('forward', 3, 0, 5, 0);
    const sel: SelectionSets = { atoms: new Set([a.id, b.id]), texts: new Set([t.id]), arrows: new Set(), shapes: new Set(), curves: new Set() };
    const g = groupSelection(m, sel, 2)!;
    const g2 = groupSelection(m, { atoms: new Set(), texts: new Set(), arrows: new Set([ar.id]), shapes: new Set(), curves: new Set() }, 2);
    expect(g2).not.toBeNull();
    expect(listGroups(m)).toEqual([
      { id: g, objects: 2 },
      { id: g2, objects: 1 },
    ]);
    const pick: SelectionSets = { atoms: new Set(), texts: new Set(), arrows: new Set([ar.id]), shapes: new Set(), curves: new Set() };
    selectGroup(m, pick, g);
    expect([...pick.atoms].sort()).toEqual([a.id, b.id].sort());
    expect(pick.texts.has(t.id)).toBe(true);
    expect(pick.arrows.size).toBe(0);
  });

  function figure() {
    const m = new Molecule();
    const a = m.addAtom('C', 0, 0);
    const b = m.addAtom('O', 1, 0);
    m.addBond(a.id, b.id);
    const t = m.addText(0, 1, '1');
    const sh = m.addShape('rect', -1, -1, 2, 2, { fill: '#ffeeaa' });
    const ar = m.addArrow('forward', 3, 0, 5, 0);
    return { m, a, b, t, sh, ar };
  }
  const sets = (s: Partial<Record<keyof SelectionSets, number[]>>): SelectionSets => ({
    atoms: new Set(s.atoms ?? []),
    texts: new Set(s.texts ?? []),
    arrows: new Set(s.arrows ?? []),
    shapes: new Set(s.shapes ?? []),
    curves: new Set(s.curves ?? []),
  });

  it('a click on one member selects the whole group; ungroup dissolves it', () => {
    const { m, a, b, t, ar } = figure();
    const id = groupSelection(m, sets({ atoms: [a.id, b.id], texts: [t.id] }), 2);
    expect(id).not.toBeNull();
    const sel = sets({ texts: [t.id] });
    expect(expandToGroups(m, sel)).toBe(true);
    expect([...sel.atoms].sort()).toEqual([a.id, b.id].sort());
    expect(sel.arrows.has(ar.id)).toBe(false);
    dropGroup(m, sel, id!);
    expect(sel.atoms.size + sel.texts.size).toBe(0);
    expect(groupSelection(m, sets({ texts: [t.id] }), 1)).toBeNull();
    expect(ungroupSelection(m, sets({ atoms: [a.id] }))).toBe(1);
    expect(m.atom(a.id).group).toBeUndefined();
    expect(m.texts.get(t.id)!.group).toBeUndefined();
  });

  it('a new group takes members out of their old group', () => {
    const { m, a, b, t, ar, sh } = figure();
    const g1 = groupSelection(m, sets({ atoms: [a.id, b.id], texts: [t.id] }), 2)!;
    const g2 = groupSelection(m, sets({ texts: [t.id], arrows: [ar.id] }), 2)!;
    expect(m.texts.get(t.id)!.group).toBe(g2);
    // The rest of the old group is dissolved (a group needs its members).
    expect(m.atom(a.id).group).toBeUndefined();
    expect(sh.group).toBeUndefined();
    expect(g1).not.toBe(g2);
  });

  it('groups and order survive a .csz round trip; a pasted copy gets groups of its own', () => {
    const { m, a, b, t, sh } = figure();
    const g = groupSelection(m, sets({ atoms: [a.id, b.id], shapes: [sh.id] }), 2)!;
    restack(m, { atoms: [], arrows: [], texts: [], shapes: [sh.id] }, 1);
    const back = parseCsz(serializeCsz(m)).molecule;
    expect(back.atom(a.id).group).toBe(g);
    expect(back.shapes.get(sh.id)!.group).toBe(g);
    expect(back.shapes.get(sh.id)!.order).toBeGreaterThan(0);
    expect(back.texts.get(t.id)!.group).toBeUndefined();
    // New ids never collide with a group id.
    expect(back.newId()).toBeGreaterThan(g);
    const ids = back.merge(m.clone(), 5, 0);
    const pastedGroup = back.atom(ids[0]).group;
    expect(pastedGroup).toBeDefined();
    expect(pastedGroup).not.toBe(g);
  });

  it('bring to front puts a shape over the structure; send to back puts text under it', () => {
    const { m, sh, t, ar } = figure();
    const order = () => stackedLayers(m, (kind, o) => `${kind}:${(o as { id: number }).id}`);
    expect(order().under).toEqual([`shape:${sh.id}`]);
    expect(order().over).toEqual([`text:${t.id}`, `arrow:${ar.id}`]);
    restack(m, { atoms: [], arrows: [], texts: [], shapes: [sh.id] }, 1);
    expect(order().under).toEqual([]);
    expect(order().over.at(-1)).toBe(`shape:${sh.id}`);
    restack(m, { atoms: [], arrows: [], texts: [t.id], shapes: [] }, -1);
    expect(order().under).toEqual([`text:${t.id}`]);
    // In the drawing: the filled frame now comes after the bond (on top).
    const svg = renderBody(m, { style, colors: 'mono', dativeArrows: true, aromaticCircles: false, lonePairs: 'off' });
    expect(svg.indexOf('#ffeeaa')).toBeGreaterThan(svg.indexOf('<line'));
  });

  it('with only a structure selected, front/back moves the other objects past it', () => {
    const { m, a, sh, t } = figure();
    restack(m, { atoms: [a.id], arrows: [], texts: [], shapes: [] }, 1);
    expect(t.order).toBeLessThan(0);
    expect(sh.order ?? -1).toBeLessThan(0);
    restack(m, { atoms: [a.id], arrows: [], texts: [], shapes: [] }, -1);
    expect(sh.order).toBeGreaterThan(0);
  });
});
