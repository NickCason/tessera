# Tessera

Picture QR codes where the picture is made of the code's own modules: a photo, words or a logo, drawn by
choosing the code's spare bits, never laid on top. A tessera is one tile of a mosaic; here every module
is one. Every code is scan-tested before you take it. It runs entirely in the browser, needs no network,
and the same recipe always gives the same code.

Use it at **https://nickcason.github.io/tessera/**. For a copy that works offline, save
[the single file](https://nickcason.github.io/tessera/single/tessera.html): it holds everything, with no
network needed. Every push to `main` is tested, built and deployed by GitHub Actions.

## What it does

- **Photo** (the default): a square of a photo, drawn at 81 modules a side in one of three looks. Drag, pinch
  or zoom to choose the square (the code's three corners are shown on it, so a face can be kept clear of
  them), and set its light, contrast and colour.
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
- **Living codes.** Bring a code to life and its picture sways, ripples, swirls or breathes while its modules
  flow from one code to the next; every stop is a real code of the same link, so it can be read off a screen as it
  moves. It plays in the page, saves as a video (MP4 where the browser can write one) or a GIF that loops, and
  the recipe opens it alive (below).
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

Three rules exist because a phone has to read the result. The cause is the same for all of them. ZXing tells
dark from light by the darkest and the lightest it finds in small blocks. In a wide flat area there is one kind
only, so all it finds there is the camera's own grain, and the area reads as noise.

- **Grain in large flat areas.** Deep inside a flat area (six modules all round of one tone), every third
  module is decided last, so it falls to the error correction and comes out at random. A plain code with a
  blank box half its width fails the grainy-camera test; at 40 % it passes.
- **Small dots in flat areas that need them** (`src/core/render.js`, the screen). Black and white stand the
  grain best, as half of it is cut off at the end of the scale; a photo's colours have no such end. So a flat
  area in colour gets a few small dots, its own deep colour on a pale area and its pale tint on a dark one, to
  give the reader a dark and a light to go by. They draw nothing of the picture and change nothing in the code:
  each stands at the corner where four like modules meet, away from their centres, where a reader looks, in
  rows at 45 degrees as a printer's screen has. Whether a code needs them is worked out beforehand
  (`src/core/grain.js`): the codewords the grain is expected to spoil in its worst block, against what that block
  can repair. Under 1, all 83 codes tried were read; over 1.2, one of 104 was. A switch turns the dots off.
- **The safe look**, when the dots are off or not enough: the same colours, no tints, and the dark modules
  close to black (Rec. 601 luma 25 at most, as a camera's Y channel sees it). The page says when it is used, and
  "Use the tints anyway" puts them back.

Measured on eight photos, three framings each (23 Dec 2026): in Poster, the best-looking variant passed every
scan test in 3 to 7 of 24 cases at 81 to 137 modules without dots, and in all 24 with them where the sum
or the scan test asks for them. Graphic and Portrait pass without.

## A living code (`src/core/live.js`, `src/app/living.js`)

A QR code cannot change a little at a time: any change spreads through its error correction, so a new code for
every frame would flicker. A loop therefore has twelve stops, half a second apart, and a real code at each.

1. The motion is a shift of every point of the picture, which comes round after one loop, dies away at the edge
   and never folds the picture over itself. At each stop the picture is drawn as it stands there, by the same solver.
2. Between two stops every dark module travels to the dark module of the next code nearest to where the picture
   carries it (within 2.5 modules; the closest pairs first, each place given once). A new module buds off the
   nearest one upstream; one that is gone runs into the nearest one downstream. Nothing pops in or out.
3. The modules are drawn on the graphics chip (WebGL 2) as drops: soft round fields, added up, liquid where the sum
   passes a threshold, with their colours mixed by their shares. It is the Molten style's own sum, so at a stop the
   picture is a Molten code. The photo's pale tints flow behind them.
4. The page reads eight frames of every move with ZXing, clean, as a screen shows them (not through the six simulated
   cameras a code at rest must pass), draws again any stop that does not read (in another variant), and says how many
   frames read and how far apart.
5. The video is H.264 in an MP4, encoded by the browser. The MP4's description of it is written here
   (`src/app/h264.js`), from the stream's own settings, as some browsers get it wrong.

It is meant for a screen, so the small dots of a photo's flat areas are left out. It starts with its first stop, and
the rest are made while it plays. A recipe keeps the motion; the stops may be drawn in other variants elsewhere. Measured on three paintings at 81 modules, as
saved (23 Dec 2026): 58 to 65 % of the frames of each GIF and MP4 read (ZXing or jsQR), and never more than 0.25
seconds pass without one that does.

## Design

The look is a press check. The page is the press table (cool grey) and everything you work on is a white
sheet. The code sits on a proof sheet with registration targets, crop marks, a control strip and a slug
line. The palette is process black, with magenta as the one live colour (what is chosen, what to do
next). Cyan and yellow appear only as printer's marks: cyan where a scan passes, yellow while it runs.

Colours that meet are trapped, as a printer traps one ink under the next: in Squares, each runs a little under the
one drawn after it, so no hairline of paper shows between them on a screen or in a PDF.

Type is Archivo, with its width carrying the voice: expanded black for the title, condensed for labels and
figures. The styles are in `src/ui/press.css`, and the small UI kit (icons, toggles, drop zones, toasts,
dialogs) is in `src/ui/kit.js`.

## Build and test

```sh
npm install
npm test            # 80 tests: the engine, photos (determinism, colours, framing, grain and dots, read-back
                    # through simulated grain), living codes, their video, squares of many
                    # colours, exports, batch, link check, payloads, ScanLab, labels
npm run build       # dist/ (the web app) and dist/single/tessera.html (one offline file)
PLAYWRIGHT=<path to a playwright package> npm run e2e   # if playwright is not installed here
                    # Chromium, 22 steps: the photo code is byte for byte what Node draws from the same
                    # pixels; its framing, its dots and the safe look; a living code and its GIF; words, a logo, styles, the recipe, the PNG, a batch, ScanLab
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
- fflate, gifenc and mp4-muxer (MIT).
- Archivo and Montserrat (SIL Open Font License).
- The method is Russ Cox's QArt codes (2012).

`dist/LICENSES.txt` carries the notices.
