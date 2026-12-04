"use strict";
// Bulk marker actions (actions.js). Runs under Node or jsc (see test/run.sh).
const assert = require("assert");
const A = require("../actions.js");
// these tests use the four-part form SHOW_<episode>_<middle>_<number>
(typeof ShotCore !== "undefined" ? ShotCore : require("../core.js")).setFormat({ prefix: "SHOW", ep: true, tag: true });

const GUARDED = "SHOW_104_GP_14600  #vfx  #skyfix\n\n— Other tool data (do not edit below) —\n{\"shot_id\":\"SHOW_104_GP_14600\",\"v\":2}";
const M = () => ([
  { name: "SHOW_399_H7_10030", comments: "Monitor dead pixels, fix wide  #vfx #screenfix", color: 0, start: 10, duration: 2 },
  { name: "SHOW_399_RA_10020  Sky swap upper left  #vfx #skyfix", comments: "SHOW_399_RA_10020  Sky swap upper left  #vfx #skyfix", color: 0, start: 5, duration: 1 },
  { name: "Reviewer Test", comments: "Fake note\nFrame.io Comment ID: TEST-0", color: 0, start: 7, duration: 0 },
  { name: "", comments: "", color: 0, start: 20, duration: 3 },
  { name: "SHOW_104_GP_14600", comments: GUARDED, color: 3, start: 30, duration: 2 },
  { name: "SHOW_399_H5_10330", comments: "", color: 1, start: 40, duration: 2 },
]);

// fields
let f = A.fields(M()[1]);
assert.strictEqual(f.shot, "SHOW_399_RA_10020", "shot from a long name");
assert.strictEqual(f.desc, "Sky swap upper left #vfx #skyfix", "desc = notes without the code");
f = A.fields(M()[4]);
assert.strictEqual(f.comment, "SHOW_104_GP_14600  #vfx  #skyfix", "comment stops at the guard line");
assert.strictEqual(f.color, "orange");

// select
assert.deepStrictEqual(A.select(M(), {}), [0, 1, 4, 5], "default = shot markers");
assert.deepStrictEqual(A.select(M(), { scope: "uncoded" }), [3], "uncoded = spanning, no code, not Frame.io");
assert.deepStrictEqual(A.select(M(), { color: 1 }), [5], "colour filter");
assert.deepStrictEqual(A.select(M(), { range: { in: 0, out: 12 } }), [0, 1], "In-Out filter");

// tidy
let r = A.plan(M(), { action: "tidy" });
assert.deepStrictEqual(r.changes.map((c) => c.i), [1, 4], "tidy only touches markers not already tidy");
assert.strictEqual(r.changes[0].after.name, "SHOW_399_RA_10020");
assert.strictEqual(r.changes[0].after.comments, "Sky swap upper left #vfx #skyfix");
assert.ok(r.changes[1].after.comments.endsWith("{\"shot_id\":\"SHOW_104_GP_14600\",\"v\":2}"), "the other tool's data kept byte for byte");

// add prefix/suffix
r = A.plan(M(), { action: "add", field: "desc", prefix: "URGENT: ", suffix: "" });
assert.strictEqual(r.changes.length, 4);
assert.strictEqual(r.changes[0].after.comments, "URGENT: Monitor dead pixels, fix wide  #vfx #screenfix");
assert.strictEqual(r.changes[1].after.name, "SHOW_399_RA_10020", "writing desc tidies a long name");
assert.ok(r.changes[2].after.comments.indexOf("do not edit below") > 0, "guard block survives a desc edit");
assert.strictEqual(r.sample.before, "Monitor dead pixels, fix wide  #vfx #screenfix");
assert.strictEqual(r.sample.after, "URGENT: Monitor dead pixels, fix wide  #vfx #screenfix");
r = A.plan(M(), { action: "add", field: "shot", suffix: "_bg01" });
assert.strictEqual(r.changes[0].after.name, "SHOW_399_H7_10030_bg01");
assert.strictEqual(r.changes[1].after.name, "SHOW_399_RA_10020_bg01  Sky swap upper left  #vfx #skyfix", "shot edit keeps the rest of the name");
assert.strictEqual(r.sample.after, "SHOW_399_H7_10030_bg01", "sample shows the suffix");
r = A.plan(M(), { action: "case", field: "shot", to: "lower", color: 1 });
assert.strictEqual(r.sample.after, "show_399_h5_10330", "sample shows the new case");
assert.deepStrictEqual(A.plan(M(), { action: "add", field: "desc" }).errors, ["type a prefix and/or a suffix"]);

// case
r = A.plan(M(), { action: "case", field: "desc", to: "upper", color: 0 });
assert.strictEqual(r.changes[0].after.comments, "MONITOR DEAD PIXELS, FIX WIDE  #VFX #SCREENFIX");
assert.strictEqual(A.sentenceCase("  ds010 - REPLACE screens"), "  Ds010 - replace screens");

// replace with shortcodes
r = A.plan(M(), { action: "replace", field: "desc", value: "<desc> (was <color>)", color: 1 });
assert.strictEqual(r.changes[0].after.comments, " (was red)", "shortcodes filled from the marker");
r = A.plan(M(), { action: "replace", field: "desc", value: "tempID <shot>", color: 1 });
assert.strictEqual(r.changes[0].after.comments, "tempID SHOW_399_H5_10330");

// substitute (case-sensitive)
r = A.plan(M(), { action: "substitute", field: "desc", find: "#vfx", to: "#VFX" });
assert.strictEqual(r.changes.length, 3, "only markers containing the text");
r = A.plan(M(), { action: "substitute", field: "shot", find: "_399_", to: "_398_" });
assert.deepStrictEqual(r.changes.map((c) => c.after.name.split(" ")[0]), ["SHOW_398_H7_10030", "SHOW_398_RA_10020", "SHOW_398_H5_10330"]);

// turnover prep
r = A.plan(M(), { action: "turnover", suffix: "_BG01", setColor: 6 });
assert.strictEqual(r.changes[0].after.name, "SHOW_399_H7_10030_BG01");
assert.strictEqual(r.changes[0].after.comments, "", "notes removed");
assert.strictEqual(r.changes[0].after.color, 6);
assert.ok(r.changes[2].after.comments.startsWith("— Other tool data"), "guard kept even when notes go");
assert.strictEqual(r.sample.after, "SHOW_399_H7_10030_BG01 (blue)");
r = A.plan(M(), { action: "turnover", suffix: "_BG01", keepNotes: true });
assert.strictEqual(r.changes[1].after.comments, "Sky swap upper left #vfx #skyfix");

// multi-find
r = A.plan(M(), { action: "multifind", list: "SHOW_399_H5_10330\nshow_399_h7_10030 \nSHOW_399_ZZ_99990", setColor: 2 });
assert.deepStrictEqual(r.changes.map((c) => c.i), [0, 5]);
assert.deepStrictEqual(r.notFound, ["SHOW_399_ZZ_99990"]);
r = A.plan(M(), { action: "multifind", list: "SHOW_399_H5_10330", addTag: "turnover" });
assert.strictEqual(r.changes[0].after.comments, "#turnover");
r = A.plan(M(), { action: "multifind", list: "SHOW_399_H7_10030", addTag: "#screenfix" });
assert.strictEqual(r.changes.length, 0, "tag already there");

// invert = undo
r = A.plan(M(), { action: "tidy" });
const inv = A.invert(r.changes);
assert.strictEqual(inv[0].after.name, M()[1].name);

// ---- marker kinds + colours
{
  const ms = [
    { name: "SHOW_108_K21_10801065  paint out rig", comments: "paint out rig", color: 0, start: 10, duration: 0 },
    { name: "SHOW_108_K21_10801065", comments: "paint out rig", color: 0, start: 9, duration: 3 },
    { name: "SHOW_108_L34_10801315", comments: "#vfx #inhouse cleanup", color: 2, start: 20, duration: 3 },
    { name: "FLAG REPLACEMENT", comments: "", color: 6, start: 30, duration: 3 },
    { name: "SHOW_108_RC_10801375", comments: "#inhouses not a tag", color: 2, start: 40, duration: 2 },
  ];
  assert.ok(A.isLocator(ms[0]) && !A.isLocator(ms[1]));
  assert.ok(A.isInHouse(ms[2]) && !A.isInHouse(ms[1]) && !A.isInHouse(ms[4]));
  let r = A.plan(ms, { action: "colours", locColor: "5", spanColor: "2", inhColor: "4" });
  assert.deepStrictEqual(r.changes.map((c) => [c.i, c.after.color]), [[0, 5], [1, 2], [2, 4]], "locator white, spanner purple, in-house yellow; FLAG left alone; already-right skipped");
  r = A.plan(ms, { action: "colours", locColor: "5", spanColor: "", inhColor: "" });
  assert.deepStrictEqual(r.changes.map((c) => c.i), [0], "a kind left on 'leave' is not touched");
  r = A.plan(ms, { action: "colours", locColor: "", spanColor: "", inhColor: "" });
  assert.ok(r.errors.length === 1);
  // tidy leaves a locator's "CODE  description" name alone
  r = A.plan(ms, { action: "tidy" });
  assert.ok(!r.changes.some((c) => c.i === 0), "tidy skips locators");
  assert.strictEqual(A.locatorName("SHOW_108_X_10", "paint out rig\nsecond line"), "SHOW_108_X_10  paint out rig");
  assert.strictEqual(A.locatorName("SHOW_108_X_10", ""), "SHOW_108_X_10");
}

// ---- a text tool with no field chosen does nothing; a shot id or a name is never replaced with nothing
{
  const ms = [
    { name: "SHOW_104_A_0010", comments: "Paint out boom  #vfx", color: 2, start: 10, duration: 4 },
    { name: "SHOW_104_A_0010  Paint out boom #vfx", comments: "Paint out boom  #vfx", color: 5, start: 11, duration: 0 },
    { name: "SHOW_104_A_0020", comments: "", color: 2, start: 20, duration: 4 },
  ];
  for (const action of ["add", "case", "replace", "substitute"]) {
    const r = A.plan(ms, { action, prefix: "X", to: "upper", value: "", find: "a" });
    assert.ok(r.errors.includes("choose a field"), action + " with no field asks for one");
    assert.strictEqual(r.changes.length, 0);
  }
  assert.ok(A.plan(ms, { action: "replace", field: "shot", value: "" }).errors.includes("type the new value"));
  assert.ok(A.plan(ms, { action: "replace", field: "name", value: "  " }).errors.includes("type the new value"));
  assert.strictEqual(A.plan(ms, { action: "replace", field: "comment", value: "" }).errors.length, 0, "notes may be emptied");
  // multi-find: a spanner and its locator are one shot, and the locator keeps its "CODE  notes" name
  const r = A.plan(ms, { action: "multifind", list: "SHOW_104_A_0010\nSHOW_104_A_0020\nSHOW_104_A_0099", addTag: "turnover" });
  assert.deepStrictEqual(r.dupes, [], "spanner + locator is not a duplicate");
  assert.deepStrictEqual(r.notFound, ["SHOW_104_A_0099"]);
  const loc = r.changes.find((c) => c.before.color === 5);
  assert.strictEqual(loc.after.name, "SHOW_104_A_0010  Paint out boom #vfx #turnover", "locator name follows its notes");
  assert.strictEqual(r.changes.find((c) => c.before.color === 2 && c.before.start === undefined && c.before.name === "SHOW_104_A_0010").after.name, "SHOW_104_A_0010");
  const two = ms.concat([{ name: "SHOW_104_A_0020", comments: "again", color: 2, start: 30, duration: 2 }]);
  assert.deepStrictEqual(A.plan(two, { action: "multifind", list: "SHOW_104_A_0020", addTag: "x" }).dupes, ["SHOW_104_A_0020"], "two spanners with one code is a duplicate");
}

console.log("actions tests passed");
