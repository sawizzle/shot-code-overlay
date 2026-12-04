"use strict";
// Random stress on the numbering and the timecode maths (core.js). Fixed seed, so a failure can be run again.
// Runs under Node or jsc (see test/run.sh).
const assert = require("assert");
const C = require("../core.js");

let seed = 987654321;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pick = (a) => a[int(0, a.length - 1)];

// ---- numbering: whatever the cut looks like, a new code is new, well-formed, and sits between its neighbours
const FORMS = [
  { prefix: "SHOW", ep: false, tag: true }, { prefix: "ABC", ep: true, tag: true },
  { prefix: "X_Y", ep: false, tag: false }, { prefix: "FILM", ep: true, tag: false },
];
let cases = 0, placed = 0, noRoom = 0;
for (let round = 0; round < 1500; round++) {
  const form = pick(FORMS); C.setFormat(form);
  const scope = pick(["episode", "camera"]), step = pick([1, 5, 10, 10, 10, 100]), pad = pick([2, 3, 4, 4, 5, 8]);
  const ep = form.ep ? pick(["101", "102", "E7"]) : "";
  const tags = form.tag ? ["010", "020", "23A", "CAM_B"] : [""];
  // an existing cut: mostly a rising run per group, with some later additions out of order and a few repeats
  const timeline = [], used = new Set();
  const counters = {};
  let t = 0;
  for (let i = int(0, 40); i > 0; i--) {
    const tag = pick(tags), k = scope === "camera" ? tag : "";
    counters[k] = (counters[k] || 0) + step * int(1, 3);
    let num = rnd() < 0.12 ? int(1, 99999999 % Math.pow(10, pad)) : counters[k];
    if (String(num).length > 8) num = num % 100000000;
    const code = C.formatCode(ep, tag, num, pad);
    t += int(1, 9) + rnd();
    if (C.parseCode(code)) { timeline.push({ code, start: t }); used.add(code); if (rnd() < 0.2) timeline.push({ code, start: t + 0.3 }); }
  }
  const n = int(1, 6), items = [];
  for (let i = 0; i < n; i++) items.push({ tag: rnd() < 0.08 ? "" : pick(tags), start: rnd() * (t + 20) });
  const slot = rnd() < 0.7;
  const opts = { used, ep, step, start: step, pad, scope, timeline, continueAfterMax: rnd() < 0.8 };
  const out = slot ? C.allocateSlots(items, opts) : C.allocate(items, opts);
  const fresh = new Set();
  for (const it of out) {
    cases++;
    assert.ok(["ok", "needs-tag", "no-room"].includes(it.state), "state " + it.state);
    if (it.state !== "ok") { assert.strictEqual(it.finalCode, "", "no code without ok"); if (it.state === "no-room") noRoom++; continue; }
    placed++;
    const pc = C.parseCode(it.finalCode);
    assert.ok(pc, "a new code is in the project's form: " + it.finalCode + " " + JSON.stringify(form));
    assert.strictEqual(C.findShotCode("x " + it.finalCode + " y"), it.finalCode, "and is found in text");
    assert.ok(!used.has(it.finalCode), "never a code already in the cut: " + it.finalCode);
    assert.ok(!fresh.has(it.finalCode), "never twice in one batch: " + it.finalCode);
    fresh.add(it.finalCode);
    assert.ok(Number.isInteger(pc.num) && pc.num >= 0, "whole number");
    if (form.ep) assert.strictEqual(pc.ep, ep.toUpperCase());
    if (scope !== "camera" || !form.tag) {
      // one count for all: the number itself is new, whatever the middle part
      for (const u of used) { const q = C.parseCode(u); assert.ok(!(q && q.ep === pc.ep && q.num === pc.num), "number " + pc.num + " already used by " + u); }
    }
    if (slot) {
      // between its neighbours in the main run it was placed against
      const run = C.mainRun(timeline, ep, scope === "camera" && form.tag ? pc.tag : undefined);
      const before = run.filter((r) => r.start <= it.start + 1e-4).pop(), after = run.filter((r) => r.start > it.start + 1e-4)[0];
      if (before) assert.ok(pc.num > before.num, it.finalCode + " comes after " + before.code);
      if (after) assert.ok(pc.num < after.num, it.finalCode + " comes before " + after.code);
    }
  }
}
assert.ok(placed > 2500, "enough cases placed: " + placed);
C.setFormat({ prefix: "SHOW", ep: false, tag: true });

// ---- timecode: text -> seconds -> text is exact at every frame, at every rate a sequence can have
for (const fps of [10, 12, 15, 23.976, 24, 25, 29.97, 30, 47.952, 48, 50, 59.94, 60, 100, 119.88, 120].map((f) => (Math.abs(f - Math.round(f)) > 0.001 ? Math.round(f) * 1000 / 1001 : f))) {
  const base = Math.round(fps), off = 3600 * base / fps;       // a sequence that starts at 01:00:00:00
  for (let i = 0; i < 400; i++) {
    const frame = i < 50 ? i : int(0, base * 3600 * 3);
    const sec = frame / fps, tc = C.formatTC(sec, fps, off);
    assert.ok(/^\d\d:\d\d:\d\d:\d{2,3}$/.test(tc), "timecode shape " + tc);
    assert.ok(Number(tc.slice(9)) < base, "frames below the rate: " + tc + " at " + fps);
    const back = C.tcToSeconds(tc, fps, off);
    assert.ok(Math.abs(back - sec) < 1e-6, "round trip at " + fps + ": frame " + frame + " -> " + tc + " -> " + back + " vs " + sec);
  }
  // captions land on whole frames, in order, and never overlap
  const jobs = []; let t = 0;
  for (let i = 0; i < 60; i++) { const len = int(1, 200) / fps; jobs.push({ code: "SHOW_010_" + String(10 + i * 10).padStart(4, "0"), start: t + rnd() * 0.01, end: t + len }); t += len + (rnd() < 0.3 ? int(0, 50) / fps : 0); }
  const srt = C.toSRT(jobs, fps);
  assert.strictEqual(srt.count, 60, "one caption per shot at " + fps);
  const times = srt.text.split("\n").filter((l) => l.includes(" --> ")).map((l) => l.split(" --> ").map((x) => { const m = x.match(/(\d+):(\d+):(\d+),(\d+)/); return ((+m[1] * 60 + +m[2]) * 60 + +m[3]) * 1000 + +m[4]; }));
  for (let i = 0; i < times.length; i++) {
    assert.ok(times[i][1] > times[i][0], "a caption has a length");
    if (i) assert.ok(times[i][0] >= times[i - 1][1], "captions do not overlap at " + fps);
    const f = times[i][0] * base / 1000;
    assert.ok(Math.abs(f - Math.round(f)) < 0.05, "caption starts on a frame at " + fps + ": " + times[i][0]);
  }
}

// ---- drop-frame timecode (written with a semicolon) in a breakdown file
{
  const fps = 30000 / 1001;
  // 00:01:00;02 is the frame after 00:00:59;29: frames 00 and 01 of that minute do not exist
  assert.ok(Math.abs(C.tcToSeconds("00:01:00;02", fps, 0) - 1800 / fps) < 1e-6, "one minute of drop-frame");
  assert.ok(Math.abs(C.tcToSeconds("00:10:00;00", fps, 0) - 17982 / fps) < 1e-6, "ten minutes: no frames dropped on the tenth");
  assert.ok(Math.abs(C.tcToSeconds("01:00:00;00", fps, 0) - 107892 / fps) < 1e-6, "one hour of drop-frame is one hour of real time");
  assert.ok(Math.abs(C.tcToSeconds("01:00:00;00", fps, 0) - 3600) < 0.01, "…to within a frame");
  // the same digits with a colon are non-drop: 3.6 seconds later by the hour
  assert.ok(Math.abs(C.tcToSeconds("01:00:00:00", fps, 0) - 3603.6) < 1e-6, "non-drop stays non-drop");
  const fps60 = 60000 / 1001;
  assert.ok(Math.abs(C.tcToSeconds("00:01:00;04", fps60, 0) - 3600 / fps60) < 1e-6, "59.94 drops four");
  // a semicolon at a rate that has no drop-frame is read as a plain separator
  assert.ok(Math.abs(C.tcToSeconds("00:01:00;02", 24, 0) - 60 - 2 / 24) < 1e-9, "24 fps has no drop-frame");
}

// ---- drop-frame timecode on screen: the way Premiere shows it, and back again, at every frame
{
  const ntsc = (n) => n * 1000 / 1001;
  // the well-known points
  assert.strictEqual(C.formatTC(1799 / ntsc(30), ntsc(30), 0, true), "00;00;59;29");
  assert.strictEqual(C.formatTC(1800 / ntsc(30), ntsc(30), 0, true), "00;01;00;02", "frames ;00 and ;01 of that minute do not exist");
  assert.strictEqual(C.formatTC(17981 / ntsc(30), ntsc(30), 0, true), "00;09;59;29");
  assert.strictEqual(C.formatTC(17982 / ntsc(30), ntsc(30), 0, true), "00;10;00;00", "nothing is dropped on the tenth minute");
  assert.strictEqual(C.formatTC(107892 / ntsc(30), ntsc(30), 0, true), "01;00;00;00", "one hour of clock time");
  assert.strictEqual(C.formatTC(3600 / ntsc(60), ntsc(60), 0, true), "00;01;00;04", "59.94 drops four");
  assert.strictEqual(C.formatTC(107892 / ntsc(30), ntsc(30), 0, false), "00:59:56:12", "the same frame in non-drop");
  // rates with no drop-frame ignore the request
  assert.strictEqual(C.formatTC(1800 / 30, 30, 0, true), "00:01:00:00");
  assert.strictEqual(C.formatTC(1440 / ntsc(24), ntsc(24), 0, true), "00:01:00:00");
  assert.strictEqual(C.dropPerMinute(ntsc(30)), 2); assert.strictEqual(C.dropPerMinute(ntsc(60)), 4); assert.strictEqual(C.dropPerMinute(ntsc(120)), 8);
  assert.strictEqual(C.dropPerMinute(30), 0); assert.strictEqual(C.dropPerMinute(ntsc(24)), 0); assert.strictEqual(C.dropPerMinute(25), 0);
  for (const fps of [ntsc(30), ntsc(60), ntsc(120)]) {
    const base = Math.round(fps), drop = base / 15;
    let last = "";
    // every frame of the first 21 minutes, then random frames across ten hours
    for (let i = 0; i < base * 60 * 21 + 3000; i++) {
      const frame = i < base * 60 * 21 ? i : int(0, base * 36000);
      const tc = C.formatTC(frame / fps, fps, 0, true);
      const m = tc.match(/^(\d\d);(\d\d);(\d\d);(\d{2,3})$/);
      assert.ok(m, "drop-frame shape " + tc);
      const mm = Number(m[2]), ss = Number(m[3]), ff = Number(m[4]);
      assert.ok(ff < base && ss < 60 && mm < 60, "in range " + tc);
      assert.ok(!(ss === 0 && ff < drop && mm % 10 !== 0), "a dropped number is never shown: " + tc + " at " + fps);
      if (i < base * 60 * 21) { assert.ok(tc > last, "timecode always moves forward: " + last + " -> " + tc); last = tc; }
      assert.ok(Math.abs(C.tcToSeconds(tc, fps, 0) - frame / fps) < 1e-6, "round trip " + tc + " at " + fps);
      // and it stays within a couple of frames of the clock
      const clock = Number(m[1]) * 3600 + mm * 60 + ss + ff / base;
      assert.ok(Math.abs(clock - frame / fps) < 3 * drop / base, "keeps step with the clock: " + tc);
    }
    // with a sequence that starts at 01;00;00;00
    const off = C.tcToSeconds("01;00;00;00", fps, 0);
    assert.strictEqual(C.formatTC(0, fps, off, true), base > 100 ? "01;00;00;000" : "01;00;00;00");
    assert.ok(Math.abs(C.tcToSeconds(C.formatTC(123.4567, fps, off, true), fps, off) - Math.round(123.4567 * fps) / fps) < 1e-6);
  }
  // captions on a drop-frame sequence are written in clock time; on a non-drop one in timecode time
  const fps = ntsc(30), jobs = [{ code: "SHOW_010_0010", start: 107892 / fps, end: 107892 / fps + 2 }];
  assert.ok(C.toSRT(jobs, fps, true).text.includes("00:59:59,996 --> "), "drop-frame: " + C.toSRT(jobs, fps, true).text.split("\n")[1]);
  assert.ok(C.toSRT(jobs, fps, false).text.includes("00:59:56,400 --> "), "non-drop: " + C.toSRT(jobs, fps, false).text.split("\n")[1]);
}

console.log("fuzz tests passed (" + cases + " new shots over 1500 random cuts, " + placed + " placed, " + noRoom + " with no room)");
