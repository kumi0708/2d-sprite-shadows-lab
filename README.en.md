# 2D Sprite Shadows Lab

[日本語](README.md) | **English**

A browser playground for comparing four 2D sprite shadow techniques: **Blob, Drop, Skewed, and Dynamic skew**.
Every character, tree and ground tile is generated procedurally in code. There are no image assets.

### ▶ [Play in the browser (GitHub Pages)](https://kumi0708.github.io/2d-sprite-shadows-lab/)

![Main stage (Skewed)](docs/images/hero.gif)

The techniques and numbers come from the SpriteCook article [2D Sprite Shadows: Blob, Drop, Skewed](https://www.spritecook.ai/blog/2d-sprite-shadows-blob-drop-skewed). The article implements them in Godot 4.6; this project re-implements them with HTML5 Canvas 2D.

---

## Contents

- [Controls](#controls)
- [The four techniques side by side](#the-four-techniques-side-by-side)
- [Shared foundation](#shared-foundation)
- [Technique 1: Blob](#technique-1-blob)
- [Technique 2: Drop shadow](#technique-2-drop-shadow)
- [Technique 3: Skewed sprite](#technique-3-skewed-sprite)
- [Technique 4: Dynamic skew](#technique-4-dynamic-skew)
- [Common mistakes](#common-mistakes)
- [Night lighting](#night-lighting)
- [Procedural pixel art](#procedural-pixel-art)
- [Project layout](#project-layout)
- [Run locally / regenerate images](#run-locally--regenerate-images)
- [Differences from the article](#differences-from-the-article)

---

## Controls

| Action | Input |
| --- | --- |
| Move | WASD / arrow keys (on-screen pad on phones) |
| Jump | Space |
| Move the light (lantern) | Click or drag on the stage |
| Switch technique | Blob / Drop / Skewed / Dynamic / 2×2 compare in the side panel |
| Night, debug overlay, autopilot | Checkboxes in the side panel |
| Reproduce mistakes | Translucent black, shadow as child, double shadow, stacking |
| Tune | kx, ky, reach, drop offset, shade color |

After 6 seconds without input, the autopilot takes over. The debug overlay draws:

- the foot anchor (pink cross)
- the height `lift` (yellow dotted line)
- the blob size and the drop offset
- the skew deformation grid (cyan)
- the light vector (orange)

---

## The four techniques side by side

The same scene drawn with each technique. Each view is a crop around the hero ("2×2 compare" in the side panel).

![2x2 compare](docs/images/compare.gif)

| Debug overlay (day) | Night (lantern light) |
| --- | --- |
| ![](docs/images/compare-day.png) | ![](docs/images/compare-night.png) |

| Technique | Best for | Pros | Cons |
| --- | --- | --- | --- |
| **Blob** | The default. Small enemies, items | Cheapest. Fits any art | Shows no light direction |
| **Drop** | Things that jump or fly | Height is readable at a glance | Can look like a paper cutout on the ground |
| **Skewed** | Daytime outdoors | Gives depth. Needs no extra assets | The light is fixed |
| **Dynamic skew** | Night, caves, torches | Follows a moving light | Needs light tracking. Wall occlusion is separate work |

You can mix techniques. For example, use Blob for props and Skewed for the hero.

---

## Shared foundation

All four techniques share the four mechanisms below. Only what gets drawn into the shadow layer changes between techniques.

### 1. Foot anchor and `lift`

```
e.x, e.y   position of the feet on the ground (integer pixels)
e.lift     height above the ground (jumping, hovering)
```

- Only the sprite is drawn at `y - lift`. The shadow stays at `y`, on the ground.
- If you parent the shadow to the sprite, the shadow jumps too (see [mistakes](#common-mistakes)).
- A frame's origin is the left edge of the center foot column, at the bottom of the foot row.
- Flipping pivots on that column, so a flipped shadow never shifts by 1px.

```js
// js/shadows.js — draw a frame at its foot anchor
function drawFrame(ctx, img, x, y, facing, frame) {
  ctx.translate(x, y);
  ctx.scale(facing, 1);
  // -footX when facing right, -footX-1 when facing left: the foot column lands on pixel x either way
  ctx.drawImage(img, facing > 0 ? -frame.footX : -frame.footX - 1, -frame.h);
}
```

### 2. Silhouette and multiply

- The shadow shape is the alpha of the current animation frame. Walk and jump poses need no dedicated shadow art.
- The article's shader multiplies `color = mix(1, shade, alpha)`. In Canvas 2D this takes two steps:
  1. Cut the frame's alpha out of a shade-colored fill with `destination-in`.
  2. Multiply the result onto the scene.
- The shade color is the article's `(0.40, 0.44, 0.60)`. This slightly blue tint darkens the ground, so grass and stone texture still show inside the shadow.

```js
function makeSilhouette(src, color) {
  const c = document.createElement('canvas');
  const x = c.getContext('2d');
  x.fillStyle = color;                     // rgb(102,112,153)
  x.fillRect(0, 0, c.width, c.height);
  x.globalCompositeOperation = 'destination-in';
  x.drawImage(src, 0, 0);                  // cut out by alpha
  return c;
}
```

### 3. Shadow layer (darken, then multiply)

This step is not in the article; this lab adds it. Multiplying each shadow straight onto the ground darkens overlaps twice. Instead:

1. Fill a shadow layer with white.
2. Draw every shadow into it with `darken` (minimum). Where shadows overlap, the darker value simply wins.
3. `multiply` the layer onto the ground once.

```mermaid
flowchart LR
  G[Ground] --> M((multiply))
  subgraph SL[Shadow layer, cleared to white]
    B[Blob] --> D((darken))
    DR[Drop] --> D
    SK[Skewed / Dynamic] --> D
  end
  D --> M
  M --> SP[Sprites sorted by y]
  SP --> N{Night?}
  N -- yes --> LM[Multiply light map<br/>+ lighter glows]
  N -- no --> OUT[Done]
  LM --> OUT
```

### 4. Draw order

1. Ground
2. Shadow layer
3. Sprites (sorted by foot `y`)
4. Light sprite
5. Light map, at night
6. Debug overlay

The debug overlay is a 3× resolution canvas on top of the 384×216 pixel canvas.

---

## Technique 1: Blob

| Animation | Debug overlay |
| --- | --- |
| ![](docs/images/card-blob.gif) | ![](docs/images/stage-blob-debug.png) |

Draw one ellipse at the feet. Light direction is ignored.

- **Size:** for the hero, the radii are `rx = 10.4` and `ry = 4.0`. The center sits 2px above the bottom of the feet.
- **Height response:** with `q = clamp(lift / 20, 0, 1)`, the ellipse shrinks by up to 30% and fades by up to 35%.
- **Crisp pixels:** `ctx.ellipse` would anti-alias the edge. Instead, each row's span width is computed and filled with `fillRect`.

```js
const q = clamp(e.lift / 20, 0, 1);
const s = 1 - 0.30 * q;                 // size
const alpha = 1 - 0.35 * q;             // strength
for (let y = top; y <= bottom; y++) {    // fill one span per row
  const dy = (y + 0.5 - cy) / ry;
  const half = rx * Math.sqrt(1 - dy * dy);
  ctx.fillRect(Math.ceil(cx - half - 0.5), y, spanWidth, 1);
}
```

| lift | radii | strength |
| --- | --- | --- |
| 0 | 10.4 × 4.0 | 1.00 |
| 10 | 8.84 × 3.4 | 0.825 |
| 20+ | 7.28 × 2.8 | 0.65 |

---

## Technique 2: Drop shadow

| Animation | Debug overlay |
| --- | --- |
| ![](docs/images/card-drop.gif) | ![](docs/images/stage-drop-debug.png) |

Draw the silhouette 4px to the side, at ground level.

- While airborne, the shadow slides `floor(lift * 0.5 + 0.5)` px further out. Its position encodes height, so hovering fairies and jumping characters are easy to place.
- **Never shift it down.** If you do, the shadow's feet end up below the character's feet.

```js
const offset = 4 + Math.floor(e.lift * 0.5 + 0.5);
drawFrame(ctx, silhouette, e.x + offset, e.y /* ground */, e.facing, e.frame);
```

---

## Technique 3: Skewed sprite

| Animation | Debug overlay (deformation grid) |
| --- | --- |
| ![](docs/images/card-skewed.gif) | ![](docs/images/stage-skewed-debug.png) |

Flip the silhouette upside down at the feet so it lies on the ground, squash it vertically, and shear it sideways. All three steps are **one affine transform**.

A pixel `h` px above the feet moves to:

```
X = x + (h + lift) · kx        kx = 0.45   (sideways)
Y =     (h + lift) · ky        ky = 0.23   (down, toward the camera)
```

Canvas `transform(a, b, c, d, e, f)` maps `X = a·x + c·y + e` and `Y = b·x + d·y + f`. Local y points up as negative (`y = -h`), so the matrix is:

```js
// js/shadows.js
function skewMatrix(e, sx, sy) {
  return [1, 0, -sx, -sy, e.lift * sx, e.lift * sy];
}
ctx.translate(e.x, e.y);
ctx.transform(...skewMatrix(e, sx, sy));
ctx.scale(e.facing, 1);                  // flip *inside* the shear
ctx.drawImage(silhouette, -footX, -frameH);
```

- **While jumping:** every pixel gains `lift` of height, so the whole shadow slides away from the light (the `e, f` terms of the matrix).
- **Length cap:** to keep tall sprites from throwing shadows too far toward the camera, `ky = min(0.23, reach / (frameH + lift))` with `reach = 12px`. An 88px tree gets `ky ≈ 0.136`.
- **Consistent direction:** the light is fixed at the upper left. The procedural sprites are shaded from the upper left too, so the shadows never contradict the art.

---

## Technique 4: Dynamic skew

| Animation (orbiting light) | Main stage at night |
| --- | --- |
| ![](docs/images/card-dynamic.gif) | ![](docs/images/stage-dynamic-night.png) |

![Dynamic skew at night](docs/images/dynamic-night.gif)

This uses the same drawing as the skewed sprite, but computes `sx, sy` from the light position every frame.

```js
// js/shadows.js — dynamicSkew()
let gx = light.x - footX;
let gy = (light.y - (footY - 3)) * 1.5;     // 1. screen y distance -> ground depth (3/4 view)
const d    = Math.hypot(gx, gy);
const side = Math.abs(gy) / d;              // 2. 1 = light in front/behind, 0 = side light
const len  = Math.min(0.25 + 0.02 * d, 0.75) * (0.35 + 0.65 * side); // 3. farther = longer
const sx = (-gx / d) * len;                 // 4. away from the light
let   sy = (-gy / d) * len / 1.5 + 0.10 * (1 - side); // 5. floor so side light is not a 1px line
sy = Math.min(sy, 0.28);
const strength = clamp(1.25 - dist / 230, 0, 1);      // 6. fades with distance (added in this lab)
```

| Light position | Result |
| --- | --- |
| Behind (top of screen) | Long shadow toward the camera |
| Directly to the side | Short shadow. The `0.10` floor keeps it from collapsing into a 1px line |
| In front (bottom of screen) | `sy < 0`: the shadow rises behind the body and is mostly hidden by it |

Wall occlusion is out of scope. Stopping shadows at walls needs separate work such as shadowcasting.

---

## Common mistakes

You can also reproduce each of these on the main stage with the side panel checkboxes.

### Translucent black vs multiply

![](docs/images/card-pit-black-en.png)

- **Left:** black at α0.45 with `source-over`. Where shadows overlap (hero and rock), they get darker and turn a muddy grey.
- **Right:** a bluish multiply color combined with `darken`. The overlap stays even.

> Technical note: multiplying by a grey and compositing translucent black are the same formula (`dst·k` = `mix(dst, 0, 1-k)`). The real differences are:
> 1. whether the shadow can carry a tint (blue ambient light)
> 2. whether overlaps can be merged with `darken` (`source-over` darkens on every overlap)

### Shadow as a child of the sprite

![](docs/images/card-pit-child.gif)

The right character lifts its shadow along with the sprite. The gap between shadow and body never changes, so you cannot read the jump height.

### Doubling the shadow

![](docs/images/card-pit-double-en.png)

Adding a blob under a skewed shadow "for grounding" reads as two shadows. A skewed shadow already starts at the feet, so it looks grounded on its own.

---

## Night lighting

1. Fill a light-map canvas with ambient `rgb(48,54,104)`.
2. Draw radial gradients for the lantern and the fairy with `lighter` (additive).
3. `multiply` the light map over the scene.
4. Add small halos around the lights with `lighter`.

The lantern flickers slightly, driven by two summed sines. Night works with every technique, so you can see the fixed-light limitation: the light moves, the shadows don't.

![Night](docs/images/stage-dynamic-night.png)

---

## Procedural pixel art

The project uses no image files. Everything is drawn pixel by pixel in `js/art.js`.

| Piece | What it does |
| --- | --- |
| `PixelGrid` | Grid of per-pixel colors with `rect` / `ellipse` / `line` (Bresenham) / `outline` |
| `shadedEllipse` | Picks one of 4 tones from the dot product of a sphere normal and an upper-left light. Tone edges are blended with a 2×2 Bayer dither |
| `outline` | Paints transparent pixels that touch an opaque pixel (4-neighborhood) with the outline color |
| Hero | Hat, feather, cape, staff and gem are drawn per body part. 6 walk frames, 4 idle frames, 1 jump frame |
| Slime, fairy | Frames are generated from squash and wing-flap parameters |
| Trees, rocks, bushes | A seeded RNG (mulberry32) places leaf texture, fruit and moss |
| Ground | 2-octave value noise sets the grass tones, and a sine-curved dirt path runs through it, scattered with grass tufts, flowers and pebbles |

Shadows are derived from frame alpha, so changing the art never requires new shadow assets.

---

## Project layout

```
index.html          page (UI, explainer cards)
css/style.css       styles
js/art.js           procedural pixel art (sprites, ground)
js/shadows.js       ★ the four shadow techniques (Blob / Drop / Skewed / Dynamic)
js/world.js         entities (hero, slimes, fairy, props), render pipeline, debug overlay
js/i18n.js          Japanese / English strings
js/main.js          UI, main stage, 2×2 compare, explainer cards, capture API
tools/serve.mjs     static dev server
tools/capture.mjs   README image generation (puppeteer-core + Chrome)
tools/make_gifs.py  numbered PNGs -> GIF (Pillow)
docs/images/        README images
```

There is no build step. The code is plain JavaScript loaded with regular `<script>` tags, so opening `index.html` directly also works.

---

## Run locally / regenerate images

```bash
node tools/serve.mjs
```

Then open http://localhost:8777/.

README images are captured through the `window.__lab` API on a page opened with `?capture=1`. In that mode the simulation advances in fixed steps.

```bash
cd tools && npm install
```

```bash
node tools/capture.mjs
```

```bash
python3 tools/make_gifs.py
```

URL parameters: `?mode=blob|drop|skewed|dynamic|compare`, `&night=1`, `&debug=0`, `&auto=1`, `&lang=en`

---

## Differences from the article

| Topic | Article (Godot 4.6) | This lab (Canvas 2D) |
| --- | --- | --- |
| Multiply | `canvas_item` shader with `blend_mul` | `globalCompositeOperation = 'multiply'` |
| Silhouette | `mix(1, shade, alpha)` in a shader | Cached canvas cut out with `destination-in` |
| Skew transform | `draw_set_transform_matrix(Transform2D)` | `ctx.transform(1, 0, -sx, -sy, lift·sx, lift·sy)` |
| Overlapping shadows | — | White shadow layer with `darken`, multiplied once (added) |
| Dynamic strength | — | Fades with distance to the light (added) |
| Signs | The article's matrix notation | Signs rearranged so shadows always point away from the light |
| Art | The article's assets | Fully procedural, original art |

## License

[MIT](LICENSE). The shadow techniques and numbers come from the SpriteCook article above. The code and art are original to this repository.
