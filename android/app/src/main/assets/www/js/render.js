'use strict';

/* ======================================================================
 *  火场绘图 · Canvas 渲染引擎
 * ====================================================================== */

const _imgCache = new Map();
function getCachedImage(o){
  let e = _imgCache.get(o.id);
  if (!e || e.src !== o.src) {
    const img = new Image();
    e = { img, loaded: false, failed: false, src: o.src };
    img.onload = () => { e.loaded = true; if (typeof requestDraw === 'function') requestDraw(); if (typeof scheduleAutosave === 'function') scheduleAutosave(); };
    img.onerror = () => { e.failed = true; if (typeof requestDraw === 'function') requestDraw(); };
    img.src = o.src;
    _imgCache.set(o.id, e);
  }
  return e;
}
function ensureImagesLoaded(pg){
  const imgs = pg.objects.filter(o => o.type === 'image');
  return Promise.all(imgs.map(o => new Promise(res => {
    const e = getCachedImage(o);
    if (e.loaded || (e.img.complete && e.img.naturalWidth > 0)) { e.loaded = true; res(); return; }
    let done = false;
    const fin = () => { if (!done) { done = true; res(); } };
    e.img.addEventListener('load', fin, { once: true });
    e.img.addEventListener('error', fin, { once: true });
    setTimeout(fin, 4000);
  })));
}

function tracePoly(ctx, pts, closed){
  ctx.beginPath();
  pts.forEach((p, i) => { if (i) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); });
  if (closed) ctx.closePath();
}
function hatchFill(ctx, pts, color, gap){
  const b = bboxOfPts(pts);
  const step = (gap || 1.8) * Math.SQRT2;
  ctx.save();
  tracePoly(ctx, pts, true);
  ctx.clip();
  ctx.strokeStyle = color; ctx.lineWidth = 0.34; ctx.lineCap = 'butt';
  ctx.beginPath();
  for (let d = -b.h - step; d <= b.w + step; d += step) {
    ctx.moveTo(b.x + d, b.y + b.h + 0.5);
    ctx.lineTo(b.x + d + b.h + 1, b.y - 0.5);
  }
  ctx.stroke();
  ctx.restore();
}
function drawStarShape(ctx, cx, cy, r, points, rotDeg, seed, color){
  const pts = starPoints({ x: cx, y: cy, r, points: points || 12, rot: rotDeg || 0, seed: seed || 1 });
  tracePoly(ctx, pts, true);
  ctx.fillStyle = color || RED; ctx.fill();
  ctx.strokeStyle = '#b3000e'; ctx.lineWidth = 0.14; ctx.lineJoin = 'miter'; ctx.stroke();
}

function drawWall(ctx, o){
  const t = Math.max(0.5, o.t || 2.4);
  ctx.save();
  ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
  ctx.beginPath(); ctx.moveTo(o.x1, o.y1); ctx.lineTo(o.x2, o.y2);
  ctx.strokeStyle = WALL_EDGE; ctx.lineWidth = t + 0.5; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(o.x1, o.y1); ctx.lineTo(o.x2, o.y2);
  ctx.strokeStyle = WALL_FILL; ctx.lineWidth = t; ctx.stroke();
  ctx.restore();
}
function drawPoly(ctx, o){
  if (!o.pts || o.pts.length < 2) return;
  const fill = o.fill || 'none', sw = o.sw == null ? 0.35 : o.sw;
  const hatch = fill === 'hatchRed' || fill === 'hatchBlue';
  ctx.save();
  if (o.closed) {
    if (hatch) {
      tracePoly(ctx, o.pts, true); ctx.fillStyle = '#ffffff'; ctx.fill();
      hatchFill(ctx, o.pts, fill === 'hatchRed' ? RED : BLUE, o.hatchGap || 1.8);
    } else if (fill !== 'none') {
      tracePoly(ctx, o.pts, true);
      ctx.fillStyle = FILL_COLORS[fill] || (fill.charAt(0) === '#' ? fill : '#999999');
      ctx.fill();
    }
  }
  const strokeCol = o.strokeColor || (fill === 'hatchRed' ? RED : fill === 'hatchBlue' ? BLUE : INK);
  if (sw > 0) {
    tracePoly(ctx, o.pts, !!o.closed);
    ctx.strokeStyle = strokeCol; ctx.lineWidth = sw; ctx.lineJoin = 'miter'; ctx.lineCap = 'butt'; ctx.stroke();
  }
  ctx.restore();
}
function drawRoad(ctx, o){
  const pts = o.pts; if (!pts || pts.length < 2) return;
  const w = o.width || 8;
  ctx.save();
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  tracePoly(ctx, pts, false); ctx.strokeStyle = '#1b1b1b'; ctx.lineWidth = w + 0.8; ctx.stroke();
  tracePoly(ctx, pts, false); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = w; ctx.stroke();
  if (o.dash !== false) {
    ctx.setLineDash([2.6, 2.6]); tracePoly(ctx, pts, false);
    ctx.strokeStyle = '#666666'; ctx.lineWidth = 0.32; ctx.stroke(); ctx.setLineDash([]);
  }
  ctx.restore();
  if (o.label) {
    let best = { len: 0 };
    for (let i = 0; i < pts.length - 1; i++) { const L = dist(pts[i], pts[i + 1]); if (L > best.len) best = { len: L, a: pts[i], b: pts[i + 1] }; }
    if (best.len > 0) {
      let ang = Math.atan2(best.b[1] - best.a[1], best.b[0] - best.a[0]);
      if (ang > Math.PI / 2 || ang < -Math.PI / 2) ang += Math.PI;
      const mx = (best.a[0] + best.b[0]) / 2, my = (best.a[1] + best.b[1]) / 2;
      ctx.save(); ctx.translate(mx, my); ctx.rotate(ang);
      setFont(ctx, 4.0, 'hei', false); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 1.5; ctx.strokeStyle = '#ffffff'; ctx.strokeText(o.label, 0, 0);
      ctx.fillStyle = INK; ctx.fillText(o.label, 0, 0);
      ctx.restore();
    }
  }
}
function drawText(ctx, o){
  const size = o.size || 5, font = o.font || 'hei', bold = !!o.bold;
  const lines = String(o.text == null ? '' : o.text).split('\n'), lh = size * 1.32;
  ctx.save();
  ctx.translate(o.x, o.y); ctx.rotate(deg2rad(o.rot || 0));
  if (o.bg === 'white') {
    const m = measureLines(o.text, size, font, bold);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(-0.9, -0.7, m.w + 1.8, m.h + 1.4);
  }
  setFont(ctx, size, font, bold);
  ctx.fillStyle = o.color || INK; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  lines.forEach((ln, i) => ctx.fillText(ln, 0, i * lh));
  ctx.restore();
}
function drawDim(ctx, o, pg){
  const g = dimGeom(o);
  const off = o.offset || 0, sgn = off >= 0 ? 1 : -1;
  const u = g.u, n = g.n, a = g.a, b = g.b;
  ctx.save();
  ctx.strokeStyle = INK; ctx.lineWidth = 0.25; ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
  const ext = 1.8;
  ctx.beginPath();
  ctx.moveTo(o.x1, o.y1); ctx.lineTo(o.x1 + n[0] * (off + sgn * ext), o.y1 + n[1] * (off + sgn * ext));
  ctx.moveTo(o.x2, o.y2); ctx.lineTo(o.x2 + n[0] * (off + sgn * ext), o.y2 + n[1] * (off + sgn * ext));
  ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
  ctx.stroke();
  const ah = 2.2, aw = 0.55;
  ctx.beginPath();
  ctx.moveTo(a[0] + u[0] * ah - n[0] * aw, a[1] + u[1] * ah - n[1] * aw); ctx.lineTo(a[0], a[1]); ctx.lineTo(a[0] + u[0] * ah + n[0] * aw, a[1] + u[1] * ah + n[1] * aw);
  ctx.moveTo(b[0] - u[0] * ah - n[0] * aw, b[1] - u[1] * ah - n[1] * aw); ctx.lineTo(b[0], b[1]); ctx.lineTo(b[0] - u[0] * ah + n[0] * aw, b[1] - u[1] * ah + n[1] * aw);
  ctx.stroke();
  const label = dimLabel(o, pg);
  const mx = (a[0] + b[0]) / 2 + n[0] * sgn * 2.0, my = (a[1] + b[1]) / 2 + n[1] * sgn * 2.0;
  let ang = Math.atan2(u[1], u[0]);
  if (ang > Math.PI / 2 || ang < -Math.PI / 2) ang += Math.PI;
  ctx.translate(mx, my); ctx.rotate(ang);
  setFont(ctx, 3.6, 'hei', false); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = INK;
  ctx.fillText(label, 0, 0);
  ctx.restore();
}
function drawCompass(ctx, o){
  const s = o.size || 32;
  ctx.save();
  ctx.translate(o.x, o.y); ctx.rotate(deg2rad(o.rot || 0));
  ctx.strokeStyle = INK; ctx.fillStyle = INK; ctx.lineWidth = 0.35; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const top = -s * 0.56, bottom = s * 0.56, left = -s * 0.5, right = s * 0.55;
  ctx.beginPath(); ctx.moveTo(0, bottom); ctx.lineTo(0, top); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-s * 0.07, top + s * 0.17); ctx.lineTo(0, top); ctx.lineTo(s * 0.07, top + s * 0.17); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(left, 0); ctx.lineTo(right, 0); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(right - s * 0.17, -s * 0.07); ctx.lineTo(right, 0); ctx.lineTo(right - s * 0.17, s * 0.07); ctx.stroke();
  setFont(ctx, s * 0.23, 'hei', false);
  ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillText('北', 0, top - s * 0.07);
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText('东', right + s * 0.045, 0);
  ctx.restore();
}
function fitText(ctx, text, x, yMid, maxW, size, minSize, font, bold, align){
  if (!text) return;
  let s = size;
  setFont(ctx, s, font, bold);
  let w = ctx.measureText(text).width;
  if (w > maxW) {
    s = Math.max(minSize, s * maxW / w);
    setFont(ctx, s, font, bold);
    w = ctx.measureText(text).width;
  }
  let out = text;
  if (w > maxW) {
    while (out.length > 1 && ctx.measureText(out + '…').width > maxW) out = out.slice(0, -1);
    out += '…';
  }
  ctx.textAlign = align || 'left'; ctx.textBaseline = 'middle';
  ctx.fillText(out, x, yMid);
}
function drawLegend(ctx, o, pg, opts){
  const x = o.x, y = o.y, w = o.w, h = o.h;
  const bwOn = !!(opts && opts.bwOn);
  const keepFire = !(opts && opts.keepFire === false);
  const keepArea = !(opts && opts.keepArea === false);
  const rf = [0.145, 0.165, 0.136, 0.1385, 0.1385, 0.1385, 0.1385];
  const rh = rf.map(f => f * h);
  const rh2 = rh[1];
  const scaleText = o.scaleText || ('1:' + ((pg && pg.scale) || 100));
  const bodySize = Math.max(2.2, Math.min(3.9, rh2 * 0.36));
  setFont(ctx, bodySize, 'hei', false);
  const pad = Math.max(1.1, w * 0.013);
  const cols = [
    { type: 'text', text: '起火点', need: ctx.measureText('起火点').width + pad * 2 },
    { type: 'star', need: Math.max(8.0, rh2 * 0.82) + pad },
    { type: 'text', text: '过火区域', need: ctx.measureText('过火区域').width + pad * 2 },
    { type: 'hatch', need: Math.max(10.0, rh2 * 0.95) + pad },
    { type: 'text', text: '比例', need: ctx.measureText('比例').width + pad * 2 },
    { type: 'text', text: scaleText, need: 0 }
  ];
  let used = 0; for (let i = 0; i < 5; i++) used += cols[i].need;
  cols[5].need = Math.max(ctx.measureText(scaleText).width + pad * 2, w - used);
  let sumNeed = 0; for (const c of cols) sumNeed += c.need;
  const k = sumNeed > 0 ? w / sumNeed : 1;
  const cellX = []; let acc = x;
  for (let i = 0; i < cols.length; i++) {
    const cwi = (i === cols.length - 1) ? (x + w - acc) : cols[i].need * k;
    cellX.push({ x: acc, w: cwi }); acc += cwi;
  }
  ctx.save();
  ctx.fillStyle = '#ffffff'; ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = INK; ctx.lineWidth = 0.35; ctx.strokeRect(x, y, w, h);
  ctx.lineWidth = 0.22; ctx.beginPath();
  let yy = y;
  for (let i = 0; i < rh.length - 1; i++) { yy += rh[i]; ctx.moveTo(x, yy); ctx.lineTo(x + w, yy); }
  const row2Top = y + rh[0], row2Bot = row2Top + rh2;
  for (let i = 1; i < cellX.length; i++) { const cx = cellX[i].x; ctx.moveTo(cx, row2Top); ctx.lineTo(cx, row2Bot); }
  ctx.stroke();
  ctx.fillStyle = INK;
  fitText(ctx, o.title || '图 例', x + w / 2, y + rh[0] * 0.53, w - 6, rh[0] * 0.55, 2.6, 'hei', false, 'center');
  const cy2 = row2Top + rh2 * 0.53;
  const tSize = Math.min(3.9, rh2 * 0.40);
  for (let i = 0; i < cols.length; i++) {
    const col = cols[i], cx = cellX[i].x + cellX[i].w / 2;
    if (col.type === 'text') {
      ctx.fillStyle = INK;
      fitText(ctx, col.text, cx, cy2, cellX[i].w - 1.2, tSize, 1.8, 'hei', false, 'center');
    } else if (col.type === 'star') {
      const r = Math.min(cellX[i].w * 0.34, rh2 * 0.33);
      if (bwOn) ctx.filter = keepFire ? 'none' : 'grayscale(1)';
      drawStarShape(ctx, cx, row2Top + rh2 / 2, r, 12, -0.25, 7, RED);
      if (bwOn) ctx.filter = 'grayscale(1)';
    } else if (col.type === 'hatch') {
      const hw = Math.min(cellX[i].w * 0.62, rh2 * 0.92), hh = Math.min(rh2 * 0.50, hw * 0.72);
      const hx = cx - hw / 2, hy = row2Top + rh2 / 2 - hh / 2;
      if (bwOn) ctx.filter = keepArea ? 'none' : 'grayscale(1)';
      ctx.fillStyle = '#ffffff'; ctx.fillRect(hx, hy, hw, hh);
      hatchFill(ctx, [[hx, hy], [hx + hw, hy], [hx + hw, hy + hh], [hx, hy + hh]], RED, 1.5);
      ctx.strokeStyle = RED; ctx.lineWidth = 0.3; ctx.strokeRect(hx, hy, hw, hh);
      if (bwOn) ctx.filter = 'grayscale(1)';
    }
  }
  const body = [['案发地点：', o.location], ['制图单位：', o.unit], ['制图人：', o.drafter], ['审图人：', o.reviewer], ['制图时间：', o.date]];
  let by = row2Bot;
  for (let i = 0; i < 5; i++) {
    const rr = rh[2 + i];
    const text = (body[i][0] || '') + (body[i][1] || '');
    ctx.fillStyle = INK;
    fitText(ctx, text, x + Math.max(1.8, w * 0.022), by + rr * 0.53, w - Math.max(3.6, w * 0.044), Math.min(3.9, rr * 0.42), 2.0, 'hei', false, 'left');
    by += rr;
  }
  ctx.restore();
}

function drawLeader(ctx, o){
  const pts = o.pts; if (!pts || pts.length < 2) return;
  ctx.save();
  ctx.strokeStyle = INK; ctx.fillStyle = INK; ctx.lineWidth = 0.3; ctx.lineJoin = 'round';
  tracePoly(ctx, pts, false); ctx.stroke();
  const tip = pts[0], nxt = pts[1];
  const dx = tip[0] - nxt[0], dy = tip[1] - nxt[1], L = Math.hypot(dx, dy) || 1;
  const ux = dx / L, uy = dy / L, nx = -uy, ny = ux;
  const ah = Math.max(1.5, o.arrow || 2.8), aw = ah * 0.36;
  const bx = tip[0] - ux * ah, by = tip[1] - uy * ah;
  ctx.beginPath(); ctx.moveTo(tip[0], tip[1]); ctx.lineTo(bx + nx * aw, by + ny * aw); ctx.lineTo(bx - nx * aw, by - ny * aw); ctx.closePath(); ctx.fill();
  if (o.text) {
    const last = pts[pts.length - 1], size = o.size || 4;
    const lines = String(o.text).split('\n'), lh = size * 1.32;
    setFont(ctx, size, 'hei', false); ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    lines.forEach((ln, i) => {
      const ty = last[1] - lh * lines.length / 2 + i * lh;
      ctx.lineWidth = 1.6; ctx.strokeStyle = '#ffffff'; ctx.strokeText(ln, last[0] + 1.8, ty);
      ctx.fillStyle = INK; ctx.fillText(ln, last[0] + 1.8, ty);
    });
  }
  ctx.restore();
}
function drawImageObj(ctx, o){
  const e = getCachedImage(o);
  ctx.save();
  ctx.globalAlpha = (o.opacity == null ? 0.65 : o.opacity);
  if (e.loaded || (e.img.complete && e.img.naturalWidth > 0)) {
    ctx.drawImage(e.img, o.x, o.y, o.w, o.h);
  } else {
    ctx.fillStyle = '#f3f4f6'; ctx.fillRect(o.x, o.y, o.w, o.h);
    ctx.strokeStyle = '#9aa3b2'; ctx.setLineDash([2, 2]); ctx.lineWidth = 0.4; ctx.strokeRect(o.x, o.y, o.w, o.h);
    ctx.setLineDash([]); ctx.fillStyle = '#7a8598'; setFont(ctx, 4, 'hei', false);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(e.failed ? '底图加载失败' : '底图加载中…', o.x + o.w / 2, o.y + o.h / 2);
  }
  ctx.restore();
}
function drawScaleBar(ctx, o, pg){
  const L = scaleBarLength(o), n = Math.max(1, Math.min(20, Math.round(o.segments || 5))), bh = o.height || 2.2, x = o.x, y = o.y, meters = o.meters || 5;
  ctx.save();
  for (let i = 0; i < n; i++) { ctx.fillStyle = (i % 2 === 0) ? '#111111' : '#ffffff'; ctx.fillRect(x + L * i / n, y, L / n, bh); }
  ctx.strokeStyle = INK; ctx.lineWidth = 0.3; ctx.strokeRect(x, y, L, bh);
  ctx.beginPath(); for (let i = 1; i < n; i++) { const tx = x + L * i / n; ctx.moveTo(tx, y); ctx.lineTo(tx, y + bh); } ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x, y + bh); ctx.lineTo(x, y + bh + 1.2); ctx.moveTo(x + L, y + bh); ctx.lineTo(x + L, y + bh + 1.2); ctx.stroke();
  setFont(ctx, 3.1, 'hei', false); ctx.fillStyle = INK; ctx.textBaseline = 'top';
  const stepLabel = n <= 8 ? 1 : Math.ceil(n / 5);
  for (let i = 0; i <= n; i++) {
    if (i % stepLabel !== 0 && i !== n) continue;
    const v = meters * i / n;
    const txt = Math.abs(v - Math.round(v)) < 1e-6 ? String(Math.round(v)) : v.toFixed(1);
    const lx = x + L * i / n;
    if (i === n) { ctx.textAlign = 'left'; ctx.fillText(txt + ' m', lx - 1.0, y + bh + 1.7); }
    else { ctx.textAlign = 'center'; ctx.fillText(txt, lx, y + bh + 1.7); }
  }
  ctx.restore();
}
function drawLineObject(ctx, o){
  const st = (typeof LINE_DASH_STYLES !== 'undefined' && LINE_DASH_STYLES[o.dash]) ? LINE_DASH_STYLES[o.dash] : { dash: [] };
  const sw = Math.max(0.08, o.sw == null ? 0.35 : o.sw);
  ctx.save();
  ctx.strokeStyle = o.color || INK;
  ctx.lineWidth = sw;
  ctx.lineCap = st.cap || 'butt';
  ctx.lineJoin = 'round';
  ctx.setLineDash(st.dash || []);
  ctx.beginPath(); ctx.moveTo(o.x1, o.y1); ctx.lineTo(o.x2, o.y2); ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}
function drawObject(ctx, o, pg, opts){
  if (o.visible === false) return;
  switch (o.type) {
    case 'line': drawLineObject(ctx, o); break;
    case 'wall': drawWall(ctx, o); break;
    case 'poly': drawPoly(ctx, o); break;
    case 'road': drawRoad(ctx, o); break;
    case 'fire': drawStarShape(ctx, o.x, o.y, o.r, o.points || 12, o.rot || 0, o.seed || 1, RED); break;
    case 'text': drawText(ctx, o); break;
    case 'dim': drawDim(ctx, o, pg); break;
    case 'compass': drawCompass(ctx, o); break;
    case 'symbol': drawSymbolObject(ctx, o); break;
    case 'scalebar': drawScaleBar(ctx, o, pg); break;
    case 'opening': drawOpeningObject(ctx, o, pg); break;
    case 'legend': drawLegend(ctx, o, pg, opts); break;
    case 'leader': drawLeader(ctx, o); break;
    case 'image': drawImageObj(ctx, o); break;
  }
}
function drawTitle(ctx, pg, opts){
  const { W } = pageSizeOf(project);
  const text = String(pg.title || '').trim();
  if (!text) return;
  let cx = W / 2, ty = 11, baseline = 'top', maxW = W * 0.92;
  if (pg.infinite) {
    const base = contentBounds(pg, { includeTitle: false });
    if (base) {
      cx = base.x + base.w / 2; ty = base.y - 8; baseline = 'bottom';
      maxW = Math.max(120, base.w);
    }
  }
  let size = 10.5;
  setFont(ctx, size, 'hei', false);
  const w = ctx.measureText(text).width;
  if (w > maxW) { size = Math.max(3, size * maxW / w); setFont(ctx, size, 'hei', false); }
  ctx.save();
  ctx.fillStyle = '#000000'; ctx.textAlign = 'center'; ctx.textBaseline = baseline;
  ctx.fillText(text, cx, ty);
  ctx.restore();
}
function wallQuad(w, half, ext1, ext2){
  const dx = w.x2 - w.x1, dy = w.y2 - w.y1, L = Math.hypot(dx, dy);
  if (L < 1e-6) return null;
  const ux = dx / L, uy = dy / L, nx = -uy, ny = ux;
  const x1 = w.x1 - ux * ext1, y1 = w.y1 - uy * ext1, x2 = w.x2 + ux * ext2, y2 = w.y2 + uy * ext2;
  return [[x1 + nx * half, y1 + ny * half], [x2 + nx * half, y2 + ny * half], [x2 - nx * half, y2 - ny * half], [x1 - nx * half, y1 - ny * half]];
}
function drawWallsUnified(ctx, walls){
  if (!walls || !walls.length) return;
  const tol = 0.08, n = walls.length;
  const flags = walls.map(() => [false, false]);
  for (let i = 0; i < n; i++) {
    const w = walls[i];
    for (let j = 0; j < n; j++) {
      if (i === j) continue; const v = walls[j];
      if (Math.hypot(w.x1 - v.x1, w.y1 - v.y1) < tol || Math.hypot(w.x1 - v.x2, w.y1 - v.y2) < tol) flags[i][0] = true;
      if (Math.hypot(w.x2 - v.x1, w.y2 - v.y1) < tol || Math.hypot(w.x2 - v.x2, w.y2 - v.y2) < tol) flags[i][1] = true;
    }
  }
  ctx.save();
  ctx.fillStyle = WALL_EDGE;
  for (let i = 0; i < n; i++) {
    const w = walls[i], t = Math.max(0.5, w.t || 2.4), hb = (t + 0.5) / 2;
    const q = wallQuad(w, hb, flags[i][0] ? hb : 0, flags[i][1] ? hb : 0);
    if (q) { tracePoly(ctx, q, true); ctx.fill(); }
  }
  ctx.fillStyle = WALL_FILL;
  for (let i = 0; i < n; i++) {
    const w = walls[i], t = Math.max(0.5, w.t || 2.4), hf = t / 2;
    const q = wallQuad(w, hf, flags[i][0] ? hf : 0, flags[i][1] ? hf : 0);
    if (q) { tracePoly(ctx, q, true); ctx.fill(); }
  }
  ctx.restore();
}
function roadInfo(road){
  const pts = road.pts || [], segs = []; let total = 0;
  for (let i = 0; i < pts.length - 1; i++) { const L = dist(pts[i], pts[i + 1]); segs.push({ a: pts[i], b: pts[i + 1], L, start: total }); total += L; }
  return { pts, segs, total };
}
function roadPointAt(info, s){
  s = clamp(s, 0, info.total);
  for (const seg of info.segs) {
    if (s <= seg.start + seg.L || seg === info.segs[info.segs.length - 1]) {
      const t = seg.L > 1e-9 ? clamp((s - seg.start) / seg.L, 0, 1) : 0;
      return { x: seg.a[0] + (seg.b[0] - seg.a[0]) * t, y: seg.a[1] + (seg.b[1] - seg.a[1]) * t, ang: Math.atan2(seg.b[1] - seg.a[1], seg.b[0] - seg.a[0]) };
    }
  }
  const last = info.segs[info.segs.length - 1];
  return { x: last ? last.b[0] : 0, y: last ? last.b[1] : 0, ang: 0 };
}
function polylineLen(pts){ let L = 0; for (let i = 0; i < pts.length - 1; i++) L += dist(pts[i], pts[i + 1]); return L; }
function roadVisibleRuns(roads, ri, info){
  const total = info.total;
  if (total < 0.05) return [];
  const others = [];
  for (let j = 0; j < roads.length; j++) {
    if (j === ri) continue;
    const r = roads[j]; if (!r.pts || r.pts.length < 2) continue;
    others.push({ pts: r.pts, half: (r.width || 8) / 2 + 0.9 });
  }
  const runs = []; let cur = [];
  const isVisible = (pt) => {
    for (const ot of others) { if (polylineDist([pt.x, pt.y], ot.pts, false) <= ot.half) return false; }
    return true;
  };
  const step = 0.35, samples = Math.max(2, Math.ceil(total / step));
  for (let i = 0; i <= samples; i++) {
    const s = total * i / samples, pt = roadPointAt(info, s);
    if (isVisible(pt)) {
      const last = cur[cur.length - 1];
      if (!last || Math.hypot(last[0] - pt.x, last[1] - pt.y) > 1e-6) cur.push([pt.x, pt.y]);
    } else if (cur.length) { runs.push(cur); cur = []; }
  }
  if (cur.length) runs.push(cur);
  return runs.filter(r => polylineLen(r) > 0.5);
}
function drawRoadLabel(ctx, label, run){
  const L = polylineLen(run); if (L < 0.5) return;
  let half = L / 2, acc = 0, mx = run[0][0], my = run[0][1], ang = 0;
  for (let i = 0; i < run.length - 1; i++) {
    const a = run[i], b = run[i + 1], sl = dist(a, b);
    if (acc + sl >= half) { const t = sl > 1e-9 ? (half - acc) / sl : 0; mx = a[0] + (b[0] - a[0]) * t; my = a[1] + (b[1] - a[1]) * t; ang = Math.atan2(b[1] - a[1], b[0] - a[0]); break; }
    acc += sl;
  }
  if (ang > Math.PI / 2 || ang < -Math.PI / 2) ang += Math.PI;
  ctx.save(); ctx.translate(mx, my); ctx.rotate(ang);
  setFont(ctx, 4.0, 'hei', false); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineWidth = 1.5; ctx.strokeStyle = '#ffffff'; ctx.strokeText(label, 0, 0);
  ctx.fillStyle = INK; ctx.fillText(label, 0, 0);
  ctx.restore();
}
function drawRoadsUnified(ctx, roads){
  if (!roads || !roads.length) return;
  const valid = roads.filter(r => r.pts && r.pts.length >= 2);
  if (!valid.length) return;
  ctx.save();
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.strokeStyle = '#1b1b1b';
  for (const r of valid) { tracePoly(ctx, r.pts, false); ctx.lineWidth = (r.width || 8) + 0.8; ctx.stroke(); }
  ctx.strokeStyle = '#ffffff';
  for (const r of valid) { tracePoly(ctx, r.pts, false); ctx.lineWidth = (r.width || 8); ctx.stroke(); }
  ctx.strokeStyle = '#666666'; ctx.lineWidth = 0.32; ctx.lineCap = 'butt';
  for (let i = 0; i < valid.length; i++) {
    const r = valid[i]; if (r.dash === false) continue;
    const runs = roadVisibleRuns(valid, i, roadInfo(r));
    ctx.save(); ctx.setLineDash([2.6, 2.6]);
    for (const run of runs) { if (run.length >= 2) { tracePoly(ctx, run, false); ctx.stroke(); } }
    ctx.restore();
  }
  for (let i = 0; i < valid.length; i++) {
    const r = valid[i]; if (!r.label) continue;
    const runs = roadVisibleRuns(valid, i, roadInfo(r));
    let best = null;
    for (const run of runs) { const L = polylineLen(run); if (!best || L > best.L) best = { L, run }; }
    if (best) drawRoadLabel(ctx, r.label, best.run);
  }
  ctx.restore();
}
function openingBand(o, walls){
  const g = openingGeom(o), mid = [(o.x1 + o.x2) / 2, (o.y1 + o.y2) / 2];
  let t = 2.4;
  for (const w of (walls || [])) {
    if (w.type !== 'wall') continue;
    const dx = w.x2 - w.x1, dy = w.y2 - w.y1, L = Math.hypot(dx, dy) || 1;
    if (L < 1e-6) continue;
    const ux = dx / L, uy = dy / L;
    if (Math.abs(ux * g.u[0] + uy * g.u[1]) < 0.94) continue;
    const dist = Math.abs((mid[0] - w.x1) * (-uy) + (mid[1] - w.y1) * ux);
    if (dist <= Math.max(3.6, (w.t || 2.4) / 2 + 2.0)) t = Math.max(t, w.t || 2.4);
  }
  return t + 0.8;
}
function drawOpeningShape(ctx, kind, w, band, k){
  const lw = v => v * k;
  const seg = (x1, y1, x2, y2) => { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); };
  const path = (pts, close) => {
    ctx.beginPath();
    pts.forEach((p, i) => { if (i) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); });
    if (close) ctx.closePath();
    ctx.stroke();
  };
  const panel = (x, y, pw, ph) => {
    ctx.fillStyle = '#ffffff'; ctx.fillRect(x, y, pw, ph);
    ctx.strokeRect(x, y, pw, ph);
  };
  ctx.strokeStyle = INK; ctx.lineJoin = 'miter'; ctx.lineCap = 'butt'; ctx.setLineDash([]);
  const d = Math.min(0.68, band * 0.24);

  if (kind === 'door_single' || kind === 'door_fire' || kind === 'door_glass') {
    if (kind === 'door_glass') {
      ctx.lineWidth = lw(0.26);
      panel(-0.32, 0, 0.64, w);
      ctx.lineWidth = lw(0.22); seg(0, 0.15, 0, w - 0.15);
    } else {
      ctx.lineWidth = lw(kind === 'door_fire' ? 0.82 : 0.85);
      seg(0, 0, 0, w);
      if (kind === 'door_fire') {
        ctx.lineWidth = lw(0.28);
        for (const t of [0.32, 0.5, 0.68]) {
          const yy = w * t;
          seg(-0.85, yy - 0.45, 0.85, yy + 0.45);
        }
      }
    }
    ctx.lineWidth = lw(0.3);
    ctx.beginPath(); ctx.arc(0, 0, w, 0, Math.PI / 2); ctx.stroke();
  } else if (kind === 'door_double') {
    const r = w / 2;
    ctx.lineWidth = lw(0.8); seg(0, 0, 0, r); seg(w, 0, w, r);
    ctx.lineWidth = lw(0.3);
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI / 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(w, 0, r, Math.PI, Math.PI / 2, true); ctx.stroke();
  } else if (kind === 'door_unequal') {
    const big = w * 0.66, small = w - big;
    ctx.lineWidth = lw(0.8); seg(0, 0, 0, big); seg(w, 0, w, small);
    ctx.lineWidth = lw(0.3);
    ctx.beginPath(); ctx.arc(0, 0, big, 0, Math.PI / 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(w, 0, small, Math.PI, Math.PI / 2, true); ctx.stroke();
  } else if (kind === 'door_folding') {
    const n = 4, step = w / n, dep = Math.min(4.8, Math.max(2.2, w * 0.30));
    ctx.lineWidth = lw(0.22); seg(0, 0, w, 0);
    ctx.lineWidth = lw(0.62);
    ctx.beginPath(); ctx.moveTo(0, 0);
    for (let i = 1; i <= n; i++) ctx.lineTo(i * step, (i % 2 === 1) ? dep : 0);
    ctx.stroke();
  } else if (kind === 'door_slide') {
    ctx.lineWidth = lw(0.28);
    panel(w * 0.02, -0.92, w * 0.52, 0.78);
    panel(w * 0.46, 0.14, w * 0.52, 0.78);
  } else if (kind === 'door_slide3') {
    ctx.lineWidth = lw(0.28);
    panel(w * 0.02, -1.15, w * 0.35, 0.70);
    panel(w * 0.33, -0.35, w * 0.35, 0.70);
    panel(w * 0.63, 0.45, w * 0.35, 0.70);
  } else if (kind === 'door_pocket') {
    const pk = w * 0.46;
    ctx.fillStyle = '#ffffff'; ctx.fillRect(-pk, -band * 0.33, pk + 0.05, band * 0.66);
    ctx.save();
    ctx.strokeStyle = '#444444'; ctx.lineWidth = lw(0.24); ctx.setLineDash([lw(0.9), lw(0.9)]);
    seg(-pk, 0, w * 0.82, 0);
    ctx.restore();
    ctx.lineWidth = lw(0.30);
    panel(-pk, -0.40, pk + w * 0.56, 0.80);
  } else if (kind === 'door_roller') {
    const pad = 0.32, hh = 0.86;
    ctx.lineWidth = lw(0.28);
    ctx.strokeRect(pad, -hh, w - pad * 2, hh * 2);
    ctx.beginPath();
    for (let i = 1; i < 4; i++) { const yy = -hh + hh * 2 * i / 4; ctx.moveTo(pad, yy); ctx.lineTo(w - pad, yy); }
    ctx.stroke();
  } else if (kind === 'door_revolving') {
    const r = w / 2, cx = w / 2;
    ctx.lineWidth = lw(0.3);
    ctx.beginPath(); ctx.arc(cx, 0, r, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = lw(0.5);
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + i * Math.PI / 2;
      seg(cx + Math.cos(a) * r * 0.12, Math.sin(a) * r * 0.12, cx + Math.cos(a) * r * 0.93, Math.sin(a) * r * 0.93);
    }
    ctx.lineWidth = lw(0.3); ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(cx, 0, Math.min(0.9, r * 0.18), 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  } else if (kind === 'door_opening') {
    // 门洞 / 垭口：仅保留洞口与两侧门垛线
  } else if (kind === 'window' || kind === 'window_slide' || kind === 'window_floor' || kind === 'window_casement') {
    ctx.lineWidth = lw(0.28);
    seg(0, -d, w, -d); seg(0, 0, w, 0); seg(0, d, w, d);
    if (kind === 'window_slide') {
      ctx.beginPath();
      ctx.moveTo(w * 0.47, -d); ctx.lineTo(w * 0.47, d);
      ctx.moveTo(w * 0.53, -d); ctx.lineTo(w * 0.53, d);
      ctx.stroke();
    } else if (kind === 'window_floor') {
      ctx.lineWidth = lw(0.34);
      seg(w / 3, -band * 0.36, w / 3, band * 0.36);
      seg(w * 2 / 3, -band * 0.36, w * 2 / 3, band * 0.36);
    } else if (kind === 'window_casement') {
      const pr = Math.min(2.4, Math.max(1.6, w * 0.24));
      ctx.lineWidth = lw(0.3);
      path([[0, d], [w / 2, d + pr], [w, d]], false);
    }
  } else if (kind === 'window_bay') {
    const y0 = band / 2, bd = Math.max(2.0, w * 0.32), inset = Math.min(w * 0.16, 2.4), gap = 0.58;
    ctx.lineWidth = lw(0.28);
    path([[0, y0], [inset, y0 + bd], [w - inset, y0 + bd], [w, y0]], false);
    path([[0.38, y0 + 0.12], [inset + 0.26, y0 + bd - gap], [w - inset - 0.26, y0 + bd - gap], [w - 0.38, y0 + 0.12]], false);
  } else if (kind === 'window_louver') {
    const dd = Math.min(0.85, band * 0.28);
    ctx.lineWidth = lw(0.28);
    seg(0, -dd, w, -dd); seg(0, dd, w, dd);
    ctx.save();
    ctx.beginPath(); ctx.rect(0, -dd, w, dd * 2); ctx.clip();
    ctx.lineWidth = lw(0.24);
    for (let x = -dd; x < w + dd; x += 1.35) seg(x, -dd, x + 1.15, dd);
    ctx.restore();
  } else if (kind === 'window_opening') {
    ctx.save();
    ctx.strokeStyle = '#555555'; ctx.lineWidth = lw(0.27); ctx.setLineDash([lw(0.8), lw(0.8)]);
    seg(0, 0, w, 0);
    ctx.restore();
  } else {
    // 未知类型：画双线
    ctx.lineWidth = lw(0.28); seg(0, -0.5, w, -0.5); seg(0, 0.5, w, 0.5);
  }
}
function drawOpeningObject(ctx, o, pg, bandOverride, lwScale){
  const g = openingGeom(o), w = g.w, u = g.u, swing = g.swing, hinge = g.hinge;
  const def = openingTypeDef(o.kind);
  const walls = (pg && pg.objects) ? pg.objects : [];
  const band = bandOverride || openingBand(o, walls);
  const k = lwScale || 1;
  ctx.save();
  ctx.translate(o.x1, o.y1); ctx.rotate(Math.atan2(u[1], u[0]));
  // 白色遮罩：在墙上切出洞口
  ctx.fillStyle = '#ffffff'; ctx.fillRect(-0.15, -band / 2, w + 0.3, band);
  ctx.strokeStyle = INK; ctx.lineWidth = 0.3 * k; ctx.lineJoin = 'miter'; ctx.lineCap = 'butt';
  function jamb(x){ ctx.beginPath(); ctx.moveTo(x, -band / 2); ctx.lineTo(x, band / 2); ctx.stroke(); }
  if (o.kind === 'door_pocket') { if (hinge === 1) jamb(w); else jamb(0); }
  else { jamb(0); jamb(w); }
  ctx.save();
  // 以洞口方向为 x 轴：y 正方向为 swing 开启侧，x=0 侧为 hinge / 口袋门推入侧
  ctx.scale(1, swing);
  if (def.hinge && hinge === -1) { ctx.translate(w, 0); ctx.scale(-1, 1); }
  drawOpeningShape(ctx, o.kind, w, band, k);
  ctx.restore();
  ctx.restore();
}
function drawOpeningsUnified(ctx, openings, pg){
  if (!openings || !openings.length) return;
  const walls = (pg && pg.objects ? pg.objects : []).filter(o => o.type === 'wall');
  for (const o of openings) drawOpeningObject(ctx, o, pg, openingBand(o, walls));
}
function isBurnAreaObject(o){ return !!(o && o.type === 'poly' && (o.fill === 'hatchRed' || o.fill === 'red')); }
function drawPageObjectsBw(ctx, pg, objs, opts, bw){
  const order = drawOrder(pg, objs).filter(o => o.visible !== false);
  const walls = order.filter(o => o.type === 'wall');
  const roads = order.filter(o => o.type === 'road');
  const openings = order.filter(o => o.type === 'opening');
  let wallsDrawn = false, roadsDrawn = false, openingsDrawn = false;
  const setFilter = allow => { if (bw && bw.on) ctx.filter = allow ? 'none' : 'grayscale(1)'; };
  const drawOne = o => {
    let allow = false;
    if (bw && bw.on) {
      if (o.type === 'fire' && bw.keepFire) allow = true;
      else if (isBurnAreaObject(o) && bw.keepArea) allow = true;
    }
    setFilter(allow);
    drawObject(ctx, o, pg, opts);
    setFilter(false);
  };
  const drawOpeningsOnce = () => { if (!openingsDrawn && openings.length) { setFilter(false); drawOpeningsUnified(ctx, openings, pg); openingsDrawn = true; } };
  for (const o of order) {
    if (o.type === 'legend' || o.type === 'opening') continue;
    if (o.type === 'wall') { if (!wallsDrawn) { setFilter(false); drawWallsUnified(ctx, walls); wallsDrawn = true; drawOpeningsOnce(); } continue; }
    if (o.type === 'road') { if (!roadsDrawn) { setFilter(false); drawRoadsUnified(ctx, roads); roadsDrawn = true; } continue; }
    drawOne(o);
  }
  if (!openingsDrawn) drawOpeningsOnce();
}
function renderPageContent(ctx, pg, opts){
  const layers = ensurePageLayers(pg);
  const bwOn = !!(opts && opts.export && pg && pg.bwExport);
  const bw = { on: bwOn, keepFire: !pg || pg.bwFireColor !== false, keepArea: !pg || pg.bwAreaColor !== false };
  const ropts = Object.assign({}, opts || {}, { bwOn: bwOn, keepFire: bw.keepFire, keepArea: bw.keepArea, bwExport: !!(pg && pg.bwExport) });
  ctx.save();
  if (bwOn) ctx.filter = 'grayscale(1)';
  const visIds = {};
  const visLayers = [];
  for (const l of layers) { if (l.visible !== false) { visIds[l.id] = true; visLayers.push(l); } }
  const baseId = layers[0] ? layers[0].id : 'layer_default';
  const visObjs = pg.objects.filter(o => o.visible !== false && visIds[o.layerId || baseId]);
  for (const layer of visLayers) {
    const layerObjs = visObjs.filter(o => (o.layerId || baseId) === layer.id);
    if (layerObjs.length) drawPageObjectsBw(ctx, pg, layerObjs, ropts, bw);
  }
  drawTitle(ctx, pg, ropts);
  for (const layer of visLayers) {
    const legends = visObjs.filter(o => (o.layerId || baseId) === layer.id && o.type === 'legend');
    for (const lg of legends) { if (bwOn) ctx.filter = 'grayscale(1)'; drawLegend(ctx, lg, pg, ropts); }
  }
  ctx.restore();
}

async function exportPageCanvas(dpi){
  const pg = curPage();
  await ensureImagesLoaded(pg);
  return renderPageToCanvas(pg, dpi);
}
function exportPageCanvasSync(dpi){
  return renderPageToCanvas(curPage(), dpi);
}
function renderPageToCanvas(pg, dpi){
  const { W, H } = pageSizeOf(project);
  const s = dpi / 25.4;
  const c = document.createElement('canvas');
  c.width = Math.round(W * s); c.height = Math.round(H * s);
  const x = c.getContext('2d');
  x.setTransform(s, 0, 0, s, 0, 0);
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, W, H);
  if (pg.infinite) {
    const b = contentBounds(pg, { includeTitle: true });
    if (b && b.w > 0.01 && b.h > 0.01) {
      const margin = 8;
      const sc = Math.min((W - margin * 2) / b.w, (H - margin * 2) / b.h);
      const ox = (W - b.w * sc) / 2 - b.x * sc;
      const oy = (H - b.h * sc) / 2 - b.y * sc;
      x.save();
      x.translate(ox, oy); x.scale(sc, sc);
      renderPageContent(x, pg, { export: true });
      x.restore();
      return c;
    }
  }
  renderPageContent(x, pg, { export: true });
  return c;
}
