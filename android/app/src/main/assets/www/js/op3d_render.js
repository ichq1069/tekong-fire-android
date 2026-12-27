'use strict';

/* ======================================================================
 *  火场绘图 · openPlan3D 2D 组件符号渲染适配 + 缺失分类的补充平面符号
 *  Ported symbol drawers: openPlan3D (MIT, Copyright (c) 2026 theLodgeStudio)
 * ====================================================================== */

function drawOp3dIcon(ctx, catalogId, def, w, h, o){
  const wCm = (def && def.wCm) || 100, dCm = (def && def.dCm) || 100;
  const maxCm = Math.max(wCm, dCm, 1);
  const VW = Math.max(6, 100 * wCm / maxCm);
  const VD = Math.max(6, 100 * dCm / maxCm);
  const sx = w / VW, sy = h / VD;
  const baseLw = (o && o.sw) || 0.32;
  const lwFactor = baseLw / Math.max(1e-6, Math.sqrt(Math.abs(sx * sy)));
  const color = (def && def.color) || '#64748b';
  const ink = (o && o.color) || '#182435';
  ctx.save();
  const userFill = (typeof symbolFillStyle === 'function') ? symbolFillStyle(ctx, o) : null;
  const p = new Proxy(ctx, {
    get(target, prop){
      if (prop === '__op3d') return true;
      const v = target[prop];
      return (typeof v === 'function') ? v.bind(target) : v;
    },
    set(target, prop, value){
      if (prop === 'lineWidth') { target.lineWidth = Math.max(0.0001, (Number(value) || 1) * lwFactor); return true; }
      if (prop === 'fillStyle' && userFill) { target.fillStyle = userFill; return true; }
      target[prop] = value; return true;
    }
  });
  p.fillStyle = Op3dKit.tint(color, '60');
  p.strokeStyle = ink;
  p.lineWidth = 1;
  ctx.scale(sx, sy);
  const drawer = (typeof Op3dGeneralIcons !== 'undefined' && Op3dGeneralIcons[catalogId]) ||
    (typeof Op3dPeopleIcons !== 'undefined' && Op3dPeopleIcons[catalogId]) ||
    (typeof Op3dSetIcons !== 'undefined' && Op3dSetIcons[catalogId]);
  try {
    if (drawer) drawer(p, VW, VD, color, '#ffffff');
    else drawOp3dFallback(p, def || {}, VW, VD, color, '#ffffff');
  } catch (e) {
    // 极少数旧符号异常时退回简单框，保证画布不中断
    try {
      Op3dKit.roundRect(p, -VW / 2, -VD / 2, VW, VD, 2);
      p.fill(); p.stroke();
    } catch (_) {}
  }
  ctx.restore();
}

function drawOp3dFallback(ctx, def, w, d, color, paper){
  const { roundRect, plate, line, circle, arrow, tint } = Op3dKit;
  const { fillWith, body, slab, poly, strokes, frontChevron } = Op3dParts;
  const L = -w / 2, T = -d / 2, R = w / 2, B = d / 2, mn = Math.min(w, d), mx = Math.max(w, d);
  const id = String(def.catalogId || '');
  const cat = String(def.category || '');
  const light = tint(color, '55'), mid = tint(color, '90'), strong = tint(color, 'cc'), pale = tint(color, '26');
  const circ = (x, y, r, fill) => { fillWith(ctx, fill || light, () => circle(ctx, x, y, r, true)); };
  const box = (x, y, bw, bh, fill) => slab(ctx, x, y, bw, bh, fill);
  const inset = (pct, fill) => { const ix = w * pct, iy = d * pct; slab(ctx, L + ix, T + iy, w - ix * 2, d - iy * 2, fill); };

  if (cat === 'Landscaping') {
    if (id.indexOf('tree_') === 0 || id.indexOf('bush') === 0 || id.indexOf('hedge') === 0) {
      const r = mn * (id.indexOf('small') >= 0 ? 0.28 : id.indexOf('large') >= 0 ? 0.46 : 0.38);
      if (id.indexOf('palm') >= 0) {
        for (let i = 0; i < 8; i++) {
          const a = i * Math.PI / 4;
          line(ctx, 0, 0, Math.cos(a) * r, Math.sin(a) * r);
          line(ctx, Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.55, Math.cos(a + 0.5) * r * 0.7, Math.sin(a + 0.5) * r * 0.7);
        }
        circ(0, 0, Math.max(2, r * 0.16), strong);
      } else if (id.indexOf('pine') >= 0 || id.indexOf('cone') >= 0) {
        circularLobes(ctx, r, 6, 0.42, light);
        for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; line(ctx, Math.cos(a) * r * 0.15, Math.sin(a) * r * 0.15, Math.cos(a) * r * 0.9, Math.sin(a) * r * 0.9); }
      } else if (id.indexOf('hedge') >= 0) {
        const n = Math.max(3, Math.round(w / Math.max(6, d * 0.8)));
        slab(ctx, L + 2, T + 2, w - 4, d - 4, light);
        for (let i = 1; i < n; i++) line(ctx, L + w * i / n, T + 2, L + w * i / n, B - 2);
      } else if (id.indexOf('bush') >= 0) {
        circularLobes(ctx, r, 4, 0.58, light);
      } else {
        circularLobes(ctx, r, 5, 0.55, light);
        ctx.beginPath(); ctx.moveTo(-r * 0.35, 0); ctx.lineTo(r * 0.35, 0); ctx.moveTo(0, -r * 0.35); ctx.lineTo(0, r * 0.35); ctx.stroke();
      }
      return;
    }
    if (id.indexOf('flower') >= 0) {
      const n = id.indexOf('bed') >= 0 ? 9 : 5;
      if (id.indexOf('bed') >= 0) { slab(ctx, L + 2, T + 2, w - 4, d - 4, pale); }
      for (let i = 0; i < n; i++) {
        const a = i * Math.PI * 2 / n, r = mn * (id.indexOf('bed') >= 0 ? 0.36 : 0.28);
        circ(Math.cos(a) * r, Math.sin(a) * r, mn * 0.09, light);
      }
      circ(0, 0, mn * 0.09, mid);
      return;
    }
    if (id.indexOf('grass') >= 0) {
      const n = id.indexOf('large') >= 0 ? 16 : 9;
      for (let i = 0; i < n; i++) {
        const a = i * Math.PI * 2 / n, r = mn * (0.25 + 0.12 * Math.abs(Math.sin(i * 1.7)));
        line(ctx, 0, 0, Math.cos(a) * r, Math.sin(a) * r);
      }
      return;
    }
    if (id.indexOf('rock') >= 0 || id.indexOf('stone') >= 0 || id.indexOf('boulder') >= 0) {
      poly(ctx, [L + w * 0.12, T + d * 0.45, L + w * 0.32, T + d * 0.12, L + w * 0.68, T + d * 0.08, R - w * 0.08, T + d * 0.40, R - w * 0.16, B - d * 0.12, L + w * 0.30, B - d * 0.08], light);
      line(ctx, L + w * 0.35, T + d * 0.3, L + w * 0.62, T + d * 0.55);
      return;
    }
    if (id.indexOf('log') >= 0 || id.indexOf('stump') >= 0) {
      if (id.indexOf('stack') >= 0) { for (let i = 0; i < 3; i++) circ(L + w * (0.25 + i * 0.25), 0, mn * 0.18, light); }
      else { circ(0, 0, mn * 0.4, light); circ(0, 0, mn * 0.27, pale); circ(0, 0, mn * 0.14, pale); }
      return;
    }
    if (id.indexOf('mushroom') >= 0) {
      const n = id.indexOf('group') >= 0 ? 3 : 1;
      for (let i = 0; i < n; i++) {
        const ox = (i - (n - 1) / 2) * mn * 0.32, oy = (i % 2) * mn * 0.14;
        fillWith(ctx, light, () => { ctx.beginPath(); ctx.arc(ox, oy, mn * 0.25, Math.PI, 0); ctx.closePath(); ctx.fill(); ctx.stroke(); });
        line(ctx, ox, oy, ox, oy + mn * 0.2);
      }
      return;
    }
    if (id === 'pumpkin') { circ(0, 0, mn * 0.38, light); for (let i = -2; i <= 2; i++) line(ctx, i * mn * 0.1, -mn * 0.3, i * mn * 0.1, mn * 0.3); return; }
    if (id === 'corn') { body(ctx, w, d, 2); line(ctx, 0, T + 3, 0, B - 3); for (let i = 0; i < 4; i++) line(ctx, -w * 0.22, T + d * (0.2 + i * 0.18), w * 0.22, T + d * (0.2 + i * 0.18)); return; }
    // 雕像 / 方尖碑等
    inset(0.2, light); inset(0.34, mid); return;
  }

  if (cat === 'Outdoor Furniture') {
    if (id.indexOf('umbrella') >= 0) { circ(0, 0, mn * 0.46, pale); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; line(ctx, 0, 0, Math.cos(a) * mn * 0.44, Math.sin(a) * mn * 0.44); } line(ctx, 0, 0, 0, -mn * 0.44); return; }
    if (id.indexOf('table') >= 0) { circ(0, 0, mn * 0.40, light); circ(0, 0, mn * 0.27, pale); return; }
    if (id.indexOf('chair') >= 0 || id.indexOf('lounger') >= 0) {
      roundRect(ctx, L + w * 0.12, T + d * 0.08, w * 0.76, d * 0.84, Math.min(w, d) * 0.1); ctx.fill(); ctx.stroke();
      line(ctx, L + w * 0.2, T + d * 0.28, R - w * 0.2, T + d * 0.28);
      if (id.indexOf('lounger') >= 0) line(ctx, L + w * 0.2, T + d * 0.62, R - w * 0.2, T + d * 0.62);
      return;
    }
    if (id.indexOf('bench') >= 0 || id.indexOf('picnic') >= 0) {
      body(ctx, w, d, 1.5); line(ctx, L + 3, T + d * 0.32, R - 3, T + d * 0.32);
      if (id.indexOf('picnic') >= 0) { line(ctx, L + 3, B - d * 0.22, R - 3, B - d * 0.22); line(ctx, L + w * 0.15, T, L + w * 0.15, B); line(ctx, R - w * 0.15, T, R - w * 0.15, B); }
      else line(ctx, L + 3, T + d * 0.58, R - 3, T + d * 0.58);
      return;
    }
    if (id.indexOf('bbq') >= 0) { circ(0, 0, mn * 0.35, light); for (let i = -2; i <= 2; i++) line(ctx, i * mn * 0.12, -mn * 0.2, i * mn * 0.12, mn * 0.2); line(ctx, -mn * 0.5, 0, mn * 0.5, 0); return; }
    if (id === 'fire_pit' || id === 'campfire') { circ(0, 0, mn * 0.35, light); line(ctx, -mn * 0.22, -mn * 0.22, mn * 0.22, mn * 0.22); line(ctx, -mn * 0.22, mn * 0.22, mn * 0.22, -mn * 0.22); circ(0, 0, mn * 0.12, strong); return; }
    if (id === 'tent') { poly(ctx, [0, T + 2, L + w * 0.12, B - 2, R - w * 0.12, B - 2], light); line(ctx, 0, T + 2, 0, B - 2); return; }
    if (id === 'outdoor_sign') { slab(ctx, L + w * 0.15, T + d * 0.18, w * 0.7, d * 0.38, light); line(ctx, 0, T + d * 0.56, 0, B - 2); return; }
    if (id.indexOf('pot') >= 0) { circ(0, 0, mn * 0.42, light); circ(0, 0, mn * 0.3, pale); circ(0, 0, mn * 0.12, light); return; }
    body(ctx, w, d, 1.5); inset(0.18, pale); return;
  }

  if (cat === 'Fencing') {
    if (id === 'fence_corner') { line(ctx, L + 3, T + 3, R - 3, T + 3); line(ctx, L + 3, T + 3, L + 3, B - 3); slab(ctx, L + 1.5, T + 1.5, 5, 5, strong); return; }
    const rail = Math.max(2, d * 0.18);
    slab(ctx, L + 2, T + d * 0.22, w - 4, rail, light);
    slab(ctx, L + 2, B - d * 0.22 - rail, w - 4, rail, light);
    const n = Math.max(2, Math.round(w / Math.max(6, d * 0.45)));
    for (let i = 0; i <= n; i++) { const x = L + 2 + (w - 4) * i / n; line(ctx, x, T + 1, x, B - 1); if (id === 'fence_gate' && i === Math.round(n / 2)) { slab(ctx, x - 1.5, T + 1, 3, d - 2, strong); } }
    return;
  }

  if (cat === 'Pool & Spa') {
    if (id === 'pool_ladder') { line(ctx, -w * 0.16, T + 2, -w * 0.16, B - 2); line(ctx, w * 0.16, T + 2, w * 0.16, B - 2); for (let i = 1; i < 4; i++) line(ctx, -w * 0.2, T + d * i / 4, w * 0.2, T + d * i / 4); return; }
    if (id === 'diving_board') { slab(ctx, L + 2, -d * 0.18, w - 4, d * 0.36, light); line(ctx, R - w * 0.2, -d * 0.3, R - 2, 0); line(ctx, R - w * 0.2, d * 0.3, R - 2, 0); return; }
    if (id === 'pool_lounge') { roundRect(ctx, L + 3, T + d * 0.1, w - 6, d * 0.8, Math.min(w, d) * 0.12); ctx.fill(); ctx.stroke(); line(ctx, L + 5, T + d * 0.3, R - 5, T + d * 0.3); return; }
    if (id === 'hot_tub') { circ(0, 0, mn * 0.44, light); circ(0, 0, mn * 0.31, pale); for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; circ(Math.cos(a) * mn * 0.2, Math.sin(a) * mn * 0.2, mn * 0.035, mid); } return; }
    const isRound = id === 'pool_round';
    if (isRound) { circ(0, 0, mn * 0.44, light); circ(0, 0, mn * 0.33, pale); }
    else if (id === 'pool_lshaped') {
      poly(ctx, [L + 2, T + 2, R - 2, T + 2, R - 2, T + d * 0.45, L + w * 0.48, T + d * 0.45, L + w * 0.48, B - 2, L + 2, B - 2], light);
      slab(ctx, L + w * 0.08, T + d * 0.1, w * 0.4, d * 0.28, pale);
    } else if (id === 'pool_kidney') {
      fillWith(ctx, light, () => { ctx.beginPath(); ctx.ellipse(-w * 0.18, 0, w * 0.7, d * 0.85, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.ellipse(w * 0.2, 0, w * 0.55, d * 0.62, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); });
    } else { roundRect(ctx, L + 2, T + 2, w - 4, d - 4, Math.min(w, d) * 0.12); ctx.fill(); ctx.stroke(); }
    ctx.save(); ctx.strokeStyle = '#ffffff'; for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(L + w * 0.12, i * d * 0.14); ctx.bezierCurveTo(L + w * 0.35, i * d * 0.14 - 3, L + w * 0.55, i * d * 0.14 + 3, R - w * 0.12, i * d * 0.14); ctx.stroke(); } ctx.restore();
    return;
  }

  if (cat === 'Paths & Lawns') {
    if (id.indexOf('lawn') >= 0) { slab(ctx, L + 2, T + 2, w - 4, d - 4, pale); for (let i = 0; i < 12; i++) { const x = L + w * (0.1 + 0.8 * ((i * 37) % 100) / 100), y = T + d * (0.1 + 0.8 * ((i * 61) % 100) / 100); line(ctx, x, y + 2, x - 1.2, y - 1.2); line(ctx, x, y + 2, x + 1.2, y - 1.2); } return; }
    if (id === 'stepping_stones') { for (let i = 0; i < 5; i++) { const t = i / 4, x = L + w * (0.15 + 0.7 * t), y = T + d * (i % 2 ? 0.68 : 0.32); fillWith(ctx, light, () => { ctx.beginPath(); ctx.ellipse(x, y, mn * 0.11, mn * 0.07, t * 1.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }); } return; }
    if (id === 'sandbox') { slab(ctx, L + 2, T + 2, w - 4, d - 4, pale); for (let i = 0; i < 14; i++) circ(L + w * (0.12 + 0.76 * ((i * 29) % 100) / 100), T + d * (0.12 + 0.76 * ((i * 53) % 100) / 100), 0.7, light); return; }
    if (id === 'driveway') { slab(ctx, L + 2, T + 2, w - 4, d - 4, pale); line(ctx, L + w * 0.28, T + 3, L + w * 0.28, B - 3); line(ctx, R - w * 0.28, T + 3, R - w * 0.28, B - 3); return; }
    if (id === 'gravel_area' || id === 'patio_stone') { slab(ctx, L + 2, T + 2, w - 4, d - 4, pale); for (let i = 0; i < 10; i++) { const cx = L + w * (0.12 + 0.76 * ((i * 41) % 100) / 100), cy = T + d * (0.12 + 0.76 * ((i * 67) % 100) / 100); roundRect(ctx, cx - mn * 0.06, cy - mn * 0.045, mn * 0.12, mn * 0.09, 1.2); ctx.fill(); ctx.stroke(); } return; }
    // path_straight / path_wide
    slab(ctx, L + 2, T + d * 0.22, w - 4, d * 0.56, pale);
    if (id === 'path_straight') { for (let i = 0; i < 4; i++) slab(ctx, L + w * (0.1 + i * 0.23), T + d * 0.34, w * 0.12, d * 0.32, light); }
    else { for (let i = 0; i < 5; i++) line(ctx, L + w * (0.12 + i * 0.19), T + d * 0.22, L + w * (0.12 + i * 0.19), B - d * 0.22); }
    return;
  }

  if (cat === 'Outdoor Lighting') {
    if (id.indexOf('string') >= 0) { line(ctx, L + 3, 0, R - 3, 0); for (let i = 0; i < 5; i++) circ(L + w * (0.12 + i * 0.19), d * 0.15, Math.min(3.2, mn * 0.08), mid); return; }
    if (id.indexOf('flood') >= 0 || id.indexOf('spot') >= 0) { slab(ctx, -mn * 0.16, -mn * 0.12, mn * 0.32, mn * 0.24, light); line(ctx, 0, -mn * 0.18, -mn * 0.32, -mn * 0.42); line(ctx, 0, 0, -mn * 0.48, 0); line(ctx, 0, mn * 0.18, -mn * 0.32, mn * 0.42); return; }
    if (id.indexOf('sconce') >= 0 || id.indexOf('bollard') >= 0) { slab(ctx, -mn * 0.14, -mn * 0.22, mn * 0.28, mn * 0.44, light); circ(0, 0, mn * 0.1, mid); return; }
    circ(0, 0, mn * 0.17, light); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; line(ctx, Math.cos(a) * mn * 0.25, Math.sin(a) * mn * 0.25, Math.cos(a) * mn * 0.4, Math.sin(a) * mn * 0.4); }
    return;
  }

  if (cat === 'Garage') {
    if (id === 'car_sedan' || id === 'car_suv') {
      roundRect(ctx, L + w * 0.04, T + d * 0.12, w * 0.92, d * 0.76, Math.min(w, d) * 0.22); ctx.fill(); ctx.stroke();
      line(ctx, L + w * 0.28, T + d * 0.14, L + w * 0.36, T + d * 0.3); line(ctx, L + w * 0.28, B - d * 0.14, L + w * 0.36, B - d * 0.3);
      line(ctx, L + w * 0.66, T + d * 0.14, L + w * 0.66, B - d * 0.14);
      line(ctx, L + w * 0.36, T + d * 0.3, L + w * 0.66, T + d * 0.3); line(ctx, L + w * 0.36, B - d * 0.3, L + w * 0.66, B - d * 0.3);
      return;
    }
    if (id.indexOf('garage_door') >= 0) { body(ctx, w, d, 1); const n = id.indexOf('double') >= 0 ? 8 : 5; for (let i = 1; i < n; i++) line(ctx, L + 2, T + d * i / n, R - 2, T + d * i / n); if (id.indexOf('double') >= 0) line(ctx, 0, T + 2, 0, B - 2); return; }
    if (id === 'workbench' || id === 'tool_cabinet') { body(ctx, w, d, 1.5); line(ctx, L + 3, T + d * 0.25, R - 3, T + d * 0.25); for (let i = 1; i < 4; i++) line(ctx, L + w * i / 4, T + d * 0.35, L + w * i / 4, B - 3); return; }
  }

  if (cat === 'Structures' || cat === 'Garden Structures') {
    if (id === 'shed' || id === 'greenhouse' || id === 'greenhouse_small') { body(ctx, w, d, 1); inset(0.16, pale); if (id.indexOf('greenhouse') >= 0) { line(ctx, 0, T + d * 0.16, 0, B - d * 0.16); line(ctx, L + w * 0.16, 0, R - w * 0.16, 0); } else line(ctx, L + 3, T + d * 0.5, R - 3, T + d * 0.5); return; }
    if (id === 'gazebo' || id === 'fountain' || id === 'bird_bath') { const n = id === 'gazebo' ? 8 : 4; circ(0, 0, mn * 0.44, pale); for (let i = 0; i < n; i++) { const a = i * Math.PI * 2 / n; circ(Math.cos(a) * mn * 0.34, Math.sin(a) * mn * 0.34, mn * 0.07, light); if (id === 'gazebo') line(ctx, 0, 0, Math.cos(a) * mn * 0.42, Math.sin(a) * mn * 0.42); } if (id === 'fountain') circ(0, 0, mn * 0.13, mid); return; }
    if (id === 'pergola' || id === 'trellis' || id === 'arbor') { body(ctx, w, d, 0.5); const n = Math.max(3, Math.round(w / 8)); for (let i = 1; i < n; i++) line(ctx, L + w * i / n, T, L + w * i / n, B); line(ctx, L, 0, R, 0); if (id === 'trellis') { for (let i = 1; i < 4; i++) line(ctx, L + 2, T + d * i / 4, R - 2, T + d * i / 4); } return; }
    if (id === 'rain_barrel' || id === 'compost_bin') { circ(0, 0, mn * 0.42, light); circ(0, 0, mn * 0.28, pale); if (id === 'compost_bin') { line(ctx, -mn * 0.25, 0, mn * 0.25, 0); line(ctx, 0, -mn * 0.25, 0, mn * 0.25); } return; }
    if (id === 'mailbox') { slab(ctx, -mn * 0.12, -mn * 0.3, mn * 0.24, mn * 0.6, light); line(ctx, 0, mn * 0.3, 0, mn * 0.5); return; }
    if (id === 'statue') { circ(0, 0, mn * 0.22, light); slab(ctx, -mn * 0.34, mn * 0.26, mn * 0.68, mn * 0.14, mid); return; }
    body(ctx, w, d, 1.5); line(ctx, L + 2, T + 2, R - 2, B - 2); line(ctx, R - 2, T + 2, L + 2, B - 2); return;
  }

  if (cat === 'Material Handling' || cat === 'Racks & Displays' || cat === 'Counters & Kiosks') {
    body(ctx, w, d, 1.5); inset(0.15, pale);
    if (id.indexOf('conveyor') >= 0) { for (let i = 1; i < 6; i++) line(ctx, L + w * i / 6, T + 3, L + w * i / 6, B - 3); arrow(ctx, L + w * 0.2, 0, R - w * 0.2, 0, Math.min(5, d * 0.18)); }
    else { line(ctx, L + 3, 0, R - 3, 0); line(ctx, 0, T + 3, 0, B - 3); }
    return;
  }

  if (def.set === 'commercial' || cat === 'Food Equipment' || cat === 'Machine Tools' || cat === 'Tool Tables' || cat === 'Office Equipment') {
    if (id === 'six_burner_range') {
      body(ctx, w, d, 1); const r = Math.min(w, d) * 0.115;
      for (let r0 = 0; r0 < 2; r0++) for (let c0 = 0; c0 < 3; c0++) circ(L + w * (0.22 + c0 * 0.28), T + d * (0.28 + r0 * 0.3), r, pale);
      line(ctx, L + 2, B - d * 0.15, R - 2, B - d * 0.15);
      for (let i = 0; i < 4; i++) circ(L + w * (0.25 + i * 0.17), B - d * 0.08, Math.min(1.4, d * 0.035), mid);
      return;
    }
    if (id === 'three_bay_sink') {
      body(ctx, w, d, 1);
      for (let i = 0; i < 3; i++) { roundRect(ctx, L + w * (0.06 + i * 0.3), T + d * 0.18, w * 0.26, d * 0.56, 2); ctx.fill(); ctx.stroke(); }
      circ(0, T + d * 0.12, Math.min(2.2, d * 0.06), strong);
      return;
    }
    if (id === 'deck_oven') { body(ctx, w, d, 1); inset(0.2, pale); line(ctx, L + w * 0.26, T + d * 0.2, R - w * 0.26, T + d * 0.2); circ(L + w * 0.18, T + d * 0.15, Math.min(1.6, d * 0.04), mid); circ(R - w * 0.18, T + d * 0.15, Math.min(1.6, d * 0.04), mid); return; }
    if (id === 'espresso_machine') { body(ctx, w, d, 1); line(ctx, L + 2, T + d * 0.22, R - 2, T + d * 0.22); for (let i = 0; i < 3; i++) circ(L + w * (0.26 + i * 0.24), T + d * 0.42, Math.min(2.4, mn * 0.08), pale); line(ctx, L + w * 0.15, B - d * 0.15, R - w * 0.2, B - d * 0.15); return; }
    if (id === 'stainless_prep_table') { body(ctx, w, d, 1); inset(0.12, pale); line(ctx, L + 3, T + d * 0.72, R - 3, T + d * 0.72); for (let i = 0; i < 2; i++) circ(L + w * (0.22 + i * 0.56), T + d * 0.72, Math.min(1.3, d * 0.035), strong); return; }
    if (id === 'cnc_mill') { body(ctx, w, d, 1); inset(0.16, pale); circ(0, 0, Math.min(w, d) * 0.17, mid); line(ctx, L + w * 0.25, 0, R - w * 0.25, 0); line(ctx, 0, T + d * 0.25, 0, B - d * 0.25); return; }
    if (id === 'metal_lathe') { body(ctx, w, d, 1); slab(ctx, L + w * 0.05, T + d * 0.18, w * 0.22, d * 0.64, mid); circ(L + w * 0.32, 0, d * 0.17, pale); line(ctx, L + w * 0.42, 0, R - w * 0.16, 0); slab(ctx, R - w * 0.16, T + d * 0.28, w * 0.1, d * 0.44, mid); return; }
    if (id === 'drill_press') { body(ctx, w, d, 1); circ(L + w * 0.32, 0, d * 0.22, pale); circ(L + w * 0.32, 0, d * 0.09, mid); slab(ctx, L + w * 0.55, -d * 0.3, w * 0.28, d * 0.6, pale); line(ctx, L + w * 0.2, 0, L + w * 0.55, 0); return; }
    if (id === 'table_saw') { body(ctx, w, d, 1); circ(0, 0, Math.min(w, d) * 0.2, pale); line(ctx, L + w * 0.1, -d * 0.28, R - w * 0.1, -d * 0.28); line(ctx, -w * 0.12, -d * 0.18, w * 0.12, -d * 0.18); return; }
    if (id === 'tool_table_drawers') { body(ctx, w, d, 1); inset(0.1, pale); for (let i = 1; i < 4; i++) line(ctx, L + w * 0.1, T + d * 0.1 + d * 0.8 * i / 4, R - w * 0.1, T + d * 0.1 + d * 0.8 * i / 4); for (let i = 0; i < 4; i++) line(ctx, -w * 0.08, T + d * (0.2 + i * 0.2), w * 0.08, T + d * (0.2 + i * 0.2)); return; }
    if (id === 'tool_table_side_cabinet') { body(ctx, w, d, 1); line(ctx, -w * 0.12, T, -w * 0.12, B); inset(0.1, pale); for (let i = 1; i < 3; i++) line(ctx, L + w * 0.1, T + d * 0.1 + d * 0.8 * i / 3, -w * 0.12, T + d * 0.1 + d * 0.8 * i / 3); line(ctx, w * 0.24, T + d * 0.15, w * 0.24, B - d * 0.15); return; }
    if (id === 'photocopier') { body(ctx, w, d, 1); inset(0.12, pale); slab(ctx, L + w * 0.18, T + d * 0.1, w * 0.64, d * 0.22, mid); for (let i = 0; i < 3; i++) circ(L + w * (0.22 + i * 0.13), B - d * 0.2, Math.min(1.5, d * 0.045), strong); line(ctx, L + w * 0.55, B - d * 0.12, R - w * 0.1, B - d * 0.12); return; }
    if (id === 'wide_format_plotter') { body(ctx, w, d, 1); slab(ctx, L + w * 0.05, T + d * 0.18, w * 0.9, d * 0.3, mid); line(ctx, L + w * 0.1, B - d * 0.2, R - w * 0.1, B - d * 0.2); line(ctx, L + w * 0.2, T + d * 0.55, L + w * 0.2, B - d * 0.12); line(ctx, R - w * 0.2, T + d * 0.55, R - w * 0.2, B - d * 0.12); return; }
    if (id === 'waiting_seats') { body(ctx, w, d, 1.5); for (let i = 0; i < 3; i++) { roundRect(ctx, L + w * (0.07 + i * 0.29), T + d * 0.24, w * 0.22, d * 0.54, 2); ctx.fill(); ctx.stroke(); } line(ctx, L + 3, T + d * 0.15, R - 3, T + d * 0.15); return; }
    body(ctx, w, d, 1); inset(0.16, pale); line(ctx, 0, T + d * 0.16, 0, B - d * 0.16); circ(0, 0, Math.min(w, d) * 0.1, mid); return;
  }

  if (def.set === 'scientific' || cat === 'Benches & Tables' || cat === 'Lab Furnishings' || cat === 'Optics' || cat === 'Instruments' || cat === 'Test Equipment' || cat === 'Astronomy') {
    if (cat === 'Benches & Tables') {
      body(ctx, w, d, 1.5);
      if (id === 'optical_table') { for (let r0 = 0; r0 < 3; r0++) for (let c0 = 0; c0 < 4; c0++) circ(L + w * (0.2 + c0 * 0.2), T + d * (0.28 + r0 * 0.22), Math.min(1.1, mn * 0.028), 'transparent'); return; }
      if (id === 'granite_surface_plate') { inset(0.1, light); for (let i = 0; i < 4; i++) circ(L + w * (0.2 + (i % 2) * 0.6), T + d * (0.3 + Math.floor(i / 2) * 0.4), Math.min(1.2, mn * 0.04), strong); return; }
      if (id === 'vibration_table') { inset(0.14, pale); for (let i = 0; i < 4; i++) circ(L + w * (0.12 + (i % 2) * 0.76), T + d * (0.16 + Math.floor(i / 2) * 0.68), Math.min(2, mn * 0.07), mid); return; }
      if (id.indexOf('bench') >= 0 || id === 'lab_bench') { slab(ctx, L + w * 0.06, T + d * 0.08, w * 0.88, d * 0.2, mid); line(ctx, L + w * 0.06, T + d * 0.52, R - w * 0.06, T + d * 0.52); if (id.indexOf('shelves') >= 0) line(ctx, L + w * 0.06, T + d * 0.76, R - w * 0.06, T + d * 0.76); if (id.indexOf('electronics') >= 0) inset(0.22, pale); return; }
      inset(0.15, pale); return;
    }
    if (id === 'lab_trolley') { body(ctx, w, d, 1.5); line(ctx, L + w * 0.18, T + d * 0.16, R - w * 0.18, T + d * 0.16); for (let i = 0; i < 4; i++) circ(L + w * (i % 2 ? 0.76 : 0.24), T + d * (i < 2 ? 0.2 : 0.8), Math.min(2, mn * 0.07), strong); return; }
    if (id === 'lab_stool') { circ(0, 0, mn * 0.32, light); circ(0, 0, mn * 0.16, pale); return; }
    if (id === 'dry_storage_cabinet') { body(ctx, w, d, 1); line(ctx, 0, T + 2, 0, B - 2); for (let i = 0; i < 3; i++) { line(ctx, L + w * 0.12, T + d * (0.25 + i * 0.18), -w * 0.08, T + d * (0.25 + i * 0.18)); line(ctx, w * 0.08, T + d * (0.25 + i * 0.18), R - w * 0.12, T + d * (0.25 + i * 0.18)); } return; }
    if (id === 'lab_sink') { body(ctx, w, d, 1.2); roundRect(ctx, L + w * 0.15, T + d * 0.26, w * 0.7, d * 0.58, 3); ctx.fill(); ctx.stroke(); circ(0, T + d * 0.16, Math.min(2.2, d * 0.07), strong); return; }
    if (id === 'instrument_rack') { body(ctx, w, d, 1); for (let i = 1; i < 4; i++) line(ctx, L + 2, T + d * i / 4, R - 2, T + d * i / 4); return; }
    if (id === 'control_console') { body(ctx, w, d, 1); inset(0.12, pale); for (let i = 0; i < 3; i++) slab(ctx, L + w * (0.12 + i * 0.26), T + d * 0.16, w * 0.2, d * 0.28, mid); for (let i = 0; i < 4; i++) circ(L + w * (0.16 + i * 0.22), T + d * 0.65, Math.min(2, mn * 0.06), strong); return; }
    if (id === 'microscope') { body(ctx, w, d, 2); slab(ctx, L + w * 0.18, T + d * 0.25, w * 0.64, d * 0.2, mid); line(ctx, w * 0.1, T + d * 0.45, w * 0.1, B - d * 0.2); circ(w * 0.22, B - d * 0.26, Math.min(3, mn * 0.14), pale); circ(-w * 0.16, T + d * 0.28, Math.min(2.2, mn * 0.1), strong); return; }
    if (id === 'optical_rail') { body(ctx, w, d, 0.8); slab(ctx, L + w * 0.1, -d * 0.12, w * 0.8, d * 0.24, pale); for (let i = 0; i < 6; i++) { const x = L + w * (0.15 + i * 0.14); line(ctx, x, -d * 0.12, x, d * 0.12); } slab(ctx, L + w * 0.2, -d * 0.28, w * 0.1, d * 0.56, mid); slab(ctx, R - w * 0.3, -d * 0.28, w * 0.1, d * 0.56, mid); return; }
    if (id === 'laser_head') { body(ctx, w, d, 1.5); inset(0.2, light); circ(0, 0, Math.min(w, d) * 0.1, strong); line(ctx, 0, 0, R - 4, 0); line(ctx, -w * 0.2, -d * 0.2, w * 0.2, -d * 0.2); return; }
    if (id === 'optical_screen') { body(ctx, w, d, 1); inset(0.12, pale); line(ctx, 0, T + d * 0.12, 0, B - d * 0.12); line(ctx, L + w * 0.12, 0, R - w * 0.12, 0); circ(0, 0, Math.min(w, d) * 0.14, mid); return; }
    if (id === 'spectrometer') { body(ctx, w, d, 1.2); inset(0.16, pale); circ(0, 0, Math.min(w, d) * 0.2, light); circ(0, 0, Math.min(w, d) * 0.09, strong); return; }
    if (id === 'oscilloscope') { body(ctx, w, d, 1.5); slab(ctx, L + w * 0.16, T + d * 0.18, w * 0.5, d * 0.5, pale); line(ctx, L + w * 0.18, 0, L + w * 0.64, 0); for (let i = 0; i < 3; i++) circ(R - w * 0.18, T + d * (0.24 + i * 0.24), Math.min(1.8, mn * 0.05), strong); return; }
    if (id === 'bench_power_supply') { body(ctx, w, d, 1.5); slab(ctx, L + w * 0.12, T + d * 0.18, w * 0.42, d * 0.34, pale); for (let i = 0; i < 2; i++) { circ(R - w * 0.26, T + d * (0.3 + i * 0.38), Math.min(2.2, mn * 0.09), light); } line(ctx, L + w * 0.14, B - d * 0.18, R - w * 0.4, B - d * 0.18); return; }
    if (id === 'soldering_station') { body(ctx, w, d, 1.5); circ(L + w * 0.24, 0, Math.min(w, d) * 0.18, pale); line(ctx, L + w * 0.1, 0, R - w * 0.12, -d * 0.2); line(ctx, L + w * 0.1, 0, R - w * 0.05, -d * 0.3); circ(R - w * 0.2, d * 0.22, Math.min(2.2, mn * 0.07), strong); return; }
    if (id === 'probe_station') { body(ctx, w, d, 1.5); circ(0, 0, Math.min(w, d) * 0.26, pale); line(ctx, -w * 0.24, -d * 0.32, -w * 0.14, -d * 0.14); line(ctx, w * 0.24, -d * 0.32, w * 0.14, -d * 0.14); line(ctx, 0, -d * 0.32, 0, -d * 0.22); return; }
    if (id === 'precision_balance') { body(ctx, w, d, 1.2); inset(0.1, pale); circ(0, 0, Math.min(w, d) * 0.25, light); circ(0, 0, Math.min(w, d) * 0.12, strong); return; }
    if (id === 'tensile_test_frame') { body(ctx, w, d, 1); slab(ctx, L + w * 0.2, T + d * 0.18, w * 0.12, d * 0.64, mid); slab(ctx, R - w * 0.32, T + d * 0.18, w * 0.12, d * 0.64, mid); slab(ctx, L + w * 0.2, T + d * 0.42, w * 0.6, d * 0.14, mid); circ(0, 0, Math.min(w, d) * 0.08, light); return; }
    if (id === 'environmental_test_chamber') { body(ctx, w, d, 1.2); inset(0.1, pale); slab(ctx, L + w * 0.16, T + d * 0.2, w * 0.46, d * 0.42, light); circ(R - w * 0.16, B * 0.25, Math.min(2, mn * 0.07), strong); return; }
    if (id === 'hardness_tester') { body(ctx, w, d, 1.2); slab(ctx, L + w * 0.15, T + d * 0.3, w * 0.26, d * 0.4, mid); line(ctx, L + w * 0.41, 0, w * 0.12, 0); circ(w * 0.15, 0, Math.min(2.2, mn * 0.08), strong); return; }
    if (id === 'radio_telescope_dish') { circ(0, 0, mn * 0.44, light); circ(0, 0, mn * 0.26, pale); line(ctx, 0, 0, -mn * 0.25, -mn * 0.25); line(ctx, -mn * 0.25, -mn * 0.25, -mn * 0.1, -mn * 0.38); line(ctx, -mn * 0.25, -mn * 0.25, -mn * 0.38, -mn * 0.1); circ(-mn * 0.25, -mn * 0.25, Math.min(2.4, mn * 0.07), strong); return; }
    if (id.indexOf('telescope') >= 0) { body(ctx, w, d, 1.2); slab(ctx, L + w * 0.18, -d * 0.12, w * 0.64, d * 0.24, light); circ(R - w * 0.16, 0, Math.min(3, mn * 0.1), mid); line(ctx, 0, 0, -d * 0.22, B - d * 0.2); line(ctx, 0, 0, d * 0.22, B - d * 0.2); return; }
    if (id === 'telescope_pier') { body(ctx, w, d, 1.2); circ(0, 0, mn * 0.28, light); circ(0, 0, mn * 0.12, strong); return; }
    if (id === 'all_sky_camera') { body(ctx, w, d, 1.2); circ(0, 0, mn * 0.34, pale); circ(0, 0, mn * 0.12, strong); return; }
    body(ctx, w, d, 1.5); circ(0, 0, mn * 0.18, pale); return;
  }

  // 通用兜底
  body(ctx, w, d, 2); inset(0.2, pale);
}
function circularLobes(ctx, r, n, spread, fill){
  const { circle } = Op3dKit;
  const pts = [];
  for (let i = 0; i < n; i++) { const a = i * Math.PI * 2 / n; pts.push([Math.cos(a) * r * spread, Math.sin(a) * r * spread, r * 0.62]); }
  pts.push([0, 0, r * 0.68]);
  for (const [x, y, rr] of pts) {
    ctx.beginPath(); ctx.arc(x, y, rr, 0, Math.PI * 2);
    ctx.fillStyle = fill || 'rgba(120,150,130,.35)'; ctx.fill(); ctx.stroke();
  }
}
