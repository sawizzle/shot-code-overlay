// A stand-in for Premiere Pro's UXP API, so the panel can run in an ordinary browser (demo/panel.html).
// It holds a made-up sequence (a cut on V1, shot ID overlays on V3, shot markers), applies every transaction the
// panel makes to it, and keeps what was written to "disk" in memory. Nothing here talks to Premiere.
//   window.__store   the sequence markers        window.__tracks  the video tracks (arrays of clips)
//   window.__state   playhead, In/Out, selection  window.__files   files the panel wrote
//   window.__tx      every transaction, in order
(function () {
  "use strict";
  const TPS = 254016000000;
  // ?fps=25&size=3840x2160 on the page address gives the made-up sequence another frame rate or frame size
  const ask = (k) => { const m = String(location.search || "").match(new RegExp("[?&]" + k + "=([^&]+)")); return m ? decodeURIComponent(m[1]) : ""; };
  const nominal = Number(ask("fps")) || 23.976;
  const FPS = Math.abs(nominal - Math.round(nominal)) > 0.001 ? Math.round(nominal) * 1000 / 1001 : nominal;
  const SIZE = (ask("size").match(/^(\d+)x(\d+)$/) || []).slice(1).map(Number);
  const FRAME = { width: SIZE[0] || 1920, height: SIZE[1] || 1080 };
  const T = (sec) => ({ seconds: sec, ticks: String(Math.round(sec * TPS)) });
  const fromT = (t) => (t && typeof t.seconds === "number") ? t.seconds : Number(t);
  const fr = (n) => n / FPS;                       // frames -> seconds
  const snapF = (sec) => Math.round(sec * FPS) / FPS;
  const SHOT_FOLDER = "/Volumes/VFX/Shot IDs";

  // ---- the made-up cut: four scenes, 38 clips, 14 of them already carry a shot code
  let seed = 20240312;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const NOTES = [
    "Paint out boom mic, top of frame  #vfx #cleanup", "Screen replacement, phone UI  #vfx #screen",
    "Sky replacement, overcast to golden hour  #vfx", "Remove crew reflection in the window  #vfx #cleanup #inhouse",
    "Muzzle flash and smoke  #vfx", "Wire removal on the jump  #vfx #cleanup", "Set extension, add the upper floors  #vfx",
    "Beauty pass  #vfx #inhouse", "Split screen, tighten the pause  #vfx #inhouse", "Monitor burn-in, news footage  #vfx #screen",
    "Paint out tracking markers  #vfx #cleanup", "Crowd duplication, fill the stands  #vfx", "Day for night  #vfx", "Remove safety mat  #vfx #cleanup",
  ];
  const SCENES = [
    { scene: "021", clips: 9, coded: [1, 4, 6] }, { scene: "022", clips: 11, coded: [0, 2, 5, 8] },
    { scene: "023", clips: 10, coded: [1, 3, 4, 8] }, { scene: "024", clips: 8, coded: [2, 4, 6] },
  ];
  const clipData = [], store = [], overlayData = [];
  let frame = 0, note = 0, roll = 11;
  for (const sc of SCENES) {
    roll++;
    let num = 0;
    for (let i = 0; i < sc.clips; i++) {
      const len = 40 + Math.floor(rnd() * 150);            // 40 to 190 frames
      const cam = "AB"[Math.floor(rnd() * 2)];
      const name = cam + String(roll).padStart(3, "0") + "C" + String(1 + Math.floor(rnd() * 28)).padStart(3, "0") + "_240312_R" + (cam === "A" ? "1AB" : "2CD") + ".mov";
      const c = { name, source: name, start: fr(frame), end: fr(frame + len), scene: sc.scene };
      clipData.push(c);
      if (sc.coded.includes(i)) {
        num += 10;
        const code = "SHOW_" + sc.scene + "_" + String(num).padStart(4, "0"), text = NOTES[note++ % NOTES.length];
        store.push({ name: code, comments: text, color: /#inhouse/.test(text) ? 4 : 2, start: c.start, duration: c.end - c.start, type: "Comment" });
        store.push({ name: code + "  " + text, comments: text, color: 5, start: fr(frame + Math.min(12, len - 1)), duration: 0, type: "Comment" });
        overlayData.push({ name: code + ".png", source: code + ".png", start: c.start, end: c.end });
      }
      frame += len;
    }
  }
  // two spans somebody marked up without giving them a code yet
  for (const [i, text] of [[7, "sign replacement, shop front"], [26, "remove the camera shadow"]]) {
    const c = clipData[i];
    store.push({ name: "", comments: text, color: 0, start: c.start, duration: c.end - c.start, type: "Comment" });
  }

  const state = { inPoint: null, outPoint: null, player: clipData[3].start + fr(12), selection: [], importToRoot: false, positionInPixels: false };
  window.__tx = [];
  window.__store = store;
  window.__state = state;
  window.__fps = FPS;

  class FMarker {
    constructor(d) { this.d = d; }
    getName() { return this.d.name; } getComments() { return this.d.comments; } getColorIndex() { return this.d.color; }
    getStart() { return T(this.d.start); } getDuration() { return T(this.d.duration); } getType() { return this.d.type; }
    createSetNameAction(v) { return () => { this.d.name = String(v); }; }
    createSetCommentsAction(v) { return () => { this.d.comments = String(v); }; }
    createSetColorByIndexAction(i) { return () => { this.d.color = Number(i); }; }
  }
  const markersObj = {
    getMarkers: () => store.slice().sort((a, b) => a.start - b.start).map((d) => new FMarker(d)),
    createAddMarkerAction: (name, type, start, dur, comments) => () => {
      const d = { name, comments: comments || "", color: 0, start: fromT(start), duration: fromT(dur), type };
      // like Premiere: a marker identical in name, time and length to one already there is dropped
      if (store.some((m) => m.name === d.name && Math.abs(m.start - d.start) < 1e-6 && Math.abs(m.duration - d.duration) < 1e-6)) return;
      store.push(d);
    },
    createRemoveMarkerAction: (mk) => () => { const i = store.indexOf(mk.d); if (i >= 0) store.splice(i, 1); },
  };

  // ---- project items and bins
  let nextId = 1;
  class FFolder {
    constructor(name) { this.name = name; this.items = []; this.id = "bin" + (nextId++); }
    getId() { return this.id; }
    getItems() { return this.items.slice(); }
    createBinAction(name) { return () => { this.items.push(new FFolder(name)); }; }
    createMoveItemAction(raw, dest) { return () => { for (const f of allFolders()) { const i = f.items.indexOf(raw); if (i >= 0) f.items.splice(i, 1); } dest.items.push(raw); }; }
  }
  class FItem {
    constructor(name, mediaPath) { this.name = name; this.mediaPath = mediaPath || ""; this.id = "item" + (nextId++); this.inP = 0; this.outP = 5; }
    getId() { return this.id; }
    getMediaFilePath() { return this.mediaPath; }
    createSetInOutPointsAction(i, o) { return () => { this.inP = fromT(i); this.outP = fromT(o); }; }
  }
  const root = new FFolder("root");
  const vfxBin = new FFolder("VFX"); root.items.push(vfxBin);
  const shotBin = new FFolder("Shot ID Images"); vfxBin.items.push(shotBin);
  function allFolders() { const out = []; const walk = (f) => { out.push(f); for (const it of f.items) if (it instanceof FFolder) walk(it); }; walk(root); return out; }
  window.__bins = { root, shotBin, allFolders };

  // ---- tracks and clips
  class FClip {
    constructor(c) { this.c = c; if (!c.item) c.item = new FItem(c.source || c.name, "/Volumes/Media/" + (c.source || c.name)); if (!c.pos) c.pos = { x: 0.5, y: 0.5 }; }
    getStartTime() { return T(this.c.start); } getEndTime() { return T(this.c.end); } getName() { return this.c.name; }
    getProjectItem() { return this.c.item; }
    createSetEndAction(t) { return () => { this.c.end = fromT(t); }; }
    createMoveAction(t) { return () => { const d = fromT(t); this.c.start += d; this.c.end += d; }; }
    getComponentChain() {
      const c = this.c;
      const pos = {
        displayName: "Position",
        getValueAtTime: () => ({ value: state.positionInPixels ? [c.pos.x * 1920, c.pos.y * 1080] : [c.pos.x, c.pos.y] }),
        createKeyframe: (v) => ({ value: v }),
        createSetValueAction: (kf) => () => { c.pos = state.positionInPixels ? { x: kf.value.x / 1920, y: kf.value.y / 1080 } : { x: kf.value.x, y: kf.value.y }; },
      };
      const scale = {
        displayName: "Scale",
        getValueAtTime: () => ({ value: c.scale === undefined ? 100 : c.scale }),
        createKeyframe: (v) => ({ value: v }),
        createSetValueAction: (kf) => () => { c.scale = Number(kf.value); },
      };
      const comps = [
        { getMatchName: () => "AE.ADBE Opacity", getDisplayName: () => "Opacity", getParamCount: () => 0, getParam: () => null },
        { getMatchName: () => "AE.ADBE Motion", getDisplayName: () => "Motion", getParamCount: () => 2, getParam: (j) => (j === 0 ? pos : scale) },
      ];
      return { getComponentCount: () => comps.length, getComponentAtIndex: (i) => comps[i] };
    }
  }
  const clips = clipData.map((c) => new FClip(c));
  // V1: the cut · V2: empty · V3: the shot ID overlays
  const overlays = overlayData.map((o) => { const it = new FItem(o.name, SHOT_FOLDER + "/Shot ID Images/SHOW_R2_v014 2024-03-12 10.00/" + o.name); shotBin.items.push(it); return new FClip(Object.assign(o, { item: it })); });
  const tracks = [clips, [], overlays];
  window.__tracks = tracks;
  window.__clips = clips;
  const sortTrack = (i) => tracks[i].sort((a, b) => a.c.start - b.c.start);
  const trackOf = (ti) => tracks.findIndex((t) => t.indexOf(ti) >= 0);

  const selObj = {
    getTrackItems: () => state.selection.map((x) => (typeof x === "number" ? clips[x] : x)),
    addItem: (ti) => { state.selection.push(ti); },
  };
  const seq = {
    name: "SHOW_R2_v014",
    getTimebase: () => String(Math.round(TPS / FPS)),
    getZeroPoint: () => T(3600 * Math.round(FPS) / FPS),          // 01:00:00:00
    getFrameSize: () => ({ width: FRAME.width, height: FRAME.height }),
    // ?df=1 makes a 29.97 or 59.94 sequence show drop-frame timecode. The numbers are the ones Premiere reports.
    getSettings: () => ({ getVideoDisplayFormat: () => ({ type: Math.abs(FPS - Math.round(FPS)) < 0.001 ? 110 : Math.round(FPS) === 30 ? (ask("df") === "1" ? 102 : 103) : Math.round(FPS) === 60 ? (ask("df") === "1" ? 106 : 107) : 110 }) }),
    getVideoTrackCount: () => tracks.length,
    getVideoTrack: (i) => ({ getTrackItems: () => sortTrack(i).slice() }),
    getInPoint: () => (state.inPoint === null ? null : T(state.inPoint)),
    getOutPoint: () => (state.outPoint === null ? null : T(state.outPoint)),
    getPlayerPosition: () => T(state.player),
    getSelection: () => selObj,
    clearSelection: () => { state.selection = []; },
  };
  const editor = {
    createOverwriteItemAction: (item, at, v) => () => {
      const start = fromT(at), end = snapF(start + (item.outP - item.inP));
      // an overwrite cuts whatever is under it: the panel is meant never to let that happen
      const under = tracks[v].filter((x) => Math.min(x.c.end, end) - Math.max(x.c.start, start) > 1e-4);
      if (under.length) window.__overwrote = (window.__overwrote || 0) + under.length;
      tracks[v].push(new FClip({ name: item.name, source: item.name, start, end, item }));
    },
    createCloneTrackItemAction: (ti, off, vOff) => () => {
      const from = trackOf(ti), d = fromT(off);
      tracks[from + vOff].push(new FClip({ name: ti.c.name, source: ti.c.source, start: ti.c.start + d, end: ti.c.end + d, item: ti.c.item, pos: { x: ti.c.pos.x, y: ti.c.pos.y } }));
    },
    createRemoveItemsAction: (sel) => () => {
      for (const ti of sel.getTrackItems()) { const t = trackOf(ti); if (t >= 0) tracks[t].splice(tracks[t].indexOf(ti), 1); }
      state.selection = [];
    },
  };
  const project = {
    name: "SHOW_VFX (demo)",
    getActiveSequence: () => seq,
    getRootItem: () => root,
    importFiles: (paths, suppressUI, bin) => {
      for (const p of paths) (state.importToRoot ? root : bin).items.push(new FItem(String(p).split("/").pop(), p));
      window.__tx.push({ label: "import " + paths.length + " file(s)", actions: paths.length });
      return true;
    },
    lockedAccess: (fn) => fn(),
    executeTransaction: (cb, label) => {
      const acts = [];
      cb({ addAction: (a) => acts.push(a) });
      for (const a of acts) a();
      window.__tx.push({ label, actions: acts.length });
      return true;
    },
  };
  const ppro = {
    SequenceSettings: { VIDEO_DISPLAY_FORMAT_2997: 102, VIDEO_DISPLAY_FORMAT_2997_NON_DROP: 103, VIDEO_DISPLAY_FORMAT_23976: 110 },
    Project: { getActiveProject: () => project },
    Markers: { getMarkers: () => markersObj },
    Marker: { MARKER_TYPE_COMMENT: "Comment" },
    TickTime: { createWithSeconds: (s) => T(s), createWithTicks: (t) => T(Number(t) / TPS) },
    Constants: { TrackItemType: { CLIP: 1 }, MediaType: { ANY: 0 } },
    SequenceEditor: { getEditor: () => editor },
    FolderItem: { cast: (it) => (it instanceof FFolder ? it : null) },
    ClipProjectItem: { cast: (it) => (it instanceof FItem ? it : null) },
    PointF: function (x, y) { this.x = x; this.y = y; },
  };

  // ---- a file system that keeps what was written
  const files = {};
  const dirs = new Set([SHOT_FOLDER, "/Users/editor/Desktop"]);
  window.__files = files;
  window.__dirs = dirs;
  window.__pick = null;        // set to { name, text } to answer the next "open file" dialog
  const fakeFs = {
    readFileSync: (p) => { if (files[p] !== undefined) return files[p]; throw new Error("ENOENT: " + p); },
    writeFileSync: (p, t) => {
      const dir = String(p).slice(0, String(p).lastIndexOf("/"));
      if (!dirs.has(dir)) throw new Error("ENOENT: no such directory " + dir);
      files[p] = (t instanceof ArrayBuffer) ? new Uint8Array(t) : (ArrayBuffer.isView(t) ? new Uint8Array(t.buffer.slice(t.byteOffset, t.byteOffset + t.byteLength)) : String(t));
    },
    readdirSync: (p) => { if (!dirs.has(String(p))) throw new Error("ENOENT: " + p); return []; },
    mkdir: (p, cb) => { dirs.add(String(p)); if (cb) cb(null); },   // like Premiere's UXP: there is no mkdirSync
  };
  const saver = (n) => ({ name: n, nativePath: "/Users/editor/Desktop/" + n, write: async (t) => { files["/Users/editor/Desktop/" + n] = t; } });
  const uxp = { storage: { localFileSystem: {
    getFileForOpening: async () => { const p = window.__pick; window.__pick = null; return p ? { name: p.name, read: async () => p.text } : null; },
    getFileForSaving: async (n) => saver(n),
    getFolder: async () => ({ nativePath: SHOT_FOLDER }),
    getDataFolder: async () => ({ createFile: async (n) => saver(n) }),
  } } };
  window.require = (m) => ({ premierepro: ppro, uxp, fs: fakeFs, os: { homedir: () => "/Users/editor" } })[m];

  // the demo starts with a shot ID folder already chosen
  try { if (!localStorage.getItem("shotcode_overlay_cfg_v1")) localStorage.setItem("shotcode_overlay_cfg_v1", JSON.stringify({ pngBase: SHOT_FOLDER })); } catch (e) { /* storage blocked */ }
})();
