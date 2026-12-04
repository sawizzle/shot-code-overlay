"""Builds the walkthrough video and the README pictures from demo/index.html (the real panel on a simulated timeline).

Needs: Google Chrome, macOS `say`, and ffmpeg (set FFMPEG to its path if it is not on the PATH).

  python3 demo/build.py && python3 -m http.server 8765        (repository root, leave it running)
  python3 demo/walkthrough/build.py                           (frames, narration, video, pictures)

Output: docs/media/walkthrough.mp4, docs/media/walkthrough.gif and docs/media/<pic>.png. Work files go to
demo/walkthrough/out/ (not kept in the repository). PORT picks the server port (default 8765).
"""
import json, os, shutil, subprocess, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from cdp import Browser          # noqa: E402
from beats import BEATS          # noqa: E402

ROOT = os.path.dirname(os.path.dirname(HERE))
OUT = os.path.join(HERE, "out")
MEDIA = os.path.join(ROOT, "docs", "media")
FFMPEG = os.environ.get("FFMPEG", "ffmpeg")
PORT = os.environ.get("PORT", "8765")
VOICE, RATE, TAIL = "Samantha", "176", 0.8
os.makedirs(OUT, exist_ok=True); os.makedirs(MEDIA, exist_ok=True)

version = json.load(open(os.path.join(ROOT, "manifest.json")))["version"]
prof = os.path.join(OUT, "chrome-profile"); shutil.rmtree(prof, ignore_errors=True)
b = Browser(profile=prof)
b.goto("http://127.0.0.1:%s/demo/index.html" % PORT)
print("ready:", b.js("return await T.ready();"))
b.js("T.brand(%s);" % json.dumps("SHOT CODE OVERLAY · v" + version))
segs = []
for i, beat in enumerate(BEATS):
    b.js(beat["js"])
    if beat.get("pic"):
        b.js("T.cap('');"); time.sleep(0.3)
        b.shot(os.path.join(MEDIA, beat["pic"] + ".png"))
    b.js("T.cap(%s);" % json.dumps(beat.get("cap", beat["say"])))
    time.sleep(0.35)
    png = os.path.join(OUT, "f%02d.png" % i); b.shot(png)
    aif = os.path.join(OUT, "a%02d.aiff" % i)
    subprocess.run(["say", "-v", VOICE, "-r", RATE, "-o", aif, beat["say"]], check=True)
    info = subprocess.run(["afinfo", aif], capture_output=True, text=True).stdout
    dur = float([l for l in info.splitlines() if "estimated duration" in l][0].split(":")[1].split()[0]) + TAIL
    seg = os.path.join(OUT, "s%02d.mp4" % i)
    subprocess.run([FFMPEG, "-y", "-loglevel", "error", "-loop", "1", "-framerate", "30", "-t", "%.3f" % dur, "-i", png, "-i", aif,
                    "-filter_complex", "[1:a]apad=whole_dur=%.3f[a]" % dur, "-map", "0:v", "-map", "[a]",
                    "-c:v", "libx264", "-preset", "slow", "-crf", "20", "-tune", "stillimage", "-pix_fmt", "yuv420p", "-r", "30",
                    "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-t", "%.3f" % dur, seg], check=True)
    segs.append((seg, png, dur))
    print(i, "%.1fs" % dur, beat["say"][:64])
b.close()

lst = os.path.join(OUT, "segments.txt")
open(lst, "w").write("".join("file '%s'\n" % s for s, _, _ in segs))
mp4 = os.path.join(MEDIA, "walkthrough.mp4")
subprocess.run([FFMPEG, "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", lst, "-c", "copy", "-movflags", "+faststart", mp4], check=True)

# a silent, quick GIF of the same frames for the top of the README
glst = os.path.join(OUT, "gif.txt")
open(glst, "w").write("".join("file '%s'\nduration 2.6\n" % p for _, p, _ in segs) + "file '%s'\n" % segs[-1][1])
gif = os.path.join(MEDIA, "walkthrough.gif")
subprocess.run([FFMPEG, "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", glst,
                "-vf", "fps=5,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96[p];[b][p]paletteuse=dither=none", gif], check=True)
print("video %.0f s -> %s (%.1f MB), gif %.1f MB" % (sum(d for _, _, d in segs), mp4, os.path.getsize(mp4) / 1e6, os.path.getsize(gif) / 1e6))
