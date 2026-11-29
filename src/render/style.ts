/**
 * Journal drawing styles. Values (pt) read from the publishers' ChemDraw style sheets
 * (CDX document settings: chain angle, bond spacing, bond length, bold width, line width,
 * label margin, hash spacing, label font).
 */
export interface DrawingStyle {
  id: string;
  name: string;
  bondLength: number;
  lineWidth: number;
  boldWidth: number;
  /** Double bond spacing as a fraction of the bond length. */
  bondSpacing: number;
  margin: number;
  hashSpacing: number;
  fontFamily: string;
  fontSize: number;
}

function scaled(
  id: string,
  name: string,
  bondLength: number,
  lineWidth: number,
  boldWidth: number,
  bondSpacing: number,
  fontFamily: string,
  fontSize: number,
): DrawingStyle {
  // Margin and hash spacing are not in every sheet; scale the ACS 1996 values (1.6 / 2.5 pt at 14.4 pt).
  const k = bondLength / 14.4;
  return { id, name, bondLength, lineWidth, boldWidth, bondSpacing, fontFamily, fontSize, margin: 1.6 * k, hashSpacing: 2.5 * k };
}

export const STYLES: DrawingStyle[] = [
  scaled('acs', 'ACS 1996 (JACS, Org. Lett.)', 14.4, 0.6, 2.0, 0.18, 'Arial, Helvetica, sans-serif', 10),
  scaled('angew', 'Angewandte Chemie', 17, 0.75, 2.6, 0.18, 'Arial, Helvetica, sans-serif', 12),
  scaled('nature', 'Nature', 10.8, 0.6, 1.56, 0.18, 'Helvetica, Arial, sans-serif', 6),
  scaled('rsc', 'RSC', 12.15, 0.4, 1.55, 0.2, 'Arial, Helvetica, sans-serif', 7),
];

export function styleById(id: string): DrawingStyle {
  return STYLES.find((s) => s.id === id) ?? STYLES[0];
}
