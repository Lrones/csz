import { N_, t } from './i18n/i18n';
/**
 * Every keyboard and mouse shortcut of the editor, in one place. The "Hotkeys" tab is generated
 * from this list, so it stays complete when shortcuts change (and can be localised later).
 */
export interface Hotkey {
  keys: string[];
  action: string;
}

export interface HotkeyGroup {
  title: string;
  items: Hotkey[];
}

export const HOTKEYS: HotkeyGroup[] = [
  {
    title: N_('Hover over an atom (or empty space)'),
    items: [
      { keys: ['C', 'N', 'O', 'S', '…'], action: N_('Set element (on empty space: new atom)') },
      { keys: ['C', 'l'], action: N_('Two quick keys for two-letter symbols: Cl, Br, Fe, Pt, Zn…') },
      { keys: ['O', 'M', 'e'], action: N_('Type a group abbreviation quickly: Me, Et, iPr, tBu, Ph, Bn, Ac, OMe, CO2Me, CF3, Boc, Ts, TMS, TBS…') },
      { keys: ['+'], action: N_('Charge +1') },
      { keys: ['-'], action: N_('Charge −1') },
      { keys: ['0'], action: N_('Remove charge') },
      { keys: ['.'], action: N_('Unpaired electrons: radical → diradical → none') },
      { keys: [':'], action: N_('Show or hide the lone pairs of this atom') },
      { keys: ['Del'], action: N_('Delete atom') },
      { keys: ['Right-click'], action: N_('Atom menu: element or group label, charge, radical, lone pairs, δ+/δ−, isotope, H count') },
    ],
  },
  {
    title: N_('Scheme arrows'),
    items: [
      { keys: ['Drag'], action: N_('With an arrow tool (Scheme): draw an arrow, snapping to the angle grid; Shift: any angle') },
      { keys: ['Click'], action: N_('With an arrow tool: standard arrow of 2.5 bond lengths') },
      { keys: ['Drag end'], action: N_('Change length and direction of an arrow (Shift: any angle)') },
      { keys: ['Double-click'], action: N_('Arrow menu: kind, conditions above and below (they make the arrow longer when needed)') },
      { keys: ['Del'], action: N_('Delete the arrow under the pointer') },
      { keys: ['Drag'], action: N_('With a curved arrow (Scheme): from the electrons (atom with lone pair, or bond) to where they go (atom or bond); the arrow stays attached') },
      { keys: ['Drag curve'], action: N_('Bend a curved arrow, or pull it to the other side; drag its ends onto other atoms or bonds') },
      { keys: ['1, 2'], action: N_('Scheme button: bold compound numbers under the selected (or all) structures, renumbered in reading order') },
      { keys: ['Arrange'], action: N_('Scheme button: line up structures, arrows and + signs of each row with even gaps') },
    ],
  },
  {
    title: N_('Hover over a bond'),
    items: [
      { keys: ['1'], action: N_('Single bond') },
      { keys: ['2'], action: N_('Double bond') },
      { keys: ['3'], action: N_('Triple bond') },
      { keys: ['W'], action: N_('Wedge (again: flip direction)') },
      { keys: ['H'], action: N_('Hashed wedge (again: flip direction)') },
      { keys: ['Y'], action: N_('Wavy bond (unknown configuration)') },
      { keys: ['B'], action: N_('Bold bond') },
      { keys: ['D'], action: N_('Dative bond (again: flip direction)') },
      { keys: ['-'], action: N_('Dashed bond (hydrogen bond, partial bond)') },
      { keys: ['.'], action: N_('Dotted bond') },
      { keys: ['F'], action: N_('Flip direction') },
      { keys: ['Del'], action: N_('Delete bond (or η bond)') },
      { keys: ['Right-click'], action: N_('Bond menu') },
    ],
  },
  {
    title: N_('Drawing (Draw tool)'),
    items: [
      { keys: ['Short drag'], action: N_('One bond in the drawn direction (gentle snapping)') },
      { keys: ['Drag ≈ 2 bonds'], action: N_('Two bonds in a straight line (180°)') },
      { keys: ['Drag ≥ 3 bonds'], action: N_('Zigzag carbon chain of matching length') },
      { keys: ['Sketch zigzag'], action: N_('Chain with 120° angles') },
      { keys: ['Sketch closed shape'], action: N_('Ring (fused when drawn on a bond)') },
      { keys: ['Sketch over bond'], action: N_('Raise bond order') },
      { keys: ['Circle in ring'], action: N_('Aromatic ring') },
      { keys: ['3', '…', '9'], action: N_('Hover the Ring tool: ring size (1 0 … 1 2 for larger rings; mouse wheel steps it)') },
      { keys: ['Shift', 'Click'], action: N_('Ring tool: place the other type (saturated ↔ unsaturated) than the one chosen in its pop-up') },
      { keys: ['Metal → ring'], action: N_('η bond') },
      { keys: ['Right-click η bond'], action: N_('Ring view: flat or perspective (sandwich, front edge bold)') },
      { keys: ['Shift', 'Wheel'], action: N_('Turn where a ring, bond or template goes: 30° steps, finer when zoomed in (15° from 150 %, 5° from 300 %); places where nothing new would be drawn are skipped; on a bond: the ring\'s side. The faint preview shows it') },
      { keys: ['Tab'], action: N_('Same as Shift + wheel (Shift+Tab turns back)') },
      { keys: ['Drag'], action: N_('Ring tool or template: a short drag aims it (towards the pointer, 30° steps), release to place') },
      { keys: ['Ring tool', 'Drag from atom'], action: N_('Further than about a bond length: a new ring bonded to the atom, in the drag direction') },
      { keys: ['Ring tool', 'Drag onto atom'], action: N_('From an empty spot: the ring where the drag started, bonded to the atom where it ends') },
      { keys: ['Template', 'Click'], action: N_('A template follows the pointer; click places it (press its button again: next to the drawing)') },
      { keys: ['Click atom'], action: N_('Select it; click another atom: bond between the two; click it again: new bond in the free direction') },
      { keys: ['Click bond'], action: N_('Change it with the bond tool: cycle single → double → triple (stereo tool: set / flip a wedge or hash; bold tool: bold, again: next order)') },
      { keys: ['Double tool', 'Click double bond'], action: N_('Second line: one side → centred → other side') },
      { keys: ['B', 'on a double / triple bond'], action: N_('Bold double or triple bond (B again: normal)') },
    ],
  },
  {
    title: N_('Tablet (finger and pen)'),
    items: [
      { keys: ['Tap atom'], action: N_('Choose its element (or + bond) in a small bubble') },
      { keys: ['Long press'], action: N_('Same as right-click: menu of the atom, bond, ring, arrow…') },
      { keys: ['Pen'], action: N_('Draws (freehand chains and rings); a resting hand is ignored') },
      { keys: ['Finger'], action: N_('After a pen was used: moves the drawing (Settings: Pen draws, fingers move)') },
      { keys: ['Two fingers'], action: N_('Move and zoom') },
    ],
  },
  {
    title: N_('Selection (Select / Lasso tool)'),
    items: [
      { keys: ['Drag'], action: N_('Rectangle or lasso around atoms; Shift adds to the selection') },
      { keys: ['Drag selection'], action: N_('Move the selected atoms') },
      { keys: ['Shift', 'Drag atom'], action: N_('Move a single atom: its bond snaps to the angle grid (15°)') },
      { keys: ['←', '↑', '→', '↓'], action: N_('Move the selection a little; Shift: 10× as far') },
      { keys: ['Shift', '←', '↑', '→', '↓'], action: N_('Single selected atom: swing its bond to the next angle-grid direction') },
      { keys: ['Hold', 'Drag'], action: N_('Hold still on a selected atom or bond: rotate about it (inner ring snaps to 15°, outside free, wheel ±1°)') },
      { keys: ['Hold', 'Shift', 'Drag'], action: N_('While rotating, hold Shift: pseudo-3D rotation about an axis in the plane, across the drag (15° steps; wedges and hashes swap when the back turns to the front)') },
      { keys: ['Ctrl', 'A'], action: N_('Select all') },
      { keys: ['Drag corner'], action: N_('Scale the selection with the small square at its corner (5 % steps, Shift: free); also Arrange → Scale; Arrange → Journal size sets structures back to the style bond length') },
      { keys: ['Ctrl', 'G'], action: N_('Group the selection: a click on one member selects the whole group') },
      { keys: ['Ctrl', 'Shift', 'G'], action: N_('Ungroup') },
      { keys: ['Page up'], action: N_('One level forward (Page down: one level back)') },
      { keys: ['Shift', 'Page up'], action: N_('To the front (Shift+Page down: to the back; also Ctrl+] / Ctrl+[)') },
      { keys: ['Del'], action: N_('Delete the selection') },
      { keys: ['Esc'], action: N_('Clear the selection (Structure panel shows the whole drawing again)') },
    ],
  },
  {
    title: N_('Snap to grid tool'),
    items: [
      { keys: ['Click bond'], action: N_('Turn the bond to the nearest angle-grid direction (the smaller side swings with it)') },
      { keys: ['Shift', 'Click bond'], action: N_('Turn the whole structure so that the bond lies on the grid') },
      { keys: ['Wheel over bond'], action: N_('Next grid angle; Shift: the whole structure turns with it') },
    ],
  },
  {
    title: N_('View and document'),
    items: [
      { keys: ['Wheel'], action: N_('Zoom (also − / % / + / Fit at the right of the top bar; zoomed in, the pointer reaches less far, so close atoms and bonds are easier to hit)') },
      { keys: ['Alt', 'Drag'], action: N_('Pan (also middle mouse button, or two fingers on touch screens)') },
      { keys: ['Pinch'], action: N_('Zoom with two fingers') },
      { keys: ['Shift', 'C'], action: N_('Clean structure (selection, or everything)') },
      { keys: ['Ctrl', 'C'], action: N_('Copy the selection (or everything), also for other programs as a picture (SVG vector and PNG); SMILES and InChI: File → Export') },
      { keys: ['Ctrl', 'X'], action: N_('Cut the selection') },
      { keys: ['Ctrl', 'V'], action: N_('Paste at the mouse pointer: from CSZ, or SMILES, Molfile, CDXML text from other programs') },
      { keys: ['Ctrl', 'Z'], action: N_('Undo') },
      { keys: ['Ctrl', 'Y'], action: N_('Redo (also Ctrl+Shift+Z)') },
      { keys: ['Ctrl', 'S'], action: N_('Save .csz') },
      { keys: ['Ctrl', 'O'], action: N_('Open file') },
      { keys: ['Esc'], action: N_('One step back per press: close menu, stop placing, close an opened group, clear the selection, then the Select tool') },
      { keys: ['?'], action: N_('Show or hide this overview') },
    ],
  },
];

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function hotkeysHtml(groups: HotkeyGroup[] = HOTKEYS): string {
  return groups
    .map(
      (g) =>
        `<h3>${esc(t(g.title))}</h3><table class="hotkeys">${g.items
          .map((h) => `<tr><td>${h.keys.map((k) => `<kbd>${esc(k)}</kbd>`).join(' ')}</td><td>${esc(t(h.action))}</td></tr>`)
          .join('')}</table>`,
    )
    .join('');
}
