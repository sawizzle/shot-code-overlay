// Shot Code Overlay: bulk marker actions (pure logic, no Premiere calls).
// Loaded by index.html after core.js (global ShotActions) and by the tests via require.
//
// A marker here is { name, comments, color, start, duration } (color = Premiere colour index 0-7).
// Fields an action can work on:
//   shot     the shot code (lives in the marker Name; the convention is Name = code only)
//   desc     the description: hashtags + what needs doing (lives in Comments)
//   comment  the raw Comments text
//   name     the raw Name text
// Anything from a "do not edit below" line down in Comments (another tool's data block) is never changed by any action.
(function (root) {
  "use strict";
  const Core = (typeof module !== "undefined" && module.exports && typeof require === "function") ? require("./core.js") : root.ShotCore;

  // Premiere's marker colours, by index (Marker.getColorIndex / createSetColorByIndexAction)
  const COLORS = [
    { i: 0, name: "green", hex: "#3fcf6b" }, { i: 1, name: "red", hex: "#e5484d" }, { i: 2, name: "purple", hex: "#a46bf0" },
    { i: 3, name: "orange", hex: "#f2992e" }, { i: 4, name: "yellow", hex: "#e9d244" }, { i: 5, name: "white", hex: "#e6e6e6" },
    { i: 6, name: "blue", hex: "#4a8ff0" }, { i: 7, name: "cyan", hex: "#3fd4dc" },
  ];
  const colorName = (i) => (COLORS[i] ? COLORS[i].name : "");

  const FIELDS = { shot: "shot id", desc: "description", comment: "comment", name: "name" };

  function splitGuard(comments) {
    const cm = String(comments || "");
    const g = cm.search(/^.*do not edit below.*$/im);
    return g >= 0 ? { head: cm.slice(0, g).replace(/\s+$/, ""), tail: cm.slice(g) } : { head: cm, tail: "" };
  }
  function joinGuard(head, tail) { return tail ? (head ? head + "\n" + tail : tail) : head; }

  const isFrameIo = (m) => /Frame\.io Comment ID/i.test(String(m.comments || ""));
  // Marker kinds: a LOCATOR has no length (Name "CODE  description", White); a SPANNER covers
  // the shot (Name = code only; Yellow when the shot is #inhouse, otherwise Purple).
  const isLocator = (m) => !(m.duration > 0);
  const isInHouse = (m) => /(^|[^A-Za-z0-9])#in[-_ ]?house(?![A-Za-z0-9])/i.test(String(m.name || "") + "\n" + splitGuard(m.comments).head);
  const DEFAULT_COLORS = { locator: 5, spanner: 2, inhouse: 4 };
  const colorOrNull = (v) => (v === undefined || v === null || v === "" || v === "none" || v === "all") ? null : Number(v);
  // the colour a shot marker should have under the picked colours ({ locator, spanner, inhouse }; null = leave)
  function wantedColor(m, picks) {
    const p = picks || {};
    return colorOrNull(isLocator(m) ? p.locator : (isInHouse(m) ? p.inhouse : p.spanner));
  }
  // Name of a locator: "CODE  description" (first line of the notes), the house convention
  function locatorName(code, notes) {
    const first = String(notes || "").split(/\r?\n/)[0].replace(/\s+/g, " ").trim();
    return first ? code + "  " + first : code;
  }

  function fields(m) {
    const name = String(m.name || ""), comments = String(m.comments || "");
    const { head } = splitGuard(comments);
    const shot = Core.findShotCode(name, head) || "";
    return {
      shot, name, comment: head,
      // a tidy marker (Name = code only) keeps its Comments exactly as typed; otherwise the notes are pulled out
      desc: !shot || name.trim().toUpperCase() === shot && !Core.findShotCode(head) ? head.trim() : Core.markerNotes(name, head),
      color: colorName(m.color),
    };
  }

  // which markers an action looks at
  //   scope  "shots" (markers carrying a shot code, default) | "uncoded" (spanning markers with no code, not Frame.io) | "all"
  //   color  "all" | colour index;  range { in, out } seconds or null
  function select(markers, opts) {
    const o = opts || {};
    const out = [];
    (markers || []).forEach((m, i) => {
      const f = fields(m);
      if (o.scope === "all") { /* everything */ }
      else if (o.scope === "uncoded") { if (f.shot || isFrameIo(m) || !(m.duration > 0)) return; }
      else if (!f.shot) return;
      if (o.color !== undefined && o.color !== "all" && o.color !== null && o.color !== "" && Number(o.color) !== Number(m.color)) return;
      if (o.range && o.range.out > o.range.in && !(m.start >= o.range.in - 1e-3 && m.start < o.range.out)) return;
      out.push(i);
    });
    return out;
  }

  // ------------------------------------------------------------------ write a field back onto { name, comments }
  function writeField(m, field, value) {
    const name = String(m.name || ""), { head, tail } = splitGuard(m.comments);
    const v = String(value);
    if (field === "name") return { name: v, comments: m.comments || "" };
    if (field === "comment") return { name, comments: joinGuard(v, tail) };
    if (field === "desc") {
      // the description goes to Comments; a Name that also carried the notes becomes the code only
      const shot = Core.findShotCode(name, head);
      return { name: shot && Core.findShotCode(name) ? shot : name, comments: joinGuard(v, tail) };
    }
    if (field === "shot") {
      const old = Core.findShotCode(name, head);
      if (!old) return { name: v, comments: m.comments || "" };
      const re = new RegExp(old.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      if (re.test(name)) return { name: name.replace(re, v), comments: m.comments || "" };
      return { name, comments: joinGuard(head.replace(re, v), tail) };
    }
    throw new Error("unknown field " + field);
  }

  function sentenceCase(s) {
    const t = String(s).toLowerCase();
    const i = t.search(/[a-z]/);
    return i < 0 ? t : t.slice(0, i) + t[i].toUpperCase() + t.slice(i + 1);
  }
  function fillShortcodes(tpl, f) {
    return String(tpl).replace(/<(shot|desc|comment|name|color)>/gi, (_, k) => f[k.toLowerCase()] || "");
  }
  // a pasted list (one per line, or any text holding codes) -> upper-case codes / lines
  function parseList(text) {
    const codes = Core.findAllShotCodes(text);
    if (codes.length) return Array.from(new Set(codes));
    return Array.from(new Set(String(text || "").split(/[\r\n,]+/).map((x) => x.trim().toUpperCase()).filter(Boolean)));
  }

  /**
   * Plan one bulk action. Nothing is written: the result says what would change.
   *   spec.action: "tidy" | "add" | "case" | "replace" | "substitute" | "turnover" | "multifind"
   *   spec.field:  shot | desc | comment | name      (add, case, replace, substitute)
   *   add:        prefix, suffix            case: to = lower|upper|sentence
   *   replace:    value (may use <shot> <desc> <comment> <name> <color>)
   *   substitute: find (case-sensitive), to
   *   turnover:   suffix (plate name suffix), keepNotes (default false: the description is removed)
   *   multifind:  list (pasted text), addTag (optional hashtag added to the description)
   *   colours:    locColor, spanColor, inhColor (colour index or "" = leave that kind alone)
   *   all:        setColor (colour index or null), scope, color, range (see select)
   * Returns { changes:[{ i, shot, before:{name,comments,color}, after:{name,comments,color} }], skipped:[{ i, why }],
   *           sample:{ before, after } | null, notFound:[code], dupes:[code], errors:[text] }
   */
  function plan(markers, spec) {
    const s = spec || {};
    const res = { changes: [], skipped: [], sample: null, notFound: [], dupes: [], errors: [] };
    const textTool = ["add", "case", "replace", "substitute"].includes(s.action);
    const field = s.field || (textTool ? "" : "shot");
    const setColor = (s.setColor === undefined || s.setColor === null || s.setColor === "" || s.setColor === "none") ? null : Number(s.setColor);
    if (textTool && !FIELDS[field]) res.errors.push("choose a field");
    if (s.action === "add" && !s.prefix && !s.suffix) res.errors.push("type a prefix and/or a suffix");
    if (s.action === "case" && !["lower", "upper", "sentence"].includes(s.to)) res.errors.push("choose a case");
    if (s.action === "substitute" && !s.find) res.errors.push("type the text to change");
    if (s.action === "replace" && (s.value === undefined || s.value === null || (String(s.value).trim() === "" && field !== "comment" && field !== "desc"))) res.errors.push("type the new value");
    if (s.action === "turnover" && !s.suffix) res.errors.push("type a plate suffix");
    if (s.action === "multifind" && !parseList(s.list).length) res.errors.push("paste a list of shot codes");
    if (s.action === "multifind" && setColor === null && !s.addTag) res.errors.push("choose a colour and/or a tag to add");
    const picks = { locator: s.locColor, spanner: s.spanColor, inhouse: s.inhColor };
    if (s.action === "colours" && colorOrNull(picks.locator) === null && colorOrNull(picks.spanner) === null && colorOrNull(picks.inhouse) === null) res.errors.push("pick at least one colour");
    if (res.errors.length) return res;

    let idx = select(markers, { scope: ["multifind", "turnover", "tidy", "colours"].includes(s.action) ? "shots" : s.scope, color: s.color, range: s.range });

    if (s.action === "multifind") {
      const want = parseList(s.list);
      const byShot = {};
      for (const i of idx) { const sh = fields(markers[i]).shot; (byShot[sh] = byShot[sh] || []).push(i); }
      const hit = [];
      for (const w of want) {
        const found = byShot[w] || byShot[Core.findShotCode(w) || ""];
        if (!found) { res.notFound.push(w); continue; }
        const locs = found.filter((i) => isLocator(markers[i])).length;
        if (locs > 1 || found.length - locs > 1) res.dupes.push(w);
        for (const i of found) hit.push(i);
      }
      idx = Array.from(new Set(hit)).sort((a, b) => a - b);
    }

    for (const i of idx) {
      const m = markers[i];
      const f = fields(m);
      const before = { name: String(m.name || ""), comments: String(m.comments || ""), color: m.color };
      let after = { name: before.name, comments: before.comments, color: before.color };
      const put = (fld, val) => {
        const w = writeField(after, fld, val); after.name = w.name; after.comments = w.comments;
        if (fld === "desc" && isLocator(m) && f.shot && before.name.trim().toUpperCase() !== f.shot) after.name = locatorName(f.shot, splitGuard(after.comments).head);
      };
      const cur = f[field];
      switch (s.action) {
        case "colours": {
          const w = wantedColor(m, picks);
          if (w !== null) after.color = w;
          break;
        }
        case "tidy": {
          // a locator's Name is "CODE  description" on purpose: only spanners are made code-only
          if (isLocator(m)) break;
          const notes = Core.markerNotes(m.name, m.comments);
          const ws = (t) => String(t).replace(/\s+/g, " ").trim();
          if (before.name === f.shot && ws(before.comments) === ws(notes)) break;   // already tidy (spacing aside)
          after.name = f.shot; after.comments = notes;
          break;
        }
        case "add":
          if (field === "shot" && !f.shot) { res.skipped.push({ i, why: "no shot id" }); continue; }
          put(field, (s.prefix || "") + (cur || "") + (s.suffix || ""));
          break;
        case "case": {
          const nv = s.to === "upper" ? String(cur).toUpperCase() : s.to === "lower" ? String(cur).toLowerCase() : sentenceCase(cur);
          put(field, nv);
          break;
        }
        case "replace":
          put(field, fillShortcodes(s.value, f));
          break;
        case "substitute":
          if (!String(cur).includes(s.find)) { continue; }
          put(field, String(cur).split(s.find).join(s.to || ""));
          break;
        case "turnover": {
          const { tail } = splitGuard(m.comments);
          after.name = f.shot + (s.suffix || "");
          after.comments = s.keepNotes ? joinGuard(f.desc, tail) : joinGuard("", tail);
          break;
        }
        case "multifind":
          if (s.addTag) {
            const tag = "#" + String(s.addTag).replace(/^#+/, "").trim();
            if (!new RegExp("(^|\\s)" + tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(\\s|$)", "i").test(f.desc)) put("desc", (f.desc ? f.desc + "  " : "") + tag);
          }
          break;
        default:
          res.errors.push("unknown action " + s.action); return res;
      }
      if (setColor !== null) after.color = setColor;
      if (after.name === before.name && after.comments === before.comments && after.color === before.color) continue;
      res.changes.push({ i, shot: f.shot, before, after });
    }
    if (res.changes.length) {
      const c = res.changes[0];
      const show = (x) => s.action === "colours" ? x.name.replace(/\s+/g, " ").slice(0, 40) + " (" + colorName(x.color) + ")"
        : s.action === "tidy" || s.action === "turnover" || s.action === "multifind"
        ? x.name + (x.comments && splitGuard(x.comments).head ? " · " + splitGuard(x.comments).head.replace(/\s+/g, " ") : "") + (setColor !== null ? " (" + colorName(x.color) + ")" : "")
        // shot: the raw first word of the Name, so a lowercase or a "_bg01" suffix shows as written
        : (field === "shot" ? String(x.name).trim().split(/\s+/)[0] : (fields(x)[field] || "")) + (setColor !== null ? " (" + colorName(x.color) + ")" : "");
      res.sample = { before: show(c.before), after: show(c.after) };
    }
    return res;
  }

  // the changes that put things back as they were (for the panel's own undo)
  function invert(changes) {
    return (changes || []).map((c) => ({ i: c.i, shot: c.shot, before: c.after, after: c.before }));
  }

  const api = { isLocator, isInHouse, wantedColor, locatorName, DEFAULT_COLORS, COLORS, FIELDS, colorName, fields, select, plan, invert, parseList, writeField, splitGuard, isFrameIo, sentenceCase, fillShortcodes };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.ShotActions = api;
})(typeof self !== "undefined" ? self : this);
