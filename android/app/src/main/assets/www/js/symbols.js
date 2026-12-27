'use strict';

/* ======================================================================
 *  火场绘图 · 内置组件库（家具 / 交通工具 / 消防器材 / 基本图形）
 *  以及自定义拼接组件
 * ====================================================================== */

const _symFillPatterns = {};
function symbolFillStyle(ctx, o){
  if (!o || !o.fillMode || o.fillMode === 'default') return null;
  if (o.fillMode === 'none') return 'rgba(0,0,0,0)';
  const color = o.fillColor || '#dbeafe';
  if (o.fillMode === 'solid') return color;
  const key = o.fillMode + '|' + color;
  let pc = _symFillPatterns[key];
  if (!pc) {
    pc = document.createElement('canvas'); pc.width = 24; pc.height = 24;
    const g = pc.getContext('2d');
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, 24, 24);
    g.strokeStyle = color; g.fillStyle = color; g.lineWidth = 1.6; g.lineCap = 'butt';
    const mode = o.fillMode;
    if (mode === 'diag') {
      for (let k = -24; k <= 48; k += 12) { g.beginPath(); g.moveTo(k, 24); g.lineTo(k + 24, 0); g.stroke(); }
    } else if (mode === 'diag2') {
      for (let k = -24; k <= 48; k += 12) { g.beginPath(); g.moveTo(k, 24); g.lineTo(k + 24, 0); g.stroke(); }
      for (let k = -24; k <= 48; k += 12) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k + 24, 24); g.stroke(); }
    } else if (mode === 'grid') {
      for (let k = 0; k <= 24; k += 12) {
        g.beginPath(); g.moveTo(k, 0); g.lineTo(k, 24); g.stroke();
        g.beginPath(); g.moveTo(0, k); g.lineTo(24, k); g.stroke();
      }
    } else if (mode === 'dots') {
      g.beginPath(); g.arc(6, 6, 1.7, 0, 6.3); g.fill();
      g.beginPath(); g.arc(18, 18, 1.7, 0, 6.3); g.fill();
    } else if (mode === 'horiz') {
      for (let k = 6; k <= 18; k += 12) { g.beginPath(); g.moveTo(0, k); g.lineTo(24, k); g.stroke(); }
    } else if (mode === 'vert') {
      for (let k = 6; k <= 18; k += 12) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k, 24); g.stroke(); }
    } else {
      for (let k = -24; k <= 48; k += 12) { g.beginPath(); g.moveTo(k, 24); g.lineTo(k + 24, 0); g.stroke(); }
    }
    _symFillPatterns[key] = pc;
  }
  let pat = ctx.createPattern(pc, 'repeat');
  try { if (pat && pat.setTransform && typeof DOMMatrix !== 'undefined') pat.setTransform(new DOMMatrix([0.25, 0, 0, 0.25, 0, 0])); } catch (e) {}
  return pat || color;
}
function symStyle(ctx, o){
  ctx.strokeStyle = (o && o.color) || '#111111';
  const uf = (typeof symbolFillStyle === 'function') ? symbolFillStyle(ctx, o) : null;
  ctx.fillStyle = uf || '#ffffff';
  ctx.lineWidth = (o && o.sw) || 0.32;
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
}
function symRR(ctx, x, y, w, h, r){
  r = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
  ctx.beginPath(); ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function symLine(ctx, x1, y1, x2, y2){ ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }
function symCircle(ctx, x, y, r){ ctx.beginPath(); ctx.arc(x, y, Math.max(0.01, r), 0, Math.PI * 2); }
function symEllipse(ctx, x, y, rx, ry){ ctx.beginPath(); ctx.ellipse(x, y, Math.max(0.01, rx), Math.max(0.01, ry), 0, 0, Math.PI * 2); }
function symFitText(ctx, text, cx, cy, maxW, px, color, bold){
  const t = String(text == null ? '' : text).trim();
  if (!t) return;
  let size = Math.max(0.8, px);
  ctx.save();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = color || '#1f2a37';
  const mk = s => (bold ? '700 ' : '600 ') + s + 'px "Microsoft YaHei","SimHei","PingFang SC",sans-serif';
  ctx.font = mk(size);
  while (size > 0.8 && ctx.measureText(t).width > maxW) { size *= 0.9; ctx.font = mk(size); }
  if (ctx._symFlipH) {
    ctx.save(); ctx.translate(cx, cy); ctx.scale(-1, 1);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(t, 0, 0);
    ctx.restore();
  } else {
    ctx.fillText(t, cx, cy);
  }
  ctx.restore();
}
function symPlaque(ctx, w, h, o, fallback, fill, accent){
  const x = -w / 2, y = -h / 2, sw = (o && o.sw) || 0.32;
  ctx.save();
  ctx.fillStyle = fill || '#ffffff'; ctx.strokeStyle = '#1f2a37'; ctx.lineWidth = sw;
  symRR(ctx, x, y, w, h, Math.min(w, h) * 0.16); ctx.fill(); ctx.stroke();
  ctx.fillStyle = accent || '#e5484d'; ctx.fillRect(x, y, Math.max(w * 0.035, 0.7), h);
  symFitText(ctx, (o && o.label) || fallback || '', w * 0.02, 0, w * 0.86, h * 0.44, '#1f2a37', true);
  ctx.restore();
}

const SYMBOL_GROUPS = [
  { name: '家具家居', items: [
    { id: 'bed_double', name: '双人床', realW: 2.0, realH: 1.5, draw(ctx, w, h, o){
      symStyle(ctx, o); const x = -w / 2, y = -h / 2;
      symRR(ctx, x, y, w, h, 0.7); ctx.fill(); ctx.stroke();
      const pw = w * 0.33, ph = h * 0.17, gap = w * 0.06;
      symRR(ctx, x + w / 2 - gap / 2 - pw, y + h * 0.07, pw, ph, 0.5); ctx.fill(); ctx.stroke();
      symRR(ctx, x + w / 2 + gap / 2, y + h * 0.07, pw, ph, 0.5); ctx.fill(); ctx.stroke();
      symLine(ctx, x, y + h * 0.38, x + w, y + h * 0.38);
    } },
    { id: 'bed_single', name: '单人床', realW: 2.0, realH: 1.0, draw(ctx, w, h, o){
      symStyle(ctx, o); const x = -w / 2, y = -h / 2;
      symRR(ctx, x, y, w, h, 0.55); ctx.fill(); ctx.stroke();
      symRR(ctx, x + w * 0.07, y + h * 0.22, w * 0.22, h * 0.56, 0.45); ctx.fill(); ctx.stroke();
      symLine(ctx, x + w * 0.38, y, x + w * 0.38, y + h);
    } },
    { id: 'wardrobe', name: '衣柜', realW: 1.8, realH: 0.6, draw(ctx, w, h, o){
      symStyle(ctx, o); const x = -w / 2, y = -h / 2;
      symRR(ctx, x, y, w, h, 0.22); ctx.fill(); ctx.stroke();
      symLine(ctx, 0, y, 0, y + h);
      ctx.lineWidth = ((o && o.sw) || 0.32) * 1.5;
      symLine(ctx, -w * 0.03, y + h * 0.34, -w * 0.03, y + h * 0.66);
      symLine(ctx, w * 0.03, y + h * 0.34, w * 0.03, y + h * 0.66);
    } },
    { id: 'table', name: '桌子', realW: 1.4, realH: 0.8, draw(ctx, w, h, o){
      symStyle(ctx, o); const x = -w / 2, y = -h / 2;
      symRR(ctx, x, y, w, h, 0.35); ctx.fill(); ctx.stroke();
      symRR(ctx, x + w * 0.08, y + h * 0.12, w * 0.84, h * 0.76, 0.15); ctx.stroke();
    } },
    { id: 'table_round', name: '圆桌', realW: 1.2, realH: 1.2, draw(ctx, w, h, o){
      symStyle(ctx, o); const r = Math.min(w, h) * 0.46;
      symCircle(ctx, 0, 0, r); ctx.fill(); ctx.stroke();
      symCircle(ctx, 0, 0, r * 0.70); ctx.stroke();
    } },
    { id: 'chair', name: '椅子', realW: 0.45, realH: 0.45, draw(ctx, w, h, o){
      symStyle(ctx, o); const x = -w / 2, y = -h / 2;
      symRR(ctx, x + w * 0.08, y + h * 0.04, w * 0.84, h * 0.88, 0.42); ctx.fill(); ctx.stroke();
      symLine(ctx, x + w * 0.08, y + h * 0.30, x + w * 0.92, y + h * 0.30);
    } },
    { id: 'sofa', name: '沙发', realW: 2.0, realH: 0.85, draw(ctx, w, h, o){
      symStyle(ctx, o); const x = -w / 2, y = -h / 2;
      symRR(ctx, x, y, w, h, h * 0.14); ctx.fill(); ctx.stroke();
      const arm = w * 0.09, back = h * 0.30;
      symLine(ctx, x + arm, y + back, x + w - arm, y + back);
      symLine(ctx, x + arm, y + back, x + arm, y + h);
      symLine(ctx, x + w - arm, y + back, x + w - arm, y + h);
      symLine(ctx, x + w / 2, y + back, x + w / 2, y + h);
    } },
    { id: 'fridge', name: '冰箱', realW: 0.7, realH: 0.7, draw(ctx, w, h, o){
      symStyle(ctx, o); const x = -w / 2, y = -h / 2;
      symRR(ctx, x, y, w, h, h * 0.08); ctx.fill(); ctx.stroke();
      symRR(ctx, x + w * 0.09, y + h * 0.10, w * 0.82, h * 0.80, 0.3); ctx.stroke();
      symLine(ctx, x + w * 0.09, y + h * 0.38, x + w * 0.91, y + h * 0.38);
      ctx.lineWidth = ((o && o.sw) || 0.32) * 1.4;
      symLine(ctx, x + w * 0.80, y + h * 0.44, x + w * 0.80, y + h * 0.56);
      symLine(ctx, x + w * 0.80, y + h * 0.64, x + w * 0.80, y + h * 0.78);
    } },
    { id: 'washing', name: '洗衣机', realW: 0.6, realH: 0.6, draw(ctx, w, h, o){
      symStyle(ctx, o); const x = -w / 2, y = -h / 2, m = Math.min(w, h);
      symRR(ctx, x, y, w, h, m * 0.08); ctx.fill(); ctx.stroke();
      symCircle(ctx, 0, y + h * 0.58, m * 0.28); ctx.stroke();
      symCircle(ctx, 0, y + h * 0.58, m * 0.16); ctx.stroke();
      ctx.fillStyle = '#111111'; symCircle(ctx, x + w * 0.82, y + h * 0.14, m * 0.035); ctx.fill();
      ctx.fillStyle = '#ffffff';
    } },
    { id: 'tv', name: '电视', realW: 1.3, realH: 0.35, draw(ctx, w, h, o){
      symStyle(ctx, o); const x = -w / 2, y = -h / 2;
      symRR(ctx, x, y, w, h, h * 0.20); ctx.fill(); ctx.stroke();
      symLine(ctx, x + w * 0.05, y + h * 0.72, x + w * 0.95, y + h * 0.72);
    } },
    { id: 'stove', name: '灶台', realW: 0.75, realH: 0.45, draw(ctx, w, h, o){
      symStyle(ctx, o); const x = -w / 2, y = -h / 2, r = Math.min(w, h) * 0.20;
      symRR(ctx, x, y, w, h, 0.35); ctx.fill(); ctx.stroke();
      symCircle(ctx, x + w * 0.28, y + h * 0.5, r); ctx.stroke();
      symCircle(ctx, x + w * 0.72, y + h * 0.5, r); ctx.stroke();
      ctx.fillStyle = '#111111';
      symCircle(ctx, x + w * 0.28, y + h * 0.5, r * 0.30); ctx.fill();
      symCircle(ctx, x + w * 0.72, y + h * 0.5, r * 0.30); ctx.fill();
      ctx.fillStyle = '#ffffff';
    } },
    { id: 'sink', name: '洗手池', realW: 0.6, realH: 0.45, draw(ctx, w, h, o){
      symStyle(ctx, o); const x = -w / 2, y = -h / 2;
      symRR(ctx, x, y, w, h, 0.45); ctx.fill(); ctx.stroke();
      symEllipse(ctx, 0, y + h * 0.56, w * 0.32, h * 0.26); ctx.stroke();
      symCircle(ctx, 0, y + h * 0.18, Math.min(w, h) * 0.055); ctx.fill(); ctx.stroke();
      symLine(ctx, 0, y + h * 0.18, 0, y + h * 0.34);
    } },
    { id: 'toilet', name: '马桶', realW: 0.40, realH: 0.68, draw(ctx, w, h, o){
      symStyle(ctx, o); const x = -w / 2, y = -h / 2;
      symRR(ctx, x + w * 0.08, y, w * 0.84, h * 0.26, 0.35); ctx.fill(); ctx.stroke();
      symEllipse(ctx, 0, y + h * 0.64, w * 0.40, h * 0.30); ctx.fill(); ctx.stroke();
      symEllipse(ctx, 0, y + h * 0.64, w * 0.24, h * 0.19); ctx.stroke();
    } },
    { id: 'desk', name: '书桌', realW: 1.2, realH: 0.6, draw(ctx, w, h, o){
      symStyle(ctx, o); const x = -w / 2, y = -h / 2;
      symRR(ctx, x, y, w, h, 0.3); ctx.fill(); ctx.stroke();
      symLine(ctx, x, y + h * 0.24, x + w, y + h * 0.24);
      symLine(ctx, x + w * 0.70, y + h * 0.24, x + w * 0.70, y + h);
    } },
    { id: 'cabinet', name: '柜子', realW: 0.9, realH: 0.45, draw(ctx, w, h, o){
      symStyle(ctx, o); const x = -w / 2, y = -h / 2;
      symRR(ctx, x, y, w, h, 0.22); ctx.fill(); ctx.stroke();
      symLine(ctx, 0, y, 0, y + h);
      ctx.lineWidth = ((o && o.sw) || 0.32) * 1.4;
      symLine(ctx, -w * 0.04, y + h * 0.38, -w * 0.04, y + h * 0.62);
      symLine(ctx, w * 0.04, y + h * 0.38, w * 0.04, y + h * 0.62);
    } }
  ] },
  { name: '交通工具', items: [
    { id: 'ebike', name: '电动自行车', realW: 1.8, realH: 0.7, draw(ctx, w, h, o){
      symStyle(ctx, o); const x = -w / 2, y = -h / 2;
      symRR(ctx, x + w * 0.02, y + h * 0.26, w * 0.24, h * 0.48, h * 0.18); ctx.fill(); ctx.stroke();
      symRR(ctx, x + w * 0.72, y + h * 0.26, w * 0.24, h * 0.48, h * 0.18); ctx.fill(); ctx.stroke();
      symRR(ctx, x + w * 0.21, y + h * 0.33, w * 0.46, h * 0.34, h * 0.11); ctx.fill(); ctx.stroke();
      symRR(ctx, x + w * 0.11, y + h * 0.38, w * 0.20, h * 0.24, h * 0.10); ctx.fill(); ctx.stroke();
      ctx.lineWidth = ((o && o.sw) || 0.32) * 1.8;
      symLine(ctx, x + w * 0.66, y + h * 0.10, x + w * 0.66, y + h * 0.90);
      ctx.lineWidth = ((o && o.sw) || 0.32);
      symRR(ctx, x + w * 0.75, y + h * 0.36, w * 0.17, h * 0.28, 0.3); ctx.stroke();
    } },
    { id: 'bike', name: '自行车', realW: 1.7, realH: 0.5, draw(ctx, w, h, o){
      symStyle(ctx, o); const x = -w / 2, y = -h / 2;
      symRR(ctx, x + w * 0.02, y + h * 0.32, w * 0.25, h * 0.36, h * 0.15); ctx.fill(); ctx.stroke();
      symRR(ctx, x + w * 0.73, y + h * 0.32, w * 0.25, h * 0.36, h * 0.15); ctx.fill(); ctx.stroke();
      symLine(ctx, x + w * 0.24, y + h * 0.50, x + w * 0.74, y + h * 0.50);
      symLine(ctx, x + w * 0.34, y + h * 0.36, x + w * 0.64, y + h * 0.64);
      symLine(ctx, x + w * 0.34, y + h * 0.64, x + w * 0.64, y + h * 0.36);
      ctx.lineWidth = ((o && o.sw) || 0.32) * 1.8;
      symLine(ctx, x + w * 0.68, y + h * 0.12, x + w * 0.68, y + h * 0.88);
      ctx.lineWidth = ((o && o.sw) || 0.32);
      symRR(ctx, x + w * 0.21, y + h * 0.40, w * 0.14, h * 0.20, h * 0.08); ctx.fill(); ctx.stroke();
    } },
    { id: 'motorcycle', name: '摩托车', realW: 2.1, realH: 0.8, draw(ctx, w, h, o){
      symStyle(ctx, o); const x = -w / 2, y = -h / 2;
      symRR(ctx, x + w * 0.01, y + h * 0.20, w * 0.26, h * 0.60, h * 0.20); ctx.fill(); ctx.stroke();
      symRR(ctx, x + w * 0.72, y + h * 0.20, w * 0.26, h * 0.60, h * 0.20); ctx.fill(); ctx.stroke();
      symRR(ctx, x + w * 0.22, y + h * 0.18, w * 0.50, h * 0.64, h * 0.24); ctx.fill(); ctx.stroke();
      symRR(ctx, x + w * 0.14, y + h * 0.34, w * 0.32, h * 0.32, h * 0.12); ctx.fill(); ctx.stroke();
      ctx.lineWidth = ((o && o.sw) || 0.32) * 1.8;
      symLine(ctx, x + w * 0.66, y + h * 0.08, x + w * 0.66, y + h * 0.92);
      ctx.lineWidth = ((o && o.sw) || 0.32);
      symLine(ctx, x + w * 0.58, y + h * 0.08, x + w * 0.58, y + h * 0.20);
      symLine(ctx, x + w * 0.58, y + h * 0.92, x + w * 0.58, y + h * 0.80);
    } },
    { id: 'car', name: '汽车', realW: 4.6, realH: 1.9, draw(ctx, w, h, o){
      symStyle(ctx, o); const x = -w / 2, y = -h / 2;
      symRR(ctx, x, y, w, h, h * 0.24); ctx.fill(); ctx.stroke();
      // 前挡风玻璃
      symLine(ctx, x + w * 0.57, y + h * 0.08, x + w * 0.64, y + h * 0.15);
      symLine(ctx, x + w * 0.64, y + h * 0.15, x + w * 0.64, y + h * 0.85);
      symLine(ctx, x + w * 0.64, y + h * 0.85, x + w * 0.57, y + h * 0.92);
      // 后挡风玻璃
      symLine(ctx, x + w * 0.30, y + h * 0.08, x + w * 0.36, y + h * 0.16);
      symLine(ctx, x + w * 0.36, y + h * 0.16, x + w * 0.36, y + h * 0.84);
      symLine(ctx, x + w * 0.36, y + h * 0.84, x + w * 0.30, y + h * 0.92);
      // 车顶侧线
      symLine(ctx, x + w * 0.36, y + h * 0.16, x + w * 0.64, y + h * 0.15);
      symLine(ctx, x + w * 0.36, y + h * 0.84, x + w * 0.64, y + h * 0.85);
      // 引擎盖 / 后备箱
      symLine(ctx, x + w * 0.84, y + h * 0.20, x + w * 0.84, y + h * 0.80);
      symLine(ctx, x + w * 0.14, y + h * 0.14, x + w * 0.14, y + h * 0.86);
      // 后视镜
      symRR(ctx, x + w * 0.56, y - h * 0.03, w * 0.07, h * 0.07, h * 0.025); ctx.fill(); ctx.stroke();
      symRR(ctx, x + w * 0.56, y + h * 0.96, w * 0.07, h * 0.07, h * 0.025); ctx.fill(); ctx.stroke();
    } }
  ] },
  { name: '消防器材', items: [
    { id: 'extinguisher', name: '灭火器', realW: 0.25, realH: 0.25, draw(ctx, w, h, o){
      const m = Math.min(w, h) * 0.42;
      ctx.save(); ctx.strokeStyle = '#a8000c'; ctx.fillStyle = RED; ctx.lineWidth = (o && o.sw) || 0.32;
      symCircle(ctx, 0, 0, m); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = ((o && o.sw) || 0.32) * 1.1;
      symLine(ctx, -m * 0.55, -m * 0.25, m * 0.55, -m * 0.25);
      symLine(ctx, 0, -m * 0.55, 0, -m * 0.25);
      symLine(ctx, -m * 0.30, m * 0.20, m * 0.30, m * 0.20);
      ctx.restore();
    } },
    { id: 'hydrant', name: '消火栓', realW: 0.55, realH: 0.55, draw(ctx, w, h, o){
      const x = -w / 2, y = -h / 2, m = Math.min(w, h);
      ctx.save(); ctx.strokeStyle = RED; ctx.fillStyle = '#fde8e8'; ctx.lineWidth = (o && o.sw) || 0.32;
      symRR(ctx, x + m * 0.06, y + m * 0.06, w - m * 0.12, h - m * 0.12, m * 0.08); ctx.fill(); ctx.stroke();
      symCircle(ctx, 0, 0, m * 0.20); ctx.stroke();
      symLine(ctx, -m * 0.32, 0, m * 0.32, 0);
      ctx.lineWidth = ((o && o.sw) || 0.32) * 1.6;
      symLine(ctx, -m * 0.07, -m * 0.32, -m * 0.07, -m * 0.18);
      symLine(ctx, m * 0.07, m * 0.18, m * 0.07, m * 0.32);
      ctx.restore();
    } }
  ] },
  { name: '基本图形', items: [
    { id: 'shape_rect', name: '矩形', realW: 1.0, realH: 0.6, draw(ctx, w, h, o){
      symStyle(ctx, o); symRR(ctx, -w / 2, -h / 2, w, h, 0.2); ctx.fill(); ctx.stroke();
    } },
    { id: 'shape_circle', name: '圆形', realW: 1.0, realH: 1.0, draw(ctx, w, h, o){
      symStyle(ctx, o); symCircle(ctx, 0, 0, Math.min(w, h) * 0.48); ctx.fill(); ctx.stroke();
    } },
    { id: 'shape_bar', name: '长条', realW: 2.0, realH: 0.3, draw(ctx, w, h, o){
      symStyle(ctx, o); symRR(ctx, -w / 2, -h / 2, w, h, h * 0.45); ctx.fill(); ctx.stroke();
    } }
  ] },
  { name: '方位图', items: [
    { id: 'map_community', name: '住宅小区', labelDefault: '住宅小区', realW: 100, realH: 70, draw(ctx, w, h, o){
      const x = -w / 2, y = -h / 2, sw = (o && o.sw) || 0.32;
      ctx.save(); ctx.lineWidth = sw * 1.5; ctx.strokeStyle = (o && o.color) || '#1f2a37'; ctx.fillStyle = '#f4f7fa';
      symRR(ctx, x, y, w, h, Math.min(w, h) * 0.07); ctx.fill(); ctx.stroke();
      ctx.lineWidth = sw * 0.8; ctx.fillStyle = '#d5dfea';
      for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) {
        if (r === 1 && c === 1) continue;
        symRR(ctx, x + w * 0.11 + c * w * 0.275, y + h * 0.14 + r * h * 0.30, w * 0.20, h * 0.15, 1); ctx.fill(); ctx.stroke();
      }
      ctx.beginPath(); ctx.moveTo(x + w * 0.06, y + h * 0.70); ctx.lineTo(x + w * 0.94, y + h * 0.70); ctx.stroke();
      symFitText(ctx, (o && o.label) || '住宅小区', 0, y + h * 0.86, w * 0.84, h * 0.15, '#1f2a37', true);
      ctx.restore();
    } },
    { id: 'map_building', name: '小区楼栋', labelDefault: '楼栋', realW: 30, realH: 11, draw(ctx, w, h, o){
      const x = -w / 2, y = -h / 2, sw = (o && o.sw) || 0.32;
      ctx.save(); symStyle(ctx, o); ctx.fillStyle = '#d9e2ec'; ctx.lineWidth = sw;
      symRR(ctx, x, y + h * 0.08, w, h * 0.74, Math.min(w, h) * 0.08); ctx.fill(); ctx.stroke();
      ctx.beginPath();
      for (let i = 1; i <= 3; i++) { const gx = x + w * i / 4; ctx.moveTo(gx, y + h * 0.08); ctx.lineTo(gx, y + h * 0.82); }
      ctx.stroke();
      ctx.lineWidth = sw * 1.3; ctx.beginPath(); ctx.moveTo(x, y + h * 0.08); ctx.lineTo(x + w * 0.5, y + h * 0.02); ctx.lineTo(x + w, y + h * 0.08); ctx.stroke();
      symFitText(ctx, (o && o.label) || '楼栋', 0, y + h * 0.99, w * 0.9, h * 0.20, '#1f2a37', true);
      ctx.restore();
    } },
    { id: 'map_unit', name: '单位 / 机关', labelDefault: '单位名称', realW: 50, realH: 35, draw(ctx, w, h, o){
      const x = -w / 2, y = -h / 2, sw = (o && o.sw) || 0.32;
      ctx.save(); symStyle(ctx, o); ctx.fillStyle = '#e7edf4'; ctx.lineWidth = sw * 1.1;
      symRR(ctx, x + w * 0.08, y + h * 0.14, w * 0.84, h * 0.68, Math.min(w, h) * 0.04); ctx.fill(); ctx.stroke();
      ctx.lineWidth = sw; symRR(ctx, x + w * 0.38, y + h * 0.56, w * 0.24, h * 0.26, 0.6); ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + w * 0.16, y + h * 0.14); ctx.lineTo(x + w * 0.16, y + h * 0.04); ctx.lineTo(x + w * 0.28, y + h * 0.09); ctx.lineTo(x + w * 0.16, y + h * 0.14); ctx.fillStyle = '#e5484d'; ctx.fill();
      symFitText(ctx, (o && o.label) || '单位名称', 0, y + h * 0.94, w * 0.86, h * 0.20, '#1f2a37', true);
      ctx.restore();
    } },
    { id: 'map_school', name: '学校', labelDefault: '学校', realW: 70, realH: 50, draw(ctx, w, h, o){
      const x = -w / 2, y = -h / 2, sw = (o && o.sw) || 0.32;
      ctx.save(); symStyle(ctx, o); ctx.lineWidth = sw * 1.1; ctx.fillStyle = '#eef2f7';
      symRR(ctx, x, y, w, h, Math.min(w, h) * 0.05); ctx.fill(); ctx.stroke();
      symRR(ctx, x + w * 0.08, y + h * 0.10, w * 0.50, h * 0.30, 1); ctx.fillStyle = '#d9e2ec'; ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(x + w * 0.66, y + h * 0.64, w * 0.24, h * 0.18, 0, 0, Math.PI * 2); ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(x + w * 0.66, y + h * 0.64, w * 0.16, h * 0.10, 0, 0, Math.PI * 2); ctx.strokeStyle = '#e5484d'; ctx.lineWidth = sw * 0.8; ctx.stroke();
      symFitText(ctx, (o && o.label) || '学校', 0, y + h * 0.93, w * 0.84, h * 0.15, '#1f2a37', true);
      ctx.restore();
    } },
    { id: 'map_hospital', name: '医院', labelDefault: '医院', realW: 55, realH: 40, draw(ctx, w, h, o){
      const x = -w / 2, y = -h / 2, sw = (o && o.sw) || 0.32;
      ctx.save(); symStyle(ctx, o); ctx.lineWidth = sw * 1.1; ctx.fillStyle = '#eef4fa';
      symRR(ctx, x + w * 0.10, y + h * 0.08, w * 0.80, h * 0.62, Math.min(w, h) * 0.04); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#d83232'; const cx = x + w * 0.50, cy = y + h * 0.39;
      ctx.fillRect(cx - w * 0.025, cy - h * 0.13, w * 0.05, h * 0.26); ctx.fillRect(cx - w * 0.10, cy - h * 0.035, w * 0.20, h * 0.07);
      symFitText(ctx, (o && o.label) || '医院', 0, y + h * 0.92, w * 0.86, h * 0.18, '#1f2a37', true);
      ctx.restore();
    } },
    { id: 'map_market', name: '商场 / 超市', labelDefault: '商场 / 超市', realW: 55, realH: 40, draw(ctx, w, h, o){
      const x = -w / 2, y = -h / 2, sw = (o && o.sw) || 0.32;
      ctx.save(); symStyle(ctx, o); ctx.lineWidth = sw * 1.1; ctx.fillStyle = '#edf2f8';
      symRR(ctx, x, y, w, h, Math.min(w, h) * 0.04); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#c8d6e6'; ctx.fillRect(x + w * 0.08, y + h * 0.10, w * 0.84, h * 0.12);
      ctx.beginPath(); for (let i = 0; i < 6; i++) { const sx = x + w * (0.10 + i * 0.16); ctx.moveTo(sx, y + h * 0.22); ctx.lineTo(sx + w * 0.08, y + h * 0.14); } ctx.stroke();
      symFitText(ctx, (o && o.label) || '商场 / 超市', 0, y + h * 0.94, w * 0.84, h * 0.18, '#1f2a37', true);
      ctx.restore();
    } },
    { id: 'map_hotel', name: '宾馆 / 酒店', labelDefault: '宾馆 / 酒店', realW: 45, realH: 30, draw(ctx, w, h, o){
      const x = -w / 2, y = -h / 2, sw = (o && o.sw) || 0.32;
      ctx.save(); symStyle(ctx, o); ctx.lineWidth = sw * 1.1; ctx.fillStyle = '#eef2f7';
      symRR(ctx, x + w * 0.06, y + h * 0.06, w * 0.88, h * 0.66, Math.min(w, h) * 0.04); ctx.fill(); ctx.stroke();
      const fw = w * 0.12, fh = h * 0.09;
      for (let r = 0; r < 2; r++) for (let c = 0; c < 5; c++) { ctx.fillStyle = '#c8d6e6'; ctx.fillRect(x + w * 0.12 + c * w * 0.155, y + h * 0.14 + r * h * 0.18, fw, fh); }
      symFitText(ctx, (o && o.label) || '宾馆 / 酒店', 0, y + h * 0.94, w * 0.86, h * 0.20, '#1f2a37', true);
      ctx.restore();
    } },
    { id: 'map_gas', name: '加油站', labelDefault: '加油站', realW: 28, realH: 18, draw(ctx, w, h, o){
      const x = -w / 2, y = -h / 2, sw = (o && o.sw) || 0.32;
      ctx.save(); symStyle(ctx, o); ctx.lineWidth = sw * 1.1; ctx.fillStyle = '#fff3e6';
      symRR(ctx, x, y + h * 0.04, w, h * 0.60, Math.min(w, h) * 0.06); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#e5484d'; ctx.fillRect(x + w * 0.12, y + h * 0.26, w * 0.20, h * 0.26);
      ctx.fillStyle = '#1f2a37'; ctx.fillRect(x + w * 0.56, y + h * 0.22, w * 0.16, h * 0.34);
      symFitText(ctx, (o && o.label) || '加油站', 0, y + h * 0.93, w * 0.86, h * 0.22, '#1f2a37', true);
      ctx.restore();
    } },
    { id: 'map_factory', name: '工厂 / 企业', labelDefault: '工厂 / 企业', realW: 65, realH: 45, draw(ctx, w, h, o){
      const x = -w / 2, y = -h / 2, sw = (o && o.sw) || 0.32;
      ctx.save(); symStyle(ctx, o); ctx.lineWidth = sw * 1.1; ctx.fillStyle = '#e9eef4';
      ctx.beginPath(); ctx.rect(x, y + h * 0.22, w, h * 0.52); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x, y + h * 0.22);
      for (let i = 0; i < 4; i++) { ctx.lineTo(x + w * (i + 0.5) / 4, y + h * 0.10); ctx.lineTo(x + w * (i + 1) / 4, y + h * 0.22); }
      ctx.stroke();
      ctx.fillStyle = '#c8d6e6'; ctx.fillRect(x + w * 0.78, y + h * 0.02, w * 0.07, h * 0.20); ctx.strokeRect(x + w * 0.78, y + h * 0.02, w * 0.07, h * 0.20);
      symFitText(ctx, (o && o.label) || '工厂 / 企业', 0, y + h * 0.93, w * 0.84, h * 0.17, '#1f2a37', true);
      ctx.restore();
    } },
    { id: 'map_shop', name: '沿街商铺', labelDefault: '沿街商铺', realW: 40, realH: 14, draw(ctx, w, h, o){
      const x = -w / 2, y = -h / 2, sw = (o && o.sw) || 0.32;
      ctx.save(); symStyle(ctx, o); ctx.lineWidth = sw; ctx.fillStyle = '#edf2f8';
      symRR(ctx, x, y, w, h * 0.82, Math.min(w, h) * 0.05); ctx.fill(); ctx.stroke();
      ctx.beginPath(); for (let i = 1; i < 4; i++) { ctx.moveTo(x + w * i / 4, y); ctx.lineTo(x + w * i / 4, y + h * 0.82); } ctx.stroke();
      symFitText(ctx, (o && o.label) || '沿街商铺', 0, y + h * 1.0, w * 0.9, h * 0.22, '#1f2a37', true);
      ctx.restore();
    } },
    { id: 'map_gate', name: '小区大门', labelDefault: '小区大门', realW: 12, realH: 6, draw(ctx, w, h, o){
      const x = -w / 2, y = -h / 2, sw = (o && o.sw) || 0.32;
      ctx.save(); symStyle(ctx, o); ctx.lineWidth = sw * 1.2; ctx.fillStyle = '#d5dfea';
      ctx.fillRect(x, y + h * 0.08, w * 0.16, h * 0.70); ctx.strokeRect(x, y + h * 0.08, w * 0.16, h * 0.70);
      ctx.fillRect(x + w * 0.84, y + h * 0.08, w * 0.16, h * 0.70); ctx.strokeRect(x + w * 0.84, y + h * 0.08, w * 0.16, h * 0.70);
      symFitText(ctx, (o && o.label) || '小区大门', 0, y + h * 1.02, w * 0.92, h * 0.24, '#1f2a37', true);
      ctx.restore();
    } },
    { id: 'map_parking', name: '停车场', labelDefault: '停车场', realW: 35, realH: 20, draw(ctx, w, h, o){
      const x = -w / 2, y = -h / 2, sw = (o && o.sw) || 0.32;
      ctx.save(); symStyle(ctx, o); ctx.lineWidth = sw * 1.1; ctx.fillStyle = '#eef3f8';
      symRR(ctx, x, y, w, h, Math.min(w, h) * 0.06); ctx.fill(); ctx.stroke();
      ctx.lineWidth = sw * 0.7; ctx.beginPath(); for (let i = 1; i < 5; i++) { ctx.moveTo(x + w * i / 5, y + h * 0.05); ctx.lineTo(x + w * i / 5, y + h * 0.34); } ctx.stroke();
      symFitText(ctx, 'P', x + w * 0.13, y + h * 0.56, w * 0.20, h * 0.42, '#1f4fbf', true);
      symFitText(ctx, (o && o.label) || '停车场', x + w * 0.12, y + h * 0.84, w * 0.76, h * 0.18, '#1f2a37', true);
      ctx.restore();
    } },
    { id: 'map_road', name: '道路', labelDefault: '道路名称', realW: 60, realH: 9, draw(ctx, w, h, o){
      const x = -w / 2, y = -h / 2, sw = (o && o.sw) || 0.32;
      ctx.save(); ctx.strokeStyle = (o && o.color) || '#1f2a37'; ctx.lineWidth = sw * 1.2;
      ctx.fillStyle = '#f5f7fa'; ctx.fillRect(x, y, w, h); ctx.strokeRect(x, y, w, h);
      ctx.save(); ctx.setLineDash([Math.max(w * 0.045, 1.2), Math.max(w * 0.03, 0.8)]); ctx.lineWidth = sw * 0.9;
      ctx.beginPath(); ctx.moveTo(x + w * 0.04, 0); ctx.lineTo(x - w * 0.04, 0); ctx.stroke(); ctx.restore();
      symFitText(ctx, (o && o.label) || '道路名称', 0, 0, w * 0.7, h * 0.42, '#1f2a37', true);
      ctx.restore();
    } },
    { id: 'map_firelane', name: '消防通道', labelDefault: '消防通道', realW: 50, realH: 6, draw(ctx, w, h, o){
      const x = -w / 2, y = -h / 2, sw = (o && o.sw) || 0.32;
      ctx.save(); ctx.lineWidth = sw; ctx.strokeStyle = '#c22f24'; ctx.setLineDash([Math.max(w * 0.06, 1.2), Math.max(w * 0.035, 0.8)]); ctx.fillStyle = '#fff5f5';
      ctx.fillRect(x, y, w, h); ctx.strokeRect(x, y, w, h);
      symFitText(ctx, (o && o.label) || '消防通道', 0, 0, w * 0.78, h * 0.46, '#c22f24', true);
      ctx.restore();
    } },
    { id: 'map_plate_community', name: '小区名称牌', labelDefault: '小区名称', realW: 34, realH: 9, draw(ctx, w, h, o){ symPlaque(ctx, w, h, o, '小区名称', '#ffffff', '#e5484d'); } },
    { id: 'map_plate_unit', name: '单位名称牌', labelDefault: '单位名称', realW: 34, realH: 9, draw(ctx, w, h, o){ symPlaque(ctx, w, h, o, '单位名称', '#ffffff', '#1f4fbf'); } },
    { id: 'map_plate_road', name: '道路名称牌', labelDefault: '道路名称', realW: 34, realH: 9, draw(ctx, w, h, o){ symPlaque(ctx, w, h, o, '道路名称', '#ffffff', '#1f8a5b'); } },
    { id: 'map_plate_custom', name: '名称标注牌', labelDefault: '名称标注', realW: 34, realH: 9, draw(ctx, w, h, o){ symPlaque(ctx, w, h, o, '名称标注', '#ffffff', '#1f2a37'); } },
    { id: 'map_hydrant', name: '消火栓', labelDefault: '消火栓', realW: 7, realH: 7, draw(ctx, w, h, o){
      const m = Math.min(w, h);
      ctx.save(); ctx.lineWidth = (o && o.sw) || 0.32; ctx.strokeStyle = '#c22f24'; ctx.fillStyle = '#fde8e8';
      symCircle(ctx, 0, 0, m * 0.46); ctx.fill(); ctx.stroke();
      symCircle(ctx, 0, -m * 0.02, m * 0.20); ctx.stroke();
      ctx.lineWidth *= 1.5; symLine(ctx, -m * 0.28, 0, m * 0.28, 0);
      ctx.restore();
    } },
    { id: 'map_water', name: '消防水源', labelDefault: '消防水源', realW: 12, realH: 9, draw(ctx, w, h, o){
      ctx.save(); symStyle(ctx, o); ctx.strokeStyle = '#1c54b8'; ctx.fillStyle = '#e3f0ff'; ctx.lineWidth = (o && o.sw) || 0.32;
      symEllipse(ctx, 0, -h * 0.06, w * 0.42, h * 0.30); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(0, -h * 0.06, w * 0.24, h * 0.13, 0, 0, Math.PI * 2); ctx.stroke();
      symFitText(ctx, (o && o.label) || '消防水源', 0, h * 0.40, w * 0.9, h * 0.20, '#1c54b8', true);
      ctx.restore();
    } },
    { id: 'map_fence', name: '围墙', labelDefault: '', realW: 60, realH: 3, draw(ctx, w, h, o){
      const x = -w / 2, sw = (o && o.sw) || 0.32;
      ctx.save(); ctx.strokeStyle = (o && o.color) || '#1f2a37'; ctx.lineWidth = sw * 1.2;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(-x, 0); ctx.stroke();
      ctx.lineWidth = sw * 0.9; const n = Math.max(3, Math.round(w / 4));
      for (let i = 0; i <= n; i++) { const px = x + w * i / n; ctx.beginPath(); ctx.moveTo(px, -Math.max(h * 0.45, 0.8)); ctx.lineTo(px, Math.max(h * 0.45, 0.8)); ctx.stroke(); }
      symFitText(ctx, (o && o.label) || '', 0, -h * 0.75, w * 0.8, Math.max(h * 0.55, 1.4), '#1f2a37', false);
      ctx.restore();
    } }
  ] }
];

const BUILTIN_SYMBOLS = {};
SYMBOL_GROUPS.forEach(g => g.items.forEach(it => { it.aspect = (it.realW || 1) / (it.realH || 1); it.group = g.name; BUILTIN_SYMBOLS[it.id] = it; }));

let customSymbols = [];
function loadCustomSymbols(){
  try {
    const arr = JSON.parse(localStorage.getItem('firescene.symbols.v1') || '[]');
    if (Array.isArray(arr)) customSymbols = arr.filter(d => d && d.id && d.name && Array.isArray(d.parts));
  } catch (e) { customSymbols = []; }
}
function saveCustomSymbols(){
  try { localStorage.setItem('firescene.symbols.v1', JSON.stringify(customSymbols)); } catch (e) {}
}
loadCustomSymbols();
function getSymbolDef(kind){
  if (BUILTIN_SYMBOLS[kind]) return BUILTIN_SYMBOLS[kind];
  if (typeof OP3D_SYMBOLS !== 'undefined' && OP3D_SYMBOLS[kind]) return OP3D_SYMBOLS[kind];
  return customSymbols.find(d => d.id === kind) || null;
}
function allSymbolDefs(){
  const out = [];
  SYMBOL_GROUPS.forEach(g => g.items.forEach(it => out.push(it)));
  if (typeof OP3D_CATALOG !== 'undefined') OP3D_CATALOG.forEach(e => { if (OP3D_SYMBOLS[e.kind]) out.push(OP3D_SYMBOLS[e.kind]); });
  customSymbols.forEach(d => out.push(d));
  return out;
}
function syncCustomFromProject(p){
  if (p && Array.isArray(p.customSymbols)) {
    let changed = false;
    for (const def of p.customSymbols) {
      if (def && def.id && def.name && Array.isArray(def.parts) && !customSymbols.some(d => d.id === def.id)) { customSymbols.push(def); changed = true; }
    }
    if (changed) saveCustomSymbols();
  }
}

function drawSymbolByKind(ctx, kind, cx, cy, w, h, rotDeg, flipH, o, depth){
  depth = depth || 0;
  const def = getSymbolDef(kind);
  const oldFlip = !!ctx._symFlipH;
  ctx.save(); ctx.translate(cx, cy);
  if (rotDeg) ctx.rotate(deg2rad(rotDeg));
  if (flipH) ctx.scale(-1, 1);
  ctx._symFlipH = oldFlip !== !!flipH;
  if (!def) {
    symStyle(ctx, o); symRR(ctx, -w / 2, -h / 2, w, h, 0.4); ctx.fill(); ctx.stroke();
    symLine(ctx, -w / 2, -h / 2, w / 2, h / 2); symLine(ctx, -w / 2, h / 2, w / 2, -h / 2);
  } else if (def.custom) {
    if (depth > 6) { symStyle(ctx, o); symRR(ctx, -w / 2, -h / 2, w, h, 0.4); ctx.stroke(); }
    else {
      const aspect = def.aspect || 1, baseH = 100 / aspect, sx = w / 100, sy = h / baseH;
      const oo = o || {};
      const ufill = (typeof symbolFillStyle === 'function') ? symbolFillStyle(ctx, oo) : null;
      if (Array.isArray(def.shapes) && def.shapes.length) {
        ctx.save(); ctx.strokeStyle = oo.color || '#111111'; ctx.lineWidth = oo.sw || 0.32; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
        for (const sh of def.shapes) {
          if (!sh || !sh.t) continue;
          ctx.beginPath();
          if (sh.t === 'line') { ctx.moveTo((sh.x1 - 50) * sx, (sh.y1 - baseH / 2) * sy); ctx.lineTo((sh.x2 - 50) * sx, (sh.y2 - baseH / 2) * sy); }
          else if (sh.t === 'rect') { ctx.rect((sh.x - 50) * sx, (sh.y - baseH / 2) * sy, sh.w * sx, sh.h * sy); }
          else if (sh.t === 'ellipse') { ctx.ellipse((sh.cx - 50) * sx, (sh.cy - baseH / 2) * sy, Math.max(0.01, sh.rx * sx), Math.max(0.01, sh.ry * sy), 0, 0, Math.PI * 2); }
          else if (sh.t === 'poly' && Array.isArray(sh.pts)) { sh.pts.forEach((q, i) => { const px = (q[0] - 50) * sx, py = (q[1] - baseH / 2) * sy; if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); }); if (sh.closed) ctx.closePath(); }
          if (ufill && sh.t !== 'line' && (sh.t !== 'poly' || sh.closed)) { ctx.fillStyle = ufill; ctx.fill(); }
          ctx.stroke();
        }
        ctx.restore();
      }
      for (const part of (def.parts || [])) {
        if (!part || !part.kind) continue;
        const px = (part.x - 50) * sx, py = (part.y - baseH / 2) * sy;
        const pw = part.w * sx, ph = part.h * sy;
        ctx.save(); ctx.translate(px, py);
        drawSymbolByKind(ctx, part.kind, 0, 0, pw, ph, part.rot || 0, !!part.flipH, o, depth + 1);
        ctx.restore();
      }
    }
  } else if (typeof def.draw === 'function') {
    ctx.save(); def.draw(ctx, w, h, o || {}); ctx.restore();
  }
  ctx._symFlipH = oldFlip;
  ctx.restore();
}
function drawSymbolObject(ctx, o){ drawSymbolByKind(ctx, o.kind, o.x, o.y, o.w, o.h, o.rot || 0, !!o.flipH, o, 0); }
function symbolObjectBBox(o){
  const cs = [[-o.w / 2, -o.h / 2], [o.w / 2, -o.h / 2], [o.w / 2, o.h / 2], [-o.w / 2, o.h / 2]].map(p => rotPt([o.x + p[0], o.y + p[1]], deg2rad(o.rot || 0), [o.x, o.y]));
  return bboxOfPts(cs);
}
function hitSymbolObject(o, p){
  const lp = rotPt(p, -deg2rad(o.rot || 0), [o.x, o.y]);
  return Math.abs(lp[0] - o.x) <= o.w / 2 + 0.6 && Math.abs(lp[1] - o.y) <= o.h / 2 + 0.6;
}
function drawSymbolThumb(canvas, kind){
  const dpr = window.devicePixelRatio || 1;
  const cw = canvas.clientWidth || 96, ch = canvas.clientHeight || 70;
  canvas.width = Math.max(1, Math.round(cw * dpr)); canvas.height = Math.max(1, Math.round(ch * dpr));
  const c = canvas.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, cw, ch);
  const def = getSymbolDef(kind);
  if (!def) return;
  const aspect = def.aspect || 1, lw = 100, lh = 100 / aspect;
  const scale = Math.min((cw - 16) / lw, (ch - 12) / lh);
  c.save(); c.translate(cw / 2, ch / 2); c.scale(scale, scale);
  drawSymbolByKind(c, kind, 0, 0, lw, lh, 0, false, { sw: 1.3 / scale, color: '#1c2533' }, 0);
  c.restore();
}
