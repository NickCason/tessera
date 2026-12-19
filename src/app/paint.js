// A scene painted on a canvas exactly as its SVG draws it (core/render.js toSVG): the paper, then each
// layer as one path in its fill and fill rule. Plain canvas work, so it runs in a worker too.

// One shape of a scene as a path, in scene units.
export function shapePath(s) {
  const p = new Path2D();
  if (s.t === 'circle') p.arc(s.cx, s.cy, s.r, 0, 2 * Math.PI);
  else if (s.t === 'rect') p.rect(s.x, s.y, s.w, s.h);
  else if (s.t === 'rrect') p.roundRect(s.x, s.y, s.w, s.h, s.r);
  else { const q = s.pts; p.moveTo(q[0], q[1]); for (let i = 2; i < q.length; i += 2) p.lineTo(q[i], q[i + 1]); p.closePath(); }
  return p;
}

// The whole scene on ctx at kx, ky canvas pixels a scene unit.
export function paintScene(ctx, sc, kx, ky = kx) {
  const H = sc.H || sc.W;
  ctx.setTransform(kx, 0, 0, ky, 0, 0);
  ctx.fillStyle = sc.paper;
  ctx.fillRect(0, 0, sc.W, H);
  for (const l of sc.layers) {
    const path = new Path2D();
    for (const s of l.shapes) path.addPath(shapePath(s));
    ctx.fillStyle = l.fill;
    ctx.fill(path, l.rule === 'evenodd' ? 'evenodd' : 'nonzero');
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}
