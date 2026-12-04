# Shot ID overlay PNGs in pure JavaScript (`png.js` + `font_russo.js`)

Makes the 1920x1080 transparent "shot ID" overlay (two lines of white Russo One, hard black drop shadow) inside the
UXP panel: no canvas, no Node, no zlib, no packages. For the same text the pixels are **identical** to the
Swift/CoreText reference renderer it was checked against (that reference is not part of this repository).

## Files
| file | what |
| --- | --- |
| `png.js` | renderer + PNG encoder (CRC32, Adler32, zlib stream, DEFLATE with dynamic Huffman codes). Global `ShotPng`. |
| `font_russo.js` | generated data: Russo One (SIL OFL 1.1) glyph bitmaps for ASCII 33-126 at the two sizes, advances, kerning. Global `ShotFont`. Load it before `png.js`. |
| `tools/make_font.swift` | generator for `font_russo.js` (CoreText; needs `/Library/Fonts/RussoOne-Regular.ttf`). |
| `tools/check_png.py` | stdlib PNG checker / decoder / comparer (`python3 -I`). |
| `tools/jsc_render.js` | jsc helper that prints one PNG as base64. |
| `test/png.test.js` | unit tests (jsc or Node). |
| `tools/sample.png` | sample output. |

## API
```js
ShotPng.DEFAULTS                       // { width: 1920, height: 1080, x: 72, y: 59 }
ShotPng.render({ code, sub, x, y, width, height })      // -> Uint8Array: a complete PNG file (RGBA 8 bit, straight alpha)
ShotPng.layout({ code, sub, x, y, width, height })      // -> { w, h, x, y }: pixel box of the text with shadows, not clipped
ShotPng.renderRGBA(opts)               // -> { width, height, data: Uint8Array } straight-alpha RGBA
ShotPng.encode(rgba, width, height)    // any RGBA image -> PNG bytes
ShotPng.toBase64(bytes), ShotPng.fromBase64(text), ShotPng.crc32, ShotPng.adler32, ShotPng.deflateRaw
```
- `x` = left edge (pen start) of both lines, `y` = cap top of the main line; the sub line's cap top is `y + 59.6`.
  Whole pixels; fractions are rounded. Any integers work, text that leaves the canvas is clipped.
- The box from `layout()` starts at the first inked pixel, which is usually `x + 1` or `x + 2` (side bearing) and can
  be `x - 1` (A, V, ...). To right-align: `x += wantedRight - (box.x + box.w)`.
- `sub` empty / missing: main line only. Characters outside ASCII 32-126 are drawn as `?`.
- `render()` returns an array that owns its buffer exactly, so `png.buffer` can be written to a file as is.
- Sizes are fixed (cap heights 35.55 and 19.6 px); `width` / `height` only change the canvas.

## Regenerate the font
```sh
swiftc -O tools/make_font.swift -o /tmp/make_font && /tmp/make_font font_russo.js
```
The output is deterministic. Afterwards run the tests; the test has an RGBA fingerprint of the
typical overlay that will change if CoreGraphics ever renders the glyphs differently.

## Test and verify
```sh
/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc test/jsc_shim.js font_russo.js png.js test/png.test.js
python3 -I tools/check_png.py info tools/sample.png
python3 -I tools/check_png.py compare ours.png reference.png diff.png
```
The test carries its own small inflate, so it checks chunk CRCs, the zlib header, Adler-32, complete Huffman codes
and that the PNG decodes to exactly `renderRGBA()`, plus layout, clipping, empty sub, `?` fallback, determinism.

## How the reference look is matched (measured on macOS 26.5)
What CoreGraphics really does in the reference's bitmap context, and what `make_font.swift` / `png.js` copy:
1. **Glyph origins are snapped**, not sub-pixel positioned: y to whole pixels `floor(y + 0.001)`; x to
   `floor((x + 0.001) * N) / N` with N = 1 at the main size and N = 2 at the sub size. So the main baseline really
   sits 95 px and the sub baseline 139 px from the top (not 94.55 / 138.2). The generator draws every glyph at the
   reference's fractional baseline, so this is baked in; it measures N and bakes N bitmaps per glyph; `png.js`
   keeps the pen in whole font units (advance + kerning, exact) and applies the same snap.
2. **Black text is anti-aliased differently from white text** (up to 92/255 on single pixels at the sub size), so
   every glyph is baked twice: white mask for the text, black mask for the shadow.
3. **8-bit compositing** (fitted on about 16,000 measured cases, all matched): shadow alpha
   `s = (mask * 209 + 127) div 255`; shadow over dst `dst = s + (dst * (255 - s) + 127) div 255`; white over dst
   `dst = mask + (dst * (255 - mask)) div 255`; PNG colour `round(255 * white / alpha)`.

Font data: advances and 331 kerning pairs in font units (1000 per em), bitmaps run-length coded then base64.

## PNG encoder
Rows with ink use filter 2 (Up), blank rows filter 0. DEFLATE: one-byte runs as distance-1 matches plus a small
hash-chain LZ77, dynamic Huffman blocks of up to 65,536 symbols. A blank 1920x1080 frame is about 8 KB; a typical
overlay about 40 KB.
