import { components, relieveCrowding } from '../model/layout';
import { applyCollapse, expandLabel, planCollapse } from '../chem/collapse';
import { analyse, cleanStructure, isRDKitLoaded, loadRDKit } from '../chem/rdkit';
import { parseCsz, serializeCsz } from '../io/csz';
import { formula, formulaMarkup, implicitHydrogens, newAtomHCount, valenceMessage, valenceProblems } from '../model/chemistry';
import { setCustomElementColors } from '../model/elements';
import { Molecule, copyArrow, ringFillHandle, bracketDistance, dist, distToSegment, type ArrowKind, type CurvedArrow, type ShapeKind, type Atom, type BracketKind, type Point, type TextBox } from '../model/molecule';
import { PART_ANGLE, labelPartPositions, type LabelPart, bounds, partialPosition, renderBodyParts, RenderCache, textBoxExtent, type RenderOptions } from '../render/render';
import { KeyedLayer } from './keyed-layer';
import { normalizeStyle, styleById, type DrawingStyle } from '../render/style';
import { arrowPartAt, arrowPointAt } from '../render/arrows';
import { renumber } from './numbers';
import { shapePartAt } from '../render/shapes';
import type { ArrowStyle } from './arrow-panel';
import { curvePartAt } from '../render/curves';
import { makeDraggable } from './draggable';
import { ElementKeys } from './keys';
import { nearestAtom, nearestBond, setDrawingGeometry, setSnapScale, type BondTool } from './sketch';
import { type LabelField, type Tool, type Template, type Hover, type Gesture, type ViewSettings, type EditorCallbacks, PX_PER_BOND, HISTORY_LIMIT, SVG_NS } from './editor-shared';
import * as editorOverlay from './editor-overlay';
import * as editorArrange from './editor-arrange';
import * as editorPointer from './editor-pointer';
import * as editorObjectMenus from './editor-object-menus';
import * as editorGestures from './editor-gestures';
import * as editorSelection from './editor-selection';
import * as editorPlacing from './editor-placing';
import * as editorKeyboard from './editor-keyboard';
import * as editorAtomMenus from './editor-atom-menus';

export { LABEL_FIELDS, HISTORY_LIMIT, pointInPolygon, chemicalUnit } from './editor-shared';
export type { LabelField, Tool, Template, ViewSettings, EditorCallbacks } from './editor-shared';

/** The app's own clipboard (CSZ JSON), shared by all editors on the page. */
let clipboard: { csz: string; pastes: number } | null = null;

/**
 * The drawing editor. Its methods are spread over the editor-*.ts modules (see the end of this
 * file); fields those modules use are therefore not `private`, but they are still internal:
 * the app (main.ts) uses only the public methods and settings.
 */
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
  lastRingFill?: string;
  /** The ring fill under the pointer: its size handle is shown. */
  fillNear: number | null = null;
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
  placing: { part: Molecule; key: string } | null = null;
  /** Attachment angle (radians) added to the automatic choice, and a fused ring on the other side of its bond (Shift + wheel, Tab); reset when the pointer moves to another atom or bond. */
  attachAngle = 0;
  attachFlip = false;
  attachKey = '';
  /** The wheel turned the angle while Shift was held: a click then is a plain click (not the other ring type). */
  shiftTurned = false;
  /** Faint preview of what a click would add: a copy of the drawing and its new atoms and bonds. */
  ghost: { mol: Molecule; firstNew: number } | null = null;
  /** Ghost preview on/off (Settings). */
  ghostPreview = true;
  /** After a pen was used, fingers only move and zoom the drawing (the pen draws). */
  penFingersPan = true;
  penDown = false;
  penUsed = false;
  /** Touches ignored as a resting hand (while the pen is down, or a large contact area). */
  ignoredPointers = new Set<number>();
  /** Wheel distance collected towards the next 30° step (trackpads send many small steps). */
  wheelTurn = 0;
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
  hover: Hover = null;
  cursor: Point = { x: 0, y: 0 };
  keys = new ElementKeys();
  /** Atom that received the last element key (target of a two-letter upgrade). */
  keyTarget: number | null = null;
  /** Whether the last key press applied an element (not a group), for the element usage stats. */
  lastKeyWasElement = false;
  view = { ox: -6, oy: -5, s: PX_PER_BOND };
  /** Bond length the view scale was set for: a new bond length rescales the view, so text keeps its size on screen. */
  private viewBl = 0;
  gesture: Gesture | null = null;
  /** Touch points currently on the canvas (screen coordinates), for two-finger pan and zoom. */
  touches = new Map<number, { x: number; y: number }>();
  /** Press and hold on the selection: after ROTATE_HOLD_MS without moving, rotation starts. */
  rotateHold: { timer: number; start: { x: number; y: number } } | null = null;
  wheelEl: HTMLDivElement;
  longPress: { start: { x: number; y: number }; timer: number } | null = null;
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
  onMenuClose: (() => void) | null = null;
  /** Last press with the select/lasso tool, to recognise a double click or double tap. */
  lastSelectTap: { time: number; x: number; y: number; count: number } | null = null;
  /** Draw tool: the atom selected by a click (for the next one). */
  drawAnchor: number | null = null;
  /** First atom id of the gesture or key press under way: atoms from it on are newly drawn. */
  drawFrom: number | null = null;
  /** The ring tool's hint for a linking drag was shown in this gesture. */
  linkHinted = false;
  /** Mouse position over the drawing (model units), for keyboard paste. */
  pointer: Point | null = null;
  preview: { mol: Molecule; bonds: number[] } | null = null;
  badge: HTMLDivElement;
  private atomCip = new Map<number, string>();
  private bondCip = new Map<number, string>();
  private smiles = '';
  private inchi = '';
  private inchiKey = '';
  private note = '';
  private analysisTimer: number | undefined;
  private analysisSeq = 0;
  private bodyLayer: SVGGElement;
  /** The drawing in bodyLayer, updated piece by piece. */
  private body: KeyedLayer;
  /** What each structure drew last time (reused while it does not change). */
  private renderCache = new RenderCache();
  overlayLayer: SVGGElement;
  underLayer: SVGGElement;

  constructor(
    readonly svg: SVGSVGElement,
    readonly menu: HTMLElement,
    readonly cb: EditorCallbacks = {},
  ) {
    this.underLayer = this.layer();
    this.bodyLayer = this.layer();
    this.body = new KeyedLayer(this.bodyLayer);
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
    window.addEventListener('resize', () => this.renderView());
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

  /**
   * Adds a molecule (with all its properties) to the right of the current drawing, texts, arrows
   * and shapes included; its top is level with the top of the drawn structures.
   */
  insert(other: Molecule): void {
    const { atoms, texts, arrows, shapes } = this.mol;
    if (!atoms.size && !texts.size && !arrows.size && !shapes.size) return this.setMolecule(other);
    const boxes = [
      ...[...atoms.values()].map((a) => ({ x2: a.x, y1: a.y })),
      ...[...texts.values()].map((t) => this.textExtent(t)),
      ...[...arrows.values(), ...shapes.values()].map((o) => ({ x2: Math.max(o.x1, o.x2), y1: Math.min(o.y1, o.y2) })),
    ];
    const right = Math.max(...boxes.map((b) => b.x2));
    const top = Math.min(...(atoms.size ? [...atoms.values()].map((a) => a.y) : boxes.map((b) => b.y1)));
    const added = [...other.atoms.values()];
    this.mol.merge(other, right + 2 - Math.min(...added.map((a) => a.x)), top - Math.min(...added.map((a) => a.y)));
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
  fine(): number {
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

  /** Draws the drawing again: the structures that changed (see RenderCache), then the marks over it. */
  render(): void {
    this.setView();
    this.body.update(
      renderBodyParts(this.mol, this.renderOptions(), this.renderCache),
    );
    this.renderOverlay();
  }

  /** Options the drawing is rendered with in the editor. */
  renderOptions(): RenderOptions {
    return {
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
    };
  }

  /**
   * After the view alone changed (panning, zooming): the visible area and the marks over the
   * drawing, which stays as it is.
   */
  renderView(): void {
    this.setView();
    this.renderOverlay();
  }

  /** What render() and renderView() both do first: the visible area (viewBox) for the view. */
  private setView(): void {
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
  }

  /** Boxes of the group whose Arrange button is under the pointer (model units). */
  groupPreview: { x1: number; y1: number; x2: number; y2: number }[] = [];

  /** Atoms and bonds a panel points at (an analysis row under the pointer); drawn over the drawing. */
  panelMarks: { atoms: number[]; bonds: number[] } | null = null;

  /** Bonds marked as cleavage sites (HRMS fragments); drawn as a red cut across the bond. */
  cutMarks = new Set<number>();

  /**
   * While set, a click on a bond calls it instead of drawing (the fragment window marks
   * cleavage sites this way); other clicks do nothing.
   */
  bondPicker: ((bondId: number) => void) | null = null;

  /** Marks atoms and bonds for a panel (null clears); does not change the drawing or the selection. */
  setPanelMarks(marks: { atoms: Iterable<number>; bonds?: Iterable<number> } | null): void {
    this.panelMarks = marks ? { atoms: [...marks.atoms], bonds: [...(marks.bonds ?? [])] } : null;
    this.renderOverlay();
  }

  /**
   * The separate structures of the drawing (connected pieces, η bonds included), each with its
   * atom ids, its bond ids and a copy of it. Single atoms (counter-ions, free labels) are left out.
   */
  structurePieces(): { atoms: number[]; bonds: number[]; mol: Molecule }[] {
    return components(this.mol, this.mol.atoms.keys())
      .filter((ids) => ids.length > 1)
      .map((ids) => {
        const keep = new Set(ids);
        const bonds = [...this.mol.bonds.values()].filter((b) => keep.has(b.a) && keep.has(b.b)).map((b) => b.id);
        const mol = this.mol.subset(ids);
        mol.brackets.clear();
        return { atoms: ids, bonds, mol };
      });
  }

  emitChange(): void {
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
    this.mol.indexed(() => this.emitInfo());
  }

  private emitInfo(): void {
    const target = this.selectedPart()?.fragment ?? this.mol;
    const f = target.indexed(() => formula(target));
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

  toModel(e: { clientX: number; clientY: number }): Point {
    const r = this.svg.getBoundingClientRect();
    return { x: this.view.ox + (e.clientX - r.left) / this.view.s, y: this.view.oy + (e.clientY - r.top) / this.view.s };
  }

  /**
   * Where a movable label part (H, charge, mass number, first unit of a group label) would sit
   * for every angle round its atom: the guide drawn while it is hovered or dragged.
   */
  partPath(a: Atom, part: LabelPart): Point[] {
    const out: Point[] = [];
    for (let deg = -180; deg < 180; deg += 4) {
      const probe = { ...a, [PART_ANGLE[part]]: deg };
      const q = labelPartPositions(this.mol, probe, this.style).find((x) => x.part === part);
      if (q) out.push(q);
    }
    return out;
  }

  /** Position of an atom's partial charge, as drawn. */
  partialAt(a: Atom): Point {
    return partialPosition(this.mol, a, this.style, !!(this.settings.showCip && this.atomCip?.get(a.id)));
  }

  /** What lies under the pointer (runs on every move: with the bond index). */
  hitTest(p: Point): Hover {
    return this.mol.indexed(() => this.findHit(p));
  }

  private findHit(p: Point): Hover {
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

  /** Extent of a text box in model units. */
  textExtent(t: TextBox): { x1: number; y1: number; x2: number; y2: number } {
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
    } else if ([...this.mol.atoms.keys()].every((id) => this.selection.has(id))) {
      // Everything selected (selectedPart() treats that as no selection): still the selection.
      scope = 'selection';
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

  /**
   * The group opened by a double click on one of its members (Leon 2026-12-14): its members are
   * then selected one by one; a click outside it closes it again. null = no group open.
   */
  openGroup: number | null = null;

  /** True while a template is being placed. */
  get placingTemplate(): string | null {
    return this.placing?.key ?? null;
  }
}

/**
 * The editor's methods live in several modules (editor-*.ts), added to the class here: each
 * module holds plain functions that take the editor as `this`.
 */
type EditorMethods = typeof editorOverlay & typeof editorArrange & typeof editorPointer & typeof editorObjectMenus & typeof editorGestures & typeof editorSelection & typeof editorPlacing & typeof editorKeyboard & typeof editorAtomMenus;
export interface Editor extends EditorMethods {}
Object.assign(Editor.prototype, editorOverlay, editorArrange, editorPointer, editorObjectMenus, editorGestures, editorSelection, editorPlacing, editorKeyboard, editorAtomMenus);
