// Shot ID overlay renderer: pure JavaScript, no canvas, no Node, no zlib (runs in a Premiere UXP panel and in jsc).
// Draws two lines of white Russo One with a hard black drop shadow on a transparent 1920x1080 frame and returns a
// complete PNG file (8-bit RGBA, straight alpha). The look copies the Swift/CoreText reference (render.swift):
//   main line: cap height 35.55 px, left = x, cap top = y,        shadow black 0.82 at (+4,+4)
//   sub  line: cap height 19.6 px,  left = x, cap top = y + 59.6, shadow black 0.82 at (+2,+2)
// Glyphs come from font_russo.js (global ShotFont, made by tools/make_font.swift): coverage bitmaps with the
// baseline phase baked in. Pen positions add advances + kerning in font units and are snapped the way CoreGraphics
// snaps glyph origins in the reference: x to floor((pen + 0.001) * N) / N, where N is the number of sub-pixel
// steps baked for that line (1 for the main line, 2 for the sub line). Each glyph is baked twice, drawn white and
// drawn black, because CoreGraphics anti-aliases the two differently; the shadow uses the black mask.
// For the same text the RGBA comes out identical to the reference, byte for byte (tools/compare_ref.py).
//
//   ShotPng.render({ code, sub, x, y, width, height })     -> Uint8Array, a complete PNG file
//   ShotPng.layout({ code, sub, x, y, width, height })     -> { w, h, x, y } pixel box of the text with its shadows
//   ShotPng.renderRGBA(opts)                               -> { width, height, data } straight-alpha RGBA
//   ShotPng.encode(rgba, width, height)                    -> PNG file bytes for any RGBA image
//   ShotPng.toBase64(bytes) / fromBase64(text), crc32, adler32, deflateRaw
// x = left edge (pen start) of both lines, y = cap top of the main line; whole pixels (fractions are rounded).
// Characters outside ASCII 32-126 are drawn as "?". Text that leaves the canvas is clipped.
// Loaded as a plain script (global ShotPng, after font_russo.js) or with require().
(function (root) {
  "use strict";

  var DEFAULTS = { width: 1920, height: 1080, x: 72, y: 59 };
  var MAX_SIDE = 16384;
  var SNAP = 0.001;

  // ---------------------------------------------------------------- base64 (no atob / btoa in UXP or jsc)
  var B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  var b64rev = null;
  function fromBase64(s) {
    var i, c;
    if (!b64rev) {
      b64rev = new Int16Array(128);
      for (i = 0; i < 128; i++) b64rev[i] = -1;
      for (i = 0; i < 64; i++) b64rev[B64.charCodeAt(i)] = i;
    }
    var out = new Uint8Array(Math.floor(s.length * 3 / 4) + 3), n = 0, acc = 0, bits = 0;
    for (i = 0; i < s.length; i++) {
      c = s.charCodeAt(i);
      c = c < 128 ? b64rev[c] : -1;
      if (c < 0) continue;                       // padding, line breaks
      acc = ((acc << 6) | c) & 0xffffff; bits += 6;
      if (bits >= 8) { bits -= 8; out[n++] = (acc >> bits) & 255; }
    }
    return out.subarray(0, n);
  }
  function toBase64(bytes) {
    var parts = [], s = "", n = bytes.length, i, a, b, c;
    for (i = 0; i + 2 < n; i += 3) {
      a = bytes[i]; b = bytes[i + 1]; c = bytes[i + 2];
      s += B64.charAt(a >> 2) + B64.charAt(((a & 3) << 4) | (b >> 4)) + B64.charAt(((b & 15) << 2) | (c >> 6)) + B64.charAt(c & 63);
      if (s.length >= 8192) { parts.push(s); s = ""; }
    }
    if (i < n) {
      a = bytes[i]; b = i + 1 < n ? bytes[i + 1] : 0;
      s += B64.charAt(a >> 2) + B64.charAt(((a & 3) << 4) | (b >> 4)) + (i + 1 < n ? B64.charAt((b & 15) << 2) : "=") + "=";
    }
    parts.push(s);
    return parts.join("");
  }

  // ---------------------------------------------------------------- font
  var fontSource = null, fontReady = null;
  function setFont(f) { fontSource = f || null; fontReady = null; }
  function unpackLine(F, src) {
    var packed = fromBase64(src.bits), raw = new Uint8Array(src.rawBytes), n = 0, i = 0, v, k;
    while (i < packed.length) {
      v = packed[i++];
      if (v === 0 || v === 255) { k = packed[i++]; if (v) while (k-- > 0) raw[n++] = 255; else n += k; }
      else raw[n++] = v;
    }
    if (n !== src.rawBytes) throw new Error("ShotPng: font data is damaged (" + n + " of " + src.rawBytes + " bytes)");
    var N = src.phases || 1, count = F.last - F.first + 1, sets = 2 * N;   // white phases, then black phases
    var L = {
      cap: src.cap, baseline: src.baseline, shadow: src.shadow, bits: raw, pxPerUnit: src.size / F.upm, phases: N,
      adv: new Int32Array(128), kern: {},                                  // font units
      // slot = (ink * N + phase) * 128 + char code; ink 0 = white text mask, 1 = black (shadow) mask
      left: new Int16Array(128 * sets), top: new Int16Array(128 * sets),
      w: new Int16Array(128 * sets), h: new Int16Array(128 * sets), off: new Int32Array(128 * sets)
    };
    var off = 0, c, p, g = src.g;
    if (g.length !== sets * count * 4) throw new Error("ShotPng: font metrics have the wrong length");
    for (c = 32; c <= F.last; c++) L.adv[c] = F.adv[c - 32];
    for (p = 0; p < sets; p++) for (c = F.first; c <= F.last; c++) {
      k = (p * count + c - F.first) * 4; i = p * 128 + c;
      L.left[i] = g[k]; L.top[i] = g[k + 1]; L.w[i] = g[k + 2]; L.h[i] = g[k + 3];
      L.off[i] = off; off += g[k + 2] * g[k + 3];
    }
    if (off !== src.rawBytes) throw new Error("ShotPng: font metrics do not match the bitmap data");
    for (i = 0; i + 1 < F.kern.length; i += 2) L.kern[F.kern[i]] = F.kern[i + 1];
    return L;
  }
  function getFont() {
    if (fontReady) return fontReady;
    var F = fontSource || (root && root.ShotFont) || (typeof window !== "undefined" && window.ShotFont) || null;
    if (!F && typeof require === "function") { try { F = require("./font_russo.js"); } catch (e) { F = null; } }
    if (!F || !F.lines) throw new Error("ShotPng: font_russo.js is not loaded (global ShotFont is missing)");
    fontReady = {
      shadowAlpha: F.shadowAlpha,
      main: unpackLine(F, F.lines.main),
      sub: unpackLine(F, F.lines.sub)
    };
    return fontReady;
  }

  // ---------------------------------------------------------------- layout
  function intOr(v, d) { v = Number(v); return (v === v && isFinite(v)) ? Math.round(v) : d; }
  function options(o) {
    o = o || {};
    var r = {
      code: o.code == null ? "" : String(o.code), sub: o.sub == null ? "" : String(o.sub),
      x: intOr(o.x, DEFAULTS.x), y: intOr(o.y, DEFAULTS.y),
      width: intOr(o.width, DEFAULTS.width), height: intOr(o.height, DEFAULTS.height)
    };
    if (r.width < 1 || r.height < 1 || r.width > MAX_SIDE || r.height > MAX_SIDE) throw new Error("ShotPng: bad canvas size " + r.width + "x" + r.height);
    return r;
  }
  // One line: for each glyph its slot (phase * 128 + char code) and whole-pixel pen x, plus the ink box of the line
  // with its shadow. The pen runs in whole font units, so it is exact; SNAP is CoreGraphics' 0.001.
  function placeLine(L, text, x, y) {
    var n = text.length, slots = new Uint16Array(n), pens = new Int32Array(n), count = 0;
    var pen = 0, prev = -1, N = L.phases, S = L.shadow, dark = N * 128, i, c, k, px, ix, g, a, b;
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (i = 0; i < n; i++) {
      c = text.charCodeAt(i);
      if (c >= 0xd800 && c <= 0xdbff && i + 1 < n) {            // one "?" for a surrogate pair
        k = text.charCodeAt(i + 1);
        if (k >= 0xdc00 && k <= 0xdfff) i++;
      }
      if (c < 32 || c > 126) c = 63;                             // unknown -> "?"
      if (prev >= 0) { k = L.kern[prev * 128 + c]; if (k) pen += k; }
      if (c !== 32) {
        px = pen * L.pxPerUnit + SNAP; ix = Math.floor(px);
        g = N > 1 ? Math.floor((px - ix) * N) * 128 + c : c;
        ix += x;
        slots[count] = g; pens[count] = ix; count++;
        a = ix + L.left[g]; b = ix + S + L.left[g + dark]; if (b < a) a = b; if (a < x0) x0 = a;
        a = y + L.top[g]; b = y + S + L.top[g + dark]; if (b < a) a = b; if (a < y0) y0 = a;
        a = ix + L.left[g] + L.w[g]; b = ix + S + L.left[g + dark] + L.w[g + dark]; if (b > a) a = b; if (a > x1) x1 = a;
        a = y + L.top[g] + L.h[g]; b = y + S + L.top[g + dark] + L.h[g + dark]; if (b > a) a = b; if (a > y1) y1 = a;
      }
      pen += L.adv[c]; prev = c;
    }
    return { L: L, y: y, count: count, slots: slots, pens: pens, x0: x0, y0: y0, x1: x1, y1: y1, advance: pen * L.pxPerUnit };
  }
  function place(o) {
    var F = getFont(), lines = [placeLine(F.main, o.code, o.x, o.y)];
    if (o.sub) lines.push(placeLine(F.sub, o.sub, o.x, o.y));
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, i, p;
    for (i = 0; i < lines.length; i++) {
      p = lines[i]; if (!p.count) continue;
      if (p.x0 < x0) x0 = p.x0; if (p.y0 < y0) y0 = p.y0;
      if (p.x1 > x1) x1 = p.x1; if (p.y1 > y1) y1 = p.y1;
    }
    var empty = x1 === -Infinity;
    return { lines: lines, shadowAlpha: F.shadowAlpha, empty: empty,
             x0: empty ? o.x : x0, y0: empty ? o.y : y0, x1: empty ? o.x : x1, y1: empty ? o.y : y1 };
  }
  // Pixel box of the whole text block, shadows included, in canvas coordinates. Not clipped to the canvas.
  function layout(opts) {
    var o = options(opts), p = place(o);
    return { w: p.x1 - p.x0, h: p.y1 - p.y0, x: p.x0, y: p.y0 };
  }

  // ---------------------------------------------------------------- compositing
  // Same order and the same 8-bit arithmetic as the reference (CoreGraphics, premultiplied RGBA8): per line the whole
  // shadow (black mask at alpha 0.82 -> 209/255), then the whole white text, each glyph drawn source-over:
  //   white over dst:   dst = mask + (dst * (255 - mask)) div 255
  //   shadow over dst:  s = (mask * 209 + 127) div 255;  dst = s + (dst * (255 - s) + 127) div 255   (black adds no P)
  // for the white amount P and for alpha A. That is alpha = af + as * (1 - af) with CoreGraphics' rounding (fitted
  // on 16,000 measured cases, see tools/README_png.md). P = premultiplied white, A = alpha, 0..255, for the part of
  // the text box that is on the canvas.
  function compose(o) {
    var p = place(o);
    var cx0 = Math.max(0, p.x0), cy0 = Math.max(0, p.y0), cx1 = Math.min(o.width, p.x1), cy1 = Math.min(o.height, p.y1);
    var res = { width: o.width, height: o.height, x0: cx0, y0: cy0, w: 0, h: 0, P: null, A: null };
    if (p.empty || cx1 <= cx0 || cy1 <= cy0) return res;
    var cw = cx1 - cx0, ch = cy1 - cy0, P = new Uint8Array(cw * ch), A = new Uint8Array(cw * ch);
    var shadow255 = Math.round(p.shadowAlpha * 255);
    res.w = cw; res.h = ch; res.P = P; res.A = A;
    function blit(L, g, gx, gy, white) {
      var w = L.w[g], bits = L.bits, off = L.off[g];
      var xa = gx > cx0 ? gx : cx0, xb = gx + w < cx1 ? gx + w : cx1;
      var ya = gy > cy0 ? gy : cy0, yb = gy + L.h[g] < cy1 ? gy + L.h[g] : cy1;
      var yy, xx, si, di, v, k;
      if (xb <= xa) return;
      for (yy = ya; yy < yb; yy++) {
        si = off + (yy - gy) * w + (xa - gx); di = (yy - cy0) * cw + (xa - cx0);
        for (xx = xa; xx < xb; xx++, si++, di++) {
          v = bits[si];
          if (!v) continue;
          if (white) {
            k = 255 - v;
            P[di] = v + Math.floor(P[di] * k / 255);
            A[di] = v + Math.floor(A[di] * k / 255);
          } else {
            v = Math.floor((v * shadow255 + 127) / 255); k = 255 - v;
            P[di] = Math.floor((P[di] * k + 127) / 255);
            A[di] = v + Math.floor((A[di] * k + 127) / 255);
          }
        }
      }
    }
    var li, i, ln, L, s, g, dark;
    for (li = 0; li < p.lines.length; li++) {
      ln = p.lines[li]; L = ln.L; s = L.shadow; dark = L.phases * 128;
      for (i = 0; i < ln.count; i++) { g = ln.slots[i] + dark; blit(L, g, ln.pens[i] + s + L.left[g], ln.y + s + L.top[g], false); }
      for (i = 0; i < ln.count; i++) { g = ln.slots[i]; blit(L, g, ln.pens[i] + L.left[g], ln.y + L.top[g], true); }
    }
    return res;
  }
  // Writes straight-alpha RGBA for the composed box into out (rgb = 255 * white / alpha, rounded). Row r of the canvas
  // starts at r * stride + lead. Fully transparent pixels stay 0,0,0,0.
  function storeRGBA(c, out, stride, lead) {
    var x, y, si = 0, di, a, v;
    for (y = 0; y < c.h; y++) {
      di = (c.y0 + y) * stride + lead + c.x0 * 4;
      for (x = 0; x < c.w; x++, si++, di += 4) {
        a = c.A[si];
        if (!a) continue;
        v = Math.round(c.P[si] * 255 / a); if (v > 255) v = 255;
        out[di] = v; out[di + 1] = v; out[di + 2] = v; out[di + 3] = a;
      }
    }
  }
  function renderRGBA(opts) {
    var o = options(opts), c = compose(o), data = new Uint8Array(o.width * o.height * 4);
    if (c.w) storeRGBA(c, data, o.width * 4, 0);
    return { width: o.width, height: o.height, data: data };
  }

  // ---------------------------------------------------------------- checksums
  var crcTable = null;
  function crc32(bytes, start, end, crc) {
    var i, k, c;
    if (!crcTable) {
      crcTable = new Int32Array(256);
      for (i = 0; i < 256; i++) { c = i; for (k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1); crcTable[i] = c; }
    }
    start = start || 0; end = end == null ? bytes.length : end;
    c = (crc == null ? 0 : crc) ^ -1;
    for (i = start; i < end; i++) c = crcTable[(c ^ bytes[i]) & 255] ^ (c >>> 8);
    return (c ^ -1) >>> 0;
  }
  function adler32(bytes) {
    var a = 1, b = 0, i = 0, n = bytes.length, stop;
    while (i < n) {
      stop = i + 5552 < n ? i + 5552 : n;
      for (; i < stop; i++) { a += bytes[i]; b += a; }
      a %= 65521; b %= 65521;
    }
    return ((b << 16) | a) >>> 0;
  }

  // ---------------------------------------------------------------- DEFLATE (dynamic Huffman, LZ77)
  var LBASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  var LEXT = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  var DBASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
  var DEXT = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  var CLORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
  var lenSym = null, distSym = null;
  function initTables() {
    var i, k, end;
    lenSym = new Uint8Array(259); distSym = new Uint8Array(32769);
    for (i = 0; i < 29; i++) { end = Math.min(258, LBASE[i] + (1 << LEXT[i]) - 1); for (k = LBASE[i]; k <= end; k++) lenSym[k] = i; }
    for (i = 0; i < 30; i++) { end = DBASE[i] + (1 << DEXT[i]) - 1; for (k = DBASE[i]; k <= end; k++) distSym[k] = i; }
  }
  // Code lengths for a Huffman code over n symbols, no longer than maxLen bits, at least two codes in use.
  function huffLengths(freq, n, maxLen) {
    var lens = new Uint8Array(n), syms = [], fr = new Float64Array(n), i, m;
    for (i = 0; i < n; i++) if (freq[i] > 0) { syms.push(i); fr[i] = freq[i]; }
    for (i = 0; syms.length < 2 && i < n; i++) if (!(freq[i] > 0)) { syms.push(i); fr[i] = 1; }
    syms.sort(function (a, b) { return fr[a] - fr[b] || a - b; });
    m = syms.length;
    var nf = new Float64Array(2 * m), parent = new Int32Array(2 * m), depth = new Int32Array(2 * m);
    for (i = 0; i < m; i++) nf[i] = fr[syms[i]];
    var leaf = 0, node = m, next = m, a, b;
    while (next < 2 * m - 1) {
      a = (leaf < m && (node >= next || nf[leaf] <= nf[node])) ? leaf++ : node++;
      b = (leaf < m && (node >= next || nf[leaf] <= nf[node])) ? leaf++ : node++;
      nf[next] = nf[a] + nf[b]; parent[a] = next; parent[b] = next; next++;
    }
    var count = new Int32Array(maxLen + 1), d, total = 0;
    for (i = 2 * m - 3; i >= 0; i--) { depth[i] = depth[parent[i]] + 1; if (i < m) { d = depth[i] > maxLen ? maxLen : depth[i]; count[d]++; } }
    for (i = maxLen; i > 0; i--) total += count[i] << (maxLen - i);
    while (total !== (1 << maxLen)) {                                 // too long codes were cut: rebalance
      count[maxLen]--;
      for (i = maxLen - 1; i > 0; i--) if (count[i]) { count[i]--; count[i + 1] += 2; break; }
      total--;
    }
    var k = 0, len, c;
    for (len = maxLen; len >= 1; len--) for (c = count[len]; c > 0; c--) lens[syms[k++]] = len;   // rarest symbols get the longest codes
    return lens;
  }
  // Canonical codes, already bit-reversed for the LSB-first bit writer.
  function huffCodes(lens, n) {
    var count = new Int32Array(16), next = new Int32Array(16), codes = new Uint16Array(n), i, c, r, k, len;
    for (i = 0; i < n; i++) count[lens[i]]++;
    count[0] = 0; c = 0;
    for (i = 1; i < 16; i++) { c = (c + count[i - 1]) << 1; next[i] = c; }
    for (i = 0; i < n; i++) {
      len = lens[i]; if (!len) continue;
      c = next[len]++; r = 0;
      for (k = 0; k < len; k++) { r = (r << 1) | (c & 1); c >>= 1; }
      codes[i] = r;
    }
    return codes;
  }
  // Raw DEFLATE stream for data. Matches: runs of one byte (distance 1) and a short hash-chain search.
  function deflateRaw(data) {
    if (!lenSym) initTables();
    var n = data.length, i, j;
    var out = new Uint8Array(65536), op = 0, bitBuf = 0, bitCnt = 0;
    function put(v, nb) {                                              // nb <= 16
      bitBuf |= v << bitCnt; bitCnt += nb;
      while (bitCnt >= 8) { out[op++] = bitBuf & 255; bitBuf >>>= 8; bitCnt -= 8; }
    }
    var MAXTOK = 65536, tLen = new Uint16Array(MAXTOK), tVal = new Uint16Array(MAXTOK), tc = 0;
    var llFreq = new Int32Array(286), dFreq = new Int32Array(30);

    function flushBlock(last) {
      var need = op + tc * 6 + 2048, grown, k, v, run, r, s;
      if (need > out.length) { grown = new Uint8Array(Math.max(need, out.length * 2)); grown.set(out.subarray(0, op)); out = grown; }
      llFreq[256]++;
      var llLens = huffLengths(llFreq, 286, 15), dLens = huffLengths(dFreq, 30, 15);
      var llCodes = huffCodes(llLens, 286), dCodes = huffCodes(dLens, 30);
      var hlit = 286, hdist = 30, hclen = 19;
      while (hlit > 257 && !llLens[hlit - 1]) hlit--;
      while (hdist > 1 && !dLens[hdist - 1]) hdist--;
      var seq = new Uint8Array(hlit + hdist), total = hlit + hdist;
      seq.set(llLens.subarray(0, hlit)); seq.set(dLens.subarray(0, hdist), hlit);
      var clSym = [], clExt = [], clFreq = new Int32Array(19);
      function cl(sym, ext) { clSym.push(sym); clExt.push(ext); clFreq[sym]++; }
      for (k = 0; k < total; k += r) {
        v = seq[k]; run = 1;
        while (k + run < total && seq[k + run] === v) run++;
        r = run;
        if (v === 0) {
          while (run >= 11) { s = run > 138 ? 138 : run; cl(18, s - 11); run -= s; }
          if (run >= 3) { cl(17, run - 3); run = 0; }
          while (run-- > 0) cl(0, 0);
        } else {
          cl(v, 0); run--;
          while (run >= 3) { s = run > 6 ? 6 : run; cl(16, s - 3); run -= s; }
          while (run-- > 0) cl(v, 0);
        }
      }
      var clLens = huffLengths(clFreq, 19, 7), clCodes = huffCodes(clLens, 19);
      while (hclen > 4 && !clLens[CLORDER[hclen - 1]]) hclen--;
      put(last ? 1 : 0, 1); put(2, 2);
      put(hlit - 257, 5); put(hdist - 1, 5); put(hclen - 4, 4);
      for (k = 0; k < hclen; k++) put(clLens[CLORDER[k]], 3);
      for (k = 0; k < clSym.length; k++) {
        s = clSym[k]; put(clCodes[s], clLens[s]);
        if (s === 16) put(clExt[k], 2); else if (s === 17) put(clExt[k], 3); else if (s === 18) put(clExt[k], 7);
      }
      var len, val;
      for (k = 0; k < tc; k++) {
        len = tLen[k]; val = tVal[k];
        if (!len) { put(llCodes[val], llLens[val]); continue; }
        s = lenSym[len]; put(llCodes[257 + s], llLens[257 + s]);
        if (LEXT[s]) put(len - LBASE[s], LEXT[s]);
        s = distSym[val + 1]; put(dCodes[s], dLens[s]);                // val = distance - 1
        if (DEXT[s]) put(val + 1 - DBASE[s], DEXT[s]);
      }
      put(llCodes[256], llLens[256]);
      tc = 0;
      for (k = 0; k < 286; k++) llFreq[k] = 0;
      for (k = 0; k < 30; k++) dFreq[k] = 0;
    }
    function literal(b) { tLen[tc] = 0; tVal[tc] = b; llFreq[b]++; if (++tc === MAXTOK) flushBlock(false); }
    function match(len, dist) {
      tLen[tc] = len; tVal[tc] = dist - 1; llFreq[257 + lenSym[len]]++; dFreq[distSym[dist]]++;
      if (++tc === MAXTOK) flushBlock(false);
    }

    var HBITS = 15, HMASK = (1 << HBITS) - 1, WSIZE = 32768, WMASK = WSIZE - 1, CHAIN = 24;
    var head = new Int32Array(1 << HBITS), prev = new Int32Array(WSIZE);
    for (i = 0; i <= HMASK; i++) head[i] = -1;
    var b, run, l, h, cand, best, bestDist, maxLen, chain, limit;
    i = 0;
    while (i < n) {
      b = data[i];
      if (i > 0 && i + 2 < n && data[i - 1] === b && data[i + 1] === b && data[i + 2] === b) {   // run of one byte
        j = i + 3;
        while (j < n && data[j] === b) j++;
        run = j - i;
        while (run > 0) {
          l = run > 258 ? 258 : run;
          if (run - l > 0 && run - l < 3) l = run - 3;                 // never leave a tail shorter than a match
          match(l, 1); run -= l;
        }
        i = j;
        continue;
      }
      if (i + 2 >= n) { literal(b); i++; continue; }
      h = ((b << 10) ^ (data[i + 1] << 5) ^ data[i + 2]) & HMASK;
      cand = head[h]; best = 2; bestDist = 0; chain = CHAIN; limit = i - WSIZE;
      maxLen = n - i < 258 ? n - i : 258;
      while (cand >= 0 && cand >= limit && chain-- > 0) {
        if (data[cand] === b && data[cand + best] === data[i + best]) {
          l = 1;
          while (l < maxLen && data[cand + l] === data[i + l]) l++;
          if (l > best) { best = l; bestDist = i - cand; if (l >= maxLen) break; }
        }
        cand = prev[cand & WMASK];
      }
      prev[i & WMASK] = head[h]; head[h] = i;
      if (best >= 3 && !(best === 3 && bestDist > 4096)) {
        match(best, bestDist);
        j = i + best;
        if (best <= 64) {
          for (i++; i < j && i + 2 < n; i++) {
            h = ((data[i] << 10) ^ (data[i + 1] << 5) ^ data[i + 2]) & HMASK;
            prev[i & WMASK] = head[h]; head[h] = i;
          }
        }
        i = j;
      } else { literal(b); i++; }
    }
    flushBlock(true);
    if (bitCnt > 0) { out[op++] = bitBuf & 255; bitBuf = 0; bitCnt = 0; }
    return out.subarray(0, op);
  }

  // ---------------------------------------------------------------- PNG
  function be32(buf, p, v) { buf[p] = (v >>> 24) & 255; buf[p + 1] = (v >>> 16) & 255; buf[p + 2] = (v >>> 8) & 255; buf[p + 3] = v & 255; }
  // scan = height rows of (1 filter byte + width * 4 bytes), already filtered.
  function pngFromScanlines(scan, width, height) {
    var z = deflateRaw(scan), adler = adler32(scan);
    var idat = 2 + z.length + 4, total = 8 + 25 + 12 + idat + 12, png = new Uint8Array(total), p = 0, i;
    var sig = [137, 80, 78, 71, 13, 10, 26, 10];
    for (i = 0; i < 8; i++) png[p++] = sig[i];
    function chunkStart(type, len) { be32(png, p, len); p += 4; for (var k = 0; k < 4; k++) png[p++] = type.charCodeAt(k); return p - 4; }
    function chunkEnd(from) { be32(png, p, crc32(png, from, p)); p += 4; }
    var from = chunkStart("IHDR", 13);
    be32(png, p, width); be32(png, p + 4, height); p += 8;
    png[p++] = 8; png[p++] = 6; png[p++] = 0; png[p++] = 0; png[p++] = 0;   // 8 bit, RGBA, deflate, adaptive filters, no interlace
    chunkEnd(from);
    from = chunkStart("IDAT", idat);
    png[p++] = 0x78; png[p++] = 0x9c;                                       // zlib header, 32K window
    png.set(z, p); p += z.length;
    be32(png, p, adler); p += 4;
    chunkEnd(from);
    from = chunkStart("IEND", 0);
    chunkEnd(from);
    return png;
  }
  // PNG row filters, in place, for rows y0..y1-1 and bytes xa..xb-1 of each row (everything outside is zero): a row
  // with ink gets filter 2 "Up" (text rows mostly repeat the row above), a blank row keeps filter 0 and its zeros.
  // Goes bottom to top so the row above is still unfiltered when it is needed.
  function filterRows(scan, stride, y0, y1, xa, xb) {
    var y, x, cur, up, ink;
    for (y = y1 - 1; y >= y0; y--) {
      cur = y * stride; ink = false;
      for (x = xa; x < xb; x++) if (scan[cur + x]) { ink = true; break; }
      if (!ink) continue;
      scan[cur] = 2;
      if (y > 0) { up = cur - stride; for (x = xa; x < xb; x++) scan[cur + x] = (scan[cur + x] - scan[up + x]) & 255; }
    }
  }
  // Generic encoder: straight-alpha RGBA (width * height * 4 bytes) -> PNG file bytes.
  function encode(rgba, width, height) {
    var stride = width * 4 + 1, row = width * 4, scan, y;
    if (!(width >= 1 && height >= 1) || rgba.length !== row * height) throw new Error("ShotPng.encode: data length does not match the size");
    scan = new Uint8Array(stride * height);
    for (y = 0; y < height; y++) scan.set(rgba.subarray(y * row, (y + 1) * row), y * stride + 1);
    filterRows(scan, stride, 0, height, 1, stride);
    return pngFromScanlines(scan, width, height);
  }
  function render(opts) {
    var o = options(opts), c = compose(o), stride = o.width * 4 + 1, scan = new Uint8Array(stride * o.height);
    if (c.w) {
      storeRGBA(c, scan, stride, 1);
      filterRows(scan, stride, c.y0, c.y0 + c.h, 1 + c.x0 * 4, 1 + (c.x0 + c.w) * 4);
    }
    return pngFromScanlines(scan, o.width, o.height);
  }

  var api = {
    DEFAULTS: DEFAULTS, SUB_OFFSET: 59.6, layout: layout, render: render, renderRGBA: renderRGBA,
    encode: encode, toBase64: toBase64, fromBase64: fromBase64, crc32: crc32, adler32: adler32, deflateRaw: deflateRaw, setFont: setFont
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.ShotPng = api;
  if (typeof window !== "undefined" && window !== root) window.ShotPng = api;
})(typeof self !== "undefined" ? self : typeof window !== "undefined" ? window : typeof globalThis !== "undefined" ? globalThis : this);
