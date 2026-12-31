# Sonic Advance 2 PC-FX disc builder

A static page that turns your own Sonic Advance 2 ROM (USA, Europe or Japan)
into a PC-FX disc image (`sa2fx.cue` and its BIN tracks). The ROM stays in your
browser.

## Publish with GitHub Pages

Push this repository, then in **Settings > Pages** choose **Deploy from a
branch**, `main`, `/ (root)`.

To try it locally: `python3 -m http.server`, then open http://localhost:8000.

These files are generated. To remake them, run `make web SITE=<this folder>` in
`port/pcfx` of the source tree.
