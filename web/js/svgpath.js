// SVG path data ("M 10 20 C ...") to pen strokes, and hatch shading inside closed shapes.
// Used for detailed pen-and-ink textbook drawings.

// Returns an array of sub-paths; each is a flat [x, y, x, y, ...] polyline, plus whether it is closed.
export function parsePath(d, step = 2) {
  const toks = String(d || '').match(/[MmLlHhVvCcSsQqTtAaZz]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g) || [];
  const out = [];
  let i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0, cx = 0, cy = 0, qx = 0, qy = 0, cur = null;
  const num = () => +toks[i++];
  const isNum = () => i < toks.length && !/[A-Za-z]/.test(toks[i]);
  const start = (nx, ny) => { cur = { pts: [nx, ny], closed: false }; out.push(cur); sx = nx; sy = ny; };
  const line = (nx, ny) => { if (!cur) start(x, y); cur.pts.push(nx, ny); };
  const seg = (fn, len) => { const n = Math.max(2, Math.min(64, Math.ceil(len / step))); for (let k = 1; k <= n; k++) { const [px, py] = fn(k / n); line(px, py); } };
  const cubic = (x1, y1, x2, y2, ex, ey) => {
    const len = Math.hypot(x1 - x, y1 - y) + Math.hypot(x2 - x1, y2 - y1) + Math.hypot(ex - x2, ey - y2);
    const x0 = x, y0 = y;
    seg(t => { const u = 1 - t; return [u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * ex, u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * ey]; }, len);
    cx = x2; cy = y2; x = ex; y = ey;
  };
  const quad = (x1, y1, ex, ey) => {
    const len = Math.hypot(x1 - x, y1 - y) + Math.hypot(ex - x1, ey - y1), x0 = x, y0 = y;
    seg(t => { const u = 1 - t; return [u * u * x0 + 2 * u * t * x1 + t * t * ex, u * u * y0 + 2 * u * t * y1 + t * t * ey]; }, len);
    qx = x1; qy = y1; x = ex; y = ey;
  };
  const arc = (rx, ry, rot, large, sweep, ex, ey) => {
    // Endpoint to centre parameterisation (SVG spec F.6.5).
    if (!rx || !ry) { line(ex, ey); x = ex; y = ey; return; }
    rx = Math.abs(rx); ry = Math.abs(ry);
    const phi = (rot * Math.PI) / 180, cphi = Math.cos(phi), sphi = Math.sin(phi);
    const dx = (x - ex) / 2, dy = (y - ey) / 2, x1p = cphi * dx + sphi * dy, y1p = -sphi * dx + cphi * dy;
    const lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
    if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
    const sign = large === sweep ? -1 : 1;
    const co = sign * Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p) / (rx * rx * y1p * y1p + ry * ry * x1p * x1p)));
    const cxp = (co * rx * y1p) / ry, cyp = (-co * ry * x1p) / rx;
    const ccx = cphi * cxp - sphi * cyp + (x + ex) / 2, ccy = sphi * cxp + cphi * cyp + (y + ey) / 2;
    const ang = (ux, uy, vx, vy) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    const t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
    let dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
    if (!sweep && dt > 0) dt -= 2 * Math.PI; else if (sweep && dt < 0) dt += 2 * Math.PI;
    seg(t => { const a = t1 + dt * t; return [ccx + rx * Math.cos(a) * cphi - ry * Math.sin(a) * sphi, ccy + rx * Math.cos(a) * sphi + ry * Math.sin(a) * cphi]; }, Math.abs(dt) * Math.max(rx, ry));
    x = ex; y = ey;
  };
  while (i < toks.length) {
    if (/[A-Za-z]/.test(toks[i])) cmd = toks[i++];
    const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase();
    const ox = rel ? x : 0, oy = rel ? y : 0;
    if (C === 'Z') { if (cur) { cur.pts.push(sx, sy); cur.closed = true; } x = sx; y = sy; cur = null; continue; }
    if (!isNum()) { i++; continue; }
    if (C === 'M') { x = ox + num(); y = oy + num(); start(x, y); cmd = rel ? 'l' : 'L'; }
    else if (C === 'L') { x = ox + num(); y = oy + num(); line(x, y); }
    else if (C === 'H') { x = (rel ? x : 0) + num(); line(x, y); }
    else if (C === 'V') { y = (rel ? y : 0) + num(); line(x, y); }
    else if (C === 'C') { const a = ox + num(), b = oy + num(), c = ox + num(), e = oy + num(), f = ox + num(), g = oy + num(); cubic(a, b, c, e, f, g); }
    else if (C === 'S') { const rx1 = 2 * x - cx, ry1 = 2 * y - cy, c = ox + num(), e = oy + num(), f = ox + num(), g = oy + num(); cubic(rx1, ry1, c, e, f, g); }
    else if (C === 'Q') { const a = ox + num(), b = oy + num(), f = ox + num(), g = oy + num(); quad(a, b, f, g); }
    else if (C === 'T') { const a = 2 * x - qx, b = 2 * y - qy, f = ox + num(), g = oy + num(); quad(a, b, f, g); }
    else if (C === 'A') { const rx = num(), ry = num(), rot = num(), la = num(), sw = num(), ex = ox + num(), ey = oy + num(); arc(rx, ry, rot, !!la, !!sw, ex, ey); }
    else i++;
    if (!'CS'.includes(C)) { cx = x; cy = y; }
    if (!'QT'.includes(C)) { qx = x; qy = y; }
  }
  return out.filter(p => p.pts.length >= 4);
}

// Parallel hatch lines clipped to a closed polygon (flat [x,y,...]); angle in degrees.
export function hatchPolygon(poly, gap = 6, angle = 45) {
  const a = (angle * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
  // Rotate so hatch lines are horizontal, scan, then rotate back.
  const rp = [];
  for (let i = 0; i < poly.length; i += 2) rp.push(poly[i] * ca + poly[i + 1] * sa, -poly[i] * sa + poly[i + 1] * ca);
  let y0 = Infinity, y1 = -Infinity;
  for (let i = 1; i < rp.length; i += 2) { y0 = Math.min(y0, rp[i]); y1 = Math.max(y1, rp[i]); }
  const lines = [];
  for (let yy = y0 + gap / 2; yy < y1; yy += gap) {
    const xs = [];
    for (let i = 0, j = rp.length - 2; i < rp.length; j = i, i += 2) {
      const ya = rp[j + 1], yb = rp[i + 1];
      if ((ya > yy) !== (yb > yy)) xs.push(rp[j] + ((yy - ya) / (yb - ya)) * (rp[i] - rp[j]));
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      if (xs[k + 1] - xs[k] < 1.5) continue;
      const back = (u, v) => [u * ca - v * sa, u * sa + v * ca];
      lines.push([...back(xs[k] + 0.6, yy), ...back(xs[k + 1] - 0.6, yy)]);
    }
  }
  return lines;
}
