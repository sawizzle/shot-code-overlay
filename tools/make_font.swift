// make_font.swift: bakes Russo One into font_russo.js for png.js (the pure-JS shot ID overlay renderer).
//
//   swiftc -O tools/make_font.swift -o /tmp/make_font && /tmp/make_font font_russo.js
//
// For each of the two overlay lines it rasterizes ASCII 33-126 with CoreText, the same way the reference
// renderer (render.swift: NSBitmapImageRep + CTLineDraw, white on clear) does, and stores 8-bit coverage
// bitmaps plus metrics. The baseline of each line is drawn at the same fractional height as in the reference, so
// whatever CoreGraphics does with that fraction is baked into the bitmaps:
//   main line: cap height 35.55 px, baseline 35.55 px below the cap top (y)        -> phase .55
//   sub  line: cap height 19.6 px,  baseline 59.6 + 19.6 = 79.2 px below y         -> phase .2
// Measured on macOS 26.5: in this kind of bitmap context CoreGraphics snaps every glyph origin to a coarse grid,
//   y: whole pixels, floor(y + 0.001);  x: floor((x + 0.001) * N) / N with N sub-pixel steps that depend on the
//   font size (N = 1 at the main size, N = 2 at the sub size, 3 at 14 px).
// The generator measures N for each line and bakes N bitmaps per glyph (pen x at 0, 1/N, ...); png.js applies the
// same snapping rule to the pen x of every glyph, so its output matches the reference pixel for pixel.
// CoreGraphics also anti-aliases black text differently from white text (the coverage masks are not the same,
// by up to 92/255 on single pixels at the sub size), so every glyph is baked twice: drawn in white (the text)
// and drawn in black (the shadow; png.js multiplies that coverage by 0.82).
//
// Shared by both lines (font units, 1000 per em): the advance of 32-126 and the non-zero kerning pairs,
//   kern(a,b) = CTLine width of "ab" - adv(a) - adv(b).
// Per line, ink (white, black), phase and glyph: left (bitmap left edge minus the whole-pixel part of the pen x), top (bitmap top row minus row y, where y is
// the main line's cap top; for the sub line this already includes the 59.6 px line offset), width, height.
// Bitmaps: all glyphs of a line concatenated row by row, run-length coded (a 0 or 255 byte is followed by a
// count byte 1-255, any other byte stands for itself), then base64.
import AppKit
import CoreText

let fontName = "RussoOne-Regular"
let FIRST = 33, LAST = 126

struct LineSpec { let key: String; let cap: Double; let baseline: Double; let shadow: Int }
let specs = [
  LineSpec(key: "main", cap: 35.55, baseline: 35.55, shadow: 4),
  LineSpec(key: "sub", cap: 19.6, baseline: 59.6 + 19.6, shadow: 2),
]

guard CommandLine.arguments.count > 1 else { print("usage: make_font out.js"); exit(2) }
let outPath = CommandLine.arguments[1]
guard let f100 = NSFont(name: fontName, size: 100) else { print("font \(fontName) is not installed"); exit(1) }

func fontFor(cap: CGFloat) -> NSFont {   // same as render.swift
  return NSFont(name: fontName, size: 100 * cap / f100.capHeight)!
}
func chr(_ c: Int) -> String { return String(UnicodeScalar(UInt8(c))) }
func lineWidth(_ s: String, _ f: NSFont) -> Double {
  let l = CTLineCreateWithAttributedString(NSAttributedString(string: s, attributes: [.font: f]))
  return Double(CTLineGetTypographicBounds(l, nil, nil, nil))
}
func num(_ v: Double, _ places: Int = 5) -> String {
  var s = String(format: "%.\(places)f", v)
  if s.contains(".") {
    while s.hasSuffix("0") { s.removeLast() }
    if s.hasSuffix(".") { s.removeLast() }
  }
  if s == "-0" { s = "0" }
  return s
}

// one reusable cell, same bitmap type as the reference
let CW = 200, CH = 240, PENX = 60, BROW = 140   // pen x and the whole-pixel part of the baseline row (from the top)
let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: CW, pixelsHigh: CH, bitsPerSample: 8, samplesPerPixel: 4,
                           hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
let gctx = NSGraphicsContext(bitmapImageRep: rep)!

struct Glyph { var left = 0; var top = 0; var w = 0; var h = 0; var px = [UInt8]() }

// Alpha of the whole cell with the string drawn at pen x = PENX + xfrac, baseline at the line's phase.
func cell(_ s: String, _ f: NSFont, _ spec: LineSpec, _ xfrac: Double, _ color: NSColor = .white) -> [UInt8] {
  let frac = spec.baseline - spec.baseline.rounded(.down)   // .55 / .2
  let cg = gctx.cgContext
  NSGraphicsContext.saveGraphicsState()
  NSGraphicsContext.current = gctx
  cg.clear(CGRect(x: 0, y: 0, width: CW, height: CH))
  let str = NSAttributedString(string: s, attributes: [.font: f, .foregroundColor: color])
  let line = CTLineCreateWithAttributedString(str)
  cg.textPosition = CGPoint(x: CGFloat(PENX) + CGFloat(xfrac), y: CGFloat(CH) - (CGFloat(BROW) + CGFloat(frac)))
  CTLineDraw(line, cg)
  cg.flush()
  NSGraphicsContext.restoreGraphicsState()
  let data = rep.bitmapData!, bpr = rep.bytesPerRow
  var out = [UInt8](repeating: 0, count: CW * CH)
  for y in 0..<CH { for x in 0..<CW { out[y * CW + x] = data[y * bpr + x * 4 + 3] } }
  return out
}

func rasterize(_ s: String, _ f: NSFont, _ spec: LineSpec, _ xfrac: Double, _ color: NSColor) -> Glyph {
  let a = cell(s, f, spec, xfrac, color)
  var x0 = CW, x1 = -1, y0 = CH, y1 = -1
  for y in 0..<CH { for x in 0..<CW where a[y * CW + x] != 0 {
    if x < x0 { x0 = x }; if x > x1 { x1 = x }; if y < y0 { y0 = y }; if y > y1 { y1 = y }
  } }
  var g = Glyph()
  if x1 < 0 { return g }
  if x0 == 0 || y0 == 0 || x1 == CW - 1 || y1 == CH - 1 { print("glyph \(s) touches the cell edge; enlarge the cell"); exit(1) }
  g.left = x0 - PENX
  g.top = y0 - (BROW - Int(spec.baseline.rounded(.down)))   // row y (main cap top) sits at BROW - floor(baseline)
  g.w = x1 - x0 + 1; g.h = y1 - y0 + 1
  g.px.reserveCapacity(g.w * g.h)
  for y in y0...y1 { for x in x0...x1 { g.px.append(a[y * CW + x]) } }
  return g
}

// Number of horizontal sub-pixel steps CoreGraphics uses at this size, checked against the snapping rule
// floor((x + 0.001) * N) / N on a few glyphs.
func phaseCount(_ f: NSFont, _ spec: LineSpec) -> Int {
  var n = 1
  var last = cell("H", f, spec, 0.0005)
  for i in 1..<250 { let c = cell("H", f, spec, Double(i) / 250 + 0.0005); if c != last { n += 1; last = c } }
  for s in ["H", "O", "7", "/", "g"] {
    for k in 0..<n {
      let lo = Double(k) / Double(n), hi = Double(k + 1) / Double(n)
      let mid = cell(s, f, spec, lo + 0.25 / Double(n))
      if cell(s, f, spec, lo - 0.0009) != mid || cell(s, f, spec, hi - 0.0011) != mid {
        print("CoreGraphics does not snap glyphs the expected way at size \(f.pointSize) (glyph \(s), step \(k) of \(n))"); exit(1)
      }
      if n > 1 && cell(s, f, spec, hi - 0.0009) == mid && s == "H" { print("phase step \(k) of \(n) is wider than expected"); exit(1) }
    }
  }
  return n
}

func rle(_ src: [UInt8]) -> [UInt8] {
  var out = [UInt8](); var i = 0
  while i < src.count {
    let v = src[i]
    if v == 0 || v == 255 {
      var n = 1
      while i + n < src.count && src[i + n] == v && n < 255 { n += 1 }
      out.append(v); out.append(UInt8(n)); i += n
    } else { out.append(v); i += 1 }
  }
  return out
}

let upm = Double(CTFontGetUnitsPerEm(f100))
func units(_ px: Double, _ f: NSFont, _ what: String) -> Int {
  let u = px * upm / Double(f.pointSize)
  if abs(u - u.rounded()) > 1e-6 { print("\(what): \(u) is not a whole number of font units"); exit(1) }
  return Int(u.rounded())
}
// advances and kerning in font units; must be the same for both sizes
var advUnits = [[Int]](), kernUnits = [[Int]]()
for spec in specs {
  let f = fontFor(cap: CGFloat(spec.cap))
  var adv = [Double](repeating: 0, count: 128)
  for c in 32...LAST { adv[c] = lineWidth(chr(c), f) }
  advUnits.append((32...LAST).map { units(adv[$0], f, "advance of \(chr($0))") })
  var k = [Int]()
  for a in 32...LAST { for b in 32...LAST {
    let l = CTLineCreateWithAttributedString(NSAttributedString(string: chr(a) + chr(b), attributes: [.font: f]))
    if CTLineGetGlyphCount(l) != 2 { print("ligature for \(chr(a))\(chr(b)); not supported"); exit(1) }
    let d = lineWidth(chr(a) + chr(b), f) - adv[a] - adv[b]
    if abs(d) > 1e-6 { k.append(a * 128 + b); k.append(units(d, f, "kern \(chr(a))\(chr(b))")) }
  } }
  kernUnits.append(k)
}
if advUnits[0] != advUnits[1] || kernUnits[0] != kernUnits[1] { print("advances / kerning differ between the two sizes"); exit(1) }

var js = "// font_russo.js: GENERATED by tools/make_font.swift, do not edit by hand.\n"
js += "// Russo One (RussoOne-Regular, SIL Open Font License 1.1) baked for the shot ID overlays: 8-bit coverage bitmaps\n"
js += "// for ASCII 33-126 at the two line sizes, with the baseline phase of each line baked in. Data only.\n"
js += "// adv = advance of 32..126 in font units (upm per em); kern = [a*128+b, units, ...] non-zero pairs.\n"
js += "// lines.<key>: cap = cap height px, size = font size px (px per em), baseline = px below y (the main line's cap\n"
js += "//   top), shadow = drop shadow offset px, phases = N horizontal sub-pixel steps (pen x fraction k/N),\n"
js += "//   g = [left, top, width, height] for glyphs 33..126 drawn white at phase 0, then white phase 1, ..., then the\n"
js += "//   same drawn black (the shadow mask) (left from the whole-pixel pen x, top from row y), bits = base64 of the\n"
js += "//   run-length coded bitmaps in the same order (0 or 255 is followed by a count byte, other bytes are literal).\n"
js += "(function (root) {\n  \"use strict\";\n  var ShotFont = {\n"
js += "    name: \"\(fontName)\", license: \"SIL Open Font License 1.1\", format: 4, first: \(FIRST), last: \(LAST), upm: \(Int(upm)), shadowAlpha: 0.82,\n"
js += "    adv: [\(advUnits[0].map { String($0) }.joined(separator: ","))],\n"
js += "    kern: [\(kernUnits[0].map { String($0) }.joined(separator: ","))],\n"
js += "    lines: {\n"
for spec in specs {
  let f = fontFor(cap: CGFloat(spec.cap))
  let phases = phaseCount(f, spec)
  var metrics = [String](); var raw = [UInt8]()
  for color in [NSColor.white, NSColor.black] {
    for p in 0..<phases {
      for c in FIRST...LAST {
        let g = rasterize(chr(c), f, spec, (Double(p) + 0.25) / Double(phases), color)
        if g.w == 0 { print("glyph \(chr(c)) is empty"); exit(1) }
        metrics.append("\(g.left),\(g.top),\(g.w),\(g.h)")
        raw += g.px
      }
    }
  }
  let packed = rle(raw)
  let b64 = Data(packed).base64EncodedString()
  js += "      \(spec.key): {\n"
  js += "        cap: \(num(spec.cap)), size: \(String(format: "%.17g", Double(f.pointSize))), baseline: \(num(spec.baseline)), shadow: \(spec.shadow), phases: \(phases),\n"
  js += "        g: [\(metrics.joined(separator: ", "))],\n"
  js += "        rawBytes: \(raw.count),\n"
  js += "        bits: \"\(b64)\"\n"
  js += "      },\n"
  print("\(spec.key): size \(f.pointSize) cap \(f.capHeight) x phases \(phases) raw \(raw.count) rle \(packed.count) b64 \(b64.count)")
}
print("kern pairs \(kernUnits[0].count / 2)")
js += "    }\n  };\n"
js += "  if (typeof module !== \"undefined\" && module.exports) module.exports = ShotFont;\n"
js += "  if (root) root.ShotFont = ShotFont;\n"
js += "  if (typeof window !== \"undefined\" && window !== root) window.ShotFont = ShotFont;\n"
js += "})(typeof self !== \"undefined\" ? self : typeof window !== \"undefined\" ? window : typeof globalThis !== \"undefined\" ? globalThis : this);\n"
try! js.write(toFile: outPath, atomically: true, encoding: .utf8)
print("wrote \(outPath) (\(js.utf8.count) bytes)")
