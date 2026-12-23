// The engine's version: everything that turns a recipe into modules (the solver, the pictures, the
// automatic density). Recipes carry it. Bump it whenever a change would give an existing recipe a
// different code, and keep the earlier behaviour for recipes that ask for it.
//   1  as built through 3974e33
//   2  words on two or three lines when that sets them bigger; density chosen so the smallest letters
//      are at least 6 modules tall; images cropped to the logo, thin strokes thickened, density chosen
//      so the logo reads; mark and image laid out by the image's shape
//   3  words moved up or down within their box, when that keeps their letters off the code's alignment
//      squares and timing rows
export const ENGINE = 3;
