# chizuui.com

Commission portfolio of Akamiya Chizui. Plain HTML, CSS and JavaScript on GitHub Pages: no build step and no runtime dependencies.

## Run it locally

1. `npm ci`
2. `npm run dev`
3. Open `http://127.0.0.1:4173/` (not the file itself: browsers block modules on `file://`)

## Change things

| What | Where |
| --- | --- |
| Commissions open or closed | `data-commissions` on `<html>` in `index.html` |
| Prices and extras | the `#request` form in `index.html`: `data-base` on a service, `data-price` on an extra. Update the visible text beside it too |
| Artwork, order, names, links | the `.wall` list in `index.html`. The hero picker and the viewer are built from it |
| Page colours for a piece | `data-theme` on its link, and the matching palette at the top of `style.css` |

To add artwork, put the original in `Assets/Poster/` (4:5) or `Assets/Other/` (16:9), run
`python tools/prepare-previews.py` (needs Pillow), and add a list item. A service without
`data-base` is shown as quoted per piece.

If you change a file, raise its `?v=` number in `index.html` (or in `script.js` for `hero.js`) so returning visitors get it.
`Assets/cover.jpg` is the 1200 × 630 image shown when the link is shared.

## How the animation works

- The opening is `playOpening()` in `script.js`. A line in the `<head>` covers the page before the first paint; the timings and the order of the blocks are at the top of the function. It is skipped by any input, for links like `/#request`, when animation is paused, and when the page took over 2.5 seconds to start.
- `hero.js` draws the hero artwork with one WebGL 2 shader. Each block is either empty, a flat colour or the real image. It reads its position from `.hero-art`, so layout stays in CSS.
- Tiles in the wall sharpen from a few blocks using a small 2D canvas.
- Animation is on by default, also when the system asks for reduced motion. "Pause animation" turns it off and is remembered. Only smooth scrolling follows the system setting.
- Without WebGL the plain image shows. Without JavaScript the work, prices and links still work.

## Tests

`npx playwright install chromium` once, then `npm run check` and `npm test`.
The tests use Chromium only, so Safari and Firefox need a manual look.
