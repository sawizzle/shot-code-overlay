// jsc helper: renders one overlay and prints the PNG as base64 (jsc cannot write files).
//   jsc font_russo.js png.js tools/jsc_render.js -- "MAIN" "SUB" [x y width height]
// Last line printed: "#ms <render ms> bytes <png size>" ; first line: the base64.
var a = arguments, o = { code: a[0] || "", sub: a[1] || "" };
if (a[2] != null) o.x = Number(a[2]);
if (a[3] != null) o.y = Number(a[3]);
if (a[4] != null) o.width = Number(a[4]);
if (a[5] != null) o.height = Number(a[5]);
ShotPng.layout(o);                       // unpack the font outside the timing
var t0 = Date.now(), png = ShotPng.render(o), t1 = Date.now();
print(ShotPng.toBase64(png));
var b = ShotPng.layout(o);
print("#ms " + (t1 - t0) + " bytes " + png.length + " box " + b.x + " " + b.y + " " + b.w + " " + b.h);
