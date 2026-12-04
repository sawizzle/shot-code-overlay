// Shot Code Overlay: pure logic (no Premiere calls), so it can be unit-tested in Node.
// Loaded by index.html as a plain script (global ShotCore) and by test/core.test.js via require.
(function (root) {
  "use strict";

  const TICKS_PER_SECOND = 254016000000;
  const EPS = 1e-4;

  // A shot code is PREFIX[_EPISODE][_TAG…]_NUMBER, for example SHOW_023_0010 (project, scene, shot number).
  //   prefix  the project code, fixed text
  //   ep      an optional episode token right after the prefix
  //   tag     an optional middle token (the scene by default; a team may call it sequence, camera, reel…),
  //           one or more words joined by "_"
  // setFormat() rebuilds the patterns; every function below reads the current ones.
  const FMT = { prefix: "SHOW", ep: false, tag: true };
  let SHOT_RE = null, CODE_RE = null, PNG_RE = null, MIN_PARTS = 3;
  function reEsc(t) { return String(t).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
  function setFormat(f) {
    f = f || {};
    if (f.prefix !== undefined) FMT.prefix = String(f.prefix).trim().toUpperCase().replace(/[^A-Z0-9_]/g, "").replace(/^_+|_+$/g, "") || "SHOW";
    if (f.ep !== undefined) FMT.ep = !!f.ep;
    if (f.tag !== undefined) FMT.tag = !!f.tag;
    const pre = reEsc(FMT.prefix) + "_";
    const body = pre + (FMT.ep ? "[A-Za-z0-9]+_" : "") + (FMT.tag ? "(?:[A-Za-z0-9]+_)+" : "") + "\\d{2,8}";
    SHOT_RE = new RegExp(body + "(?!\\d)", "i");
    PNG_RE = new RegExp("^(" + body + ")(?:[ _-]?\\d+)?\\.png$", "i");
    CODE_RE = new RegExp("^" + pre + (FMT.ep ? "([A-Z0-9]+)_" : "()") + (FMT.tag ? "(.+)_" : "()") + "(\\d{2,8})$");
    MIN_PARTS = FMT.prefix.split("_").length + (FMT.ep ? 1 : 0) + (FMT.tag ? 1 : 0) + 1;
    return getFormat();
  }
  function getFormat() { return { prefix: FMT.prefix, ep: FMT.ep, tag: FMT.tag }; }
  setFormat();

  function findShotCode(...texts) {
    for (const t of texts) {
      if (!t) continue;
      const m = String(t).match(SHOT_RE);
      if (!m) continue;
      let parts = m[0].split("_");
      // "..._023_0010_20240131": a trailing delivery date after a numeric token is not part of the code
      while (parts.length > MIN_PARTS && /^20\d{6}$/.test(parts[parts.length - 1]) && /^\d{2,6}$/.test(parts[parts.length - 2])) parts.pop();
      return parts.join("_").toUpperCase();
    }
    return null;
  }

  // "SHOW_023_0010" + 10 -> "SHOW_023_0020" (keeps zero padding)
  function bumpCode(code, step) {
    const m = String(code || "").match(/^(.*_)(\d+)$/);
    if (!m) return code;
    const n = Number(m[2]) + step;
    if (n < 0) return code;
    return m[1] + String(n).padStart(m[2].length, "0");
  }

  function pad2(n) { return String(n).padStart(2, "0"); }
  // Drop-frame timecode exists at 29.97, 59.94 and 119.88: two frame numbers per 30 (so 2, 4 or 8) are skipped at
  // the start of every minute except each tenth, which keeps the timecode in step with the clock.
  function dropPerMinute(fps) {
    const base = Math.round(fps || 24);
    return (base % 30 === 0 && Math.abs((fps || 24) - base) > 0.001) ? base / 15 : 0;
  }
  // Display timecode for a time in the sequence. offsetSec = sequence start timecode in seconds.
  // dropFrame: the sequence shows drop-frame timecode (written hh;mm;ss;ff, as Premiere does); else non-drop.
  function formatTC(sec, fps, offsetSec, dropFrame) {
    if (sec === null || sec === undefined || isNaN(sec)) return "";
    const base = Math.round(fps || 24) || 24;
    let total = Math.round(((sec || 0) + (offsetSec || 0)) * (fps || 24));
    const drop = dropFrame ? dropPerMinute(fps) : 0;
    if (drop && total >= 0) {
      const per10 = base * 600 - drop * 9, perMin = base * 60 - drop;
      const tens = Math.floor(total / per10), rest = total % per10;
      total += drop * 9 * tens + (rest >= base * 60 ? drop * (1 + Math.floor((rest - base * 60) / perMin)) : 0);
    }
    const ff = ((total % base) + base) % base;
    let s = Math.floor(total / base);
    const ss = s % 60; s = Math.floor(s / 60);
    const mm = s % 60; const hh = Math.floor(s / 60);
    const sep = drop ? ";" : ":";
    return pad2(hh) + sep + pad2(mm) + sep + pad2(ss) + sep + String(ff).padStart(base > 100 ? 3 : 2, "0");
  }

  // ticks-per-frame (as Premiere reports the timebase) -> fps
  function fpsFromTimebase(tb) {
    const n = Number(tb);
    if (!n || !isFinite(n)) return 23.976;
    return TICKS_PER_SECOND / n;
  }

  // The Essential Graphics text param holds either a plain string or a JSON text document.
  function parseTextDoc(v) {
    if (typeof v !== "string") return null;
    try {
      const o = JSON.parse(v);
      if (o && typeof o === "object" && ("textEditValue" in o || Array.isArray(o.strDB))) return o;
    } catch (e) { /* plain string */ }
    return null;
  }
  function buildTextValue(oldValue, text) {
    const o = parseTextDoc(oldValue);
    if (o) {
      if ("textEditValue" in o) o.textEditValue = text;
      if (Array.isArray(o.strDB)) for (const e of o.strDB) if (e && typeof e === "object") e.str = text;
      return JSON.stringify(o);
    }
    return text;
  }
  function readTextValue(value) {
    if (typeof value !== "string") return value === undefined || value === null ? "" : String(value);
    const o = parseTextDoc(value);
    if (o) {
      if ("textEditValue" in o) return String(o.textEditValue);
      const en = o.strDB.find((e) => e && e.localeString === "en_US") || o.strDB[0];
      return en && en.str !== undefined ? String(en.str) : "";
    }
    return value;
  }
  function looksLikeText(value) { return !!parseTextDoc(value); }

  function overlaps(a0, a1, b0, b1) { return Math.min(a1, b1) - Math.max(a0, b0) > EPS; }
  function clipAt(clips, t) {
    for (const c of clips) if (t >= c.start - EPS && t < c.end - EPS) return c;
    return null;
  }

  /**
   * Build the list of overlays to make.
   *   clips:    [{ index, name, source, start, end, startTicks, endTicks }]   (target video track, seconds + tick strings)
   *   markers:  [{ name, comments, start, duration, startTicks, durationTicks }]
   *   overlays: [{ code, text, start, end }]                                   (already on the overlay track)
   *   source:   "clips" | "markers" | "both"
   * Returns { jobs, skipped }. job = { code, start, end, startTicks, endTicks, sourceName, origin, clipIndex, state }
   * state: "new" | "exists" (same code already there) | "differs" (overlay there with other text)
   */
  function planJobs({ clips, markers, overlays, source }) {
    const useClips = source === "clips" || source === "both";
    const useMarkers = source === "markers" || source === "both";
    const jobs = [];
    const skipped = [];
    const markerJobs = [];

    if (useMarkers) {
      for (const m of markers || []) {
        const code = findShotCode(m.name, m.comments);
        if (!code) { skipped.push({ what: "marker " + (m.name || "(no name)"), why: "no shot code in name or comments" }); continue; }
        if (m.duration > EPS) {
          const c = clipAt(clips, m.start);
          markerJobs.push({
            code, start: m.start, end: m.start + m.duration, startTicks: m.startTicks,
            endTicks: m.endTicks || null, sourceName: c ? c.source : "", origin: "marker (range)", clipIndex: c ? c.index : null,
          });
        } else {
          const c = clipAt(clips, m.start);
          if (!c) { skipped.push({ what: "marker " + code, why: "no clip on the target track at the marker" }); continue; }
          markerJobs.push({
            code, start: c.start, end: c.end, startTicks: c.startTicks, endTicks: c.endTicks,
            sourceName: c.source, origin: "marker", clipIndex: c.index, at: m.start,
          });
        }
      }
    }

    // A shot is a spanner plus a locator. A locator that sits inside a spanner with the same code is that
    // shot's locator, not a second shot: it is left out so the shot is listed, captioned and overlaid once.
    const spans = markerJobs.filter((j) => j.origin === "marker (range)");
    let locators = 0;
    for (let i = markerJobs.length - 1; i >= 0; i--) {
      const j = markerJobs[i];
      if (j.origin !== "marker") continue;
      if (spans.some((r) => r.code === j.code && j.at >= r.start - EPS && j.at <= r.end + EPS)) { markerJobs.splice(i, 1); locators++; }
    }

    if (useClips) {
      for (const c of clips || []) {
        const code = findShotCode(c.name, c.source);
        if (!code) { if (source === "clips") skipped.push({ what: "clip " + (c.name || c.index), why: "no shot code in clip name" }); continue; }
        // markers win over clip names
        const claimed = markerJobs.some((j) => j.clipIndex === c.index || overlaps(j.start, j.end, c.start, c.end) && j.origin === "marker (range)" && j.start <= c.start + EPS && j.end >= c.end - EPS);
        if (claimed) continue;
        jobs.push({
          code, start: c.start, end: c.end, startTicks: c.startTicks, endTicks: c.endTicks,
          sourceName: c.source, origin: "clip name", clipIndex: c.index,
        });
      }
    }
    for (const j of markerJobs) jobs.push(j);

    jobs.sort((a, b) => a.start - b.start);

    for (const j of jobs) {
      j.state = "new";
      for (const o of overlays || []) {
        if (Math.abs(o.start - j.start) < 0.5 / 24 || overlaps(o.start, o.end, j.start, j.end) && Math.abs(o.start - j.start) < (j.end - j.start) / 2) {
          j.state = (o.code === j.code || findShotCode(o.text) === j.code) ? "exists" : "differs";
          j.existingIndex = o.index;
          break;
        }
      }
    }
    // two jobs claiming the same span (e.g. two markers in one clip) are flagged, not silently doubled
    for (let i = 1; i < jobs.length; i++) {
      if (Math.abs(jobs[i].start - jobs[i - 1].start) < EPS && Math.abs(jobs[i].end - jobs[i - 1].end) < EPS && jobs[i].state === "new") {
        jobs[i].state = "dup";
      }
    }
    // review flags: things to eyeball before the overlays go in (never block a job)
    const perCode = {}, perEp = {};
    for (const j of jobs) {
      perCode[j.code.toUpperCase()] = (perCode[j.code.toUpperCase()] || 0) + 1;
      const ep = (parseCode(j.code) || {}).ep;
      if (ep) perEp[ep] = (perEp[ep] || 0) + 1;
    }
    let mainEp = null;
    for (const ep in perEp) if (mainEp === null || perEp[ep] > perEp[mainEp]) mainEp = ep;
    for (const j of jobs) {
      j.flags = [];
      if (j.origin === "marker") j.flags.push("zero-length marker, covers only the clip under it");
      if (perCode[j.code.toUpperCase()] > 1) j.flags.push("code used " + perCode[j.code.toUpperCase()] + "x");
      const ep = (parseCode(j.code) || {}).ep;
      if (ep && mainEp && ep !== mainEp) j.flags.push("episode " + ep + " in a " + mainEp + " sequence");
    }
    return { jobs, skipped, locators };
  }

  /**
   * Marker convention: Name = the shot code only, Comments = hashtags + what needs doing.
   * markerNotes takes whatever is on a marker now and returns the descriptive text with the code(s) taken out:
   *   name "SHOW_023_0010  Beauty pass  #vfx #beauty", comments (same)     -> "Beauty pass  #vfx #beauty"
   *   doubled     "CODE  #vfx #a · CODE #vfx #a"                            -> "#vfx #a"
   *   name "VFX marker", comments "needs a code"                              -> "VFX marker  needs a code"
   * Repeats between name and comments (and between " · " halves) are kept once. Returns "" when nothing is left.
   */
  function markerNotes(name, comments) {
    // another tool's block (a line saying "do not edit below" followed by its data) is kept byte for byte
    const cm = String(comments || "");
    const guard = cm.search(/^.*do not edit below.*$/im);
    if (guard >= 0) {
      const head = markerNotes(name, cm.slice(0, guard));
      return (head ? head + "\n" : "") + cm.slice(guard);
    }
    const clean = (t) => String(t || "")
      .replace(new RegExp(SHOT_RE.source + "(?:_20\\d{6})?", "gi"), " ")
      .replace(/^\s*\d+ repl(?:y|ies)\s*$/gim, "")          // Frame.io's "1 reply" line pasted with a comment
      .replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    const parts = [];
    const norm = (t) => t.toLowerCase().replace(/\s+/g, " ").trim();
    for (const block of [name, comments]) {
      for (const seg of String(block || "").split(/\s+·\s+/)) {
        const c = clean(seg);
        if (!c) continue;
        const n = norm(c);
        // a copy cut short with "…" (e.g. "#vfx #screen…") counts as a repeat of the full text
        const cut = /…$/.test(n) ? n.slice(0, -1).trim() : null;
        if (cut && parts.some((p) => norm(p).startsWith(cut))) continue;
        // drop a segment already contained in one we have; replace one that this segment contains
        if (parts.some((p) => norm(p).includes(n))) continue;
        for (let i = parts.length - 1; i >= 0; i--) if (n.includes(norm(parts[i]))) parts.splice(i, 1);
        parts.push(c);
      }
    }
    return parts.join("\n").trim();
  }

  function overlaysToTSV(rows) {
    const head = ["Shot Code", "TC In", "TC Out", "Frames", "Source Clip", "Overlay Text", "Origin"];
    const clean = (v) => String(v === undefined || v === null ? "" : v).replace(/[\t\r\n]+/g, " ");
    return [head.join("\t")].concat(rows.map((r) => [r.code, r.tcIn, r.tcOut, r.frames, r.source, r.text, r.origin].map(clean).join("\t"))).join("\n") + "\n";
  }


  // ------------------------------------------------------------------ numbering: new shot codes that never collide
  // Rules that read the middle token (scene, camera…) from a clip or source file name. None are on by default:
  // every production names its files differently, so the examples are there to be copied and changed.
  const DEFAULT_TAG_RULES = [
    "# One rule per line:   pattern  =>  TAG",
    "# The pattern is a regular expression matched against the clip / source file name.",
    "# $1 is the first group of the pattern. The first rule that matches wins.",
    "# Lines that start with # are notes. Remove the # in front of an example to use it.",
    "#",
    "# scene from a slate-style name (23A-4-B.mov -> 23A)",
    "# ^(\\d+[A-Z]?)-\\d+ => $1",
    "# scene from SC023_ or Sc_23_ (-> 023 / 23)",
    "# SC_?(\\d+) => $1",
    "# camera letter from a camera roll (A001C003_240131_R1AB.mov -> A)",
    "# ^([A-Z])\\d{3}C\\d{3} => $1",
  ].join("\n");

  function parseRules(text) {
    const rules = [];
    for (const raw of String(text || "").split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line[0] === "#") continue;
      const i = line.lastIndexOf("=>");
      if (i < 0) continue;
      const pat = line.slice(0, i).trim(), tag = line.slice(i + 2).trim();
      if (!pat || !tag) continue;
      try { rules.push({ re: new RegExp(pat, "i"), tag }); } catch (e) { /* bad regex: skip the line */ }
    }
    return rules;
  }
  // first rule that matches any of the names wins
  function tagFromName(rules, ...names) {
    for (const r of rules) {
      for (const n of names) {
        if (!n) continue;
        const m = String(n).match(r.re);
        if (m) return r.tag.replace(/\$(\d)/g, (_, d) => m[Number(d)] || "").toUpperCase();
      }
    }
    return "";
  }

  // "SHOW_023_0010" -> { ep:"", tag:"023", num:10, width:4 }; with an episode token "SHOW_101_023_0010" -> ep "101".
  // ep / tag are "" when the format does not use them.
  function parseCode(code) {
    const m = String(code || "").toUpperCase().match(CODE_RE);
    return m ? { ep: m[1] || "", tag: m[2] || "", num: Number(m[3]), width: m[3].length } : null;
  }
  function formatCode(ep, tag, num, pad) {
    const parts = [FMT.prefix];
    if (FMT.ep) parts.push(String(ep || "").toUpperCase());
    if (FMT.tag) parts.push(String(tag || "").toUpperCase());
    parts.push(String(num).padStart(pad || 4, "0"));
    return parts.join("_");
  }
  const cleanTag = (t) => String(t || "").trim().toUpperCase().replace(/[^A-Z0-9_]/g, "").replace(/^_+|_+$/g, "");

  // every shot code inside a block of text (marker list, Flow/ShotGrid export, pasted column...)
  function findAllShotCodes(text) {
    const out = [];
    const re = new RegExp(SHOT_RE.source, "gi");
    let m;
    while ((m = re.exec(String(text || ""))) !== null) {
      const c = findShotCode(m[0]);
      if (c) out.push(c);
    }
    return out;
  }

  // Set of upper-case codes already taken, from any mix of texts and code lists.
  function usedCodeSet(texts, codes) {
    const used = new Set();
    for (const t of texts || []) for (const c of findAllShotCodes(t)) used.add(c);
    for (const c of codes || []) if (c) used.add(String(c).toUpperCase());
    return used;
  }

  /**
   * Give every item a code.
   *   items:  [{ tag, code? }]   (code = a code that was handed in, e.g. from a CSV; it is only checked, never changed)
   *   opts:   { used:Set, ep, start, step, pad, continueAfterMax, scope }
   *     scope "episode" (default): one count for everything (per episode when the format has one), whatever the
   *            middle token. "camera": each middle token (scene, camera…) counts on its own.
   * state: "ok" | "needs-tag" | "dup" (preset code already taken or repeated in this batch)
   *        | "num-taken" (one-count scope: that number is already used under another token) | "bad-code"
   * Continue-after-highest only looks at numbers with the usual digit count, so one odd eight-digit code
   * cannot throw a four-digit count off. Anything already taken is skipped.
   * Returns items; items.info = { series: digits looked at, after: { key: highest } }.
   */
  function allocate(items, opts) {
    const used = new Set(opts.used || []);
    const step = Math.max(1, Number(opts.step) || 10);
    const start = Math.max(0, Number(opts.start) === 0 ? 0 : (Number(opts.start) || step));
    const pad = Math.max(1, Number(opts.pad) || 4);
    const cont = opts.continueAfterMax !== false;
    const byEpisode = opts.scope !== "camera";
    const keyOf = (ep, tag) => byEpisode ? ep : ep + "|" + tag;
    // numbers taken per episode (any camera), and the usual digit count per episode
    const takenNums = {}, widths = {};
    const parsed = [];
    for (const c of used) {
      const pc = parseCode(c);
      if (!pc) continue;
      parsed.push(pc);
      (takenNums[pc.ep] = takenNums[pc.ep] || new Set()).add(pc.num);
      const w = (widths[pc.ep] = widths[pc.ep] || {});
      w[pc.width] = (w[pc.width] || 0) + 1;
    }
    const series = {};
    for (const ep in widths) {
      let best = null;
      for (const w in widths[ep]) if (best === null || widths[ep][w] > widths[ep][best] || widths[ep][w] === widths[ep][best] && Number(w) > Number(best)) best = w;
      series[ep] = Number(best);
    }
    const maxBy = {};
    for (const pc of parsed) {
      if (pc.width !== series[pc.ep]) continue;
      const k = keyOf(pc.ep, pc.tag);
      if (maxBy[k] === undefined || pc.num > maxBy[k]) maxBy[k] = pc.num;
    }
    const numFree = (ep, n) => !byEpisode || !(takenNums[ep] && takenNums[ep].has(n));
    const take = (ep, n) => (takenNums[ep] = takenNums[ep] || new Set()).add(n);
    // reserve preset codes first so generated ones can never land on them
    for (const it of items) {
      if (!it.code) continue;
      const c = String(it.code).toUpperCase();
      const pc = parseCode(c);
      if (!SHOT_RE.test(c) || !pc) { it.state = "bad-code"; it.finalCode = c; continue; }
      it.finalCode = c;
      if (used.has(c)) { it.state = "dup"; continue; }
      if (!numFree(pc.ep, pc.num)) { it.state = "num-taken"; continue; }
      used.add(c); take(pc.ep, pc.num); it.state = "ok";
    }
    const next = {};
    for (const it of items) {
      if (it.code) continue;
      const tag = FMT.tag ? cleanTag(it.tag) : "";
      const ep = FMT.ep ? String(it.ep || opts.ep || "").toUpperCase() : "";
      if ((FMT.tag && !tag) || (FMT.ep && !ep)) { it.state = "needs-tag"; it.finalCode = ""; continue; }
      const k = keyOf(ep, tag);
      if (next[k] === undefined) next[k] = (cont && maxBy[k] !== undefined) ? maxBy[k] + step : start;
      let code = formatCode(ep, tag, next[k], pad);
      while (used.has(code) || !numFree(ep, next[k])) { next[k] += step; code = formatCode(ep, tag, next[k], pad); }
      used.add(code); take(ep, next[k]); next[k] += step;
      it.finalCode = code; it.state = "ok";
    }
    items.info = { series, after: maxBy, scope: byEpisode ? "episode" : "camera" };
    return items;
  }

  /**
   * The main run: the shot numbers in cut order, keeping only the longest rising chain. Anything out of order (a
   * block of shots added later with high numbers, a one-off) is left out, so it can never be picked as a neighbour.
   *   timeline: [{ code, start }]   ep: the episode ("" when the format has none)
   *   tag: when given, only codes with that middle token (each scene counting on its own)
   *   Returns [{ code, num, start }] sorted by start, numbers strictly rising.
   */
  function mainRun(timeline, ep, tag) {
    const seen = new Set(), rows = [], widths = {};
    for (const t of (timeline || []).slice().sort((a, b) => a.start - b.start)) {
      const c = String(t.code || "").toUpperCase(), pc = parseCode(c);
      if (!pc || pc.ep !== String(ep || "") || seen.has(c)) continue;     // a locator and its spanner carry the same code
      if (tag !== undefined && tag !== null && pc.tag !== tag) continue;
      seen.add(c);
      rows.push({ code: c, num: pc.num, width: pc.width, start: t.start });
      widths[pc.width] = (widths[pc.width] || 0) + 1;
    }
    let width = null;
    for (const w in widths) if (width === null || widths[w] > widths[width] || widths[w] === widths[width] && Number(w) > Number(width)) width = w;
    const pool = rows.filter((r) => r.width === Number(width));
    // longest strictly increasing subsequence (n is a few hundred: the simple O(n^2) form is plenty)
    const len = [], prev = [];
    let best = -1;
    for (let i = 0; i < pool.length; i++) {
      len[i] = 1; prev[i] = -1;
      for (let j = 0; j < i; j++) if (pool[j].num < pool[i].num && len[j] + 1 > len[i]) { len[i] = len[j] + 1; prev[i] = j; }
      if (best < 0 || len[i] > len[best]) best = i;
    }
    const run = [];
    for (let i = best; i >= 0; i = prev[i]) run.push(pool[i]);
    run.reverse();
    run.width = width === null ? 0 : Number(width);
    return run;
  }

  /**
   * Slot-in numbering: a new shot takes a number BETWEEN its neighbours in cut order, in the main run. One shot
   * in a step-10 gap gets the 5 (…060, …070 -> …065); two split it (…063, …067). After the last shot the run simply
   * continues by `step`. A number already used is stepped around; a gap with no free number left is reported
   * ("no-room"), never forced.
   *   items: [{ tag, start, code? }]  (code = handed in, only checked)
   *   opts:  { used:Set, ep, step, start, pad, scope, timeline:[{ code, start }] }
   *     scope "episode" (default): one run for everything. "camera": each middle token (scene…) has its own run.
   * state: "ok" | "needs-tag" | "no-room" | "dup" | "num-taken" | "bad-code".  items.info = { mode, run, width }
   */
  function allocateSlots(items, opts) {
    const used = new Set(opts.used || []);
    const step = Math.max(1, Number(opts.step) || 10);
    const first = Math.max(0, Number(opts.start) === 0 ? 0 : (Number(opts.start) || step));
    const ep = FMT.ep ? String(opts.ep || "").toUpperCase() : "";
    const perTag = FMT.tag && opts.scope === "camera";
    const keyOf = (tag) => (perTag ? tag : "");
    const takenBy = {};
    const takenOf = (k) => (takenBy[k] = takenBy[k] || new Set());
    for (const c of used) { const pc = parseCode(c); if (pc && pc.ep === ep) takenOf(keyOf(pc.tag)).add(pc.num); }
    for (const it of items) {
      if (!it.code) continue;
      const c = String(it.code).toUpperCase(), pc = parseCode(c);
      it.finalCode = c;
      if (!SHOT_RE.test(c) || !pc) { it.state = "bad-code"; continue; }
      if (used.has(c)) { it.state = "dup"; continue; }
      if (pc.ep === ep && takenOf(keyOf(pc.tag)).has(pc.num)) { it.state = "num-taken"; continue; }
      used.add(c); if (pc.ep === ep) takenOf(keyOf(pc.tag)).add(pc.num); it.state = "ok";
    }
    // the new shots, by the run they belong to (one run, or one per middle token)
    const groups = {}, order = [];
    for (const it of items.filter((x) => !x.code).sort((a, b) => a.start - b.start)) {
      it._tag = FMT.tag ? cleanTag(it.tag) : "";
      const k = keyOf(it._tag);
      if (!groups[k]) { groups[k] = []; order.push(k); }
      groups[k].push(it);
    }
    let info = null;
    for (const k of order) {
      const fresh = groups[k];
      if (perTag && !k) { for (const it of fresh) { it.state = "needs-tag"; it.finalCode = ""; delete it._tag; } continue; }
      const run = mainRun(opts.timeline, ep, perTag ? k : undefined);
      const pad = Math.max(1, Number(opts.pad) || 4, run.width || 0);
      const taken = takenOf(k);
      if (!info) info = { mode: "slot", run: run.length, width: run.width, first: run.length ? run[0].num : null, last: run.length ? run[run.length - 1].num : null, key: k };
      // group the new shots by the gap they fall in: gap g sits after run[g - 1] and before run[g]
      const gaps = {};
      for (const it of fresh) {
        let g = 0;
        while (g < run.length && run[g].start <= it.start + EPS) g++;
        (gaps[g] = gaps[g] || []).push(it);
      }
      for (const gk in gaps) {
        const g = Number(gk), list = gaps[gk], n = list.length;
        const lo = g > 0 ? run[g - 1].num : null, hi = g < run.length ? run[g].num : null;
        // before the first shot of the run: count back from it by `step`
        const floor = lo === null ? (hi === null ? first - step : Math.max(-1, hi - step * (n + 1))) : lo;
        let last = floor;
        list.forEach((it, i) => {
          let ideal, max;
          if (hi === null) { ideal = last + step; max = Infinity; }
          else { ideal = floor + Math.round((hi - floor) * (i + 1) / (n + 1)); max = hi - 1 - (n - 1 - i); }
          const min = last + 1;
          let num = Math.min(Math.max(ideal, min), max), found = min <= max;
          if (found && taken.has(num)) {
            found = false;
            for (let d = 1; d <= (max === Infinity ? 100000 : max - min); d++) {
              // open-ended (after the last shot): keep stepping by `step`; inside a gap: nearest free number
              const tries = max === Infinity ? [num + d * step] : [num + d, num - d];
              const hit = tries.find((x) => x >= min && x <= max && !taken.has(x));
              if (hit !== undefined) { num = hit; found = true; break; }
            }
          }
          const tag = it._tag; delete it._tag;
          if (!found || num < 0) { it.state = "no-room"; it.finalCode = ""; return; }
          taken.add(num); last = num;
          if ((FMT.tag && !tag) || (FMT.ep && !ep)) { it.state = "needs-tag"; it.finalCode = ""; it.num = num; return; }
          it.finalCode = formatCode(ep, tag, num, pad); it.state = "ok"; it.num = num;
          used.add(it.finalCode);
        });
      }
    }
    if (!info) { const run = mainRun(opts.timeline, ep, perTag ? null : undefined); info = { mode: "slot", run: perTag ? 0 : run.length, width: run.width, first: !perTag && run.length ? run[0].num : null, last: !perTag && run.length ? run[run.length - 1].num : null, key: "" }; }
    items.info = info;
    return items;
  }

  // ------------------------------------------------------------------ PNG overlays: where the files go
  // <base>[/<episode>]/Shot ID Images/<sequence name> <YYYY-MM-DD HH.MM>/<CODE>.png
  function safeName(s) { return String(s || "").replace(/[\/\\:*?"<>|\r\n\t]+/g, "_").replace(/\s+/g, " ").trim(); }
  function overlayFolder(base, ep, seqName, date) {
    const d = date || new Date(), p2 = (n) => String(n).padStart(2, "0");
    const stamp = d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate()) + " " + p2(d.getHours()) + "." + p2(d.getMinutes());
    return String(base || "").replace(/\/+$/, "") + (FMT.ep ? "/" + (ep || "000") : "") + "/Shot ID Images/" + safeName(seqName).slice(0, 80) + " " + stamp;
  }
  // a shot-ID overlay clip is named after its file: CODE.png (case and a copy suffix aside)
  function overlayCode(name) {
    const m = String(name || "").match(PNG_RE);
    return m ? m[1].toUpperCase() : "";
  }
  /**
   * Which shots get a PNG, against what is already on the overlay track.
   *   shots:  [{ code, start, end, ... }]      onTrack: [{ name, start, end }]
   * state: "new" | "exists" (that code's PNG already covers it) | "blocked" (something else is in the way)
   */
  function planOverlays(shots, onTrack) {
    const seen = new Set(), taking = [];
    return (shots || []).filter((s) => s.end > s.start + EPS).map((s) => {
      const hit = (onTrack || []).filter((c) => overlaps(c.start, c.end, s.start, s.end));
      const key = s.code + "|" + s.start.toFixed(3);
      // two shots of this very batch must not land on each other either (two markers on one span)
      const mate = taking.find((t) => overlaps(t.start, t.end, s.start, s.end));
      let state = "new", why = "";
      if (seen.has(key)) { state = "exists"; why = "listed twice"; }
      else if (hit.some((c) => overlayCode(c.name) === s.code)) { state = "exists"; why = "already on the track"; }
      else if (hit.length) { state = "blocked"; why = "the track already has " + hit[0].name + " there"; }
      else if (mate) { state = "blocked"; why = "overlaps " + mate.code + ", which gets the PNG"; }
      else taking.push(s);
      seen.add(key);
      return Object.assign({}, s, { state, why });
    });
  }

  // ------------------------------------------------------------------ breakdown import (CSV / TSV, sequence timecode)
  function splitDelimited(line, delim) {
    const out = []; let cur = "", q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) { if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
      else if (ch === '"') q = true;
      else if (ch === delim) { out.push(cur); cur = ""; }
      else cur += ch;
    }
    out.push(cur);
    return out.map((x) => x.trim());
  }
  // hh:mm:ss:ff -> sequence seconds, or plain seconds. A semicolon before the frames (hh:mm:ss;ff, or Premiere's
  // hh;mm;ss;ff) is drop-frame timecode at 29.97, 59.94 and 119.88.
  function tcToSeconds(str, fps, offsetSec) {
    const t = String(str || "").trim();
    let m = t.match(/^(\d{1,2})[:;](\d{2})[:;](\d{2})([:;.])(\d{2,3})$/);
    if (m) {
      const rate = fps || 24, base = Math.round(rate);
      let frames = ((Number(m[1]) * 60 + Number(m[2])) * 60 + Number(m[3])) * base + Number(m[5]);
      const drop = m[4] === ";" ? dropPerMinute(rate) : 0;
      if (drop) {
        const minutes = Number(m[1]) * 60 + Number(m[2]);
        frames -= drop * (minutes - Math.floor(minutes / 10));
      }
      return frames / rate - (offsetSec || 0);
    }
    m = t.match(/^(\d+(?:\.\d+)?)\s*s?$/i);
    return m ? Number(m[1]) : null;
  }
  const HEAD = {
    tcin: "in", in: "in", start: "in", recordin: "in", timecodein: "in", sequencein: "in", seqin: "in",
    tcout: "out", out: "out", end: "out", recordout: "out", timecodeout: "out", sequenceout: "out", seqout: "out",
    shotcode: "code", code: "code", shot: "code", shotid: "code", shotname: "code", name: "code",
    tag: "tag", scene: "tag", sc: "tag", camera: "tag", cam: "tag", prefix: "tag", position: "tag",
    note: "note", notes: "note", comment: "note", comments: "note", description: "note",
  };
  // split into records, keeping line breaks that sit inside "quoted" cells (Excel writes multi-line notes that way)
  function splitRecords(text) {
    const out = []; let cur = "", q = false;
    const s = String(text || "").replace(/^﻿/, "");
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (ch === '"') { q = !q; cur += ch; continue; }
      if (!q && (ch === "\n" || ch === "\r")) {
        if (ch === "\r" && s[i + 1] === "\n") i++;
        out.push(cur); cur = ""; continue;
      }
      cur += ch;
    }
    out.push(cur);
    return out;
  }
  function parseBreakdown(text, fps, offsetSec) {
    const lines = splitRecords(text).filter((l) => l.trim());
    const rows = [], errors = [], warnings = [];
    if (!lines.length) return { rows, errors: ["The file is empty"], warnings };
    const delim = (lines[0].match(/\t/g) || []).length ? "\t" : (lines[0].match(/;/g) || []).length > (lines[0].match(/,/g) || []).length ? ";" : ",";
    let cols = splitDelimited(lines[0], delim);
    let map = {}, first = 0;
    const heads = cols.map((c) => HEAD[c.toLowerCase().replace(/[^a-z]/g, "")] || null);
    if (heads.includes("in") && heads.includes("out")) { heads.forEach((h, i) => { if (h && map[h] === undefined) map[h] = i; }); first = 1; }
    else { map = { in: 0, out: 1, tag: 2, code: 3, note: 4 }; }   // no header: In, Out, Tag, Code, Note
    for (let li = first; li < lines.length; li++) {
      const f = splitDelimited(lines[li], delim);
      const a = tcToSeconds(f[map.in], fps, offsetSec), b = tcToSeconds(f[map.out], fps, offsetSec);
      if (a === null || b === null) { errors.push("line " + (li + 1) + ": cannot read the timecodes"); continue; }
      if (b <= a) { errors.push("line " + (li + 1) + ": Out is not after In"); continue; }
      const given = map.code !== undefined ? String(f[map.code] || "").trim() : "";
      // text in the code column that is not a code in this project's form is reported, and the row gets a new code
      if (given && !findShotCode(given)) warnings.push("line " + (li + 1) + ": \"" + given.slice(0, 40) + "\" is not a shot code in this project's form, so the row gets a new code");
      rows.push({
        start: a, end: b,
        tag: map.tag !== undefined ? (f[map.tag] || "") : "",
        code: findShotCode(given) || "",
        note: map.note !== undefined ? (f[map.note] || "") : "",
      });
    }
    return { rows, errors, warnings };
  }


  // ------------------------------------------------------------------ captions (.srt) export
  function srtTime(sec) {
    let ms = Math.max(0, Math.round(sec * 1000));
    const h = Math.floor(ms / 3600000); ms -= h * 3600000;
    const m = Math.floor(ms / 60000); ms -= m * 60000;
    const s = Math.floor(ms / 1000); ms -= s * 1000;
    return pad2(h) + ":" + pad2(m) + ":" + pad2(s) + "," + String(ms).padStart(3, "0");
  }
  /**
   * Shot list -> SubRip text. One caption per shot, text = the shot code, times = sequence time.
   * A caption track cannot overlap itself, so a shot that runs into the next one is shortened to end one frame
   * before it (reported in `trimmed`). Two entries with the same code and span collapse to one.
   * jobs: [{ code, start, end }]   Returns { text, count, trimmed:[code], dropped:[code] }
   *
   * Premiere reads .srt times as timecode at the NOMINAL rate (24 for 23.976, 30 for 29.97), not as wall-clock
   * seconds. Real seconds drift late on a 23.976 sequence: about 50 frames by 35 minutes in. So each time is
   * turned into a frame count at the real rate, then written as frames / nominal rate.
   */
  function toSRT(jobs, fps, dropFrame) {
    const rate = fps || 24, frame = 1 / rate;
    // a sequence that shows drop-frame timecode keeps step with the clock, so its times are written as they are
    const nominal = (dropFrame && dropPerMinute(rate)) ? rate : (Math.round(rate) || 24);
    // a marker can sit between two frames; captions go on whole frames
    const snap = (t) => Math.round(t * rate) / rate;
    const tcTime = (t) => srtTime(Math.round(t * rate) / nominal);
    const bySpan = new Map();
    const dropped = [], merged = [];
    for (const j of jobs || []) {
      if (j.start === null || j.end === null || !(j.end > j.start)) { dropped.push(j.code); continue; }
      const s0 = snap(j.start), e0 = Math.max(snap(j.end), s0 + frame);
      const k = s0.toFixed(3) + "|" + e0.toFixed(3);
      const row = bySpan.get(k);
      if (!row) { bySpan.set(k, { codes: [j.code], start: s0, end: e0 }); continue; }
      if (row.codes.includes(j.code)) { dropped.push(j.code); continue; }   // the same marker twice
      row.codes.push(j.code); merged.push(j.code);                           // two codes on one span: both lines kept
    }
    const rows = Array.from(bySpan.values()).sort((a, b) => a.start - b.start || a.end - b.end);
    const trimmed = [];
    for (let i = 0; i + 1 < rows.length; i++) {
      if (rows[i].end > rows[i + 1].start + 1e-6) {
        rows[i].end = Math.max(rows[i].start + frame, rows[i + 1].start - frame);
        trimmed.push(rows[i].codes[0]);
      }
    }
    const text = rows.map((r, i) => (i + 1) + "\n" + tcTime(r.start) + " --> " + tcTime(r.end) + "\n" + r.codes.join("\n") + "\n").join("\n");
    return { text, count: rows.length, trimmed, dropped, merged };
  }

  const api = { mainRun, allocateSlots, safeName, overlayFolder, overlayCode, planOverlays, markerNotes, toSRT, srtTime, DEFAULT_TAG_RULES, parseRules, tagFromName, parseCode, formatCode, cleanTag, setFormat, getFormat, findAllShotCodes, usedCodeSet, allocate, parseBreakdown, tcToSeconds, dropPerMinute, TICKS_PER_SECOND, findShotCode, bumpCode, formatTC, fpsFromTimebase, buildTextValue, readTextValue, looksLikeText, planJobs, overlaysToTSV, clipAt, overlaps };
  Object.defineProperty(api, "SHOT_RE", { enumerable: true, get: () => SHOT_RE });
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.ShotCore = api;
})(typeof self !== "undefined" ? self : this);
