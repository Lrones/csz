import { relieveCrowding } from '../model/layout';
import { hapticRing, isPerspective, setPerspective } from '../model/perspective';
import { applyCollapse, expandLabel, planCollapse } from '../chem/collapse';
import { analyse, cleanStructure, isRDKitLoaded, loadRDKit } from '../chem/rdkit';
import { parseCsz, serializeCsz } from '../io/csz';
import { alignBond, snapToBondGrid, swingOnBondGrid } from './nudge';
import { chargeKind, formula, formulaMarkup, implicitHydrogens, newAtomHCount, valenceMessage, valenceProblems } from '../model/chemistry';
import { bondsIn as chargeFormBondsIn, drawnForm, groupBonds, modelForm, setForm, type ChargeForm } from '../model/charge-form';
import { ABBREVIATIONS, abbreviation, attachmentElement, findAbbreviation } from '../model/abbreviations';
import { defaultHighlight, elementColor, genericFromTyped, isElementSymbol, isMetal, setCustomElementColors, shownSymbol } from '../model/elements';
import type { ColorScheme } from '../io/color-schemes';
import { applyStereo, dragRotation, placeAtoms, rotateAbout, startDepths, stereoStart, type Point3 } from './rotate3d';
import { Molecule, copyArrow, moveArrow, ringFillHandle, ringFillScaleAt, isPair, partsOf, bracketDistance, dist, sameRing, distToSegment, type Arrow, type ArrowKind, type CurveEnd, type CurvedArrow, type Shape, type ShapeKind, type Atom, type Bond, type BondColoring, type BondOrder, type BondStereo, type Bracket, type BracketKind, type Point, type TextBox } from '../model/molecule';

/** Escapes text for an HTML attribute or element. */
function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * Pictogram of a bond in two end colours (left, right): one line, or two halves; `dots` marks
 * the ends with the atom colours over a grey line ("as atoms").
 */
/** Black or nearly black: colouring a bond in it changes nothing. */
/** Default highlighter colour of a bond (a light yellow marker). */
const BOND_HIGHLIGHT = '#fff59d';
/** Characters offered in the text box menu: Greek letters used in chemistry and common signs. */
const TEXT_PAD = [...'αβγδεηθκλμνπρστφχψω', ...'ΔΣΩΦΨ', '°', '±', '‡', '→', '⇌', '≈', '·'];
/** Preset ring fills: light pastels that keep bonds and labels readable (black text on them has contrast > 10:1). */
const RING_FILLS = ['#dbeafe', '#dcfce7', '#fef3c7', '#fde2e4', '#ede9fe', '#e5e7eb'];

function isBlack(hex: string): boolean {
  const v = hex.replace('#', '');
  return [0, 2, 4].every((i) => parseInt(v.slice(i, i + 2), 16) < 0x30);
}

function colorBondIcon(left: string, right: string, dots = false): string {
  const w = 2.4;
  const body = dots
    ? `<line x1="4" y1="6" x2="20" y2="6" stroke="#b6bcc6" stroke-width="${w}"/><circle cx="4" cy="6" r="2.6" fill="${left}" stroke="none"/><circle cx="20" cy="6" r="2.6" fill="${right}" stroke="none"/>`
    : left === right
      ? `<line x1="3" y1="6" x2="21" y2="6" stroke="${left}" stroke-width="${w}"/>`
      : `<line x1="3" y1="6" x2="12" y2="6" stroke="${left}" stroke-width="${w}" stroke-linecap="butt"/><line x1="12" y1="6" x2="21" y2="6" stroke="${right}" stroke-width="${w}" stroke-linecap="butt"/>`;
  return `<svg class="bond-icon" viewBox="0 0 24 12" width="24" height="12" aria-hidden="true">${body}</svg>`;
}

/** Atom menu: bonds of this atom black / half in its colour / fully in its colour. */
function coloringButtons(current: BondColoring, col: string, el: string): string {
  const items: [BondColoring, string, string][] = [
    ['no', colorBondIcon('#000', '#000'), 'Bonds of this atom stay black'],
    ['half', colorBondIcon(col, '#000'), `The ${el} half of each bond in the ${el} colour`],
    ['full', colorBondIcon(col, col), `Whole bonds of this atom in the ${el} colour`],
  ];
  return items.map(([k, icon, t]) => `<button data-col="${k}" class="icon-only${k === current ? ' active' : ''}" title="${esc(t)}" aria-label="${esc(t)}">${icon}</button>`).join('');
}
import { PART_ANGLE, hydrogenPosition, labelPartPositions, type LabelPart } from '../render/render';
import { colorsWholeLabel } from '../render/render';
import { aromaticRings, bounds, cumulatedCarbon, bracketSvg, doubleBondPlacement, hasLabel, labelExtents, partialPosition, renderBody, ringCircleOverride, textBoxExtent } from '../render/render';
import { normalizeStyle, styleById, type DrawingStyle } from '../render/style';
import { addArrowPoint, arrowControls, freezeArrowControls, arrowExtent, arrowLine, arrowName, arrowPartAt, bendHandle, arrowPointAt, arrowShapeSvg, fitArrowToText, removeArrowPoint } from '../render/arrows';
import { addNumbers, renumber, structuresOf } from './numbers';
import { SHAPE_NAMES, cornerRadius, radiusFromHandle, radiusHandle, shapePartAt, shapeSvg } from '../render/shapes';
import { arrangeScheme } from './arrange';
import { applyArrowStyle, arrowPanelHtml, bindArrowPanel, styleOf, type ArrowStyle } from './arrow-panel';
import { dropGroup, expandToGroups, groupSelection, listGroups, restack, restackStep, selectedGroups, selectGroup, ungroupSelection, type SelectionSets } from './groups';
import { alignObjects, distributeObjects, mirrorObjects, objectBoxes, resetScale, scaleObjects, selectionBox, SCALE_MAX, SCALE_MIN, type AlignMode, type ObjectSelection } from './align';
import { bendThrough, bezierAt, curveGeometry, curveIconSvg, curvePartAt, curveSvg } from '../render/curves';
import { makeDraggable } from './draggable';
import { LINK_DRAG, attachStep, placeBond, placeLinkedRing, placePart, placeRing, placeRingToAtom, ringRadius, type Aim, type PlaceHit } from './place';

/** Ring tool drag that bonds the new ring to an atom: from the atom pressed, or onto the atom released on. */
type RingLink = { kind: 'from'; atom: number; to: Point } | { kind: 'to'; atom: number; center: Point };
import { eraseAlong, eraseAt, removeBondTidy } from './erase';
import { ElementKeys } from './keys';
import {
  applyBondTool,
  cycleDoubleBondPosition,
  applyStroke,
  freezeChain,
  type FrozenChain,
  combineDativeWedge,
  nearestAtom,
  nearestBond,
  setDrawingGeometry,
  setSnapScale,
  type BondTool,
} from './sketch';

/** Properties that the Label command (Properties window) can write under a structure. */
export type LabelField = 'formula' | 'mw' | 'exact' | 'smiles' | 'inchi' | 'inchiKey';
export const LABEL_FIELDS: readonly LabelField[] = ['formula', 'mw', 'exact', 'smiles', 'inchi', 'inchiKey'];

export type Tool = 'draw' | 'erase' | 'select' | 'lasso' | 'bracket' | 'text' | 'align' | 'arrow' | 'curve' | 'plus' | 'shape';
export type Template = { kind: 'bond' } | { kind: 'ring'; n: number; aromatic: boolean } | { kind: 'element'; el: string };
type Hover =
  | { type: 'atom'; id: number }
  | { type: 'bond'; id: number }
  | { type: 'haptic'; id: number }
  | { type: 'bracket'; id: number }
  | { type: 'text'; id: number }
  /** A scheme arrow: its tail or head end (drag to change length and direction) or its body. */
  | { type: 'arrow'; id: number; part: 'tail' | 'head' | 'body' | 'bend' | 'point' | 'handle'; index?: number; inHandle?: boolean }
  /** A curved (electron-pushing) arrow: drag an end to another atom or bond, the body to bend it. */
  | { type: 'curve'; id: number; part: 'tail' | 'head' | 'body' }
  /** A shape: its corner (resize), the start of a line, or its outline (move). */
  | { type: 'shape'; id: number; part: 'corner' | 'start' | 'radius' | 'body' }
  /** The size handle of ring fill `id`. */
  | { type: 'fill'; id: number }
  /** The scale handle at the corner of the selection (select tools). */
  | { type: 'scale'; id: 0 }
  /** The partial charge (δ+, δ−) of atom `id`. */
  | { type: 'partial'; id: number }
  /** The H written in the label of atom `id`; it can be dragged to another side of the symbol. */
  | { type: 'part'; id: number; part: LabelPart }
  | null;

/** A pointer gesture in progress. */
type Gesture =
  | { mode: 'stroke'; points: Point[]; times: number[]; frozen?: FrozenChain }
  /** A ring or template is placed: the press shows it, a drag aims it, the release sets it. */
  | { mode: 'place'; start: Point; hit: PlaceHit; aim: Aim; shift: boolean; link?: RingLink }
  | { mode: 'erase'; last: Point; changed: boolean }
  | { mode: 'drag'; atoms: number[]; brackets?: number[]; texts?: number[]; arrows?: number[]; shapes?: number[]; curves?: number[]; editText?: number; editArrow?: number; start: Point; last: Point; moved: boolean; origin?: Point }
  | { mode: 'bracket'; start: Point; end: Point }
  | { mode: 'arrow'; start: Point; end: Point; free: boolean }
  | { mode: 'arrowEnd'; id: number; end: 'tail' | 'head'; moved: boolean }
  /** A through point of a scheme arrow (or, with alt, its tangent handle) is dragged; with the
   *  arrow tool a drag of the body first adds the point (index undefined until it moves). */
  | { mode: 'arrowPoint'; id: number; index?: number; handle: boolean; inHandle?: boolean; start: Point; moved: boolean; client: Point; offset?: Point }
  | { mode: 'curve'; from: CurveEnd; start: Point; end: Point }
  | { mode: 'shape'; start: Point; end: Point; square: boolean }
  | { mode: 'shapeEnd'; id: number; end: 'corner' | 'start' | 'radius'; moved: boolean }
  | { mode: 'fillScale'; id: number; moved: boolean }
  /** The selection is scaled with its corner handle, about the opposite corner. */
  | { mode: 'scale'; orig: Molecule; origin: Point; d0: number; factor: number }
  | { mode: 'curveBend'; id: number; moved: boolean }
  | { mode: 'curveEnd'; id: number; end: 'tail' | 'head'; orig: CurveEnd; moved: boolean }
  | { mode: 'partial'; id: number; moved: boolean }
  | { mode: 'part'; id: number; part: LabelPart; moved: boolean }
  | { mode: 'pan'; last: { x: number; y: number } }
  | { mode: 'select'; points: Point[]; add: boolean }
  | {
      mode: 'rotate';
      pivot: Point;
      /** Positions (with depth) when the gesture started, to cancel it. */
      start: Map<number, Point3>;
      /** Positions the current phase turns from (2D and 3D phases alternate with Shift). */
      orig: Map<number, Point3>;
      angle: number;
      fine: number;
      /** 2D phase: pointer angle (°) when the phase began, so switching phases does not jump. */
      base: number | null;
      /** 3D phase (Shift held): pointer (screen px) when it began, axis and angle of the turn. */
      d3: { from: Point; axis: Point; angle: number } | null;
      /** Plane normal's depth after the earlier phases and now; stereo bonds before the gesture. */
      normalZ: number;
      normal: Point3;
      stereo: Map<number, BondStereo>;
      /** A 3D phase has happened: a following 2D phase starts from the pointer's angle. */
      phased: boolean;
    }
  | { mode: 'pinch'; anchor: Point; dist0: number; s0: number };

export interface ViewSettings {
  style: string;
  colors: 'mono' | 'jmol';
  dativeArrows: boolean;
  showCip: boolean;
  /** Aromatic rings and η-bound π systems with a circle. */
  aromaticCircles: boolean;
  /** Lone pairs: hidden, as dots or as bars. */
  lonePairs: 'off' | 'dots' | 'bar';
  /** Half-coloured bonds with a short gradient instead of a hard cut. */
  bondGradient?: boolean;
  /** Fully coloured bonds fade into the other atom's colour at its end. */
  endGradient?: boolean;
  /** With element colours: bond colouring of atoms that set none themselves. */
  bondColoring?: BondColoring;
  /** η-bound rings when circles are off: dashed lines to all ring atoms, or charge-separated. */
  hapticStyle?: 'circle' | 'dashed' | 'ionic';
  /** The drawing's own style (edited or one of the user's styles), used when `style` is its id. */
  customStyle?: DrawingStyle;
  /** Size of exported SVG documents in % (100 = the style's sizes in pt). */
  exportScale?: number;
  /** The user's own element colour scheme in use (on top of the element colours), saved with the drawing. */
  colorScheme?: ColorScheme;
}

export interface EditorCallbacks {
  onChange?: (info: { formula: string; mw: string; exact: string; smiles: string; inchi: string; inchiKey: string; note: string }) => void;
  onStatus?: (text: string) => void;
  /** The app clipboard changed (copy or cut). */
  onClipboard?: () => void;
  /** The drawing changed (a new undo step, or undo/redo); autosave listens. */
  onCommit?: () => void;
  /**
   * Whether the RDKit analysis (SMILES, InChI, CIP labels) is wanted now, e.g. the Properties
   * window is open. Without it the analysis waits until refreshAnalysis() is called.
   */
  analysisWanted?: () => boolean;
  /** An element was placed by the user; `replacesLast` = two-key upgrade of the previous one. */
  onElementUsed?: (el: string, replacesLast: boolean) => void;
  /** The zoom level changed (1 = default size), for the zoom control. */
  onZoom?: (zoom: number) => void;
  /** A template started or stopped being placed (key of the template, or null). */
  onPlacing?: (key: string | null) => void;
  /** Esc with nothing left to cancel: back to the default tool (Select). */
  onSelectTool?: () => void;
  /** A finger or pen tapped an atom with the draw tool (no hover + key there): offer the elements. */
  onAtomTap?: (id: number, clientX: number, clientY: number) => void;
  /** The kind of new arrows changed (picked in an arrow's menu). */
  onArrowKind?: (kind: ArrowKind) => void;
  /** The kind of new curved arrows changed (picked in a curved arrow's menu). */
  onCurveKind?: (kind: CurvedArrow['kind']) => void;
}

const PX_PER_BOND = 44;
/** Undo steps kept; older ones are dropped. */
/** Stacking buttons in the menu of a text, arrow, shape or curved arrow. */
const ORDER_ROW =
  '<div class="row order-row"><span>Order</span><button data-order="2" title="To the front (Shift+Page up)">To front</button><button data-order="1" title="One level forward (Page up)">Forward</button><button data-order="-1" title="One level back (Page down)">Backward</button><button data-order="-2" title="To the back (Shift+Page down)">To back</button></div>';

export const HISTORY_LIMIT = 200;
const SVG_NS = 'http://www.w3.org/2000/svg';

/** The app's own clipboard (CSZ JSON), shared by all editors on the page. */
let clipboard: { csz: string; pastes: number } | null = null;

/** Flip direction: two half-circle arrows forming a circle (upper arc → right, lower arc ← left). */
const FLIP_ICON =
  '<svg class="bond-icon" viewBox="0 0 24 16" width="24" height="16" aria-hidden="true"><path d="M7.65 6.5 A6.4 6.4 0 0 1 17.24 4.46 M16.35 9.5 A6.4 6.4 0 0 1 6.76 11.54" fill="none"/><path d="M19.15 6.9 L18.59 2.22 L15.53 6.43Z M4.85 9.1 L5.41 13.78 L8.47 9.57Z" fill="currentColor" stroke="none"/></svg>';
/** Bond colour of its own: a colour wheel. */
const COLOR_WHEEL_ICON =
  '<svg class="bond-icon" viewBox="0 0 24 16" width="24" height="16" aria-hidden="true" style="stroke:none"><path d="M12 8 L12.00 1.50 A6.5 6.5 0 0 1 17.63 4.75Z" fill="#e53935"/><path d="M12 8 L17.63 4.75 A6.5 6.5 0 0 1 17.63 11.25Z" fill="#fb8c00"/><path d="M12 8 L17.63 11.25 A6.5 6.5 0 0 1 12.00 14.50Z" fill="#fdd835"/><path d="M12 8 L12.00 14.50 A6.5 6.5 0 0 1 6.37 11.25Z" fill="#43a047"/><path d="M12 8 L6.37 11.25 A6.5 6.5 0 0 1 6.37 4.75Z" fill="#1e88e5"/><path d="M12 8 L6.37 4.75 A6.5 6.5 0 0 1 12.00 1.50Z" fill="#8e24aa"/><circle cx="12" cy="8" r="2.2" fill="#fff"/></svg>';
/** Delete bond: a single bond, crossed out. */
const DELETE_BOND_ICON =
  '<svg class="bond-icon" viewBox="0 0 24 16" width="24" height="16" aria-hidden="true">' +
  '<line x1="3" y1="8" x2="21" y2="8"/><line x1="8" y1="3" x2="16" y2="13" stroke="#d00"/><line x1="16" y1="3" x2="8" y2="13" stroke="#d00"/></svg>';

/** Two presses within this time (ms) count as a double click / double tap. */
const DOUBLE_TAP_MS = 400;
/** Rotating the selection: hold time, dead zone, snapping ring and wheel size (px), step (°). */
const ROTATE_HOLD_MS = 450;
const ROTATE_DEAD_PX = 12;
const ROTATE_SNAP_PX = 70;
const ROTATE_OUTER_PX = 120;
const ROTATE_STEP = 15;

export class Editor {
  mol = new Molecule();
  /** Current tool; changing it ends placing a template and resets the attachment angle. */
  get tool(): Tool {
    return this.toolValue;
  }
  set tool(t: Tool) {
    this.toolValue = t;
    this.resetPlacing();
  }
  private toolValue: Tool = 'draw';
  bondTool: BondTool = 'single';
  /** The fill colour chosen last, used when a ring fill is switched on. */
  private lastRingFill?: string;
  /** The ring fill under the pointer: its size handle is shown. */
  private fillNear: number | null = null;
  /** Kind of new brackets: square (ions, complexes), round (repeating units) or curly. The last kind picked in a bracket menu is reused. */
  bracketKind: BracketKind = 'square';
  /** Kind of new scheme arrows; the last kind picked in an arrow menu or the tool bar. */
  arrowKind: ArrowKind = 'forward';
  /** Style of new scheme arrows: the kind and parts picked last (tool bar or an arrow's menu). */
  get arrowStyle(): ArrowStyle {
    return this.arrowStyleValue;
  }
  set arrowStyle(s: ArrowStyle) {
    this.arrowStyleValue = s;
    this.arrowKind = s.kind;
  }
  private arrowStyleValue: ArrowStyle = { kind: 'forward' };
  /** Kind of new curved arrows: electron pair (full head) or single electron (fishhook). */
  curveKind: CurvedArrow['kind'] = 'pair';
  /** Kind of new shapes. */
  shapeKind: ShapeKind = 'rect';
  /** Corner radius of new rectangles: the last one set with a radius handle or menu (model units). */
  rectRadius = 0;
  /** What a click with the draw tool adds; changing it ends placing a template. */
  get template(): Template {
    return this.templateValue;
  }
  set template(t: Template) {
    this.templateValue = t;
    this.resetPlacing();
  }
  private templateValue: Template = { kind: 'bond' };
  /** A template being placed with the draw tool (it follows the pointer as a ghost); null: none. */
  private placing: { part: Molecule; key: string } | null = null;
  /** Attachment angle (radians) added to the automatic choice, and a fused ring on the other side of its bond (Shift + wheel, Tab); reset when the pointer moves to another atom or bond. */
  private attachAngle = 0;
  private attachFlip = false;
  private attachKey = '';
  /** The wheel turned the angle while Shift was held: a click then is a plain click (not the other ring type). */
  private shiftTurned = false;
  /** Faint preview of what a click would add: a copy of the drawing and its new atoms and bonds. */
  private ghost: { mol: Molecule; firstNew: number } | null = null;
  /** Ghost preview on/off (Settings). */
  ghostPreview = true;
  /** After a pen was used, fingers only move and zoom the drawing (the pen draws). */
  penFingersPan = true;
  private penDown = false;
  private penUsed = false;
  /** Touches ignored as a resting hand (while the pen is down, or a large contact area). */
  private ignoredPointers = new Set<number>();
  /** Wheel distance collected towards the next 30° step (trackpads send many small steps). */
  private wheelTurn = 0;
  settings: ViewSettings = {
    style: 'acs',
    colors: 'jmol',
    bondColoring: 'half',
    bondGradient: true,
    endGradient: true,
    dativeArrows: true,
    showCip: false,
    // Leon 2026-12-07: organic rings in Kekulé form by default, η-bound rings (Cp) with a circle.
    aromaticCircles: false,
    hapticStyle: 'circle',
    lonePairs: 'off',
  };

  private history: string[] = [serializeCsz(this.mol)];
  private historyIndex = 0;
  private hover: Hover = null;
  private cursor: Point = { x: 0, y: 0 };
  private keys = new ElementKeys();
  /** Atom that received the last element key (target of a two-letter upgrade). */
  private keyTarget: number | null = null;
  /** Whether the last key press applied an element (not a group), for the element usage stats. */
  private lastKeyWasElement = false;
  private view = { ox: -6, oy: -5, s: PX_PER_BOND };
  /** Bond length the view scale was set for: a new bond length rescales the view, so text keeps its size on screen. */
  private viewBl = 0;
  private gesture: Gesture | null = null;
  /** Touch points currently on the canvas (screen coordinates), for two-finger pan and zoom. */
  private touches = new Map<number, { x: number; y: number }>();
  /** Press and hold on the selection: after ROTATE_HOLD_MS without moving, rotation starts. */
  private rotateHold: { timer: number; start: { x: number; y: number } } | null = null;
  private wheelEl: HTMLDivElement;
  private longPress: { start: { x: number; y: number }; timer: number } | null = null;
  /** Selected atoms (select / lasso tools); a bond counts as selected when both its atoms are. */
  selection = new Set<number>();
  /** Selected text boxes (they move and are deleted with the selected atoms). */
  textSelection = new Set<number>();
  /** Selected scheme arrows (they move and are deleted with the selection). */
  arrowSelection = new Set<number>();
  /** Selected shapes. */
  shapeSelection = new Set<number>();
  /** Selected curved (electron) arrows: deleted with the selection; their free ends move with it. */
  curveSelection = new Set<number>();
  /** Called when the context menu closes (a text box being edited is committed then). */
  private onMenuClose: (() => void) | null = null;
  /** Last press with the select/lasso tool, to recognise a double click or double tap. */
  private lastSelectTap: { time: number; x: number; y: number; count: number } | null = null;
  /** Draw tool: the last click on a bond (for its double click) and the atom selected by a click (for the next one). */
  private lastDrawTap: { time: number; x: number; y: number; bond: number } | null = null;
  private drawAnchor: number | null = null;
  /** First atom id of the gesture or key press under way: atoms from it on are newly drawn. */
  private drawFrom: number | null = null;
  /** The ring tool's hint for a linking drag was shown in this gesture. */
  private linkHinted = false;
  /** Mouse position over the drawing (model units), for keyboard paste. */
  private pointer: Point | null = null;
  private preview: { mol: Molecule; bonds: number[] } | null = null;
  private badge: HTMLDivElement;
  private atomCip = new Map<number, string>();
  private bondCip = new Map<number, string>();
  private smiles = '';
  private inchi = '';
  private inchiKey = '';
  private note = '';
  private analysisTimer: number | undefined;
  private analysisSeq = 0;
  private bodyLayer: SVGGElement;
  private overlayLayer: SVGGElement;
  private underLayer: SVGGElement;

  constructor(
    private readonly svg: SVGSVGElement,
    private readonly menu: HTMLElement,
    private readonly cb: EditorCallbacks = {},
  ) {
    this.underLayer = this.layer();
    this.bodyLayer = this.layer();
    this.overlayLayer = this.layer();
    this.badge = document.createElement('div');
    this.badge.className = 'stroke-badge';
    this.badge.hidden = true;
    svg.parentElement!.appendChild(this.badge);
    this.wheelEl = document.createElement('div');
    this.wheelEl.className = 'rotate-wheel';
    this.wheelEl.hidden = true;
    svg.parentElement!.appendChild(this.wheelEl);
    svg.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    svg.addEventListener('pointermove', (e) => this.onPointerMove(e));
    svg.addEventListener('pointerup', (e) => this.pointerUp(e));
    svg.addEventListener('pointercancel', (e) => this.pointerUp(e));
    svg.addEventListener('pointerleave', () => {
      this.pointer = null;
      this.setHover(null);
      this.updateGhost();
    });
    window.addEventListener('keyup', (e) => {
      if (e.key === 'Shift') this.shiftTurned = false;
    });
    // The browser's own context menu is kept away from the app (it left the pointer stuck as a
    // white arrow on Windows); text fields keep it for copy and paste. After one was shown, the
    // pointer is set again when it comes back onto the drawing.
    let nativeMenu = false;
    document.addEventListener('contextmenu', (e) => {
      if (e.defaultPrevented) return;
      if ((e.target as Element | null)?.closest?.('input, textarea, select, [contenteditable="true"]')) nativeMenu = true;
      else e.preventDefault();
    });
    svg.addEventListener('pointerenter', () => {
      if (!nativeMenu) return;
      nativeMenu = false;
      this.refreshCursor();
    });
    svg.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    svg.addEventListener('contextmenu', (e) => this.onContextMenu(e));
    // The context menu can be moved by its grip; each new menu opens at the pointer again.
    makeDraggable(menu, { resetOnShow: true });
    window.addEventListener('keydown', (e) => this.onKey(e));
    window.addEventListener('resize', () => this.render());
    document.addEventListener('pointerdown', (e) => {
      if (!this.menu.hidden && !this.menu.contains(e.target as Node)) this.closeMenu();
    });
    this.render();
    this.emitChange();
  }

  private layer(): SVGGElement {
    const g = document.createElementNS(SVG_NS, 'g');
    this.svg.appendChild(g);
    return g;
  }

  private styleCache: { src: DrawingStyle; style: DrawingStyle } | null = null;

  get style(): DrawingStyle {
    const c = this.settings.customStyle;
    if (c && c.id === this.settings.style) {
      if (this.styleCache?.src !== c) this.styleCache = { src: c, style: normalizeStyle(c, styleById('acs')) };
      return this.styleCache.style;
    }
    return styleById(this.settings.style);
  }

  // ---------------------------------------------------------------- document

  setMolecule(mol: Molecule, fit = true): void {
    this.mol = mol;
    this.commit();
    if (fit) this.fit();
  }

  /** Adds a molecule next to the current drawing. */
  insert(other: Molecule): void {
    if (this.mol.atoms.size === 0) return this.setMolecule(other);
    let maxX = -Infinity;
    let minY = Infinity;
    for (const a of this.mol.atoms.values()) {
      maxX = Math.max(maxX, a.x);
      minY = Math.min(minY, a.y);
    }
    let oMinX = Infinity;
    let oMinY = Infinity;
    for (const a of other.atoms.values()) {
      oMinX = Math.min(oMinX, a.x);
      oMinY = Math.min(oMinY, a.y);
    }
    const map = new Map<number, number>();
    for (const a of other.atoms.values()) {
      const n = this.mol.addAtom(a.el, a.x - oMinX + maxX + 2, a.y - oMinY + minY, {
        charge: a.charge,
        isotope: a.isotope,
        partial: a.partial,
        partialAngle: a.partialAngle,
        hCount: a.hCount,
      });
      map.set(a.id, n.id);
    }
    for (const b of other.bonds.values()) this.mol.addBond(map.get(b.a)!, map.get(b.b)!, b.order, { kind: b.kind, stereo: b.stereo });
    for (const h of other.haptics.values()) this.mol.addHaptic(map.get(h.metal)!, h.atoms.map((x) => map.get(x)!));
    this.commit();
    this.fit();
  }

  // ---------------------------------------------------------------- copy & paste

  /** True when Paste has something to insert. */
  get canPaste(): boolean {
    return clipboard !== null;
  }

  /**
   * Copies the selection (or the whole drawing when nothing is selected) to the app's own
   * clipboard. It stays in this page; nothing goes to the system clipboard.
   */
  copy(): Molecule | null {
    const part = this.copyPart();
    if (!part) return null;
    clipboard = { csz: serializeCsz(part), pastes: 0 };
    const ids = [...part.atoms.keys()];
    const extra = part.texts.size + part.arrows.size;
    this.cb.onStatus?.(`Copied ${ids.length} atom${ids.length === 1 ? '' : 's'}${extra ? ` and ${extra} text${extra === 1 ? '' : 's'}/arrow${extra === 1 ? '' : 's'}` : ''}`);
    this.cb.onClipboard?.();
    return part;
  }

  /** The selection, or everything when nothing is selected, as a separate molecule; null when empty. */
  copyPart(): Molecule | null {
    const any = this.anySelected();
    const ids = any ? [...this.selection].filter((id) => this.mol.atoms.has(id)) : [...this.mol.atoms.keys()];
    const part = this.mol.subset(ids);
    // Text boxes and arrows go along: the selected ones, or all of them when nothing is selected.
    for (const t of this.mol.texts.values()) if (!any || this.textSelection.has(t.id)) part.texts.set(t.id, { ...t });
    for (const a of this.mol.arrows.values()) if (!any || this.arrowSelection.has(a.id)) part.arrows.set(a.id, copyArrow(a));
    for (const sh of this.mol.shapes.values()) if (!any || this.shapeSelection.has(sh.id)) part.shapes.set(sh.id, { ...sh });
    if (!ids.length && !part.texts.size && !part.arrows.size && !part.shapes.size) return null;
    return part;
  }

  /** Mouse position over the drawing (model units), where a keyboard paste goes; null when off the drawing. */
  get pointerPosition(): Point | null {
    return this.pointer;
  }

  /** What "Save as template" keeps: the selection (with brackets around it), or the whole drawing. */
  templatePart(): Molecule {
    const ids = [...this.selection].filter((id) => this.mol.atoms.has(id));
    return ids.length ? this.mol.subset(ids) : this.mol.clone();
  }

  cut(): boolean {
    const any = this.anySelected();
    if (!this.copy()) return false;
    const ids = any ? [...this.selection] : [...this.mol.atoms.keys()];
    for (const id of ids) if (this.mol.atoms.has(id)) this.mol.removeAtom(id);
    for (const id of any ? this.textSelection : [...this.mol.texts.keys()]) this.mol.texts.delete(id);
    for (const id of any ? this.arrowSelection : [...this.mol.arrows.keys()]) this.mol.arrows.delete(id);
    for (const id of any ? this.shapeSelection : [...this.mol.shapes.keys()]) this.mol.shapes.delete(id);
    for (const id of any ? this.curveSelection : [...this.mol.curves.keys()]) this.mol.curves.delete(id);
    this.clearSelections();
    this.hover = null;
    this.commit();
    return true;
  }

  /**
   * Inserts the clipboard: centred on the pointer when it is over the drawing (keyboard
   * paste), otherwise offset from where it was copied, a step further each time.
   * The pasted atoms become the selection, ready to be dragged.
   */
  paste(at?: Point): boolean {
    if (!clipboard) return false;
    const part = parseCsz(clipboard.csz).molecule;
    if (!at) clipboard.pastes++;
    return this.pasteMolecule(part, at, 1.5 * clipboard.pastes);
  }

  /**
   * Inserts a structure from outside (system clipboard: SMILES, Molfile, CDXML, another CSZ
   * window) or the app clipboard: centred on `at` (the pointer), otherwise moved by `offset`
   * from where it was (a structure without a place of its own goes next to the drawing).
   * The pasted objects become the selection, ready to be dragged.
   */
  pasteMolecule(part: Molecule, at?: Point, offset?: number): boolean {
    if (!part.atoms.size && !part.texts.size && !part.arrows.size && !part.shapes.size) return false;
    let dx: number;
    let dy: number;
    const pts = [...part.atoms.values(), ...part.texts.values(), ...[...part.arrows.values(), ...part.shapes.values()].flatMap((a) => [{ x: a.x1, y: a.y1 }, { x: a.x2, y: a.y2 }])];
    const xs = pts.map((q) => q.x);
    const ys = pts.map((q) => q.y);
    if (at) {
      // Centre the pasted part (atoms, arrows and text corners) on the pointer.
      dx = at.x - (Math.min(...xs) + Math.max(...xs)) / 2;
      dy = at.y - (Math.min(...ys) + Math.max(...ys)) / 2;
    } else if (offset !== undefined) {
      dx = dy = offset;
    } else if (this.mol.atoms.size || this.mol.texts.size || this.mol.arrows.size) {
      // Next to the drawing, level with its middle.
      const own = [...this.mol.atoms.values(), ...this.mol.texts.values(), ...[...this.mol.arrows.values()].flatMap((a) => [{ x: a.x1, y: a.y1 }, { x: a.x2, y: a.y2 }])];
      dx = Math.max(...own.map((q) => q.x)) + 2 - Math.min(...xs);
      dy = (Math.min(...own.map((q) => q.y)) + Math.max(...own.map((q) => q.y))) / 2 - (Math.min(...ys) + Math.max(...ys)) / 2;
    } else {
      dx = -(Math.min(...xs) + Math.max(...xs)) / 2;
      dy = -(Math.min(...ys) + Math.max(...ys)) / 2;
    }
    const [texts0, arrows0, shapes0, curves0] = [new Set(this.mol.texts.keys()), new Set(this.mol.arrows.keys()), new Set(this.mol.shapes.keys()), new Set(this.mol.curves.keys())];
    const ids = this.mol.merge(part, dx, dy);
    // Templates are generated structures: crowded groups get room (branches mirrored first).
    relieveCrowding(this.mol, ids, undefined, 30, true);
    this.selection = new Set(ids);
    this.textSelection = new Set([...this.mol.texts.keys()].filter((id) => !texts0.has(id)));
    this.arrowSelection = new Set([...this.mol.arrows.keys()].filter((id) => !arrows0.has(id)));
    this.shapeSelection = new Set([...this.mol.shapes.keys()].filter((id) => !shapes0.has(id)));
    this.curveSelection = new Set([...this.mol.curves.keys()].filter((id) => !curves0.has(id)));
    this.hover = null;
    this.commit();
    if (!at && offset === undefined) this.fit();
    this.cb.onStatus?.(`Pasted ${ids.length} atom${ids.length === 1 ? '' : 's'} · drag to move`);
    return true;
  }

  /**
   * Inserts a template next to the drawing (or in view when the drawing is empty), keeping
   * every property, and selects it so it can be dragged or rotated right away.
   */
  insertTemplate(part: Molecule): void {
    if (!part.atoms.size) return;
    const xs = [...part.atoms.values()].map((a) => a.x);
    const ys = [...part.atoms.values()].map((a) => a.y);
    let dx: number;
    let dy: number;
    if (this.mol.atoms.size) {
      const mx = Math.max(...[...this.mol.atoms.values()].map((a) => a.x));
      const my = [...this.mol.atoms.values()].reduce((s, a) => s + a.y, 0) / this.mol.atoms.size;
      dx = mx + 2 - Math.min(...xs);
      dy = my - (Math.min(...ys) + Math.max(...ys)) / 2;
    } else {
      dx = -(Math.min(...xs) + Math.max(...xs)) / 2;
      dy = -(Math.min(...ys) + Math.max(...ys)) / 2;
    }
    const ids = this.mol.merge(part, dx, dy);
    // Templates are generated structures: crowded groups get room (branches mirrored first).
    relieveCrowding(this.mol, ids, undefined, 30, true);
    this.selection = new Set(ids);
    this.hover = null;
    this.commit();
    this.fit();
  }

  /**
   * Label button: collapses the selected substituent into a text label (CO2Et, CH2CH2OH...),
   * or expands the label under the pointer (or the selected label) back into its structure.
   */
  async toggleLabel(): Promise<void> {
    const sel = [...this.selection].filter((id) => this.mol.atoms.has(id));
    const target = sel.length === 1 ? sel[0] : !sel.length && this.hover?.type === 'atom' ? this.hover.id : null;
    if (target !== null && this.mol.atom(target).abbr) return this.expandGroup(target);
    if (sel.length < 2) {
      this.cb.onStatus?.('Select a substituent to turn it into a label, or point at a label to expand it.');
      return;
    }
    await this.collapseSelection();
  }

  async collapseSelection(): Promise<void> {
    this.cb.onStatus?.('Finding a label…');
    try {
      const plan = await planCollapse(this.mol, this.selection);
      if ('error' in plan) {
        this.cb.onStatus?.(plan.error);
        return;
      }
      applyCollapse(this.mol, plan);
      this.selection = new Set([plan.head]);
      this.hover = null;
      this.commit();
      this.cb.onStatus?.(`Collapsed into ${plan.label.replace(/[_^]\{?([^}]*)\}?/g, "$1")}. Select it and press Label again to expand it.`);
    } catch (err) {
      this.cb.onStatus?.(`Collapse failed: ${(err as Error).message}`);
    }
  }

  async expandGroup(id: number): Promise<void> {
    try {
      const label = this.mol.atom(id).abbr;
      const added = await expandLabel(this.mol, id);
      this.selection = new Set([id, ...added]);
      this.hover = null;
      this.commit();
      this.cb.onStatus?.(`Expanded ${label}.`);
    } catch (err) {
      this.cb.onStatus?.(`Expand failed: ${(err as Error).message}`);
    }
  }

  /** Clean structure: the selection, or everything when nothing is selected. */
  async clean(): Promise<void> {
    if (!this.mol.atoms.size) return;
    const ids = this.selection.size ? [...this.selection] : undefined;
    this.cb.onStatus?.('Cleaning…');
    try {
      const r = await cleanStructure(this.mol, ids);
      this.commit();
      this.cb.onStatus?.(
        r.skipped ? `Cleaned ${r.cleaned} part${r.cleaned === 1 ? '' : 's'}; ${r.skipped} left as drawn (placeholders, or nothing that may move)` : 'Structure cleaned',
      );
    } catch (err) {
      this.cb.onStatus?.(`Clean failed: ${(err as Error).message}`);
    }
  }

  serialize(): string {
    return serializeCsz(this.mol, { ...this.settings });
  }

  /**
   * Records the drawing as a step of the history and redraws. Hand drawing keeps its geometry
   * (no automatic relief of crowding there; that runs for Clean, SMILES and templates).
   */
  commit(): void {
    if (this.drawFrom !== null) {
      // Atoms drawn by this gesture or key: no automatic H where Settings → Auto H is off.
      for (const a of this.mol.atoms.values()) if (a.id >= this.drawFrom && a.hCount === undefined && !a.abbr) a.hCount = newAtomHCount(a.el);
      this.drawFrom = null;
    }
    renumber(this.mol, this.style); // compound numbers stay consecutive in reading order
    const snap = serializeCsz(this.mol);
    if (snap !== this.history[this.historyIndex]) {
      this.history = this.history.slice(0, this.historyIndex + 1);
      this.history.push(snap);
      // Long sessions keep the last HISTORY_LIMIT steps (each is a full copy of the drawing).
      if (this.history.length > HISTORY_LIMIT) this.history.splice(0, this.history.length - HISTORY_LIMIT);
      this.historyIndex = this.history.length - 1;
    }
    this.cb.onCommit?.();
    this.atomCip.clear();
    this.bondCip.clear();
    this.render();
    this.emitChange();
  }

  /** Starts the undo history afresh at the drawing as it is (start of the app). */
  resetHistory(): void {
    this.history = [serializeCsz(this.mol)];
    this.historyIndex = 0;
    this.emitChange();
  }

  get canUndo(): boolean {
    return this.historyIndex > 0;
  }

  get canRedo(): boolean {
    return this.historyIndex < this.history.length - 1;
  }

  undo(): void {
    if (this.historyIndex === 0) return;
    this.historyIndex--;
    this.mol = parseCsz(this.history[this.historyIndex]).molecule;
    this.afterHistory();
  }

  redo(): void {
    if (this.historyIndex >= this.history.length - 1) return;
    this.historyIndex++;
    this.mol = parseCsz(this.history[this.historyIndex]).molecule;
    this.afterHistory();
  }

  private afterHistory(): void {
    this.cb.onCommit?.();
    this.hover = null;
    this.atomCip.clear();
    this.bondCip.clear();
    this.render();
    this.emitChange();
  }

  updateSettings(s: Partial<ViewSettings>): void {
    this.settings = { ...this.settings, ...s };
    // Element colours are looked up globally (labels, bonds, menus): follow the scheme in use.
    if ('colorScheme' in s) setCustomElementColors(s.colorScheme?.colors ?? {});
    this.render();
    if (s.showCip) void this.refreshAnalysis();
  }

  /** Default zoom: PX_PER_BOND for a 14.4 pt bond, so the same pt size looks the same in every style. */
  private pxPerBond(): number {
    return (PX_PER_BOND * this.style.bondLength) / 14.4;
  }

  /** Zoom level: 1 = the default size of a bond on screen. */
  get zoom(): number {
    return this.view.s / this.pxPerBond();
  }

  /**
   * Pointer reach in drawing units shrinks when zoomed in: hitting, snapping onto atoms and
   * bonds keep about the same distance on the screen, so close objects can be told apart.
   */
  private fine(): number {
    return Math.max(0.2, Math.min(1, 1 / this.zoom));
  }

  /** Sets the zoom level (1 = default), keeping the middle of the view where it is. */
  setZoom(z: number): void {
    const rect = this.svg.getBoundingClientRect();
    const w = rect.width || 800;
    const h = rect.height || 600;
    const s = Math.max(8, Math.min(400, z * this.pxPerBond()));
    const cx = this.view.ox + w / 2 / this.view.s;
    const cy = this.view.oy + h / 2 / this.view.s;
    this.view = { s, ox: cx - w / 2 / s, oy: cy - h / 2 / s };
    this.render();
  }

  fit(): void {
    const rect = this.svg.getBoundingClientRect();
    const w = rect.width || 800;
    const h = rect.height || 600;
    // Atoms, arrow ends and text corners: a scheme fits as a whole.
    const pts: Point[] = [...this.mol.atoms.values(), ...this.mol.texts.values(), ...[...this.mol.arrows.values()].flatMap((r) => [{ x: r.x1, y: r.y1 }, { x: r.x2, y: r.y2 }])];
    if (pts.length === 0) {
      const s0 = this.pxPerBond();
      this.view = { ox: -w / 2 / s0, oy: -h / 2 / s0, s: s0 };
      return this.render();
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const a of pts) {
      minX = Math.min(minX, a.x);
      minY = Math.min(minY, a.y);
      maxX = Math.max(maxX, a.x);
      maxY = Math.max(maxY, a.y);
    }
    const s = Math.min(this.pxPerBond() * 1.4, (w - 80) / (maxX - minX + 1.5), (h - 80) / (maxY - minY + 1.5));
    this.view = { s, ox: (minX + maxX) / 2 - w / 2 / s, oy: (minY + maxY) / 2 - h / 2 / s };
    this.render();
  }

  /**
   * Runs a layout change (a side bar shown or hidden) so that the drawing stays where it is on
   * the screen: the view follows the drawing area's moved edge.
   */
  keepInPlace(change: () => void): void {
    const r0 = this.svg.getBoundingClientRect();
    change();
    const r1 = this.svg.getBoundingClientRect();
    this.view.ox += (r1.left - r0.left) / this.view.s;
    this.view.oy += (r1.top - r0.top) / this.view.s;
    this.render();
  }

  // ---------------------------------------------------------------- rendering

  render(): void {
    setDrawingGeometry(this.style.chainAngle, this.style.snapAngle);
    const rect = this.svg.getBoundingClientRect();
    const bl = this.style.bondLength;
    if (this.viewBl && this.viewBl !== bl) {
      // Same screen size per pt: longer bonds look longer, fonts and line widths stay as they are.
      const w = rect.width || 800;
      const h = rect.height || 600;
      const v = this.view;
      const cx = v.ox + w / 2 / v.s;
      const cy = v.oy + h / 2 / v.s;
      const s = (v.s * bl) / this.viewBl;
      this.view = { s, ox: cx - w / 2 / s, oy: cy - h / 2 / s };
    }
    this.viewBl = bl;
    const { ox, oy, s } = this.view;
    setSnapScale(this.fine());
    this.cb.onZoom?.(this.zoom);
    this.svg.setAttribute('viewBox', `${ox * bl} ${oy * bl} ${((rect.width || 800) / s) * bl} ${((rect.height || 600) / s) * bl}`);
    this.bodyLayer.innerHTML = renderBody(this.mol, {
      style: this.style,
      colors: this.settings.colors,
      dativeArrows: this.settings.dativeArrows,
      aromaticCircles: this.settings.aromaticCircles,
      lonePairs: this.settings.lonePairs,
      hapticStyle: this.settings.hapticStyle,
      bondGradient: this.settings.bondGradient,
      endGradient: this.settings.endGradient,
      bondColoring: this.settings.bondColoring,
      atomCip: this.settings.showCip ? this.atomCip : undefined,
      bondCip: this.settings.showCip ? this.bondCip : undefined,
      editor: true,
    });
    this.renderOverlay();
  }

  /** Boxes of the group whose Arrange button is under the pointer (model units). */
  private groupPreview: { x1: number; y1: number; x2: number; y2: number }[] = [];

  private renderOverlay(): void {
    const bl = this.style.bondLength;
    const lw = this.style.lineWidth;
    let under = '';
    // A label highlight is opaque and would hide marks drawn under the drawing, so hover and
    // selection marks of highlighted atoms go on top, translucent.
    let marksOver = '';
    const h = this.hover;
    // The size handle of the ring fill under the pointer (or being dragged).
    const fillId = this.gesture?.mode === 'fillScale' ? this.gesture.id : h?.type === 'fill' ? h.id : this.fillNear;
    const fill = fillId !== null ? this.mol.ringFills.get(fillId) : undefined;
    if (fill && fill.atoms.every((id) => this.mol.atoms.has(id))) {
      const q = ringFillHandle(this.mol, fill);
      const hot = h?.type === 'fill' || this.gesture?.mode === 'fillScale';
      marksOver += `<circle cx="${q.x * bl}" cy="${q.y * bl}" r="${(hot ? 0.07 : 0.05) * bl}" fill="#fff" stroke="#2563eb" stroke-width="0.9"/>`;
    }
    if (h?.type === 'atom' && this.mol.atoms.has(h.id)) {
      const a = this.mol.atom(h.id);
      if (a.highlight) marksOver += `<circle cx="${a.x * bl}" cy="${a.y * bl}" r="${0.3 * bl}" fill="#2563eb" fill-opacity="0.28"/>`;
      else under = `<circle cx="${a.x * bl}" cy="${a.y * bl}" r="${0.3 * bl}" fill="#dbe6fe"/>`;
    } else if (h?.type === 'bond' && this.mol.bonds.has(h.id)) {
      const b = this.mol.bonds.get(h.id)!;
      const p = this.mol.atom(b.a);
      const q = this.mol.atom(b.b);
      const mark = `<line x1="${p.x * bl}" y1="${p.y * bl}" x2="${q.x * bl}" y2="${q.y * bl}" stroke-width="${0.3 * bl}" stroke-linecap="round"`;
      if (b.highlight) marksOver += `${mark} stroke="#2563eb" stroke-opacity="0.28"/>`;
      else under = `${mark} stroke="#dbe6fe"/>`;
    } else if (h?.type === 'haptic' && this.mol.haptics.has(h.id)) {
      const hp = this.mol.haptics.get(h.id)!;
      const m = this.mol.atom(hp.metal);
      const c = this.mol.centroid(hp.atoms);
      under = `<line x1="${m.x * bl}" y1="${m.y * bl}" x2="${c.x * bl}" y2="${c.y * bl}" stroke="#dbe6fe" stroke-width="${0.25 * bl}" stroke-linecap="round"/>`;
    } else if (h?.type === 'bracket' && this.mol.brackets.has(h.id)) {
      const br = this.mol.brackets.get(h.id)!;
      const line = (x: number) => `<line x1="${x * bl}" y1="${br.y1 * bl}" x2="${x * bl}" y2="${br.y2 * bl}" stroke="#dbe6fe" stroke-width="${0.25 * bl}" stroke-linecap="round"/>`;
      under = line(br.x1) + line(br.x2);
    } else if (h?.type === 'text' && this.mol.texts.has(h.id)) {
      under = this.textRect(this.mol.texts.get(h.id)!, '#dbe6fe');
    } else if (h?.type === 'shape' && this.mol.shapes.has(h.id)) {
      const sh = this.mol.shapes.get(h.id)!;
      marksOver += `<g opacity="0.45" stroke-width="2">${shapeSvg({ ...sh, dashed: false }, { ...this.style, lineWidth: this.style.lineWidth * 3 }, '#60a5fa')}</g>`;
      if (h.part === 'corner' || h.part === 'start') {
        const [x, y] = h.part === 'corner' ? [sh.x2, sh.y2] : [sh.x1, sh.y1];
        marksOver += `<circle cx="${x * bl}" cy="${y * bl}" r="${0.12 * bl}" fill="#2563eb" fill-opacity="0.35"/>`;
      }
      // The corner radius handle of a rectangle.
      const rh = radiusHandle(sh);
      if (rh) marksOver += `<circle cx="${rh.x * bl}" cy="${rh.y * bl}" r="${(h.part === 'radius' ? 0.07 : 0.05) * bl}" fill="#fff" stroke="#2563eb" stroke-width="0.9"/>`;
    } else if (h?.type === 'fill') {
      // drawn below together with the handle of the fill under the pointer
    } else if (h?.type === 'curve' && this.mol.curves.has(h.id)) {
      const g = curveGeometry(this.mol, this.mol.curves.get(h.id)!);
      if (g) {
        const P = (q: Point) => `${q.x * bl} ${q.y * bl}`;
        under = `<path d="M${P(g.p0)}C${P(g.c1)} ${P(g.c2)} ${P(g.p3)}" fill="none" stroke="#dbe6fe" stroke-width="${0.22 * bl}" stroke-linecap="round"/>`;
        if (h.part !== 'body') {
          const q = h.part === 'head' ? g.p3 : g.p0;
          marksOver += `<circle cx="${q.x * bl}" cy="${q.y * bl}" r="${0.12 * bl}" fill="#2563eb" fill-opacity="0.3"/>`;
        } else {
          const q = bezierAt(g, 0.5);
          marksOver += `<circle cx="${q.x * bl}" cy="${q.y * bl}" r="${0.08 * bl}" fill="#2563eb" fill-opacity="0.35"/>`;
        }
      }
    } else if (h?.type === 'arrow' && this.mol.arrows.has(h.id)) {
      const ar = this.mol.arrows.get(h.id)!;
      under = this.arrowMark(ar, '#dbe6fe');
      // The end under the pointer, which a drag moves.
      if (h.part === 'head' || h.part === 'tail') {
        const [x, y] = h.part === 'head' ? [ar.x2, ar.y2] : [ar.x1, ar.y1];
        marksOver += `<circle cx="${x * bl}" cy="${y * bl}" r="${0.14 * bl}" fill="#2563eb" fill-opacity="0.3"/>`;
      }
      // The bend handle in the middle of a straight arrow.
      const bh = bendHandle(ar);
      if (bh) marksOver += `<circle cx="${bh.x * bl}" cy="${bh.y * bl}" r="${(h.part === 'bend' ? 0.075 : 0.055) * bl}" fill="#fff" stroke="#2563eb" stroke-width="1"/>`;
      marksOver += this.arrowPointMarks(ar, h.part === 'point' || h.part === 'handle' ? h.index : undefined);
    } else if (h?.type === 'part' && this.mol.atoms.has(h.id)) {
      const a = this.mol.atom(h.id);
      const q = labelPartPositions(this.mol, a, this.style).find((x) => x.part === h.part);
      // The path the part really takes round the symbol (not a circle: the symbol is wider than high).
      const path = this.partPath(a, h.part);
      if (q && path.length) {
        const d = path.map((pt, i) => `${i ? 'L' : 'M'}${(pt.x * bl).toFixed(2)} ${(pt.y * bl).toFixed(2)}`).join(' ') + ' Z';
        marksOver += `<path d="${d}" fill="none" stroke="#2563eb" stroke-opacity="0.35" stroke-width="${0.6}" stroke-dasharray="2 2"/>`;
      }
      if (q) marksOver += `<circle cx="${q.x * bl}" cy="${q.y * bl}" r="${this.style.fontSize * 0.6}" fill="#2563eb" fill-opacity="0.18"/>`;
    } else if (h?.type === 'partial' && this.mol.atoms.has(h.id)) {
      const a = this.mol.atom(h.id);
      const q = this.partialAt(a);
      const r = (this.style.fontSize * (hasLabel(this.mol, a) ? 1 : 0.9)) / bl;
      // The circle the partial charge moves on, and the charge itself.
      marksOver += `<circle cx="${a.x * bl}" cy="${a.y * bl}" r="${r * bl}" fill="none" stroke="#2563eb" stroke-opacity="0.35" stroke-width="${0.6}" stroke-dasharray="2 2"/>`;
      marksOver += `<circle cx="${q.x * bl}" cy="${q.y * bl}" r="${this.style.fontSize * 0.5}" fill="#2563eb" fill-opacity="0.18"/>`;
    }
    for (const id of [...this.selection]) if (!this.mol.atoms.has(id)) this.selection.delete(id);
    for (const id of [...this.textSelection]) if (!this.mol.texts.has(id)) this.textSelection.delete(id);
    for (const id of this.textSelection) under = this.textRect(this.mol.texts.get(id)!, '#bfdbfe') + under;
    for (const id of [...this.arrowSelection]) if (!this.mol.arrows.has(id)) this.arrowSelection.delete(id);
    for (const id of this.arrowSelection) {
      under = this.arrowMark(this.mol.arrows.get(id)!, '#bfdbfe') + under;
      if (!(h?.type === 'arrow' && h.id === id)) marksOver += this.arrowPointMarks(this.mol.arrows.get(id)!);
    }
    for (const id of [...this.curveSelection]) if (!this.mol.curves.has(id)) this.curveSelection.delete(id);
    for (const id of this.curveSelection) {
      const g = curveGeometry(this.mol, this.mol.curves.get(id)!);
      if (!g) continue;
      const P = (q: Point) => `${q.x * bl} ${q.y * bl}`;
      under = `<path d="M${P(g.p0)}C${P(g.c1)} ${P(g.c2)} ${P(g.p3)}" fill="none" stroke="#bfdbfe" stroke-width="${0.22 * bl}" stroke-linecap="round"/>` + under;
    }
    for (const id of [...this.shapeSelection]) if (!this.mol.shapes.has(id)) this.shapeSelection.delete(id);
    for (const id of this.shapeSelection)
      under += `<g opacity="0.8">${shapeSvg({ ...this.mol.shapes.get(id)!, dashed: false, fill: undefined }, { ...this.style, lineWidth: 0.2 * bl }, '#bfdbfe')}</g>`;
    if (this.selection.size) {
      let sel = '';
      for (const b of this.mol.bonds.values()) {
        if (!this.selection.has(b.a) || !this.selection.has(b.b)) continue;
        const p = this.mol.atom(b.a);
        const q = this.mol.atom(b.b);
        sel += `<line x1="${p.x * bl}" y1="${p.y * bl}" x2="${q.x * bl}" y2="${q.y * bl}" stroke="#bfdbfe" stroke-width="${0.26 * bl}" stroke-linecap="round"/>`;
      }
      for (const id of this.selection) {
        const a = this.mol.atom(id);
        if (a.highlight) marksOver += `<circle cx="${a.x * bl}" cy="${a.y * bl}" r="${0.2 * bl}" fill="#2563eb" fill-opacity="0.22"/>`;
        else sel += `<circle cx="${a.x * bl}" cy="${a.y * bl}" r="${0.2 * bl}" fill="#bfdbfe"/>`;
      }
      under = sel + under;
    }
    this.underLayer.innerHTML = under;
    let over = marksOver;
    // The group under the pointer in the Arrange window: a light box round each of its objects.
    const pad = 0.15;
    for (const b of this.groupPreview)
      over += `<rect x="${(b.x1 - pad) * bl}" y="${(b.y1 - pad) * bl}" width="${(b.x2 - b.x1 + 2 * pad) * bl}" height="${(b.y2 - b.y1 + 2 * pad) * bl}" rx="${0.12 * bl}" fill="#2563eb" fill-opacity="0.07" stroke="#2563eb" stroke-opacity="0.45" stroke-width="${lw}" pointer-events="none"/>`;
    // An opened group: a dashed box round all of it.
    if (this.openGroup !== null) {
      const sets: SelectionSets = { atoms: new Set(), texts: new Set(), arrows: new Set(), shapes: new Set(), curves: new Set() };
      selectGroup(this.mol, sets, this.openGroup);
      const b = selectionBox(this.mol, this.style, { atoms: [...sets.atoms], arrows: sets.arrows, texts: sets.texts, shapes: sets.shapes, curves: sets.curves });
      if (!b) this.openGroup = null;
      else over += `<rect x="${(b.x1 - 0.25) * bl}" y="${(b.y1 - 0.25) * bl}" width="${(b.x2 - b.x1 + 0.5) * bl}" height="${(b.y2 - b.y1 + 0.5) * bl}" fill="none" stroke="#2563eb" stroke-opacity="0.55" stroke-width="${lw}" stroke-dasharray="${lw * 5} ${lw * 3}" pointer-events="none"/>`;
    }
    // Scale handle: a dashed box round the selection while scaling, a small square at its corner.
    const scaleAt = this.scaleHandle();
    if (scaleAt) {
      const hot = h?.type === 'scale' || this.gesture?.mode === 'scale';
      const r = (hot ? 0.085 : 0.065) * bl;
      if (this.gesture?.mode === 'scale') {
        const b = this.selectionBox();
        if (b) over += `<rect x="${b.x1 * bl}" y="${b.y1 * bl}" width="${(b.x2 - b.x1) * bl}" height="${(b.y2 - b.y1) * bl}" fill="none" stroke="#2563eb" stroke-opacity="0.5" stroke-width="${lw}" stroke-dasharray="${lw * 4} ${lw * 3}"/>`;
      }
      over += `<rect class="scale-handle" x="${scaleAt.x * bl - r}" y="${scaleAt.y * bl - r}" width="${2 * r}" height="${2 * r}" fill="${hot ? '#2563eb' : '#fff'}" stroke="#2563eb" stroke-width="1"><title>Drag to scale the selection</title></rect>`;
    }
    if (this.gesture?.mode === 'select' && this.gesture.points.length > 1) {
      const pts = this.gesture.points;
      const attrs = `fill="#2563eb" fill-opacity="0.06" stroke="#2563eb" stroke-width="${lw}" stroke-dasharray="${lw * 4} ${lw * 3}"`;
      if (this.tool === 'lasso') over += `<polygon points="${pts.map((q) => `${q.x * bl},${q.y * bl}`).join(' ')}" ${attrs}/>`;
      else {
        const [a, b] = [pts[0], pts[pts.length - 1]];
        over += `<rect x="${Math.min(a.x, b.x) * bl}" y="${Math.min(a.y, b.y) * bl}" width="${Math.abs(b.x - a.x) * bl}" height="${Math.abs(b.y - a.y) * bl}" ${attrs}/>`;
      }
    }
    if (this.gesture?.mode === 'bracket') {
      const { start: a, end: b } = this.gesture;
      if (Math.abs(b.x - a.x) > 0.05 && Math.abs(b.y - a.y) > 0.05) {
        const preview: Bracket = { id: 0, kind: this.bracketKind, x1: Math.min(a.x, b.x), y1: Math.min(a.y, b.y), x2: Math.max(a.x, b.x), y2: Math.max(a.y, b.y) };
        over += `<g opacity="0.55">${bracketSvg(preview, this.style, '#2563eb')}</g>`;
      }
    }
    if (this.gesture?.mode === 'shape') {
      const sh = this.newShape(this.gesture.start, this.gesture.end, this.gesture.square);
      if (sh) over += `<g opacity="0.55">${shapeSvg(sh, this.style, '#2563eb')}</g>`;
    }
    if (this.gesture?.mode === 'curve') {
      const g = this.gesture;
      const to = this.curveAnchor(g.end, g.from);
      if (dist(g.start, g.end) >= 0.3) over += `<g opacity="0.55">${curveSvg(this.mol, { id: 0, kind: this.curveKind, from: g.from, to }, this.style, '#2563eb')}</g>`;
    }
    if (this.gesture?.mode === 'arrow') {
      const ar = this.newArrow(this.gesture.start, this.gesture.end, this.gesture.free);
      if (ar) over += `<g opacity="0.55">${arrowShapeSvg(ar, this.style, '#2563eb')}</g>`;
    }
    if (this.gesture?.mode === 'stroke' && this.gesture.points.length > 1) {
      // The pen trace is faint and fades out after a moment; the chain it makes is drawn clearly.
      const g = this.gesture;
      const now = performance.now();
      const FADE = 900;
      let i = 0;
      while (i < g.points.length - 1 && now - g.times[i + 1] > FADE) i++;
      const STEP = 6;
      for (let j = i; j < g.points.length - 1; j += STEP) {
        const piece = g.points.slice(j, Math.min(g.points.length, j + STEP + 1));
        const age = (now - g.times[Math.min(g.times.length - 1, j + STEP)]) / FADE;
        const op = 0.3 * Math.max(0, 1 - age);
        if (op < 0.01 || piece.length < 2) continue;
        over += `<polyline points="${piece.map((q) => `${q.x * bl},${q.y * bl}`).join(' ')}" fill="none" stroke="#2563eb" stroke-opacity="${op.toFixed(3)}" stroke-width="${lw * 1.4}" stroke-linecap="round" stroke-linejoin="round"/>`;
      }
    }
    if (this.gesture?.mode === 'stroke' && this.preview) {
      const pm = this.preview.mol;
      for (const id of this.preview.bonds) {
        const b = pm.bonds.get(id)!;
        const p = pm.atom(b.a);
        const q = pm.atom(b.b);
        over += `<line x1="${p.x * bl}" y1="${p.y * bl}" x2="${q.x * bl}" y2="${q.y * bl}" stroke="#1d4ed8" stroke-opacity="0.9" stroke-width="${lw * 1.5}" stroke-linecap="round"/>`;
      }
    }
    over += this.ghostSvg();
    this.overlayLayer.innerHTML = over;
  }

  // ---------------------------------------------------------------- analysis

  private emitChange(): void {
    this.emitInfoOnly();
    window.clearTimeout(this.analysisTimer);
    // SMILES and InChI are only worked out while someone looks at them (Properties open, R/S
    // shown); otherwise they are marked out of date and computed when asked for.
    if (!this.settings.showCip && this.cb.analysisWanted && !this.cb.analysisWanted()) {
      this.analysisStale = true;
      return;
    }
    this.analysisTimer = window.setTimeout(() => void this.runAnalysis(), 250);
  }

  /** SMILES, InChI and CIP labels are out of date (not computed since the last change). */
  private analysisStale = false;

  /** Works out SMILES, InChI and CIP labels now if they are out of date (Properties opened). */
  async refreshAnalysis(): Promise<void> {
    if (!this.analysisStale) return;
    window.clearTimeout(this.analysisTimer);
    await this.runAnalysis();
  }

  private async runAnalysis(): Promise<void> {
    const seq = ++this.analysisSeq;
    this.analysisStale = false;
    if (this.mol.atoms.size === 0) {
      this.smiles = '';
      this.inchi = '';
      this.inchiKey = '';
      this.note = '';
      return this.emitInfoOnly();
    }
    const loading = !isRDKitLoaded();
    if (loading) this.cb.onStatus?.('Loading chemistry core (RDKit, local)…');
    try {
      await loadRDKit();
      const res = await analyse(this.mol);
      // With a selection, the SMILES describes the selected part only (CIP labels stay global).
      const part = this.selectedPart();
      const partRes = part ? await analyse(part.forSmiles) : null;
      if (seq !== this.analysisSeq) return;
      if (!res) {
        this.smiles = '';
        this.inchi = '';
        this.inchiKey = '';
        this.note = 'RDKit could not interpret this structure (check valences).';
      } else {
        this.smiles = part ? (partRes?.smiles ?? '') : res.smiles;
        const r = part ? partRes : res;
        this.inchi = r?.inchi ?? '';
        this.inchiKey = r?.inchiKey ?? '';
        this.note = (part ? `Selection: ${part.fragment.atoms.size} of ${this.mol.atoms.size} atoms. ` : '') + ((part ? partRes?.warning : res.warning) ?? '');
        this.atomCip = res.atomCip;
        this.bondCip = res.bondCip;
      }
      if (loading) this.cb.onStatus?.(''); // clear only our own message, keep e.g. a lookup result
      this.render();
      this.emitInfoOnly();
    } catch (err) {
      this.note = `Chemistry core failed to load: ${(err as Error).message}`;
      this.emitInfoOnly();
    }
  }

  /**
   * The selected part, when a selection covers some but not all atoms. `fragment` keeps the
   * hydrogens each atom has in the whole drawing (formula of the part as drawn); `forSmiles`
   * has free valences filled with H, as an isolated molecule.
   */
  private selectedPart(): { fragment: Molecule; forSmiles: Molecule } | null {
    const ids = [...this.selection].filter((id) => this.mol.atoms.has(id));
    if (!ids.length || ids.length === this.mol.atoms.size) return null;
    const forSmiles = this.mol.subset(ids);
    const fragment = forSmiles.clone();
    for (const a of fragment.atoms.values()) if (!a.abbr && a.hCount === undefined) a.hCount = implicitHydrogens(this.mol, this.mol.atom(a.id));
    return { fragment, forSmiles };
  }

  private emitInfoOnly(): void {
    const target = this.selectedPart()?.fragment ?? this.mol;
    const f = formula(target);
    const sub = (s: string) => s.replace(/\^(\d+)/g, '<sup>$1</sup>').replace(/([A-Za-z\]])(\d+)/g, '$1<sub>$2</sub>');
    this.cb.onChange?.({
      formula: target.atoms.size ? sub(f.formula.replace(/(\d*[+−])$/, '<sup>$1</sup>')) : '–',
      mw: target.atoms.size ? f.mw.toFixed(3) : '–',
      exact: target.atoms.size ? f.exactMass.toFixed(4) : '–',
      smiles: this.smiles || '–',
      inchi: this.inchi || '–',
      inchiKey: this.inchiKey || '–',
      note: [this.note, valenceMessage(valenceProblems(this.mol))].filter(Boolean).join(' '),
    });
  }

  // ---------------------------------------------------------------- pointer

  private toModel(e: { clientX: number; clientY: number }): Point {
    const r = this.svg.getBoundingClientRect();
    return { x: this.view.ox + (e.clientX - r.left) / this.view.s, y: this.view.oy + (e.clientY - r.top) / this.view.s };
  }

  /**
   * Where a movable label part (H, charge, mass number, first unit of a group label) would sit
   * for every angle round its atom: the guide drawn while it is hovered or dragged.
   */
  private partPath(a: Atom, part: LabelPart): Point[] {
    const out: Point[] = [];
    for (let deg = -180; deg < 180; deg += 4) {
      const probe = { ...a, [PART_ANGLE[part]]: deg };
      const q = labelPartPositions(this.mol, probe, this.style).find((x) => x.part === part);
      if (q) out.push(q);
    }
    return out;
  }

  /** Position of an atom's partial charge, as drawn. */
  private partialAt(a: Atom): Point {
    return partialPosition(this.mol, a, this.style, !!(this.settings.showCip && this.atomCip?.get(a.id)));
  }

  private hitTest(p: Point): Hover {
    // Reach shrinks when zoomed in (about the same distance on the screen).
    const k = this.fine();
    const sh = this.scaleHandle();
    if (sh && dist(p, sh) < 0.16 * k) return { type: 'scale', id: 0 };
    // Partial charges first: small marks next to atoms that would otherwise catch the pointer.
    let pBest: Atom | null = null;
    let pD = (this.style.fontSize * 0.55) / this.style.bondLength;
    for (const x of this.mol.atoms.values()) {
      if (!x.partial) continue;
      const d = dist(p, this.partialAt(x));
      if (d < pD && d < dist(p, x)) {
        pD = d;
        pBest = x;
      }
    }
    if (pBest) return { type: 'partial', id: pBest.id };
    // The H, charge and mass number of a label, which can be moved round the symbol.
    let lBest: { id: number; part: LabelPart } | null = null;
    let lD = (this.style.fontSize * 0.5) / this.style.bondLength;
    for (const x of this.mol.atoms.values()) {
      for (const q of labelPartPositions(this.mol, x, this.style)) {
        const d = dist(p, q);
        if (d < lD && d < dist(p, x)) {
          lD = d;
          lBest = { id: x.id, part: q.part };
        }
      }
    }
    if (lBest) return { type: 'part', ...lBest };
    // Curved arrows before atoms: their ends sit close to atoms and bonds.
    for (const c of [...this.mol.curves.values()].reverse()) {
      const part = curvePartAt(this.mol, c, p, 0.1 * k);
      if (part) return { type: 'curve', id: c.id, part };
    }
    for (const f of this.mol.ringFills.values()) {
      if (!f.atoms.every((id) => this.mol.atoms.has(id))) continue;
      if (dist(p, ringFillHandle(this.mol, f)) < 0.1 * k) return { type: 'fill', id: f.id };
    }
    const a = nearestAtom(this.mol, p, 0.32 * k);
    if (a) return { type: 'atom', id: a.id };
    const t = this.textAt(p);
    if (t) return { type: 'text', id: t.id };
    for (const ar of [...this.mol.arrows.values()].reverse()) {
      const pt = arrowPointAt(ar, p, 0.14 * k);
      if (pt) return { type: 'arrow', id: ar.id, part: pt.handle ? 'handle' : 'point', index: pt.index, ...(pt.inHandle ? { inHandle: true } : {}) };
      const part = arrowPartAt(ar, p, this.style);
      if (part) return { type: 'arrow', id: ar.id, part };
    }
    // Bonds and η bonds compete: the closer line wins (an η line can run close to ring bonds).
    let best: Hover = null;
    let bestD = 0.18 * k;
    const b = nearestBond(this.mol, p, 0.18 * k);
    if (b) {
      best = { type: 'bond', id: b.id };
      bestD = distToSegment(p, this.mol.atom(b.a), this.mol.atom(b.b));
    }
    for (const h of this.mol.haptics.values()) {
      const d = distToSegment(p, this.mol.atom(h.metal), this.mol.centroid(h.atoms));
      if (d < bestD) {
        best = { type: 'haptic', id: h.id };
        bestD = d;
      }
    }
    for (const br of this.mol.brackets.values()) {
      const d = bracketDistance(br, p);
      if (d < bestD) {
        best = { type: 'bracket', id: br.id };
        bestD = d;
      }
    }
    if (best) return best;
    // Shapes last: a filled frame lies behind the structures it holds.
    for (const sh of [...this.mol.shapes.values()].reverse()) {
      const part = shapePartAt(sh, p);
      if (part) return { type: 'shape', id: sh.id, part };
    }
    return null;
  }

  /**
   * Compound numbers that move with a group of moved atoms (anchored to one of them), leaving
   * out those already moved as text. A single atom (a label being placed) moves alone.
   */
  private numbersOf(atoms: number[], texts: number[] = []): number[] {
    if (atoms.length < 2) return [];
    const set = new Set(atoms);
    const skip = new Set(texts);
    return [...this.mol.texts.values()].filter((t) => t.kind === 'number' && t.anchor !== undefined && set.has(t.anchor) && !skip.has(t.id)).map((t) => t.id);
  }

  /**
   * Puts a bold compound number under each selected structure (or every structure when nothing
   * is selected) that has none yet; numbers run consecutively in reading order.
   */
  addCompoundNumbers(): void {
    const sel = [...this.selection].filter((id) => this.mol.atoms.has(id));
    const added = addNumbers(this.mol, this.style, sel.length ? sel : undefined);
    if (!added.length) {
      this.cb.onStatus?.(this.mol.atoms.size ? 'Every structure already has a number · right-click a number to change it' : 'Draw a structure first');
      return;
    }
    this.commit();
    this.cb.onStatus?.(`${added.length} compound number${added.length === 1 ? '' : 's'} added · they renumber themselves in reading order; type your own (3a) in a number's menu`);
  }

  /**
   * Lines up the selected parts of a scheme (or the whole drawing): structures, horizontal
   * arrows and "+" signs of a row on one centre line with even gaps.
   */
  arrange(): void {
    const atoms = [...this.selection].filter((id) => this.mol.atoms.has(id));
    // Selected atoms that are only part of their structure are reference atoms: that part goes
    // on the row's centre line. With nothing else selected the whole drawing is arranged.
    const ref = new Set(atoms);
    const whole = structuresOf(this.mol, atoms).some((comp) => comp.every((id) => ref.has(id)));
    const any = whole || this.arrowSelection.size || this.textSelection.size;
    const rows = any
      ? arrangeScheme(this.mol, this.style, atoms, this.arrowSelection, this.textSelection, ref)
      : arrangeScheme(this.mol, this.style, null, null, null, ref);
    if (!rows) {
      this.cb.onStatus?.('Nothing to arrange · a row needs at least two parts (structures, arrows, + signs)');
      return;
    }
    this.commit();
    this.cb.onStatus?.(`Scheme arranged (${rows} row${rows === 1 ? '' : 's'}) · Ctrl+Z undoes it`);
  }

  private objectSelection(): ObjectSelection {
    return {
      atoms: [...this.selection].filter((id) => this.mol.atoms.has(id)),
      arrows: this.arrowSelection,
      texts: this.textSelection,
      shapes: this.shapeSelection,
      curves: this.curveSelection,
    };
  }

  /** Aligns the selected objects (structures, arrows, texts, shapes) on a common edge or middle. */
  align(mode: AlignMode): void {
    const n = alignObjects(this.mol, this.style, this.objectSelection(), mode);
    if (!n) {
      this.cb.onStatus?.('Align: select at least two objects (structures, arrows, texts, shapes); selected atoms of a structure are its reference');
      return;
    }
    this.commit();
    this.cb.onStatus?.(`${n} objects aligned · Ctrl+Z undoes it`);
  }

  /**
   * Scales the selection (or everything) by `factor` about its middle. Structures may be scaled
   * too (Leon 2026-12-13); their bonds then differ from the style's bond length, which the
   * status line says.
   */
  scale(factor: number): void {
    if (!Number.isFinite(factor) || factor <= 0 || Math.abs(factor - 1) < 1e-6) return;
    const r = scaleObjects(this.mol, this.style, this.anySelected() ? this.objectSelection() : null, factor);
    if (!r.objects) {
      this.cb.onStatus?.('Scale: nothing to scale · draw or select something first');
      return;
    }
    this.commit();
    this.scaleStatus(Math.max(SCALE_MIN, Math.min(SCALE_MAX, factor)));
  }

  /** Back to the journal style's size: the selected structures (or all) get the style's bond length again. */
  resetScale(): void {
    const n = resetScale(this.mol, this.style, this.anySelected() ? this.objectSelection() : null);
    if (!n) {
      this.cb.onStatus?.(`Journal size: the ${this.anySelected() ? 'selected structures already have' : 'structures already have'} the ${this.style.name} bond length`);
      return;
    }
    this.commit();
    this.cb.onStatus?.(`${n} structure${n === 1 ? '' : 's'} back to the ${this.style.name} bond length · Ctrl+Z undoes it`);
  }

  /** The groups of the drawing (for the Arrange window), in order of creation. */
  groupList(): { id: number; objects: number }[] {
    return listGroups(this.mol);
  }

  /** Closes the opened group (its members are selected together again). */
  private closeGroup(): void {
    this.openGroup = null;
    this.renderOverlay();
  }

  /** Marks the objects of group `id` lightly (pointer over its button), or nothing (null). */
  previewGroup(id: number | null): void {
    this.groupPreview = [];
    if (id !== null) {
      const sets: SelectionSets = { atoms: new Set(), texts: new Set(), arrows: new Set(), shapes: new Set(), curves: new Set() };
      selectGroup(this.mol, sets, id);
      this.groupPreview = objectBoxes(this.mol, this.style, { atoms: [...sets.atoms], arrows: sets.arrows, texts: sets.texts, shapes: sets.shapes, curves: sets.curves });
      // Curved arrows: a box round their end points.
      for (const cid of sets.curves) {
        const c = this.mol.curves.get(cid);
        const g = c ? curveGeometry(this.mol, c, this.style) : null;
        const pts = g ? [g.p0, g.c1, g.c2, g.p3] : [];
        if (pts.length) this.groupPreview.push({ x1: Math.min(...pts.map((q) => q.x)), y1: Math.min(...pts.map((q) => q.y)), x2: Math.max(...pts.map((q) => q.x)), y2: Math.max(...pts.map((q) => q.y)) });
      }
    }
    this.renderOverlay();
  }

  /** Selects group `id` (Select tool keeps it; drag to move, Del deletes). */
  selectGroup(id: number): void {
    this.openGroup = null;
    selectGroup(this.mol, this.selectionSets(), id);
    this.renderOverlay();
    this.emitChange();
    this.cb.onStatus?.(this.describeSelection());
  }

  private scaleStatus(f: number): void {
    const pc = Math.round(f * 100);
    const bonds = [...this.mol.bonds.values()].some((b) => this.selection.has(b.a) || this.selection.has(b.b)) || !this.anySelected();
    this.cb.onStatus?.(
      bonds && this.mol.bonds.size
        ? `Scaled to ${pc} % · the bonds now differ from the ${this.style.name} bond length (journal style); Clean gives standard lengths again`
        : `Scaled to ${pc} % · Ctrl+Z undoes it`,
    );
  }

  /** Box (model units) around the selection, or null when nothing is selected. */
  private selectionBox(): { x1: number; y1: number; x2: number; y2: number } | null {
    if (!this.anySelected()) return null;
    return selectionBox(this.mol, this.style, this.objectSelection());
  }

  /** Where the scale handle is: outside the lower right corner of the selection (select tools, two or more atoms or any object). */
  private scaleHandle(): Point | null {
    if (this.tool !== 'select' && this.tool !== 'lasso') return null;
    if (this.gesture && this.gesture.mode !== 'scale') return null;
    const n = this.selection.size + this.textSelection.size + this.arrowSelection.size + this.shapeSelection.size;
    if (n < 2 && !this.arrowSelection.size && !this.shapeSelection.size) return null;
    const b = this.selectionBox();
    if (!b) return null;
    const pad = 0.25;
    return { x: b.x2 + pad, y: b.y2 + pad };
  }

  /** Spaces three or more selected objects evenly, horizontally or vertically. */
  distribute(axis: 'x' | 'y'): void {
    const n = distributeObjects(this.mol, this.style, this.objectSelection(), axis);
    if (!n) {
      this.cb.onStatus?.('Distribute: select at least three objects');
      return;
    }
    this.commit();
    this.cb.onStatus?.(`${n} objects spaced evenly · Ctrl+Z undoes it`);
  }

  /** Mirrors the selection (only the selected atoms of a structure) or the whole drawing: a true mirror image. */
  mirror(axis: 'x' | 'y'): void {
    const any = this.anySelected();
    const stereo = [...this.mol.bonds.values()].some((b) => b.stereo === 'wedge' || b.stereo === 'hash');
    if (!mirrorObjects(this.mol, this.style, any ? this.objectSelection() : null, axis)) return;
    this.commit();
    this.cb.onStatus?.(
      `Mirrored ${axis === 'x' ? 'left ↔ right' : 'top ↔ bottom'}${stereo ? ' · mirror image: stereocentres (R/S) and front/back are inverted' : ''} · Ctrl+Z undoes it`,
    );
  }

  /** Background mark of an arrow and its conditions (hover, selection) in the overlay. */
  private arrowMark(ar: Arrow, fill: string): string {
    const bl = this.style.bondLength;
    const e = arrowExtent(ar, this.style);
    const pad = 0.08 * bl;
    return `<rect x="${e.x1 - pad}" y="${e.y1 - pad}" width="${e.x2 - e.x1 + 2 * pad}" height="${e.y2 - e.y1 + 2 * pad}" rx="${0.08 * bl}" fill="${fill}"/>`;
  }

  /** Through points of a bent arrow, and the tangent handle of the active one (or of points with own handles). */
  private arrowPointMarks(ar: Arrow, active?: number): string {
    if (!ar.via?.length) return '';
    const bl = this.style.bondLength;
    const ctl = arrowControls(ar);
    let out = '';
    for (const [i, v] of ar.via.entries()) {
      // The tangent of every point: a line through it with a round handle at each end.
      const c = ctl[i];
      if (c) {
        out += `<path d="M${c.in.x * bl} ${c.in.y * bl}L${c.out.x * bl} ${c.out.y * bl}" stroke="#2563eb" stroke-opacity="0.5" stroke-width="0.6"/>`;
        for (const q of [c.in, c.out]) out += `<circle cx="${q.x * bl}" cy="${q.y * bl}" r="${(i === active ? 0.055 : 0.045) * bl}" fill="#fff" stroke="#2563eb" stroke-width="0.7"/>`;
      }
      const r = (i === active ? 0.08 : 0.06) * bl;
      out += `<rect x="${v.x * bl - r}" y="${v.y * bl - r}" width="${2 * r}" height="${2 * r}" fill="#fff" stroke="#2563eb" stroke-width="0.8"/>`;
    }
    return out;
  }

  /**
   * The arrow a drag of the arrow tool from a to b draws: its direction snaps to the angle grid
   * (shift: free). A click without dragging gives a horizontal arrow of 2.5 bond lengths.
   */
  private newArrow(a: Point, b: Point, free = false): Arrow | null {
    const len = dist(a, b);
    if (len < 0.3) return null;
    let ang = Math.atan2(b.y - a.y, b.x - a.x);
    if (!free) {
      const step = (this.style.snapAngle * Math.PI) / 180;
      ang = Math.round(ang / step) * step;
    }
    return { id: 0, ...this.arrowStyle, x1: a.x, y1: a.y, x2: a.x + Math.cos(ang) * len, y2: a.y + Math.sin(ang) * len };
  }

  /** The shape a drag of the shape tool from a to b draws (shift: square or circle, lines on the angle grid). */
  private newShape(a: Point, b: Point, square: boolean): Shape | null {
    if (dist(a, b) < 0.15) return null;
    let [x2, y2] = [b.x, b.y];
    if (square && this.shapeKind !== 'line') {
      const s = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      [x2, y2] = [a.x + Math.sign(b.x - a.x || 1) * s, a.y + Math.sign(b.y - a.y || 1) * s];
    } else if (square) {
      const ar = this.newArrow(a, b);
      if (ar) [x2, y2] = [ar.x2, ar.y2];
    }
    return { id: 0, kind: this.shapeKind, x1: a.x, y1: a.y, x2, y2, ...(this.shapeKind === 'rect' && this.rectRadius > 0 ? { radius: this.rectRadius } : {}) };
  }

  /**
   * What a curved arrow end at p attaches to: an atom (lone pair or receiving atom), else a
   * bond, else the free point. `other` is the arrow's other end: an end never attaches to it.
   */
  private curveAnchor(p: Point, other?: CurveEnd): CurveEnd {
    const same = (e: CurveEnd) => !!other && JSON.stringify(e) === JSON.stringify(other);
    const k = this.fine();
    const a = nearestAtom(this.mol, p, 0.32 * k);
    if (a && !same({ atom: a.id })) return { atom: a.id };
    const b = nearestBond(this.mol, p, 0.2 * k);
    if (b && !same({ bond: b.id })) return { bond: b.id };
    return { x: p.x, y: p.y };
  }

  /** Background mark of a text box (hover, selection) in the overlay. */
  private textRect(t: TextBox, fill: string): string {
    const bl = this.style.bondLength;
    const e = this.textExtent(t);
    const pad = 0.08;
    return `<rect x="${(e.x1 - pad) * bl}" y="${(e.y1 - pad) * bl}" width="${(e.x2 - e.x1 + 2 * pad) * bl}" height="${(e.y2 - e.y1 + 2 * pad) * bl}" rx="${0.08 * bl}" fill="${fill}"/>`;
  }

  /** Extent of a text box in model units. */
  private textExtent(t: TextBox): { x1: number; y1: number; x2: number; y2: number } {
    const k = this.style.bondLength;
    const e = textBoxExtent(t, this.style);
    return { x1: e.x1 / k, y1: e.y1 / k, x2: e.x2 / k, y2: e.y2 / k };
  }

  /** The text box under p (topmost first). */
  private textAt(p: Point): TextBox | null {
    const pad = 0.1;
    for (const t of [...this.mol.texts.values()].reverse()) {
      const e = this.textExtent(t);
      if (p.x >= e.x1 - pad && p.x <= e.x2 + pad && p.y >= e.y1 - pad && p.y <= e.y2 + pad) return t;
    }
    return null;
  }

  private setHover(h: Hover): void {
    const same =
      h?.type === this.hover?.type &&
      h?.id === this.hover?.id &&
      (h?.type !== 'arrow' || (this.hover?.type === 'arrow' && h.part === this.hover.part && h.index === this.hover.index)) &&
      (h?.type !== 'curve' || (this.hover?.type === 'curve' && h.part === this.hover.part));
    if (same) return;
    this.hover = h;
    this.keys.reset();
    this.keyTarget = null;
    this.svg.classList.toggle('over-scale', h?.type === 'scale');
    this.renderOverlay();
    this.cb.onStatus?.(this.describeHover());
  }

  private describeHover(): string {
    const h = this.hover;
    if (!h) return '';
    if (h.type === 'scale') return 'Drag to scale the selection (5 % steps, Shift: free); structures too, their bonds then differ from the journal style';
    if (h.type === 'part') {
      const what = { H: 'Hydrogen', charge: 'Charge', iso: 'Mass number', label: 'Rest of the group label' }[h.part];
      return `${what} of the label · drag it round the symbol (snaps to the four sides, shift: 15° steps), Del puts it back where it goes automatically, right-click for the atom menu`;
    }
    if (h.type === 'partial') return 'Partial charge · drag to move it around the atom (shift: 15° steps), Del to remove, right-click for the atom menu';
    if (h.type === 'atom') {
      const a = this.mol.atom(h.id);
      if (a.abbr) return `Group ${a.abbr} · type a symbol or abbreviation, right-click for more`;
      const hc = implicitHydrogens(this.mol, a);
      return `Atom ${a.isotope ?? ''}${shownSymbol(a.el)}${hc ? `H${hc > 1 ? hc : ''}` : ''}${a.charge ? ` (charge ${a.charge > 0 ? '+' : ''}${a.charge})` : ''} · type a symbol or group (OMe, Ph...), +/− for charge, right-click for more`;
    }
    if (h.type === 'bond') return 'Bond · 1/2/3 order, W wedge, H hash, B bold, D dative (D + W/H: dative wedge), - dashed, . dotted, F flip, Del delete';
    if (h.type === 'bracket') return 'Brackets · drag to move, right-click for charge or n, Del delete';
    if (h.type === 'text') return 'Text · drag to move, click with the text tool or right-click to edit, Del delete';
    if (h.type === 'fill') return 'Ring fill, size handle · drag towards the centre to make the fill smaller, outwards for the whole ring';
    if (h.type === 'shape') {
      const name = SHAPE_NAMES[this.mol.shapes.get(h.id)?.kind ?? 'rect'];
      if (h.part === 'radius') return `${name}, corner radius · drag towards the middle to round the corners, into the corner for square ones`;
      if (h.part !== 'body') return `${name} · drag the handle to resize (shift: square / angle grid)`;
      return `${name} · drag to move, right-click for kind, dashed outline and fill, Del delete`;
    }
    if (h.type === 'curve') {
      const what = this.mol.curves.get(h.id)?.kind === 'single' ? 'Fishhook arrow (one electron)' : 'Curved arrow (electron pair)';
      if (h.part !== 'body') return `${what}, ${h.part === 'head' ? 'head' : 'tail'} · drag onto another atom or bond`;
      return `${what} · drag to bend it (or to the other side), right-click for kind and side, Del delete`;
    }
    if (h.type === 'arrow') {
      const arw = this.mol.arrows.get(h.id);
      const name = arw ? arrowName(arw) : 'Reaction';
      if (h.part === 'bend') return `${name} arrow, bend handle · drag to bend the arrow (adds a through point)`;
      if (h.part === 'point') return `${name} arrow, through point · drag to move it, drag a round handle for its tangent, double-click to remove`;
      if (h.part === 'handle') return `${name} arrow, tangent handle · drag to shape the curve (shift: angle grid)`;
      if (h.part !== 'body') return `${name} arrow, ${h.part === 'head' ? 'head' : 'tail'} end · drag to change length and direction (snaps to the angle grid, shift: free)`;
      const bent = !!this.mol.arrows.get(h.id)?.via?.length;
      if (bent && !this.arrowSelection.has(h.id)) return `${name} arrow · drag the curve to add a point there (the shape stays), click to select (then drag to move), double-click or right-click for conditions and kind, Del delete`;
      return `${name} arrow · drag to move, drag the round handle in the middle to bend, double-click or right-click for conditions and kind, Del delete`;
    }
    return 'η bond · Del delete, right-click for more';
  }

  /** A pointer gesture ends: atoms it drew get the automatic H rule (Settings → Auto H) at its commit. */
  private pointerUp(e: PointerEvent): void {
    try {
      this.onPointerUp(e);
    } finally {
      this.drawFrom = null;
    }
  }

  private onPointerDown(e: PointerEvent): void {
    if (e.button === 2) return;
    this.drawFrom = this.mol.peekId();
    if (!this.menu.hidden) {
      // A press on the drawing while a context menu is open only closes the menu.
      this.closeMenu();
      return;
    }
    if (e.pointerType === 'pen') {
      this.penDown = true;
      if (!this.penUsed && this.penFingersPan) this.cb.onStatus?.('Pen: the pen draws, one finger moves the drawing, two fingers zoom. A resting hand is ignored.');
      this.penUsed = true;
    }
    if (e.pointerType === 'touch' && (this.penDown || (e.width >= 40 && e.height >= 40))) {
      // Palm rejection: a hand resting on the screen while the pen draws (or a large contact area).
      this.ignoredPointers.add(e.pointerId);
      return;
    }
    this.svg.setPointerCapture(e.pointerId);
    if (e.pointerType === 'touch') {
      this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.touches.size === 2) {
        this.startPinch();
        return;
      }
      if (this.touches.size > 2 || this.gesture?.mode === 'pinch') return;
      if (this.penUsed && this.penFingersPan) {
        // Once a pen is used, a finger moves the drawing (the pen draws).
        this.gesture = { mode: 'pan', last: { x: e.clientX, y: e.clientY } };
        return;
      }
    }
    const p = this.toModel(e);
    if (e.pointerType !== 'mouse') {
      // Touch / pen: there is no hover, so hit-test here; a long press opens the context menu.
      this.setHover(this.hitTest(p));
      window.clearTimeout(this.longPress?.timer);
      const start = { x: e.clientX, y: e.clientY };
      this.longPress = {
        start,
        timer: window.setTimeout(() => {
          this.longPress = null;
          if (!this.hitTest(p) && !this.ringAt(p)) return;
          this.gesture = null;
          this.preview = null;
          this.ghost = null;
          this.badge.hidden = true;
          this.renderOverlay();
          this.openMenuAt(p, start.x, start.y);
        }, 550),
      };
    }
    if (e.button === 1 || (e.button === 0 && e.altKey)) {
      this.gesture = { mode: 'pan', last: { x: e.clientX, y: e.clientY } };
      return;
    }
    if (this.hover?.type === 'scale') {
      const box = this.selectionBox();
      const sh = this.scaleHandle();
      if (box && sh) {
        const origin = { x: box.x1, y: box.y1 };
        this.gesture = { mode: 'scale', orig: this.mol.clone(), origin, d0: Math.max(0.05, dist(origin, sh)), factor: 1 };
        return;
      }
    }
    if (this.hover?.type === 'part') {
      // H, charge or mass number moves round its symbol (any tool).
      this.gesture = { mode: 'part', id: this.hover.id, part: this.hover.part, moved: false };
      return;
    }
    if (this.hover?.type === 'partial') {
      // A partial charge moves on a circle around its atom (any tool).
      this.gesture = { mode: 'partial', id: this.hover.id, moved: false };
      return;
    }
    // A bent arrow that is not selected: dragging its curve adds a point (handled below).
    const bentFree = this.hover?.type === 'arrow' && !e.shiftKey && !!this.mol.arrows.get(this.hover.id)?.via?.length && !this.arrowSelection.has(this.hover.id);
    // A click outside the opened group closes it.
    if (this.openGroup !== null && (this.tool === 'select' || this.tool === 'lasso') && this.groupAt(this.hover) !== this.openGroup) this.closeGroup();
    const objSet = (this.tool === 'select' || this.tool === 'lasso') && !bentFree ? this.objectSet(this.hover) : null;
    if (objSet) {
      // Select tools: texts, arrows, curved arrows and shapes are selected like atoms (shift
      // adds or removes) and dragged with the whole selection; a double click opens their menu.
      const h = this.hover!;
      const now = performance.now();
      const last = this.lastSelectTap;
      const double = !!last && now - last.time < DOUBLE_TAP_MS && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 12;
      this.lastSelectTap = double ? null : { time: now, x: e.clientX, y: e.clientY, count: 1 };
      if (double && this.openGroupAt(h)) {
        // Into the group: only this object is selected now.
        objSet.add(h.id);
        this.gesture = null;
        this.renderOverlay();
        this.emitChange();
        this.cb.onStatus?.('Group opened: click its parts one by one · click outside the group to close it');
        return;
      }
      if (double && h.type !== 'text') {
        this.gesture = null;
        const [cx, cy] = [e.clientX, e.clientY];
        window.setTimeout(() => this.openMenuAt(p, cx, cy), 0);
        return;
      }
      if (e.shiftKey) {
        const grp = (h.type === 'text' ? this.mol.texts : h.type === 'arrow' ? this.mol.arrows : h.type === 'shape' ? this.mol.shapes : this.mol.curves).get(h.id)?.group;
        if (objSet.has(h.id)) {
          objSet.delete(h.id);
          if (grp !== undefined && grp !== this.openGroup) dropGroup(this.mol, this.selectionSets(), grp);
        } else {
          objSet.add(h.id);
          this.selectGroups();
        }
        this.gesture = null;
        this.renderOverlay();
        this.emitChange();
        this.cb.onStatus?.(this.describeSelection());
        return;
      }
      if (!objSet.has(h.id)) {
        this.clearSelections();
        objSet.add(h.id);
        this.renderOverlay();
        this.emitChange();
      }
      this.gesture = this.selectionDrag(p);
      if (double && h.type === 'text' && this.gesture.mode === 'drag') this.gesture.editText = h.id;
      return;
    }
    if (this.hover?.type === 'text' && this.tool !== 'erase') {
      // A text box is moved by dragging it (any tool but the eraser); a click with the text
      // tool edits it. A selected text box moves with the whole selection.
      const id = this.hover.id;
      const withSel = this.textSelection.has(id);
      this.gesture = {
        mode: 'drag',
        atoms: withSel ? [...this.selection] : [],
        brackets: withSel ? this.bracketsOfSelection() : [],
        texts: withSel ? [...this.textSelection] : [id],
        arrows: withSel ? [...this.arrowSelection] : [],
        shapes: withSel ? [...this.shapeSelection] : [],
        curves: withSel ? [...this.curveSelection] : [],
        editText: this.tool === 'text' ? id : undefined,
        start: p,
        last: p,
        moved: false,
      };
      return;
    }
    if (this.hover?.type === 'fill' && this.tool !== 'erase') {
      this.gesture = { mode: 'fillScale', id: this.hover.id, moved: false };
      return;
    }
    if (this.hover?.type === 'shape' && this.tool !== 'erase' && this.tool !== 'curve' && this.tool !== 'arrow') {
      const { id, part } = this.hover;
      if (part !== 'body') {
        this.gesture = { mode: 'shapeEnd', id, end: part, moved: false };
        return;
      }
      const withSel = this.shapeSelection.has(id);
      this.gesture = {
        mode: 'drag',
        atoms: withSel ? [...this.selection] : [],
        brackets: withSel ? this.bracketsOfSelection() : [],
        texts: withSel ? [...this.textSelection] : [],
        arrows: withSel ? [...this.arrowSelection] : [],
        shapes: withSel ? [...this.shapeSelection] : [id],
        curves: withSel ? [...this.curveSelection] : [],
        start: p,
        last: p,
        moved: false,
      };
      return;
    }
    if (this.tool === 'shape') {
      this.gesture = { mode: 'shape', start: p, end: p, square: false };
      return;
    }
    if (this.hover?.type === 'curve' && this.tool !== 'erase') {
      const { id, part } = this.hover;
      const c = this.mol.curves.get(id)!;
      this.gesture = part === 'body' ? { mode: 'curveBend', id, moved: false } : { mode: 'curveEnd', id, end: part, orig: part === 'head' ? c.to : c.from, moved: false };
      return;
    }
    if (this.tool === 'curve') {
      this.gesture = { mode: 'curve', from: this.curveAnchor(p), start: p, end: p };
      return;
    }
    if (this.hover?.type === 'arrow' && this.tool !== 'erase') {
      const { id, part, index } = this.hover;
      const client = { x: e.clientX, y: e.clientY };
      if (part === 'point' || part === 'handle') {
        // A through point: drag to move it (alt: its tangent handle), double click removes it.
        const now = performance.now();
        const last = this.lastSelectTap;
        const double = !!last && now - last.time < DOUBLE_TAP_MS && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 12;
        this.lastSelectTap = double ? null : { time: now, x: e.clientX, y: e.clientY, count: 1 };
        const ar = this.mol.arrows.get(id)!;
        if (double && part === 'point' && index !== undefined) {
          removeArrowPoint(ar, index);
          this.commit();
          this.setHover({ type: 'arrow', id, part: 'body' });
          this.cb.onStatus?.('Through point removed');
          return;
        }
        // The round tangent handles (or Ctrl/⌘ on the point) set the tangent; Alt is panning.
        const handle = part === 'handle' || e.ctrlKey || e.metaKey;
        // From now on every point keeps its own controls: the tangent changes only here.
        if (handle) freezeArrowControls(ar);
        this.gesture = { mode: 'arrowPoint', id, index, handle, inHandle: part === 'handle' && this.hover.inHandle, start: p, moved: false, client };
        return;
      }
      if (part === 'bend') {
        // The round handle in the middle: any tool bends the arrow there.
        const ar = this.mol.arrows.get(id)!;
        const mid = { x: (ar.x1 + ar.x2) / 2, y: (ar.y1 + ar.y2) / 2 };
        this.gesture = { mode: 'arrowPoint', id, handle: false, start: mid, moved: false, client };
        return;
      }
      if (part !== 'body') {
        this.gesture = { mode: 'arrowEnd', id, end: part, moved: false };
        return;
      }
      const curved = !!this.mol.arrows.get(id)?.via?.length;
      if ((this.tool === 'arrow' || curved) && !this.arrowSelection.has(id)) {
        // The arrow tool, and any tool on a bent arrow, adds a through point where the body is
        // dragged (on the curve: its shape stays). A click opens the menu (arrow tool) or selects.
        const now = performance.now();
        const last = this.lastSelectTap;
        const double = !!last && now - last.time < DOUBLE_TAP_MS && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 12;
        this.lastSelectTap = double ? null : { time: now, x: e.clientX, y: e.clientY, count: 1 };
        if (double) {
          this.gesture = null;
          const [cx, cy] = [e.clientX, e.clientY];
          window.setTimeout(() => this.openArrowMenu(id, cx, cy), 0);
          return;
        }
        this.gesture = { mode: 'arrowPoint', id, handle: false, start: p, moved: false, client };
        return;
      }
      // The body moves the arrow (with the whole selection when the arrow is selected). A click
      // with the arrow or text tool, or a double click, opens its menu.
      const withSel = this.arrowSelection.has(id);
      const now = performance.now();
      const last = this.lastSelectTap;
      const double = !!last && now - last.time < DOUBLE_TAP_MS && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 12;
      this.lastSelectTap = double ? null : { time: now, x: e.clientX, y: e.clientY, count: 1 };
      if (double) {
        this.gesture = null;
        const [cx, cy] = [e.clientX, e.clientY];
        window.setTimeout(() => this.openArrowMenu(id, cx, cy), 0);
        return;
      }
      this.gesture = {
        mode: 'drag',
        atoms: withSel ? [...this.selection] : [],
        brackets: withSel ? this.bracketsOfSelection() : [],
        texts: withSel ? [...this.textSelection] : [],
        arrows: withSel ? [...this.arrowSelection] : [id],
        shapes: withSel ? [...this.shapeSelection] : [],
        curves: withSel ? [...this.curveSelection] : [],
        editArrow: this.tool === 'arrow' || this.tool === 'text' ? id : undefined,
        start: p,
        last: p,
        moved: false,
      };
      return;
    }
    if (this.tool === 'arrow') {
      this.gesture = { mode: 'arrow', start: p, end: p, free: false };
      return;
    }
    if (this.tool === 'plus') {
      // A "+" between the structures of a scheme, centred on the click (on the maths axis).
      const fs = this.style.fontSize / this.style.bondLength;
      const t = this.mol.addText(p.x, p.y - 0.62 * fs, '+');
      const e = this.textExtent(t);
      t.x = p.x - (e.x2 - e.x1) / 2;
      this.gesture = null;
      this.commit();
      return;
    }
    if (this.tool === 'text') {
      // A new text box: the click marks the start of its first line.
      const t = this.mol.addText(p.x, p.y - (this.style.fontSize * 0.6) / this.style.bondLength, '');
      this.gesture = null;
      this.render();
      // Opened after this press has finished (a press outside an open menu closes it).
      const [cx, cy] = [e.clientX, e.clientY];
      window.setTimeout(() => this.openTextMenu(t.id, cx, cy, true), 0);
      return;
    }
    if (this.tool === 'bracket' && this.hover?.type !== 'bracket') {
      this.gesture = { mode: 'bracket', start: p, end: p };
      return;
    }
    if (this.hover?.type === 'bracket' && this.tool !== 'erase') {
      // A bracket pair is moved by dragging either bracket (any tool but the eraser).
      this.gesture = { mode: 'drag', atoms: [], brackets: [this.hover.id], start: p, last: p, moved: false };
      return;
    }
    if (this.tool === 'select' || this.tool === 'lasso') {
      const h = this.hover;
      const hitAtoms =
        h?.type === 'atom' ? [h.id] : h?.type === 'bond' ? [this.mol.bonds.get(h.id)!.a, this.mol.bonds.get(h.id)!.b] : [];
      // Double click / double tap on an atom or bond selects the chemical unit it belongs to
      // (its ring, or the chain between rings); a triple click the whole connected structure.
      // On an empty spot a double click selects everything.
      const now = performance.now();
      const last = this.lastSelectTap;
      const repeat = !!last && now - last.time < DOUBLE_TAP_MS && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 12;
      const taps = repeat ? Math.min(3, last!.count + 1) : 1;
      this.lastSelectTap = taps >= 3 ? null : { time: now, x: e.clientX, y: e.clientY, count: taps };
      const double = taps >= 2;
      if (taps === 2 && hitAtoms.length && this.openGroupAt(h)) {
        // Into the group: the structure double-clicked is selected on its own.
        for (const id of this.connected(hitAtoms[0])) this.selection.add(id);
        this.lastSelectTap = null;
        this.gesture = this.selectionDrag(p);
        this.renderOverlay();
        this.emitChange();
        this.cb.onStatus?.('Group opened: click its parts one by one · click outside the group to close it');
        return;
      }
      if (taps === 2 && hitAtoms.length) {
        if (!e.shiftKey) this.selection.clear();
        for (const id of chemicalUnit(this.mol, h as { type: 'atom' | 'bond'; id: number })) this.selection.add(id);
        this.renderOverlay();
        this.emitChange();
        this.cb.onStatus?.(`Unit selected (${this.selection.size} atoms) · triple click: whole structure · drag to move, Del to delete`);
      }
      if (double && !hitAtoms.length) {
        this.gesture = null;
        this.selectAll();
        this.cb.onStatus?.(`Everything selected (${this.selection.size} atoms) · drag to move, Del to delete, Esc to clear`);
        return;
      }
      if (taps === 3) {
        if (!e.shiftKey) this.selection.clear();
        for (const id of this.connected(hitAtoms[0])) this.selection.add(id);
        this.renderOverlay();
        this.emitChange();
        this.cb.onStatus?.(`Structure selected (${this.selection.size} atoms) · drag to move, Del to delete, Esc to clear`);
      }
      if (hitAtoms.length) {
        // Drag the selection; an unselected atom or bond is selected first (shift adds to it).
        if (!hitAtoms.every((id) => this.selection.has(id))) {
          if (!e.shiftKey) this.selection.clear();
          for (const id of hitAtoms) this.selection.add(id);
          this.renderOverlay();
          this.emitChange();
        }
        // Brackets around a fully selected part, and selected text boxes, move with it.
        this.gesture = this.selectionDrag(p);
        // Holding still on the selection turns the press into a rotation about this atom/bond.
        const pivot =
          h!.type === 'atom'
            ? { x: this.mol.atom(h!.id).x, y: this.mol.atom(h!.id).y }
            : this.mol.centroid(hitAtoms);
        window.clearTimeout(this.rotateHold?.timer);
        this.rotateHold = {
          start: { x: e.clientX, y: e.clientY },
          timer: window.setTimeout(() => this.startRotate(pivot), ROTATE_HOLD_MS),
        };
        return;
      }
      this.gesture = { mode: 'select', points: [p], add: e.shiftKey };
      return;
    }
    if (this.tool === 'align') {
      // Snap to grid tool: a click on a bond turns it to the nearest grid angle; shift turns the whole
      // structure, or only the selected part when the bond lies in the selection.
      this.gesture = null;
      if (this.hover?.type === 'bond') this.alignBondTo(this.hover.id, e.shiftKey, 0);
      return;
    }
    if (this.tool === 'erase') {
      // The eraser removes everything it touches while the button is held.
      const changed = eraseAt(this.mol, p);
      this.gesture = { mode: 'erase', last: p, changed };
      if (changed) this.afterErase();
      return;
    }
    if (this.tool === 'draw' && (this.placing || this.template.kind === 'ring')) {
      // Rings and templates: the press shows where it goes, a drag aims it, the release sets it.
      const hit = this.placing ? null : this.placeHit(this.hover);
      const shift = e.shiftKey && !this.shiftTurned;
      const aim: Aim = this.currentAim();
      this.gesture = { mode: 'place', start: p, hit, aim, shift };
      this.updateGhost({ at: p, hit, aim, shift });
      return;
    }
    this.gesture = { mode: 'stroke', points: [p], times: [performance.now()] };
    this.startStrokeFade();
  }

  private onPointerMove(e: PointerEvent): void {
    if (this.ignoredPointers.has(e.pointerId)) return;
    if (this.touches.has(e.pointerId)) this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.gesture?.mode === 'pinch') {
      if (this.touches.size >= 2) this.updatePinch();
      return;
    }
    const p = this.toModel(e);
    // Mouse and hovering pen: the pointer position (paste, ghost preview).
    if (e.pointerType !== 'touch') this.pointer = p;
    if (this.rotateHold && Math.hypot(e.clientX - this.rotateHold.start.x, e.clientY - this.rotateHold.start.y) > 6) {
      window.clearTimeout(this.rotateHold.timer);
      this.rotateHold = null;
    }
    if (this.longPress && Math.hypot(e.clientX - this.longPress.start.x, e.clientY - this.longPress.start.y) > 8) {
      window.clearTimeout(this.longPress.timer);
      this.longPress = null;
    }
    this.cursor = p;
    const g = this.gesture;
    if (!g) {
      const near = [...this.mol.ringFills.values()].find((f) => f.atoms.every((id) => this.mol.atoms.has(id)) && pointInPolygon(p, f.atoms.map((id) => this.mol.atom(id))));
      const nearId = near?.id ?? null;
      const changed = nearId !== this.fillNear;
      this.fillNear = nearId;
      this.setHover(this.hitTest(p));
      if (changed) this.renderOverlay();
      // A new atom or bond under the pointer starts again from the automatic attachment angle.
      const key = this.placing ? 'place' : `${this.hover?.type ?? ''}:${this.hover && 'id' in this.hover ? this.hover.id : ''}`;
      if (key !== this.attachKey) {
        this.attachKey = key;
        if (!this.placing) {
          this.attachAngle = 0;
          this.attachFlip = false;
        }
      }
      if (e.pointerType !== 'touch') this.updateGhost();
      return;
    }
    if (g.mode === 'place') {
      // Dragging aims the ring or template: towards the pointer, on the 30° grid.
      g.aim = dist(p, g.start) > 0.35 * this.fine() ? { towards: p, grid: attachStep(this.zoom) } : this.currentAim();
      g.link = this.ringLink(g, p);
      this.updateGhost({ at: g.start, hit: g.hit, aim: g.aim, shift: g.shift, link: g.link });
      if (g.link && !this.linkHinted) {
        this.linkHinted = true;
        this.cb.onStatus?.(g.link.kind === 'from' ? 'Release: a ring bonded to the atom · drag back closer to aim a ring on the atom itself' : 'Release on the atom: a ring here, bonded to it');
      }
      return;
    }
    if (g.mode === 'fillScale') {
      const f = this.mol.ringFills.get(g.id);
      if (!f) return;
      const sc = ringFillScaleAt(this.mol, f, p);
      if (sc >= 1) delete f.scale;
      else f.scale = sc;
      g.moved = true;
      this.render();
      this.cb.onStatus?.(`Fill size ${Math.round((f.scale ?? 1) * 100)} %`);
      return;
    }
    if (g.mode === 'scale') {
      // Steps of 5 % (Shift: free), about the opposite corner of the selection.
      const raw = Math.max(SCALE_MIN, Math.min(SCALE_MAX, dist(g.origin, p) / g.d0));
      const f = e.shiftKey ? raw : Math.max(0.05, Math.round(raw * 20) / 20);
      if (f === g.factor) return;
      g.factor = f;
      this.mol = g.orig.clone();
      scaleObjects(this.mol, this.style, this.objectSelection(), f, g.origin);
      this.render();
      this.cb.onStatus?.(`Scale ${Math.round(f * 100)} % · Shift: free · Esc after release: Ctrl+Z`);
      return;
    }
    if (g.mode === 'erase') {
      if (eraseAlong(this.mol, g.last, p)) {
        g.changed = true;
        this.afterErase();
      }
      g.last = p;
      return;
    }
    if (g.mode === 'pan') {
      this.view.ox -= (e.clientX - g.last.x) / this.view.s;
      this.view.oy -= (e.clientY - g.last.y) / this.view.s;
      g.last = { x: e.clientX, y: e.clientY };
      this.render();
    } else if (g.mode === 'select') {
      g.points.push(p);
      this.renderOverlay();
    } else if (g.mode === 'bracket' || g.mode === 'arrow') {
      g.end = p;
      if (g.mode === 'arrow') g.free = e.shiftKey;
      this.renderOverlay();
    } else if (g.mode === 'curve') {
      g.end = p;
      this.renderOverlay();
    } else if (g.mode === 'shape') {
      g.end = p;
      g.square = e.shiftKey;
      this.renderOverlay();
    } else if (g.mode === 'shapeEnd' && g.end === 'radius') {
      const sh = this.mol.shapes.get(g.id);
      if (!sh) return;
      const r = radiusFromHandle(sh, p);
      if (sh.kind === 'roundrect') sh.kind = 'rect';
      if (r > 0) sh.radius = r;
      else delete sh.radius;
      this.rectRadius = r;
      g.moved = true;
      this.render();
    } else if (g.mode === 'shapeEnd') {
      const sh = this.mol.shapes.get(g.id);
      if (!sh) return;
      let q = p;
      if (e.shiftKey) {
        const fixed = g.end === 'corner' ? { x: sh.x1, y: sh.y1 } : { x: sh.x2, y: sh.y2 };
        const kind = this.shapeKind;
        this.shapeKind = sh.kind;
        const ns = this.newShape(fixed, p, true);
        this.shapeKind = kind;
        if (ns) q = { x: ns.x2, y: ns.y2 };
      }
      if (g.end === 'corner') [sh.x2, sh.y2] = [q.x, q.y];
      else [sh.x1, sh.y1] = [q.x, q.y];
      g.moved = true;
      this.render();
    } else if (g.mode === 'curveBend') {
      const c = this.mol.curves.get(g.id);
      const b = c && bendThrough(this.mol, c, p);
      if (!c || b === null || b === undefined) return;
      c.bend = Math.round(b * 1000) / 1000;
      g.moved = true;
      this.render();
    } else if (g.mode === 'curveEnd') {
      const c = this.mol.curves.get(g.id);
      if (!c) return;
      // While dragging, the end follows the pointer; it attaches on release.
      if (g.end === 'head') c.to = { x: p.x, y: p.y };
      else c.from = { x: p.x, y: p.y };
      g.moved = true;
      this.render();
    } else if (g.mode === 'arrowPoint') {
      const ar = this.mol.arrows.get(g.id);
      if (!ar) return;
      if (g.index === undefined) {
        if (dist(g.start, p) < 0.08) return;
        g.index = addArrowPoint(ar, g.start);
      }
      const v = ar.via?.[g.index];
      if (!v) return;
      // The point keeps its distance to the pointer (a point inserted on the curve stays on it
      // until the pointer moves, and does not jump to where the curve was grabbed).
      g.offset ??= { x: v.x - g.start.x, y: v.y - g.start.y };
      if (g.handle && g.inHandle) {
        // The incoming tangent handle; the outgoing one turns with it (smooth), keeping its length.
        let [ix, iy] = [p.x - v.x, p.y - v.y];
        if (e.shiftKey) {
          const step = (this.style.snapAngle * Math.PI) / 180;
          const ang = Math.round(Math.atan2(iy, ix) / step) * step;
          const r = Math.hypot(ix, iy);
          [ix, iy] = [Math.cos(ang) * r, Math.sin(ang) * r];
        }
        const lh = Math.hypot(v.hx ?? 0, v.hy ?? 0);
        const li = Math.hypot(ix, iy) || 1;
        [v.ix, v.iy, v.hx, v.hy] = [ix, iy, (-ix / li) * lh, (-iy / li) * lh];
      } else if (g.handle) {
        // The tangent handle: shift keeps its direction on the angle grid.
        let [hx, hy] = [p.x - v.x, p.y - v.y];
        if (e.shiftKey) {
          const step = (this.style.snapAngle * Math.PI) / 180;
          const ang = Math.round(Math.atan2(hy, hx) / step) * step;
          const r = Math.hypot(hx, hy);
          [hx, hy] = [Math.cos(ang) * r, Math.sin(ang) * r];
        }
        // An own incoming control turns with it (smooth), keeping its length.
        if (v.ix !== undefined && v.iy !== undefined) {
          const li = Math.hypot(v.ix, v.iy);
          const lh = Math.hypot(hx, hy) || 1;
          [v.ix, v.iy] = [(-hx / lh) * li, (-hy / lh) * li];
        }
        [v.hx, v.hy] = [hx, hy];
      } else [v.x, v.y] = [p.x + g.offset.x, p.y + g.offset.y];
      g.moved = true;
      this.render();
    } else if (g.mode === 'arrowEnd') {
      const ar = this.mol.arrows.get(g.id);
      if (!ar) return;
      const fixed = g.end === 'head' ? { x: ar.x1, y: ar.y1 } : { x: ar.x2, y: ar.y2 };
      const moved = this.newArrow(fixed, p, e.shiftKey);
      if (!moved) return;
      if (g.end === 'head') [ar.x2, ar.y2] = [moved.x2, moved.y2];
      else [ar.x1, ar.y1] = [moved.x2, moved.y2];
      g.moved = true;
      this.render();
    } else if (g.mode === 'partial') {
      const a = this.mol.atoms.get(g.id);
      if (!a) return;
      let deg = (Math.atan2(p.y - a.y, p.x - a.x) * 180) / Math.PI;
      if (e.shiftKey) deg = Math.round(deg / 15) * 15; // shift: steps of 15°
      a.partialAngle = Math.round(deg * 10) / 10;
      g.moved = true;
      this.render();
    } else if (g.mode === 'part') {
      const a = this.mol.atoms.get(g.id);
      if (!a) return;
      let deg = (Math.atan2(p.y - a.y, p.x - a.x) * 180) / Math.PI;
      if (e.shiftKey) deg = Math.round(deg / 15) * 15;
      // Near one of the four sides the part snaps onto it (the usual typesetting there).
      const side = Math.round(deg / 90) * 90;
      if (Math.abs(deg - side) < 8) deg = side;
      a[PART_ANGLE[g.part]] = Math.round(deg * 10) / 10;
      g.moved = true;
      this.render();
    } else if (g.mode === 'rotate') {
      this.updateRotate(p, e.shiftKey, { x: e.clientX, y: e.clientY });
    } else if (g.mode === 'drag') {
      if (this.rotateHold) return; // still deciding between drag and rotate
      if (g.atoms.length === 1 && !g.texts?.length && !g.brackets?.length && !g.arrows?.length && !g.shapes?.length) {
        // A single atom (label): with shift its bond snaps to the angle grid.
        const a = this.mol.atom(g.atoms[0]);
        g.origin ??= { x: a.x - (g.last.x - g.start.x), y: a.y - (g.last.y - g.start.y) };
        const raw = { x: g.origin.x + p.x - g.start.x, y: g.origin.y + p.y - g.start.y };
        const q = e.shiftKey ? snapToBondGrid(this.mol, a.id, raw, this.style.snapAngle) : raw;
        [a.x, a.y] = [q.x, q.y];
      } else
        for (const id of g.atoms) {
          const a = this.mol.atom(id);
          a.x += p.x - g.last.x;
          a.y += p.y - g.last.y;
        }
      for (const id of g.brackets ?? []) {
        const br = this.mol.brackets.get(id);
        if (!br) continue;
        br.x1 += p.x - g.last.x;
        br.x2 += p.x - g.last.x;
        br.y1 += p.y - g.last.y;
        br.y2 += p.y - g.last.y;
      }
      for (const id of [...(g.texts ?? []), ...this.numbersOf(g.atoms, g.texts)]) {
        const t = this.mol.texts.get(id);
        if (!t) continue;
        t.x += p.x - g.last.x;
        t.y += p.y - g.last.y;
      }
      for (const id of g.arrows ?? []) {
        const ar = this.mol.arrows.get(id);
        if (ar) moveArrow(ar, p.x - g.last.x, p.y - g.last.y);
      }
      for (const id of g.curves ?? []) {
        const c = this.mol.curves.get(id);
        if (!c) continue;
        // Ends on atoms or bonds follow them; free ends move.
        for (const end of [c.from, c.to]) if ('x' in end) [end.x, end.y] = [end.x + p.x - g.last.x, end.y + p.y - g.last.y];
      }
      for (const id of g.shapes ?? []) {
        const sh = this.mol.shapes.get(id);
        if (!sh) continue;
        [sh.x1, sh.x2] = [sh.x1 + p.x - g.last.x, sh.x2 + p.x - g.last.x];
        [sh.y1, sh.y2] = [sh.y1 + p.y - g.last.y, sh.y2 + p.y - g.last.y];
      }
      g.last = p;
      g.moved = true;
      this.render();
    } else {
      g.points.push(p);
      g.times.push(performance.now());
      this.updateStrokePreview(e);
      this.renderOverlay();
    }
  }

  /** While a stroke is drawn, redraws the overlay now and then so that the pen trace fades out. */
  private startStrokeFade(): void {
    const tick = () => {
      if (this.gesture?.mode !== 'stroke') return;
      this.renderOverlay();
      window.setTimeout(tick, 80);
    };
    window.setTimeout(tick, 80);
  }

  /**
   * Live preview while sketching: the stroke is applied to a copy of the drawing, the new bonds
   * are shown as a faint ghost, and a badge next to the cursor says how many atoms would be added.
   */
  private updateStrokePreview(e: PointerEvent): void {
    const g = this.gesture;
    if (g?.mode !== 'stroke' || this.tool !== 'draw') return;
    const pts = g.points;
    const length = pts.reduce((s, q, i) => (i ? s + dist(pts[i - 1], q) : 0), 0);
    if (length < 0.3) {
      this.preview = null;
      this.badge.hidden = true;
      return;
    }
    const copy = this.mol.clone();
    const firstNewId = copy.newId();
    const res = applyStroke(copy, pts, this.bondTool, g.frozen);
    // The chain drawn so far keeps its place while the stroke goes on (all but the last two vertices).
    g.frozen = freezeChain(this.mol, copy, res, pts, g.frozen);
    const added = copy.atoms.size - this.mol.atoms.size;
    const newBonds = [...copy.bonds.values()].filter((b) => b.id > firstNewId);
    this.preview = { mol: copy, bonds: newBonds.map((b) => b.id) };
    let text: string;
    if (res.kind === 'order') text = 'bond order +1';
    else if (res.kind === 'aromatic') text = 'aromatic ring';
    else if (res.kind === 'haptic') text = `η${res.atoms.length - 1} bond`;
    else if (res.kind === 'ring') text = `${res.atoms.length}-ring · +${added} atom${added === 1 ? '' : 's'}`;
    else text = `+${added} atom${added === 1 ? '' : 's'}`;
    const wrap = this.svg.parentElement!.getBoundingClientRect();
    this.badge.textContent = text;
    this.badge.style.left = `${e.clientX - wrap.left + 14}px`;
    this.badge.style.top = `${e.clientY - wrap.top + 14}px`;
    this.badge.hidden = false;
  }

  private onPointerUp(e: PointerEvent): void {
    if (this.ignoredPointers.delete(e.pointerId)) return;
    if (e.pointerType === 'pen') this.penDown = false;
    const wasTouch = this.touches.delete(e.pointerId);
    if (this.gesture?.mode === 'pinch') {
      // Lifting one finger ends the zoom; the other one just pans until it is lifted too.
      const [rest] = [...this.touches.values()];
      this.gesture = rest ? { mode: 'pan', last: rest } : null;
      return;
    }
    if (wasTouch && this.touches.size > 0 && !this.gesture) return;
    if (this.longPress) {
      window.clearTimeout(this.longPress.timer);
      this.longPress = null;
    }
    if (this.rotateHold) {
      window.clearTimeout(this.rotateHold.timer);
      this.rotateHold = null;
    }
    const g = this.gesture;
    this.gesture = null;
    this.preview = null;
    this.badge.hidden = true;
    this.wheelEl.hidden = true;
    if (!g) return;
    const p = this.toModel(e);
    if (g.mode === 'scale') {
      if (g.factor !== 1) {
        this.commit();
        this.scaleStatus(g.factor);
      }
      return;
    }
    if (g.mode === 'rotate') {
      const moved = [...g.start].some(([id, q]) => {
        const a = this.mol.atoms.get(id);
        return !!a && (Math.abs(a.x - q.x) > 1e-9 || Math.abs(a.y - q.y) > 1e-9 || Math.abs((a.z ?? 0) - q.z) > 1e-9);
      });
      if (moved) this.commit();
      this.cb.onStatus?.('');
      return;
    }
    if (g.mode === 'partial' || g.mode === 'part' || g.mode === 'fillScale') {
      if (g.moved) this.commit();
      return;
    }
    if (g.mode === 'drag') {
      if (g.moved) this.commit();
      else if (g.editText !== undefined) this.openTextMenu(g.editText, e.clientX, e.clientY);
      else if (g.editArrow !== undefined) this.openArrowMenu(g.editArrow, e.clientX, e.clientY);
      return;
    }
    if (g.mode === 'shape') {
      const sh = this.newShape(g.start, p, g.square);
      if (!sh) return this.renderOverlay();
      const made = this.mol.addShape(sh.kind, sh.x1, sh.y1, sh.x2, sh.y2);
      this.commit();
      this.setHover({ type: 'shape', id: made.id, part: 'body' });
      this.cb.onStatus?.(`${SHAPE_NAMES[made.kind]} added · right-click for dashed outline and fill, drag the corner to resize`);
      return;
    }
    if (g.mode === 'arrowEnd' || g.mode === 'curveBend' || g.mode === 'shapeEnd') {
      if (g.moved) this.commit();
      return;
    }
    if (g.mode === 'arrowPoint') {
      if (g.moved) {
        this.commit();
        this.cb.onStatus?.('Arrow bent · drag the point to shape it, Ctrl+drag (⌘ on a Mac) for its tangent, double-click the point to remove it');
      } else if (g.index === undefined) {
        if (this.tool === 'arrow' || this.tool === 'text') this.openArrowMenu(g.id, g.client.x, g.client.y);
        else {
          // A click on a bent arrow selects it (drag the selection to move it).
          if (!e.shiftKey) this.clearSelections();
          this.arrowSelection.add(g.id);
          this.renderOverlay();
          this.emitChange();
        }
      }
      return;
    }
    if (g.mode === 'curveEnd') {
      const c = this.mol.curves.get(g.id);
      if (!c) return;
      if (!g.moved) {
        if (g.end === 'head') c.to = g.orig;
        else c.from = g.orig;
        return;
      }
      if (g.end === 'head') c.to = this.curveAnchor(p, c.from);
      else c.from = this.curveAnchor(p, c.to);
      this.commit();
      return;
    }
    if (g.mode === 'curve') {
      if (dist(g.start, p) < 0.3) {
        this.cb.onStatus?.('Curved arrow: drag from the electrons (an atom with its lone pair, or a bond) to where they go (an atom or a bond)');
        this.renderOverlay();
        return;
      }
      const c = this.mol.addCurve(this.curveKind, g.from, this.curveAnchor(p, g.from));
      this.commit();
      this.setHover({ type: 'curve', id: c.id, part: 'body' });
      this.cb.onStatus?.('Curved arrow added · drag it to bend it, drag its ends onto other atoms or bonds, right-click for kind and side');
      return;
    }
    if (g.mode === 'arrow') {
      const ar = this.newArrow(g.start, p, g.free) ?? { id: 0, ...this.arrowStyle, x1: g.start.x, y1: g.start.y, x2: g.start.x + 2.5, y2: g.start.y };
      const { kind, ...own } = this.arrowStyle;
      const made = this.mol.addArrow(ar.kind, ar.x1, ar.y1, ar.x2, ar.y2, own);
      this.commit();
      this.setHover({ type: 'arrow', id: made.id, part: 'body' });
      this.cb.onStatus?.(`${arrowName(made)} arrow added · click it (or right-click) to write the conditions above and below, drag its ends to change it`);
      return;
    }
    if (g.mode === 'pan') return;
    if (g.mode === 'select') {
      this.finishSelection(g.points, g.add);
      return;
    }
    if (g.mode === 'bracket') {
      this.finishBracket(g.start, g.end);
      return;
    }
    if (g.mode === 'erase') {
      if (g.changed) this.commit();
      this.setHover(this.hitTest(p));
      return;
    }
    if (g.mode === 'place') {
      this.ghost = null;
      this.linkHinted = false;
      const link = g.link;
      if (link && !this.placing && this.template.kind === 'ring') {
        this.applyRingLink(this.mol, link, g.shift);
        this.commit();
      } else this.click(g.start, g.shift, g.aim);
      this.renderOverlay();
      this.setHover(this.hitTest(p));
      if (e.pointerType === 'mouse') this.updateGhost();
      return;
    }
    const pts = g.points;
    const length = pts.reduce((s, q, i) => (i ? s + dist(pts[i - 1], q) : 0), 0);
    const tapped = length < 0.3 ? this.hitTest(pts[0]) : null;
    if (length < 0.3 && this.tool === 'draw' && this.template.kind === 'bond' && !this.placing && this.drawTap(tapped, e)) {
      // Handled: a click on an atom or bond selects it, a second click connects or edits.
    } else if (length < 0.3) this.click(pts[0], e.shiftKey && !this.shiftTurned);
    else if (this.tool === 'draw') {
      if (this.drawAnchor !== null) {
        this.drawAnchor = null;
        this.clearSelections();
      }
      applyStroke(this.mol, pts, this.bondTool, g.frozen);
      this.commit();
    }
    this.renderOverlay();
    this.setHover(this.hitTest(p));
    if (e.pointerType === 'mouse') this.updateGhost();
  }

  // ---------------------------------------------------------------- brackets

  /** Bracket tool released: a dragged rectangle, or a tap on a structure to enclose it. */
  private finishBracket(a: Point, b: Point): void {
    let rect: [number, number, number, number] | null = null;
    if (Math.abs(b.x - a.x) > 0.25 && Math.abs(b.y - a.y) > 0.25) rect = [a.x, a.y, b.x, b.y];
    else {
      const h = this.hitTest(a);
      const start = h?.type === 'atom' ? h.id : h?.type === 'bond' ? this.mol.bonds.get(h.id)!.a : h?.type === 'haptic' ? this.mol.haptics.get(h.id)!.metal : null;
      if (start !== null) rect = this.enclosing(this.connected(start));
    }
    this.renderOverlay();
    if (!rect) return;
    this.mol.addBracket(this.bracketKind, ...rect);
    this.commit();
    this.cb.onStatus?.('Brackets added · right-click a bracket for charge (superscript) or n (subscript)');
  }

  /** All atoms connected to `id` by bonds or η bonds. */
  private connected(id: number): number[] {
    const seen = new Set([id]);
    const stack = [id];
    while (stack.length) {
      const cur = stack.pop()!;
      const next = [
        ...this.mol.neighbors(cur).map((x) => x.id),
        ...this.mol.hapticsOf(cur).flatMap((h) => [h.metal, ...h.atoms]),
        ...[...this.mol.haptics.values()].filter((h) => h.metal === cur).flatMap((h) => h.atoms),
      ];
      for (const n of next) if (!seen.has(n)) {
        seen.add(n);
        stack.push(n);
      }
    }
    return [...seen];
  }

  /** Rectangle around atoms with room for their labels. */
  private enclosing(ids: number[]): [number, number, number, number] {
    let [x1, y1, x2, y2] = [Infinity, Infinity, -Infinity, -Infinity];
    // Labels (H3N, PPh3...) by their drawn extent, bare vertices with a small margin.
    const ext = labelExtents(this.mol, this.style);
    const gap = 0.2;
    for (const id of ids) {
      const at = this.mol.atom(id);
      const e = ext.get(id) ?? { x1: at.x - 0.15, x2: at.x + 0.15, y1: at.y - 0.15, y2: at.y + 0.15 };
      x1 = Math.min(x1, e.x1 - gap);
      x2 = Math.max(x2, e.x2 + gap);
      y1 = Math.min(y1, e.y1 - gap);
      y2 = Math.max(y2, e.y2 + gap);
    }
    return [x1, y1, x2, y2];
  }

  /**
   * Highlight row of the atom menu: on/off (first switched on in the complementary colour of
   * the element), a colour picker, and the custom colours already used in this drawing.
   */
  /** Highlight row of the bond menu: on/off, colour picker, colours already used for highlights. */
  private bondHighlightRow(bd: { highlight?: string }): string {
    const used = [...new Set([...this.mol.atoms.values(), ...this.mol.bonds.values()].map((x) => x.highlight).filter((c): c is string => !!c))];
    const cur = bd.highlight ?? BOND_HIGHLIGHT;
    return `<div class="row bond-hl"><span>Highlight</span><button data-bhl-toggle class="${bd.highlight ? 'active' : ''}" title="Highlight this bond">${bd.highlight ? 'on' : 'off'}</button><input type="color" data-bhl-pick value="${cur}" title="Choose the highlight colour"/>${used
      .map((c) => `<button data-bhl="${c}" class="swatch${bd.highlight === c ? ' active' : ''}" style="background:${c}" title="Highlight colour used in this drawing">&nbsp;</button>`)
      .join('')}</div>`;
  }

  /**
   * Colour of its own for the label; on a selected atom it colours the whole selection (labels
   * and the bonds between selected atoms), e.g. to mark the part of a scheme that reacts.
   */
  private colorRow(a: Atom): string {
    const sel = this.selection.has(a.id) && this.selection.size > 1;
    return `<div class="row"><span>${sel ? 'Colour (selection)' : 'Colour'}</span><input type="color" data-own-color value="${a.color ?? '#00838f'}" title="${sel ? 'Colour of the selected atoms and the bonds between them' : 'Colour of this label, instead of the element colour'}"/><button data-own-color-off class="${a.color ? '' : 'active'}" title="Back to the element colours">none</button></div>`;
  }

  /** Sets (or clears) the own colour of an atom, or of the whole selection when the atom is selected. */
  private setOwnColor(a: Atom, color: string | undefined): void {
    const ids = this.selection.has(a.id) && this.selection.size > 1 ? [...this.selection].filter((id) => this.mol.atoms.has(id)) : [a.id];
    for (const id of ids) this.mol.atom(id).color = color;
    if (ids.length > 1) for (const b of this.mol.bonds.values()) if (this.selection.has(b.a) && this.selection.has(b.b)) b.color = color;
  }

  private highlightRow(a: Atom): string {
    const custom = [...new Set([...this.mol.atoms.values()].filter((x) => x.highlight && x.highlight !== defaultHighlight(x.el)).map((x) => x.highlight!))];
    const cur = a.highlight ?? defaultHighlight(a.el);
    return `<div class="row"><span>Highlight</span><button data-hl-toggle class="${a.highlight ? 'active' : ''}" title="Highlight this label">${a.highlight ? 'on' : 'off'}</button><input type="color" data-hl-pick value="${cur}" title="Choose the highlight colour"/>${custom
      .map((c) => `<button data-hl="${c}" class="swatch${a.highlight === c ? ' active' : ''}" style="background:${c}" title="Colour used in this drawing">&nbsp;</button>`)
      .join('')}</div>${a.highlight && (a.abbr || implicitHydrogens(this.mol, a) > 0) ? `<div class="row"><span>Covers</span><button data-hl-part="head" class="${a.highlightPart === 'head' ? 'active' : ''}" title="Only the head atom, the one the bonds go to">head atom</button><button data-hl-part="" class="${a.highlightPart === 'head' ? '' : 'active'}" title="The whole label, with H and groups">whole label</button></div>` : ''}`;
  }

  /**
   * Colour buttons of the bond menu: "as atoms" (follow the atoms' settings), black, half, and
   * the whole bond in the colour of one end (one button per coloured end when the elements
   * differ). Options that would look the same are offered only once.
   */
  private bondColorButtons(bd: { a: number; b: number; colored?: BondColoring; colorFrom?: number; color?: string }): string {
    const a = this.mol.atom(bd.a);
    const b = this.mol.atom(bd.b);
    // A colour of its own overrides these settings, so none of them is marked then.
    const cur = bd.color ? 'own' : (bd.colored ?? 'auto');
    const btn = (col: string, icon: string, title: string, active: boolean, from?: number) =>
      `<button data-col="${col}"${from !== undefined ? ` data-from="${from}"` : ''} class="icon-only${active ? ' active' : ''}" title="${title}" aria-label="${title}">${icon}</button>`;
    const ca = elementColor(a.el, 'jmol');
    const cb = elementColor(b.el, 'jmol');
    // Which end a plain 'full' (no colorFrom) paints: heteroatom over carbon, else the first atom.
    const dflt = a.el === 'C' && b.el !== 'C' ? b.id : a.id;
    const fullFrom = bd.colorFrom === a.id || bd.colorFrom === b.id ? bd.colorFrom : dflt;
    // "Whole bond in the colour of a black atom" looks exactly like "Black", so it is offered
    // only once, as "Black", which is then also marked for such a setting.
    // What "As atoms" looks like now (as the renderer decides it): the two end colours.
    const mode = (x: Atom) => x.colorBonds ?? this.settings.bondColoring ?? 'no';
    const mono = this.settings.colors !== 'jmol';
    const endColor = (x: Atom, y: Atom, cx: string, cy: string) => {
      if (mono) return '#000000';
      if (mode(y) === 'full' && (mode(x) !== 'full' || (x.el === 'C' && y.el !== 'C'))) return cy;
      return mode(x) !== 'no' ? cx : '#000000';
    };
    const norm = (c: string) => (isBlack(c) ? '#000000' : c.toLowerCase());
    const look = (p: string, q: string) => `${norm(p)}|${norm(q)}`;
    type Opt = { col: string; icon: string; title: string; active: boolean; from?: number; look: string };
    const opts: Opt[] = [
      { col: 'auto', icon: colorBondIcon(ca, cb, true), title: 'As atoms: follow the colour settings of the two atoms (atom menu, or the Bonds setting at the top)', active: cur === 'auto', look: look(endColor(a, b, ca, cb), endColor(b, a, cb, ca)) },
      { col: 'no', icon: colorBondIcon('#000', '#000'), title: 'Black', active: cur === 'no', look: look('#000000', '#000000') },
    ];
    if (ca.toLowerCase() === cb.toLowerCase()) {
      // Same colour at both ends: half and "all A / all B" would look alike, so one "coloured" button.
      opts.push({ col: 'full', icon: colorBondIcon(ca, ca), title: "Coloured: whole bond in the atoms' colour", active: cur === 'full' || cur === 'half', look: look(ca, ca) });
    } else {
      opts.push({ col: 'half', icon: colorBondIcon(ca, cb), title: 'Half: each half in the colour of its atom', active: cur === 'half', look: look(ca, cb) });
      for (const x of [a, b]) {
        const c = elementColor(x.el, 'jmol');
        opts.push({ col: 'full', icon: colorBondIcon(c, c), title: `Whole bond in the colour of ${esc(x.el)}`, active: cur === 'full' && fullFrom === x.id, from: x.id, look: look(c, c) });
      }
    }
    // Options that look the same are offered once: the first one stays (As atoms before Black
    // before the colours) and is marked when any of its look-alikes is the current setting.
    const kept: Opt[] = [];
    for (const o of opts) {
      const twin = kept.find((k) => k.look === o.look);
      if (twin) twin.active ||= o.active;
      else kept.push(o);
    }
    const out = kept.map((o) => btn(o.col, o.icon, o.title, o.active, o.from));
    return out.join('');
  }

  /**
   * The 12th pictogram: a colour wheel for a colour of the bond's own. Without custom bond
   * colours in the drawing it opens the colour picker directly; otherwise it opens a colour
   * submenu with the colours already used for bonds and the colour picker.
   */
  private bondOwnColorControls(bd: { color?: string }): { button: string; submenu: string } {
    const used = [...new Set([...this.mol.bonds.values()].map((b) => b.color).filter((c): c is string => !!c))];
    const picker = `<input type="color" data-bond-color value="${bd.color ?? '#2563eb'}"/>`;
    const active = bd.color ? ' active' : '';
    if (!used.some((c) => c !== bd.color)) {
      return {
        button: `<label class="icon-only color-wheel${active}" title="Colour of its own for this bond" aria-label="Bond colour">${COLOR_WHEEL_ICON}${picker}</label>`,
        submenu: '',
      };
    }
    const swatches = used
      .map((c) => `<button data-bond-swatch="${c}" class="swatch${c === bd.color ? ' active' : ''}" style="background:${c}" title="Colour used in this drawing">&nbsp;</button>`)
      .join('');
    return {
      button: `<button data-bond-color-menu class="icon-only color-wheel${active}" title="Colour of its own for this bond" aria-label="Bond colour" aria-expanded="false">${COLOR_WHEEL_ICON}</button>`,
      submenu: `<div class="row bond-color-sub" hidden><span>Colour</span>${swatches}<label class="icon-only color-wheel" title="Other colour…" aria-label="Other colour">${COLOR_WHEEL_ICON}${picker}</label></div>`,
    };
  }

  /** Brackets around a fully selected part (they move with the selection). */
  private bracketsOfSelection(): number[] {
    return [...this.mol.brackets.values()]
      .filter((br) => {
        const inside = this.mol.atomsInBracket(br);
        return inside.length > 0 && inside.every((id) => this.selection.has(id));
      })
      .map((br) => br.id);
  }

  /** Opens the text editor of a text box at a screen position. */
  private openTextMenu(id: number, clientX: number, clientY: number, isNew = false): void {
    const wrap = this.svg.parentElement!.getBoundingClientRect();
    this.menu.style.left = `${Math.min(clientX - wrap.left + 4, wrap.width - 260)}px`;
    this.menu.style.top = `${clientY - wrap.top + 16}px`;
    this.menu.hidden = false;
    this.textMenu(id, isNew);
  }

  /**
   * Text box editor: a text area (Enter = new line, Ctrl+Enter or Esc = done), changes show
   * live and are committed when the menu closes; an empty text box is removed.
   */
  private textMenu(id: number, isNew = false): void {
    const t = this.mol.texts.get(id)!;
    if (t.kind === 'number') return this.numberMenu(t);
    const before = t.text;
    this.menu.innerHTML = `
      <div class="row"><span>Text</span></div>
      <div class="row text-format"><button data-wrap="_" title="Subscript (selection or next character): _{..}">x<sub>2</sub></button><button data-wrap="^" title="Superscript: ^{..}">x<sup>2</sup></button><button data-wrap="*" title="Italic: *..*"><i>I</i></button><button data-wrap="**" title="Bold: **..**"><b>B</b></button></div>
      <div class="greek-pad">${TEXT_PAD.map((c) => `<button data-ins="${c}" title="Insert ${c}">${c}</button>`).join('')}</div>
      <textarea data-f="text" rows="3" cols="28" placeholder="Text · _2 subscript, ^+ superscript, *italic*, \\alpha → α" title="Free text. Markup: _x or _{..} subscript, ^x or ^{..} superscript, *..* italic, \\alpha \\Delta \\deg … for Greek letters and signs. Ctrl+Enter or Esc: done">${esc(t.text)}</textarea>
      ${isNew ? '' : ORDER_ROW}
      <div class="row"><button data-done>Done</button>${isNew ? '' : '<button data-del>Delete text</button>'}</div>`;
    const area = this.menu.querySelector('textarea')!;
    // Insert a character or wrap the selection in markup, keeping the caret in the text.
    const edit = (before: string, after: string) => {
      const [s0, s1] = [area.selectionStart, area.selectionEnd];
      const sel = area.value.slice(s0, s1);
      area.value = area.value.slice(0, s0) + before + sel + after + area.value.slice(s1);
      const caret = s0 + before.length + sel.length + (sel ? after.length : 0);
      area.focus();
      area.setSelectionRange(caret, caret);
      t.text = area.value;
      this.render();
    };
    this.menu.querySelectorAll<HTMLButtonElement>('[data-ins]').forEach((btn) => btn.addEventListener('click', () => edit(btn.dataset.ins!, '')));
    this.menu.querySelectorAll<HTMLButtonElement>('[data-wrap]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const w = btn.dataset.wrap!;
        if (w === '*' || w === '**') edit(w, w);
        else edit(`${w}{`, '}');
      }),
    );
    area.addEventListener('input', () => {
      t.text = area.value;
      this.render();
    });
    area.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' || (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey))) {
        ev.preventDefault();
        ev.stopPropagation();
        this.closeMenu();
      }
    });
    this.menu.querySelector('[data-done]')!.addEventListener('click', () => this.closeMenu());
    this.bindOrderRow('text', id);
    this.menu.querySelector('[data-del]')?.addEventListener('click', () => {
      t.text = '';
      this.closeMenu();
    });
    this.onMenuClose = () => {
      if (!this.mol.texts.has(id)) return;
      if (!t.text.trim()) {
        this.mol.texts.delete(id);
        this.hover = null;
        this.commit();
      } else if (t.text !== before || isNew) {
        if (t.kind === 'number') t.auto = false; // a typed number (3a) is kept as it is
        this.commit();
      }
      else this.render();
    };
    const focus = () => {
      area.focus();
      area.setSelectionRange(area.value.length, area.value.length);
    };
    focus();
    window.setTimeout(focus, 0); // the press on the canvas may still move the focus
  }

  /**
   * The species a mass spectrum is simulated for: the selected atoms only (a fragment keeps the
   * hydrogens its atoms have in the whole drawing), or the whole drawing when nothing or
   * everything is selected. `scope` is 'fragment' when the selection cuts bonds. Null when
   * nothing is drawn.
   */
  massSpectrumTarget(): { mol: Molecule; scope: 'fragment' | 'selection' | 'drawing'; structures: number } | null {
    if (!this.mol.atoms.size) return null;
    const part = this.selectedPart();
    const mol = part?.fragment ?? this.mol;
    let scope: 'fragment' | 'selection' | 'drawing' = 'drawing';
    if (part) {
      const keep = new Set(mol.atoms.keys());
      const cut =
        [...this.mol.bonds.values()].some((b) => keep.has(b.a) !== keep.has(b.b)) ||
        [...this.mol.haptics.values()].some((h) => [h.metal, ...h.atoms].some((x) => keep.has(x) !== keep.has(h.metal)));
      scope = cut ? 'fragment' : 'selection';
    }
    // Separate pieces within the simulated species.
    const seen = new Set<number>();
    let structures = 0;
    for (const id of mol.atoms.keys()) {
      if (seen.has(id)) continue;
      structures++;
      const stack = [id];
      seen.add(id);
      while (stack.length) {
        const cur = stack.pop()!;
        const next = [
          ...mol.neighbors(cur).map((x) => x.id),
          ...mol.hapticsOf(cur).flatMap((h) => [h.metal, ...h.atoms]),
          ...[...mol.haptics.values()].filter((h) => h.metal === cur).flatMap((h) => h.atoms),
        ];
        for (const n of next) if (!seen.has(n)) (seen.add(n), stack.push(n));
      }
    }
    return { mol, scope, structures };
  }

  /**
   * Inserts a text label with the chosen properties (default formula and molar mass) centred below
   * the selected atoms (only those, like the Properties window) or the whole drawing.
   */
  async insertFormula(fields: readonly LabelField[] = ['formula', 'mw']): Promise<void> {
    if (fields.some((k) => k === 'smiles' || k === 'inchi' || k === 'inchiKey')) await this.refreshAnalysis();
    if (!this.mol.atoms.size) {
      this.cb.onStatus?.('Nothing to describe · draw or select a structure first');
      return;
    }
    // Like the Properties window: the selected atoms only (a fragment keeps the hydrogens its
    // atoms have in the drawing), or the whole drawing.
    const sel = this.selectedPart();
    const part = sel?.fragment ?? this.mol.subset([...this.mol.atoms.keys()]);
    part.brackets.clear();
    const f = formula(part);
    const lines: string[] = [];
    for (const k of fields) {
      if (k === 'formula') lines.push(formulaMarkup(f.parts, f.charge));
      else if (k === 'mw') lines.push(`M = ${f.mw.toFixed(2)} g/mol`);
      else if (k === 'exact') lines.push(`Exact mass: ${f.exactMass.toFixed(4)}`);
      else if (k === 'smiles' && this.smiles) lines.push(this.smiles);
      else if (k === 'inchi' && this.inchi) lines.push(this.inchi);
      else if (k === 'inchiKey' && this.inchiKey) lines.push(this.inchiKey);
    }
    if (!lines.length) {
      this.cb.onStatus?.('Nothing ticked for the label · tick properties in the Properties window');
      return;
    }
    const text = lines.join('\n');
    const k = this.style.bondLength;
    // The label belongs to the selection as made (nothing selected: the whole drawing).
    const selIds = [...this.selection].filter((id) => this.mol.atoms.has(id));
    const key = selIds.length ? selIds : [...this.mol.atoms.keys()];
    const idSet = new Set(key);
    // Exactly this selection already has a label from this button: update it where it is
    // (centre kept). Another or a partial selection gets a new label.
    const old = [...this.mol.texts.values()].find((t) => t.describes?.length === idSet.size && t.describes.every((id) => idSet.has(id)));
    if (old) {
      const e0 = this.textExtent(old);
      const cx = (e0.x1 + e0.x2) / 2;
      old.text = text;
      const e1 = this.textExtent(old);
      old.x += cx - (e1.x1 + e1.x2) / 2;
      this.commit();
      this.cb.onStatus?.('Label updated · drag to move, right-click to edit');
      return;
    }
    const b = bounds(sel?.forSmiles ?? part, this.style);
    const t = this.mol.addText(0, (b.y + b.h) / k + 0.25, text);
    t.describes = [...key];
    const e = this.textExtent(t);
    t.x = (b.x + b.w / 2) / k - (e.x2 - e.x1) / 2;
    this.commit();
    this.cb.onStatus?.('Label added · drag to move, right-click to edit');
  }

  /** Menu of a bracket pair: kind, superscript (charge) and subscript (n), delete. */
  private bracketMenu(id: number): void {
    const br = this.mol.brackets.get(id)!;
    const kindBtn = (k: BracketKind, label: string, title: string) =>
      `<button data-kind="${k}" class="${br.kind === k ? 'active' : ''}" title="${title}">${label}</button>`;
    this.menu.innerHTML = `
      <div class="row"><span>Brackets</span>${kindBtn('square', '[ ]', 'Ions, complexes')}${kindBtn('round', '( )', 'Repeating unit')}${kindBtn('curly', '{ }', 'Grouping')}</div>
      <div class="row"><span>Superscript</span><input data-f="sup" value="${esc(br.sup ?? '')}" maxlength="20" placeholder="e.g. 2+, 3−, ‡" title="Charge or other text at the top right; markup _x and ^x allowed"/></div>
      <div class="row"><span>Subscript</span><input data-f="sub" value="${esc(br.sub ?? '')}" maxlength="20" placeholder="e.g. n, 2" title="Number of repeating units or other text at the bottom right"/></div>
      <div class="row"><button data-del>Delete brackets</button></div>`;
    const apply = () => {
      const sup = (this.menu.querySelector('[data-f=sup]') as HTMLInputElement).value.trim();
      const sub = (this.menu.querySelector('[data-f=sub]') as HTMLInputElement).value.trim();
      br.sup = sup ? sup.replace(/-/g, '−') : undefined;
      br.sub = sub || undefined;
      this.commit();
    };
    this.menu.querySelectorAll<HTMLButtonElement>('[data-kind]').forEach((btn) =>
      btn.addEventListener('click', () => {
        br.kind = btn.dataset.kind as BracketKind;
        this.bracketKind = br.kind; // new brackets use the last kind picked
        this.commit();
        this.closeMenu();
      }),
    );
    this.menu.querySelector('[data-del]')!.addEventListener('click', () => {
      this.deleteItem({ type: 'bracket', id });
      this.closeMenu();
    });
    this.menu.querySelectorAll<HTMLInputElement>('input').forEach((inp) => {
      inp.addEventListener('change', apply);
      inp.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
          apply();
          this.closeMenu();
        }
      });
    });
    (this.menu.querySelector('[data-f=sup]') as HTMLInputElement).focus();
  }

  /** Menu of a shape: kind, dashed outline, fill colour, delete. */
  /**
   * A colour row for menus (shapes, arrows): black and a few colours, the colours already used in
   * the drawing, and the colour picker. `set` stores the colour (undefined = black).
   */
  private lineColorRow(current: string | undefined, used: (string | undefined)[], set: (c: string | undefined) => void): { html: string; bind: () => void } {
    const COLORS: [string | undefined, string][] = [[undefined, 'Black'], ['#7f7f7f', 'Grey'], ['#2563eb', 'Blue'], ['#d62728', 'Red'], ['#2ca02c', 'Green'], ['#ff7f0e', 'Orange']];
    const extra = [...new Set(used.filter((c): c is string => !!c && !COLORS.some(([k]) => k === c)))];
    const html = `<div class="row"><span>Colour</span>${[...COLORS, ...extra.map((c): [string, string] => [c, 'Colour used in this drawing'])]
      .map(([c, n]) => `<button data-color="${c ?? ''}" class="swatch${(current ?? '') === (c ?? '') ? ' active' : ''}" title="${n}" style="background:${c ?? '#000'}">&nbsp;</button>`)
      .join('')}<label class="icon-only color-wheel" title="Other colour…" aria-label="Other colour">${COLOR_WHEEL_ICON}<input type="color" data-color-pick value="${current ?? '#2563eb'}"/></label></div>`;
    const bind = () => {
      this.menu.querySelectorAll<HTMLButtonElement>('[data-color]').forEach((b) =>
        b.addEventListener('click', () => {
          set(b.dataset.color || undefined);
          this.commit();
          this.closeMenu();
        }),
      );
      const pick = this.menu.querySelector<HTMLInputElement>('[data-color-pick]');
      pick?.addEventListener('input', () => {
        set(pick.value.toLowerCase());
        this.render();
      });
      pick?.addEventListener('change', () => this.commit());
    };
    return { html, bind };
  }

  /** Colours used by shapes and arrows in the drawing (offered in their colour rows). */
  private usedLineColors(): (string | undefined)[] {
    return [...this.mol.shapes.values(), ...this.mol.arrows.values(), ...this.mol.curves.values()].map((x) => x.color);
  }

  private shapeMenu(id: number): void {
    const sh = this.mol.shapes.get(id)!;
    const FILLS: [string | undefined, string][] = [[undefined, 'None'], ['#f1f1f1', 'Grey'], ['#fff6c2', 'Yellow'], ['#e3efff', 'Blue'], ['#e5f6e5', 'Green'], ['#fde7e7', 'Red']];
    const colors = this.lineColorRow(sh.color, this.usedLineColors(), (c) => (sh.color = c));
    const lineStyle = sh.dotted ? 'dotted' : sh.dashed ? 'dashed' : 'solid';
    const lineIcon = (dash: string, w = 1.4) => `<svg viewBox="0 0 28 10" width="28" height="10" aria-hidden="true"><line x1="2" y1="5" x2="26" y2="5" stroke="currentColor" stroke-width="${w}" ${dash}/></svg>`;
    const LINES: [string, string, string][] = [
      ['solid', 'Solid outline', lineIcon('')],
      ['dashed', 'Dashed outline', lineIcon('stroke-dasharray="4 3"')],
      ['dotted', 'Dotted outline', lineIcon('stroke-dasharray="0 3.2" stroke-linecap="round"', 1.6)],
    ];
    this.menu.innerHTML = `
      ${sh.kind === 'rect' || sh.kind === 'roundrect' ? `<div class="row"><span>Corners</span><button data-radius="0" class="${cornerRadius(sh) ? '' : 'active'}" title="Square corners">Square</button><button data-radius="${this.rectRadius || 0.3}" class="${cornerRadius(sh) ? 'active' : ''}" title="Rounded corners (the last radius set). Fine-tune with the small handle inside the top left corner">Rounded</button></div>` : ''}
      <div class="row arrow-kinds"><span>Line</span>${LINES.map(([k, t, ic]) => `<button data-line="${k}" class="${lineStyle === k ? 'active' : ''}" title="${t}">${ic}</button>`).join('')}<button data-bold class="${sh.bold ? 'active' : ''}" title="Wide line (bold width of the style)">${lineIcon('', 3.2)}</button></div>
      ${colors.html}
      ${sh.kind === 'line' ? '' : `<div class="row"><span>Fill</span>${FILLS.map(([c, n]) => `<button data-fill="${c ?? ''}" class="swatch${(sh.fill ?? '') === (c ?? '') ? ' active' : ''}" title="${n}" style="background:${c ?? '#fff'}">${c ? '&nbsp;' : '∅'}</button>`).join('')}</div>`}
      ${ORDER_ROW}
      <div class="row"><button data-del>Delete shape</button></div>`;
    const done = () => {
      this.commit();
      this.closeMenu();
    };
    this.menu.querySelectorAll<HTMLButtonElement>('[data-radius]').forEach((b) =>
      b.addEventListener('click', () => {
        const r = Number(b.dataset.radius);
        if (sh.kind === 'roundrect') sh.kind = 'rect';
        if (r > 0) sh.radius = r;
        else delete sh.radius;
        this.rectRadius = r;
        done();
      }),
    );
    this.menu.querySelectorAll<HTMLButtonElement>('[data-line]').forEach((b) =>
      b.addEventListener('click', () => {
        delete sh.dashed;
        delete sh.dotted;
        if (b.dataset.line === 'dashed') sh.dashed = true;
        if (b.dataset.line === 'dotted') sh.dotted = true;
        done();
      }),
    );
    this.menu.querySelector('[data-bold]')!.addEventListener('click', () => {
      sh.bold = !sh.bold || undefined;
      done();
    });
    colors.bind();
    this.menu.querySelectorAll<HTMLButtonElement>('[data-fill]').forEach((b) =>
      b.addEventListener('click', () => {
        sh.fill = b.dataset.fill || undefined;
        done();
      }),
    );
    this.bindOrderRow('shape', id);
    this.menu.querySelector('[data-del]')!.addEventListener('click', () => {
      this.closeMenu();
      this.deleteItem({ type: 'shape', id, part: 'body' });
    });
  }

  /** Menu of a compound number: its text (typed numbers such as 3a are kept), automatic numbering, delete. */
  private numberMenu(t: TextBox): void {
    this.menu.innerHTML = `
      <div class="row"><span>Number</span><input data-f="num" value="${esc(t.text)}" maxlength="12" title="Compound number. Type your own (3a, 12′) to keep it; Automatic numbers the structures 1, 2, 3… in reading order"/></div>
      <div class="row"><span></span><button data-auto class="${t.auto ? 'active' : ''}" title="Number automatically, consecutive in reading order">Automatic</button><button data-del>Delete number</button></div>`;
    const inp = this.menu.querySelector<HTMLInputElement>('[data-f=num]')!;
    const apply = () => {
      const v = inp.value.trim();
      if (!v || v === t.text) return;
      t.text = v;
      t.auto = false;
      this.commit();
    };
    inp.addEventListener('change', apply);
    inp.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        apply();
        this.closeMenu();
      }
    });
    this.menu.querySelector('[data-auto]')!.addEventListener('click', () => {
      t.auto = true;
      this.commit();
      this.closeMenu();
    });
    this.menu.querySelector('[data-del]')!.addEventListener('click', () => {
      this.closeMenu();
      this.deleteItem({ type: 'text', id: t.id });
    });
    inp.focus();
    inp.select();
  }

  /** Menu of a curved arrow: electron pair or single electron, bulge side, delete. */
  private curveMenu(id: number): void {
    const c = this.mol.curves.get(id)!;
    const colors = this.lineColorRow(c.color, this.usedLineColors(), (col) => (c.color = col));
    const btn = (k: CurvedArrow['kind'], label: string, title: string) => `<button data-kind="${k}" class="${c.kind === k ? 'active' : ''}" title="${title}">${label}</button>`;
    this.menu.innerHTML = `
      <div class="row"><span>Curved arrow</span>${btn('pair', curveIconSvg('pair') + ' Pair', 'Full head: an electron pair moves')}${btn('single', curveIconSvg('single') + ' One e⁻', 'Half head (fishhook): one electron moves')}</div>
      <div class="row"><span>Curve</span><button data-flip title="Bulge to the other side">Other side</button><button data-auto class="${c.bend === undefined ? 'active' : ''}" title="Bulge automatically to the side with more room">Automatic</button></div>
      ${colors.html}
      ${ORDER_ROW}
      <div class="row"><button data-del>Delete arrow</button></div>`;
    colors.bind();
    this.menu.querySelectorAll<HTMLButtonElement>('[data-kind]').forEach((b) =>
      b.addEventListener('click', () => {
        c.kind = b.dataset.kind as CurvedArrow['kind'];
        this.curveKind = c.kind;
        this.cb.onCurveKind?.(c.kind);
        this.commit();
        this.closeMenu();
      }),
    );
    this.menu.querySelector('[data-flip]')!.addEventListener('click', () => {
      c.bend = -(c.bend ?? curveGeometry(this.mol, c)?.bend ?? 0.45);
      this.commit();
      this.closeMenu();
    });
    this.menu.querySelector('[data-auto]')!.addEventListener('click', () => {
      c.bend = undefined;
      this.commit();
      this.closeMenu();
    });
    this.bindOrderRow('curve', id);
    this.menu.querySelector('[data-del]')!.addEventListener('click', () => {
      this.closeMenu();
      this.deleteItem({ type: 'curve', id, part: 'body' });
    });
  }

  private openArrowMenu(id: number, clientX: number, clientY: number): void {
    if (!this.mol.arrows.has(id)) return;
    const wrap = this.svg.parentElement!.getBoundingClientRect();
    this.menu.style.left = `${Math.min(clientX - wrap.left + 4, wrap.width - 300)}px`;
    this.menu.style.top = `${clientY - wrap.top + 16}px`;
    this.menu.hidden = false;
    this.arrowMenu(id);
  }

  /**
   * Menu of a scheme arrow: its kind, the conditions above and below (reagents, solvent,
   * temperature, time, yield...; markup as in text boxes), delete. Text shows live; the arrow
   * grows to fit its conditions when the menu closes.
   */
  private arrowMenu(id: number): void {
    const ar = this.mol.arrows.get(id)!;
    const before = JSON.stringify(ar);
    const colors = this.lineColorRow(ar.color, this.usedLineColors(), (c) => (ar.color = c));
    const vertical = Math.abs(ar.x2 - ar.x1) < Math.abs(ar.y2 - ar.y1) * 0.6;
    const [upper, lower] = vertical ? ['Right', 'Left'] : ['Above', 'Below'];
    this.menu.innerHTML = `
      <div class="arrow-panel"></div>
      ${ar.via?.length ? '<div class="row"><span>Path</span><button data-straight title="Remove all through points">Straighten</button></div>' : ''}
      <div class="row text-format"><button data-wrap="_" title="Subscript (selection or next character): _{..}">x<sub>2</sub></button><button data-wrap="^" title="Superscript: ^{..}">x<sup>2</sup></button><button data-wrap="*" title="Italic: *..*"><i>I</i></button><button data-wrap="**" title="Bold: **..**"><b>B</b></button></div>
      <div class="greek-pad">${TEXT_PAD.map((c) => `<button data-ins="${c}" title="Insert ${c}">${c}</button>`).join('')}</div>
      <div class="row"><span>${upper}</span></div>
      <textarea data-f="above" rows="2" cols="30" placeholder="Reagents, catalyst · e.g. Pd(PPh_3)_4, K_2CO_3" title="Conditions ${upper.toLowerCase()} the arrow. Enter: new line. Markup: _x subscript, ^x superscript, *italic*, \\alpha. Ctrl+Enter or Esc: done">${esc(ar.above ?? '')}</textarea>
      <div class="row"><span>${lower}</span></div>
      <textarea data-f="below" rows="2" cols="30" placeholder="Solvent, temperature, time, yield · e.g. THF, 60 \\deg C, 12 h" title="Conditions ${lower.toLowerCase()} the arrow">${esc(ar.below ?? '')}</textarea>
      ${colors.html}
      ${ORDER_ROW}
      <div class="row"><button data-done>Done</button><button data-del>Delete arrow</button></div>`;
    colors.bind();
    const areas = [...this.menu.querySelectorAll<HTMLTextAreaElement>('textarea')];
    let active = areas[0];
    const sync = () => {
      for (const area of areas) {
        const f = area.dataset.f as 'above' | 'below';
        ar[f] = area.value.trim() ? area.value.replace(/\s+$/, '') : undefined;
      }
      this.render();
    };
    const edit = (pre: string, post: string) => {
      const area = active;
      const [s0, s1] = [area.selectionStart, area.selectionEnd];
      const sel = area.value.slice(s0, s1);
      area.value = area.value.slice(0, s0) + pre + sel + post + area.value.slice(s1);
      const caret = s0 + pre.length + sel.length + (sel ? post.length : 0);
      area.focus();
      area.setSelectionRange(caret, caret);
      sync();
    };
    this.menu.querySelectorAll<HTMLButtonElement>('[data-ins]').forEach((btn) => btn.addEventListener('click', () => edit(btn.dataset.ins!, '')));
    this.menu.querySelectorAll<HTMLButtonElement>('[data-wrap]').forEach((btn) =>
      btn.addEventListener('click', () => (btn.dataset.wrap!.startsWith('*') ? edit(btn.dataset.wrap!, btn.dataset.wrap!) : edit(`${btn.dataset.wrap}{`, '}'))),
    );
    for (const area of areas) {
      area.addEventListener('focus', () => (active = area));
      area.addEventListener('input', sync);
      area.addEventListener('keydown', (ev) => {
        if (ev.key === 'Escape' || (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey))) {
          ev.preventDefault();
          ev.stopPropagation();
          this.closeMenu();
        }
      });
    }
    // Kind, parts and (equilibria only) position: rebuilt after each change to highlight the state.
    const panel = this.menu.querySelector<HTMLElement>('.arrow-panel')!;
    const showPanel = () => {
      const p = partsOf(ar);
      const pair = isPair(p);
      // Which way the head points on screen: the arrow's main direction.
      const horiz = Math.abs(ar.x2 - ar.x1) >= Math.abs(ar.y2 - ar.y1);
      const [neg, pos] = horiz ? ['Left', 'Right'] : ['Up', 'Down'];
      const posRow = pair
        ? `<div class="row eq-bias"><span title="Position of the equilibrium: the arrow towards the favoured side is drawn longer">Position</span><small>${neg.toLowerCase()}</small><input type="range" data-bias min="-0.8" max="0.8" step="0.02" value="${ar.bias ?? 0}" title="Equilibrium position: snaps to the middle (balanced); towards the head end = forward arrow longer"/><small>${pos.toLowerCase()}</small></div>`
        : '';
      panel.innerHTML = arrowPanelHtml(styleOf(ar)) + posRow;
      bindArrowPanel(
        panel,
        () => styleOf(ar),
        (st) => {
          applyArrowStyle(ar, st);
          if (!isPair(partsOf(ar))) delete ar.bias;
          // New arrows use the style picked last.
          this.arrowStyle = styleOf(ar);
          this.cb.onArrowKind?.(ar.kind);
          this.render();
          showPanel();
        },
      );
      const biasInput = panel.querySelector<HTMLInputElement>('[data-bias]');
      if (biasInput) {
        // The slider runs left → right on screen; bias is towards the head end.
        const toScreen = Math.sign(horiz ? ar.x2 - ar.x1 : ar.y2 - ar.y1) || 1;
        biasInput.value = String((ar.bias ?? 0) * toScreen);
        biasInput.addEventListener('input', () => {
          let v = Number(biasInput.value);
          if (Math.abs(v) < 0.1) v = 0; // snaps to the middle
          biasInput.value = String(v);
          const b = Math.round(v * toScreen * 100) / 100;
          ar.bias = b === 0 ? undefined : b;
          this.render();
        });
      }
    };
    showPanel();
    this.menu.querySelector('[data-straight]')?.addEventListener('click', () => {
      delete ar.via;
      delete ar.t1;
      delete ar.t2;
      this.render();
      this.menu.querySelector('[data-straight]')!.parentElement!.remove();
    });
    this.menu.querySelector('[data-done]')!.addEventListener('click', () => this.closeMenu());
    this.bindOrderRow('arrow', id);
    this.menu.querySelector('[data-del]')!.addEventListener('click', () => {
      this.onMenuClose = null;
      this.closeMenu();
      this.deleteItem({ type: 'arrow', id, part: 'body' });
    });
    this.onMenuClose = () => {
      if (!this.mol.arrows.has(id)) return;
      fitArrowToText(ar, this.style);
      if (JSON.stringify(ar) !== before) this.commit();
      else this.render();
    };
    const focus = () => {
      areas[0].focus();
      areas[0].setSelectionRange(areas[0].value.length, areas[0].value.length);
    };
    focus();
    window.setTimeout(focus, 0);
  }

  // ---------------------------------------------------------------- two-finger pan and zoom

  /** A second finger turns whatever the first one started into pan + pinch zoom. */
  private startPinch(): void {
    window.clearTimeout(this.longPress?.timer);
    this.longPress = null;
    window.clearTimeout(this.rotateHold?.timer);
    this.rotateHold = null;
    const g = this.gesture;
    // Undo what the first finger did so far: the two-finger gesture only changes the view.
    if (g?.mode === 'drag' && g.moved) {
      for (const id of g.atoms) {
        const a = this.mol.atoms.get(id);
        if (a && g.origin) [a.x, a.y] = [g.origin.x, g.origin.y];
        else if (a) {
          a.x -= g.last.x - g.start.x;
          a.y -= g.last.y - g.start.y;
        }
      }
    } else if (g?.mode === 'rotate') {
      placeAtoms(this.mol, g.start);
      applyStereo(this.mol, g.stereo, 1);
      this.cb.onStatus?.('');
    } else if (g?.mode === 'erase' && g.changed) this.commit();
    this.preview = null;
    this.badge.hidden = true;
    this.wheelEl.hidden = true;
    const [a, b] = [...this.touches.values()];
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    this.gesture = { mode: 'pinch', anchor: this.screenToModel(mid), dist0: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), s0: this.view.s };
    this.setHover(null);
    this.render();
  }

  /** Keeps the model point that was under the fingers' midpoint under the new midpoint. */
  private updatePinch(): void {
    const g = this.gesture;
    if (g?.mode !== 'pinch') return;
    const [a, b] = [...this.touches.values()];
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const s = Math.max(8, Math.min(200, (g.s0 * Math.hypot(a.x - b.x, a.y - b.y)) / g.dist0));
    const r = this.svg.getBoundingClientRect();
    this.view = { s, ox: g.anchor.x - (mid.x - r.left) / s, oy: g.anchor.y - (mid.y - r.top) / s };
    this.render();
  }

  private screenToModel(q: { x: number; y: number }): Point {
    const r = this.svg.getBoundingClientRect();
    return { x: this.view.ox + (q.x - r.left) / this.view.s, y: this.view.oy + (q.y - r.top) / this.view.s };
  }

  // ---------------------------------------------------------------- rotate the selection

  private startRotate(pivot: Point): void {
    this.rotateHold = null;
    const g = this.gesture;
    if (g?.mode !== 'drag' || g.moved) return;
    window.clearTimeout(this.longPress?.timer);
    this.longPress = null;
    const ids = g.atoms.filter((id) => this.mol.atoms.has(id));
    const start = startDepths(this.mol, ids);
    this.gesture = {
      mode: 'rotate',
      pivot,
      start: new Map([...start].map(([id, q]) => [id, { ...q }])),
      orig: start,
      angle: 0,
      fine: 0,
      base: null,
      d3: null,
      normalZ: 1,
      normal: { x: 0, y: 0, z: 1 },
      stereo: stereoStart(this.mol, new Set(ids)),
      phased: false,
    };
    const r = this.svg.getBoundingClientRect();
    const wrap = this.svg.parentElement!.getBoundingClientRect();
    this.wheelEl.style.left = `${r.left - wrap.left + (pivot.x - this.view.ox) * this.view.s}px`;
    this.wheelEl.style.top = `${r.top - wrap.top + (pivot.y - this.view.oy) * this.view.s}px`;
    this.wheelEl.hidden = false;
    this.drawWheel();
    navigator.vibrate?.(10);
  }

  /** Current positions of a rotate gesture's atoms (with the depth of the current phase). */
  private rotatedPositions(): Map<number, Point3> {
    const g = this.gesture;
    const out = new Map<number, Point3>();
    if (g?.mode !== 'rotate') return out;
    if (g.d3) {
      const t = g.d3.angle + (g.fine * Math.PI) / 180;
      for (const [id, o] of g.orig) out.set(id, rotateAbout(o, g.pivot, g.d3.axis, t));
      return out;
    }
    const t = ((g.angle + g.fine) * Math.PI) / 180;
    const [c, s] = [Math.cos(t), Math.sin(t)];
    for (const [id, o] of g.orig) {
      const x = o.x - g.pivot.x;
      const y = o.y - g.pivot.y;
      out.set(id, { x: g.pivot.x + x * c - y * s, y: g.pivot.y + x * s + y * c, z: o.z });
    }
    return out;
  }

  /** Ends the current phase: the turned positions become the start of the next one. */
  private bakeRotate(): void {
    const g = this.gesture;
    if (g?.mode !== 'rotate') return;
    g.orig = this.rotatedPositions();
    if (g.d3) {
      g.phased = true;
      g.normal = rotateAbout(g.normal, { x: 0, y: 0 }, g.d3.axis, g.d3.angle + (g.fine * Math.PI) / 180);
      g.normalZ = g.normal.z;
    }
    g.angle = 0;
    g.fine = 0;
    g.base = null;
    g.d3 = null;
  }

  /**
   * Angle from the pointer: clockwise from 12 o'clock; inside the inner ring it snaps to 15°.
   * With Shift held: pseudo-3D rotation about an axis in the plane, across the pointer's drag.
   */
  private updateRotate(p: Point, shift = false, screen?: Point): void {
    const g = this.gesture;
    if (g?.mode !== 'rotate') return;
    if (shift && screen) {
      if (!g.d3) {
        this.bakeRotate();
        g.d3 = { from: screen, axis: { x: 0, y: 1 }, angle: 0 };
      }
      const r = dragRotation(screen.x - g.d3.from.x, screen.y - g.d3.from.y);
      // Steps of 15° unless the pointer is far out (like the outer ring of the 2D wheel).
      const deg = (r.angle * 180) / Math.PI;
      const snapped = deg < 180 ? Math.round(deg / ROTATE_STEP) * ROTATE_STEP : deg;
      g.d3.axis = r.axis;
      g.d3.angle = (snapped * Math.PI) / 180;
      this.applyRotate();
      return;
    }
    if (g.d3) this.bakeRotate();
    const dx = p.x - g.pivot.x;
    const dy = p.y - g.pivot.y;
    const px = Math.hypot(dx, dy) * this.view.s;
    if (px < ROTATE_DEAD_PX) return;
    let a = (Math.atan2(dx, -dy) * 180) / Math.PI;
    // After a 3D phase the turn starts from where the pointer is now.
    if (g.base === null) g.base = g.phased ? a : 0;
    a -= g.base;
    if (px < ROTATE_SNAP_PX) a = Math.round(a / ROTATE_STEP) * ROTATE_STEP;
    g.angle = a;
    if (px < ROTATE_SNAP_PX) g.fine = 0;
    this.applyRotate();
  }

  private applyRotate(): void {
    const g = this.gesture;
    if (g?.mode !== 'rotate') return;
    const pos = this.rotatedPositions();
    placeAtoms(this.mol, pos);
    const normal = g.d3 ? rotateAbout(g.normal, { x: 0, y: 0 }, g.d3.axis, g.d3.angle + (g.fine * Math.PI) / 180) : g.normal;
    applyStereo(this.mol, g.stereo, normal.z);
    this.drawWheel();
    this.render();
    if (g.d3) {
      let deg = Math.round(((g.d3.angle * 180) / Math.PI + g.fine) * 10) / 10;
      deg = Math.round((((deg % 360) + 540) % 360 - 180) * 10) / 10;
      const ax = Math.abs(g.d3.axis.x) < 1e-6 ? 'vertical axis' : Math.abs(g.d3.axis.y) < 1e-6 ? 'horizontal axis' : 'tilted axis';
      this.cb.onStatus?.(`3D rotate ${deg > 0 ? '+' : ''}${deg}° about the ${ax} · 15° steps, mouse wheel ±1° · release Shift to turn in the plane`);
      return;
    }
    let deg = Math.round((g.angle + g.fine) * 10) / 10;
    deg = Math.round((((deg % 360) + 540) % 360 - 180) * 10) / 10;
    this.cb.onStatus?.(`Rotate ${deg > 0 ? '+' : ''}${deg}° · inner ring snaps to ${ROTATE_STEP}°, outside free, mouse wheel ±1° · hold Shift: 3D rotation`);
  }

  /** The pop-up wheel: inner snapping ring with 15° ticks, outer free ring, current angle. */
  private drawWheel(): void {
    const g = this.gesture;
    const angle = g?.mode === 'rotate' ? g.angle + g.fine : 0;
    const R = ROTATE_SNAP_PX;
    const O = ROTATE_OUTER_PX;
    const ticks: string[] = [];
    for (let d = 0; d < 360; d += ROTATE_STEP) {
      const t = (d * Math.PI) / 180;
      const major = d % 90 === 0;
      const r0 = R - (major ? 14 : 8);
      ticks.push(`<line x1="${(Math.sin(t) * r0).toFixed(1)}" y1="${(-Math.cos(t) * r0).toFixed(1)}" x2="${(Math.sin(t) * R).toFixed(1)}" y2="${(-Math.cos(t) * R).toFixed(1)}" class="${major ? 'major' : ''}"/>`);
    }
    const t = (angle * Math.PI) / 180;
    // In a 3D phase the wheel shows the turn about the in-plane axis.
    const d3 = g?.mode === 'rotate' && g.d3 ? (g.d3.angle * 180) / Math.PI + g.fine : null;
    let deg = Math.round((d3 ?? angle) * 10) / 10;
    deg = Math.round((((deg % 360) + 540) % 360 - 180) * 10) / 10;
    this.wheelEl.innerHTML = `<svg viewBox="${-O} ${-O} ${2 * O} ${2 * O}" width="${2 * O}" height="${2 * O}" aria-hidden="true">
      <circle r="${O}" class="outer"/><circle r="${R}" class="inner"/>${ticks.join('')}
      <line x1="0" y1="0" x2="${(Math.sin(t) * O).toFixed(1)}" y2="${(-Math.cos(t) * O).toFixed(1)}" class="hand"/>
      <circle r="4" class="pivot"/>
      <text x="0" y="${-O + 16}" text-anchor="middle">${d3 !== null ? '3D ' : ''}${deg > 0 ? '+' : ''}${deg}°</text></svg>`;
  }

  /** Selects the atoms inside the rectangle (select tool) or the lasso path. */
  private finishSelection(pts: Point[], add: boolean): void {
    if (!add) this.clearSelections();
    const length = pts.reduce((s, q, i) => (i ? s + dist(pts[i - 1], q) : 0), 0);
    if (length >= 0.15) {
      const inside =
        this.tool === 'lasso'
          ? (q: Point) => pointInPolygon(q, pts)
          : (q: Point) => {
              const [a, b] = [pts[0], pts[pts.length - 1]];
              return q.x >= Math.min(a.x, b.x) && q.x <= Math.max(a.x, b.x) && q.y >= Math.min(a.y, b.y) && q.y <= Math.max(a.y, b.y);
            };
      for (const a of this.mol.atoms.values()) if (inside(a)) this.selection.add(a.id);
      for (const t of this.mol.texts.values()) {
        const ex = this.textExtent(t);
        if (inside({ x: (ex.x1 + ex.x2) / 2, y: (ex.y1 + ex.y2) / 2 })) this.textSelection.add(t.id);
      }
      // An arrow is selected when its middle (on the drawn line) lies inside.
      for (const ar of this.mol.arrows.values()) {
        const mid = ar.via?.length ? arrowLine(ar, 1).pts[Math.floor(arrowLine(ar, 1).pts.length / 2)] : { x: (ar.x1 + ar.x2) / 2, y: (ar.y1 + ar.y2) / 2 };
        if (inside(mid)) this.arrowSelection.add(ar.id);
      }
      for (const c of this.mol.curves.values()) {
        const g = curveGeometry(this.mol, c);
        if (g && inside(bezierAt(g, 0.5))) this.curveSelection.add(c.id);
      }
      // A shape is selected when it lies wholly inside (a frame around the selection is not).
      for (const sh of this.mol.shapes.values()) if (inside({ x: sh.x1, y: sh.y1 }) && inside({ x: sh.x2, y: sh.y2 })) this.shapeSelection.add(sh.id);
      expandToGroups(this.mol, this.selectionSets(), this.openGroup);
    }
    this.renderOverlay();
    this.emitChange();
    this.cb.onStatus?.(this.describeSelection());
  }

  /** Status line text for the selection: how many of each kind. */
  private describeSelection(): string {
    const parts: string[] = [];
    const count = (n: number, one: string, many: string) => n && parts.push(`${n} ${n === 1 ? one : many}`);
    count(this.selection.size, 'atom', 'atoms');
    count([...this.arrowSelection].length, 'arrow', 'arrows');
    count(this.curveSelection.size, 'curved arrow', 'curved arrows');
    count([...this.textSelection].length, 'text', 'texts');
    count(this.shapeSelection.size, 'shape', 'shapes');
    return parts.length ? `${parts.join(', ')} selected · drag to move, Del to delete, Esc to clear` : '';
  }

  /** Is anything selected (atoms, texts, arrows, curved arrows, shapes)? */
  anySelected(): boolean {
    return !!(this.selection.size || this.textSelection.size || this.arrowSelection.size || this.shapeSelection.size || this.curveSelection.size);
  }

  private clearSelections(): void {
    this.selection.clear();
    this.textSelection.clear();
    this.arrowSelection.clear();
    this.shapeSelection.clear();
    this.curveSelection.clear();
  }

  /** The selection set an object (not an atom or bond) belongs to, if it can be selected. */
  private objectSet(h: Hover): Set<number> | null {
    if (h?.type === 'text') return this.textSelection;
    if (h?.type === 'arrow' && h.part === 'body') return this.arrowSelection;
    if (h?.type === 'shape' && h.part === 'body') return this.shapeSelection;
    if (h?.type === 'curve' && h.part === 'body') return this.curveSelection;
    return null;
  }

  /** The selection as sets by kind (for groups). */
  private selectionSets(): SelectionSets {
    return { atoms: this.selection, texts: this.textSelection, arrows: this.arrowSelection, shapes: this.shapeSelection, curves: this.curveSelection };
  }

  /** Grouped objects are selected together: adds the other members of selected groups. */
  private selectGroups(): void {
    if (expandToGroups(this.mol, this.selectionSets(), this.openGroup)) this.renderOverlay();
  }

  /**
   * The group opened by a double click on one of its members (Leon 2026-12-14): its members are
   * then selected one by one; a click outside it closes it again. null = no group open.
   */
  private openGroup: number | null = null;

  /** The group of the object under the pointer (a bond: that of its first atom). */
  private groupAt(h: Hover): number | undefined {
    if (!h) return undefined;
    if (h.type === 'atom') return this.mol.atoms.get(h.id)?.group;
    if (h.type === 'bond') {
      const b = this.mol.bonds.get(h.id);
      return b ? this.mol.atoms.get(b.a)?.group : undefined;
    }
    if (h.type === 'text') return this.mol.texts.get(h.id)?.group;
    if (h.type === 'arrow') return this.mol.arrows.get(h.id)?.group;
    if (h.type === 'shape') return this.mol.shapes.get(h.id)?.group;
    if (h.type === 'curve') return this.mol.curves.get(h.id)?.group;
    return undefined;
  }

  /** A double click on a member of a selected, closed group opens it; true when it did. */
  private openGroupAt(h: Hover): boolean {
    const g = this.groupAt(h);
    if (g === undefined || g === this.openGroup || !selectedGroups(this.mol, this.selectionSets()).has(g)) return false;
    this.openGroup = g;
    this.clearSelections();
    return true;
  }

  /** Groups the selection (Ctrl+G): it is then selected and moved as one. */
  group(): void {
    const n = this.objectCount();
    const id = groupSelection(this.mol, this.selectionSets(), n);
    if (id === null) {
      this.cb.onStatus?.('Group: select two or more objects (structures, arrows, texts, shapes) first');
      return;
    }
    this.commit();
    this.cb.onStatus?.(`${n} objects grouped · a click selects the whole group · Ctrl+Shift+G ungroups`);
  }

  /** Dissolves the groups of the selection (Ctrl+Shift+G). */
  ungroup(): void {
    const n = ungroupSelection(this.mol, this.selectionSets());
    if (!n) {
      this.cb.onStatus?.('Ungroup: the selection holds no group');
      return;
    }
    this.commit();
    this.cb.onStatus?.(`${n} group${n === 1 ? '' : 's'} dissolved`);
  }

  /** Order buttons of an object's menu: the object (with its selection) moves in the stack. */
  private bindOrderRow(kind: 'text' | 'shape' | 'curve' | 'arrow', id: number): void {
    const set = { text: this.textSelection, shape: this.shapeSelection, curve: this.curveSelection, arrow: this.arrowSelection }[kind];
    this.menu.querySelectorAll<HTMLButtonElement>('[data-order]').forEach((b) =>
      b.addEventListener('click', () => {
        if (!set.has(id)) {
          this.clearSelections();
          set.add(id);
        }
        const v = Number(b.dataset.order);
        if (Math.abs(v) === 2) this.restack(v > 0 ? 1 : -1);
        else this.restackStep(v as 1 | -1);
        this.renderOverlay();
      }),
    );
  }

  /** One level forward (+1) or back (−1) for the selected objects (or the structures). */
  restackStep(dir: 1 | -1): void {
    const n = restackStep(this.mol, this.objectSelection(), dir);
    if (!n) {
      this.cb.onStatus?.(this.anySelected() ? `Already ${dir > 0 ? 'in front' : 'at the back'}` : `${dir > 0 ? 'Forward' : 'Backward'}: select a text, arrow, shape or structure first`);
      return;
    }
    this.commit();
    this.cb.onStatus?.(dir > 0 ? 'One level forward · Ctrl+Z undoes it' : 'One level back · Ctrl+Z undoes it');
  }

  /** Bring to front (+1) or send to back (−1) the selected objects. */
  restack(dir: 1 | -1): void {
    const n = restack(this.mol, this.objectSelection(), dir);
    if (!n) {
      this.cb.onStatus?.(`${dir > 0 ? 'Bring to front' : 'Send to back'}: select a text, arrow, shape or structure first`);
      return;
    }
    this.commit();
    this.cb.onStatus?.(dir > 0 ? 'Brought to the front · Ctrl+Z undoes it' : 'Sent to the back · Ctrl+Z undoes it');
  }

  /** Number of selected objects: each structure (touched by the selection) counts once. */
  private objectCount(): number {
    const atoms = [...this.selection].filter((id) => this.mol.atoms.has(id));
    return structuresOf(this.mol, atoms).length + this.textSelection.size + this.arrowSelection.size + this.shapeSelection.size + this.curveSelection.size;
  }

  /** Drag of the whole selection from p (all kinds of objects). */
  private selectionDrag(p: Point): Gesture {
    this.selectGroups();
    return { mode: 'drag', atoms: [...this.selection], brackets: this.bracketsOfSelection(), texts: [...this.textSelection], arrows: [...this.arrowSelection], shapes: [...this.shapeSelection], curves: [...this.curveSelection], start: p, last: p, moved: false };
  }

  selectAll(): void {
    this.curveSelection = new Set(this.mol.curves.keys());
    this.selection = new Set(this.mol.atoms.keys());
    this.textSelection = new Set(this.mol.texts.keys());
    this.arrowSelection = new Set(this.mol.arrows.keys());
    this.shapeSelection = new Set(this.mol.shapes.keys());
    this.renderOverlay();
    this.emitChange();
  }

  clearSelection(): void {
    if (!this.anySelected()) return;
    this.clearSelections();
    this.renderOverlay();
    this.emitChange();
  }

  private alignBondTo(id: number, whole: boolean, turn: 0 | 1 | -1): void {
    if (alignBond(this.mol, id, this.style.snapAngle, whole, turn, this.selection)) this.commit();
  }

  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    if (this.gesture?.mode === 'rotate') {
      // Fine adjustment while rotating: one degree per wheel step.
      this.gesture.fine += e.deltaY < 0 ? 1 : -1;
      this.applyRotate();
      return;
    }
    if (e.shiftKey && this.aimable(this.hover)) {
      // Shift + wheel turns the attachment angle (ring, bond, template) in 30° steps.
      this.wheelTurn += e.deltaY || e.deltaX; // shift + wheel scrolls sideways in some browsers
      if (Math.abs(this.wheelTurn) >= 40) {
        this.shiftTurned = true;
        this.turnAttachment(this.wheelTurn > 0 ? 1 : -1);
        this.wheelTurn = 0;
      }
      return;
    }
    if (this.tool === 'align' && this.hover?.type === 'bond') {
      // Snap to grid tool over a bond: each wheel step turns it to the next grid angle (shift: the whole structure).
      const d = e.deltaY || e.deltaX; // shift + wheel scrolls sideways in some browsers
      if (d) this.alignBondTo(this.hover.id, e.shiftKey, d > 0 ? 1 : -1);
      return;
    }
    const p = this.toModel(e);
    const factor = Math.exp(-e.deltaY * 0.0015);
    const s = Math.max(8, Math.min(400, this.view.s * factor));
    const r = this.svg.getBoundingClientRect();
    this.view = { s, ox: p.x - (e.clientX - r.left) / s, oy: p.y - (e.clientY - r.top) / s };
    this.render();
  }

  // ---------------------------------------------------------------- placing and ghost preview

  /** Atom or bond under a click, as placing sees it. */
  private placeHit(h: Hover): PlaceHit {
    return h?.type === 'atom' || h?.type === 'bond' ? { type: h.type, id: h.id } : null;
  }

  /** Ends placing a template and resets the attachment angle (another tool or template was chosen). */
  private resetPlacing(): void {
    const had = !!this.placing || !!this.ghost;
    const was = this.placing;
    this.placing = null;
    this.attachAngle = 0;
    this.attachFlip = false;
    this.ghost = null;
    if (had && this.overlayLayer) this.renderOverlay();
    if (was) this.cb?.onPlacing?.(null);
  }

  /**
   * Makes the browser set the mouse pointer again. After the browser's own context menu (Chrome
   * on Windows) the pointer stays the white arrow over the drawing: Chrome believes the
   * crosshair is still set and does not set it again until another window is activated. A short
   * change of the cursor type forces it.
   */
  private refreshCursor(): void {
    this.svg.style.cursor = 'default';
    requestAnimationFrame(() => requestAnimationFrame(() => (this.svg.style.cursor = '')));
  }

  /**
   * Starts placing a template: it follows the pointer as a ghost and a click (or tap) puts it
   * there; Shift + wheel or Tab turns it. `key` names it: arming the same template again
   * returns false (the caller then inserts it next to the drawing instead).
   */
  armTemplate(part: Molecule, key: string): boolean {
    if (this.placing?.key === key) {
      this.resetPlacing();
      return false;
    }
    this.tool = 'draw';
    this.placing = { part, key };
    this.cb.onPlacing?.(key);
    this.cb.onStatus?.('Click (or tap) where the template goes · Shift + wheel or Tab turns it · drag to aim it · Esc stops');
    this.updateGhost();
    return true;
  }

  /** True while a template is being placed. */
  get placingTemplate(): string | null {
    return this.placing?.key ?? null;
  }

  /** Whether a click at the pointer would place something that has a direction (ring, bond, template). */
  private aimable(h: Hover): boolean {
    if (this.tool !== 'draw') return false;
    if (this.placing) return true;
    const t = this.template;
    if (t.kind === 'ring') return !h || h.type === 'atom' || h.type === 'bond';
    if (t.kind === 'bond') return !h || h.type === 'atom';
    return false;
  }

  /** The attachment chosen with Shift + wheel or Tab, for a click at the pointer. */
  private currentAim(): Aim {
    return { angle: this.attachAngle, flip: this.attachFlip, grid: attachStep(this.zoom) };
  }

  /**
   * Turns the attachment by one step forwards or back (wheel with Shift, Tab): the angle in
   * steps that get finer when zoomed in (30°, 15°, 5°), or the side of a ring fused onto a bond.
   * Positions where a click would add nothing new (every atom already there) are skipped.
   */
  private turnAttachment(dir: 1 | -1): void {
    const p = this.pointer;
    const hit = this.placeHit(this.hover);
    const sideOnly = this.template.kind === 'ring' && hit?.type === 'bond' && !this.placing;
    const step = attachStep(this.zoom);
    const tries = sideOnly ? 1 : Math.round((2 * Math.PI) / step);
    let found = false;
    for (let k = 1; k <= tries; k++) {
      const aim: Aim = sideOnly ? { flip: !this.attachFlip } : { angle: this.attachAngle + dir * k * step, flip: this.attachFlip };
      const sim = p ? this.simulate(p, hit, aim, false) : null;
      if (!p || (sim && sim.newAtoms > 0)) {
        if (sideOnly) this.attachFlip = !this.attachFlip;
        else this.attachAngle += dir * k * step;
        found = true;
        break;
      }
    }
    this.updateGhost();
    if (!found) {
      this.cb.onStatus?.(sideOnly ? 'The other side is taken: nothing new would be drawn there' : 'Every other direction is taken: nothing new would be drawn there');
      return;
    }
    const deg = Math.round(((((this.attachAngle * 180) / Math.PI) % 360) + 540) % 360) - 180;
    const what = sideOnly ? (this.attachFlip ? 'other side' : 'usual side') : `${deg > 0 ? '+' : ''}${deg}°`;
    this.cb.onStatus?.(`Attachment: ${what} · Shift + wheel or Tab turns further (${Math.round((step * 180) / Math.PI)}° steps, finer when zoomed in), taken places are skipped, click to place`);
  }

  /** What a click would add, made on a copy of the drawing (for the ghost and for skipping taken places). */
  private simulate(p: Point, hit: PlaceHit, aim: Aim, shift: boolean, link?: RingLink): { mol: Molecule; firstNew: number; newAtoms: number } | null {
    const copy = this.mol.clone();
    const firstNew = copy.newId();
    const t = this.template;
    if (link && !this.placing && t.kind === 'ring') {
      if (!this.applyRingLink(copy, link, shift)) return null;
    } else if (this.placing) placePart(copy, this.placing.part, p, aim);
    else if (t.kind === 'ring') placeRing(copy, t.n, t.aromatic !== shift, hit, p, aim);
    else if (t.kind === 'bond' && hit?.type === 'atom') placeBond(copy, hit.id, p, this.bondTool, aim);
    else return null;
    if (copy.newId() <= firstNew + 1) return null;
    let newAtoms = 0;
    for (const id of copy.atoms.keys()) if (id >= firstNew) newAtoms++;
    return { mol: copy, firstNew, newAtoms };
  }

  /**
   * The ghost: what a click at the pointer (or the placing gesture) would add, made on a copy of
   * the drawing. Shown for rings, templates and bonds from an atom (not for elements).
   */
  private updateGhost(place?: { at: Point; hit: PlaceHit; aim: Aim; shift: boolean; link?: RingLink }): void {
    const had = !!this.ghost;
    this.ghost = null;
    const p = place?.at ?? this.pointer;
    const show = this.ghostPreview || !!place;
    if (show && p && this.tool === 'draw' && (place || this.aimable(this.hover))) {
      const sim = this.simulate(p, place ? place.hit : this.placeHit(this.hover), place?.aim ?? this.currentAim(), place?.shift ?? false, place?.link);
      if (sim) this.ghost = { mol: sim.mol, firstNew: sim.firstNew };
    }
    if (had || this.ghost) this.renderOverlay();
  }

  /** SVG of the ghost: the new bonds (and atoms) only, faint; existing atoms appear as bare vertices. */
  private ghostSvg(): string {
    const g = this.ghost;
    if (!g) return '';
    const ids = new Set<number>();
    for (const a of g.mol.atoms.values()) if (a.id >= g.firstNew) ids.add(a.id);
    for (const b of g.mol.bonds.values()) {
      if (b.id < g.firstNew) continue;
      ids.add(b.a);
      ids.add(b.b);
    }
    const sub = g.mol.subset(ids);
    for (const a of sub.atoms.values()) {
      if (this.mol.atoms.has(a.id)) {
        // An existing atom: only the vertex where the new bonds meet it.
        a.el = 'C';
        delete a.abbr;
        a.charge = 0;
        delete a.isotope;
        delete a.partial;
      }
    }
    // Bonds between two existing atoms are drawn already.
    for (const b of [...sub.bonds.values()]) if (b.id < g.firstNew) sub.bonds.delete(b.id);
    const body = renderBody(sub, { style: this.style, colors: 'mono', dativeArrows: this.settings.dativeArrows, aromaticCircles: this.settings.aromaticCircles, hapticStyle: this.settings.hapticStyle, lonePairs: 'off' });
    return `<g class="ghost" opacity="0.32" pointer-events="none">${body}</g>`;
  }

  /** Sets the element of an atom (tap on an atom with a finger or pen, then an element). */
  applyElementTo(id: number, el: string): void {
    if (!this.mol.atoms.has(id)) return;
    if (el !== 'C' || !this.toggleCarbonLabel(id)) this.setElement(id, el);
    this.cb.onElementUsed?.(el, false);
    this.commit();
  }

  /** Adds a bond at an atom in its best free direction, as a click with the bond tool does. */
  extendAtom(id: number): void {
    if (!this.mol.atoms.has(id)) return;
    placeBond(this.mol, id, this.mol.atom(id), this.bondTool);
    this.commit();
  }

  // ---------------------------------------------------------------- clicks

  /**
   * A click with the current tool; `shift`: with a ring template, the other ring type. `aim`:
   * the attachment angle (default: the steps chosen with Shift + wheel or Tab).
   */
  private click(p: Point, shift = false, aim: Aim = this.currentAim()): void {
    const h = this.hitTest(p);
    if (this.tool === 'erase') {
      if (h) this.deleteItem(h);
      return;
    }
    if (this.tool !== 'draw') return;
    if (this.placing) {
      // A template being placed: its centre goes where the click is.
      const ids = placePart(this.mol, this.placing.part, p, aim);
      relieveCrowding(this.mol, ids, undefined, 30, true);
      this.commit();
      this.cb.onStatus?.('Template placed · click again for another, Esc to stop');
      return;
    }
    const t = this.template;
    if (t.kind === 'element') {
      if (h?.type === 'atom') {
        if (t.el !== 'C' || !this.toggleCarbonLabel(h.id)) this.setElement(h.id, t.el);
      } else if (!h) this.mol.addAtom(t.el, p.x, p.y);
      if (!h || h.type === 'atom') this.cb.onElementUsed?.(t.el, false);
      this.commit();
      return;
    }
    if (t.kind === 'ring') {
      // Shift + click places the type that is not chosen (saturated ↔ unsaturated).
      placeRing(this.mol, t.n, t.aromatic !== shift, this.placeHit(h), p, aim);
      this.commit();
      return;
    }
    if (h?.type === 'atom') {
      placeBond(this.mol, h.id, p, this.bondTool, aim);
    } else if (h?.type === 'bond') {
      const b = this.mol.bonds.get(h.id)!;
      const stereoTool = this.bondTool === 'single' || this.bondTool === 'wedge' || this.bondTool === 'hash';
      if (this.bondTool === 'bold' && b.kind === 'covalent') {
        // Bold tool (Leon 2026-12-15): a normal bond turns bold with its order (single, double,
        // triple); on a bold bond it cycles the order like the normal tool, staying bold.
        if (b.stereo === 'bold') b.order = ((b.order % 3) + 1) as BondOrder;
        b.stereo = 'bold';
        b.position = undefined;
      } else if ((b.stereo === 'bold' || b.stereo === 'wavy') && this.bondTool === 'single') {
        // The normal bond tool turns a bold or wavy bond back into a normal one (order kept).
        b.stereo = 'none';
      } else if (b.stereo !== 'none' && stereoTool) {
        // Clicking a wedge or hashed wedge flips its direction and keeps its style.
        [b.a, b.b] = [b.b, b.a];
      } else if (this.bondTool === 'single') {
        b.stereo = 'none';
        b.kind = 'covalent';
        b.order = ((b.order % 3) + 1) as BondOrder;
        b.position = undefined;
      } else if (this.bondTool === 'double' && b.order === 2 && b.kind === 'covalent' && b.stereo === 'none') {
        cycleDoubleBondPosition(b, doubleBondPlacement(this.mol, b));
      } else this.applyBondKey(h.id, this.bondTool);
    } else if (h?.type === 'haptic') {
      return;
    } else {
      placeBond(this.mol, null, p, this.bondTool, aim);
    }
    this.commit();
  }

  /**
   * Draw tool, a click without movement (Leon 2026-12-14): on an atom or bond it selects it. A
   * click on another atom while one atom is selected bonds the two directly; a second click on
   * the selected atom adds a bond in its best free direction (the old click). A double click on
   * a bond changes it as the old click did (order 1 → 2 → 3, or the bond tool). Clicks from a
   * bond, or onto a bond, never bond anything: they only select. On a touch screen the element
   * bubble appears for a selected atom. Returns false when the click is for the old behaviour
   * (an empty spot: a new bond).
   */
  private drawTap(h: Hover, e: PointerEvent): boolean {
    const now = performance.now();
    const last = this.lastDrawTap;
    const again = !!last && now - last.time < DOUBLE_TAP_MS && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 12;
    this.lastDrawTap = null;
    const anchor = this.drawAnchor;
    this.drawAnchor = null;
    if (h?.type !== 'atom' && h?.type !== 'bond') {
      if (this.anySelected()) this.clearSelections();
      return false;
    }
    if (h.type === 'bond') {
      const b = this.mol.bonds.get(h.id)!;
      if (again && last!.bond === h.id) {
        // Double click: the bond changes as with the old click (order, stereo or the bond tool).
        this.click({ x: (this.mol.atom(b.a).x + this.mol.atom(b.b).x) / 2, y: (this.mol.atom(b.a).y + this.mol.atom(b.b).y) / 2 });
        this.selectBond(b);
        return true;
      }
      this.selectBond(b);
      this.lastDrawTap = { time: now, x: e.clientX, y: e.clientY, bond: h.id };
      this.cb.onStatus?.('Bond selected · double-click or keys 1/2/3 change it · drag from an atom to draw · Esc deselects');
      return true;
    }
    const id = h.id;
    const only = this.selection.size === 1 && anchor !== null && this.selection.has(anchor) ? anchor : null;
    if (only !== null && only !== id && this.mol.atoms.has(only)) {
      // Second atom: a direct bond between the two (an existing bond is only selected).
      const existing = this.mol.bondBetween(only, id);
      this.clearSelections();
      if (existing) {
        this.selectBond(existing);
        this.renderOverlay();
        this.emitChange();
        this.cb.onStatus?.('These atoms are bonded already · bond selected');
        return true;
      }
      applyBondTool(this.mol.addBond(only, id), this.bondTool);
      this.commit();
      this.cb.onStatus?.('Bond drawn between the two atoms');
      return true;
    }
    if (only === id) {
      // The selected atom again: a bond in its best free direction (as a click did before).
      this.clearSelections();
      placeBond(this.mol, id, this.mol.atom(id), this.bondTool, this.currentAim());
      this.commit();
      return true;
    }
    this.clearSelections();
    this.selection.add(id);
    this.drawAnchor = id;
    this.renderOverlay();
    this.emitChange();
    this.cb.onStatus?.('Atom selected · click another atom to bond them, click it again to add a bond · type an element · Esc deselects');
    if (e.pointerType !== 'mouse') this.cb.onAtomTap?.(id, e.clientX, e.clientY);
    return true;
  }

  private selectBond(b: Bond): void {
    this.clearSelections();
    this.selection.add(b.a);
    this.selection.add(b.b);
    this.renderOverlay();
    this.emitChange();
  }

  /**
   * Ring tool, while dragging (Leon 2026-12-15): from an atom further than LINK_DRAG bond
   * lengths, the ring is bonded to the atom (instead of aimed on it); from an empty spot onto an
   * atom, the ring stays at the press and is bonded to that atom. Short drags still aim the ring
   * as before (M4 on tablets: the press shows the ghost, a drag aims, the release sets it).
   */
  private ringLink(g: { start: Point; hit: PlaceHit }, p: Point): RingLink | undefined {
    if (this.placing || this.template.kind !== 'ring') return undefined;
    if (g.hit?.type === 'atom') {
      const a = this.mol.atom(g.hit.id);
      return dist(a, p) > LINK_DRAG ? { kind: 'from', atom: a.id, to: p } : undefined;
    }
    if (g.hit) return undefined;
    const h = this.hitTest(p);
    if (h?.type !== 'atom' || dist(g.start, this.mol.atom(h.id)) < ringRadius(this.template.n) + 0.5) return undefined;
    return { kind: 'to', atom: h.id, center: g.start };
  }

  private applyRingLink(mol: Molecule, link: RingLink, shift: boolean): boolean {
    const t = this.template;
    if (t.kind !== 'ring' || !mol.atoms.has(link.atom)) return false;
    const unsat = t.aromatic !== shift;
    if (link.kind === 'from') {
      placeLinkedRing(mol, t.n, unsat, link.atom, link.to, attachStep(this.zoom));
      return true;
    }
    return !!placeRingToAtom(mol, t.n, unsat, link.center, link.atom);
  }

  /** Applies a bond type; applying the same stereo/dative type again flips its direction. */
  private applyBondKey(id: number, tool: BondTool): void {
    const b = this.mol.bonds.get(id)!;
    const same =
      (tool === 'wedge' && b.stereo === 'wedge') || (tool === 'hash' && b.stereo === 'hash') || (tool === 'dative' && b.kind === 'dative');
    const sameDativeWedge = b.kind === 'dative' && (tool === 'dative' || tool === b.stereo);
    if (same || sameDativeWedge) [b.a, b.b] = [b.b, b.a];
    else if (!combineDativeWedge(b, tool)) applyBondTool(b, tool);
  }

  private setElement(id: number, el: string): void {
    const a = this.mol.atom(id);
    a.el = el;
    a.abbr = undefined;
    a.collapsed = undefined;
    a.expandedFrom = undefined;
    a.showLabel = undefined;
    // Automatic H, or none where Settings → Auto H is off for this kind of atom.
    a.hCount = newAtomHCount(el);
    if (a.isotope) a.isotope = undefined;
  }

  /**
   * "C" on a carbon: a bare skeletal vertex gets its explicit label with hydrogens (CH3,
   * CH2...), a labelled one goes back to the skeletal vertex. Returns false for other atoms.
   */
  private toggleCarbonLabel(id: number): boolean {
    const a = this.mol.atom(id);
    if (a.el !== 'C' || a.abbr || a.charge || a.isotope || a.hCount !== undefined) return false;
    if (!this.mol.bondsOf(id).length && !this.mol.hapticsOf(id).length) return false;
    // Flip what is shown; store nothing when that equals the automatic choice.
    const auto = cumulatedCarbon(this.mol, a);
    const shown = a.showLabel ?? auto;
    a.showLabel = !shown === auto ? undefined : !shown;
    return true;
  }

  /** Sets an element symbol or a group abbreviation (the atom becomes the group's attachment atom). */
  private setLabel(id: number, label: string, abbr: boolean): void {
    if (!abbr) return this.setElement(id, label);
    const group = abbreviation(label)!;
    this.setElement(id, attachmentElement(group));
    const a = this.mol.atom(id);
    a.abbr = group.label;
    a.charge = 0;
    a.partial = undefined;
  }

  /** Live redraw while erasing; the undo step is recorded once when the button is released. */
  private afterErase(): void {
    this.hover = null;
    this.render();
  }

  private deleteItem(h: NonNullable<Hover>): void {
    if (h.type === 'atom') this.mol.removeAtom(h.id);
    else if (h.type === 'bond') removeBondTidy(this.mol, h.id);
    else if (h.type === 'bracket') this.mol.brackets.delete(h.id);
    else if (h.type === 'text') this.mol.texts.delete(h.id);
    else if (h.type === 'arrow') this.mol.arrows.delete(h.id);
    else if (h.type === 'curve') this.mol.curves.delete(h.id);
    else if (h.type === 'shape') this.mol.shapes.delete(h.id);
    else if (h.type === 'fill') this.mol.ringFills.delete(h.id);
    else if (h.type === 'part') {
      const a = this.mol.atoms.get(h.id);
      if (a) a[PART_ANGLE[h.part]] = undefined;
    } else if (h.type === 'partial') {
      const a = this.mol.atoms.get(h.id);
      if (a) [a.partial, a.partialAngle] = [undefined, undefined];
    } else this.mol.removeHaptic(h.id);
    this.hover = null;
    this.commit();
  }

  // ---------------------------------------------------------------- keyboard

  /**
   * Arrow keys move the selection by a twentieth of a bond length. A single selected atom with
   * shift swings around its bond to the next angle-grid direction (the bond snaps); a larger
   * selection with shift moves ten times as far.
   */
  private nudge(dir: Point, shift: boolean): void {
    const atoms = [...this.selection].filter((id) => this.mol.atoms.has(id));
    const STEP = 0.05;
    if (shift && atoms.length === 1 && !this.textSelection.size && !this.arrowSelection.size && this.mol.neighbors(atoms[0]).length) {
      const a = this.mol.atom(atoms[0]);
      const q =
        swingOnBondGrid(this.mol, a.id, dir, this.style.snapAngle) ??
        snapToBondGrid(this.mol, a.id, { x: a.x + dir.x * STEP * 2, y: a.y + dir.y * STEP * 2 }, this.style.snapAngle);
      [a.x, a.y] = [q.x, q.y];
      this.commit();
      return;
    }
    const k = shift ? STEP * 10 : STEP;
    const [dx, dy] = [dir.x * k, dir.y * k];
    for (const id of atoms) {
      const a = this.mol.atom(id);
      a.x += dx;
      a.y += dy;
    }
    for (const id of this.bracketsOfSelection()) {
      const br = this.mol.brackets.get(id)!;
      [br.x1, br.x2, br.y1, br.y2] = [br.x1 + dx, br.x2 + dx, br.y1 + dy, br.y2 + dy];
    }
    for (const id of [...this.textSelection, ...this.numbersOf(atoms, [...this.textSelection])]) {
      const t = this.mol.texts.get(id);
      if (t) [t.x, t.y] = [t.x + dx, t.y + dy];
    }
    for (const id of this.arrowSelection) {
      const ar = this.mol.arrows.get(id);
      if (ar) moveArrow(ar, dx, dy);
    }
    for (const id of this.shapeSelection) {
      const sh = this.mol.shapes.get(id);
      if (sh) [sh.x1, sh.x2, sh.y1, sh.y2] = [sh.x1 + dx, sh.x2 + dx, sh.y1 + dy, sh.y2 + dy];
    }
    for (const id of this.curveSelection) {
      const c = this.mol.curves.get(id);
      if (c) for (const end of [c.from, c.to]) if ('x' in end) [end.x, end.y] = [end.x + dx, end.y + dy];
    }
    this.commit();
  }

  private onKey(e: KeyboardEvent): void {
    const target = e.target as HTMLElement;
    if (target.closest('input, select, textarea')) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod) {
      const k = e.key.toLowerCase();
      // Copy, cut and paste go through the browser's clipboard events (see main.ts), so the
      // structure also reaches other programs and comes in from them.
      if (k === 'c' || k === 'x' || k === 'v') return;
      if (k === 'a') this.selectAll();
      else if (k === 'g' && e.shiftKey) this.ungroup();
      else if (k === 'g') this.group();
      else if (e.key === ']' || e.key === '}') this.restack(1);
      else if (e.key === '[' || e.key === '{') this.restack(-1);
      else if (k === 'z' && !e.shiftKey) this.undo();
      else if (k === 'y' || (k === 'z' && e.shiftKey)) this.redo();
      else return;
      e.preventDefault();
      return;
    }
    if (e.altKey) return;
    if (e.key === 'Tab' && this.pointer && this.aimable(this.hover)) {
      // Tab (Shift+Tab back) turns the attachment angle like Shift + wheel.
      e.preventDefault();
      this.turnAttachment(e.shiftKey ? -1 : 1);
      return;
    }
    if (e.shiftKey && e.key.toLowerCase() === 'c') {
      e.preventDefault();
      void this.clean();
      return;
    }
    if (e.key === 'Escape') {
      // One step back per press (Leon 2026-12-15): an open menu, placing (ghost), an opened
      // group, a selection; then the default tool, Select.
      this.keys.reset();
      if (!this.menu.hidden) return this.closeMenu();
      if (this.placing || this.ghost) return this.resetPlacing();
      if (this.openGroup !== null) {
        this.openGroup = null;
        return this.clearSelection();
      }
      if (this.anySelected()) return this.clearSelection();
      if (this.tool !== 'select' && this.tool !== 'lasso') this.cb.onSelectTool?.();
      return;
    }
    if ((e.key === 'PageUp' || e.key === 'PageDown') && !e.ctrlKey && !e.metaKey && !e.altKey && this.anySelected()) {
      // Page up/down: one level forward/back; with Shift to the very front/back.
      e.preventDefault();
      const dir = e.key === 'PageUp' ? 1 : -1;
      if (e.shiftKey) this.restack(dir);
      else this.restackStep(dir);
      return;
    }
    if (e.key.startsWith('Arrow') && (this.anySelected())) {
      const dir = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } }[e.key];
      if (dir) {
        e.preventDefault();
        this.nudge(dir, e.shiftKey);
        return;
      }
    }
    const h = this.hover;
    if ((e.key === 'Delete' || e.key === 'Backspace') && (this.anySelected())) {
      for (const id of this.selection) if (this.mol.atoms.has(id)) this.mol.removeAtom(id);
      for (const id of this.textSelection) this.mol.texts.delete(id);
      for (const id of this.arrowSelection) this.mol.arrows.delete(id);
      for (const id of this.shapeSelection) this.mol.shapes.delete(id);
      for (const id of this.curveSelection) this.mol.curves.delete(id);
      this.clearSelections();
      this.hover = null;
      this.commit();
      e.preventDefault();
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (h) this.deleteItem(h);
      e.preventDefault();
      return;
    }
    if (h?.type === 'bond') {
      const b = this.mol.bonds.get(h.id)!;
      const k = e.key.toLowerCase();
      if (k === '1' || k === '2' || k === '3') {
        // A bold bond stays bold (bold double and triple bonds); other stereo marks go.
        const bold = b.stereo === 'bold' && b.kind === 'covalent';
        b.order = Number(k) as BondOrder;
        b.position = undefined;
        b.kind = 'covalent';
        b.stereo = bold ? 'bold' : 'none';
      } else if (k === 'w') this.applyBondKey(h.id, 'wedge');
      else if (k === 'h') this.applyBondKey(h.id, 'hash');
      else if (k === 'b') {
        // B toggles bold; the order is kept (bold double and triple bonds).
        if (b.stereo === 'bold') b.stereo = 'none';
        else applyBondTool(b, 'bold');
      }
      else if (k === 'y') applyBondTool(b, 'wavy');
      else if (k === 'd') this.applyBondKey(h.id, 'dative');
      else if (k === '-') applyBondTool(b, 'dashed');
      else if (k === '.') applyBondTool(b, 'dotted');
      else if (k === 'f') [b.a, b.b] = [b.b, b.a];
      else return;
      e.preventDefault();
      this.commit();
      return;
    }
    if (h?.type === 'haptic' || h?.type === 'bracket' || h?.type === 'text' || h?.type === 'arrow' || h?.type === 'curve' || h?.type === 'shape' || h?.type === 'fill') return;
    if (h?.type === 'atom' && (e.key === '.' || e.key === ':')) {
      const a = this.mol.atom(h.id);
      if (e.key === '.') {
        // Unpaired electrons: none -> radical -> diradical -> none.
        const next = ((a.radical ?? 0) + 1) % 3;
        a.radical = next === 0 ? undefined : (next as 1 | 2);
      } else {
        // Lone pairs: toggle what is visible; back at the view setting the atom follows it again.
        const byView = this.settings.lonePairs !== 'off';
        const show = !(a.lonePairs ?? byView);
        a.lonePairs = show === byView ? undefined : show;
      }
      e.preventDefault();
      this.commit();
      return;
    }
    if (h?.type === 'atom' && (e.key === '+' || e.key === '=' || e.key === '-' || e.key === '0')) {
      const a = this.mol.atom(h.id);
      a.charge = e.key === '0' ? 0 : a.charge + (e.key === '-' ? -1 : 1);
      e.preventDefault();
      this.commit();
      return;
    }
    const res = this.keys.press(e.key, performance.now());
    if (!res) return;
    e.preventDefault();
    if (res.type === 'pending') {
      const ex = this.examplesFor(res.prefix);
      this.cb.onStatus?.(`${res.prefix}… keep typing${ex ? ` (e.g. ${ex})` : ''}`);
      return;
    }
    // Only element symbols count towards the adaptive element buttons.
    const used = (replacesLast: boolean) => {
      if (!res.abbr) this.cb.onElementUsed?.(res.label, replacesLast);
    };
    if (res.upgrade && this.keyTarget !== null && this.mol.atoms.has(this.keyTarget)) {
      this.setLabel(this.keyTarget, res.label, res.abbr);
      used(this.lastKeyWasElement);
    } else if (h?.type === 'atom') {
      if (res.label !== 'C' || res.abbr || !this.toggleCarbonLabel(h.id)) this.setLabel(h.id, res.label, res.abbr);
      used(false);
      this.keyTarget = h.id;
    } else {
      // Empty space: create the atom under the cursor and keep it as the hover target.
      this.drawFrom = this.mol.peekId();
      const a = this.mol.addAtom('C', this.cursor.x, this.cursor.y);
      this.setLabel(a.id, res.label, res.abbr);
      used(false);
      this.hover = { type: 'atom', id: a.id };
      this.keyTarget = a.id;
    }
    this.lastKeyWasElement = !res.abbr;
    this.commit();
    this.cb.onStatus?.(this.describeHover());
  }

  private examplesFor(prefix: string): string {
    const p = prefix.toLowerCase();
    const elements = [...'abcdefghiklmnorstuvy'].map((c) => p.charAt(0).toUpperCase() + p.slice(1) + c).filter(isElementSymbol);
    const groups = ABBREVIATIONS.map((g) => g.label).filter((l) => l.toLowerCase().startsWith(p) && l.length > p.length);
    return [...elements, ...groups].slice(0, 4).join(', ');
  }

  // ---------------------------------------------------------------- context menu

  private onContextMenu(e: MouseEvent): void {
    e.preventDefault();
    // A touch long press opens the menu itself (some browsers also send contextmenu).
    if (!this.menu.hidden) return;
    this.openMenuAt(this.toModel(e), e.clientX, e.clientY);
  }

  private openMenuAt(p: Point, clientX: number, clientY: number): void {
    let h = this.hitTest(p);
    // The size handle of a ring fill opens the ring's menu.
    if (h?.type === 'fill') h = null;
    const ring = h ? null : this.ringAt(p);
    if (!h && !ring) return this.closeMenu();
    const wrap = this.svg.parentElement!.getBoundingClientRect();
    this.menu.style.left = `${Math.min(clientX - wrap.left + 4, wrap.width - 260)}px`;
    this.menu.style.top = `${clientY - wrap.top + 4}px`;
    this.menu.hidden = false;
    if (!h) this.ringMenu(ring!);
    else if (h.type === 'bracket') this.bracketMenu(h.id);
    else if (h.type === 'text') this.textMenu(h.id);
    else if (h.type === 'arrow') this.arrowMenu(h.id);
    else if (h.type === 'curve') this.curveMenu(h.id);
    else if (h.type === 'shape') this.shapeMenu(h.id);
    else if (h.type === 'atom' || h.type === 'partial' || h.type === 'part') this.atomMenu(h.id);
    else if (h.type === 'bond') this.bondMenu(h.id);
    else this.hapticMenu(h.id);
  }

  /** The smallest ring whose inside contains p (for the ring's context menu). */
  private ringAt(p: Point): number[] | null {
    let best: number[] | null = null;
    for (const ring of this.mol.rings()) {
      if (pointInPolygon(p, ring.map((id) => this.mol.atom(id))) && (!best || ring.length < best.length)) best = ring;
    }
    return best;
  }

  /** Buttons for the aromatic circle of a ring: as the global option, always on, always off. */
  private ringCircleRow(ring: number[]): string {
    const cur = ringCircleOverride(this.mol, ring);
    const k = cur === undefined ? 'auto' : cur ? 'on' : 'off';
    const b = (v: string, l: string, t: string) => `<button data-aro="${v}" class="${k === v ? 'active' : ''}" title="${t}">${l}</button>`;
    return `<div class="row"><span>Aromatic circle</span>${b('auto', 'auto', 'As the global "Aromatic circles" option')}${b('on', 'on', 'Always draw the circle in this ring')}${b('off', 'off', 'Always draw the double bonds in this ring')}</div>`;
  }

  private bindRingCircle(ring: number[]): void {
    this.menu.querySelectorAll<HTMLButtonElement>('[data-aro]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const v = btn.dataset.aro === 'auto' ? undefined : btn.dataset.aro === 'on';
        ring.forEach((id, i) => {
          const bond = this.mol.bondBetween(id, ring[(i + 1) % ring.length]);
          if (bond) bond.aroCircle = v;
        });
        this.commit();
        this.closeMenu();
      }),
    );
  }

  /** Menu opened inside a ring: fill colour, and for aromatic rings the circle. */
  private ringMenu(ring: number[]): void {
    const aromatic = aromaticRings(this.mol).some((r) => sameRing(r, ring));
    this.menu.innerHTML = this.ringFillRow(ring) + (aromatic ? this.ringCircleRow(ring) : '');
    this.bindRingFill(ring);
    if (aromatic) this.bindRingCircle(ring);
  }

  /** Fill row of the ring menu: on/off, colour picker, preset pastels and colours already used. */
  private ringFillRow(ring: number[]): string {
    const fill = this.mol.ringFillOf(ring);
    const used = [...this.mol.ringFills.values()].map((f) => f.color);
    const swatches = [...new Set([...RING_FILLS, ...used])];
    return `<div class="row ring-fill-row"><span>Fill</span><button data-rf-toggle class="${fill ? 'active' : ''}" title="Fill this ring">${fill ? 'on' : 'off'}</button><input type="color" data-rf-pick value="${fill?.color ?? RING_FILLS[0]}" title="Choose the fill colour"/>${swatches
      .map((c) => `<button data-rf="${c}" class="swatch${fill?.color === c ? ' active' : ''}" style="background:${c}" title="Fill colour">&nbsp;</button>`)
      .join('')}</div>`;
  }

  private bindRingFill(ring: number[]): void {
    this.menu.querySelector('[data-rf-toggle]')?.addEventListener('click', () => {
      this.mol.setRingFill(ring, this.mol.ringFillOf(ring) ? undefined : (this.lastRingFill ?? RING_FILLS[0]));
      this.commit();
      this.closeMenu();
    });
    const pick = this.menu.querySelector<HTMLInputElement>('[data-rf-pick]');
    pick?.addEventListener('input', () => {
      this.mol.setRingFill(ring, pick.value); // live preview while choosing
      this.render();
    });
    pick?.addEventListener('change', () => {
      this.lastRingFill = pick.value;
      this.mol.setRingFill(ring, pick.value);
      this.commit();
    });
    this.menu.querySelectorAll<HTMLButtonElement>('[data-rf]').forEach((btn) =>
      btn.addEventListener('click', () => {
        this.lastRingFill = btn.dataset.rf;
        this.mol.setRingFill(ring, btn.dataset.rf);
        this.commit();
        this.closeMenu();
      }),
    );
  }

  /** Menu of an η^n bond: which atoms it binds, conversion to single bonds, delete. */
  private hapticMenu(id: number): void {
    const hp = this.mol.haptics.get(id)!;
    const metal = this.mol.atom(hp.metal);
    this.menu.innerHTML =
      `<div class="row"><span>η<sup>${hp.atoms.length}</sup> bond</span><b>${metal.el} → ${hp.atoms.length} atoms</b></div>` +
      (hapticRing(this.mol, hp)
        ? `<div class="row"><span>View</span><button data-persp="0" class="${isPerspective(this.mol, hp) ? '' : 'active'}" title="Flat ring facing the metal with an edge">flat</button><button data-persp="1" class="${isPerspective(this.mol, hp) ? 'active' : ''}" title="Ring seen slightly from above, front edge bold (sandwich view)">perspective</button></div>`
        : '') +
      `<div class="row"><button data-split title="Replace by ${hp.atoms.length} single bonds from the metal (σ bonds)">Split into single bonds</button></div>` +
      `<div class="row"><button data-del>Delete η bond</button></div>`;
    for (const b of this.menu.querySelectorAll<HTMLButtonElement>('[data-persp]')) {
      b.addEventListener('click', () => {
        setPerspective(this.mol, hp, b.dataset.persp === '1');
        this.commit();
        this.hapticMenu(id);
      });
    }
    this.menu.querySelector('[data-split]')!.addEventListener('click', () => {
      this.mol.haptics.delete(id);
      for (const a of hp.atoms) this.mol.addBond(hp.metal, a);
      this.hover = null;
      this.commit();
      this.closeMenu();
    });
    this.menu.querySelector('[data-del]')!.addEventListener('click', () => {
      this.deleteItem({ type: 'haptic', id });
      this.closeMenu();
    });
  }

  closeMenu(): void {
    // A right-click menu was open: the pointer over the drawing is set afresh (see refreshCursor).
    if (!this.menu.hidden) this.refreshCursor();
    this.menu.hidden = true;
    this.menu.innerHTML = '';
    const done = this.onMenuClose;
    this.onMenuClose = null;
    done?.();
  }

  /** Formal (circled) or ionic (plain) charge, or automatic. */
  private chargeKindRow(a: Atom): string {
    const auto = chargeKind(this.mol, { ...a, chargeKind: undefined });
    const opt = (v: string, label: string, title: string) =>
      `<button data-ck="${v}" class="${(a.chargeKind ?? '') === v ? 'active' : ''}" title="${title}">${label}</button>`;
    // A charged complex ion (more than one atom, ionic charge) not yet in square brackets:
    // offer to write its charge outside the brackets, as IUPAC recommends: [Co(NH3)6]3+.
    const group = this.connected(a.id);
    const inBracket = [...this.mol.brackets.values()].some((b) => b.kind === 'square' && this.mol.atomsInBracket(b).includes(a.id));
    const offer = chargeKind(this.mol, a) === 'ionic' && group.length > 1 && !inBracket;
    return `<div class="row"><span>Charge type</span>${opt('', `auto: ${auto}`, 'Formal charge (circled) in a neutral bonded structure, ionic charge (plain) otherwise')}${opt('formal', 'formal', 'Formal charge: drawn circled (⊕ ⊖)')}${opt('ionic', 'ionic', 'Ionic charge: drawn plain (+ −)')}</div>${
      offer ? `<div class="row"><span></span><button data-ion-bracket title="Put the complex ion in square brackets with its total charge at the top right">[ ]${'<sup>±</sup>'} charge outside brackets</button></div>` : ''
    }`;
  }


  /**
   * Bonds the charge-separated / double-bond switch acts on: every such group in the selection
   * when the atom is part of a larger selection, else the atom's own group.
   */
  private chargeFormBonds(id: number): Bond[] {
    if (this.selection.size > 1 && this.selection.has(id)) return chargeFormBondsIn(this.mol, this.selection);
    return groupBonds(this.mol, id);
  }

  /** Switch between N⊕–O⊖ and N=O (sulfoxides, ylides, azides...) for the atom's group. */
  private chargeFormRow(a: Atom): string {
    const bonds = this.chargeFormBonds(a.id);
    if (!bonds.length) return '';
    const forms = new Set(bonds.map((b) => drawnForm(this.mol, b)));
    const many = this.selection.size > 1 && this.selection.has(a.id);
    // Example from the first bond, e.g. N⊕–O⊖ / N=O.
    const m = modelForm(this.mol, bonds[0])!;
    const p = this.mol.atom(m.pos).el;
    const n = this.mol.atom(m.neg).el;
    const order = bonds[0].order - (m.form === 'separated' ? 0 : 1);
    const sep = `${p}<sup>+</sup>${order === 2 ? '=' : '–'}${n}<sup>−</sup>`;
    const dbl = `${p}${order === 2 ? '≡' : '='}${n}`;
    const btn = (f: ChargeForm, label: string, title: string) =>
      `<button data-form="${f}" class="${forms.size === 1 && forms.has(f) ? 'active' : ''}" title="${title}">${label}</button>`;
    return `<div class="row"><span>${many ? 'Groups' : 'Group'}</span>${btn('separated', sep, 'Charge-separated: formal charges drawn (IUPAC: required for N, e.g. nitro groups and N-oxides)')}${btn(
      'double',
      dbl,
      'Double-bond form without charges (hypervalent notation, usual for S and P; for N only a drawing convention). The structure itself is unchanged.',
    )}</div>`;
  }

  /** Side of the symbol for the label's H: automatic or one of the four sides (any angle by dragging). */
  private hPosRow(a: Atom): string {
    if (!hydrogenPosition(this.mol, a, this.style)) return '';
    const cur = a.hAngle === undefined ? '' : String(a.hAngle);
    const btn = (v: string, label: string, title: string) => `<button data-hpos="${v}" class="${cur === v ? 'active' : ''}" title="${title}">${label}</button>`;
    return `<div class="row"><span>H side</span>${btn('', 'auto', 'Away from the bonds (default); drag the H for any other angle')}${btn('180', '←', 'H left of the symbol (HN)')}${btn('-90', '↑', 'H above the symbol')}${btn('90', '↓', 'H below the symbol')}${btn('0', '→', 'H right of the symbol (NH)')}</div>${
      a.chargeAngle !== undefined || a.isoAngle !== undefined ? '<div class="row"><span></span><button data-parts-auto title="Charge and mass number back to their automatic places">charge / mass number: auto place</button></div>' : ''
    }`;
  }

  private atomMenu(id: number): void {
    const a = this.mol.atom(id);
    this.menu.innerHTML = `
      <div class="row"><span>Label</span><input data-f="el" value="${esc(a.abbr ?? shownSymbol(a.el))}" maxlength="40" title="Element symbol, group abbreviation (OMe, Ph, Boc...) or any text (R, X, Nu...). Ar is the aryl group; argon: type ar or pick it in the periodic table. More generic groups (R¹, Hal, Nu, LG...) below the periodic table."/></div>
      <div class="row"><span>Charge</span><button data-c="-1">−</button><b data-f="charge">${a.charge > 0 ? '+' : ''}${a.charge}</b><button data-c="1">+</button></div>
      ${a.charge ? this.chargeKindRow(a) : ''}
      ${this.chargeFormRow(a)}
      <div class="row"><span>Partial</span><button data-p="δ+" class="${a.partial === 'δ+' ? 'active' : ''}">δ+</button><button data-p="δ−" class="${a.partial === 'δ−' ? 'active' : ''}">δ−</button><button data-p="">none</button>${a.partial && a.partialAngle !== undefined ? '<button data-p-auto title="Back to the freest spot around the atom">auto place</button>' : ''}</div>
      <div class="row"><span>Radical</span>${(
        [
          ['0', 'none'],
          ['1', '•'],
          ['2', '••'],
        ] as const
      )
        .map(([k, l]) => `<button data-rad="${k}" class="${String(a.radical ?? 0) === k ? 'active' : ''}">${l}</button>`)
        .join('')}</div>
      <div class="row"><span>Lone pairs</span>${(
        [
          ['auto', 'as view'],
          ['show', 'show'],
          ['hide', 'hide'],
        ] as const
      )
        .map(([k, l]) => {
          const cur = a.lonePairs === undefined ? 'auto' : a.lonePairs ? 'show' : 'hide';
          return `<button data-lp="${k}" class="${cur === k ? 'active' : ''}">${l}</button>`;
        })
        .join('')}</div>
      <div class="row"><span>Isotope</span><input data-f="iso" type="number" min="1" max="300" placeholder="natural" value="${a.isotope ?? ''}"/></div>
      ${this.hPosRow(a)}
      <div class="row"><span>H count</span><input data-f="h" type="number" min="0" max="4" placeholder="auto" value="${a.hCount ?? ''}"/>${
        this.settings.colors === 'jmol'
          ? `<button data-colh class="${a.colorH ? 'active' : ''}" title="Draw the attached H in the element colour too">coloured</button>`
          : ''
      }</div>
      ${hasLabel(this.mol, a) ? this.highlightRow(a) : ''}
      ${this.colorRow(a)}
      ${this.settings.colors === 'jmol' && !isBlack(elementColor(a.el, 'jmol')) ? `<div class="row"><span>Colored bond</span>${coloringButtons(a.colorBonds ?? this.settings.bondColoring ?? 'no', elementColor(a.el, 'jmol'), esc(a.el))}</div>` : ''}
      ${a.abbr && this.settings.colors === 'jmol' ? `<div class="row"><span>Label colours</span><button data-collab="" class="${colorsWholeLabel(a) ? '' : 'active'}" title="Only the attachment atom in its element colour">head atom</button><button data-collab="1" class="${colorsWholeLabel(a) ? 'active' : ''}" title="Every element in the label in its colour (O in CO2Et, Cl in CH2Cl)">all elements</button></div>` : ''}
      ${a.abbr && labelPartPositions(this.mol, a, this.style).length ? `<div class="row"><span>Label layout</span>${(
        [
          ['', 'as written', 'Left to right, or reversed when the bond comes from the right'],
          ['side', 'sideways', 'First part (e.g. O2 of CO2Et) anywhere round the head atom, the rest running on to the right or left. Drag the first part to turn it.'],
          ['line', 'in a line', 'Every part on a straight line away from the head atom, letters upright. Drag the first part to turn it.'],
        ] as const
      )
        .map(([k, l, t]) => {
          const cur = a.labelAngle === undefined ? '' : a.labelMode === 'line' ? 'line' : 'side';
          return `<button data-labmode="${k}" class="${cur === k ? 'active' : ''}" title="${t}">${l}</button>`;
        })
        .join('')}</div>` : ''}
      ${a.abbr ? '<div class="row"><span>Group</span><button data-expand title="Draw the group as skeletal formula again">Expand to structure</button></div>' : ''}
      ${this.selection.size > 1 && this.selection.has(a.id) ? '<div class="row"><span>Selection</span><button data-collapse title="Write the selected substituent as a text label at its attachment point (CO2Et, CH2CH2OH...)">Collapse to label</button></div>' : ''}
      <div class="row"><button data-del>Delete atom</button></div>`;
    const apply = () => {
      const el = (this.menu.querySelector('[data-f=el]') as HTMLInputElement).value.trim();
      // Case carries meaning (CO is carbon monoxide, Co cobalt): only an all-lowercase entry
      // ("cl", "co") is read as the element with that symbol.
      const norm = el === el.toLowerCase() ? el.charAt(0).toUpperCase() + el.slice(1) : el;
      const group = isElementSymbol(norm) ? undefined : findAbbreviation(el);
      // "Ar" typed is the aryl group (argon: "ar" or the periodic table).
      const generic = genericFromTyped(el);
      if (el === (a.abbr ?? shownSymbol(a.el))) {
        // unchanged
      } else if (generic) {
        this.setElement(id, generic);
      } else if (group) {
        if (group.label !== a.abbr) this.setLabel(id, group.label, true);
      } else if (isElementSymbol(norm) && (norm !== a.el || a.abbr)) {
        this.setElement(id, norm);
        this.cb.onElementUsed?.(norm, false);
      } else if (el && !isElementSymbol(norm) && (el !== a.el || a.abbr)) {
        // Any other text becomes a free label (a pseudo-atom without hydrogens).
        this.setElement(id, el);
      }
      const iso = (this.menu.querySelector('[data-f=iso]') as HTMLInputElement).value;
      a.isotope = iso ? Number(iso) : undefined;
      const hc = (this.menu.querySelector('[data-f=h]') as HTMLInputElement).value;
      a.hCount = hc === '' ? undefined : Number(hc);
      this.commit();
    };
    this.menu.querySelectorAll<HTMLButtonElement>('[data-collab]').forEach((btn) =>
      btn.addEventListener('click', () => {
        a.colorLabel = !!btn.dataset.collab;
        this.commit();
        this.atomMenu(id);
      }),
    );
    this.menu.querySelectorAll<HTMLButtonElement>('[data-labmode]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const k = btn.dataset.labmode;
        if (!k) [a.labelAngle, a.labelMode] = [undefined, undefined];
        else {
          // Start from where the label is written now: to the right, or to the left when reversed.
          if (a.labelAngle === undefined) {
            const q = labelPartPositions(this.mol, a, this.style)[0];
            a.labelAngle = q && q.x < a.x ? 180 : 0;
          }
          a.labelMode = k === 'line' ? 'line' : undefined;
        }
        this.commit();
        this.atomMenu(id);
      }),
    );
    this.menu.querySelector('[data-expand]')?.addEventListener('click', () => {
      this.closeMenu();
      void this.expandGroup(id);
    });
    this.menu.querySelector('[data-collapse]')?.addEventListener('click', () => {
      this.closeMenu();
      void this.collapseSelection();
    });
    this.menu.querySelector('[data-parts-auto]')?.addEventListener('click', () => {
      [a.chargeAngle, a.isoAngle] = [undefined, undefined];
      this.commit();
      this.atomMenu(id);
    });
    this.menu.querySelectorAll<HTMLButtonElement>('[data-hpos]').forEach((btn) =>
      btn.addEventListener('click', () => {
        a.hAngle = btn.dataset.hpos ? Number(btn.dataset.hpos) : undefined;
        this.commit();
        this.atomMenu(id);
      }),
    );
    this.menu.querySelectorAll<HTMLButtonElement>('[data-form]').forEach((btn) =>
      btn.addEventListener('click', () => {
        setForm(this.mol, this.chargeFormBonds(id), btn.dataset.form as ChargeForm);
        this.commit();
        this.atomMenu(id);
      }),
    );
    this.menu.querySelectorAll<HTMLButtonElement>('[data-rad]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const n = Number(btn.dataset.rad);
        a.radical = n === 1 || n === 2 ? n : undefined;
        this.commit();
        this.closeMenu();
      }),
    );
    this.menu.querySelectorAll<HTMLButtonElement>('[data-lp]').forEach((btn) =>
      btn.addEventListener('click', () => {
        a.lonePairs = btn.dataset.lp === 'auto' ? undefined : btn.dataset.lp === 'show';
        this.commit();
        this.closeMenu();
      }),
    );
    const own = this.menu.querySelector<HTMLInputElement>('[data-own-color]');
    own?.addEventListener('input', () => {
      this.setOwnColor(a, own.value);
      this.render();
    });
    own?.addEventListener('change', () => {
      this.setOwnColor(a, own.value);
      this.commit();
    });
    this.menu.querySelector('[data-own-color-off]')?.addEventListener('click', () => {
      this.setOwnColor(a, undefined);
      this.commit();
      this.closeMenu();
    });
    this.menu.querySelector('[data-hl-toggle]')?.addEventListener('click', () => {
      a.highlight = a.highlight ? undefined : defaultHighlight(a.el);
      this.commit();
      this.closeMenu();
    });
    this.menu.querySelectorAll<HTMLButtonElement>('[data-hl-part]').forEach((btn) =>
      btn.addEventListener('click', () => {
        a.highlightPart = btn.dataset.hlPart === 'head' ? 'head' : undefined;
        this.commit();
        this.atomMenu(a.id);
      }),
    );
    const pick = this.menu.querySelector<HTMLInputElement>('[data-hl-pick]');
    pick?.addEventListener('input', () => {
      a.highlight = pick.value; // live preview while choosing
      this.render();
    });
    pick?.addEventListener('change', () => {
      a.highlight = pick.value;
      this.commit();
    });
    this.menu.querySelectorAll<HTMLButtonElement>('[data-hl]').forEach((btn) =>
      btn.addEventListener('click', () => {
        a.highlight = btn.dataset.hl;
        this.commit();
        this.closeMenu();
      }),
    );
    this.menu.querySelector('[data-p-auto]')?.addEventListener('click', () => {
      a.partialAngle = undefined;
      this.commit();
      this.closeMenu();
    });
    this.menu.querySelector('[data-colh]')?.addEventListener('click', () => {
      a.colorH = a.colorH ? undefined : true;
      this.commit();
      this.closeMenu();
    });
    this.menu.querySelectorAll<HTMLButtonElement>('[data-col]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const v = btn.dataset.col as BondColoring;
        a.colorBonds = v === (this.settings.bondColoring ?? 'no') ? undefined : v;
        this.commit();
        this.closeMenu();
      }),
    );
    this.menu.querySelectorAll<HTMLInputElement>('input[data-f]').forEach((inp) => {
      inp.addEventListener('change', apply);
      inp.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
          apply();
          this.closeMenu();
        }
      });
    });
    this.menu.querySelectorAll<HTMLButtonElement>('[data-c]').forEach((btn) =>
      btn.addEventListener('click', () => {
        a.charge += Number(btn.dataset.c);
        this.commit();
        this.atomMenu(id);
      }),
    );
    this.menu.querySelector('[data-ion-bracket]')?.addEventListener('click', () => {
      const rect = this.enclosing(this.connected(id));
      if (rect) this.mol.addBracket('square', ...rect);
      this.commit();
      this.closeMenu();
    });
    this.menu.querySelectorAll<HTMLButtonElement>('[data-ck]').forEach((btn) =>
      btn.addEventListener('click', () => {
        a.chargeKind = (btn.dataset.ck || undefined) as Atom['chargeKind'];
        this.commit();
        this.atomMenu(id);
      }),
    );
    this.menu.querySelectorAll<HTMLButtonElement>('[data-p]').forEach((btn) =>
      btn.addEventListener('click', () => {
        a.partial = (btn.dataset.p || undefined) as Atom['partial'];
        this.commit();
        this.closeMenu();
      }),
    );
    this.menu.querySelector('[data-del]')!.addEventListener('click', () => {
      this.deleteItem({ type: 'atom', id });
      this.closeMenu();
    });
  }

  private bondMenu(id: number): void {
    const bd = this.mol.bonds.get(id)!;
    const bondRing =
      aromaticRings(this.mol)
        .filter((r) => r.some((x, i) => (x === bd.a && r[(i + 1) % r.length] === bd.b) || (x === bd.b && r[(i + 1) % r.length] === bd.a)))
        .sort((x, y) => x.length - y.length)[0] ?? null;
    const items: [string, string][] = [
      ['single', 'Single'],
      ['double', 'Double'],
      ['triple', 'Triple'],
      ['wedge', 'Wedge'],
      ['hash', 'Hashed wedge'],
      ['wavy', 'Wavy (unknown configuration)'],
      ['bold', 'Bold'],
      ['dative', 'Dative (donor → acceptor)'],
      ['dashed', 'Dashed'],
      ['dotted', 'Dotted'],
    ];
    // The same pictograms as the bond buttons of the tool bar; the current type is marked.
    const current: BondTool =
      bd.kind !== 'covalent' ? (bd.kind as BondTool) : bd.stereo === 'wedge' || bd.stereo === 'hash' || bd.stereo === 'wavy' || bd.stereo === 'bold' ? bd.stereo : bd.order === 3 ? 'triple' : bd.order === 2 ? 'double' : 'single';
    const icon = (k: string, l: string) => document.querySelector(`[data-bond="${k}"]`)?.innerHTML ?? esc(l);
    const own = this.bondOwnColorControls(bd);
    this.menu.innerHTML =
      `<div class="bond-menu"><div class="bond-menu-main">` +
      `<div class="grid bond-menu-grid">${items.map(([k, l]) => `<button data-b="${k}" title="${esc(l)}" aria-label="${esc(l)}" class="${k === current ? 'active' : ''}">${icon(k, l)}</button>`).join('')}</div>` +
      `<div class="row"><button data-flip class="icon-only" title="Flip direction" aria-label="Flip direction">${FLIP_ICON}</button><button data-del class="icon-only" title="Delete bond" aria-label="Delete bond">${DELETE_BOND_ICON}</button>${own.button}</div>${own.submenu}</div>` +
      // Colours to the right of the bond buttons. Both ends black (e.g. C–C): every colour option
      // would look the same, so no colour column (the menu is narrower then), unless the bond has
      // a colour of its own (the column then resets it).
      ((bd.color || (this.settings.colors === 'jmol' && !(isBlack(elementColor(this.mol.atom(bd.a).el, 'jmol')) && isBlack(elementColor(this.mol.atom(bd.b).el, 'jmol')))))
        ? `<div class="bond-menu-colours"><span>Colours</span><div class="grid">${this.bondColorButtons(bd)}</div></div>`
        : '') +
      `</div>` +
      this.bondHighlightRow(bd) +
      // Where bonds cross: which one lies on top (the other gets a gap); 'behind' is a hidden edge, dashed.
      `<div class="row bond-depth"><span>Crossing</span>${(
        [
          ['front', 'in front', 'Lies on top where bonds cross; the other bond gets a gap'],
          ['', 'auto', 'The bond drawn later lies on top'],
          ['back', 'behind', 'Hidden edge: lies below where bonds cross and is drawn dashed'],
        ] as const
      )
        .map(([k, l, t]) => `<button data-depth="${k}" class="${(bd.depth ?? '') === k ? 'active' : ''}" title="${t}">${l}</button>`)
        .join('')}</div>` +
      (bondRing ? this.ringCircleRow(bondRing) : '');
    if (bondRing) this.bindRingCircle(bondRing);
    this.menu.querySelectorAll<HTMLButtonElement>('[data-b]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const b = this.mol.bonds.get(id)!;
        const t = btn.dataset.b as BondTool;
        // Wedge/hash on a dative bond (or dative on a wedge): wedge-shaped dative bond.
        if (!combineDativeWedge(b, t)) applyBondTool(b, t);
        this.commit();
        this.closeMenu();
      }),
    );
    this.menu.querySelector('[data-bhl-toggle]')?.addEventListener('click', () => {
      bd.highlight = bd.highlight ? undefined : BOND_HIGHLIGHT;
      this.commit();
      this.closeMenu();
    });
    const hlPick = this.menu.querySelector<HTMLInputElement>('[data-bhl-pick]');
    hlPick?.addEventListener('input', () => {
      bd.highlight = hlPick.value; // live preview while choosing
      this.render();
    });
    hlPick?.addEventListener('change', () => {
      bd.highlight = hlPick.value;
      this.commit();
    });
    this.menu.querySelectorAll<HTMLButtonElement>('[data-bhl]').forEach((btn) =>
      btn.addEventListener('click', () => {
        bd.highlight = btn.dataset.bhl;
        this.commit();
        this.closeMenu();
      }),
    );
    // Colour of its own: colour wheel (picker), colours already used for bonds, reset.
    const sub = this.menu.querySelector<HTMLElement>('.bond-color-sub');
    const subBtn = this.menu.querySelector<HTMLButtonElement>('[data-bond-color-menu]');
    subBtn?.addEventListener('click', () => {
      sub!.hidden = !sub!.hidden;
      subBtn.setAttribute('aria-expanded', String(!sub!.hidden));
    });
    const picker = this.menu.querySelector<HTMLInputElement>('[data-bond-color]');
    picker?.addEventListener('input', () => {
      this.mol.bonds.get(id)!.color = picker.value; // live preview while choosing
      this.render();
    });
    picker?.addEventListener('change', () => {
      this.mol.bonds.get(id)!.color = picker.value;
      this.commit();
    });
    this.menu.querySelectorAll<HTMLButtonElement>('[data-bond-swatch]').forEach((btn) =>
      btn.addEventListener('click', () => {
        this.mol.bonds.get(id)!.color = btn.dataset.bondSwatch;
        this.commit();
        this.closeMenu();
      }),
    );
    this.menu.querySelectorAll<HTMLButtonElement>('[data-col]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const b = this.mol.bonds.get(id)!;
        b.color = undefined; // a colour setting replaces a colour of its own
        b.colored = btn.dataset.col === 'auto' ? undefined : (btn.dataset.col as BondColoring);
        b.colorFrom = btn.dataset.from ? Number(btn.dataset.from) : undefined;
        this.commit();
        this.closeMenu();
      }),
    );
    this.menu.querySelectorAll<HTMLButtonElement>('[data-depth]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const b = this.mol.bonds.get(id)!;
        b.depth = (btn.dataset.depth || undefined) as 'front' | 'back' | undefined;
        this.commit();
        this.closeMenu();
      }),
    );
    this.menu.querySelector('[data-flip]')!.addEventListener('click', () => {
      const b = this.mol.bonds.get(id)!;
      [b.a, b.b] = [b.b, b.a];
      this.commit();
      this.closeMenu();
    });
    this.menu.querySelector('[data-del]')!.addEventListener('click', () => {
      this.deleteItem({ type: 'bond', id });
      this.closeMenu();
    });
  }
}

/** Even-odd rule: whether q lies inside the closed polygon pts. */
export function pointInPolygon(q: Point, pts: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [a, b] = [pts[i], pts[j]];
    if (a.y > q.y !== b.y > q.y && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/**
 * The chemical unit of an atom or bond (double click): the smallest ring holding the bond (or
 * atom); otherwise the chain it belongs to, up to the rings and metal atoms it is attached to.
 * A metal atom alone is its own unit.
 */
export function chemicalUnit(mol: Molecule, h: { type: 'atom' | 'bond'; id: number }): number[] {
  const rings = mol.rings().sort((x, y) => x.length - y.length);
  const inRing = new Set(rings.flat());
  const stop = (id: number) => inRing.has(id) || isMetal(mol.atom(id).el);
  const chain = (start: number[]) => {
    const seeds = start.filter((id) => !stop(id));
    const seen = new Set(seeds);
    const stack = [...seeds];
    while (stack.length) {
      const cur = stack.pop()!;
      for (const n of mol.neighbors(cur)) {
        if (seen.has(n.id) || stop(n.id)) continue;
        seen.add(n.id);
        stack.push(n.id);
      }
    }
    return [...new Set([...seen, ...start])];
  };
  if (h.type === 'bond') {
    const b = mol.bonds.get(h.id)!;
    const ring = rings.find((r) => r.some((x, i) => (x === b.a && r[(i + 1) % r.length] === b.b) || (x === b.b && r[(i + 1) % r.length] === b.a)));
    return ring ?? chain([b.a, b.b]);
  }
  const ring = rings.find((r) => r.includes(h.id));
  if (ring) return ring;
  if (isMetal(mol.atom(h.id).el)) return [h.id];
  return chain([h.id]);
}
