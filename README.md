# Suminagashi

[Open the live demo](https://videogameoutlaw.github.io/suminagashi/)

Suminagashi is a browser studio for paper marbling: drop ink on water, comb it, blow on it, and lift a print.

![The studio with a finished Bouquet sheet on the bath](docs/hero.png)

> Built by Kimi K3.1 Pro, DeepSeek V4.1 Flash and Claude Opus 5.5, published as an experiment.

## What it does

- Ten tools: drop (hold to grow), sprinkle, stylus, single tine, comb, ring tine, curl, wave comb, sway and breath. Each shows its result while you drag.
- Seven historic patterns as operation scripts: Stone, Gel-git, Nonpareil, Bouquet, French curl, Waved gel-git and Suminagashi rings. Surprise me composes a new one from a seed.
- The first visit plays the making of a Bouquet, from clear water to the last comb. Any sheet can be replayed the same way and recorded to WebM.
- Eight sets of six pigments, all editable, and ox gall, which opens clear paper.
- Lift print: the sheet rises from the bath with laid lines, chain lines and a deckle edge.
- PNG at 1×, 2× and 4×, SVG outlines, and share links that hold the whole document.
- Undo and redo, touch, keyboard, reduced motion, and a phone layout that turns the sheet to fill the screen.

![Eight patterns on a contact sheet](docs/recipes.png)

![A print lifted from the bath](docs/print.png)

## How it works

The document is a log of operations. There are no pixels and no simulation grid. Each operation is a closed-form bijection of the plane that preserves area, following the mathematical marbling published by Aubrey Jaffer.

| Operation | Map |
| --- | --- |
| Drop of radius r at c | `c + (p - c) · sqrt(1 + r² / abs(p - c)²)`, then a disk of ink is placed at c |
| Tine | a shift along the line by `z · exp(-d / reach)`, with d the distance to the line |
| Comb | the sum of its tines, evaluated as two geometric series, so the number of teeth is free |
| Wave comb | the comb in coordinates bent by `A sin(kx)`, then bent back; two rows half a wavelength apart make fans |
| Ring tine, curl | a rotation whose angle depends only on the radius |
| Sway | a shear by a sine |
| Stylus, breath | a chain of pairs of small counter-rotating eddies, which push a jet of ink between them |

Jaffer writes the tine as `z · u^d`; `reach` is `-1 / ln u`. The unit tests check that the Jacobian determinant of every map is 1.

The same log is drawn in two ways.

**Tracing, for the screen and PNG.** A fragment shader carries each pixel backwards through the inverse maps. The first drop whose disk contains the point gives the colour. There is no geometry, so a sheet that has been combed four times costs little more than the drops it came from, and the edges are exact at any size. While something is moving the shader takes a few samples, at lower resolution if frames are slow; once still, it accumulates 24 samples per pixel. A 168-operation Bouquet with a dragged comb is therefore one shader pass per frame.

**Outlines, for SVG and for browsers without WebGL2.** Each drop starts as a circle with a parameter t. Every vertex remembers its t, and its position is always the circle point pushed through all later steps. Edges are cut before a step wherever they could straddle one of its bends, and afterwards wherever three consecutive vertices show curvature beyond the tolerance. A new vertex is computed from the circle, never interpolated between its neighbours, so vertices can be thinned out and brought back without accumulating error. A last pass probes three true points on every edge on the sheet and subdivides those that miss: a hairpin can be pinched by one pass and opened by the next. SVG uses a tolerance of 0.1 unit on a 1000 × 700 sheet.

The tests hold the two against each other: for all seven patterns, the colour found by tracing must equal the colour found by a winding-number test on the outlines, and the largest chord error over the sheet must stay under its bound.

**Recipes.** A full-bleed recipe first pours one colour over an area far larger than the sheet, then throws drops on a seeded Halton set, over 1.2 times the sheet for Stone and 1.7 times for the combed patterns. Nonpareil is a gel-git drawn through a comb with 24 teeth to the sheet. Bouquet continues with a two-row swaying comb, 5.5 fans across and four rows deep.

**Making-of.** Drops overlap in time: each frame composes the finished operations with the partly spread ones, in order. A comb sweeps across behind a soft front. The front is an interpolation used only for the animation; the finished state is the exact map.

**Share links.** Operations are quantised to a fixed grid when they are made, then stored as zigzag varints with delta positions. A sheet reopened from its link replays identically. Decoding clamps every field and refuses malformed input.

### Measured

On a 2013 Mac Pro (FirePro D700, Chromium, ANGLE on Metal), tracing the 158-step Bouquet of an earlier draft at 1090 × 798 with 16 samples per pixel took 83 to 86 ms, or about 5 ms per sample.

Outlines at the SVG tolerance of 0.1 unit. The error is the largest distance found from a chord to the true curve, at three points on every edge on the sheet.

| Pattern | Operations | Vertices | Largest chord error |
| --- | --- | --- | --- |
| Stone | 471 | 37,921 | 0.098 |
| Gel-git | 166 | 23,412 | 0.110 |
| Nonpareil | 167 | 236,421 | 0.117 |
| Bouquet | 168 | 430,777 | 0.117 |
| French curl | 178 | 183,668 | 0.085 |
| Waved gel-git | 167 | 75,308 | 0.102 |
| Suminagashi rings | 36 | 7,675 | 0.082 |

The unit tests run all seven at 0.2 and fail above 0.25.

## Run and test

```sh
npm ci
npm run dev           # http://localhost:5210
npm test              # unit tests, run directly from TypeScript on Node 22
npm run typecheck
npm run build
npm run test:browser  # Playwright; run `npx playwright install chromium` once
npm run shots         # rebuild the pictures in docs/
```

The browser tests and pictures use software rendering unless `ANGLE` names a backend, for example `ANGLE=metal npm run test:browser`, which is much faster.

## Controls

| Input | Action |
| --- | --- |
| Drag on the bath | Use the tool. Combs and tines follow the direction and length of the drag |
| Hold (drop) | Grow the drop at a steady rate of area |
| Drag round a point (curl) | Wind the curl |
| `1` to `9`, `0` | Choose a tool |
| Arrows, `Enter` | Move a cursor on the bath and apply the tool there (`Shift` for small steps) |
| `Ctrl`/`Cmd` `Z`, with `Shift` | Undo, redo |
| `P` | Lift the print, or go back |
| `Esc` | Skip the animation, cancel a drag, or leave the print |

## Limitations

- The tracer needs a GPU. Under software rendering it is slow, and the moving picture is soft until it settles.
- Without WebGL2 the outlines are drawn instead. That is fine for a few dozen drops, but a Bouquet takes seconds to build, and its animation is not smooth.
- Dense sheets make large SVG files: a Bouquet has several hundred thousand vertices and takes some seconds in a worker.
- SVG outlines are polylines within the stated tolerance, not fitted curves.
- The maps model ink displacement only. There is no surface tension, diffusion or drying, and colours never mix.
- The stylus and breath are area-preserving but are not solutions of the flow equations.
- The bath holds 900 operations, and a stylus stroke 400 points.
- Palettes are historically inspired colours, not pigment reconstructions.
- There is no pan or zoom, and no image import.

## Licence

MIT. Copyright (c) 2026 VideoGameOutlaw.
