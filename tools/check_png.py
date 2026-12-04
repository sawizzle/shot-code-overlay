#!/usr/bin/env python3
"""Checker for png.js output. Python stdlib only (zlib); run with `python3 -I`.

  check_png.py b64 in.b64 out.png            first line of in.b64 (jsc output) -> out.png
  check_png.py info file.png                 validate (signature, chunk CRCs, zlib/Adler, filters) and print the ink box
  check_png.py compare ours.png ref.png [diff.png]
                                             alpha / rgb differences over the union ink box, ink boxes, best shift;
                                             diff.png = ours, reference (both on grey) and |alpha difference| x4
"""
import base64
import struct
import sys
import zlib

SIG = b"\x89PNG\r\n\x1a\n"


def read_png(path):
    """Returns (width, height, bytearray RGBA, info). Raises on any structural error."""
    raw = open(path, "rb").read()
    if raw[:8] != SIG:
        raise ValueError("bad PNG signature")
    pos, chunks, idat, ihdr, seen_end = 8, [], b"", None, False
    while pos < len(raw):
        if seen_end:
            raise ValueError("data after IEND")
        (length,) = struct.unpack(">I", raw[pos:pos + 4])
        ctype = raw[pos + 4:pos + 8]
        body = raw[pos + 8:pos + 8 + length]
        (crc,) = struct.unpack(">I", raw[pos + 8 + length:pos + 12 + length])
        if zlib.crc32(ctype + body) & 0xFFFFFFFF != crc:
            raise ValueError("bad CRC in chunk %r" % ctype)
        chunks.append(ctype.decode("latin1"))
        if ctype == b"IHDR":
            ihdr = struct.unpack(">IIBBBBB", body)
        elif ctype == b"IDAT":
            idat += body
        elif ctype == b"IEND":
            seen_end = True
        pos += 12 + length
    if not seen_end or ihdr is None or chunks[0] != "IHDR":
        raise ValueError("missing IHDR / IEND")
    width, height, depth, ctype, comp, filt, interlace = ihdr
    if depth != 8 or ctype not in (6, 2) or comp or filt or interlace:
        raise ValueError("unsupported PNG type: depth %d colour %d interlace %d" % (depth, ctype, interlace))
    bpp = 4 if ctype == 6 else 3
    data = zlib.decompress(idat)          # checks the zlib header and the Adler-32
    stride = width * bpp
    if len(data) != (stride + 1) * height:
        raise ValueError("wrong decompressed size %d" % len(data))
    out = bytearray(stride * height)
    prev = bytearray(stride)
    filters = [0] * 5
    for y in range(height):
        f = data[y * (stride + 1)]
        line = bytearray(data[y * (stride + 1) + 1:(y + 1) * (stride + 1)])
        filters[f] += 1
        if f == 0:
            pass
        elif f == 2:
            if any(prev):
                line = bytearray((a + b) & 255 for a, b in zip(line, prev)) if any(line) else bytearray(prev)
        elif f == 1:
            for i in range(bpp, stride):
                line[i] = (line[i] + line[i - bpp]) & 255
        elif f == 3:
            for i in range(stride):
                left = line[i - bpp] if i >= bpp else 0
                line[i] = (line[i] + ((left + prev[i]) >> 1)) & 255
        elif f == 4:
            for i in range(stride):
                a = line[i - bpp] if i >= bpp else 0
                b = prev[i]
                c = prev[i - bpp] if i >= bpp else 0
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                pr = a if (pa <= pb and pa <= pc) else (b if pb <= pc else c)
                line[i] = (line[i] + pr) & 255
        else:
            raise ValueError("bad filter type %d" % f)
        out[y * stride:(y + 1) * stride] = line
        prev = line
    if bpp == 3:
        rgba = bytearray(width * height * 4)
        rgba[0::4] = out[0::3]; rgba[1::4] = out[1::3]; rgba[2::4] = out[2::3]
        rgba[3::4] = b"\xff" * (width * height)
        out = rgba
    info = {"chunks": chunks, "filters": filters, "file_bytes": len(raw), "idat_bytes": len(idat)}
    return width, height, out, info


def write_png(path, width, height, rgba):
    def chunk(t, b):
        return struct.pack(">I", len(b)) + t + b + struct.pack(">I", zlib.crc32(t + b) & 0xFFFFFFFF)
    rows = b"".join(b"\x00" + bytes(rgba[y * width * 4:(y + 1) * width * 4]) for y in range(height))
    open(path, "wb").write(SIG + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0))
                           + chunk(b"IDAT", zlib.compress(rows, 9)) + chunk(b"IEND", b""))


def ink_box(width, height, rgba):
    """(x0, y0, x1, y1) of alpha > 0, x1/y1 exclusive; None when blank."""
    alpha = bytes(rgba[3::4])
    y0 = y1 = None
    x0, x1 = width, 0
    for y in range(height):
        row = alpha[y * width:(y + 1) * width]
        left = len(row) - len(row.lstrip(b"\0"))
        if left == len(row):
            continue
        right = len(row.rstrip(b"\0"))
        if y0 is None:
            y0 = y
        y1 = y + 1
        x0, x1 = min(x0, left), max(x1, right)
    return None if y0 is None else (x0, y0, x1, y1)


def compare(a_path, b_path, diff_path=None):
    wa, ha, a, ia = read_png(a_path)
    wb, hb, b, ib = read_png(b_path)
    print("ours: %dx%d %d bytes chunks %s filters %s" % (wa, ha, ia["file_bytes"], ",".join(ia["chunks"]), ia["filters"]))
    print("ref : %dx%d %d bytes chunks %s" % (wb, hb, ib["file_bytes"], ",".join(ib["chunks"])))
    if (wa, ha) != (wb, hb):
        raise SystemExit("sizes differ")
    ba, bb = ink_box(wa, ha, a), ink_box(wb, hb, b)
    print("ink box ours %s  ref %s" % (ba, bb))
    if ba is None or bb is None:
        raise SystemExit("blank image")
    edge = max(abs(p - q) for p, q in zip(ba, bb))
    print("ink box max edge difference: %d px" % edge)
    x0, y0, x1, y1 = min(ba[0], bb[0]), min(ba[1], bb[1]), max(ba[2], bb[2]), max(ba[3], bb[3])
    w = wa
    n = (x1 - x0) * (y1 - y0)

    def plane(img, ch, dx=0, dy=0):
        rows = []
        for y in range(y0, y1):
            base = ((y + dy) * w + x0 + dx) * 4 + ch
            rows.append(bytes(img[base:base + (x1 - x0) * 4:4]))
        return b"".join(rows)

    aa, ab = plane(a, 3), plane(b, 3)
    ra, rb = plane(a, 0), plane(b, 0)
    ga, gb = plane(a, 1), plane(b, 1)
    da = [abs(p - q) for p, q in zip(aa, ab)]
    print("box %dx%d = %d px" % (x1 - x0, y1 - y0, n))
    print("alpha  |diff|: max %d  mean %.3f  (pixels > 16: %d, > 64: %d)" % (max(da), sum(da) / n, sum(1 for v in da if v > 16), sum(1 for v in da if v > 64)))
    dr = [abs(p - q) for p, q in zip(ra, rb)]
    print("rgb    |diff| straight: max %d  mean %.3f" % (max(dr), sum(dr) / n))
    vis = [abs(p - q) for p, q, s, t in zip(ra, rb, aa, ab) if s >= 128 and t >= 128]
    if vis:
        print("rgb    |diff| straight where both alphas >= 128: max %d  mean %.3f" % (max(vis), sum(vis) / len(vis)))
    dp = [abs(p * s - q * t) / 255.0 for p, q, s, t in zip(ra, rb, aa, ab)]
    print("rgb    |diff| premultiplied (rgb x alpha / 255): max %.1f  mean %.3f" % (max(dp), sum(dp) / n))
    print("grey check (r == g): ours %s ref %s" % (ra == ga, rb == gb))
    print("solid pixels (alpha 255): ours %d ref %d ; white solid: ours %d ref %d" % (
        aa.count(255), ab.count(255),
        sum(1 for p, s in zip(ra, aa) if s == 255 and p == 255), sum(1 for p, s in zip(rb, ab) if s == 255 and p == 255)))
    # a 1 px shift in any direction must be clearly worse than no shift (same baseline, same shadow offsets)
    best = None
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            if x0 + dx < 0 or y0 + dy < 0 or x1 + dx > w or y1 + dy > ha:
                continue
            sh = plane(a, 3, dx, dy)
            m = sum(abs(p - q) for p, q in zip(sh, ab)) / n
            if best is None or m < best[0]:
                best = (m, dx, dy)
            print("  shift ours by (%+d,%+d): mean alpha |diff| %.3f" % (dx, dy, m))
    print("best shift: (%+d,%+d)" % (best[1], best[2]))
    if diff_path:
        pad = 8
        cx0, cy0, cx1, cy1 = max(0, x0 - pad), max(0, y0 - pad), min(w, x1 + pad), min(ha, y1 + pad)
        cw, ch = cx1 - cx0, cy1 - cy0
        out = bytearray(cw * ch * 3 * 4)
        for part in range(3):
            for y in range(ch):
                for x in range(cw):
                    si = ((cy0 + y) * w + cx0 + x) * 4
                    if part == 2:
                        v = min(255, abs(a[si + 3] - b[si + 3]) * 4)
                    else:
                        img = a if part == 0 else b
                        al = img[si + 3]
                        v = (115 * (255 - al) + img[si] * al) // 255
                    di = ((part * ch + y) * cw + x) * 4
                    out[di] = out[di + 1] = out[di + 2] = v
                    out[di + 3] = 255
        write_png(diff_path, cw, ch * 3, out)
        print("wrote %s (%dx%d: ours / reference / |alpha diff| x4)" % (diff_path, cw, ch * 3))


def main(argv):
    if len(argv) < 3:
        raise SystemExit(__doc__)
    cmd = argv[1]
    if cmd == "b64":
        line = open(argv[2]).readline().strip()
        open(argv[3], "wb").write(base64.b64decode(line))
        print("wrote %s" % argv[3])
    elif cmd == "info":
        w, h, rgba, info = read_png(argv[2])
        print("valid PNG %dx%d RGBA8, %d bytes, chunks %s, filters used [none,sub,up,avg,paeth] = %s" % (
            w, h, info["file_bytes"], ",".join(info["chunks"]), info["filters"]))
        print("ink box (x0, y0, x1, y1): %s" % (ink_box(w, h, rgba),))
        alpha = bytes(rgba[3::4])
        print("alpha: %d transparent, %d solid, %d partial" % (alpha.count(0), alpha.count(255), len(alpha) - alpha.count(0) - alpha.count(255)))
    elif cmd == "compare":
        compare(argv[2], argv[3], argv[4] if len(argv) > 4 else None)
    else:
        raise SystemExit(__doc__)


if __name__ == "__main__":
    main(sys.argv)
