<h1 align="center">Shot Code Overlay</h1>

<p align="center"><b>The VFX editor's dream for Premiere Pro.</b><br>
Every effects shot in your cut: named, numbered, marked and burned in. One click per shot.</p>

<p align="center">
  <a href="../../releases/latest"><b>Download the installer</b></a> ·
  <a href="https://sawizzle.github.io/shot-code-overlay/docs/media/walkthrough.mp4"><b>Watch the 3-minute walkthrough</b></a> ·
  <a href="https://sawizzle.github.io/shot-code-overlay/demo/"><b>Try the live demo in your browser</b></a> ·
  <a href="../../issues/new/choose"><b>Report a problem</b></a>
</p>

<p align="center">
  <a href="https://sawizzle.github.io/shot-code-overlay/docs/media/walkthrough.mp4"><img src="docs/media/walkthrough.gif" alt="Shot Code Overlay walkthrough" width="880"></a>
</p>

---

## What it does

Tracking visual effects shots inside an edit is paperwork: think up a code, check nobody has used it, make a marker,
type the notes, make a burn-in, line it up over the shot, do it again four hundred times, and then do it all over
when the cut changes. Shot Code Overlay is a panel that sits in Premiere Pro and does that paperwork for you.

Park on a shot and press one button. The shot gets:

| | |
|---|---|
| **A shot code** | Built the way your show builds them, for example `SHOW_021_0015`. New numbers slot **between their neighbours in cut order**, so a shot added between `…0010` and `…0020` becomes `…0015` and nothing else is renumbered. A code is never used twice. |
| **A spanner marker** | Over the whole shot. Name = the shot code, Comments = your notes and hashtags. Colour-coded: one colour for vendor shots, another the moment the notes say `#inhouse`. |
| **A locator marker** | On the frame you parked on, with the code and what needs doing. |
| **A shot ID overlay** | A transparent PNG with the shot code and the source file name, placed on its own video track, cut to the shot to the frame. Every export, every review link and every turnover shows which shot is which. |

<p align="center"><img src="docs/media/hero.png" alt="A shot added in one click: spanner, locator and burned-in shot ID" width="880"></p>

## What you get

- **One click per shot.** Code, markers and burn-in together, instead of four separate chores.
- **Numbers that survive a recut.** New shots take in-between numbers. Shot codes that are already out with vendors
  never change.
- **No duplicate codes.** The panel reads the sequence before every write, and can also load the codes already in
  your tracking database so nothing is reused.
- **Nothing is overwritten.** If something already sits on the overlay track over a shot, that shot is skipped and
  listed. Every action is a normal Edit › Undo in Premiere, and the panel has its own undo as well.
- **It fits your show.** Project code, optional episode, scene / sequence / reel, padding, increments, colours,
  overlay position: all settings, saved to a file you can hand to the whole team.
- **The timeline becomes the tracker.** Colours show who is doing what at a glance, and the marker tools can tag,
  recolour and rename hundreds of shots at once.

## Where it helps

Features, episodic, commercials, music videos, documentaries: anything cut in Premiere Pro where shots need a name
that sticks.

- **VFX editorial**: shot IDs, turnovers and pulls, vendor versus in-house, review burn-ins.
- **Assistant editors**: one consistent naming convention across every reel, episode and editor.
- **Beyond VFX**: the same codes, markers and burn-ins work for anything you track on a timeline, such as stock
  footage and archive to license, graphics and titles to build, ADR lines, pickups to shoot, QC fixes.

---

## Walkthroughs

### 1. Add a shot

1. Park the playhead on the shot and press **clip at playhead**.
2. The shot is queued with the code it will get. The scene comes from the shots around it and the number from its
   neighbours. Type your notes and hashtags in the row.
3. Tick what to make (spanner, locator, PNG overlay), pick your colours once, and press **add shots**.

<p align="center"><img src="docs/media/queue.png" alt="A queued shot with its code, scene and notes" width="880"></p>

### 2. Add a whole pass at once

Select clips on the timeline, mark an In and Out, or import a CSV / TSV breakdown, and queue them together. The panel
works at any frame rate and shows drop-frame timecode on a drop-frame sequence. Timecodes in a breakdown file are read
at the sequence's frame rate; write drop-frame timecode with a semicolon (`01:00:10;00`). New shots
share the gap between their neighbours evenly: two shots between `…0020` and `…0030` become `…0023` and `…0027`.

Already marked up the cut with plain markers? **markers with no code** turns each spanning marker into a shot, names
it in place and keeps its notes.

<p align="center"><img src="docs/media/batch.png" alt="Two selected clips queued with in-between numbers" width="880"></p>

### 3. Put the shot ID where you want it

The **PNG overlays** page sets the video track, the corner and how far in the text sits, with a live preview.
**check** lists every shot that has no overlay yet and **make overlays** fills them in. On a sequence that is not
1920×1080 (UHD, 4K, vertical, square) the picture is drawn to the frame's shape and scaled to fill it. Overlays that are already in
the cut can be moved on screen, to another track, or in time: all of them, the selected ones, or only those between
In and Out.

<p align="center"><img src="docs/media/overlays.png" alt="The PNG overlays page with the position preview" width="880"></p>

### 4. See every shot, and export the codes

**shot list** reads the whole sequence and flags what needs a look, such as a code used on two shots.
**export captions** writes the codes as an `.srt` caption file: a lighter burn-in that you can restyle in Premiere.

<p align="center"><img src="docs/media/shot-list.png" alt="The shot list after a scan" width="880"></p>

### 5. Change markers in bulk

Paste a list of shot codes from production and **multi-find** tags and recolours exactly those shots, and tells you
which codes it could not find. The other marker tools add text, change case, find and replace, tidy names, and build
plate names for a turnover. Each one shows a before and after first, can be limited to one colour or to In–Out, and
can be undone.

<p align="center"><img src="docs/media/marker-tools.png" alt="Multi-find tagging a pasted list of shots" width="880"></p>

### 6. Make it yours

Under **shot codes** you set how a code is built:

- the **project code** that starts every shot code,
- an optional **episode**,
- an optional **middle part**, called whatever your show calls it: scene, sequence, reel, camera,
- how numbers step, how they are padded, and whether each scene counts on its own.

The middle part can be typed per shot, taken from the shot before, or read from the clip name with rules you write.
**save settings…** writes the whole set-up to a file; **load settings…** on another machine gives a colleague the
same naming, numbering, colours and overlay position.

<p align="center"><img src="docs/media/settings.png" alt="The shot code settings with a custom naming convention" width="880"></p>

---

## Install

Requires **Premiere Pro 25.6 or newer** on a Mac.

**The installer.** Download `ShotCode_Overlay_<version>.ccx` from the [latest release](../../releases/latest) and
double-click it. Creative Cloud Desktop installs it; restart Premiere if it was open.

**Or through UXP Developer Tools** (free, in the Creative Cloud Desktop app list):

1. Download this repository (Code › Download ZIP) and unzip it.
2. Open Premiere Pro, then UXP Developer Tools. If it asks, turn on Developer Mode under Premiere Pro › Settings ›
   Plugins and restart Premiere.
3. **Add Plugin**, choose `manifest.json` in the unzipped folder, then **Load**.

Open the panel from **Window › UXP Plugins › Shot Code Overlay** and dock it wherever you like.

## First run

1. Open **☰ › shot codes** and type your project code. Add an episode or rename the middle part if your show needs it.
2. Open **☰ › PNG overlays**, and under FILES choose the folder the shot ID pictures should be saved in. They are
   written to `<folder>/Shot ID Images/<sequence> <date>/<CODE>.png` and imported from there.
3. Go to **☰ › add shots**, park on a shot, and press **clip at playhead**.

The panel works on the active sequence, named at the top. Click another timeline and press ↻ to switch.

## Try it without Premiere

The [live demo](https://sawizzle.github.io/shot-code-overlay/demo/) is the real panel running in your browser on a
simulated timeline. Click the timeline to park the playhead, press **clip at playhead**, and watch the markers and
the burn-in appear.

To run it locally:

```sh
python3 demo/build.py
python3 -m http.server 8765
open http://127.0.0.1:8765/demo/
```

## Found a problem? Have an idea?

[Open an issue](../../issues/new/choose): there's a short form that asks for the few details that matter. For a
question, or to show how your show uses it, use [Discussions](../../discussions).

## For developers

| Path | What |
|---|---|
| `manifest.json`, `index.html`, `main.js` | The panel: layout, Premiere calls, UI. |
| `core.js` | Shot codes, numbering, captions, overlay planning. Pure logic, unit-tested. |
| `actions.js` | The bulk marker tools. Pure logic, unit-tested. |
| `png.js`, `font_russo.js` | A PNG renderer and encoder in plain JavaScript with baked glyphs. See `tools/README_png.md`. |
| `test/` | Unit tests: `zsh test/run.sh` (Node if present, else macOS's built-in `jsc`). |
| `demo/` | A stand-in for Premiere's API (`fake_premiere.js`), the demo page, and the script that builds the walkthrough video and the pictures on this page (`demo/walkthrough/`). |
| `docs/Sample_breakdown.csv` | A sample breakdown for the CSV import. |

The overlay text is drawn with glyphs baked from **Russo One** by Jovanny Lemonad, used under the SIL Open Font
License 1.1 (`licenses/OFL-RussoOne.txt`).

## License

[MIT](LICENSE) for the panel's code. The baked Russo One glyphs stay under the SIL Open Font License, as above.

<p align="center"><sub>A Purple Daddy tool.</sub></p>
