# The walkthrough video, beat by beat: what is said (`say`, written the way it should be spoken), the caption on
# screen (`cap`, defaults to `say`) and what the stage does before the frame is taken (`js`, run inside
# demo/index.html with the helpers on window.T). A beat with `pic` is also saved, without its caption, as
# docs/media/<pic>.png for the README.
import json

ICON = "../icons/plugin-dark@2x.png"
REPO = "github.com/sawizzle/shot-code-overlay"


def step(chip, title, bullets):
    return "T.step(%s, %s, %s);" % (json.dumps(chip), json.dumps(title), json.dumps(bullets))


def card(html):
    return "T.card(%s);" % json.dumps(html)


DEFAULTS = ("W().ShotCodePanel.takeSettings({ fmtPrefix: 'SHOW', fmtEp: false, fmtTag: true, fmtTagLabel: 'scene', numScope: 'camera', tagNeighbour: true });"
            "await W().ShotCodePanel.refreshSeq(); await wait(300);")

BEATS = [
    # ---------------------------------------------------------------- what it is
    dict(say="This is Shot Code Overlay, a free panel for Premiere Pro that does the V F X editor's paperwork. It names every effects shot in your cut, numbers it, marks it, and burns the shot I D into the picture. One click per shot.",
         cap="Shot Code Overlay is a free panel for Premiere Pro that does the VFX editor's paperwork: it names every effects shot in your cut, numbers it, marks it, and burns the shot ID into the picture. One click per shot.",
         js=card("""<div class="badge"><img src="%s"><div class="k">FOR PREMIERE PRO 25.6 AND NEWER · FREE</div></div>
<h1>Shot Code Overlay</h1><p>Every VFX shot in your cut: named, numbered, marked and burned in.<br>One click per shot.</p>""" % ICON)),
    dict(say="In the cut, a shot becomes three things. A spanner marker over the whole shot, named with the shot code. A locator marker on one frame, carrying your notes. And an overlay that puts the code and the source file name on screen, so every export and every review link shows exactly which shot is which.",
         cap="In the cut, a shot becomes three things: a spanner marker over the whole shot, named with the shot code; a locator marker on one frame, carrying your notes; and an overlay that puts the code and the source file name on screen, so every export and review link shows which shot is which.",
         js=card("""<div class="k">ONE SHOT, THREE THINGS</div><h2>Marked, noted, burned in</h2>
<div class="row"><div class="box"><div class="t">SPANNER MARKER</div><div class="v">SHOW_021_0015</div><div class="d">over the whole shot, colour-coded: vendor or in-house</div></div>
<div class="box"><div class="t">LOCATOR MARKER</div><div class="v">code + notes</div><div class="d">on the frame you parked on, with what needs doing</div></div>
<div class="box"><div class="t">PNG OVERLAY</div><div class="v">on the picture</div><div class="d">shot code and source file name, on its own video track</div></div></div>""")),

    # ---------------------------------------------------------------- add a shot
    dict(say="Here is the panel, docked next to a reel that already has fourteen effects shots. It always works on the sequence you have open. Purple bars are the spanners, the diamonds are locators, and the overlays live on their own track, video three.",
         cap="The panel, docked next to a reel that already has fourteen effects shots. It always works on the sequence you have open. Purple bars are spanners, diamonds are locators, and the overlays live on their own track, V3.",
         js=card("") + DEFAULTS + step("THE PANEL", "It works on your open sequence", ["Spanners and locators in the marker lane", "Shot ID overlays on their own video track", "The monitor shows the burned-in code"]) +
            "await T.park(1, 30); T.top(); T.spot('tl');"),
    dict(say="A new shot comes in. Park the playhead on it, and press clip at playhead.",
         js=step("STEP 1", "Pick the shot", ["Park the playhead on the shot", "Press <code>clip at playhead</code>"]) + "await T.park(3, 12); T.top(); T.hl('#btnFromHere');"),
    dict(say="It is queued with the code it will get. The scene comes from the shots around it, and the number lands between its neighbours: ten and twenty, so this one is fifteen. Nothing else is renumbered, and a code is never used twice.",
         cap="It is queued with the code it will get. The scene comes from the shots around it, and the number lands between its neighbours: 0010 and 0020, so this one is 0015. Nothing else is renumbered, and a code is never used twice.",
         js="await T.click('#btnFromHere', 900); " + step("STEP 1", "Numbered between its neighbours", ["Scene from the shots around it", "<code>…0010</code> and <code>…0020</code> make room for <code>…0015</code>", "A code is never reused"]) + "T.ring('#prop', 6);"),
    dict(say="Type what needs doing, with hashtags. Add hashtag in house, and the spanner switches to your in house colour, so the timeline shows at a glance who is doing what.",
         cap="Type what needs doing, with hashtags. Add #inhouse and the spanner switches to your in-house colour, so the timeline shows at a glance who is doing what.",
         pic="queue",
         js="const n = T.el('#prop .notein'); n.value = 'Paint out the light stand  #vfx #cleanup #inhouse'; n.dispatchEvent(new Event('change')); await wait(300); " +
            step("STEP 1", "Add your notes", ["Notes and hashtags travel with the shot", "<code>#inhouse</code> switches the marker colour"]) + "T.ring('#prop', 6);"),
    dict(say="Step two. Tick what to make: the spanner, the locator, the overlay. Pick your colours and the overlay track once. The panel remembers them.",
         cap="Step two. Tick what to make: the spanner, the locator, the overlay. Pick your colours and the overlay track once; the panel remembers them.",
         js=step("STEP 2", "Choose what to make", ["Spanner, locator, PNG overlay", "Your colours, your overlay track"]) + "T.ring2('#mkSpan', '#pngTrackA', 10);"),
    dict(say="Press add shots. One click, and the shot is in: the marker over it, the locator with your notes, and the shot I D burned into the picture. Every step is a normal undo in Premiere, and the panel has its own undo too.",
         cap="Press add shots. One click, and the shot is in: the marker over it, the locator with your notes, and the shot ID burned into the picture. Every step is a normal undo in Premiere, and the panel has its own undo too.",
         pic="hero",
         js="T.hl(''); await T.click('#btnCreate', 1800); " + step("DONE", "One click per shot", ["Spanner, locator and overlay, to the frame", "Nothing on the track is ever overwritten", "Undo in Premiere, or in the panel"]) + "T.ring('#results', 4);"),

    # ---------------------------------------------------------------- batches
    dict(say="Got a whole pass of new shots? Select the clips and queue them together. Two new shots between twenty and thirty become twenty three and twenty seven.",
         cap="Got a whole pass of new shots? Select the clips and queue them together. Two new shots between 0020 and 0030 become 0023 and 0027.",
         pic="batch",
         js="await T.link('add more', 300); W().__state.selection = [12, 13]; await T.park(12, 8); await T.click('#btnFromSel', 900); T.top(); " +
            step("BATCHES", "Queue as many as you like", ["Selected clips, In to Out, or a CSV breakdown", "The gap is shared out evenly"]) + "T.ring('#prop', 6);"),
    dict(say="Or start from markers. If someone has already marked up the cut without codes, the panel names those markers in place, and keeps their notes.",
         cap="Or start from markers. If someone has already marked up the cut without codes, the panel names those markers in place and keeps their notes.",
         js="await T.click('#btnCreate', 1800); await T.link('add more', 300); W().__state.selection = []; await T.park(7, 10); await T.click('#btnFromMarkers', 900); T.top(); " +
            step("BATCHES", "Markers with no code", ["Marked-up spans become shots", "Their notes are kept"]) + "T.ring('#prop', 6);"),

    # ---------------------------------------------------------------- overlays
    dict(say="The overlays page decides where the shot I D sits. Which track, which corner, and how far in, with a live preview. Make overlays fills in every shot that has none, and overlays already in the cut can be moved on screen, to another track, or in time.",
         cap="The overlays page decides where the shot ID sits: which track, which corner, how far in, with a live preview. Make overlays fills in every shot that has none, and overlays already in the cut can be moved on screen, to another track, or in time.",
         pic="overlays",
         js="await T.click('#btnCreate', 1800); await T.go('overlays'); await T.click('[data-corner=\"bl\"]', 300); " +
            step("PNG OVERLAYS", "Where the shot ID sits", ["Track, corner and distance, with a preview", "Fill in every shot that has no overlay", "Move the ones already in"]) + "T.ring2('#pngTrack', '#pngPrevInfo', 8);"),

    # ---------------------------------------------------------------- lists and tools
    dict(say="The shot list reads the whole sequence and flags what needs a look, like a code used twice. And export captions writes the codes out as a caption track, for a burn-in you can restyle in Premiere.",
         cap="The shot list reads the whole sequence and flags what needs a look, like a code used twice. Export captions writes the codes out as a caption track, for a burn-in you can restyle in Premiere.",
         pic="shot-list",
         js="await T.click('[data-corner=\"tl\"]', 300); await T.go('shots'); await T.click('#btnScan', 1000); T.top(); " +
            step("SHOT LIST", "Every shot, checked", ["Scan the sequence in a second", "Export the codes as captions (.srt)"]) + "T.ring('#plan', 6);"),
    dict(say="Marker tools work across the whole cut. Paste a list of codes from production, and multi find tags and recolours exactly those shots. You can also rename, change case, find and replace, or build plate names for a turnover. Every tool shows a before and after first.",
         cap="Marker tools work across the whole cut. Paste a list of codes from production, and multi-find tags and recolours exactly those shots. You can also rename, change case, find and replace, or build plate names for a turnover. Every tool shows a before and after first.",
         pic="marker-tools",
         js="await T.go('multifind'); T.fill('.f-list', 'SHOW_021_0015\\nSHOW_022_0023\\nSHOW_022_0027\\nSHOW_023_0035'); T.fill('.f-addTag', '#turnover'); T.fill('.f-setColor', '7'); await wait(400); " +
            step("MARKER TOOLS", "Change markers in bulk", ["Tag and colour a pasted list of shots", "Rename, re-case, find and replace", "Preview first, undo after"]) + "T.ring2('.f-list', '#sampCount', 8);"),

    # ---------------------------------------------------------------- make it yours
    dict(say="And it fits your show, not the other way round. Set your project code. Add an episode. Call the middle part a scene, a sequence, or a reel. Choose how the numbers step. Then save the set up to a file, and hand it to the whole team.",
         cap="And it fits your show, not the other way round. Set your project code, add an episode, call the middle part a scene, a sequence or a reel, and choose how the numbers step. Then save the set-up to a file and hand it to the whole team.",
         pic="settings",
         js="await T.go('shotid'); T.fill('#fmtPrefix', 'ATLAS'); await wait(700); T.fill('#fmtEp', true); await wait(700); T.fill('#fmtTagLabel', 'sequence'); await wait(900); T.top(); " +
            step("SETTINGS", "Your naming, your numbering", ["Project code, episode, scene / sequence / reel", "Count per scene, or one count for all", "Save the set-up and share it"]) + "T.ring2('#fmtChips', '#rowNeighbour', 8);"),
    dict(say="Features, episodic, commercials, anything cut in Premiere that needs its shots tracked. Shot Code Overlay is free, and it is on GitHub now.",
         cap="Features, episodic, commercials: anything cut in Premiere that needs its shots tracked. Shot Code Overlay is free, and it is on GitHub now.",
         js=DEFAULTS + "T.hl('');" + card("""<div class="badge"><img src="%s"><div class="k">FREE · ON GITHUB</div></div>
<h1>Shot Code Overlay</h1><p>Download the installer, double-click, and open<br><span class="menu">Window › UXP Plugins › Shot Code Overlay</span></p>
<p style="margin-top:26px"><code>%s</code></p>""" % (ICON, REPO))),
]
