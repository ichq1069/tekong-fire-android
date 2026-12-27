'use strict';

/* ======================================================================
 *  火场绘图 · 数据模型 / 几何工具 / 示例图纸
 *  图纸坐标单位：mm（A3 横向 420×297，A4 横向 297×210）
 * ====================================================================== */

const PAPER_SIZES = {
  A3: { w: 420, h: 297, label: 'A3 横向（420×297mm）' },
  A4: { w: 297, h: 210, label: 'A4 横向（297×210mm）' }
};
const FONTS = {
  hei: '"SimHei","Heiti SC","Microsoft YaHei",sans-serif',
  song: '"SimSun","Songti SC","Microsoft YaHei",serif',
  kai: '"KaiTi","STKaiti","Microsoft YaHei",serif',
  fang: '"FangSong","STFangsong","Microsoft YaHei",serif',
  yahei: '"Microsoft YaHei","SimHei",sans-serif'
};
const FONT_NAMES = { hei: '黑体', song: '宋体', kai: '楷体', fang: '仿宋', yahei: '微软雅黑' };
const FILL_OPTIONS = [
  ['none', '无填充'], ['white', '白色'], ['gray', '建筑灰'], ['dark', '深灰'],
  ['hatchRed', '过火区域（红斜线）'], ['hatchBlue', '蓝色斜线'], ['red', '红色实心'], ['blue', '蓝色实心']
];
const FILL_COLORS = { white: '#ffffff', gray: '#d7d7d7', dark: '#686868', red: '#ef9b9b', blue: '#9fc4e8' };
const INK = '#111111', WALL_EDGE = '#1a1a1a', WALL_FILL = '#5e5e5e', RED = '#e60012', BLUE = '#0b5cad';
const APP_NAME = '特控火调勘查通';
const APP_EN_NAME = 'Teko Fire‑Investigation Scene‑Examination Tool';
const APP_SHORT_NAME = 'TF‑SET';
const APP_VERSION = '3.1.2';
const APP_VERSION_DISPLAY = 'Version: v3.1.2‑RELEASE';
const APP_AUTHOR = '刘灿';
const APP_COPYRIGHT = '© 2026 Teko（特控）版权所有  作者：刘灿';
const APP_COPYRIGHT_NOTE = '本产品由开源程序为基础，作者使用AI辅助设计编译完成。';
const OBJ_NAMES = { wall: '墙体', line: '线段', poly: '区域 / 多边形', fire: '起火点', text: '文字标注', dim: '尺寸标注', compass: '指北针', legend: '图例栏', image: '底图', road: '道路', leader: '引线标注', symbol: '组件', scalebar: '图形比例尺', opening: '门窗' };
const LINE_DASH_STYLES = {
  solid: { name: '实线', dash: [] },
  dashed: { name: '虚线', dash: [3.2, 1.8] },
  dotted: { name: '点线', dash: [0.55, 1.7], cap: 'round' },
  dashdot: { name: '点划线', dash: [4.2, 1.4, 0.55, 1.4] },
  dashdotdot: { name: '双点划线', dash: [4.2, 1.4, 0.55, 1.4, 0.55, 1.4] }
};
const OPENING_GROUPS = ['平开门', '推拉 / 折叠门', '卷帘 / 特种门', '窗'];
const OPENING_TYPES = {
  door_single: { name: '单开门', realW: 0.9, door: true, group: '平开门', swing: true, hinge: true, desc: '单扇平开，带开启弧线，适合卧室、卫生间' },
  door_double: { name: '双开门', realW: 1.5, door: true, group: '平开门', swing: true, desc: '两扇对开，带双开启弧线，适合客厅、大门' },
  door_unequal: { name: '子母门', realW: 1.2, door: true, group: '平开门', swing: true, hinge: true, desc: '一大一小两扇，日常走小扇、搬运开大扇' },
  door_glass: { name: '玻璃门', realW: 1.0, door: true, group: '平开门', swing: true, hinge: true, desc: '单扇平开玻璃门，门扇用双线表示' },
  door_fire: { name: '防火门', realW: 1.0, door: true, group: '平开门', swing: true, hinge: true, desc: '平开防火门，门扇带防火标记，适合疏散通道' },
  door_slide: { name: '推拉门', realW: 1.8, door: true, group: '推拉 / 折叠门', swing: true, desc: '双扇错位推拉，节省开启空间' },
  door_slide3: { name: '三扇推拉门', realW: 2.7, door: true, group: '推拉 / 折叠门', swing: true, desc: '三扇多轨推拉，适合客厅、阳台大宽度门洞' },
  door_folding: { name: '折叠门', realW: 1.8, door: true, group: '推拉 / 折叠门', swing: true, desc: '多扇折叠开启，大幅收窄门扇占用空间' },
  door_pocket: { name: '口袋门', realW: 0.9, door: true, group: '推拉 / 折叠门', hinge: true, hingeLabel: '推入口袋侧', hingeBtn: '切换推入侧', desc: '门扇推入墙体暗袋，不占室内空间' },
  door_roller: { name: '卷帘门', realW: 2.4, door: true, group: '卷帘 / 特种门', desc: '多道平行帘片，适合商铺、车库' },
  door_revolving: { name: '旋转门', realW: 1.8, door: true, group: '卷帘 / 特种门', desc: '圆形转门，适合商场、酒店主入口' },
  door_opening: { name: '门洞（垭口）', realW: 0.9, door: true, group: '卷帘 / 特种门', desc: '只开洞不装门扇，表示通行垭口' },
  window: { name: '普通窗', realW: 1.5, door: false, group: '窗', desc: '固定窗，三条平行线表示窗框与玻璃' },
  window_slide: { name: '推拉窗', realW: 1.8, door: false, group: '窗', desc: '双扇错位推拉窗，中间带双扇框线' },
  window_casement: { name: '平开窗', realW: 1.2, door: false, group: '窗', swing: true, swingLabel: '开启方向', desc: '窗扇可平开，带 V 形开启线' },
  window_bay: { name: '飘窗', realW: 1.8, door: false, group: '窗', swing: true, swingLabel: '凸出方向', swingBtn: '反向凸出', desc: '窗体向墙外凸出，三面玻璃线表示' },
  window_louver: { name: '百叶窗', realW: 1.2, door: false, group: '窗', desc: '密集斜向百叶，适合设备间、卫生间' },
  window_floor: { name: '落地窗', realW: 2.1, door: false, group: '窗', desc: '通高玻璃窗，多扇分格，适合客厅、阳台' },
  window_opening: { name: '窗洞', realW: 1.2, door: false, group: '窗', desc: '只留窗洞不装窗扇，便于后期标注' }
};
function openingTypeDef(kind){
  return OPENING_TYPES[kind] || { name: '未知门窗', realW: 1.0, door: true, group: '其他', desc: '' };
}

let _uidSeq = 0;
function uid(){ return 'o' + Date.now().toString(36) + (++_uidSeq).toString(36) + Math.floor(Math.random() * 46656).toString(36); }
function pad2(n){ return String(n).padStart(2, '0'); }
function todayCN(){ const d = new Date(); return d.getFullYear() + '年' + pad2(d.getMonth() + 1) + '月' + pad2(d.getDate()) + '日'; }
function deg2rad(d){ return (d || 0) * Math.PI / 180; }
function clamp(v, a, b){ return Math.max(a, Math.min(b, v)); }
function dist(a, b){ return Math.hypot(a[0] - b[0], a[1] - b[1]); }
function fmtNum(v, n){ return Number(v).toFixed(n); }

/* ------------------------------ 几何 ------------------------------ */
function distToSeg(p, a, b){
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const L2 = dx * dx + dy * dy;
  if (L2 < 1e-12) return dist(p, a);
  let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2;
  t = clamp(t, 0, 1);
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}
function pointInPoly(p, pts){
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
    if (((yi > p[1]) !== (yj > p[1])) && (p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi)) inside = !inside;
  }
  return inside;
}
function polylineDist(p, pts, closed){
  let d = Infinity;
  for (let i = 0; i < pts.length - 1; i++) d = Math.min(d, distToSeg(p, pts[i], pts[i + 1]));
  if (closed && pts.length > 2) d = Math.min(d, distToSeg(p, pts[pts.length - 1], pts[0]));
  return d;
}
function polyArea(pts){
  let s = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) s += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1]);
  return Math.abs(s / 2);
}
function bboxOfPts(pts){
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  for (const p of pts) { if (p[0] < minx) minx = p[0]; if (p[0] > maxx) maxx = p[0]; if (p[1] < miny) miny = p[1]; if (p[1] > maxy) maxy = p[1]; }
  return { x: minx, y: miny, w: maxx - minx, h: maxy - miny };
}
function rotPt(p, ang, o){
  const c = Math.cos(ang), s = Math.sin(ang);
  const x = p[0] - o[0], y = p[1] - o[1];
  return [o[0] + x * c - y * s, o[1] + x * s + y * c];
}
function rectPts(a, b){
  return [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]];
}
function isRectObject(o){
  return !!(o && o.type === 'poly' && o.closed !== false && o.shape === 'rect' && Array.isArray(o.pts) && o.pts.length === 4);
}
function axisAlignedRectPts(pts){
  if (!Array.isArray(pts) || pts.length !== 4) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) {
    if (!p || !isFinite(p[0]) || !isFinite(p[1])) return null;
    if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0];
    if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1];
  }
  if (!(x1 - x0 > 1e-6) || !(y1 - y0 > 1e-6)) return null;
  const want = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const tol = 1e-5;
  const used = [false, false, false, false];
  for (const p of pts) {
    let k = -1;
    for (let i = 0; i < 4; i++) if (!used[i] && Math.abs(p[0] - want[i][0]) <= tol && Math.abs(p[1] - want[i][1]) <= tol) { k = i; break; }
    if (k < 0) return null;
    used[k] = true;
  }
  return rectPts([x0, y0], [x1, y1]);
}
function arcPts(cx, cy, r, a0, a1, n){
  const out = []; n = n || 10;
  for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
  return out;
}

/* ------------------------------ 文字度量 ------------------------------ */
const _measureCtx = document.createElement('canvas').getContext('2d');
function fontString(size, fontKey, bold){ return (bold ? 'bold ' : '') + Math.max(0.1, size) + 'px ' + (FONTS[fontKey] || FONTS.hei); }
function setFont(ctx, size, fontKey, bold){ ctx.font = fontString(size, fontKey, bold); }
function measureLines(text, size, fontKey, bold){
  _measureCtx.font = fontString(size, fontKey, bold);
  const lines = String(text == null ? '' : text).split('\n');
  let w = 0;
  for (const ln of lines) w = Math.max(w, _measureCtx.measureText(ln || ' ').width);
  return { w, h: lines.length * size * 1.32, lines };
}
function objTextMetrics(o){ return measureLines(o.text, o.size || 5, o.font || 'hei', !!o.bold); }

/* ------------------------------ 模型 ------------------------------ */
function defaultLegend(scaleText){
  return { id: uid(), type: 'legend', x: 300, y: 193, w: 110, h: 84,
    title: '图 例', scaleText: scaleText || '1:100', location: '', unit: '', drafter: '', reviewer: '', date: todayCN() };
}
/* ------------------------------ 火灾时间线 ------------------------------ */
/* 火灾时间线时间格式：去除年份，精确到秒，支持毫秒；未填秒/毫秒时默认 00 / 000
   统一存储为 MM-DDTHH:mm:ss.SSS（例：12-20T09:12:00.000） */
function normalizeTimelineTime(t){
  let s = String(t == null ? '' : t).trim().replace(/\//g, '-');
  if (!s) return '';
  s = s.replace(' ', 'T');
  const m = s.match(/^(?:\d{4}-)?(\d{1,2})-(\d{1,2})(?:T(\d{1,2}):(\d{1,2})(?::(\d{1,2})(?:\.(\d{1,3}))?)?)?/);
  if (m) {
    const pad = (n, w) => { let x = String(n == null ? '' : n).replace(/[^0-9]/g, ''); while (x.length < (w || 2)) x = '0' + x; return x.slice(0, w || 2); };
    let ms = m[6] || '';
    while (ms.length < 3) ms += '0';
    return pad(m[1], 2) + '-' + pad(m[2], 2) + 'T' + pad(m[3] || 0, 2) + ':' + pad(m[4] || 0, 2) + ':' + pad(m[5] || 0, 2) + '.' + ms.slice(0, 3);
  }
  return s;
}
function timelineSortKey(ev){
  const t = normalizeTimelineTime(ev && ev.time);
  return t ? '0' + t : '1';
}
function sortTimelineEvents(events){
  const arr = (events || []).slice();
  arr.forEach((ev, i) => { if (ev && !ev.id) ev.id = uid(); });
  arr.sort((a, b) => {
    const ka = timelineSortKey(a), kb = timelineSortKey(b);
    if (ka < kb) return -1;
    if (ka > kb) return 1;
    return 0;
  });
  return arr;
}
function normalizeTimelineData(tl){
  const out = { version: 1, events: [] };
  const arr = tl && Array.isArray(tl.events) ? tl.events : [];
  for (const ev of arr) {
    if (!ev || typeof ev !== 'object') continue;
    out.events.push({
      id: ev.id || uid(),
      time: normalizeTimelineTime(ev.time),
      content: String(ev.content == null ? '' : ev.content),
      source: String(ev.source == null ? '' : ev.source)
    });
  }
  out.events = sortTimelineEvents(out.events);
  return out;
}
function blankPage(kind){
  const isMap = kind === 'map';
  const pageScale = isMap ? 500 : 100;
  const baseLayer = { id: 'layer_default', name: '默认图层', visible: true, locked: false };
  return {
    title: isMap ? '火灾现场方位图' : '火灾现场平面图',
    scale: pageScale,
    infinite: false,
    bwExport: false,
    bwFireColor: true,
    bwAreaColor: true,
    view3d: { wallHeight: 2.8, showSymbols: true, showImages: true, showLabels: true },
    layers: [baseLayer],
    activeLayerId: baseLayer.id,
    objects: [
      { id: uid(), type: 'compass', x: 334, y: 102, size: 32, rot: 0, layerId: baseLayer.id },
      Object.assign(defaultLegend('1:' + pageScale), { layerId: baseLayer.id })
    ]
  };
}
function newProject(){
  const p = { version: 1, paper: 'A3', activePage: 'plan', pages: { plan: blankPage('plan'), map: blankPage('map') } };
  p.stats = (typeof blankStatsData === 'function') ? blankStatsData() : { version: 1, households: [], activeHouseholdId: '', source: '', sourceFile: '', updatedAt: '' };
  p.timeline = { version: 1, events: [] };
  p.records = (typeof blankRecordsData === 'function') ? blankRecordsData() : { version: 1, activeInquiryId: '', activeInspectionId: '', inquiries: [], inspections: [] };
  return p;
}
function pageSizeOf(proj){
  const p = PAPER_SIZES[(proj && proj.paper) || 'A3'] || PAPER_SIZES.A3;
  return { W: p.w, H: p.h };
}
function normalizeProject(p){
  if (!p || typeof p !== 'object' || !p.pages) throw new Error('不是特控火调勘查通项目文件');
  if (!PAPER_SIZES[p.paper]) p.paper = 'A3';
  for (const k of ['plan', 'map']) {
    if (!p.pages[k]) p.pages[k] = blankPage(k);
    const pg = p.pages[k];
    if (typeof pg.title !== 'string') pg.title = k === 'plan' ? '火灾现场平面图' : '火灾现场方位图';
    if (!(pg.scale > 0)) pg.scale = 100;
    pg.infinite = pg.infinite === true;
    pg.bwExport = pg.bwExport === true;
    pg.bwFireColor = pg.bwFireColor !== false;
    pg.bwAreaColor = pg.bwAreaColor !== false;
    const v3o = (pg.view3d && typeof pg.view3d === 'object') ? pg.view3d : {};
    const v3h = Number(v3o.wallHeight);
    pg.view3d = {
      wallHeight: (isFinite(v3h) && v3h >= 1 && v3h <= 20) ? Math.round(v3h * 100) / 100 : 2.8,
      showSymbols: v3o.showSymbols !== false,
      showImages: v3o.showImages !== false,
      showLabels: v3o.showLabels !== false
    };
    if (!Array.isArray(pg.objects)) pg.objects = [];
    for (const o of pg.objects) {
      if (!o.id) o.id = uid();
      if (o.type === 'legend' && o.title === undefined) o.title = '图 例';
      if (o.type === 'opening') {
        if (!OPENING_TYPES[o.kind]) o.kind = 'door_single';
        if (o.swing !== -1) o.swing = 1;
        if (o.hinge !== -1) o.hinge = 1;
      }
      if (o.type === 'poly' && o.closed !== false && Array.isArray(o.pts) && o.pts.length === 4 && !o.shape) {
        const rp = axisAlignedRectPts(o.pts);
        if (rp) { o.shape = 'rect'; o.pts = rp; }
      }
    }
    ensurePageLayers(pg);
  }
  if (p.activePage !== 'map') p.activePage = 'plan';
  if (typeof normalizeStatsData === 'function') p.stats = normalizeStatsData(p.stats);
  else if (!p.stats) p.stats = { version: 1, households: [], activeHouseholdId: '', source: '', sourceFile: '', updatedAt: '' };
  p.timeline = normalizeTimelineData(p.timeline);
  if (typeof normalizeRecordsData === 'function') p.records = normalizeRecordsData(p.records);
  else if (!p.records || typeof p.records !== 'object') p.records = { version: 1, activeInquiryId: '', activeInspectionId: '', inquiries: [], inspections: [] };
  if (typeof syncCustomFromProject === 'function') syncCustomFromProject(p);
  return p;
}
function drawOrder(pg, list){
  const objs = list || pg.objects;
  return [
    ...objs.filter(o => o.type === 'image'),
    ...objs.filter(o => o.type !== 'image' && o.type !== 'legend' && o.type !== 'opening'),
    ...objs.filter(o => o.type === 'opening'),
    ...objs.filter(o => o.type === 'legend')
  ];
}

/* ------------------------------ 图层 ------------------------------ */
function ensurePageLayers(pg){
  if (!pg) return [];
  if (!Array.isArray(pg.layers) || !pg.layers.length) {
    pg.layers = [{ id: 'layer_default', name: '默认图层', visible: true, locked: false }];
  }
  const ids = {};
  const cleaned = [];
  for (let i = 0; i < pg.layers.length; i++) {
    const l = pg.layers[i];
    if (!l || typeof l !== 'object') continue;
    if (!l.id || ids[l.id]) l.id = 'layer_' + i + '_' + Math.random().toString(36).slice(2, 6);
    l.name = String(l.name || ('图层 ' + (i + 1)));
    l.visible = l.visible !== false;
    l.locked = l.locked === true;
    ids[l.id] = true;
    cleaned.push(l);
  }
  if (!cleaned.length) cleaned.push({ id: 'layer_default', name: '默认图层', visible: true, locked: false });
  if (cleaned.length !== pg.layers.length) pg.layers = cleaned; else pg.layers = cleaned;
  const validIds = pg.layers.map(l => l.id);
  if (!pg.activeLayerId || validIds.indexOf(pg.activeLayerId) < 0) pg.activeLayerId = pg.layers[pg.layers.length - 1].id;
  if (Array.isArray(pg.objects)) for (const o of pg.objects) {
    if (!o) continue;
    if (!o.layerId || validIds.indexOf(o.layerId) < 0) o.layerId = pg.layers[0].id;
  }
  return pg.layers;
}
function pageLayers(pg){ return ensurePageLayers(pg); }
function activeLayerIdOf(pg){ ensurePageLayers(pg); return pg.activeLayerId || pg.layers[pg.layers.length - 1].id; }
function activeLayerOf(pg){ ensurePageLayers(pg); return pg.layers.find(l => l.id === pg.activeLayerId) || pg.layers[pg.layers.length - 1]; }
function applyActiveLayerId(o){ const pg = (typeof curPage === 'function') ? curPage() : null; if (pg && o) o.layerId = activeLayerIdOf(pg); return o; }
function objectLayer(pg, o){
  const ls = ensurePageLayers(pg);
  return ls.find(l => l.id === (o && o.layerId)) || ls[0];
}
function objectLayerHidden(pg, o){ const l = objectLayer(pg, o); return !!(l && l.visible === false); }
function objectLayerLocked(pg, o){ const l = objectLayer(pg, o); return !!(l && l.locked === true); }
function starPoints(o){
  const n = Math.max(4, o.points || 12), rot = deg2rad(o.rot || 0), seed = o.seed || 1, out = [];
  for (let i = 0; i < n * 2; i++) {
    const a = rot + i * Math.PI / n;
    const rnd = Math.abs(Math.sin(seed * 1.7 + i * 2.31));
    const rr = (i % 2 === 0) ? o.r * (0.86 + 0.30 * rnd) : o.r * (0.26 + 0.14 * rnd);
    out.push([o.x + Math.cos(a) * rr, o.y + Math.sin(a) * rr]);
  }
  return out;
}
function dimGeom(o){
  const dx = o.x2 - o.x1, dy = o.y2 - o.y1, L = Math.hypot(dx, dy) || 1e-6;
  const u = [dx / L, dy / L], n = [-dy / L, dx / L], off = o.offset || 0;
  return { L, u, n, a: [o.x1 + n[0] * off, o.y1 + n[1] * off], b: [o.x2 + n[0] * off, o.y2 + n[1] * off] };
}
function dimLabel(o, pg){
  if (o.override && String(o.override).trim()) return String(o.override);
  const L = dimGeom(o).L;
  return (L * ((pg && pg.scale) || 100) / 1000).toFixed(o.decimals == null ? 2 : o.decimals) + ' m';
}
function openingGeom(o){
  const dx = o.x2 - o.x1, dy = o.y2 - o.y1, w = Math.hypot(dx, dy) || 1e-6;
  const u = [dx / w, dy / w], n = [-u[1], u[0]];
  return { w, u, n, swing: o.swing === -1 ? -1 : 1, hinge: o.hinge === -1 ? -1 : 1 };
}
function openingDepth(o){
  const g = openingGeom(o), w = g.w;
  switch (o.kind) {
    case 'door_single': case 'door_glass': case 'door_fire': return w;
    case 'door_double': return w / 2;
    case 'door_unequal': return w * 0.66;
    case 'door_folding': return Math.min(4.8, Math.max(2.2, w * 0.30));
    case 'door_revolving': return w / 2;
    case 'window_bay': return Math.max(2.2, w * 0.32) + 1.8;
    case 'window_casement': return Math.min(2.4, Math.max(1.6, w * 0.24)) + 1.0;
    default: return 0;
  }
}
function openingXRange(o){
  const g = openingGeom(o), w = g.w;
  if (o.kind === 'door_pocket') {
    const pocket = w * 0.46;
    return g.hinge === 1 ? { x0: -pocket - 0.6, x1: w + 1.0 } : { x0: -1.0, x1: w + pocket + 0.6 };
  }
  return { x0: -1.0, x1: w + 1.0 };
}
function openingExtents(o){
  const g = openingGeom(o), d = openingDepth(o), half = 2.2;
  if (o.kind === 'door_revolving') { const e = Math.max(half, d + 0.8); return { pos: e, neg: e }; }
  if (d > 0) { const e = Math.max(half, d + 0.8); return g.swing > 0 ? { pos: e, neg: half } : { pos: half, neg: e }; }
  return { pos: half, neg: half };
}
function openingLocalBox(o){
  const g = openingGeom(o), xr = openingXRange(o), ext = openingExtents(o);
  const corners = [[xr.x0, -ext.neg], [xr.x1, -ext.neg], [xr.x1, ext.pos], [xr.x0, ext.pos]].map(q => [o.x1 + g.u[0] * q[0] + g.n[0] * q[1], o.y1 + g.u[1] * q[0] + g.n[1] * q[1]]);
  return corners;
}
function scaleBarLength(o){
  let sc = 100;
  try { if (typeof project !== 'undefined' && project.pages && project.pages[project.activePage]) sc = project.pages[project.activePage].scale || 100; } catch (e) {}
  return (o.meters || 5) * 1000 / sc;
}
function textCorners(o){
  const m = objTextMetrics(o), ang = deg2rad(o.rot || 0);
  return [[o.x, o.y], [o.x + m.w, o.y], [o.x + m.w, o.y + m.h], [o.x, o.y + m.h]].map(p => rotPt(p, ang, [o.x, o.y]));
}
function objectBBox(o){
  switch (o.type) {
    case 'wall': { const t = (o.t || 2.4) / 2; return { x: Math.min(o.x1, o.x2) - t, y: Math.min(o.y1, o.y2) - t, w: Math.abs(o.x2 - o.x1) + t * 2, h: Math.abs(o.y2 - o.y1) + t * 2 }; }
    case 'line': { const sw = (o.sw == null ? 0.35 : o.sw) / 2; const b = bboxOfPts([[o.x1, o.y1], [o.x2, o.y2]]); return { x: b.x - sw, y: b.y - sw, w: b.w + sw * 2, h: b.h + sw * 2 }; }
    case 'poly': return bboxOfPts(o.pts);
    case 'road': { const b = bboxOfPts(o.pts), t = (o.width || 8) / 2; return { x: b.x - t, y: b.y - t, w: b.w + t * 2, h: b.h + t * 2 }; }
    case 'leader': {
      const b = bboxOfPts(o.pts), m = measureLines(o.text, o.size || 4, 'hei', false), last = o.pts[o.pts.length - 1];
      const x0 = Math.min(b.x, last[0] + 1.5), y0 = Math.min(b.y, last[1] - m.h / 2 - 0.5);
      return { x: x0, y: y0, w: Math.max(b.x + b.w, last[0] + 1.5 + m.w) - x0, h: Math.max(b.y + b.h, last[1] + m.h / 2) - y0 };
    }
    case 'fire': return { x: o.x - o.r, y: o.y - o.r, w: o.r * 2, h: o.r * 2 };
    case 'compass': { const s = o.size || 32; return { x: o.x - s * 0.66, y: o.y - s * 0.78, w: s * 1.42, h: s * 1.44 }; }
    case 'text': return bboxOfPts(textCorners(o));
    case 'dim': { const g = dimGeom(o); return bboxOfPts([[o.x1, o.y1], [o.x2, o.y2], g.a, g.b]); }
    case 'symbol': {
      const cs = [[-o.w / 2, -o.h / 2], [o.w / 2, -o.h / 2], [o.w / 2, o.h / 2], [-o.w / 2, o.h / 2]].map(q => rotPt([o.x + q[0], o.y + q[1]], deg2rad(o.rot || 0), [o.x, o.y]));
      return bboxOfPts(cs);
    }
    case 'scalebar': return { x: o.x - 1.5, y: o.y - 1.5, w: scaleBarLength(o) + 13, h: (o.height || 2.2) + 9.5 };
    case 'opening': return bboxOfPts(openingLocalBox(o));
    case 'legend': return { x: o.x, y: o.y, w: o.w, h: o.h };
    case 'image': return { x: o.x, y: o.y, w: o.w, h: o.h };
  }
  return { x: 0, y: 0, w: 0, h: 0 };
}
function contentBounds(pg, opts){
  opts = opts || {};
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, any = false;
  if (!opts.noObjects && pg && Array.isArray(pg.objects)) {
    for (const o of pg.objects) {
      if (o.visible === false || objectLayerHidden(pg, o)) continue;
      const b = objectBBox(o);
      if (!b || !isFinite(b.x) || !isFinite(b.y) || !(b.w >= 0) || !(b.h >= 0)) continue;
      if (b.x < x0) x0 = b.x; if (b.y < y0) y0 = b.y;
      if (b.x + b.w > x1) x1 = b.x + b.w; if (b.y + b.h > y1) y1 = b.y + b.h;
      any = true;
    }
  }
  if (!any) return null;
  if (opts.includeTitle && pg.infinite && pg.title) {
    const baseTop = y0, maxW = Math.max(120, x1 - x0);
    let size = 10.5;
    let m = measureLines(pg.title, size, 'hei', false);
    if (m.w > maxW) { size = Math.max(3, size * maxW / m.w); m = measureLines(pg.title, size, 'hei', false); }
    const cx = (x0 + x1) / 2, tw = Math.min(m.w, maxW);
    x0 = Math.min(x0, cx - tw / 2 - 2); x1 = Math.max(x1, cx + tw / 2 + 2);
    y0 = Math.min(y0, baseTop - 8 - m.h);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
function getHandles(o){
  const hs = [];
  const add = (kind, x, y) => hs.push({ kind, x, y });
  switch (o.type) {
    case 'wall': case 'line': add('pt0', o.x1, o.y1); add('pt1', o.x2, o.y2); break;
    case 'poly':
      if (isRectObject(o)) {
        const b = bboxOfPts(o.pts);
        add('rect-corner0', b.x, b.y); add('rect-corner1', b.x + b.w, b.y);
        add('rect-corner2', b.x + b.w, b.y + b.h); add('rect-corner3', b.x, b.y + b.h);
        add('rect-edgeN', b.x + b.w / 2, b.y); add('rect-edgeE', b.x + b.w, b.y + b.h / 2);
        add('rect-edgeS', b.x + b.w / 2, b.y + b.h); add('rect-edgeW', b.x, b.y + b.h / 2);
      } else o.pts.forEach((p, i) => add('v' + i, p[0], p[1]));
      break;
    case 'road': case 'leader': o.pts.forEach((p, i) => add('v' + i, p[0], p[1])); break;
    case 'dim': { const g = dimGeom(o); add('pt0', o.x1, o.y1); add('pt1', o.x2, o.y2); add('off', (g.a[0] + g.b[0]) / 2, (g.a[1] + g.b[1]) / 2); break; }
    case 'fire': add('resize', o.x + o.r * 0.9, o.y - o.r * 0.9); break;
    case 'compass': add('resize', o.x + o.size * 0.62, o.y - o.size * 0.65); break;
    case 'text': { const m = objTextMetrics(o); add('resize', o.x + m.w, o.y + m.h); break; }
    case 'symbol': {
      const rad = deg2rad(o.rot || 0);
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach((c, idx) => { const p = rotPt([o.x + c[0] * o.w / 2, o.y + c[1] * o.h / 2], rad, [o.x, o.y]); add('corner' + idx, p[0], p[1]); });
      [['edgeN', 0, -1], ['edgeS', 0, 1], ['edgeW', -1, 0], ['edgeE', 1, 0]].forEach(e => { const p = rotPt([o.x + e[1] * o.w / 2, o.y + e[2] * o.h / 2], rad, [o.x, o.y]); add(e[0], p[0], p[1]); });
      break;
    }
    case 'opening': add('pt0', o.x1, o.y1); add('pt1', o.x2, o.y2); break;
    case 'legend': add('resize', o.x + o.w, o.y + o.h); break;
    case 'image': {
      add('corner0', o.x, o.y); add('corner1', o.x + o.w, o.y); add('corner2', o.x + o.w, o.y + o.h); add('corner3', o.x, o.y + o.h);
      add('edgeN', o.x + o.w / 2, o.y); add('edgeS', o.x + o.w / 2, o.y + o.h);
      add('edgeW', o.x, o.y + o.h / 2); add('edgeE', o.x + o.w, o.y + o.h / 2);
      break;
    }
  }
  return hs;
}
function hitObject(o, p, zoom){
  if (o.visible === false) return false;
  const tol = 5 / zoom;
  switch (o.type) {
    case 'wall': return distToSeg(p, [o.x1, o.y1], [o.x2, o.y2]) <= (o.t || 2.4) / 2 + Math.max(0.6, tol * 0.6);
    case 'line': return distToSeg(p, [o.x1, o.y1], [o.x2, o.y2]) <= (o.sw == null ? 0.35 : o.sw) / 2 + Math.max(0.75, tol * 0.55);
    case 'poly': {
      if (o.closed && isRectObject(o) && pointInPoly(p, o.pts)) return true;
      if (o.closed && o.fill && o.fill !== 'none' && pointInPoly(p, o.pts)) return true;
      return polylineDist(p, o.pts, !!o.closed) <= (o.sw || 0.35) / 2 + Math.max(0.7, tol * 0.7);
    }
    case 'road': return polylineDist(p, o.pts, false) <= (o.width || 8) / 2 + 0.5;
    case 'leader': {
      if (polylineDist(p, o.pts, false) <= Math.max(1.0, tol * 0.5)) return true;
      const last = o.pts[o.pts.length - 1], m = measureLines(o.text, o.size || 4, 'hei', false);
      return p[0] >= last[0] + 0.8 && p[0] <= last[0] + 1.8 + m.w && p[1] >= last[1] - m.h / 2 - 0.8 && p[1] <= last[1] + m.h / 2 + 0.8;
    }
    case 'fire': return pointInPoly(p, starPoints(o)) || dist(p, [o.x, o.y]) <= o.r * 0.35;
    case 'compass': { const s = o.size || 32; return Math.abs(p[0] - o.x) <= s * 0.66 && Math.abs(p[1] - o.y) <= s * 0.72; }
    case 'text': {
      const lp = rotPt(p, -deg2rad(o.rot || 0), [o.x, o.y]), m = objTextMetrics(o);
      return lp[0] >= -0.7 && lp[0] <= m.w + 0.7 && lp[1] >= -0.7 && lp[1] <= m.h + 0.7;
    }
    case 'dim': {
      const g = dimGeom(o);
      const d = Math.min(distToSeg(p, g.a, g.b), distToSeg(p, [o.x1, o.y1], g.a) + 0.4, distToSeg(p, [o.x2, o.y2], g.b) + 0.4);
      return d <= Math.max(1.0, tol * 0.55);
    }
    case 'symbol': { const lp = rotPt(p, -deg2rad(o.rot || 0), [o.x, o.y]); return Math.abs(lp[0] - o.x) <= o.w / 2 + 0.6 && Math.abs(lp[1] - o.y) <= o.h / 2 + 0.6; }
    case 'opening': {
      const g = openingGeom(o); const rx = p[0] - o.x1, ry = p[1] - o.y1;
      const t = rx * g.u[0] + ry * g.u[1], v = rx * g.n[0] + ry * g.n[1];
      const xr = openingXRange(o), ext = openingExtents(o);
      return t >= xr.x0 && t <= xr.x1 && v >= -ext.neg && v <= ext.pos;
    }
    case 'scalebar': return p[0] >= o.x - 1.5 && p[0] <= o.x + scaleBarLength(o) + 10 && p[1] >= o.y - 1.5 && p[1] <= o.y + (o.height || 2.2) + 8;
    case 'legend': return p[0] >= o.x - 0.5 && p[0] <= o.x + o.w + 0.5 && p[1] >= o.y - 0.5 && p[1] <= o.y + o.h + 0.5;
    case 'image': return p[0] >= o.x && p[0] <= o.x + o.w && p[1] >= o.y && p[1] <= o.y + o.h;
  }
  return false;
}
function hitTestObj(pg, p, zoom){
  const order = drawOrder(pg).reverse();
  for (const o of order) {
    if (objectLayerHidden(pg, o) || objectLayerLocked(pg, o)) continue;
    if (hitObject(o, p, zoom)) return o;
  }
  return null;
}
function moveObject(o, dx, dy){
  switch (o.type) {
    case 'wall': case 'line': case 'dim': case 'opening': o.x1 += dx; o.y1 += dy; o.x2 += dx; o.y2 += dy; break;
    case 'poly': case 'road': case 'leader': o.pts = o.pts.map(q => [q[0] + dx, q[1] + dy]); break;
    default: o.x += dx; o.y += dy; break;
  }
}

/* ------------------------------ 示例图纸 ------------------------------ */
function demoW(x1, y1, x2, y2, t){ return { id: uid(), type: 'wall', x1, y1, x2, y2, t: t == null ? 2.4 : t }; }
function demoP(pts, fill, sw, extra){
  return Object.assign({ id: uid(), type: 'poly', pts, closed: true, fill: fill || 'none', sw: sw == null ? 0.3 : sw }, extra || {});
}
function demoT(x, y, text, size, extra){
  return Object.assign({ id: uid(), type: 'text', x, y, text, size: size || 4, font: 'hei', bold: false, color: INK, rot: 0, bg: 'none' }, extra || {});
}
function buildDemoProject(){
  const dateStr = todayCN();
  const plan = { title: '某小区3栋2单元501室火灾现场平面图', scale: 100, objects: [] };
  const map = { title: '某小区火灾现场方位图', scale: 100, objects: [] };
  const P = plan.objects, M = map.objects;

  /* ---------- 平面图示例 ---------- */
  // 过火区域（红斜线）
  P.push(demoP([[52, 120.5], [114, 120.5], [114, 144], [88, 144], [88, 156], [52, 156]], 'hatchRed', 0.35));
  // 外墙（含门窗洞口）
  P.push(demoW(50, 118, 92, 118)); P.push(demoW(108, 118, 176, 118));
  P.push(demoW(50, 118, 50, 126)); P.push(demoW(50, 140, 50, 200));
  P.push(demoW(50, 200, 120, 200)); P.push(demoW(132, 200, 176, 200));
  P.push(demoW(176, 118, 176, 145)); P.push(demoW(176, 161, 176, 200));
  // 内隔墙
  P.push(demoW(116, 118, 116, 146)); P.push(demoW(116, 162, 116, 200));
  P.push(demoW(50, 158, 78, 158)); P.push(demoW(92, 158, 116, 158));
  P.push(demoW(116, 146, 140, 146)); P.push(demoW(152, 146, 176, 146));
  // 窗（墙体开洞对象：平开窗 / 飘窗 / 普通窗）
  P.push({ id: uid(), type: 'opening', kind: 'window_casement', x1: 92, y1: 118, x2: 108, y2: 118, swing: -1 });
  P.push({ id: uid(), type: 'opening', kind: 'window_bay', x1: 50, y1: 126, x2: 50, y2: 140, swing: 1 });
  P.push({ id: uid(), type: 'opening', kind: 'window', x1: 176, y1: 145, x2: 176, y2: 161 });
  // 门（墙体开洞对象：单开门 / 推拉门 / 口袋门）
  P.push({ id: uid(), type: 'opening', kind: 'door_single', x1: 120, y1: 200, x2: 132, y2: 200, swing: -1 });
  P.push({ id: uid(), type: 'opening', kind: 'door_single', x1: 78, y1: 158, x2: 92, y2: 158, swing: -1 });
  P.push({ id: uid(), type: 'opening', kind: 'door_slide', x1: 116, y1: 146, x2: 116, y2: 162, swing: 1 });
  P.push({ id: uid(), type: 'opening', kind: 'door_pocket', x1: 140, y1: 146, x2: 152, y2: 146, swing: 1, hinge: -1 });
  // 家具：主卧
  P.push(demoP([[55, 124], [83, 124], [83, 142], [55, 142]], 'white', 0.3));
  P.push(demoP([[56, 125], [65, 125], [65, 128.5], [56, 128.5]], 'none', 0.25));
  P.push(demoP([[55, 135], [83, 135]], 'none', 0.22, { closed: false }));
  P.push({ id: uid(), type: 'symbol', kind: 'wardrobe', x: 106.5, y: 124, w: 12, h: 4, rot: 0, flipH: false, color: '#111111', sw: 0.32 });
  P.push(demoP([[86, 124], [96, 124], [96, 132], [86, 132]], 'white', 0.3));
  // 家具：次卧
  P.push(demoP([[55, 168], [83, 168], [83, 190], [55, 190]], 'white', 0.3));
  P.push(demoP([[56, 169], [65, 169], [65, 172.5], [56, 172.5]], 'none', 0.25));
  P.push(demoP([[55, 179], [83, 179]], 'none', 0.22, { closed: false }));
  P.push({ id: uid(), type: 'symbol', kind: 'wardrobe', x: 106.5, y: 182, w: 28, h: 9.33, rot: 90, flipH: false, color: '#111111', sw: 0.32 });
  // 家具：厨房
  P.push(demoP([[119, 121], [148, 121], [148, 128], [119, 128]], 'white', 0.3));
  P.push(demoP([[122, 123], [132, 123], [132, 126.5], [122, 126.5]], 'none', 0.25));
  P.push(demoP([[156, 121], [170, 121], [170, 130], [156, 130]], 'white', 0.3));
  P.push(demoP([[158, 123], [168, 123], [168, 128], [158, 128]], 'none', 0.25));
  // 家具：客厅
  P.push({ id: uid(), type: 'symbol', kind: 'sofa', x: 141, y: 168, w: 28, h: 11.9, rot: 0, flipH: false, color: '#111111', sw: 0.32 });
  P.push({ id: uid(), type: 'symbol', kind: 'table', x: 145, y: 184, w: 16, h: 9.14, rot: 0, flipH: false, color: '#111111', sw: 0.32 });
  P.push({ id: uid(), type: 'symbol', kind: 'cabinet', x: 169.5, y: 175, w: 26, h: 13, rot: 90, flipH: false, color: '#111111', sw: 0.32 });
  // 内置组件示例：冰箱、电动自行车
  P.push({ id: uid(), type: 'symbol', kind: 'fridge', x: 163.5, y: 137.5, w: 7, h: 7, rot: 0, flipH: false, color: '#111111', sw: 0.32 });
  P.push({ id: uid(), type: 'symbol', kind: 'ebike', x: 148, y: 193.5, w: 17, h: 6.6, rot: 0, flipH: false, color: '#111111', sw: 0.32 });
  // 起火点
  P.push({ id: uid(), type: 'fire', x: 70, y: 136, r: 7, rot: 0.3, points: 12, seed: 23 });
  // 房间文字
  P.push(demoT(69, 147, '卧室', 4.2, { bg: 'white' }));
  P.push(demoT(86, 177, '卧室', 4.2));
  P.push(demoT(138, 133, '厨房', 4.0));
  P.push(demoT(130, 192, '客厅', 4.2));
  // 尺寸标注
  P.push({ id: uid(), type: 'dim', x1: 50, y1: 118, x2: 92, y2: 118, offset: -10, decimals: 2, override: '' });
  P.push({ id: uid(), type: 'dim', x1: 92, y1: 118, x2: 108, y2: 118, offset: -10, decimals: 2, override: '' });
  P.push({ id: uid(), type: 'dim', x1: 108, y1: 118, x2: 176, y2: 118, offset: -10, decimals: 2, override: '' });
  P.push({ id: uid(), type: 'dim', x1: 50, y1: 118, x2: 50, y2: 200, offset: 10, decimals: 2, override: '' });
  P.push({ id: uid(), type: 'dim', x1: 176, y1: 118, x2: 176, y2: 200, offset: -10, decimals: 2, override: '' });
  // 指北针 + 图例栏
  P.push({ id: uid(), type: 'compass', x: 334, y: 106, size: 32, rot: 0 });
  P.push({ id: uid(), type: 'legend', x: 300, y: 193, w: 110, h: 84, title: '图 例', scaleText: '1:100',
    location: '某小区3栋2单元501室', unit: '××消防救援大队', drafter: '王工', reviewer: '李工', date: dateStr });

  /* ---------- 方位图示例 ---------- */
  M.push({ id: uid(), type: 'road', pts: [[16, 154], [404, 154]], width: 11, label: '示例大道', dash: true });
  M.push({ id: uid(), type: 'road', pts: [[262, 42], [262, 284]], width: 9, label: '平安路', dash: true });
  M.push(demoP([[52, 84], [112, 84], [112, 112], [52, 112]], 'gray', 0.4));
  M.push(demoT(74, 94, '1号楼', 4.2));
  M.push(demoP([[124, 84], [184, 84], [184, 112], [124, 112]], 'gray', 0.4));
  M.push(demoT(146, 94, '2号楼', 4.2));
  M.push(demoP([[192, 80], [248, 80], [248, 114], [192, 114]], 'red', 0.6, { strokeColor: '#c62828' }));
  M.push(demoT(196, 118, '3号楼（起火建筑）', 3.8, { color: '#c62828', bold: true }));
  M.push(demoP([[192, 186], [250, 186], [250, 214], [192, 214]], 'gray', 0.4));
  M.push(demoT(213, 197, '4号楼', 4.2));
  M.push(demoP([[192, 228], [250, 228], [250, 256], [192, 256]], 'gray', 0.4));
  M.push(demoT(213, 239, '5号楼', 4.2));
  M.push(demoP([[58, 188], [120, 188], [120, 214], [58, 214]], 'gray', 0.4));
  M.push(demoT(73, 198, '沿街商铺', 4.2));
  M.push(demoP([[134, 188], [180, 188], [180, 210], [134, 210]], 'gray', 0.4));
  M.push(demoT(140, 195, '社区服务站', 3.5));
  M.push({ id: uid(), type: 'fire', x: 220, y: 97, r: 6.5, rot: 0.2, points: 12, seed: 17 });
  M.push(demoT(200, 168, '小区大门', 3.5));
  M.push(demoT(30, 40, '↑ 往市区', 3.6, { color: '#444' }));
  M.push({ id: uid(), type: 'scalebar', x: 32, y: 270, meters: 10, segments: 5, height: 2.4 });
  M.push({ id: uid(), type: 'compass', x: 334, y: 100, size: 32, rot: 0 });
  M.push({ id: uid(), type: 'legend', x: 300, y: 193, w: 110, h: 84, title: '图 例', scaleText: '1:100',
    location: '某小区3号楼', unit: '××消防救援大队', drafter: '王工', reviewer: '李工', date: dateStr });

  const timeline = { version: 1, events: [
    { id: uid(), time: '12-20T09:12:00.000', content: '接到报警：某小区 3 栋 2 单元 501 室发生火灾。', source: '接警记录' },
    { id: uid(), time: '12-20T09:26:00.000', content: '消防救援力量到达现场，起火建筑为 6 层砖混住宅，着火部位位于 5 层 501 室。', source: '现场勘验' },
    { id: uid(), time: '12-20T09:40:00.000', content: '现场明火扑灭，过火面积约 18.9 ㎡，无人员伤亡。', source: '现场勘验' },
    { id: uid(), time: '12-20T10:05:00.000', content: '调取小区大门、道路及楼道监控，记录起火前后人员进出情况。', source: '监控视频' },
    { id: uid(), time: '12-20T10:40:00.000', content: '询问户主及首发现场人员，制作询问笔录。', source: '询问笔录' }
  ] };
  let records = (typeof blankRecordsData === 'function') ? blankRecordsData() : { version: 1, activeInquiryId: '', activeInspectionId: '', inquiries: [], inspections: [] };
  if (typeof blankInquiryRecord === 'function' && typeof blankInspectionRecord === 'function') {
    const rq = blankInquiryRecord(1);
    Object.assign(rq, { unitShort: 'XX区', place: 'XX区消防救援局询问室', timeStart: '2025-03-14T14:55', timeEnd: '2025-03-14T15:56', name: '李某某', gender: '男', age: '53', birth: '1972年01月01日', idType: '居民身份证', idNo: '320102197201010013', hukou: '某省某市某区某路1号', isNpc: '否', address: '某市某区某小区1栋1单元101室', phone: '13800000000', caseDesc: '2025年2月25日13时29分某区某公司发生火灾事故', qa: [{ q: '你单位以前是否受过消防行政处罚？', a: '没有。' }, { q: '你在什么单位工作？担任什么职务？主要工作职责是什么？', a: '我在某公司工作，负责日常消防安全管理工作。' }] });
    const ri = blankInspectionRecord(1);
    Object.assign(ri, { unitShort: 'XX区', place: '某小区3栋2单元501室', timeStart: '2026-10-15T09:20', timeEnd: '2026-10-15T11:30', alarmTime: '2026-10-15T09:05', personnel: [{ name: '张某某', unit: '', duty: '副局长' }, { name: '王某某', unit: '', duty: '中级专业技术职务' }], tempLow: '12', tempHigh: '21', windDir: '东北', windLevel: '2', intro: '2026年10月15日9时05分，接119指挥中心传警称：某小区3栋2单元501室发生火灾。XX区消防救援局对起火现场进行封闭，张贴了《封闭火灾现场公告》，XX区消防救援局工作人员对现场进行勘验，勘验在自然光和辅助照明下进行，采用向心法、逐层法进行勘验，勘验情况记录如下：', env: '火灾发生于某小区3栋2单元501室。该建筑为坐北朝南6层砖混结构多层民用住宅，一梯两户布局。', prelim: '501室为两室一厅一厨一卫格局，入户门设于南侧，过火区域主要集中在西侧次卧。', detail: '西侧次卧内床铺、衣柜过火烧损，墙面烟熏痕迹明显，顶部抹灰层局部脱落。', special: '对次卧西侧墙面插座及电气线路进行专项勘验，未见明显一次短路熔痕。' });
    records.inquiries = [rq]; records.inspections = [ri]; records.activeInquiryId = rq.id; records.activeInspectionId = ri.id;
  }
  return { version: 1, projectName: '示例项目（某小区3栋2单元501室火灾）', paper: 'A3', activePage: 'plan', pages: { plan, map }, timeline, records };
}
