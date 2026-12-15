# Rendering and editor structure

How the drawing is turned into SVG and how the editor keeps it up to date. Written for the
refactor before milestone M5; read it before changing `src/render` or `src/editor/editor*.ts`.

## Renderer (`src/render`)

`render.ts` holds the entry points and keeps the public API in one place (it re-exports what
moved into the other modules):

| Module | Content |
| --- | --- |
| `render.ts` | `renderBody`, `renderBodyParts`, `RenderCache`, `bounds`, `renderSvgDocument`, label extents |
| `state.ts` | the style being drawn (`cur`), label colour default, the drawing context `Ctx`, small helpers |
| `labels.ts` | label boxes and outlines, positions of H, charge and mass number, clipping bonds at labels |
| `group-labels.ts` | layout of group labels (PPh2, CO2Me, ...) |
| `bonds.ts` | bond lines, double bond placement, wedges, bold bonds and their joins, η bonds |
| `crossings.ts` | where the lower of two crossing bonds gets a gap |
| `rings.ts` | aromatic circles |
| `atoms.ts` | atom labels, lone pairs and radicals, partial charges, CIP labels, valence warnings |
| `objects.ts` | highlights, brackets, text boxes, charges of complex ions |
| `arrows.ts`, `curves.ts`, `shapes.ts` | reaction arrows, curved (mechanism) arrows, shapes |

`renderBody(mol, options)` draws the whole body from scratch; exports (SVG, PNG, PDF, EPS) use
it. `renderBodyParts(mol, options, cache?)` gives the same output as a list of pieces (joined by
newlines it is exactly `renderBody`).

While a drawing is rendered, `Molecule.indexed` keeps an adjacency index and the rings, so
`bondsOf`, `neighbors`, `bondBetween` and `rings` do not scan all bonds each time.

### Drawing only what changed

With a `RenderCache` (the editor keeps one), each structure (atoms joined by bonds or η bonds)
reuses the pieces it drew last time while nothing it depends on has changed. The key of a
structure contains its atoms, bonds and η bonds with all their properties, its aromatic rings,
the crossing gaps of its bonds (and the mask area when it has any), which of its atoms carry
their charge at a bracket or start a curved arrow, the options, the label colour default, the
custom element colours and the brackets. Anything drawn across structures (ring fills,
highlights of bonds and atoms, valence warnings, CIP labels, brackets, arrows, texts, shapes)
is drawn every time; it is cheap.

The pieces are put together in the same order as without the cache, so the result is the same
SVG (only the ids of gradients and masks differ: they keep counting across renders so that they
stay unique in the page).

**When adding something to the renderer:** if a structure's drawing comes to depend on
something outside its own atoms and bonds (another structure, a global setting, an object of
the drawing), add it to the key in `renderIndexed`, or draw it in the global part. The tests in
`test/render-cache.test.ts` compare cached and fresh output.

## Editor (`src/editor/editor*.ts`)

The `Editor` class (`editor.ts`) keeps its fields, the public API (history, copy and paste,
zoom, settings) and rendering. Its other methods are plain functions taking the editor as
`this`, in modules added to the class prototype at the end of `editor.ts`:

| Module | Content |
| --- | --- |
| `editor-pointer.ts` | pointer input: pressing, dragging and releasing, per tool |
| `editor-placing.ts` | placing atoms, bonds, rings, templates; ghost preview; editing atoms by key; mouse wheel |
| `editor-keyboard.ts` | keyboard shortcuts, moving the selection by arrow keys |
| `editor-atom-menus.ts` | context menus of atoms, bonds, rings and η bonds |
| `editor-object-menus.ts` | context menus of text boxes, brackets, shapes, numbers and arrows |
| `editor-selection.ts` | selections, groups, stacking order |
| `editor-arrange.ts` | Arrange window commands |
| `editor-gestures.ts` | pinch zoom and press-and-hold rotation |
| `editor-overlay.ts` | hover and selection marks, previews and handles over the drawing |
| `editor-shared.ts` | types and constants shared by these modules |

A new method goes into the module of its topic as `export function name(this: Editor, ...)`;
it is then available as `this.name(...)` everywhere.

`Editor.render()` redraws the drawing through the cache and updates the page with
`KeyedLayer`, which keeps the elements of unchanged pieces and parses only new ones.
`Editor.renderView()` is for changes of the view alone (panning, zooming): it moves the visible
area and redraws the marks over the drawing, not the drawing.

## Measuring

`scripts/bench-render.mjs` times redraws, drags, hover and panning on large drawings in
headless Chromium (needs Playwright; `NODE_PATH` must reach it):

```
NODE_PATH=/path/to/node_modules node scripts/bench-render.mjs --runs 5
```

It uses a handle (`window.__cszBench`) that only the development server sets.
