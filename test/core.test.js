"use strict";
const assert = require("assert");
const C = require("../core.js");
// most of this file uses the four-part form SHOW_<episode>_<middle>_<number>; the other forms are at the end
C.setFormat({ prefix: "SHOW", ep: true, tag: true });

// shot code detection (codes in the shapes shot lists use)
const cases = {
  "SHOW_106_RA_1010": "SHOW_106_RA_1010",
  "SHOW_106_CAM_BC_1030.mov": "SHOW_106_CAM_BC_1030",
  "SHOW_103_GP_068_1680_V1": "SHOW_103_GP_068_1680",
  "SHOW_107_H2_10702010": "SHOW_107_H2_10702010",
  "SHOW_106_RA_1010_20261101": "SHOW_106_RA_1010",
  "SHOW_104_J1_12210_QT_REF": "SHOW_104_J1_12210",
  "show_105_dji_10507386_v02.mov": "SHOW_105_DJI_10507386",
  "A001C003_240131_R1AB.MXF": null,
  "": null,
};
for (const [input, want] of Object.entries(cases)) assert.strictEqual(C.findShotCode(input), want, "findShotCode(" + input + ")");
assert.strictEqual(C.findShotCode("nope", "x SHOW_106_D_1000 y"), "SHOW_106_D_1000");

// bump
assert.strictEqual(C.bumpCode("SHOW_106_RA_1010", 10), "SHOW_106_RA_1020");
assert.strictEqual(C.bumpCode("SHOW_103_GP_006_2020", 10), "SHOW_103_GP_006_2030");
assert.strictEqual(C.bumpCode("SHOW_106_RA_0990", 10), "SHOW_106_RA_1000");
assert.strictEqual(C.bumpCode("SHOW_106_RA_0090", 10), "SHOW_106_RA_0100");

// timecode
assert.strictEqual(C.formatTC(0, 23.976, (3597 * 24) / 23.976), "00:59:57:00");
assert.strictEqual(C.formatTC(1.5, 24, 0), "00:00:01:12");
assert.strictEqual(C.formatTC(3600, 24, 0), "01:00:00:00");
assert.ok(Math.abs(C.fpsFromTimebase("10594584000") - 23.976) < 0.001);

// text values
const doc = JSON.stringify({ textEditValue: "OLD", fontEditValue: ["x"], fontSizeEditValue: 40 });
const built = JSON.parse(C.buildTextValue(doc, "NEW"));
assert.strictEqual(built.textEditValue, "NEW");
assert.strictEqual(built.fontSizeEditValue, 40);
assert.strictEqual(C.buildTextValue("plain", "NEW"), "NEW");
assert.strictEqual(C.readTextValue(doc), "OLD");
assert.strictEqual(C.readTextValue("plain"), "plain");
assert.ok(C.looksLikeText(doc));
assert.ok(!C.looksLikeText("plain"));

// planning
const clips = [
  { index: 0, name: "SHOW_106_RA_1010.mov", source: "SHOW_106_RA_1010.mov", start: 0, end: 4, startTicks: "0", endTicks: "4" },
  { index: 1, name: "A001_C002.mxf", source: "A001_C002.mxf", start: 4, end: 9, startTicks: "4", endTicks: "9" },
  { index: 2, name: "B001_C003.mxf", source: "B001_C003.mxf", start: 9, end: 12, startTicks: "9", endTicks: "12" },
  { index: 3, name: "SHOW_106_RC_1040.mov", source: "x.mov", start: 12, end: 15, startTicks: "12", endTicks: "15" },
];
const markers = [
  { name: "SHOW_106_RA_1020", comments: "", start: 5, duration: 0, startTicks: "5" },
  { name: "scope note", comments: "SHOW_106_RB_1030 bg crew", start: 9.5, duration: 0, startTicks: "9.5" },
  { name: "just a note", comments: "", start: 1, duration: 0, startTicks: "1" },
  { name: "SHOW_106_ZZ_9999", comments: "", start: 40, duration: 0, startTicks: "40" },
];

let r = C.planJobs({ clips, markers, overlays: [], source: "clips" });
assert.deepStrictEqual(r.jobs.map((j) => j.code), ["SHOW_106_RA_1010", "SHOW_106_RC_1040"]);

r = C.planJobs({ clips, markers, overlays: [], source: "markers" });
assert.deepStrictEqual(r.jobs.map((j) => j.code), ["SHOW_106_RA_1020", "SHOW_106_RB_1030"]);
assert.strictEqual(r.jobs[0].start, 4); // zero-length marker takes the whole clip under it
assert.strictEqual(r.jobs[0].end, 9);
assert.strictEqual(r.skipped.length, 2);

r = C.planJobs({ clips, markers, overlays: [], source: "both" });
assert.deepStrictEqual(r.jobs.map((j) => j.code), ["SHOW_106_RA_1010", "SHOW_106_RA_1020", "SHOW_106_RB_1030", "SHOW_106_RC_1040"]);

// marker beats clip name on the same clip
r = C.planJobs({
  clips, source: "both", overlays: [],
  markers: [{ name: "SHOW_106_RA_1011", comments: "", start: 1, duration: 0, startTicks: "1" }],
});
assert.ok(r.jobs.some((j) => j.code === "SHOW_106_RA_1011"));
assert.ok(!r.jobs.some((j) => j.code === "SHOW_106_RA_1010"));

// range marker
r = C.planJobs({
  clips, source: "markers", overlays: [],
  markers: [{ name: "SHOW_106_NEW_2000", comments: "", start: 6, duration: 2, startTicks: "6", endTicks: "8" }],
});
assert.strictEqual(r.jobs[0].start, 6);
assert.strictEqual(r.jobs[0].end, 8);

// existing overlays
r = C.planJobs({
  clips, markers, source: "both",
  overlays: [
    { index: 0, code: "SHOW_106_RA_1010", text: "SHOW_106_RA_1010", start: 0, end: 4 },
    { index: 1, code: "SHOW_106_WRONG_1", text: "SHOW_106_WRONG_1", start: 4, end: 9 },
  ],
});
const by = Object.fromEntries(r.jobs.map((j) => [j.code, j.state]));
assert.strictEqual(by["SHOW_106_RA_1010"], "exists");
assert.strictEqual(by["SHOW_106_RA_1020"], "differs");
assert.strictEqual(by["SHOW_106_RB_1030"], "new");

// duplicate marker on one clip is flagged
r = C.planJobs({
  clips, source: "markers", overlays: [],
  markers: [
    { name: "SHOW_106_AA_1000", start: 1, duration: 0, startTicks: "1" },
    { name: "SHOW_106_AA_1010", start: 2, duration: 0, startTicks: "2" },
  ],
});
assert.deepStrictEqual(r.jobs.map((j) => j.state), ["new", "dup"]);

// markers the way they turn up in a working cut: code + hashtags, long spans, repeats, other episodes, zero-length
r = C.planJobs({
  clips: [], source: "markers", overlays: [],
  markers: [
    { name: "SHOW_104_WIRE_11580  #vfx  #screenfix  #screenfixwide", comments: "SHOW_104_WIRE_11580  #vfx", start: 43.418375, duration: 3.25325 },
    { name: "SHOW_104_D_13340  #vfx", start: 100, duration: 2 },
    { name: "SHOW_104_D_13340  #vfx", start: 200, duration: 2 },
    { name: "SHOW_103_DRONE_D_8540  #vfx  #screen", start: 52.9, duration: 4.6 },
    { name: "Allan Schwegmann", comments: "VFX - sky swap\r\rFrame.io Comment ID: d99b34ba", start: 28.36, duration: 0 },
    { name: "", comments: "", start: 3.003, duration: 18.18 },
    { name: "SHOW_104_RG_25000.png  #vfx", start: 483.3, duration: 0 },
  ],
});
assert.deepStrictEqual(r.jobs.map((j) => j.code), ["SHOW_104_WIRE_11580", "SHOW_103_DRONE_D_8540", "SHOW_104_D_13340", "SHOW_104_D_13340"]);
assert.strictEqual(r.skipped.length, 3);   // frame.io comment, blank marker, zero-length marker with no clip under it
const flagsOf = (code, i) => r.jobs.filter((j) => j.code === code)[i || 0].flags.join("|");
assert.ok(/episode 103/.test(flagsOf("SHOW_103_DRONE_D_8540")));
assert.ok(/used 2x/.test(flagsOf("SHOW_104_D_13340", 1)));
assert.strictEqual(flagsOf("SHOW_104_WIRE_11580"), "");


// ---- numbering: never duplicates, tens, per camera tag
{
  // the built-in rules text is help only: no rule is switched on until someone removes a "#"
  assert.strictEqual(C.parseRules(C.DEFAULT_TAG_RULES).length, 0, "no rule is on by default");
  const rules = C.parseRules([
    "# pattern => TAG, first match wins",
    "_(CAM_[A-Z])_ => $1",
    "^(\\d+[A-Z]?)-\\d+ => $1",
    "SC_?(\\d+) => SC$1",
    "^([A-Z])\\d{3}C\\d{3} => $1",
    "_DRONE_ => DRONE",
    "this line has no arrow",
    "([unclosed => X",
  ].join("\n"));
  assert.strictEqual(rules.length, 5, "notes, lines with no arrow and broken patterns are skipped");
  const tagCases = {
    "23A-4-B.mov": "23A",
    "sc_023_t02.mov": "SC023",
    "A001C003_240131_R1AB.mov": "A",
    "DAY02_CAM_B_0012.mov": "CAM_B",
    "aerial_DRONE_0003.mov": "DRONE",
    "untitled.mov": "",
  };
  for (const [n, want] of Object.entries(tagCases)) assert.strictEqual(C.tagFromName(rules, n), want, "tagFromName(" + n + ")");
  assert.deepStrictEqual(C.parseCode("show_104_DRONE_C_0010"), { ep: "104", tag: "DRONE_C", num: 10, width: 4 });

  const used = C.usedCodeSet(["SHOW_104_DJI_0010  #vfx", "SHOW_104_DJI_0030"], ["show_104_gp_0010"]);
  // default: one count for the episode, whatever the camera
  const items = [{ tag: "DJI" }, { tag: "DJI" }, { tag: "GP" }, { tag: "" }, { tag: "FPV" }];
  C.allocate(items, { used, ep: "104", start: 10, step: 10, pad: 4, continueAfterMax: true });
  assert.deepStrictEqual(items.map((i) => i.finalCode), ["SHOW_104_DJI_0040", "SHOW_104_DJI_0050", "SHOW_104_GP_0060", "", "SHOW_104_FPV_0070"]);
  assert.strictEqual(items[3].state, "needs-tag");
  // each camera on its own
  const perCam = [{ tag: "DJI" }, { tag: "DJI" }, { tag: "GP" }, { tag: "" }, { tag: "FPV" }];
  C.allocate(perCam, { used, ep: "104", start: 10, step: 10, pad: 4, continueAfterMax: true, scope: "camera" });
  assert.deepStrictEqual(perCam.map((i) => i.finalCode), ["SHOW_104_DJI_0040", "SHOW_104_DJI_0050", "SHOW_104_GP_0020", "", "SHOW_104_FPV_0010"]);
  // episode count: a number another camera has is skipped, and a CSV code reusing it is blocked
  const ep2 = [{ tag: "GP" }, { code: "SHOW_104_RA_14600" }];
  C.allocate(ep2, { used: new Set(["SHOW_104_GP_14590", "SHOW_104_H6_14600", "SHOW_104_RF_10406522", "SHOW_104_RD_14960"]), ep: "104", start: 10, step: 10 });
  assert.strictEqual(ep2[0].finalCode, "SHOW_104_GP_14970");   // the odd 8-digit code is ignored
  assert.strictEqual(ep2[1].state, "num-taken");

  // start from the chosen number when nothing exists, and skip anything taken
  const i2 = [{ tag: "DJI" }, { tag: "DJI" }];
  C.allocate(i2, { used: new Set(["SHOW_104_DJI_0020"]), ep: "104", start: 20, step: 10, pad: 4, continueAfterMax: false });
  assert.deepStrictEqual(i2.map((i) => i.finalCode), ["SHOW_104_DJI_0030", "SHOW_104_DJI_0040"]);

  // preset codes are only checked; a taken or repeated one is a dup, and generated codes avoid the preset ones
  const i3 = [{ tag: "DJI", code: "SHOW_104_DJI_0010" }, { tag: "DJI", code: "SHOW_104_DJI_0010" }, { tag: "DJI" }];
  C.allocate(i3, { used: new Set(), ep: "104", start: 10, step: 10, pad: 4, continueAfterMax: false });
  assert.deepStrictEqual(i3.map((i) => i.state), ["ok", "dup", "ok"]);
  assert.strictEqual(i3[2].finalCode, "SHOW_104_DJI_0020");

  // all codes found in a pasted export
  assert.strictEqual(C.findAllShotCodes("a SHOW_104_DJI_0010 b\nSHOW_104_GP_0020_20261101 c").join(","), "SHOW_104_DJI_0010,SHOW_104_GP_0020");
}

// ---- breakdown import
{
  const fps = 23.976;
  const csv = "TC In,TC Out,Camera,Notes\n01:00:10:00,01:00:12:12,DJI,sky\n01:00:20:00,01:00:21:00,,\nbad,01:00:30:00,GP,\n";
  const r = C.parseBreakdown(csv, fps, 3600 * 24 / 23.976 * 0 + 3600 * 24 / 24 * 0);   // offset 0 for the arithmetic below
  assert.strictEqual(r.rows.length, 2);
  assert.strictEqual(r.errors.length, 1);
  assert.strictEqual(r.rows[0].tag, "DJI");
  assert.ok(Math.abs(r.rows[0].end - r.rows[0].start - (2 * 24 + 12) / fps) < 1e-6);
  const t = C.parseBreakdown("01:00:10:00\t01:00:11:00\tDJI\tSHOW_104_DJI_0010\n", fps, 0);   // no header: In, Out, Tag, Code
  assert.strictEqual(t.rows[0].code, "SHOW_104_DJI_0010");
  // Excel: BOM, CRLF, a note cell with a comma and a line break inside quotes
  const x = C.parseBreakdown('﻿TC In,TC Out,Camera,Notes\r\n00:00:10:00,00:00:12:00,GP,"sky swap, wide\r\n1 reply"\r\n00:00:20:00,00:00:21:00,RA,ok\r\n', fps, 0);
  assert.strictEqual(x.errors.length, 0);
  assert.strictEqual(x.rows.length, 2);
  assert.strictEqual(x.rows[0].note, "sky swap, wide\r\n1 reply");
  assert.strictEqual(x.rows[1].tag, "RA");
}

// Basic Title stores its text as a localized string table
const sdb = JSON.stringify({ strDB: [{ localeString: "en_US", str: "Your Title Here" }, { localeString: "de_DE", str: "Ihr Titel" }] });
assert.ok(C.looksLikeText(sdb));
assert.strictEqual(C.readTextValue(sdb), "Your Title Here");
assert.strictEqual(C.readTextValue(C.buildTextValue(sdb, "SHOW_104_DJI_0010")), "SHOW_104_DJI_0010");

// ---- captions export
{
  const r = C.toSRT([
    { code: "B", start: 5, end: 9 },
    { code: "A", start: 1, end: 6 },        // runs 1s into B -> trimmed to end a frame before B
    { code: "B", start: 5, end: 9 },        // exact repeat -> dropped
    { code: "Z", start: 20, end: 20 },      // zero length -> dropped
  ], 24);
  assert.strictEqual(r.count, 2);
  assert.deepStrictEqual(r.trimmed, ["A"]);
  assert.deepStrictEqual(r.dropped, ["B", "Z"]);
  const two = C.toSRT([{ code: "X1", start: 1, end: 2 }, { code: "X2", start: 1, end: 2 }], 24);
  assert.strictEqual(two.count, 1);
  assert.deepStrictEqual(two.merged, ["X2"]);
  assert.strictEqual(two.text.split("\n").slice(2, 4).join("|"), "X1|X2");
  const lines = r.text.split("\n");
  assert.strictEqual(lines[0], "1");
  assert.strictEqual(lines[1], "00:00:01,000 --> 00:00:04,958");
  assert.strictEqual(lines[2], "A");
  assert.strictEqual(C.srtTime(3725.5), "01:02:05,500");
  // a marker between frames is put on the nearest frame
  const s = C.toSRT([{ code: "Q", start: 1.01, end: 2.03 }], 24);
  assert.strictEqual(s.text.split("\n")[1], "00:00:01,000 --> 00:00:02,042");
  // 23.976: times are written as timecode (frames / 24), not wall-clock seconds -- Premiere reads them that way.
  // SHOW_108_RB_10808042 starts at frame 66397 (01:46:06:13 with a 01:00:00:00 start) = 2769.308 real s.
  const f = 24000 / 1001;
  const tc = C.toSRT([{ code: "SHOW_108_RB_10808042", start: 66397 / f, end: 66439 / f }], f);
  assert.strictEqual(tc.text.split("\n")[1], "00:46:06,542 --> 00:46:08,292");
  const early = C.toSRT([{ code: "SHOW_108_K21_10808015", start: 644 / f, end: 690 / f }], f);
  assert.strictEqual(early.text.split("\n")[1], "00:00:26,833 --> 00:00:28,750");
}

// marker notes: code out of the text, hashtags and description kept once
{
  const N = C.markerNotes;
  assert.strictEqual(N("SHOW_399_H2_10230  Beauty pass  #vfx #beauty", "SHOW_399_H2_10230  Beauty pass  #vfx #beauty"), "Beauty pass #vfx #beauty");
  assert.strictEqual(N("SHOW_104_WIRE_11580  #vfx  #screenfix · SHOW_104_WIRE_11580 #vfx #screenfix", ""), "#vfx #screenfix");
  assert.strictEqual(N("VFX marker", "needs a code"), "VFX marker\nneeds a code");
  assert.strictEqual(N("SHOW_399_FPV_10340", "SHOW_399_FPV_10340"), "");
  assert.strictEqual(N("", ""), "");
  assert.strictEqual(N("SHOW_104_DRONE_D_11565", "#vfx PUSH IN / sky swap\r\rFrame.io Comment ID: 0000"), "#vfx PUSH IN / sky swap\r\rFrame.io Comment ID: 0000".replace(/[ \t]+/g, " "));
  assert.strictEqual(N("SHOW_399_H2_10230  Beauty  #vfx\n\n1 reply", ""), "Beauty #vfx", "Frame.io's '1 reply' line dropped");
  assert.strictEqual(N("SHOW_104_DRONE_C_11560  #vfx  #screenfixwide  #skyfix", "SHOW_104_DRONE_C_11560 #vfx #screen…"), "#vfx #screenfixwide #skyfix");
  // another tool's data block is never touched
  const sw = '— Other tool data (do not edit below) —\n{"v":2,"shot_id":"SHOW_104_WIRE_20140","description":"dead pixel"}';
  assert.strictEqual(N("SHOW_104_WIRE_20140  dead pixel on wall", "SHOW_104_WIRE_20140  dead pixel on wall\n" + sw), "dead pixel on wall\n" + sw);
  // a longer comment that contains the name text wins, no repeat
  assert.strictEqual(N("SHOW_104_H6_14960  chinese taipei flag", "SHOW_104_H6_14960  chinese taipei flag\nPAINT sleeve"), "chinese taipei flag\nPAINT sleeve");
}

// tsv
const tsv = C.overlaysToTSV([{ code: "A", tcIn: "1", tcOut: "2", frames: 3, source: "s\tx", text: "t", origin: "o" }]);
assert.strictEqual(tsv.split("\n")[1], "A\t1\t2\t3\ts x\tt\to");

// ---- slot-in numbering (user rule 11/11): new shots go between their neighbours in cut order
{
  const tl = [], used = new Set();
  const put = (code, start) => { tl.push({ code, start }); used.add(code); };
  // main run 10801060 … 10801100 every 10 s, plus an out-of-order block and a locator repeating a code
  put("SHOW_108_K21_10801060", 10); put("SHOW_108_L34_10801070", 20); put("SHOW_108_RC_10801080", 30);
  put("SHOW_108_MINI_Q_10808001", 34); put("SHOW_108_J5_10801090", 40); put("SHOW_108_J5_10801100", 50);
  tl.push({ code: "SHOW_108_K21_10801060", start: 11 });
  const run = C.mainRun(tl, "108");
  assert.deepStrictEqual(run.map((r) => r.num), [10801060, 10801070, 10801080, 10801090, 10801100], "main run leaves the 8001 block out");
  const o = () => ({ used, ep: "108", step: 10, start: 10, pad: 4, timeline: tl });
  // one shot in a gap gets the 5
  let it = C.allocateSlots([{ tag: "K21", start: 15 }], o());
  assert.strictEqual(it[0].finalCode, "SHOW_108_K21_10801065");
  // two in one gap split it: 3 and 7
  it = C.allocateSlots([{ tag: "J5", start: 42 }, { tag: "J5", start: 46 }], o());
  assert.deepStrictEqual(it.map((x) => x.finalCode), ["SHOW_108_J5_10801093", "SHOW_108_J5_10801097"]);
  // the out-of-order block is not a neighbour: a shot right after it still lands between 1080 and 1090
  it = C.allocateSlots([{ tag: "RE", start: 36 }], o());
  assert.strictEqual(it[0].finalCode, "SHOW_108_RE_10801085");
  // after the last shot the run continues by the step; before the first it counts back
  it = C.allocateSlots([{ tag: "RA", start: 60 }, { tag: "RB", start: 70 }, { tag: "X", start: 2 }], o());
  assert.deepStrictEqual(it.map((x) => x.finalCode), ["SHOW_108_RA_10801110", "SHOW_108_RB_10801120", "SHOW_108_X_10801050"]);
  // a number already used elsewhere in the episode is stepped around
  const used2 = new Set(used); used2.add("SHOW_108_ZZ_10801065");
  it = C.allocateSlots([{ tag: "K21", start: 15 }], Object.assign(o(), { used: used2 }));
  assert.ok(["SHOW_108_K21_10801066", "SHOW_108_K21_10801064"].includes(it[0].finalCode), it[0].finalCode);
  // a full gap is reported, never forced
  const tight = [{ code: "SHOW_108_A_10801060", start: 10 }, { code: "SHOW_108_A_10801061", start: 20 }];
  it = C.allocateSlots([{ tag: "A", start: 15 }], { used: new Set(tight.map((t) => t.code)), ep: "108", step: 10, timeline: tight });
  assert.strictEqual(it[0].state, "no-room");
  // no camera tag: flagged, number still reserved for the next one
  it = C.allocateSlots([{ tag: "", start: 15 }, { tag: "L5", start: 16 }], o());
  assert.strictEqual(it[0].state, "needs-tag");
  assert.strictEqual(it[1].finalCode, "SHOW_108_L5_10801067");
  // handed-in codes are only checked
  it = C.allocateSlots([{ code: "SHOW_108_K21_10801060", start: 15 }, { code: "SHOW_108_NEW_10801065", start: 15 }, { tag: "Q", start: 16 }], o());
  assert.deepStrictEqual(it.map((x) => x.state), ["dup", "ok", "ok"]);
  assert.ok(it[2].finalCode !== "SHOW_108_Q_10801065", "generated code avoids the handed-in number");
  // an empty sequence starts at `start`
  it = C.allocateSlots([{ tag: "H7", start: 1 }, { tag: "H7", start: 2 }], { used: new Set(), ep: "399", step: 10, start: 10, pad: 4, timeline: [] });
  assert.deepStrictEqual(it.map((x) => x.finalCode), ["SHOW_399_H7_0010", "SHOW_399_H7_0020"]);
}
// ---- PNG overlay helpers
{
  assert.strictEqual(C.overlayFolder("/Volumes/vfx/shot_ids/", "108", "00_SHOW_108 R2: VFX", new Date(2026, 10, 12, 3, 7)),
    "/Volumes/vfx/shot_ids/108/Shot ID Images/00_SHOW_108 R2_ VFX 2026-11-12 03.07");
  assert.strictEqual(C.overlayCode("SHOW_108_RB_10801827.png"), "SHOW_108_RB_10801827");
  assert.strictEqual(C.overlayCode("show_104_ra_90647.PNG"), "SHOW_104_RA_90647");
  assert.strictEqual(C.overlayCode("A001C003_240131.mxf"), "");
  const shots = [{ code: "SHOW_108_A_10", start: 0, end: 2 }, { code: "SHOW_108_B_20", start: 2, end: 4 }, { code: "SHOW_108_C_30", start: 4, end: 6 }, { code: "SHOW_108_D_40", start: 8, end: 8 }];
  const on = [{ name: "SHOW_108_A_10.png", start: 0, end: 2 }, { name: "something.mov", start: 4.5, end: 5 }];
  const pl = C.planOverlays(shots, on);
  assert.deepStrictEqual(pl.map((p) => p.state), ["exists", "new", "blocked"], "zero-length shot dropped, states right");
  const two = C.planOverlays([{ code: "SHOW_108_A_10", start: 10, end: 12 }, { code: "SHOW_108_B_20", start: 10, end: 12 }, { code: "SHOW_108_C_30", start: 12, end: 13 }], []);
  assert.deepStrictEqual(two.map((p) => p.state), ["new", "blocked", "new"], "two codes on one span: only the first gets the PNG");
}

// ---- a locator inside its own spanner is the same shot (listed, captioned and overlaid once)
{
  const clips = [{ index: 0, name: "a.mov", source: "a.mov", start: 0, end: 4 }, { index: 1, name: "b.mov", source: "b.mov", start: 4, end: 8 }, { index: 2, name: "c.mov", source: "c.mov", start: 8, end: 12 }];
  const markers = [
    { name: "SHOW_108_A_10", comments: "", start: 0, duration: 4 },                 // spanner
    { name: "SHOW_108_A_10  paint", comments: "paint", start: 1.5, duration: 0 },   // its locator
    { name: "SHOW_108_B_20  roto", comments: "roto", start: 5, duration: 0 },       // locator only (older cuts)
    { name: "SHOW_108_A_10  again", comments: "", start: 9, duration: 0 },          // same code on another shot: a real duplicate
  ];
  const p = C.planJobs({ clips, markers, overlays: [], source: "markers" });
  assert.deepStrictEqual(p.jobs.map((j) => [j.code, j.start, j.end, j.origin]), [["SHOW_108_A_10", 0, 4, "marker (range)"], ["SHOW_108_B_20", 4, 8, "marker"], ["SHOW_108_A_10", 8, 12, "marker"]]);
  assert.strictEqual(p.locators, 1, "one locator folded into its spanner");
  assert.ok(p.jobs[0].flags.some((f) => /used 2x/.test(f)) && p.jobs[2].flags.some((f) => /used 2x/.test(f)), "the real duplicate is still flagged");
  assert.ok(!p.jobs[1].flags.some((f) => /used/.test(f)));
  assert.strictEqual(C.toSRT(p.jobs, 24).count, 3, "one caption per shot");
}


// ---- the default form: PROJECT_SCENE_NUMBER, each scene counting on its own
{
  C.setFormat({ prefix: "show", ep: false, tag: true });
  assert.deepStrictEqual(C.getFormat(), { prefix: "SHOW", ep: false, tag: true });
  assert.strictEqual(C.findShotCode("note about SHOW_023_0010 here"), "SHOW_023_0010");
  assert.strictEqual(C.findShotCode("show_23a_0020_20240131.mov"), "SHOW_23A_0020", "a delivery date is not part of the code");
  assert.strictEqual(C.findShotCode("SHOW_0010"), null, "the scene is required in this form");
  assert.strictEqual(C.findShotCode("OTHER_023_0010"), null, "another project's code is not ours");
  assert.deepStrictEqual(C.parseCode("SHOW_023_0010"), { ep: "", tag: "023", num: 10, width: 4 });
  assert.strictEqual(C.formatCode("", "23a", 15, 4), "SHOW_23A_0015");
  assert.strictEqual(C.overlayCode("SHOW_023_0010.png"), "SHOW_023_0010");
  assert.strictEqual(C.overlayCode("show_023_0010 2.png"), "SHOW_023_0010");
  assert.strictEqual(C.overlayFolder("/Volumes/vfx/shot_ids/", "", "Reel 1: VFX", new Date(2026, 0, 2, 3, 4)), "/Volumes/vfx/shot_ids/Shot ID Images/Reel 1_ VFX 2026-01-02 03.04");
  assert.strictEqual(C.markerNotes("SHOW_023_0010  Paint out boom  #vfx", "SHOW_023_0010  Paint out boom  #vfx"), "Paint out boom #vfx");
  const tl = [{ code: "SHOW_023_0010", start: 10 }, { code: "SHOW_023_0020", start: 20 }, { code: "SHOW_024_0010", start: 30 }, { code: "SHOW_024_0020", start: 40 }];
  const used = new Set(tl.map((t) => t.code));
  const opts = { used, step: 10, start: 10, pad: 4, scope: "camera", timeline: tl };
  // between two shots of scene 23, after the last shot of scene 24, a first shot for scene 25, and one with no scene
  const it = C.allocateSlots([{ tag: "023", start: 15 }, { tag: "024", start: 45 }, { tag: "025", start: 50 }, { tag: "", start: 55 }], opts);
  assert.deepStrictEqual(it.map((x) => x.finalCode + ":" + x.state), ["SHOW_023_0015:ok", "SHOW_024_0030:ok", "SHOW_025_0010:ok", ":needs-tag"]);
  assert.strictEqual(it.info.key, "023"); assert.strictEqual(it.info.run, 2);
  // two new shots in one gap split it; a taken number is stepped around
  const two = C.allocateSlots([{ tag: "023", start: 12 }, { tag: "023", start: 16 }], opts);
  assert.deepStrictEqual(two.map((x) => x.finalCode), ["SHOW_023_0013", "SHOW_023_0017"]);
  const around = C.allocateSlots([{ tag: "023", start: 15 }], Object.assign({}, opts, { used: new Set([...used, "SHOW_023_0015"]) }));
  assert.ok(["SHOW_023_0014", "SHOW_023_0016"].includes(around[0].finalCode), "steps around 0015: " + around[0].finalCode);
  // the same number may live in two scenes; inside one scene it may not
  const preset = C.allocateSlots([{ code: "SHOW_025_0010", start: 60 }, { code: "SHOW_024_0010", start: 61 }, { code: "nonsense", start: 62 }], opts);
  assert.deepStrictEqual(preset.map((x) => x.state), ["ok", "dup", "bad-code"]);
  // next-after-the-highest, per scene
  const app = C.allocate([{ tag: "023" }, { tag: "030" }, { tag: "" }], { used, step: 10, start: 10, pad: 4, scope: "camera" });
  assert.deepStrictEqual(app.map((x) => x.finalCode + ":" + x.state), ["SHOW_023_0030:ok", "SHOW_030_0010:ok", ":needs-tag"]);
  // one count for every shot, whatever the scene
  const all = C.allocate([{ tag: "030" }], { used, step: 10, start: 10, pad: 4, scope: "episode" });
  assert.strictEqual(all[0].finalCode, "SHOW_030_0030");
  // a breakdown file may call the column Scene
  const bd = C.parseBreakdown("TC In,TC Out,Scene,Shot Code,Notes\n01:00:10:00,01:00:12:00,23A,,Paint out boom\n01:00:20:00,01:00:22:00,,SHOW_024_0050,Given", 24, 3600);
  assert.deepStrictEqual(bd.rows.map((r) => [r.tag, r.code, r.note]), [["23A", "", "Paint out boom"], ["", "SHOW_024_0050", "Given"]]);
}

// ---- other forms: a project code with an underscore, no middle part, an episode and no middle part
{
  C.setFormat({ prefix: "abc_s01", ep: false, tag: true });
  assert.strictEqual(C.findShotCode("ABC_S01_012_0040_20240131"), "ABC_S01_012_0040");
  assert.deepStrictEqual(C.parseCode("ABC_S01_012_0040"), { ep: "", tag: "012", num: 40, width: 4 });
  C.setFormat({ prefix: "ABC", ep: false, tag: false });
  assert.strictEqual(C.findShotCode("see ABC_0010 and ABC_0020"), "ABC_0010");
  assert.deepStrictEqual(C.parseCode("ABC_0010"), { ep: "", tag: "", num: 10, width: 4 });
  assert.strictEqual(C.formatCode("", "", 20, 3), "ABC_020");
  const none = C.allocateSlots([{ start: 15 }, { start: 30 }], { used: new Set(["ABC_0010", "ABC_0020"]), step: 10, start: 10, pad: 4, timeline: [{ code: "ABC_0010", start: 10 }, { code: "ABC_0020", start: 20 }] });
  assert.deepStrictEqual(none.map((x) => x.finalCode), ["ABC_0015", "ABC_0030"]);
  C.setFormat({ prefix: "ABC", ep: true, tag: false });
  assert.deepStrictEqual(C.parseCode("ABC_102_0010"), { ep: "102", tag: "", num: 10, width: 4 });
  assert.strictEqual(C.formatCode("102", "", 10, 4), "ABC_102_0010");
  assert.strictEqual(C.overlayFolder("/x", "102", "Seq", new Date(2026, 0, 2, 3, 4)), "/x/102/Shot ID Images/Seq 2026-01-02 03.04");
  const epOnly = C.allocate([{}, {}], { used: new Set(["ABC_102_0010"]), ep: "102", step: 10, start: 10, pad: 4 });
  assert.deepStrictEqual(epOnly.map((x) => x.finalCode), ["ABC_102_0020", "ABC_102_0030"]);
  assert.strictEqual(C.allocate([{}], { used: new Set(), ep: "", step: 10, start: 10, pad: 4 })[0].state, "needs-tag", "the episode is required in this form");
  C.setFormat({ prefix: "SHOW", ep: false, tag: true });
}

// ---- a breakdown file with text in the code column that is not one of this project's codes
{
  const bd = C.parseBreakdown("TC In,TC Out,Scene,Shot Code\n01:00:10:00,01:00:12:00,021,OTHER_021_0010\n01:00:13:00,01:00:14:00,021,TBD\n01:00:15:00,01:00:16:00,021,SHOW_021_0050\nx,y,,", 24, 3600);
  assert.deepStrictEqual(bd.rows.map((r) => r.code), ["", "", "SHOW_021_0050"]);
  assert.strictEqual(bd.warnings.length, 2);
  assert.ok(/OTHER_021_0010/.test(bd.warnings[0]) && /line 2/.test(bd.warnings[0]));
  assert.strictEqual(bd.errors.length, 1);
  assert.deepStrictEqual(C.parseBreakdown("", 24, 0).warnings, []);
}

console.log("core tests passed");
