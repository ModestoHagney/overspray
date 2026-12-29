# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Overspray: a livery painter for iRacing that runs in the browser. Static site, plain ES modules, no build step, no bundler, no dependencies to install. It began as a fork of Clearcoat by OblivionsPeak; the credit in Help › About and the README stays.

## Commands

```
npm test                                   # every test: node --test "test/*.test.js"
node --test test/trace.test.js             # one file
node --test --test-name-pattern="a ring" test/trace.test.js   # one test by name
python3 -m http.server 8000                # run it: open http://localhost:8000/ in Chrome or Edge
```

There is no lint and no build. `node --check <file>` is the syntax check.

The iRacing folder link, Save to iRacing and Live need Chrome or Edge on `localhost` or https (File System Access API). Everything else works in other browsers.

## Deploying

Work goes on a `claude/<topic>` branch and reaches `main` by pull request. `/lab` and `/live` (`.claude/skills/`) are the two ways it gets there; only the owner starts them.

`version.js` is the one place the version is written, as two numbers:
- `BUILD` goes up by 1 in every PR. The service worker names its cache after version + build, which is how a browser notices a new version.
- `VERSION` (`v0.3.2`) changes only when a batch goes live: last number for fixes, middle for new features (last back to 0), first when Overspray is out of beta. It goes with a new section at the top of `CHANGELOG.md`, which Help › What's new shows.

Where it runs:
- `test.yml` runs `npm test` on every PR, on GitHub's machines.
- A merge to `main` updates the test copy, tools.niftyfi.sh/_lab/overspray, by itself (`deploy.yml`, self-hosted runner). _lab keeps its own IndexedDB (`overspray-lab`) and offline cache, and Help › About shows `v0.3.2 (build 293)` there.
- The live site, tools.niftyfi.sh/overspray, updates only when the Deploy workflow is run by hand (`workflow_dispatch`). That run also tags `main` with `VERSION`; the tags mark where each release starts.

## Layout

- `index.html` is the page. `next/` holds the app's code (named for when it was the new screen beside the original, which is gone).
- `js/` holds everything with no page in it. These modules must stay importable under `node --test`; tests stub just enough `document` for `engine.js`, which makes scratch canvases at module scope.
- `test/` files are named for the `js/` module they cover (`persist.js` and `psd.js` have none), plus `picker.test.js` for the pure colour maths in `next/picker.js`.
- `js/vendor/ag-psd.min.js` is the vendored PSD reader, loaded only when a `.psd` is opened.

## How it fits together

**The livery (`doc`)** is a plain object made by `createDoc()` in `js/engine.js`: a base colour, `layers` (back to front), `groups`, `regionMap`, `finishRules`, `palette`. `serializeDoc` / `deserializeDoc` are the only way it is saved or loaded: autosave, undo history, projects and library items all go through them. A new layer setting must be added to both, or it is lost on reload and on undo.

**Layers are one of three types.**
- `fill`: a shape. Either a ready-made kind drawn from its box (`rx, ry, rw, rh`, kinds in `SHAPES` in `js/shapes.js`), or `shape: 'path'` with `pts: [{ x, y, c?, m? }]` in sheet coordinates. `c` is the quadratic bend handle of the line leaving a point; `m` marks the start of a further piece, so one layer can hold several pieces and holes. Holes are made by winding direction (non-zero fill), see `joined` and `evenOddPieces`.
- `text` and `image`: pictures placed by `x, y, scale, rotation`. A text layer is re-rasterised by `regenerateText` whenever one of `TEXT_KEYS` changes.

**What is painted is derived, never stored.** `shown()` in `next/app.js` is `withSeams(withPieces(withMirrors(withTints(withFinishes(app.doc)))))`:
- Layers painted together carry a shared object through these steps: `clipSet` for those clipped to one layer (`js/clip.js`) and `groupSet` for a group with a blend, an opacity or a mask of its own (`js/group.js`). `starts` and `ends` in `next/app.js` wrap the chain to put them on and finish them. A group's mask is moved with the group by `maskFollows`, which notices when all its pictures have moved alike.
- `withFinishes` (`js/finish.js`) resolves each layer's finish. Area beats the layer's own finish, which beats a colour rule; everything else is gloss. It also calls `withPatterns`, which expands a patterned layer into one extra layer per pattern colour so each colour can carry its own finish.
- `withMirrors` (`js/mirror.js`) adds the other side of every layer whose `mirrored` switch is on, using the region map's twins and centrelines.
- `withPieces` (`js/pieces.js`) sees to loose pieces placed over a panel in the map (`map.places`): each shows a copy of what is painted at its spot, made by the engine after the car's layers. A layer put on the piece itself is painted last (`onPiece`), and a fill is one: the Parts tab lists the map's groups and placed pieces, and a colour there is an ordinary layer that fills the part (`paintPart`), kept in the layer group `parts`. It covers what runs across it, as if fitted after painting, unless its `paintOver` is on. Carbon or sparkle on a part is an area with `under` set, painted last, over whatever paint is there.
- `withSeams` (`js/mirror.js`) carries a layer whose `continues` is on over its panel's linked edges, as many small flat pieces (`carriedOnto` in `js/regions.js`). It takes one angle and size from the part of the edge it crosses; layers in a group share one, so a design stays together. Patterns are laid over linked edges by their own code (`js/patternfit.js`).

`renderPaint` and `renderSpec` in the engine then make the two files iRacing reads: the paint, and the spec map (R metallic, G roughness, B clearcoat).

**The region map** (`js/regions.js`, format `overspray-regions/1`) is what the app knows about the car's sheet: panel outlines found from the template's wire layer, which panel is the twin of which, centrelines, and edge links. A link joins two stretches of edge, matched evenly from end to end; `mids` on each side pin spots in between that meet on the car, and a centreline both panels share pins the middle by itself. Panels painted together share a `group` name, kept on each panel, and Fill panel fills them all at once. Map mode (`next/map.js`) edits it; Fill a panel, Trim, Mirrored, Continue across edges and patterns read it.

**The four tabs** (`app.mode`) are `map`, `paint`, `parts` and `finish` (called Spec on screen). Parts lists the car's own parts, and under them the template's small colour squares and boards (`doc.swatches`); a pitboard can hold logos, text and shapes, which are ordinary layers with `board` set to its name. A layer is listed on Parts or on Paint, never both (`listed` in `next/app.js`). Helmets and suits have no Spec tab.

**The screen** is three modules wired together in `next/app.js`:
- `app.js` owns the state (`app`), the `actions` object every control calls, drawing, undo, autosave and the live save.
- `ui.js` builds menus, panels and dialogs as HTML strings and re-renders whole panels. Controls are found by `id` or `data-*` attributes in delegated listeners, not bound one by one. The pane beside the sheet has a list on top and Properties under it, whose settings are cards (`fold`); the ones left open are kept in `openFolds`. A job with steps (`job()`: choosing a pattern's panels, a group, placing a part) has Properties to itself until Done or Cancel, and the list waits.
- `tools.js` handles the pointer on the sheet in Paint, Parts and Finish modes (`down`, `move`, `up`, `key`, `drawOverlay`); `map.js` does the same for Map mode. `onSheet()` picks which one the pointer talks to.

**After any edit, call `change()`.** `change({ panels: false })` is for a drag or a slider still moving: it draws the quick way and skips rebuilding panels. `change({ now: true })` commits an undo step at once. Panels are rebuilt wholesale, so a handler must not trigger a rebuild while a control in that panel is still in use (the click or focus is lost); several comments in `ui.js` mark where this is avoided.

**Drawing is two-speed.** `picture(true)` mixes soft edges in linear light (accurate, slow) and is used for what goes to the car and once an edit settles; mid-drag uses the fast path and a drag cache (`buildDragCache` / `renderPaintWithDrag`).

**Storage** is IndexedDB `overspray` (`js/persist.js`): autosave, projects, the library (pictures, shapes, sets) and the linked iRacing paints folder handle. The folder linked must be the `paints` folder itself; each livery remembers its car's subfolder in `doc.car`, and helmets and suits are written to `paints` directly.

**The service worker** (`sw.js`) is network-first for everything same-origin and keeps what it fetches for offline use.

## Conventions in this code

- Comments explain why, in plain sentences. A deliberate shortcut is marked `// ponytail:` and names its limit and what would replace it.
- Words on screen are plain English and follow other programs' terms and shortcuts. The user's word for a piece of the car is "panel".
- The colour pop-up is the app's own (`next/picker.js`); every `<input type="color">` opens it, and it reports back with the same `input` / `change` events the browser's would.
- Nothing from outside the repo is bundled without a clear licence. Icons are searched online through Iconify, and each one's credit is kept with the livery (`credits`).
