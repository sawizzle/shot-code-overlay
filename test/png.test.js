// Tests for png.js (shot ID overlay PNG renderer). Runs under macOS jsc (no Node needed):
//   jsc test/jsc_shim.js font_russo.js png.js test/png.test.js
// or with Node: node test/png.test.js
var assert = (typeof require === "function") ? require("assert") : assert;
var P = (typeof require === "function") ? require("../png.js") : ShotPng;
var log = (typeof print === "function") ? print : console.log;

var MAIN = "SHOW_023_0010";
var SUB = "A001C003_240131_R1AB_REEL_02_TAKE_04.MOV";

// ---------------------------------------------------------------- test-only helpers
function bytes(str) { var a = new Uint8Array(str.length); for (var i = 0; i < str.length; i++) a[i] = str.charCodeAt(i) & 255; return a; }
function same(a, b) { if (a.length !== b.length) return false; for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; }
function u32(b, p) { return ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0; }

// Minimal inflate (stored, fixed and dynamic blocks), only used to check the encoder. Also checks that every
// Huffman code set is complete.
function inflateRaw(src, expected) {
  var pos = 0, bitBuf = 0, bitCnt = 0, out = new Uint8Array(expected), op = 0;
  function bits(n) {
    while (bitCnt < n) { if (pos >= src.length) throw new Error("inflate: out of input"); bitBuf |= src[pos++] << bitCnt; bitCnt += 8; }
    var v = bitBuf & ((1 << n) - 1); bitBuf >>>= n; bitCnt -= n; return v;
  }
  function build(lens, n, what) {
    var count = new Int32Array(16), offs = new Int32Array(16), symbol = new Int32Array(n), i, left = 1;
    for (i = 0; i < n; i++) count[lens[i]]++;
    count[0] = 0;
    for (i = 1; i < 16; i++) { left = left * 2 - count[i]; if (left < 0) throw new Error("inflate: over-subscribed " + what); }
    if (left !== 0) throw new Error("inflate: incomplete " + what);
    for (i = 1; i < 15; i++) offs[i + 1] = offs[i] + count[i];
    for (i = 0; i < n; i++) if (lens[i]) symbol[offs[lens[i]]++] = i;
    return { count: count, symbol: symbol };
  }
  function decode(h) {
    var code = 0, first = 0, index = 0, len, cnt;
    for (len = 1; len <= 15; len++) {
      code |= bits(1); cnt = h.count[len];
      if (code - cnt < first) return h.symbol[index + (code - first)];
      index += cnt; first += cnt; first <<= 1; code <<= 1;
    }
    throw new Error("inflate: bad code");
  }
  var LB = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  var LE = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  var DB = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
  var DE = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  var ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
  var last, type, i, n, sym, len, dist, ll, dd, lens, hlit, hdist, hclen, cl, prev, rep, blocks = 0;
  do {
    last = bits(1); type = bits(2); blocks++;
    if (type === 0) {
      bitBuf = 0; bitCnt = 0;
      n = src[pos] | (src[pos + 1] << 8); if ((n ^ 0xffff) !== (src[pos + 2] | (src[pos + 3] << 8))) throw new Error("inflate: bad stored block");
      pos += 4; for (i = 0; i < n; i++) out[op++] = src[pos++];
      continue;
    }
    if (type === 3) throw new Error("inflate: bad block type");
    if (type === 1) {
      lens = new Uint8Array(288);
      for (i = 0; i < 288; i++) lens[i] = i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8;
      ll = build(lens, 288, "fixed"); lens = new Uint8Array(30); for (i = 0; i < 30; i++) lens[i] = 5;
      dd = { count: new Int32Array(16), symbol: new Int32Array(30) }; dd.count[5] = 30; for (i = 0; i < 30; i++) dd.symbol[i] = i;
    } else {
      hlit = bits(5) + 257; hdist = bits(5) + 1; hclen = bits(4) + 4;
      if (hlit > 286 || hdist > 30) throw new Error("inflate: too many codes");
      lens = new Uint8Array(19);
      for (i = 0; i < hclen; i++) lens[ORDER[i]] = bits(3);
      cl = build(lens, 19, "code length code");
      lens = new Uint8Array(hlit + hdist); i = 0;
      while (i < hlit + hdist) {
        sym = decode(cl);
        if (sym < 16) { lens[i++] = sym; continue; }
        prev = 0;
        if (sym === 16) { if (i === 0) throw new Error("inflate: repeat with no length"); prev = lens[i - 1]; rep = 3 + bits(2); }
        else if (sym === 17) rep = 3 + bits(3);
        else rep = 11 + bits(7);
        if (i + rep > hlit + hdist) throw new Error("inflate: too many lengths");
        while (rep-- > 0) lens[i++] = prev;
      }
      if (!lens[256]) throw new Error("inflate: no end-of-block code");
      ll = build(lens.subarray(0, hlit), hlit, "literal/length code");
      dd = build(lens.subarray(hlit), hdist, "distance code");
    }
    for (;;) {
      sym = decode(ll);
      if (sym < 256) { if (op >= expected) throw new Error("inflate: too much output"); out[op++] = sym; continue; }
      if (sym === 256) break;
      sym -= 257; if (sym >= 29) throw new Error("inflate: bad length symbol");
      len = LB[sym] + bits(LE[sym]);
      sym = decode(dd); if (sym >= 30) throw new Error("inflate: bad distance symbol");
      dist = DB[sym] + bits(DE[sym]);
      if (dist > op) throw new Error("inflate: distance too far back");
      if (op + len > expected) throw new Error("inflate: too much output");
      for (i = 0; i < len; i++, op++) out[op] = out[op - dist];
    }
  } while (!last);
  if (op !== expected) throw new Error("inflate: got " + op + " bytes, expected " + expected);
  return { data: out, blocks: blocks, used: pos };
}

// Full structural check of a PNG made by png.js; returns the decoded RGBA and some facts.
function readPng(png) {
  var sig = [137, 80, 78, 71, 13, 10, 26, 10], i;
  for (i = 0; i < 8; i++) assert.strictEqual(png[i], sig[i], "PNG signature byte " + i);
  var p = 8, names = [], width = 0, height = 0, idat = null, len, type;
  while (p < png.length) {
    len = u32(png, p); type = String.fromCharCode(png[p + 4], png[p + 5], png[p + 6], png[p + 7]);
    assert.ok(p + 12 + len <= png.length, "chunk " + type + " runs past the end of the file");
    assert.strictEqual(P.crc32(png, p + 4, p + 8 + len), u32(png, p + 8 + len), "CRC of " + type);
    names.push(type);
    if (type === "IHDR") {
      assert.strictEqual(len, 13, "IHDR length");
      width = u32(png, p + 8); height = u32(png, p + 12);
      assert.deepStrictEqual([png[p + 16], png[p + 17], png[p + 18], png[p + 19], png[p + 20]], [8, 6, 0, 0, 0], "IHDR: 8 bit RGBA, no interlace");
    }
    if (type === "IDAT") idat = png.subarray(p + 8, p + 8 + len);
    p += 12 + len;
  }
  assert.strictEqual(p, png.length, "no bytes after the last chunk");
  assert.deepStrictEqual(names, ["IHDR", "IDAT", "IEND"], "chunks");
  // zlib wrapper: deflate, 32K window, header check, no preset dictionary
  assert.strictEqual(idat[0], 0x78, "zlib CMF");
  assert.strictEqual(((idat[0] << 8) | idat[1]) % 31, 0, "zlib header check");
  assert.strictEqual(idat[1] & 0x20, 0, "no preset dictionary");
  var stride = width * 4 + 1, r = inflateRaw(idat.subarray(2, idat.length - 4), stride * height);
  assert.strictEqual(r.used, idat.length - 6, "deflate stream uses every byte before the Adler-32");
  assert.strictEqual(P.adler32(r.data), u32(idat, idat.length - 4), "Adler-32 of the scanlines");
  var rgba = new Uint8Array(width * height * 4), y, x, f, s, d, filters = [0, 0, 0, 0, 0];
  for (y = 0; y < height; y++) {
    f = r.data[y * stride]; s = y * stride + 1; d = y * width * 4; filters[f]++;
    assert.ok(f === 0 || f === 2, "filter type " + f + " on row " + y);
    if (f === 0 || y === 0) for (x = 0; x < width * 4; x++) rgba[d + x] = r.data[s + x];
    else for (x = 0; x < width * 4; x++) rgba[d + x] = (r.data[s + x] + rgba[d + x - width * 4]) & 255;
  }
  return { width: width, height: height, data: rgba, blocks: r.blocks, filters: filters };
}
function inkBox(img) {
  var x0 = img.width, y0 = img.height, x1 = -1, y1 = -1, x, y;
  for (y = 0; y < img.height; y++) for (x = 0; x < img.width; x++) if (img.data[(y * img.width + x) * 4 + 3]) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
function px(img, x, y) { var i = (y * img.width + x) * 4; return [img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]]; }

// ---------------------------------------------------------------- checksums, base64
assert.strictEqual(P.crc32(bytes("123456789")), 0xcbf43926, "crc32 check value");
assert.strictEqual(P.crc32(bytes("IEND")), 0xae426082, "crc32 of IEND");
assert.strictEqual(P.crc32(bytes("")), 0, "crc32 of nothing");
assert.strictEqual(P.adler32(bytes("Wikipedia")), 0x11e60398, "adler32 check value");
assert.strictEqual(P.adler32(bytes("")), 1, "adler32 of nothing");
var big = new Uint8Array(200000); for (var bi = 0; bi < big.length; bi++) big[bi] = 255;
assert.strictEqual(P.adler32(big), ((function () { var a = 1, b = 0; for (var i = 0; i < 200000; i++) { a = (a + 255) % 65521; b = (b + a) % 65521; } return ((b << 16) | a) >>> 0; })()), "adler32 of a long run of 255 (no overflow)");
assert.strictEqual(P.toBase64(bytes("")), "");
assert.strictEqual(P.toBase64(bytes("f")), "Zg==");
assert.strictEqual(P.toBase64(bytes("fo")), "Zm8=");
assert.strictEqual(P.toBase64(bytes("foobar")), "Zm9vYmFy");
for (var bl = 0; bl < 70; bl++) {
  var bsrc = new Uint8Array(bl); for (var bk = 0; bk < bl; bk++) bsrc[bk] = (bk * 73 + bl * 31) & 255;
  assert.ok(same(P.fromBase64(P.toBase64(bsrc)), bsrc), "base64 round trip, " + bl + " bytes");
}

// ---------------------------------------------------------------- deflate round trips (checked with the inflate above)
function roundTrip(data, name) {
  var z = P.deflateRaw(data), r = inflateRaw(z, data.length);
  assert.ok(same(r.data, data), "deflate round trip: " + name);
  assert.strictEqual(r.used, z.length, "deflate stream length: " + name);
  return { size: z.length, blocks: r.blocks };
}
roundTrip(new Uint8Array(0), "empty");
roundTrip(bytes("a"), "one byte");
roundTrip(bytes("abc"), "three bytes");
roundTrip(bytes("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"), "short run");
roundTrip(bytes("abcabcabcabcabcabcabcabcabcabcabcabcabcabcabcabcabcabcabcabcabcabcabcabcabcabcabcabc"), "period 3");
for (var rl = 255; rl <= 266; rl++) {                         // run lengths around the 258 match limit
  var rd = new Uint8Array(rl + 2); rd[0] = 9; for (var rk = 1; rk <= rl; rk++) rd[rk] = 7; rd[rl + 1] = 9;
  roundTrip(rd, "run of " + rl);
}
for (var rl2 = 514; rl2 <= 520; rl2++) roundTrip(new Uint8Array(rl2), "zeros x" + rl2);
var seed = 2463534242;
function rnd() { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return seed >>> 0; }   // xorshift32
var noise = new Uint8Array(150000); for (var ni = 0; ni < noise.length; ni++) noise[ni] = rnd() & 255;
var rt = roundTrip(noise, "noise");                            // more than 65536 literals: several blocks
assert.ok(rt.blocks >= 2, "noise is written as more than one block");
var mixed = new Uint8Array(300000);
for (var mi = 0; mi < mixed.length; mi++) mixed[mi] = (mi % 9000 < 3000) ? 0 : (mi % 9000 < 6000) ? (rnd() & 3) * 85 : [255, 255, 255, 209][mi & 3];
roundTrip(mixed, "mixed runs, small alphabet and 4-byte pixels");
var far = new Uint8Array(70000); for (var fi = 0; fi < 300; fi++) { far[fi] = rnd() & 255; far[fi + 32768] = far[fi]; far[fi + 69000] = far[fi]; }
roundTrip(far, "matches at the edge of the 32K window");
var zr = roundTrip(new Uint8Array(1000003), "one million zeros");
assert.ok(zr.size < 1500, "one million zeros deflate to " + zr.size + " bytes");

// ---------------------------------------------------------------- defaults, layout
assert.deepStrictEqual(P.DEFAULTS, { width: 1920, height: 1080, x: 72, y: 59 }, "DEFAULTS");
var box = P.layout({ code: MAIN, sub: SUB });
// ink box of the sample strings (the renderer was checked pixel for pixel against a Swift/CoreText reference)
assert.deepStrictEqual(box, { w: 676, h: 89, x: 71, y: 58 }, "layout of the typical strings");
assert.deepStrictEqual(P.layout({ code: MAIN, sub: SUB, x: 72, y: 59, width: 1920, height: 1080 }), box, "defaults spelled out");
var moved = P.layout({ code: MAIN, sub: SUB, x: -500, y: 2000 });
assert.deepStrictEqual(moved, { w: box.w, h: box.h, x: box.x - 572, y: box.y + 1941 }, "layout moves with x / y and is not clipped");
var mainOnly = P.layout({ code: MAIN, sub: "" });
assert.deepStrictEqual(mainOnly, { w: 425, h: 51, x: 73, y: 58 }, "layout of the main line alone");
assert.deepStrictEqual(P.layout({ code: MAIN }), mainOnly, "sub missing");
assert.deepStrictEqual(P.layout({ code: MAIN, sub: null }), mainOnly, "sub null");
assert.deepStrictEqual(P.layout({ code: "", sub: "" }), { w: 0, h: 0, x: 72, y: 59 }, "nothing to draw");
assert.deepStrictEqual(P.layout({ code: "   ", sub: " " }), { w: 0, h: 0, x: 72, y: 59 }, "only spaces");
assert.deepStrictEqual(P.layout({ code: MAIN, sub: SUB, x: 72.4, y: "59" }), box, "x / y are rounded to whole pixels");
var longer = P.layout({ code: MAIN + "0", sub: "" });
assert.ok(longer.w > mainOnly.w + 20 && longer.w < mainOnly.w + 45 && longer.h === mainOnly.h, "one more digit makes the box one digit wider");
var subOnly = P.layout({ code: "", sub: SUB });
assert.ok(subOnly.y >= 59 + 55 && subOnly.y + subOnly.h === box.y + box.h && subOnly.w === box.w - (subOnly.x - box.x), "sub line sits below the main line");
// right / bottom alignment: move by the gap between the box and the frame edge
var want = { right: 1920 - 72, bottom: 1080 - 59 };
var al = P.layout({ code: MAIN, sub: SUB, x: 72 + (want.right - (box.x + box.w)), y: 59 + (want.bottom - (box.y + box.h)) });
assert.strictEqual(al.x + al.w, want.right, "right-aligned box"); assert.strictEqual(al.y + al.h, want.bottom, "bottom-aligned box");

// ---------------------------------------------------------------- the typical overlay
var t0 = Date.now();
var png = P.render({ code: MAIN, sub: SUB });
var ms = Date.now() - t0;
assert.ok(png instanceof Uint8Array, "render returns a Uint8Array");
assert.strictEqual(png.byteOffset, 0, "PNG bytes start at the beginning of their buffer");
assert.strictEqual(png.buffer.byteLength, png.length, "PNG buffer has no spare bytes (safe to write png.buffer)");
assert.ok(png.length < 150000, "typical overlay PNG is " + png.length + " bytes");
assert.ok(ms < 1500, "render took " + ms + " ms");
var dec = readPng(png);
assert.strictEqual(dec.width, 1920); assert.strictEqual(dec.height, 1080);
var img = P.renderRGBA({ code: MAIN, sub: SUB });
assert.strictEqual(img.width, 1920); assert.strictEqual(img.height, 1080); assert.strictEqual(img.data.length, 1920 * 1080 * 4);
assert.ok(same(dec.data, img.data), "the PNG decodes to exactly renderRGBA()");
assert.deepStrictEqual(inkBox(img), { x: box.x, y: box.y, w: box.w, h: box.h }, "ink box of the pixels = layout()");
var inkRows = 0;
for (var ry = 0; ry < 1080; ry++) { for (var rx = 0; rx < 1920; rx++) if (img.data[(ry * 1920 + rx) * 4 + 3]) { inkRows++; break; } }
assert.strictEqual(dec.filters[2], inkRows, "filter Up on the rows with ink only");
assert.strictEqual(dec.filters[0], 1080 - inkRows, "filter None on blank rows");
assert.ok(inkRows > 70 && inkRows <= box.h, "rows with ink: " + inkRows);
// Pixel-exact fingerprint of the sample strings, taken from this renderer after it was checked RGBA byte for byte
// against a Swift/CoreText reference (macOS 26.5). It changes if font_russo.js is regenerated differently.
assert.strictEqual(P.crc32(img.data), 0xb4e305b1, "RGBA fingerprint of the typical overlay");
// look: solid white inside a stem, shadow at 0.82 (209), nothing elsewhere, grey only (r = g = b)
var solid = 0, shadowOnly = 0, grey = true, ii;
for (ii = 0; ii < img.data.length; ii += 4) {
  if (img.data[ii + 3] === 255 && img.data[ii] === 255) solid++;
  if (img.data[ii + 3] === 209 && img.data[ii] === 0) shadowOnly++;
  if (img.data[ii] !== img.data[ii + 1] || img.data[ii] !== img.data[ii + 2]) grey = false;
  if (img.data[ii + 3] === 0 && (img.data[ii] || img.data[ii + 1] || img.data[ii + 2])) grey = false;
}
assert.strictEqual(solid, 14680, "solid white pixels of the sample strings");
assert.ok(shadowOnly > 3000, "plain shadow pixels at alpha 209: " + shadowOnly);
assert.ok(grey, "pixels are grey and transparent pixels are 0,0,0,0");
assert.deepStrictEqual(px(img, 0, 0), [0, 0, 0, 0], "corner is transparent");
assert.deepStrictEqual(px(img, 90, 80), [255, 255, 255, 255], "inside the first letter");
assert.deepStrictEqual(px(img, 1919, 1079), [0, 0, 0, 0], "far corner is transparent");

// determinism
assert.ok(same(P.render({ code: MAIN, sub: SUB }), png), "same input, same bytes");
assert.ok(same(P.encode(img.data, 1920, 1080), png), "encode(renderRGBA()) = render()");

// ---------------------------------------------------------------- shadows: main +4,+4 and sub +2,+2
function shadowShift(o, s) {
  // lowest alpha found s pixels down-right of a solid white pixel
  var im = P.renderRGBA(o), x, y, min = 255, n = 0, a;
  for (y = 0; y < im.height - s; y++) for (x = 0; x < im.width - s; x++) {
    if (im.data[(y * im.width + x) * 4 + 3] === 255 && im.data[(y * im.width + x) * 4] === 255) {
      n++; a = im.data[((y + s) * im.width + x + s) * 4 + 3]; if (a < min) min = a;
    }
  }
  return n > 100 ? min : -1;
}
var mainLine = { code: "H_0", sub: "", width: 200, height: 130 }, subLine = { code: "", sub: "H_0", width: 200, height: 160 };
assert.ok(shadowShift(mainLine, 4) >= 150, "main shadow covers 4 px down-right");
assert.strictEqual(shadowShift(mainLine, 5), 0, "main shadow stops at 4 px");
assert.ok(shadowShift(subLine, 2) >= 150, "sub shadow covers 2 px down-right");
assert.strictEqual(shadowShift(subLine, 3), 0, "sub shadow stops at 2 px");
var hm = inkBox(P.renderRGBA({ code: "H", sub: "", x: 20, y: 20, width: 120, height: 100 }));
assert.deepStrictEqual([hm.y, hm.h], [19, 37 + 4], "main cap H: rows 19..55 plus the 4 px shadow (cap height 35.55 at y = 20)");
var hs = inkBox(P.renderRGBA({ code: "", sub: "H", x: 20, y: 20, width: 120, height: 130 }));
assert.ok(hs.y >= 79 && hs.y <= 80 && hs.h >= 22 && hs.h <= 23, "sub cap H starts 59.6 px below y and is 19.6 px + 2 px shadow tall: " + JSON.stringify(hs));

// ---------------------------------------------------------------- clipping
var ref = P.renderRGBA({ code: MAIN, sub: SUB, x: 200, y: 100, width: 1800, height: 300 });
function clipCase(x, y, w, h) {
  var o = { code: MAIN, sub: SUB, x: x, y: y, width: w, height: h }, im = P.renderRGBA(o), cx, cy, a, b, k, ink = 0;
  for (cy = 0; cy < h; cy++) for (cx = 0; cx < w; cx++) {
    a = (cy * w + cx) * 4;
    var rx = cx - x + 200, ry = cy - y + 100;
    if (rx >= 0 && ry >= 0 && rx < 1800 && ry < 300) { b = (ry * 1800 + rx) * 4; for (k = 0; k < 4; k++) if (im.data[a + k] !== ref.data[b + k]) return "pixel " + cx + "," + cy + " differs"; }
    else if (im.data[a + 3]) return "ink where there should be none at " + cx + "," + cy;
    if (im.data[a + 3]) ink++;
  }
  var d = readPng(P.render(o));
  if (!same(d.data, im.data)) return "PNG does not decode to renderRGBA";
  return ink;
}
var c1 = clipCase(-40, -20, 300, 80); assert.ok(c1 > 1000, "clipped at the left and top: " + c1);
var c2 = clipCase(250, 60, 300, 80); assert.ok(c2 > 500, "clipped at the right and bottom: " + c2);
var c3 = clipCase(-600, -70, 64, 48); assert.ok(c3 > 100, "a window in the middle of the sub line: " + c3);
assert.strictEqual(clipCase(5000, 5000, 64, 48), 0, "far off to the right: blank");
assert.strictEqual(clipCase(-5000, -5000, 64, 48), 0, "far off to the left: blank");
assert.strictEqual(clipCase(72, 59, 1, 1), 0, "1x1 canvas");
assert.ok(clipCase(-8, 2, 1, 1) >= 0, "1x1 canvas inside a glyph");
var blank = P.render({ code: MAIN, sub: SUB, x: 99999, y: -99999 });
var blankDec = readPng(blank);
assert.strictEqual(inkBox(blankDec), null, "off-canvas text gives a blank frame");
assert.ok(blank.length < 12000, "blank 1920x1080 PNG is " + blank.length + " bytes");
assert.ok(same(P.render({ code: "", sub: "" }), blank), "no text gives the same blank frame");

// ---------------------------------------------------------------- empty sub, unknown characters
var small = { width: 760, height: 160 };
function rgbaOf(code, sub) { return P.renderRGBA({ code: code, sub: sub, width: small.width, height: small.height }).data; }
assert.ok(same(rgbaOf(MAIN, ""), rgbaOf(MAIN, undefined)), "empty sub = no sub");
assert.ok(!same(rgbaOf(MAIN, ""), rgbaOf(MAIN, "X")), "a sub line adds ink");
var onlyMain = inkBox(P.renderRGBA({ code: MAIN, sub: "", width: small.width, height: small.height }));
assert.deepStrictEqual(onlyMain, { x: 73, y: 58, w: 425, h: 51 }, "main line alone: ink box");
assert.ok(same(rgbaOf("AéB☃C", "x\ty\u0000z\u007f"), rgbaOf("A?B?C", "x?y?z?")), "unknown characters render as ?");
assert.ok(same(rgbaOf("A🎬B", ""), rgbaOf("A?B", "")), "an emoji (surrogate pair) is one ?");
assert.ok(same(rgbaOf("A\ud83cB", ""), rgbaOf("A?B", "")), "a lone surrogate is one ?");
assert.ok(!same(rgbaOf("A?B", ""), rgbaOf("A B", "")), "? is drawn");
assert.ok(same(rgbaOf(12345, 678), rgbaOf("12345", "678")), "numbers are turned into text");
var all = ""; for (var ch = 32; ch < 127; ch++) all += String.fromCharCode(ch);
var allDec = readPng(P.render({ code: all.slice(0, 48), sub: all.slice(48) + all.slice(0, 48), x: 10, y: 20, width: 1900, height: 140 }));
assert.ok(inkBox(allDec).w > 1200, "all printable ASCII renders");
for (ch = 33; ch < 127; ch++) {
  var one = P.layout({ code: String.fromCharCode(ch), sub: "" }), two = P.layout({ code: "", sub: String.fromCharCode(ch) });
  assert.ok(one.w > 4 && one.h > 4 && two.w > 2 && two.h > 2 && one.w > two.w, "glyph " + ch + " has ink in both sizes");
}
// kerning is applied: "AV" is tighter than "A" + "V"
var wAV = P.layout({ code: "AV", sub: "" }).w, wA = P.layout({ code: "A", sub: "" }).w, wAA = P.layout({ code: "AA", sub: "" }).w, wVV = P.layout({ code: "VV", sub: "" }).w;
assert.ok(wAV < (wAA + wVV) / 2 - 2, "AV is kerned (" + wAV + " vs " + (wAA + wVV) / 2 + ")");
assert.ok(wA > 20, "A has a width");

// ---------------------------------------------------------------- generic encoder, bad input
var tiny = new Uint8Array(5 * 3 * 4); for (var ti = 0; ti < tiny.length; ti++) tiny[ti] = rnd() & 255;
var tinyDec = readPng(P.encode(tiny, 5, 3));
assert.ok(tinyDec.width === 5 && tinyDec.height === 3 && same(tinyDec.data, tiny), "encode() round trip of a 5x3 image");
var threw = 0;
try { P.render({ code: "A", width: 0 }); } catch (e) { threw++; }
try { P.render({ code: "A", height: 100000 }); } catch (e) { threw++; }
try { P.encode(new Uint8Array(5), 2, 2); } catch (e) { threw++; }
assert.strictEqual(threw, 3, "bad sizes throw");

log("png tests passed (typical overlay: " + png.length + " bytes, " + ms + " ms)");
