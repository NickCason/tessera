# Tessera

Picture QR codes where the picture is made of the code's own modules: a photo, words or a logo, drawn by
choosing the code's spare bits, never laid on top. A tessera is one tile of a mosaic; here every module
is one. Every code is scan-tested before you take it. It runs entirely in the browser, needs no network,
and the same recipe always gives the same code.

Use it at **https://nickcason.github.io/tessera/**. For a copy that works offline, save
[the single file](https://nickcason.github.io/tessera/single/tessera.html): it holds everything, with no
network needed. Every push to `main` is tested, built and deployed by GitHub Actions.

## What it does

- **Photo** (the default): a photo is cut to a square and drawn at 81 modules a side, in one of three
  looks.
  - Graphic: a bold stencil in one ink.
  - Portrait: light and shade as the photo has them, in its own colours: the outlines first, then the
    tones, dithered around the modules error correction forces (below).
  - Poster: flat shapes in the photo's own colours.
  The sample photo, AI-generated cube grapes, stays until you choose one.
- **Words**, in Montserrat ExtraBold outlines, in one of five inks. No words gives a plain code.
- **Logo**: an image of your own, its colours kept for the logo and the rest in the chosen ink.
- **What it opens**: a web address, Wi-Fi, a phone number, an email, a text message, a place on a map or
  a contact card. The link check flags links others cannot open.
- **Style**: Liquid, Molten, Circuit, Dots, Squares; White, On black, Reversed; Solid shapes; One colour.
  Where it goes sets a starting point for a screen, a tag, an engraved plate or a label printer (a screen
  or a tag keeps your style; the note says what a place changed). Molten scenes are drawn in a worker of
  their own, so the page stays free while their outlines are traced.
- **Twelve variants** of every code, ranked by likeness. Shuffle draws twelve more; Keep looking draws 300
  more at a time and keeps the twelve best; Best goes back to the best-looking of all drawn so far. A
  background search goes on to 1,000 variants and swaps in a better one that passes every test, until you
  use the code (download, copy, ScanLab, the camera): from then on a better one is offered, not swapped in.
  The search waits while the page is hidden and while ScanLab runs.
- **Scan test**: six simulated cameras, each read by ZXing. The control strip under the code fills in as
  each reads: cyan for a read, magenta for a miss. If the best variant fails one, the next best that
  passes all six is shown. **ScanLab** runs 120 damaged pictures through ZXing and jsQR, and prints a
  quality report on the press's own sheet.
- **Files**: PNG, SVG, a PDF the size of the label, a DXF for engravers (with the laser's kerf), a reveal
  video, a one-bit PNG and ZPL for label printers, a batch ZIP of many codes with a sheet of labels, and
  mockups on a plaque, a business card, a slide and a sticker. The PDF, the DXF and the batch's files are
  made in the drawing worker. A code that missed a scan test is saved only after a yes.

## The photo, step by step (`src/core/photo.js`)

1. Each module is the mean colour of the patch of photo it covers.
2. Its lightness is stretched between the photo's 2nd and 98th percentiles (a blank photo is not
   stretched), then the mid-tones are deepened a little.
3. Otsu's threshold splits the photo into dark and light: Graphic and Poster draw that split, and Portrait
   takes it as the outlines to settle first.
4. Portrait and Poster take 32 colours by k-means. A dark module is its colour deepened to luma 85 at
   most; a light module is a pale tint of it, luma 225 at least.
5. The solver decides the picture's edges first, with a little extra towards the centre.
6. Portrait is solved for the photo's tones themselves (dot diffusion through the code's constraints). The
   solver knows each module's final colour the moment it decides it, including the fifth or so that
   error correction forces, so whatever one gets wrong passes to the neighbours not yet decided. Its
   variants differ in where each module tips from light to dark, so they are different codes, and they
   are ranked by how much they look like the photo, both blurred. Measured on the Pearl at 117 modules:
   the blurred code is about 28 % closer to the blurred photo than with the earlier Portrait.

Two rules exist because a phone has to read the result.

- **Grain in large flat areas.** Deep inside a flat area (six modules all round of one tone), every third
  module is decided last, so it falls to the error correction and comes out at random. A big perfectly
  flat field with camera noise on it reads as noise. A plain code with a blank box half its width fails
  the grainy-camera test in the same way; at 40 % it passes.
- **The safe look.** Pale tints of different lightness, side by side in a big light area, also read as
  noise under grain. Each colour photo therefore carries a safe look: the same colours, no tints, and the
  dark modules close to black (Rec. 601 luma 25 at most, as a camera's Y channel sees it). The page uses it only when none
  of the twelve variants passes every test with its tints, and says so. "Use the tints anyway" puts them
  back.

On the grapes, all three looks pass six of six with their tints. On a portrait with large plain areas,
Poster needs the safe look and Portrait finds tinted variants that pass.

## Design

The look is a press check. The page is the press table (cool grey) and everything you work on is a white
sheet. The code sits on a proof sheet with registration targets, crop marks, a control strip and a slug
line. The palette is process black, with magenta as the one live colour (what is chosen, what to do
next). Cyan and yellow appear only as printer's marks: cyan where a scan passes, yellow while it runs.

Type is Archivo, with its width carrying the voice: expanded black for the title, condensed for labels and
figures. The styles are in `src/ui/press.css`, and the small UI kit (icons, toggles, drop zones, toasts,
dialogs) is in `src/ui/kit.js`.

## Build and test

```sh
npm install
npm test            # 61 tests: the engine, photos (determinism, colours, grain, read-back through
                    # simulated grain), exports, batch, link check, payloads, ScanLab, labels
npm run build       # dist/ (the web app) and dist/single/tessera.html (one offline file)
PLAYWRIGHT=<path to a playwright package> npm run e2e   # if playwright is not installed here
                    # Chromium, 19 steps: the photo code is byte for byte what Node draws from the same
                    # pixels; the safe look; words, a logo, styles, the recipe, the PNG, a batch, ScanLab
                    # and the report, the single file from disk, a phone's layout
```

`npm run golden` rewrites `test/golden.json`; run it only when a change to the codes is intended.

## Still to learn

- Photo codes on real phones (iPhone camera, Android camera, Google Lens), printed and on screen.
- Reversed (light on black) on real phones.

## Pieces and licences

- Nayuki's QR library (MIT).
- zxing-wasm (MIT) with ZXing-C++ (Apache 2.0).
- jsQR (Apache 2.0).
- fflate (MIT).
- Archivo and Montserrat (SIL Open Font License).
- The method is Russ Cox's QArt codes (2012).

`dist/LICENSES.txt` carries the notices.
