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
    title: 'Hover over an atom (or empty space)',
    items: [
      { keys: ['C', 'N', 'O', 'S', '…'], action: 'Set element (on empty space: new atom)' },
      { keys: ['C', 'l'], action: 'Two quick keys for two-letter symbols: Cl, Br, Fe, Pt, Zn…' },
      { keys: ['O', 'M', 'e'], action: 'Type a group abbreviation quickly: Me, Et, iPr, tBu, Ph, Bn, Ac, OMe, CO2Me, CF3, Boc, Ts, TMS, TBS…' },
      { keys: ['+'], action: 'Charge +1' },
      { keys: ['-'], action: 'Charge −1' },
      { keys: ['0'], action: 'Remove charge' },
      { keys: ['.'], action: 'Unpaired electrons: radical → diradical → none' },
      { keys: [':'], action: 'Show or hide the lone pairs of this atom' },
      { keys: ['Del'], action: 'Delete atom' },
      { keys: ['Right-click'], action: 'Atom menu: element or group label, charge, radical, lone pairs, δ+/δ−, isotope, H count' },
    ],
  },
  {
    title: 'Scheme arrows',
    items: [
      { keys: ['Drag'], action: 'With an arrow tool (Scheme): draw an arrow, snapping to the angle grid; Shift: any angle' },
      { keys: ['Click'], action: 'With an arrow tool: standard arrow of 2.5 bond lengths' },
      { keys: ['Drag end'], action: 'Change length and direction of an arrow (Shift: any angle)' },
      { keys: ['Double-click'], action: 'Arrow menu: kind, conditions above and below (they make the arrow longer when needed)' },
      { keys: ['Del'], action: 'Delete the arrow under the pointer' },
      { keys: ['Drag'], action: 'With a curved arrow (Scheme): from the electrons (atom with lone pair, or bond) to where they go (atom or bond); the arrow stays attached' },
      { keys: ['Drag curve'], action: 'Bend a curved arrow, or pull it to the other side; drag its ends onto other atoms or bonds' },
      { keys: ['1, 2'], action: 'Scheme button: bold compound numbers under the selected (or all) structures, renumbered in reading order' },
      { keys: ['Arrange'], action: 'Scheme button: line up structures, arrows and + signs of each row with even gaps' },
    ],
  },
  {
    title: 'Hover over a bond',
    items: [
      { keys: ['1'], action: 'Single bond' },
      { keys: ['2'], action: 'Double bond' },
      { keys: ['3'], action: 'Triple bond' },
      { keys: ['W'], action: 'Wedge (again: flip direction)' },
      { keys: ['H'], action: 'Hashed wedge (again: flip direction)' },
      { keys: ['Y'], action: 'Wavy bond (unknown configuration)' },
      { keys: ['B'], action: 'Bold bond' },
      { keys: ['D'], action: 'Dative bond (again: flip direction)' },
      { keys: ['-'], action: 'Dashed bond (hydrogen bond, partial bond)' },
      { keys: ['.'], action: 'Dotted bond' },
      { keys: ['F'], action: 'Flip direction' },
      { keys: ['Del'], action: 'Delete bond (or η bond)' },
      { keys: ['Right-click'], action: 'Bond menu' },
    ],
  },
  {
    title: 'Drawing (Draw tool)',
    items: [
      { keys: ['Short drag'], action: 'One bond in the drawn direction (gentle snapping)' },
      { keys: ['Drag ≈ 2 bonds'], action: 'Two bonds in a straight line (180°)' },
      { keys: ['Drag ≥ 3 bonds'], action: 'Zigzag carbon chain of matching length' },
      { keys: ['Sketch zigzag'], action: 'Chain with 120° angles' },
      { keys: ['Sketch closed shape'], action: 'Ring (fused when drawn on a bond)' },
      { keys: ['Sketch over bond'], action: 'Raise bond order' },
      { keys: ['Circle in ring'], action: 'Aromatic ring' },
      { keys: ['3', '…', '9'], action: 'Hover the Ring tool: ring size (1 0 … 1 2 for larger rings; mouse wheel steps it)' },
      { keys: ['Shift', 'Click'], action: 'Ring tool: place the other type (saturated ↔ unsaturated) than the one chosen in its pop-up' },
      { keys: ['Metal → ring'], action: 'η bond' },
      { keys: ['Right-click η bond'], action: 'Ring view: flat or perspective (sandwich, front edge bold)' },
      { keys: ['Shift', 'Wheel'], action: 'Turn where a ring, bond or template goes: 30° steps, finer when zoomed in (15° from 150 %, 5° from 300 %); places where nothing new would be drawn are skipped; on a bond: the ring\'s side. The faint preview shows it' },
      { keys: ['Tab'], action: 'Same as Shift + wheel (Shift+Tab turns back)' },
      { keys: ['Drag'], action: 'Ring tool or template: a short drag aims it (towards the pointer, 30° steps), release to place' },
      { keys: ['Ring tool', 'Drag from atom'], action: 'Further than about a bond length: a new ring bonded to the atom, in the drag direction' },
      { keys: ['Ring tool', 'Drag onto atom'], action: 'From an empty spot: the ring where the drag started, bonded to the atom where it ends' },
      { keys: ['Template', 'Click'], action: 'A template follows the pointer; click places it (press its button again: next to the drawing)' },
      { keys: ['Click atom'], action: 'Select it; click another atom: bond between the two; click it again: new bond in the free direction' },
      { keys: ['Click bond'], action: 'Select it (never bonds anything)' },
      { keys: ['Double-click bond'], action: 'Cycle single → double → triple (with a stereo tool: flip a wedge / hash)' },
      { keys: ['Double tool', 'Double-click double bond'], action: 'Second line: one side → centred → other side' },
      { keys: ['B', 'on a double / triple bond'], action: 'Bold double or triple bond (B again: normal)' },
    ],
  },
  {
    title: 'Tablet (finger and pen)',
    items: [
      { keys: ['Tap atom'], action: 'Choose its element (or + bond) in a small bubble' },
      { keys: ['Long press'], action: 'Same as right-click: menu of the atom, bond, ring, arrow…' },
      { keys: ['Pen'], action: 'Draws (freehand chains and rings); a resting hand is ignored' },
      { keys: ['Finger'], action: 'After a pen was used: moves the drawing (Settings: Pen draws, fingers move)' },
      { keys: ['Two fingers'], action: 'Move and zoom' },
    ],
  },
  {
    title: 'Selection (Select / Lasso tool)',
    items: [
      { keys: ['Drag'], action: 'Rectangle or lasso around atoms; Shift adds to the selection' },
      { keys: ['Drag selection'], action: 'Move the selected atoms' },
      { keys: ['Shift', 'Drag atom'], action: 'Move a single atom: its bond snaps to the angle grid (15°)' },
      { keys: ['←', '↑', '→', '↓'], action: 'Move the selection a little; Shift: 10× as far' },
      { keys: ['Shift', '←', '↑', '→', '↓'], action: 'Single selected atom: swing its bond to the next angle-grid direction' },
      { keys: ['Hold', 'Drag'], action: 'Hold still on a selected atom or bond: rotate about it (inner ring snaps to 15°, outside free, wheel ±1°)' },
      { keys: ['Hold', 'Shift', 'Drag'], action: 'While rotating, hold Shift: pseudo-3D rotation about an axis in the plane, across the drag (15° steps; wedges and hashes swap when the back turns to the front)' },
      { keys: ['Ctrl', 'A'], action: 'Select all' },
      { keys: ['Drag corner'], action: 'Scale the selection with the small square at its corner (5 % steps, Shift: free); also Arrange → Scale; Arrange → Journal size sets structures back to the style bond length' },
      { keys: ['Ctrl', 'G'], action: 'Group the selection: a click on one member selects the whole group' },
      { keys: ['Ctrl', 'Shift', 'G'], action: 'Ungroup' },
      { keys: ['Page up'], action: 'One level forward (Page down: one level back)' },
      { keys: ['Shift', 'Page up'], action: 'To the front (Shift+Page down: to the back; also Ctrl+] / Ctrl+[)' },
      { keys: ['Del'], action: 'Delete the selection' },
      { keys: ['Esc'], action: 'Clear the selection (Structure panel shows the whole drawing again)' },
    ],
  },
  {
    title: 'Snap to grid tool',
    items: [
      { keys: ['Click bond'], action: 'Turn the bond to the nearest angle-grid direction (the smaller side swings with it)' },
      { keys: ['Shift', 'Click bond'], action: 'Turn the whole structure so that the bond lies on the grid' },
      { keys: ['Wheel over bond'], action: 'Next grid angle; Shift: the whole structure turns with it' },
    ],
  },
  {
    title: 'View and document',
    items: [
      { keys: ['Wheel'], action: 'Zoom (also − / % / + / Fit at the right of the top bar; zoomed in, the pointer reaches less far, so close atoms and bonds are easier to hit)' },
      { keys: ['Alt', 'Drag'], action: 'Pan (also middle mouse button, or two fingers on touch screens)' },
      { keys: ['Pinch'], action: 'Zoom with two fingers' },
      { keys: ['Shift', 'C'], action: 'Clean structure (selection, or everything)' },
      { keys: ['Ctrl', 'C'], action: 'Copy the selection (or everything), also for other programs as a picture (SVG vector and PNG); SMILES and InChI: File → Export' },
      { keys: ['Ctrl', 'X'], action: 'Cut the selection' },
      { keys: ['Ctrl', 'V'], action: 'Paste at the mouse pointer: from CSZ, or SMILES, Molfile, CDXML text from other programs' },
      { keys: ['Ctrl', 'Z'], action: 'Undo' },
      { keys: ['Ctrl', 'Y'], action: 'Redo (also Ctrl+Shift+Z)' },
      { keys: ['Ctrl', 'S'], action: 'Save .csz' },
      { keys: ['Ctrl', 'O'], action: 'Open file' },
      { keys: ['Esc'], action: 'One step back per press: close menu, stop placing, close an opened group, clear the selection, then the Select tool' },
      { keys: ['?'], action: 'Show or hide this overview' },
    ],
  },
];

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function hotkeysHtml(groups: HotkeyGroup[] = HOTKEYS): string {
  return groups
    .map(
      (g) =>
        `<h3>${esc(g.title)}</h3><table class="hotkeys">${g.items
          .map((h) => `<tr><td>${h.keys.map((k) => `<kbd>${esc(k)}</kbd>`).join(' ')}</td><td>${esc(h.action)}</td></tr>`)
          .join('')}</table>`,
    )
    .join('');
}
