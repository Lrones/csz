import { describe, expect, it } from 'vitest';
import { CSZ_VERSION, migrateCsz, parseCsz, serializeCsz, type CszDocument } from '../src/io/csz';

/** The .csz format, version 1, and its migration layer (docs/csz-format.md). */

/** A file as written by beta 8 (version 0). */
const BETA8 = JSON.stringify({
  format: 'csz',
  version: 0,
  molecule: {
    atoms: [
      { id: 1, el: 'C', x: 0, y: 0, charge: 0 },
      { id: 2, el: 'O', x: 1, y: 0, charge: -1, chargeKind: 'formal' },
    ],
    bonds: [{ id: 3, a: 1, b: 2, order: 1, kind: 'covalent', stereo: 'none', colored: true }],
    haptics: [],
    shapes: [{ id: 4, kind: 'roundrect', x1: 0, y1: 0, x2: 2, y2: 1 }],
  },
  settings: { style: 'angew', aromaticCircles: false, colors: 'jmol' },
});

describe('.csz version 1', () => {
  it('new files are written as version 1', () => {
    expect(CSZ_VERSION).toBe(1);
    const doc = JSON.parse(serializeCsz(parseCsz(BETA8).molecule)) as CszDocument;
    expect(doc.version).toBe(1);
    expect(doc.format).toBe('csz');
  });

  it('files of the betas (version 0) open, with nothing lost', () => {
    const { molecule, settings } = parseCsz(BETA8);
    expect(molecule.atoms.size).toBe(2);
    expect(molecule.atom(2).charge).toBe(-1);
    expect(molecule.atom(2).chargeKind).toBe('formal');
    const bond = [...molecule.bonds.values()][0];
    expect(bond.colored).toBe('half'); // early boolean form
    const shape = [...molecule.shapes.values()][0];
    expect(shape.kind).toBe('rect');
    expect(shape.radius).toBeGreaterThan(0);
    expect(settings).toMatchObject({ style: 'angew', colors: 'jmol', aromaticCircles: false });
  });

  it('migration 0 → 1 sets the η ring style from the old aromatic circles option', () => {
    expect(parseCsz(BETA8).settings?.hapticStyle).toBe('ionic');
    const on = JSON.parse(BETA8);
    on.settings.aromaticCircles = true;
    expect(parseCsz(JSON.stringify(on)).settings?.hapticStyle).toBe('circle');
    const own = JSON.parse(BETA8);
    own.settings.hapticStyle = 'dashed';
    expect(parseCsz(JSON.stringify(own)).settings?.hapticStyle).toBe('dashed');
  });

  it('migrateCsz brings any old version to the current one', () => {
    const doc = migrateCsz(JSON.parse(BETA8));
    expect(doc.version).toBe(CSZ_VERSION);
    const noVersion = JSON.parse(BETA8);
    delete noVersion.version;
    expect(migrateCsz(noVersion).version).toBe(CSZ_VERSION);
  });

  it('a file from a newer version is refused with a clear message', () => {
    const newer = JSON.parse(BETA8);
    newer.version = CSZ_VERSION + 1;
    expect(() => parseCsz(JSON.stringify(newer))).toThrow(/newer than this app supports/);
  });

  it('other JSON is refused', () => {
    expect(() => parseCsz('{"format":"something"}')).toThrow(/Not a CSZ document/);
    expect(() => parseCsz('{"format":"csz","version":1}')).toThrow(/Not a CSZ document/);
    expect(() => parseCsz('null')).toThrow();
  });

  it('save → open → save gives the same file', () => {
    const once = serializeCsz(parseCsz(BETA8).molecule, parseCsz(BETA8).settings);
    const twice = serializeCsz(parseCsz(once).molecule, parseCsz(once).settings);
    expect(twice).toBe(once);
  });
});
