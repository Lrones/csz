import { describe, expect, it } from 'vitest';
import { parseCsz, serializeCsz } from '../src/io/csz';
import { Molecule } from '../src/model/molecule';
import { addNumbers, numberOf, renumber, structuresOf } from '../src/editor/numbers';
import { arrangeScheme } from '../src/editor/arrange';
import { renderBody, textBoxExtent } from '../src/render/render';
import { outlineText } from '../src/render/outline';
import { STYLES } from '../src/render/style';

const style = STYLES[0];

/** A short chain (three carbons) starting at (x, y). */
function chain(m: Molecule, x: number, y: number): number[] {
  const a = m.addAtom('C', x, y);
  const b = m.addAtom('C', x + 0.87, y - 0.5);
  const c = m.addAtom('O', x + 1.73, y);
  m.addBond(a.id, b.id);
  m.addBond(b.id, c.id);
  return [a.id, b.id, c.id];
}

describe('compound numbers', () => {
  it('go under each structure, bold and centred, numbered in reading order', () => {
    const m = new Molecule();
    const right = chain(m, 5, 0);
    const left = chain(m, 0, 0.3);
    const below = chain(m, 0, 4);
    // Three different compounds (the same one twice would share its number).
    m.atom(right[2]).el = 'N';
    m.atom(below[2]).el = 'S';
    const added = addNumbers(m, style);
    expect(added).toHaveLength(3);
    expect(numberOf(m, left)!.text).toBe('1');
    expect(numberOf(m, right)!.text).toBe('2');
    expect(numberOf(m, below)!.text).toBe('3');
    // Numbers of one row share a line, below both structures.
    expect(numberOf(m, left)!.y).toBeCloseTo(numberOf(m, right)!.y);
    const n = numberOf(m, left)!;
    const e = textBoxExtent(n, style);
    expect((e.x1 + e.x2) / 2 / style.bondLength).toBeCloseTo(n.x);
    const svg = renderBody(m, { style, colors: 'mono', dativeArrows: true });
    expect(svg).toContain('font-weight="bold"');
    // No second number for a structure that has one.
    expect(addNumbers(m, style)).toHaveLength(0);
  });

  it('keep typed numbers and skip their values', () => {
    const m = new Molecule();
    const a = chain(m, 0, 0);
    const b = chain(m, 4, 0);
    m.atom(b[2]).el = 'N';
    addNumbers(m, style);
    const na = numberOf(m, a)!;
    na.text = '1';
    na.auto = false;
    numberOf(m, b)!.text = '9';
    renumber(m, style);
    expect(numberOf(m, b)!.text).toBe('2');
    na.text = '2';
    renumber(m, style);
    expect(numberOf(m, b)!.text).toBe('1');
  });

  it('follow their structure: survive a .csz round trip and an atom removal, go with the structure', () => {
    const m = new Molecule();
    const [a, b, c] = chain(m, 0, 0);
    addNumbers(m, style);
    const back = parseCsz(serializeCsz(m)).molecule;
    const t = [...back.texts.values()][0];
    expect(t).toMatchObject({ kind: 'number', auto: true, anchor: a, text: '1' });
    m.removeAtom(a);
    expect([...m.texts.values()][0].anchor).toBe(b);
    m.removeAtom(b);
    m.removeAtom(c);
    expect(m.texts.size).toBe(0);
    // A merged copy anchors to the new atoms.
    const n = new Molecule();
    n.merge(back, 3, 0);
    const copy = [...n.texts.values()][0];
    expect(n.atoms.has(copy.anchor!)).toBe(true);
  });

  it('are outlined in the bold face on export', () => {
    const m = new Molecule();
    chain(m, 0, 0);
    addNumbers(m, style);
    const out = outlineText(renderBody(m, { style, colors: 'mono', dativeArrows: true }));
    expect(out).not.toContain('<text');
    expect(out).toContain('aria-label="1"');
  });
});

describe('arrange scheme', () => {
  it('puts the structures, arrows and + signs of a row on one centre line with even gaps', () => {
    const m = new Molecule();
    const s1 = chain(m, 0, 0);
    const plus = m.addText(2.6, 0.9, '+');
    const s2 = chain(m, 4, -1.2);
    const arrow = m.addArrow('forward', 7, 0.6, 9, 0.7);
    const s3 = chain(m, 10.5, 0.4);
    m.atom(s2[2]).el = 'N';
    m.atom(s3[2]).el = 'S';
    addNumbers(m, style);
    expect(arrangeScheme(m, style)).toBe(1);
    expect(arrow.y1).toBeCloseTo(arrow.y2);
    const k = style.bondLength;
    const mid = (ids: number[]) => {
      const ys = ids.map((id) => m.atom(id).y);
      return (Math.min(...ys) + Math.max(...ys)) / 2;
    };
    // Same shape structures: their middles line up; the arrow sits on that line too.
    expect(mid(s2)).toBeCloseTo(mid(s1), 1);
    expect(mid(s3)).toBeCloseTo(mid(s1), 1);
    expect(Math.abs(arrow.y1 - mid(s1))).toBeLessThan(0.3);
    // Left to right in the original order, nothing overlapping.
    const xs = [Math.max(...s1.map((id) => m.atom(id).x)), textBoxExtent(plus, style).x1 / k, Math.min(...s2.map((id) => m.atom(id).x))];
    expect(xs[0]).toBeLessThan(xs[1]);
    expect(xs[1]).toBeLessThan(xs[2]);
    expect(Math.max(...s2.map((id) => m.atom(id).x))).toBeLessThan(Math.min(arrow.x1, arrow.x2));
    expect(Math.max(arrow.x1, arrow.x2)).toBeLessThan(Math.min(...s3.map((id) => m.atom(id).x)));
    // The numbers moved along and stay on one line.
    const nums = structuresOf(m).map((c) => numberOf(m, c)!);
    expect(new Set(nums.map((t) => t.y.toFixed(4))).size).toBe(1);
  });

  it('does nothing with a single part', () => {
    const m = new Molecule();
    chain(m, 0, 0);
    expect(arrangeScheme(m, style)).toBe(0);
  });
});

describe('compound numbers of repeated structures', () => {
  it('give the same compound drawn twice the same number, whatever its layout', () => {
    const m = new Molecule();
    const a = chain(m, 0, 0);
    const b = chain(m, 4, 0);
    m.atom(b[2]).el = 'N'; // a different compound
    // The first compound again, in the next row, mirrored.
    const c1 = m.addAtom('O', 0, 4);
    const c2 = m.addAtom('C', 0.87, 3.5);
    const c3 = m.addAtom('C', 1.73, 4);
    m.addBond(c1.id, c2.id);
    m.addBond(c2.id, c3.id);
    addNumbers(m, style);
    expect(numberOf(m, a)!.text).toBe('1');
    expect(numberOf(m, b)!.text).toBe('2');
    expect(numberOf(m, [c1.id])!.text).toBe('1');
  });
});
