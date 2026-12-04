"""Builds demo/panel.html: the panel's index.html running in a normal browser on demo/fake_premiere.js.

  python3 demo/build.py
  python3 -m http.server 8765        (from the repository root)
  open http://127.0.0.1:8765/demo/   (the panel next to a simulated timeline)
"""
import os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
html = open(os.path.join(ROOT, "index.html"), encoding="utf-8").read()
html = html.replace("<head>", '<head>\n  <base href="../">\n  <meta name="viewport" content="width=device-width, initial-scale=1">', 1)
html = html.replace('<script src="core.js"></script>', '<script src="demo/fake_premiere.js"></script>\n  <script src="core.js"></script>', 1)
assert "demo/fake_premiere.js" in html
open(os.path.join(HERE, "panel.html"), "w", encoding="utf-8").write(html)
print("wrote demo/panel.html")
