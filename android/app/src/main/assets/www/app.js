'use strict';

/* ======================================================================
 * 特控火调勘查通 · 安卓版 移动端 UI
 * - 通过本机回环服务 /api/app/* 与 Android 原生层交互（避免 Binder 大小限制）
 * - 项目 JSON 与 PC 端 v3.x 兼容；局域网协议与 PC 端 lan_share.py 一致
 * ====================================================================== */

const TOKEN = (document.querySelector('meta[name="tk-token"]') || {}).content || '';
const APP_COPYRIGHT = '© 2026 Teko（特控）版权所有  作者：刘灿';
const SOURCES = ['接警记录', '现场勘验', '询问笔录', '监控视频', '证人证言', '物证鉴定', '书证', '视频分析', '其他'];

const ST = {
  view: 'home', tab: 'overview',
  projects: [], info: null, lan: null, settings: null,
  curId: null, curMeta: null, proj: null, baseRev: null,
  dirty: false, saving: false, saveTimer: null, savedAt: 0,
  drawPage: 'plan', drawCache: {}, drawLoadingFor: null, zoom: 1,
  modal: false, photoModalId: null, viewerSeq: 0, viewerPending: {}, lastLanSig: '',
  sketch: null, thumbs: {}, kpAudio: null, kpRecording: false, kpRecTimer: null, kpRecStartedAt: 0,
  recSeg: 'inquiry', recKind: 'inquiry', recEditId: '',
  compassTimer: null, compassSeq: 0
};

/* ------------------------------ 基础工具 ------------------------------ */
function $(id){ return document.getElementById(id); }
function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c])); }
function pad2(n){ return String(n).padStart(2, '0'); }
function fmtDateTime(ms){ if (!ms) return '—'; const d = new Date(Number(ms)); if (isNaN(d.getTime())) return '—'; return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
function fmtShort(ms){ if (!ms) return ''; const d = new Date(Number(ms)); if (isNaN(d.getTime())) return ''; return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
function fmtHM(ms){ if (!ms) return ''; const d = new Date(Number(ms)); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds()); }
function fmtBytes(n){ n = Number(n) || 0; if (n < 1024) return n + ' B'; if (n < 1048576) return (n / 1024).toFixed(1) + ' KB'; return (n / 1048576).toFixed(1) + ' MB'; }
function safeFilename(s){ return String(s || '导出文件').replace(/[\\/:*?"<>|\r\n\t]/g, '_').replace(/^[. ]+|[. ]+$/g, '').slice(0, 100) || '导出文件'; }
function newLocalId(prefix){ return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
function errText(e){ return (e && e.message) ? e.message : String(e || '未知错误'); }

async function api(action, args){
  const res = await fetch('/api/app/' + action, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-TK-Token': TOKEN },
    body: JSON.stringify(args || {})
  });
  if (res.status === 403) throw new Error('本机会话已失效，请重新打开应用');
  let data;
  try { data = await res.json(); } catch (e) { throw new Error('本机服务响应异常'); }
  return data;
}

function toast(msg, isErr){
  const box = $('toastRoot');
  if (!box) return;
  const el = document.createElement('div');
  el.className = 'toast' + (isErr ? ' err' : '');
  el.textContent = String(msg == null ? '' : msg);
  box.appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => { try { el.remove(); } catch (e) {} }, 260); }, 2800);
  while (box.children.length > 3) box.removeChild(box.firstChild);
}

/* ------------------------------ 弹层 ------------------------------ */
let modalResolve = null;
let modalAfterClose = null;

function openModal(html, opts){
  opts = opts || {};
  ST.modal = true;
  modalAfterClose = opts.onClose || null;
  const sheetCls = 'modal-sheet' + (opts.cls ? ' ' + opts.cls : '');
  $('modalRoot').innerHTML = '<div class="modal-mask" data-act="modal-mask"><div class="' + sheetCls + '" role="dialog" aria-modal="true">' + html + '</div></div>';
  if (opts.focus !== false) {
    const inp = document.querySelector('#modalRoot input:not([type=checkbox]), #modalRoot textarea, #modalRoot select');
    if (inp) setTimeout(() => { try { inp.focus(); } catch (e) {} }, 90);
  }
}
function closeModal(result){
  revokeVideoBlob();
  if (ST.kpRecording) {
    ST.kpRecording = false; stopKpTimer();
    try { api('recordStop', { discard: true }).catch(() => {}); } catch (e) {}
  }
  ST.modal = false;
  $('modalRoot').innerHTML = '';
  const r = modalResolve; modalResolve = null;
  if (r) { try { r(result === undefined ? null : result); } catch (e) {} }
  if (modalAfterClose) { const f = modalAfterClose; modalAfterClose = null; try { f(); } catch (e) {} }
}
function modalHead(title){ return '<div class="modal-head"><h3>' + esc(title) + '</h3><button type="button" class="icon-btn" data-act="modal-close" aria-label="关闭">✕</button></div>'; }
function modalFoot(inner){ return '<div class="modal-foot">' + inner + '</div>'; }
function field(label, inner){ return '<label class="field"><span class="field-label">' + esc(label) + '</span>' + inner + '</label>'; }

function confirmBox(title, message, okText, cancelText){
  return new Promise(resolve => {
    modalResolve = resolve;
    openModal(modalHead(title) + '<div class="modal-body"><p class="modal-msg">' + esc(message).replace(/\n/g, '<br>') + '</p></div>' +
      modalFoot('<button type="button" class="btn" data-act="modal-cancel">' + esc(cancelText || '取消') + '</button><button type="button" class="btn primary" data-act="modal-ok">' + esc(okText || '确定') + '</button>'), { focus: false });
  });
}
function promptBox(title, label, def, opts){
  opts = opts || {};
  return new Promise(resolve => {
    modalResolve = resolve;
    openModal(modalHead(title) + '<div class="modal-body">' +
      '<label class="field-label">' + esc(label) + '</label>' +
      '<input id="promptInput" class="input" type="text" value="' + esc(def || '') + '" placeholder="' + esc(opts.placeholder || '') + '" autocomplete="off">' +
      (opts.hint ? '<p class="hint">' + esc(opts.hint) + '</p>' : '') +
      '</div>' + modalFoot('<button type="button" class="btn" data-act="prompt-cancel">取消</button><button type="button" class="btn primary" data-act="prompt-ok">确定</button>'));
    const inp = $('promptInput');
    if (inp) inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submitPrompt(); } });
  });
}
function submitPrompt(){ const inp = $('promptInput'); closeModal(inp ? inp.value : null); }

function conflictDialog(res){
  return new Promise(resolve => {
    modalResolve = resolve;
    openModal(modalHead('共享项目版本冲突') +
      '<div class="modal-body"><p class="modal-msg">共享项目已被其他设备更新到第 ' + esc(res && res.shareRev != null ? res.shareRev : '?') + ' 版，本机修改基于旧版本。</p>' +
      '<p class="hint">为避免覆盖他人修改：建议重新加载最新版本（本机未上传的修改会丢弃）；如确认本机内容有效，也可覆盖保存为新版本。</p></div>' +
      '<div class="modal-foot col"><button type="button" class="btn primary" data-act="conflict-reload">重新加载最新版本（推荐）</button>' +
      '<button type="button" class="btn danger-ghost" data-act="conflict-overwrite">仍然覆盖保存</button>' +
      '<button type="button" class="btn" data-act="modal-close">取消</button></div>', { focus: false });
  });
}

/* ------------------------------ 项目 JSON 辅助 ------------------------------ */
function ensureMobile(p){
  if (!p) return { unit: '', address: '', fireTime: '', investigator: '', notes: '', photos: [], sketches: [], keyPoints: [], videos: [] };
  p.appMeta = (p.appMeta && typeof p.appMeta === 'object') ? p.appMeta : {};
  let m = p.appMeta.mobile;
  if (!m || typeof m !== 'object') m = p.appMeta.mobile = {};
  ['unit', 'address', 'fireTime', 'investigator', 'notes'].forEach(k => { if (typeof m[k] !== 'string') m[k] = ''; });
  if (!Array.isArray(m.photos)) m.photos = [];
  if (!Array.isArray(m.sketches)) m.sketches = [];
  if (!Array.isArray(m.keyPoints)) m.keyPoints = [];
  if (!Array.isArray(m.videos)) m.videos = [];
  return m;
}
function getEvents(p){ const tl = p && p.timeline; return (tl && Array.isArray(tl.events)) ? tl.events.filter(e => e && typeof e === 'object') : []; }
function normTimelineTime(t){
  let s = String(t == null ? '' : t).trim().replace(/\//g, '-').replace(' ', 'T');
  if (!s) return '';
  const m = s.match(/^(?:\d{4}-)?(\d{1,2})-(\d{1,2})(?:T(\d{1,2}):(\d{1,2})(?::(\d{1,2})(?:\.(\d{1,3}))?)?)?/);
  if (m) {
    const pad = (n, w) => String(n == null ? 0 : n).padStart(w || 2, '0').slice(0, w || 2);
    let ms = m[6] || ''; while (ms.length < 3) ms += '0';
    return pad(m[1]) + '-' + pad(m[2]) + 'T' + pad(m[3]) + ':' + pad(m[4]) + ':' + pad(m[5]) + '.' + ms.slice(0, 3);
  }
  return s;
}
function fmtTimeline(t){
  const s = String(t || '');
  const m = s.match(/^(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return s;
  const sec = (m[5] && m[5] !== '00') ? ':' + m[5] : '';
  return m[1] + '-' + m[2] + ' ' + m[3] + ':' + m[4] + sec;
}
function toDisplayTime(norm){
  const m = String(norm || '').match(/^(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return norm || '';
  return m[1] + '-' + m[2] + ' ' + m[3] + ':' + m[4] + ((m[5] && m[5] !== '00') ? ':' + m[5] : '');
}
function nowDisplayTime(){ const d = new Date(); return pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
function compareEvents(a, b){
  const ta = normTimelineTime(a && a.time), tb = normTimelineTime(b && b.time);
  const ka = ta ? '0' + ta : '1', kb = tb ? '0' + tb : '1';
  return ka < kb ? -1 : ka > kb ? 1 : 0;
}

/* ------------------------------ 手机做笔录（询问笔录 / 勘验笔录，与电脑端 records 格式一致） ------------------------------ */
function ensureRecords(p){
  if (!p || typeof p !== 'object') return { version: 1, activeInquiryId: '', activeInspectionId: '', inquiries: [], inspections: [] };
  let r = p.records;
  if (!r || typeof r !== 'object' || Array.isArray(r)) r = p.records = { version: 1, activeInquiryId: '', activeInspectionId: '', inquiries: [], inspections: [] };
  r.version = 1;
  if (!Array.isArray(r.inquiries)) r.inquiries = [];
  if (!Array.isArray(r.inspections)) r.inspections = [];
  return r;
}
function recStr(v){ return v == null ? '' : String(v); }
function blankInquiryRec(seq){
  return { id: newLocalId('r'), seq: parseInt(seq, 10) > 0 ? parseInt(seq, 10) : 1, unitShort: '', unitSuffix: '消防救援局', timeStart: '', timeEnd: '', place: '', askerUnit: '', recorderUnit: '', name: '', gender: '', age: '', birth: '', idType: '居民身份证', idNo: '', hukou: '', isNpc: '否', address: '', phone: '', sameAddr: false, caseDesc: '', includeRights: true, includeClosing: true, tailMode: 'page', customHeader: {}, qa: [{ q: '你单位以前是否受过消防行政处罚？', a: '没有。' }] };
}
function blankInspectionRec(seq){
  return { id: newLocalId('r'), seq: parseInt(seq, 10) > 0 ? parseInt(seq, 10) : 1, unitShort: '', unitSuffix: '消防救援局', timeStart: '', timeEnd: '', place: '', alarmTime: '', personnel: [{ name: '', unit: '', duty: '' }], weather: '晴', tempLow: '', tempHigh: '', windDir: '', windLevel: '', intro: '', env: '', prelim: '', detail: '', special: '', witnessRows: 1 };
}
function normInquiryRec(r, idx){
  const b = blankInquiryRec((r && r.seq) || idx + 1);
  const o = Object.assign(b, r || {});
  o.id = recStr(o.id) || b.id; o.seq = Math.max(1, parseInt(o.seq, 10) || idx + 1);
  o.unitSuffix = recStr(o.unitSuffix) || '消防救援局';
  o.includeRights = o.includeRights !== false; o.includeClosing = o.includeClosing !== false;
  o.tailMode = o.tailMode === 'content' ? 'content' : 'page';
  o.isNpc = o.isNpc === '是' ? '是' : '否';
  o.idType = recStr(o.idType) || '居民身份证';
  o.sameAddr = o.sameAddr === true;
  if (!o.customHeader || typeof o.customHeader !== 'object' || Array.isArray(o.customHeader)) o.customHeader = {};
  o.qa = (Array.isArray(o.qa) ? o.qa : []).filter(x => x && typeof x === 'object').map(x => ({ q: recStr(x.q), a: recStr(x.a) }));
  if (!o.qa.length) o.qa = [{ q: '', a: '' }];
  return o;
}
function normInspectionRec(r, idx){
  const b = blankInspectionRec((r && r.seq) || idx + 1);
  const o = Object.assign(b, r || {});
  o.id = recStr(o.id) || b.id; o.seq = Math.max(1, parseInt(o.seq, 10) || idx + 1);
  o.unitSuffix = recStr(o.unitSuffix) || '消防救援局';
  o.witnessRows = Math.min(3, Math.max(1, parseInt(o.witnessRows, 10) || 1));
  o.personnel = (Array.isArray(o.personnel) ? o.personnel : []).filter(x => x && typeof x === 'object').map(x => ({ name: recStr(x.name), unit: recStr(x.unit), duty: recStr(x.duty) }));
  if (!o.personnel.length) o.personnel = [{ name: '', unit: '', duty: '' }];
  return o;
}
function recordsEnsure(p){
  const r = ensureRecords(p);
  r.inquiries = r.inquiries.map((x, i) => normInquiryRec(x, i));
  r.inspections = r.inspections.map((x, i) => normInspectionRec(x, i));
  if (!r.inquiries.some(x => x.id === r.activeInquiryId)) r.activeInquiryId = r.inquiries[0] ? r.inquiries[0].id : '';
  if (!r.inspections.some(x => x.id === r.activeInspectionId)) r.activeInspectionId = r.inspections[0] ? r.inspections[0].id : '';
  return r;
}
function recFind(kind, id){
  if (!ST.proj || !id) return null;
  const r = ensureRecords(ST.proj);
  const list = kind === 'inspection' ? r.inspections : r.inquiries;
  return list.find(x => x && x.id === id) || null;
}
function recSelOpts(opts, cur){ return opts.map(o => '<option value="' + esc(o[0]) + '"' + (o[0] === cur ? ' selected' : '') + '>' + esc(o[1]) + '</option>').join(''); }
function recFmtShortTime(v){ const s = String(v || '').replace('T', ' '); return s ? s.slice(0, 16) : ''; }
function recCheckRow(label, key, rec){
  return '<label style="display:flex;align-items:center;gap:10px;padding:8px 2px;font-size:14px"><input type="checkbox" data-rec-field="' + key + '" data-rec-id="' + esc(rec.id) + '"' + (rec[key] ? ' checked' : '') + '><span>' + esc(label) + '</span></label>';
}
function recordsHtml(p){
  const r = recordsEnsure(p);
  if (ST.recEditId) {
    const rec = recFind(ST.recKind, ST.recEditId);
    if (rec) return ST.recKind === 'inspection' ? recInspEditHtml(rec) : recInqEditHtml(rec);
    ST.recEditId = '';
  }
  const seg = ST.recSeg === 'inspection' ? 'inspection' : 'inquiry';
  const list = seg === 'inspection' ? r.inspections : r.inquiries;
  const head = '<div class="seg"><button type="button" class="' + (seg === 'inquiry' ? 'active' : '') + '" data-act="rec-seg" data-seg="inquiry">询问笔录 ' + r.inquiries.length + '</button><button type="button" class="' + (seg === 'inspection' ? 'active' : '') + '" data-act="rec-seg" data-seg="inspection">勘验笔录 ' + r.inspections.length + '</button></div>';
  const addBtn = '<div class="btn-row" style="margin:10px 0"><button type="button" class="btn primary block" data-act="rec-add" data-kind="' + seg + '">＋ 新建' + (seg === 'inspection' ? '勘验笔录' : '询问笔录') + '</button></div>';
  const cards = list.length ? list.map((rec, i) => {
    const title = seg === 'inspection' ? (rec.place || rec.unitShort || ('现场勘验笔录 ' + (i + 1))) : ((rec.name || '未填写被询问人') + ' · 第 ' + rec.seq + ' 次');
    const l1 = seg === 'inspection' ? ([rec.timeStart ? recFmtShortTime(rec.timeStart) : '', rec.place || ''].filter(Boolean).join(' · ') || '时间 / 地点未填') : ([rec.timeStart ? recFmtShortTime(rec.timeStart) : '', rec.place || ''].filter(Boolean).join(' · ') || '时间 / 地点未填');
    const l2 = seg === 'inspection' ? ('参加人员：' + (((rec.personnel || []).map(x => x.name).filter(Boolean)).join('、') || '未填') + ' · 细项 ' + String(rec.detail || '').length + ' 字') : ('手机：' + (rec.phone || '未填') + ' · 问答 ' + (rec.qa || []).length + ' 条');
    return '<div class="card"><div class="card-title">' + esc(title) + '</div><div class="kv"><span>' + (seg === 'inspection' ? '时间地点' : '询问时间') + '</span><b>' + esc(l1) + '</b></div><div class="kv"><span>' + (seg === 'inspection' ? '人员摘要' : '被询问人') + '</span><b>' + esc(l2) + '</b></div>' +
      '<div class="btn-row" style="margin-top:8px"><button type="button" class="btn small primary" data-act="rec-edit" data-kind="' + seg + '" data-id="' + esc(rec.id) + '">编辑</button><button type="button" class="btn small" data-act="rec-del" data-kind="' + seg + '" data-id="' + esc(rec.id) + '">删除</button></div></div>';
  }).join('') : '<div class="empty small"><div class="empty-ico">📝</div><div class="empty-title">还没有' + (seg === 'inspection' ? '勘验笔录' : '询问笔录') + '</div><div class="empty-sub">在手机上直接做笔录，回传电脑端后可继续编辑并导出 Word / PDF。</div></div>';
  const hint = '<p class="hint">手机笔录保存在项目 records 中（与电脑端 v3.x 完全兼容），随 .fsp 导出 / 微信分享 / 局域网导出与共享同步回传电脑端；电脑端「询问笔录 / 勘验笔录」页可直接继续编辑、套用模板并导出 Word / PDF。记录报告 HTML 会附笔录清单。未联网、不上传云端。</p>';
  return head + addBtn + cards + hint;
}
function recEditHead(title, kind){
  return '<div class="btn-row" style="margin-bottom:8px"><button type="button" class="btn" data-act="rec-back">‹ 返回笔录列表</button><button type="button" class="btn primary" data-act="rec-done">完成并保存</button></div><div class="card"><div class="card-title">' + esc(title) + '</div><p class="hint">编辑内容会随输入实时写入项目并自动保存，无需手动保存；点「完成并保存」返回列表。</p></div>';
}
function recInqEditHtml(rec){
  const rid = esc(rec.id);
  const inp = (label, key, ph, type) => field(label, '<input class="input" type="' + (type || 'text') + '" data-rec-field="' + key + '" data-rec-id="' + rid + '" value="' + esc(rec[key] || '') + '" placeholder="' + esc(ph || '') + '"' + (key === 'address' && rec.sameAddr ? ' readonly' : '') + '>');
  const sel = (label, key, opts) => field(label, '<select class="input" data-rec-field="' + key + '" data-rec-id="' + rid + '">' + recSelOpts(opts, rec[key] || '') + '</select>');
  const ta = (label, key, rows, ph) => field(label, '<textarea class="textarea" rows="' + (rows || 3) + '" data-rec-field="' + key + '" data-rec-id="' + rid + '" placeholder="' + esc(ph || '') + '">' + esc(rec[key] || '') + '</textarea>');
  const qaHtml = (rec.qa || []).map((x, qi) => '<div class="card" style="padding:10px">' + field('问 ' + (qi + 1), '<textarea class="textarea" rows="2" data-rec-qa="' + qi + '" data-rec-qa-field="q" placeholder="提问内容…">' + esc(x.q || '') + '</textarea>') + field('答 ' + (qi + 1), '<textarea class="textarea" rows="2" data-rec-qa="' + qi + '" data-rec-qa-field="a" placeholder="回答内容…">' + esc(x.a || '') + '</textarea>') + '<div class="btn-row" style="margin-top:6px"><button type="button" class="btn small" data-act="rec-qa-del" data-idx="' + qi + '">删除此问</button></div></div>').join('');
  return recEditHead('编辑询问笔录 · ' + (rec.name || '未填写被询问人') + ' · 第 ' + rec.seq + ' 次', 'inquiry') +
    '<div class="card"><div class="card-title">办案单位与时间地点</div>' +
      field('消防救援机构简称（如 XX区 / XX市）', '<input class="input" data-rec-field="unitShort" data-rec-id="' + rid + '" value="' + esc(rec.unitShort || '') + '" placeholder="XX区">') +
      inp('机构后缀（默认 消防救援局）', 'unitSuffix', '消防救援局') +
      inp('询问开始时间', 'timeStart', '', 'datetime-local') + inp('询问结束时间', 'timeEnd', '', 'datetime-local') +
      inp('询问地点', 'place', '如：XX消防救援站询问室 / 现场指挥所') +
      inp('询问人单位', 'askerUnit', '如：XX区消防救援大队') + inp('记录人单位', 'recorderUnit', '如：XX区消防救援大队') +
    '</div>' +
    '<div class="card"><div class="card-title">被询问人信息</div>' +
      inp('姓名', 'name', '被询问人姓名') +
      sel('性别', 'gender', [['', '（请选择）'], ['男', '男'], ['女', '女']]) +
      inp('年龄', 'age', '周岁') + inp('出生日期', 'birth', '如 1990年01月01日') +
      sel('身份证件种类', 'idType', [['居民身份证', '居民身份证'], ['护照', '护照'], ['军官证', '军官证'], ['其他', '其他']]) +
      inp('证件号码', 'idNo', '身份证号等') +
      inp('户籍地', 'hukou', '户籍所在地') +
      recCheckRow('现住址与户籍地相同', 'sameAddr', rec) +
      inp('现住址', 'address', '现居住地址') +
      inp('联系电话', 'phone', '手机号码') +
      sel('是否人大代表', 'isNpc', [['否', '否'], ['是', '是']]) +
    '</div>' +
    '<div class="card"><div class="card-title">案件说明与版式选项</div>' +
      ta('案件基本情况 / 询问事由', 'caseDesc', 3, '简要写明火灾时间、地点、起火单位等') +
      recCheckRow('包含权利义务告知', 'includeRights', rec) +
      recCheckRow('包含结尾确认语（以上说的是否属实…）', 'includeClosing', rec) +
      sel('签名页版式', 'tailMode', [['page', '签名页另起一页'], ['content', '签名紧随正文']]) +
    '</div>' +
    '<div class="card"><div class="card-title">问答记录（' + (rec.qa || []).length + ' 条）</div>' + qaHtml + '<div class="btn-row" style="margin-top:8px"><button type="button" class="btn primary block" data-act="rec-qa-add">＋ 添加一问一答</button></div></div>' +
    '<div class="btn-row" style="margin:10px 0"><button type="button" class="btn" data-act="rec-back">‹ 返回笔录列表</button><button type="button" class="btn primary" data-act="rec-done">完成并保存</button></div>';
}
function recInspEditHtml(rec){
  const rid = esc(rec.id);
  const inp = (label, key, ph, type) => field(label, '<input class="input" type="' + (type || 'text') + '" data-rec-field="' + key + '" data-rec-id="' + rid + '" value="' + esc(rec[key] || '') + '" placeholder="' + esc(ph || '') + '">');
  const sel = (label, key, opts) => field(label, '<select class="input" data-rec-field="' + key + '" data-rec-id="' + rid + '">' + recSelOpts(opts, rec[key] || '') + '</select>');
  const ta = (label, key, rows, ph) => field(label, '<textarea class="textarea" rows="' + (rows || 3) + '" data-rec-field="' + key + '" data-rec-id="' + rid + '" placeholder="' + esc(ph || '') + '">' + esc(rec[key] || '') + '</textarea>');
  const perHtml = (rec.personnel || []).map((x, pi) => '<div class="card" style="padding:10px"><div class="card-title" style="margin-bottom:4px">参加勘验人员 ' + (pi + 1) + '</div>' +
    field('姓名', '<input class="input" data-rec-person="' + pi + '" data-rec-person-field="name" value="' + esc(x.name || '') + '" placeholder="姓名">') +
    field('单位', '<input class="input" data-rec-person="' + pi + '" data-rec-person-field="unit" value="' + esc(x.unit || '') + '" placeholder="单位">') +
    field('职务 / 职称', '<input class="input" data-rec-person="' + pi + '" data-rec-person-field="duty" value="' + esc(x.duty || '') + '" placeholder="如：大队长 / 参谋">') +
    '<div class="btn-row" style="margin-top:6px"><button type="button" class="btn small" data-act="rec-person-del" data-idx="' + pi + '">删除此人员</button></div></div>').join('');
  return recEditHead('编辑勘验笔录 · ' + (rec.place || rec.unitShort || '现场勘验笔录'), 'inspection') +
    '<div class="card"><div class="card-title">办案单位与勘验时间地点</div>' +
      inp('消防救援机构简称（如 XX区 / XX市）', 'unitShort', 'XX区') +
      inp('机构后缀（默认 消防救援局）', 'unitSuffix', '消防救援局') +
      inp('勘验开始时间', 'timeStart', '', 'datetime-local') + inp('勘验结束时间', 'timeEnd', '', 'datetime-local') +
      inp('接警时间', 'alarmTime', '', 'datetime-local') +
      inp('勘验地点', 'place', '如：XX区某小区3栋2单元501室') +
    '</div>' +
    '<div class="card"><div class="card-title">气象条件</div>' +
      sel('天气', 'weather', [['晴', '晴'], ['多云', '多云'], ['阴', '阴'], ['小雨', '小雨'], ['中雨', '中雨'], ['大雨', '大雨'], ['雪', '雪'], ['雾', '雾'], ['其他', '其他']]) +
      inp('最低气温（℃）', 'tempLow', '如 12') + inp('最高气温（℃）', 'tempHigh', '如 21') +
      inp('风向', 'windDir', '如 东北') + inp('风力（级）', 'windLevel', '如 2') +
      sel('见证人人数（末尾签字行）', 'witnessRows', [['1', '1 人'], ['2', '2 人'], ['3', '3 人']]) +
    '</div>' +
    '<div class="card"><div class="card-title">参加勘验人员（' + (rec.personnel || []).length + ' 人）</div>' + perHtml + '<div class="btn-row" style="margin-top:8px"><button type="button" class="btn primary block" data-act="rec-person-add">＋ 添加人员</button></div></div>' +
    '<div class="card"><div class="card-title">勘验记录</div>' +
      ta('勘验情况（接警、封闭现场等导语）', 'intro', 4, '接 119 指挥中心传警称……对起火现场进行封闭并勘验，勘验情况记录如下：') +
      ta('（一）环境勘验', 'env', 4) +
      ta('（二）初步勘验', 'prelim', 4) +
      '<div class="btn-row" style="margin:4px 0 8px"><button type="button" class="btn small" data-act="rec-insert-kp">插入关键点要点到「（三）细项勘验」</button></div>' +
      ta('（三）细项勘验', 'detail', 6) +
      ta('（四）专项勘验', 'special', 4) +
    '</div>' +
    '<div class="btn-row" style="margin:10px 0"><button type="button" class="btn" data-act="rec-back">‹ 返回笔录列表</button><button type="button" class="btn primary" data-act="rec-done">完成并保存</button></div>';
}
function applyRecInput(el){
  if (!el || !el.dataset || ST.view !== 'project' || !ST.proj) return false;
  const rf = el.dataset.recField;
  if (rf) {
    const rec = recFind(ST.recKind, el.dataset.recId);
    if (!rec) return false;
    if (el.type === 'checkbox') rec[rf] = !!el.checked; else rec[rf] = el.value;
    if (rf === 'sameAddr') {
      const addr = document.querySelector('[data-rec-field="address"]');
      if (rec.sameAddr) { rec.address = rec.hukou || ''; if (addr) { addr.value = rec.address; addr.readOnly = true; } }
      else if (addr) { addr.readOnly = false; }
    }
    if (rf === 'hukou' && rec.sameAddr) { rec.address = rec.hukou || ''; const addr = document.querySelector('[data-rec-field="address"]'); if (addr) addr.value = rec.address; }
    scheduleSave(); return true;
  }
  const rq = el.dataset.recQa;
  if (rq != null && el.dataset.recQaField) {
    const rec = recFind('inquiry', ST.recEditId); const row = rec && rec.qa[parseInt(rq, 10)];
    if (!row) return false;
    row[el.dataset.recQaField] = el.value; scheduleSave(); return true;
  }
  const rp = el.dataset.recPerson;
  if (rp != null && el.dataset.recPersonField) {
    const rec = recFind('inspection', ST.recEditId); const row = rec && rec.personnel[parseInt(rp, 10)];
    if (!row) return false;
    row[el.dataset.recPersonField] = el.value; scheduleSave(); return true;
  }
  return false;
}
async function addRecordFlow(kind){
  const k = kind === 'inspection' ? 'inspection' : 'inquiry';
  const r = recordsEnsure(ST.proj);
  const list = k === 'inspection' ? r.inspections : r.inquiries;
  const rec = k === 'inspection' ? blankInspectionRec(list.length + 1) : blankInquiryRec(list.length + 1);
  const m = ensureMobile(ST.proj);
  if (m.unit && !rec.unitShort) rec.unitShort = String(m.unit).slice(0, 20);
  if (m.address && !rec.place && k === 'inspection') rec.place = m.address;
  list.push(rec);
  if (k === 'inspection') r.activeInspectionId = rec.id; else r.activeInquiryId = rec.id;
  ST.recKind = k; ST.recEditId = rec.id; ST.recSeg = k;
  scheduleSave(); render(); window.scrollTo(0, 0);
}
async function delRecordFlow(kind, id){
  const k = kind === 'inspection' ? 'inspection' : 'inquiry';
  const r = recordsEnsure(ST.proj);
  const list = k === 'inspection' ? r.inspections : r.inquiries;
  const rec = list.find(x => x.id === id); if (!rec) return;
  const title = k === 'inspection' ? (rec.place || '现场勘验笔录') : ((rec.name || '未填写被询问人') + ' · 第 ' + rec.seq + ' 次');
  const ok = await confirmBox('删除笔录', '确定删除这份' + (k === 'inspection' ? '勘验笔录' : '询问笔录') + '吗？\n\n' + title, '删除', '取消');
  if (!ok) return;
  if (k === 'inspection') r.inspections = r.inspections.filter(x => x.id !== id); else r.inquiries = r.inquiries.filter(x => x.id !== id);
  if (ST.recEditId === id) ST.recEditId = '';
  render(); await flushSave(true); toast('已删除笔录');
}

/* ------------------------------ 数据加载 / 保存 ------------------------------ */
async function loadProjects(){
  try { const r = await api('projectsList', {}); if (r && r.ok) ST.projects = r.projects || []; } catch (e) {}
}
async function loadSettings(){
  try {
    const r = await api('settingsGet', {});
    if (r && r.ok) { ST.settings = r; if (r.lan) ST.lan = r.lan; if (ST.info) ST.info.peerName = r.peerName || ST.info.peerName; }
  } catch (e) {}
}
function saveStateText(){
  if (ST.saving) return '保存中…';
  if (ST.dirty) return '未保存修改';
  return ST.savedAt ? ('已自动保存 ' + fmtHM(ST.savedAt)) : '已保存';
}
function updateSaveIndicator(){ const el = $('saveState'); if (el) el.textContent = saveStateText(); }
function scheduleSave(){
  if (!ST.curId) return;
  ST.dirty = true; updateSaveIndicator();
  clearTimeout(ST.saveTimer);
  ST.saveTimer = setTimeout(() => { ST.saveTimer = null; saveProject(false); }, 900);
}
async function flushSave(force){
  clearTimeout(ST.saveTimer); ST.saveTimer = null;
  if (!ST.curId || !ST.proj) return;
  for (let i = 0; i < 40 && ST.saving; i++) await new Promise(r => setTimeout(r, 50));
  if (force) ST.dirty = true;
  if (ST.dirty) await saveProject(false);
}
async function saveProject(force){
  if (!ST.curId || !ST.proj) return false;
  if (ST.saving) { ST.dirty = true; return false; }
  clearTimeout(ST.saveTimer); ST.saveTimer = null;
  ST.saving = true; ST.dirty = false; updateSaveIndicator();
  let retry = null;
  try {
    const m = ensureMobile(ST.proj);
    m.updatedAt = Date.now();
    const res = await api('projectSave', { id: ST.curId, text: JSON.stringify(ST.proj), baseRev: ST.baseRev, force: !!force });
    if (res && res.conflict) {
      ST.saving = false;
      retry = await conflictDialog(res);
      if (retry === 'reload') {
        const lr = await api('projectLoad', { id: ST.curId });
        if (lr && lr.ok) {
          try { ST.proj = JSON.parse(lr.text); } catch (e) {}
          ensureMobile(ST.proj);
          ST.curMeta = lr; ST.baseRev = lr.shared ? (lr.shareRev || 0) : null;
          ST.dirty = false; ST.savedAt = lr.updatedAt || 0; ST.drawCache = {};
          toast('已重新加载共享最新版本');
          render();
        } else toast('重新加载失败：' + ((lr && lr.error) || '未知错误'), true);
        return false;
      }
    } else if (res && res.ok) {
      if (res.shareRev != null) {
        ST.curMeta.shareRev = res.shareRev; ST.curMeta.shared = !!res.shared;
        if (res.shared) ST.baseRev = res.shareRev;
      }
      ST.savedAt = res.modified || Date.now();
    } else {
      ST.dirty = true;
      toast('保存失败：' + ((res && res.error) || '未知错误'), true);
    }
  } catch (e) {
    ST.dirty = true;
    toast('保存失败：' + errText(e), true);
  } finally {
    ST.saving = false; updateSaveIndicator();
  }
  if (retry === 'overwrite') return await saveProject(true);
  if (ST.dirty && !ST.saving) scheduleSave();
  return true;
}

/* ------------------------------ 导航 / 渲染 ------------------------------ */
function bottomNav(active){
  const items = [['home', '项目', '▦'], ['lan', '局域网', '⇄'], ['settings', '设置', '⚙']];
  return '<nav class="bottom-nav">' + items.map(([k, label, ico]) =>
    '<button type="button" class="' + (active === k ? 'active' : '') + '" data-act="nav" data-view="' + k + '"><span class="bn-ico">' + ico + '</span><span>' + label + '</span></button>').join('') + '</nav>';
}
function render(){
  const app = $('app');
  if (!app) return;
  if (ST.view === 'project' && ST.proj) {
    app.innerHTML = projectHtml();
    if (ST.tab === 'draw') requestDrawing();
  } else if (ST.view === 'lan') {
    app.innerHTML = lanHtml();
  } else if (ST.view === 'settings') {
    app.innerHTML = settingsHtml();
  } else {
    app.innerHTML = homeHtml();
  }
  syncPhotoCompass();
}

async function goHome(){
  await flushSave();
  ST.view = 'home'; ST.curId = null; ST.curMeta = null; ST.proj = null; ST.tab = 'overview'; ST.dirty = false; ST.saving = false;
  ST.sketch = null; ST.thumbs = {}; ST.kpAudio = null; ST.kpRecording = false; stopKpTimer();
  ST.recSeg = 'inquiry'; ST.recKind = 'inquiry'; ST.recEditId = '';
  render(); window.scrollTo(0, 0);
  await loadProjects(); render();
  refreshLan(false);
}
async function switchTop(view){
  if (view === 'home') { await goHome(); return; }
  if (ST.view === 'project') await flushSave();
  ST.view = view; window.scrollTo(0, 0);
  render();
  if (view === 'lan') { await loadProjects(); refreshLan(true); }
  if (view === 'settings') { await loadSettings(); render(); }
}
async function openProject(id){
  await flushSave();
  const r = await api('projectLoad', { id });
  if (!r || !r.ok) { toast('打开失败：' + ((r && r.error) || '未知错误'), true); return; }
  let p;
  try { p = JSON.parse(r.text); } catch (e) { toast('打开失败：项目内容无效', true); return; }
  if (!p || typeof p !== 'object') { toast('打开失败：项目内容无效', true); return; }
  p.pages = (p.pages && typeof p.pages === 'object') ? p.pages : {};
  ST.curId = id; ST.curMeta = r; ST.proj = p; ensureMobile(p); recordsEnsure(p);
  ST.recSeg = 'inquiry'; ST.recKind = 'inquiry'; ST.recEditId = '';
  ST.baseRev = r.shared ? (r.shareRev || 0) : null;
  ST.dirty = false; ST.saving = false; ST.savedAt = r.updatedAt || 0;
  ST.drawCache = {}; ST.drawLoadingFor = null; ST.drawPage = 'plan'; ST.tab = 'overview'; ST.view = 'project';
  ST.sketch = null; ST.thumbs = {}; ST.kpAudio = null; ST.kpRecording = false; stopKpTimer();
  render(); window.scrollTo(0, 0);
}
async function switchTab(tab){
  if (!ST.proj) return;
  if (tab !== 'records') ST.recEditId = '';
  ST.tab = tab; render();
  if (tab === 'export') refreshLan(false);
}

/* ------------------------------ 首页 ------------------------------ */
function homeHtml(){
  const lanOn = !!(ST.lan && ST.lan.enabled);
  const projects = ST.projects || [];
  const cards = projects.map(p => {
    const m = p.mobile || {};
    const sub = [m.unit, m.address].filter(Boolean).join(' · ') || '未填写单位 / 地址';
    const badges = [];
    if (p.shared) badges.push('<span class="badge red">共享 · 第 ' + esc(p.shareRev || 0) + ' 版</span>');
    if (p.lanSource && p.lanSource.peerName) badges.push('<span class="badge blue">来自 ' + esc(p.lanSource.peerName) + '</span>');
    const th = (m.photoThumbs && m.photoThumbs[0]) ? '<div class="pc-thumb"><img src="' + m.photoThumbs[0] + '" alt=""></div>' : '';
    const ti = p.timelineInfo || {}; const si = p.statsInfo || {};
    return '<div class="card project-card" data-act="open-project" data-id="' + esc(p.id) + '">' + th +
      '<div class="pc-main"><div class="pc-name">' + esc(p.projectName || p.name || '未命名项目') + '</div>' +
      '<div class="pc-sub">' + esc(sub) + '</div>' +
      (badges.length ? '<div class="pc-badges">' + badges.join('') + '</div>' : '') +
      '<div class="pc-meta"><span>时间线 ' + esc(ti.events || 0) + '</span><span>照片 ' + esc(m.photoCount || 0) + '</span>' +
      (p.hasStats ? '<span>损失表 ' + esc(si.households || 0) + ' 户</span>' : '') +
      '<span>' + esc(fmtShort(p.modified)) + '</span></div></div>' +
      '<div class="pc-arrow">›</div></div>';
  }).join('');
  const empty = '<div class="empty"><div class="empty-ico">🔥</div><div class="empty-title">还没有火灾项目</div><div class="empty-sub">新建一个项目开始记录现场情况，或从电脑端局域网共享导入现有项目。</div></div>';
  const info = ST.info || {};
  return '<div class="page home">' +
    '<header class="hero">' +
      '<div class="hero-top"><div class="brand"><span class="brand-flame">🔥</span><div><div class="brand-name">特控火调勘查通</div><div class="brand-sub">安卓版 v' + esc(info.version || '1.0.0') + ' · 局域网协同</div></div></div>' +
      '<button type="button" class="hero-pill' + (lanOn ? ' on' : '') + '" data-act="go-lan"><i></i>' + (lanOn ? '局域网已开启' : '局域网未开启') + '</button></div>' +
      '<div class="hero-note">离线工具 · 项目数据仅保存在本机；局域网共享默认关闭，导出到局域网由您手动触发。</div>' +
      '<div class="hero-actions">' +
        '<button type="button" class="hero-btn primary" data-act="new-project"><b>＋</b><span>新建项目</span></button>' +
        '<button type="button" class="hero-btn" data-act="import-file"><b>⇩</b><span>导入项目</span></button>' +
        '<button type="button" class="hero-btn" data-act="go-lan"><b>⇄</b><span>局域网空间</span></button>' +
      '</div>' +
    '</header>' +
    '<div class="section-head"><h2>我的项目</h2><span class="muted">' + projects.length + ' 个</span></div>' +
    '<div class="card-list">' + (projects.length ? cards : empty) + '</div>' +
    '<div class="home-tip">与电脑端互通：在电脑「特控火调勘查通 → 局域网空间」开启局域网共享后，本机可发现并导入电脑共享项目；本机共享的项目也会出现在电脑的局域网空间中，可直接导入。</div>' +
    bottomNav('home') + '</div>';
}

/* ------------------------------ 项目页 ------------------------------ */
function projectHtml(){
  const p = ST.proj || {}; const m = ensureMobile(p);
  const events = getEvents(p); const photos = m.photos || []; const sketches = m.sketches || []; const keyPoints = m.keyPoints || []; const videos = m.videos || [];
  const recAll = recordsEnsure(p); const recCount = recAll.inquiries.length + recAll.inspections.length;
  const tabs = [['overview', '概况'], ['draw', '图纸'], ['sketch', '草图' + (sketches.length ? ' ' + sketches.length : '')], ['keypoints', '关键点' + (keyPoints.length ? ' ' + keyPoints.length : '')], ['records', '笔录' + (recCount ? ' ' + recCount : '')], ['timeline', '时间线' + (events.length ? ' ' + events.length : '')], ['photos', '照片' + (photos.length ? ' ' + photos.length : '')], ['videos', '视频' + (videos.length ? ' ' + videos.length : '')], ['recon', '3D采集'], ['export', '导出']];
  const tabHtml = '<div class="seg-tabs">' + tabs.map(([k, label]) => '<button type="button" class="' + (ST.tab === k ? 'active' : '') + '" data-act="tab" data-tab="' + k + '">' + label + '</button>').join('') + '</div>';
  let body = '';
  if (ST.tab === 'draw') body = drawHtml(p);
  else if (ST.tab === 'sketch') body = sketchHtml(m, sketches);
  else if (ST.tab === 'keypoints') body = keyPointsHtml(m, keyPoints);
  else if (ST.tab === 'records') body = recordsHtml(p);
  else if (ST.tab === 'timeline') body = timelineHtml(events);
  else if (ST.tab === 'photos') body = photosHtml(photos);
  else if (ST.tab === 'videos') body = videosHtml(videos);
  else if (ST.tab === 'recon') body = reconHtml();
  else if (ST.tab === 'export') body = exportHtml(p, m);
  else body = overviewHtml(p, m, events);
  return '<div class="page project">' +
    '<header class="appbar"><button type="button" class="icon-btn" data-act="back" aria-label="返回">‹</button>' +
      '<div class="appbar-main"><div class="appbar-title">' + esc(p.projectName || (ST.curMeta && ST.curMeta.name) || '项目') + '</div>' +
      '<div class="appbar-sub"><span id="saveState">' + esc(saveStateText()) + '</span>' + (ST.curMeta && ST.curMeta.shared ? ' <span class="badge red">共享 · 第 ' + esc(ST.curMeta.shareRev || 0) + ' 版</span>' : '') + '</div></div>' +
      '<button type="button" class="icon-btn" data-act="project-menu" aria-label="更多">⋯</button></header>' +
    tabHtml + '<div class="tab-body">' + body + '</div></div>';
}

function overviewHtml(p, m, events){
  const chips = [];
  const plan = (p.pages && p.pages.plan) || {}; const map = (p.pages && p.pages.map) || {};
  chips.push('<span class="chip">图纸对象 ' + ((plan.objects || []).length) + ' / ' + ((map.objects || []).length) + '</span>');
  chips.push('<span class="chip">时间线 ' + events.length + ' 条</span>');
  chips.push('<span class="chip">照片 ' + ((m.photos || []).length) + ' 张</span>');
  chips.push('<span class="chip">视频 ' + ((m.videos || []).length) + ' 段</span>');
  chips.push('<span class="chip">草图 ' + ((m.sketches || []).length) + ' 张</span>');
  chips.push('<span class="chip">关键点 ' + ((m.keyPoints || []).length) + ' 条</span>');
  const st = p.stats;
  if (st && Array.isArray(st.households)) {
    let b = 0, e = 0;
    st.households.forEach(h => { b += ((h && h.buildings) || []).length; e += ((h && h.equipment) || []).length; });
    if (st.households.length || b || e) chips.push('<span class="chip">损失统计 ' + st.households.length + ' 户 / ' + (b + e) + ' 行</span>');
  }
  const rc = p.records;
  if (rc) {
    const iq = (rc.inquiries || []).length, is = (rc.inspections || []).length;
    if (iq || is) chips.push('<span class="chip">笔录 ' + iq + ' 询问 / ' + is + ' 勘验</span>');
  }
  const src = (p.appMeta && p.appMeta.lanSource) || null;
  return '<div class="card form-card">' +
    field('项目名称', '<input class="input" data-field="projectName" data-change="rename" value="' + esc(p.projectName || '') + '" maxlength="60" placeholder="项目名称">') +
    field('起火单位', '<input class="input" data-field="unit" value="' + esc(m.unit || '') + '" placeholder="如：XX 小区 3 栋 2 单元 501 室">') +
    field('起火地址', '<input class="input" data-field="address" value="' + esc(m.address || '') + '" placeholder="详细地址">') +
    field('起火时间', '<input class="input" data-field="fireTime" type="datetime-local" value="' + esc(m.fireTime || '') + '">') +
    field('勘查人', '<input class="input" data-field="investigator" value="' + esc(m.investigator || '') + '" placeholder="勘查人 / 记录人">') +
    field('现场备注', '<textarea class="textarea" data-field="notes" rows="5" placeholder="现场情况、初步判断、待办事项…">' + esc(m.notes || '') + '</textarea>') +
    '</div>' +
    '<div class="card"><div class="card-title">项目内容概览</div><div class="chips">' + chips.join('') + '</div>' +
    '<p class="hint">平面图 / 方位图绘制、损失统计表、询问与勘验笔录的编辑请在电脑端完成；本机可预览图纸，记录时间线、现场照片、现场视频、现场草图（手绘 + 文字标注）与现场勘验关键点（文字 / 录音 / 语音转文字），修改会随项目回传到电脑端作为绘图与笔录的数据支撑。</p></div>' +
    (src ? '<div class="card lan-source-card"><div class="card-title">局域网来源</div><div class="kv"><span>来源设备</span><b>' + esc(src.peerName || '') + '</b></div><div class="kv"><span>共享项目</span><b>' + esc(src.shareName || '') + '</b></div><div class="kv"><span>基准版本</span><b>第 ' + esc(src.rev || 0) + ' 版</b></div></div>' : '') +
    '<div class="danger-zone"><button type="button" class="btn danger-ghost" data-act="delete-project">删除该项目</button></div>';
}

/* ------------------------------ 图纸预览 ------------------------------ */
function drawHtml(p){
  const page = ST.drawPage || 'plan';
  return '<div class="seg"><button type="button" class="' + (page === 'plan' ? 'active' : '') + '" data-act="draw-page" data-page="plan">平面图</button><button type="button" class="' + (page === 'map' ? 'active' : '') + '" data-act="draw-page" data-page="map">方位图</button></div>' +
    '<div class="card draw-card"><div id="drawBox" class="draw-box">' + drawBoxHtml(page) + '</div></div>' +
    '<div class="btn-row"><button type="button" class="btn" data-act="draw-full">全屏查看</button><button type="button" class="btn primary" data-act="export-draw-png">导出图纸 PNG</button></div>' +
    '<div class="btn-row"><button type="button" class="btn wechat" data-act="share-wechat" data-kind="png">分享' + (page === 'map' ? '方位图' : '平面图') + ' PNG 到微信</button></div>' +
    '<p class="hint">图纸由电脑端渲染引擎在手机上预览（只读），本机不提供绘图编辑；可导出 PNG 到手机、直接分享到微信，或在「导出」页生成局域网下载链接。</p>';
}
function drawBoxHtml(page){
  const cache = ST.drawCache && ST.drawCache[page];
  if (cache && cache.dataUrl) return '<img src="' + cache.dataUrl + '" alt="' + (page === 'map' ? '方位图' : '平面图') + '" data-act="draw-full">';
  return '<div class="draw-loading"><span class="spinner"></span>正在渲染图纸…</div>';
}
function updateDrawBox(){
  const page = ST.drawPage || 'plan';
  const el = $('drawBox');
  if (el && ST.view === 'project' && ST.tab === 'draw') el.innerHTML = drawBoxHtml(page);
}
async function requestDrawing(){
  if (ST.view !== 'project' || ST.tab !== 'draw' || !ST.proj) return;
  const page = ST.drawPage || 'plan';
  if (ST.drawCache[page] && ST.drawCache[page].dataUrl) { updateDrawBox(); return; }
  if (ST.drawLoadingFor === page) return;
  ST.drawLoadingFor = page;
  const el = $('drawBox'); if (el) el.innerHTML = '<div class="draw-loading"><span class="spinner"></span>正在渲染图纸…</div>';
  const res = await renderWithViewer(page, 120);
  if (ST.drawLoadingFor === page) ST.drawLoadingFor = null;
  if (res && res.ok && res.dataUrl) {
    ST.drawCache[page] = { dataUrl: res.dataUrl, width: res.width, height: res.height };
    if (ST.view === 'project' && ST.tab === 'draw' && (ST.drawPage || 'plan') === page) updateDrawBox();
  } else {
    const el2 = $('drawBox');
    if (el2 && ST.view === 'project' && ST.tab === 'draw' && (ST.drawPage || 'plan') === page) {
      el2.innerHTML = '<div class="draw-error">图纸渲染失败：' + esc((res && res.error) || '未知错误') + '<br><button type="button" class="btn small" data-act="draw-retry" style="margin-top:8px">重试</button></div>';
    }
  }
}
async function ensureDrawCache(page){
  if (ST.drawCache[page] && ST.drawCache[page].dataUrl) return ST.drawCache[page];
  const res = await renderWithViewer(page, 120);
  if (res && res.ok && res.dataUrl) { ST.drawCache[page] = { dataUrl: res.dataUrl, width: res.width, height: res.height }; return ST.drawCache[page]; }
  return null;
}
function renderWithViewer(page, dpi){
  return new Promise(resolve => {
    const fr = $('viewerFrame');
    if (!fr || !fr.contentWindow) { resolve({ ok: false, error: '渲染器未就绪' }); return; }
    const id = 'v' + (++ST.viewerSeq);
    let done = false;
    const finish = res => { if (done) return; done = true; delete ST.viewerPending[id]; resolve(res); };
    ST.viewerPending[id] = finish;
    const payload = { paper: (ST.proj && ST.proj.paper) || 'A3', pages: ST.proj.pages, customSymbols: ST.proj.customSymbols || [] };
    const msg = { tk: 'render', id, project: payload, page, dpi: dpi || 120 };
    const send = () => { try { if (!done && fr.contentWindow) fr.contentWindow.postMessage(msg, '*'); } catch (e) {} };
    send(); setTimeout(send, 300); setTimeout(send, 900); setTimeout(send, 1800);
    setTimeout(() => finish({ ok: false, error: '图纸渲染超时' }), 15000);
  });
}
window.addEventListener('message', ev => {
  const d = ev.data || {};
  if (!d || !d.id) return;
  if (d.tk === 'rendered' || d.tk === 'renderError') {
    const fn = ST.viewerPending[d.id];
    if (fn) fn({ ok: !!d.ok, dataUrl: d.dataUrl, width: d.width, height: d.height, error: d.error });
  }
});
function openDrawFull(){
  const page = ST.drawPage || 'plan'; const cache = ST.drawCache[page];
  if (!cache) { toast('图纸尚未渲染完成', true); return; }
  ST.zoom = 1; modalResolve = null;
  openModal('<div class="full-head"><span>' + (page === 'map' ? '火灾现场方位图' : '火灾现场平面图') + '</span><div>' +
      '<button type="button" class="btn small" data-act="zoom-out">－</button>' +
      '<button type="button" class="btn small" data-act="zoom-reset">100%</button>' +
      '<button type="button" class="btn small" data-act="zoom-in">＋</button>' +
      '<button type="button" class="btn small" data-act="modal-close">关闭</button></div></div>' +
    '<div class="full-body"><div class="full-scroll"><img id="zoomImg" src="' + cache.dataUrl + '" style="width:100%" alt=""></div></div>', { focus: false, cls: 'full-modal' });
}
function zoomDraw(delta){
  ST.zoom = Math.max(0.5, Math.min(4, Math.round(((ST.zoom || 1) + delta) * 10) / 10));
  const img = $('zoomImg'); if (img) img.style.width = Math.round(ST.zoom * 100) + '%';
  const btn = document.querySelector('[data-act="zoom-reset"]'); if (btn) btn.textContent = Math.round(ST.zoom * 100) + '%';
}

/* ------------------------------ 时间线 ------------------------------ */
function timelineHtml(events){
  const list = events.length ? events.map(ev => {
    const id = esc(ev.id || '');
    return '<div class="tl-item" data-act="edit-event" data-id="' + id + '">' +
      '<div class="tl-time">' + esc(fmtTimeline(ev.time) || '时间未填') + '</div>' +
      '<div class="tl-main"><div class="tl-content">' + esc(ev.content || '（未填内容）') + '</div>' +
      (ev.source ? '<div class="tl-source">' + esc(ev.source) + '</div>' : '') + '</div>' +
      '<div class="tl-acts"><button type="button" class="mini-btn" data-act="edit-event" data-id="' + id + '">改</button><button type="button" class="mini-btn danger" data-act="del-event" data-id="' + id + '">删</button></div></div>';
  }).join('') : '<div class="empty small"><div class="empty-ico">🕒</div><div class="empty-title">还没有时间线记录</div><div class="empty-sub">记录接警、起火、发现、扑救等关键时间点，自动按时间排序，电脑端可直接汇总导出。</div></div>';
  return '<div class="list-head"><span class="muted">共 ' + events.length + ' 条 · 按时间自动排序</span><button type="button" class="btn primary small" data-act="add-event">＋ 添加事件</button></div>' +
    '<div class="timeline-list">' + list + '</div>';
}
function openEventModal(id){
  const evs = getEvents(ST.proj);
  const ev = id ? evs.find(x => x.id === id) : null;
  const defTime = ev ? toDisplayTime(ev.time) : nowDisplayTime();
  const defSource = ev ? (ev.source || '') : '现场勘验';
  const srcOpts = SOURCES.map(s => '<option value="' + esc(s) + '"' + (s === defSource ? ' selected' : '') + '>' + esc(s) + '</option>').join('') + '<option value="__custom">其他（手动填写）</option>';
  modalResolve = null;
  openModal(modalHead(ev ? '编辑时间线事件' : '添加时间线事件') +
    '<div class="modal-body">' +
      field('时间（月-日 时:分，可含秒）', '<div class="row-inline"><input id="evTime" class="input" value="' + esc(defTime) + '" placeholder="12-20 09:12"><button type="button" class="btn small" data-act="ev-now">现在</button></div>') +
      field('数据来源', '<select id="evSource" class="input">' + srcOpts + '</select><input id="evSourceCustom" class="input" style="margin-top:6px;display:none" placeholder="自定义来源">') +
      field('内容 *', '<textarea id="evContent" class="textarea" rows="4" placeholder="发生了什么…">' + esc(ev ? (ev.content || '') : '') + '</textarea>') +
      '<p class="hint">时间自动补全为「MM-DD HH:mm:ss.SSS」并按时间先后排序；年份不记录，与电脑端时间线格式一致。</p>' +
    '</div>' + modalFoot('<button type="button" class="btn" data-act="modal-close">取消</button><button type="button" class="btn primary" data-act="ev-save" data-id="' + esc(id || '') + '">保存</button>'));
  const sel = $('evSource'), cust = $('evSourceCustom');
  if (defSource && SOURCES.indexOf(defSource) < 0) { sel.value = '__custom'; cust.style.display = ''; cust.value = defSource; }
  sel.addEventListener('change', () => { cust.style.display = sel.value === '__custom' ? '' : 'none'; if (sel.value === '__custom') setTimeout(() => { try { cust.focus(); } catch (e) {} }, 30); });
}
async function saveEventFromModal(id){
  const tRaw = ($('evTime') && $('evTime').value || '').trim();
  const sel = $('evSource'); let source = sel ? sel.value : '';
  if (source === '__custom') source = ($('evSourceCustom') && $('evSourceCustom').value || '').trim();
  const content = ($('evContent') && $('evContent').value || '').trim();
  if (!content) { toast('请填写事件内容', true); return; }
  const time = normTimelineTime(tRaw);
  const evs = getEvents(ST.proj);
  if (id) {
    const ev = evs.find(x => x.id === id);
    if (ev) { ev.time = time; ev.source = source; ev.content = content; }
  } else {
    evs.push({ id: newLocalId('ev'), time, content, source });
  }
  evs.sort(compareEvents);
  ST.proj.timeline = ST.proj.timeline || { version: 1, events: [] };
  ST.proj.timeline.events = evs;
  closeModal(null);
  render();
  await flushSave(true);
}
async function deleteEventFlow(id){
  const evs = getEvents(ST.proj); const ev = evs.find(x => x.id === id); if (!ev) return;
  const ok = await confirmBox('删除时间线事件', '确定删除这条事件吗？\n\n' + String(ev.content || '').slice(0, 80), '删除', '取消');
  if (!ok) return;
  ST.proj.timeline.events = evs.filter(x => x.id !== id);
  render(); await flushSave(true); toast('已删除事件');
}

/* ------------------------------ 现场照片（原生相机 + 拍摄方位） ------------------------------ */
/* 与电脑端「素材库 → 拍摄方向」完全一致的 10 个选项；导入电脑端后素材库直接显示方位 */
const PHOTO_DIRECTIONS = ['由东向西', '由西向东', '由南向北', '由北向南', '由东北向西南', '由西南向东北', '由西北向东南', '由东南向西北', '由上至下', '由下至上'];
let compassBusy = false;
function stopCompassPreview(){
  if (ST.compassTimer) { clearInterval(ST.compassTimer); ST.compassTimer = null; }
  ST.compassSeq = (ST.compassSeq || 0) + 1;
}
function syncPhotoCompass(){
  const need = ST.view === 'project' && ST.tab === 'photos' && !!ST.proj && !document.hidden;
  if (!need) { stopCompassPreview(); return; }
  if (ST.compassTimer) return;
  ST.compassSeq = (ST.compassSeq || 0) + 1;
  compassTick();
  ST.compassTimer = setInterval(compassTick, 650);
}
async function compassTick(){
  if (compassBusy) return;
  const box = $('photoCompass'); if (!box) return;
  compassBusy = true; const seq = ST.compassSeq;
  try {
    const r = await api('compassNow', {});
    if (seq !== ST.compassSeq) return;
    const el = $('photoCompass'); if (!el) return;
    const d = $('pcDir'), g = $('pcDeg'), dl = $('pcDial');
    if (r && r.ok && r.direction) {
      el.classList.remove('off');
      if (d) d.textContent = r.direction;
      if (g) g.textContent = r.azimuth != null ? ('约 ' + r.azimuth + '°') : '';
      if (dl) dl.style.transform = 'rotate(' + (r.azimuth != null ? r.azimuth : 0) + 'deg)';
      el.title = '手机旋转矢量传感器（陀螺仪 + 加速度计 + 地磁）实时预览，拍照时自动记录该方位';
    } else if (r && r.ok) {
      el.classList.add('off');
      if (d) d.textContent = '水平朝向检测中…';
      if (g) g.textContent = '';
    } else {
      el.classList.add('off');
      if (d) d.textContent = '方向传感器不可用，拍照后请手动选择方位';
      if (g) g.textContent = '';
      el.title = (r && r.error) || '';
    }
  } catch (e) {
    const el = $('photoCompass'); if (el) el.classList.add('off');
  } finally { compassBusy = false; }
}
function photoDirOptions(cur){
  const v = String(cur || '');
  let opts = '<option value="">未设置</option>';
  let found = false;
  PHOTO_DIRECTIONS.forEach(d => { if (d === v) found = true; opts += '<option value="' + esc(d) + '"' + (d === v ? ' selected' : '') + '>' + esc(d) + '</option>'; });
  if (v && !found) opts += '<option value="' + esc(v) + '" selected>' + esc(v) + '</option>';
  return opts;
}
function photosHtml(photos){
  const grid = photos.length ? '<div class="photo-grid">' + photos.map(ph =>
    '<div class="photo-cell" data-act="view-photo" data-id="' + esc(ph.id) + '"><img src="' + (ph.thumb || ph.dataUrl || '') + '" alt="">' +
    (ph.direction ? '<span class="photo-dir" title="拍摄方位：' + esc(ph.direction) + '">' + esc(ph.direction) + '</span>' : '') +
    '<span class="photo-count">' + esc(fmtBytes(ph.size || 0)) + '</span>' + (ph.caption ? '<span class="photo-cap">' + esc(ph.caption) + '</span>' : '') + '</div>').join('') + '</div>'
    : '<div class="empty small"><div class="empty-ico">📷</div><div class="empty-title">还没有现场照片</div><div class="empty-sub">拍摄或从相册选择照片，自动压缩后保存到项目，可随项目回传电脑端。</div></div>';
  return '<div class="photo-actions"><button type="button" class="btn primary" data-act="add-photo" data-source="camera">📷 拍照</button><button type="button" class="btn" data-act="add-photo" data-source="gallery">🖼 从相册选择</button></div>' +
    '<div id="photoCompass" class="photo-compass off" title="陀螺仪 + 加速度计 + 地磁实时方向预览">' +
      '<span class="pc-arrow" id="pcDial">↑</span>' +
      '<span class="pc-text">当前方向：<b id="pcDir">检测中…</b> <small id="pcDeg"></small></span>' +
      '<span class="pc-tip">拍照自动记录</span>' +
    '</div>' +
    grid + '<p class="hint">照片压缩为 JPEG（最长边 1600 像素）存入项目，随 .fsp 项目文件与局域网共享传递；「拍照」调用系统原生相机，并按手机旋转矢量传感器（陀螺仪 + 加速度计 + 地磁）计算朝向自动记录拍摄方位（与电脑端素材库的拍摄方向同一组选项，可点照片修改；俯拍 / 仰拍可在照片里手动选「由上至下 / 由下至上」），原始照片同时存入手机相册「特控火调勘查通」；导入电脑端后照片与方位直接载入素材库。</p>';
}
async function addPhotoFlow(source){
  try {
    const r = await api('pickPhoto', { source: source || 'gallery' });
    if (!r || r.cancelled) return;
    if (!r.ok) { toast('添加照片失败：' + ((r && r.error) || '未知错误'), true); return; }
    const m = ensureMobile(ST.proj); m.photos = m.photos || [];
    const added = r.photos || [];
    added.forEach(ph => m.photos.push(ph));
    render(); await flushSave(true);
    const firstDir = added.map(x => x && x.direction).find(Boolean);
    if (added.length) toast('已添加 ' + added.length + ' 张照片' + (firstDir ? '（拍摄方位：' + firstDir + '）' : '') + (r.savedToGallery ? '，已存入手机相册' : ''));
    if (JSON.stringify(ST.proj).length > 42 * 1024 * 1024) toast('项目体积较大，局域网传输可能变慢，建议控制照片数量', true);
    // 拍照返回后自动打开预览：显示照片与自动识别的拍摄方位，可确认/修改后保存
    if ((source === 'camera') && added.length === 1 && added[0] && added[0].id) openPhotoModal(added[0].id, { fresh: true, savedToGallery: !!r.savedToGallery });
  } catch (e) { toast('添加照片失败：' + errText(e), true); }
}
function openPhotoModal(id, opts){
  opts = opts || {};
  const photos = ensureMobile(ST.proj).photos || []; const ph = photos.find(x => x.id === id); if (!ph) return;
  ST.photoModalId = id; modalResolve = null;
  const freshTip = opts.fresh ? ('<div class="photo-fresh-tip">拍摄完成，已自动识别拍摄方位：<b>' + esc(ph.direction || '未识别，请手动选择') + '</b>' + (ph.azimuth != null ? ('（约 ' + esc(ph.azimuth) + '°）') : '') + (opts.savedToGallery ? '；照片已同时存入手机相册「特控火调勘查通」' : '') + '。可在下方确认或修改方位与说明，点「保存」或「关闭」返回。</div>') : '';
  openModal(modalHead('现场照片') + '<div class="modal-body">' + freshTip + '<div class="photo-full"><img src="' + ph.dataUrl + '" alt=""></div>' +
    field('拍摄方位', '<select id="phDirection" class="input">' + photoDirOptions(ph.direction) + '</select>') +
    field('照片说明', '<input id="phCaption" class="input" value="' + esc(ph.caption || '') + '" placeholder="拍摄位置 / 内容说明">') +
    '<p class="hint">' + esc(fmtDateTime(ph.addedAt)) + ' · ' + esc(ph.width || '') + '×' + esc(ph.height || '') + ' · ' + esc(fmtBytes(ph.size || 0)) + (ph.azimuth != null ? ' · 指南针方位角 ' + esc(ph.azimuth) + '°' : '') + '</p>' +
    '<p class="hint">拍摄方位与电脑端「素材库 → 拍摄方向」为同一组 10 个选项：水平方位由手机陀螺仪 + 加速度计 + 地磁实时计算并预填（立拿用相机朝向，平放用手机顶部朝向），俯拍 / 仰拍可在下拉手动选「由上至下 / 由下至上」；导入电脑端后自动在素材库显示。</p></div>' +
    '<div class="modal-foot"><button type="button" class="btn danger-ghost" data-act="photo-delete">删除</button><button type="button" class="btn" data-act="modal-close">关闭</button><button type="button" class="btn primary" data-act="photo-save">保存</button></div>', { focus: false });
}
async function savePhotoCaption(){
  const id = ST.photoModalId; const photos = ensureMobile(ST.proj).photos || []; const ph = photos.find(x => x.id === id);
  if (ph) {
    ph.caption = ($('phCaption') && $('phCaption').value || '').trim();
    const sel = $('phDirection'); if (sel) ph.direction = String(sel.value || '').trim();
  }
  closeModal(null); render(); await flushSave(true); toast('照片信息已保存');
}

async function deletePhotoFlow(){
  const id = ST.photoModalId; closeModal(null);
  const ok = await confirmBox('删除照片', '确定删除这张照片吗？此操作不可撤销。', '删除', '取消');
  if (!ok) return;
  const m = ensureMobile(ST.proj); m.photos = (m.photos || []).filter(x => x.id !== id);
  render(); await flushSave(true); toast('已删除照片');
}

/* ------------------------------ 现场视频 ------------------------------ */
const MAX_VIDEO_BYTES = 20 * 1024 * 1024;
const MAX_PROJECT_CHARS_FOR_VIDEO = 48 * 1024 * 1024;
function videosHtml(videos){
  const list = videos.length ? '<div class="video-list">' + videos.map(v =>
    '<div class="video-card" data-act="view-video" data-id="' + esc(v.id) + '">' +
      '<div class="video-thumb">' + (v.thumb ? '<img src="' + v.thumb + '" alt="">' : '<div class="video-thumb-ph">🎬</div>') + '<span class="video-play">▶</span>' +
      (v.durMs ? '<span class="video-dur">' + esc(fmtDur(v.durMs)) + '</span>' : '') + '</div>' +
      '<div class="video-main"><div class="video-name">' + esc(v.name || '现场视频') + '</div>' +
      '<div class="video-sub">' + esc(fmtDateTime(v.addedAt)) + ' · ' + esc(fmtBytes(v.size || 0)) + (v.width && v.height ? (' · ' + esc(v.width) + '×' + esc(v.height)) : '') + '</div>' +
      (v.caption ? '<div class="video-cap">' + esc(v.caption) + '</div>' : '') + '</div></div>').join('') + '</div>'
    : '<div class="empty small"><div class="empty-ico">🎬</div><div class="empty-title">还没有现场视频</div><div class="empty-sub">拍摄或从相册选择短视频，保存在项目中并随 .fsp 回传电脑端。</div></div>';
  return '<div class="photo-actions"><button type="button" class="btn primary" data-act="add-video" data-source="camera">🎬 拍摄视频</button><button type="button" class="btn" data-act="add-video" data-source="gallery">🎞 从相册选择视频</button></div>' +
    list + '<p class="hint">视频保存在项目 appMeta.mobile.videos 中（mp4 / mov / webm / 3gp / mkv，单条 ≤ 20MB，建议 30 秒以内）；随 .fsp 与局域网共享回传电脑端后，导入时自动写入素材库并同步到「项目视频」，可直接用于视频分析与声音分析（声音分析需要视频带音轨）。视频只保存在项目里，不写入手机相册。</p>';
}
async function addVideoFlow(source){
  try {
    const r = await api('pickVideo', { source: source || 'gallery' });
    if (!r || r.cancelled) return;
    if (!r.ok) { toast('添加视频失败：' + ((r && r.error) || '未知错误'), true); return; }
    const m = ensureMobile(ST.proj); m.videos = m.videos || [];
    const added = r.videos || [];
    if (!added.length) { toast('未获取到视频', true); return; }
    added.forEach(v => m.videos.push(v));
    if (JSON.stringify(ST.proj).length > MAX_PROJECT_CHARS_FOR_VIDEO) {
      added.forEach(v => { const i = m.videos.indexOf(v); if (i >= 0) m.videos.splice(i, 1); });
      render();
      toast('项目体积将超过约 48MB（局域网 / 微信上限 64MB），请先删除部分照片或视频再添加', true);
      return;
    }
    render(); await flushSave(true);
    const v0 = added[0] || {};
    toast('已添加现场视频' + (v0.durMs ? '（' + fmtDur(v0.durMs) + '，' + fmtBytes(v0.size || 0) + '）' : ''));
    if (JSON.stringify(ST.proj).length > 42 * 1024 * 1024) toast('项目体积较大，局域网传输可能变慢，请控制照片与视频数量', true);
    if ((source === 'camera') && added.length === 1 && added[0] && added[0].id) openVideoModal(added[0].id, { fresh: true });
  } catch (e) { toast('添加视频失败：' + errText(e), true); }
}
function openVideoModal(id, opts){
  opts = opts || {};
  const videos = ensureMobile(ST.proj).videos || []; const v = videos.find(x => x.id === id); if (!v) return;
  ST.videoModalId = id; modalResolve = null; revokeVideoBlob();
  const freshTip = opts.fresh ? '<div class="photo-fresh-tip">拍摄完成。可填写视频说明，点「保存」或「关闭」返回。</div>' : '';
  openModal(modalHead('现场视频') + '<div class="modal-body">' + freshTip +
    '<div class="video-full"><video id="vdPlayer" controls playsinline preload="metadata"' + (v.thumb ? ' poster="' + v.thumb + '"' : '') + '></video></div>' +
    field('视频说明', '<input id="vdCaption" class="input" value="' + esc(v.caption || '') + '" placeholder="拍摄位置 / 内容说明">') +
    '<p class="hint">' + esc(v.name || '') + ' · ' + esc(fmtDateTime(v.addedAt)) + ' · ' + esc(fmtDur(v.durMs)) + ' · ' + esc(fmtBytes(v.size || 0)) + (v.width && v.height ? (' · ' + esc(v.width) + '×' + esc(v.height)) : '') + '</p></div>' +
    '<div class="modal-foot"><button type="button" class="btn danger-ghost" data-act="video-delete">删除</button><button type="button" class="btn" data-act="modal-close">关闭</button><button type="button" class="btn primary" data-act="video-save">保存</button></div>', { focus: false });
  const pv = $('vdPlayer');
  if (pv && v.dataUrl) {
    try {
      fetch(v.dataUrl).then(r => r.blob()).then(b => {
        if (!ST.modal || ST.videoModalId !== id) return;
        ST.videoBlob = URL.createObjectURL(b);
        pv.src = ST.videoBlob;
      }).catch(() => { pv.src = v.dataUrl; });
    } catch (e) { pv.src = v.dataUrl; }
  }
}
function revokeVideoBlob(){
  try { if (ST.videoBlob) URL.revokeObjectURL(ST.videoBlob); } catch (e) {}
  ST.videoBlob = null;
}
async function saveVideoCaption(){
  const id = ST.videoModalId; const videos = ensureMobile(ST.proj).videos || []; const v = videos.find(x => x.id === id);
  if (v) v.caption = ($('vdCaption') && $('vdCaption').value || '').trim();
  closeModal(null); render(); await flushSave(true); toast('视频信息已保存');
}
async function deleteVideoFlow(){
  const id = ST.videoModalId; closeModal(null);
  const ok = await confirmBox('删除视频', '确定删除这段视频吗？此操作不可撤销。', '删除', '取消');
  if (!ok) return;
  const m = ensureMobile(ST.proj); m.videos = (m.videos || []).filter(x => x.id !== id);
  render(); await flushSave(true); toast('已删除视频');
}


/* ------------------------------ 3D 采集（v1.6.0 MVP） ------------------------------ */
function reconHtml(){
  const p = ST.proj || {}; const m = ensureMobile(p);
  const r = ST.reconLast;
  const last = r ? ('<div class="card"><div class="card-title">最近采集包</div>' +
    '<div class="kv"><span>采集标识</span><b>' + esc(r.captureId || '') + '</b></div>' +
    '<div class="kv"><span>时长 / 视频</span><b>' + esc(fmtDur(r.durationMs || 0)) + ' · ' + esc(r.videoW || '') + '×' + esc(r.videoH || '') + '</b></div>' +
    '<div class="kv"><span>IMU 样本</span><b>加速度 ' + esc(r.accelSamples || 0) + ' · 陀螺仪 ' + esc(r.gyroSamples || 0) + '（约 ' + esc(r.imuRateHz || 0) + ' Hz）</b></div>' +
    '<div class="kv"><span>标尺</span><b>' + (r.hasScale ? esc(r.scaleLengthMm) + ' mm' : '未提供（仅示意）') + '</b></div>' +
    '<div class="kv"><span>采集包大小</span><b>' + esc(fmtBytes(r.size || 0)) + '</b></div>' +
    '<div class="photo-actions" style="margin:8px 0 0"><button type="button" class="btn primary" data-act="recon-export">💾 保存 .tkcap 到手机</button><button type="button" class="btn danger-ghost" data-act="recon-discard">丢弃</button></div></div>') : '';
  return '<div class="card"><div class="card-title">3D 采集（视频 + IMU + 相机内参 + 标尺）</div>' +
    field('场次 / 房间', '<input id="rcScene" class="input" value="" placeholder="如：客厅 / 东侧卧室">') +
    field('比例标尺长度（mm，可留空）', '<input id="rcScale" class="input" type="number" min="0" step="1" value="" placeholder="已知长度标尺，如 1000">') +
    field('备注', '<input id="rcNotes" class="input" value="" placeholder="采集说明（可选）">') +
    '<label class="field"><span class="field-label">拍摄向导（推荐）</span><span style="display:flex;align-items:center;gap:8px"><input id="rcWizard" type="checkbox" checked><span class="hint" style="margin:0">按面逐步引导：起点 → 左墙 → 正前方 → 右墙 → 地面 → 桌面物品 → 回起点闭环；完成当前面才解锁下一面</span></span></label>' +
    '<p class="hint">点击下方按钮进入原生采集页：预览就绪后点「开始录制」，手机慢速平稳移动、走闭合回路并保持画面重叠（最长约 3 分钟）；录制结束自动生成 .tkcap（含 video/main.mp4、sensor/accel.csv、sensor/gyro.csv、camera/intrinsics.json、markers/scale.json）。回到本页可「保存 .tkcap 到手机」，再导入电脑端「3D复原」重建（轻量引擎，未提供标尺时仅示意；未做镜头标定）。</p></div>' +
    '<div class="photo-actions"><button type="button" class="btn primary" data-act="recon-start">🎥 进入 3D 采集</button></div>' + last;
}
async function reconStartFlow(){
  try {
    const p = ST.proj || {}; const m = ensureMobile(p);
    const sceneName = ($('rcScene') && $('rcScene').value || '').trim();
    const scale = parseFloat(($('rcScale') && $('rcScale').value) || '0') || 0;
    const notes = ($('rcNotes') && $('rcNotes').value || '').trim();
    const wizard = !($('rcWizard') && !$('rcWizard').checked);
    const r = await api('reconCapture', { sceneName: sceneName, scaleLengthMm: scale, notes: notes, wizard: wizard, operator: m.investigator || '', projectName: p.projectName || '', projectId: ST.curId || '' });
    if (!r || r.cancelled) return;
    if (!r.ok) { toast('3D 采集失败：' + ((r && r.error) || '未知错误'), true); return; }
    ST.reconLast = r; render();
    toast('已生成采集包 ' + (r.captureId || '') + '（' + fmtBytes(r.size || 0) + '）');
  } catch (e) { toast('3D 采集失败：' + errText(e), true); }
}
async function reconExportFlow(){
  const r0 = ST.reconLast; if (!r0 || !r0.captureId) { toast('没有可保存的采集包', true); return; }
  try {
    const r = await api('reconExport', { captureId: r0.captureId });
    if (r && r.cancelled) return;
    if (r && r.ok) toast('已保存采集包：' + r0.captureId + '.tkcap'); else toast('保存失败：' + ((r && r.error) || '未知错误'), true);
  } catch (e) { toast('保存失败：' + errText(e), true); }
}
async function reconDiscardFlow(){
  const r0 = ST.reconLast; if (!r0 || !r0.captureId) return;
  const ok = await confirmBox('丢弃采集包', '确定丢弃这次 3D 采集包吗？（未保存到手机存储将无法找回）', '丢弃', '取消');
  if (!ok) return;
  try { await api('reconDiscard', { captureId: r0.captureId }); ST.reconLast = null; render(); toast('已丢弃采集包'); } catch (e) { toast('操作失败：' + errText(e), true); }
}

/* ------------------------------ 现场草图（手绘 + 文字标注） ------------------------------ */
const SKETCH_W = 1200, SKETCH_H = 900;
const SKETCH_COLORS = [['#1c2430', '黑'], ['#c62f2f', '红'], ['#e08a00', '橙'], ['#1f5fbf', '蓝'], ['#1f8f5c', '绿']];
const SKETCH_WIDTHS = [['0.005', '细'], ['0.009', '中'], ['0.016', '粗']];

function sketchStrokes(sk){ return (sk && Array.isArray(sk.strokes)) ? sk.strokes : []; }
function drawSketchPath(ctx, stroke, W, H){
  const pts = stroke.pts || [];
  if (pts.length < 2) return;
  const isErase = stroke.t === 'e';
  const lw = Math.max(1, (isErase ? (stroke.w || 0.055) : (stroke.w || 0.009)) * W);
  ctx.save();
  ctx.globalCompositeOperation = isErase ? 'destination-out' : 'source-over';
  ctx.strokeStyle = stroke.c || '#1c2430';
  ctx.fillStyle = stroke.c || '#1c2430';
  ctx.lineWidth = lw; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (pts.length === 2) {
    ctx.beginPath(); ctx.arc(pts[0] * W, pts[1] * H, lw / 2, 0, Math.PI * 2); ctx.fill(); ctx.restore(); return;
  }
  ctx.beginPath(); ctx.moveTo(pts[0] * W, pts[1] * H);
  for (let i = 2; i + 1 < pts.length; i += 2) ctx.lineTo(pts[i] * W, pts[i + 1] * H);
  ctx.stroke(); ctx.restore();
}
function drawSketchLayer(ctx, sk, W, H){
  const strokes = sketchStrokes(sk);
  for (let i = 0; i < strokes.length; i++) {
    const s = strokes[i]; if (!s) continue;
    if (s.t === 't') {
      const fs = Math.max(10, (s.s || 0.05) * W);
      ctx.save(); ctx.fillStyle = s.c || '#c62f2f';
      ctx.font = '700 ' + fs + 'px "PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif';
      ctx.textBaseline = 'top';
      ctx.fillText(String(s.text || ''), (s.x || 0) * W, (s.y || 0) * H);
      ctx.restore();
    } else {
      drawSketchPath(ctx, s, W, H);
    }
  }
}
function sketchToDataUrl(sk, w, h){
  const W = w || SKETCH_W, H = h || SKETCH_H;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
  const step = W / 24;
  ctx.lineWidth = Math.max(1, W / 1200);
  ctx.strokeStyle = '#edf0f4';
  for (let x = step; x < W; x += step) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
  for (let y = step; y < H; y += step) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  ctx.strokeStyle = '#dde3ea';
  for (let x = step * 6; x < W; x += step * 6) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
  for (let y = step * 6; y < H; y += step * 6) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  const layer = document.createElement('canvas'); layer.width = W; layer.height = H;
  drawSketchLayer(layer.getContext('2d'), sk, W, H);
  ctx.drawImage(layer, 0, 0);
  return cv.toDataURL('image/png');
}
function sketchThumb(sk){
  const key = (sk && sk.id || '') + '@' + (sk && sk.updatedAt || 0) + '@' + sketchStrokes(sk).length;
  if (ST.thumbs[key]) return ST.thumbs[key];
  let url = '';
  try { url = sketchToDataUrl(sk, 480, 360); } catch (e) { url = ''; }
  ST.thumbs[key] = url;
  return url;
}
function findSketch(id){ const m = ensureMobile(ST.proj); return (m.sketches || []).find(x => x && x.id === id) || null; }
function sketchHtml(m, sketches){
  const cards = sketches.length ? sketches.map(sk => {
    let th = '';
    try { th = sketchThumb(sk); } catch (e) { th = ''; }
    const n = sketchStrokes(sk).length;
    return '<div class="card sketch-card">' +
      '<div class="sketch-thumb" data-act="sketch-edit" data-id="' + esc(sk.id) + '">' + (th ? '<img src="' + th + '" alt="">' : '<span class="muted small">空白草图<br>点击开始绘制</span>') + '</div>' +
      '<div class="sketch-info"><b>' + esc(sk.name || '现场草图') + '</b><span class="muted small">' + esc(fmtShort(sk.updatedAt || sk.createdAt)) + ' · ' + n + ' 笔</span></div>' +
      '<div class="sketch-acts"><button type="button" class="btn small primary" data-act="sketch-edit" data-id="' + esc(sk.id) + '">绘制</button>' +
      '<button type="button" class="btn small" data-act="sketch-png" data-id="' + esc(sk.id) + '">导出 PNG</button>' +
      '<button type="button" class="btn small wechat" data-act="sketch-share" data-id="' + esc(sk.id) + '">分享到微信</button>' +
      '<button type="button" class="btn small danger-ghost" data-act="sketch-del" data-id="' + esc(sk.id) + '">删除</button></div></div>';
  }).join('') : '<div class="empty small"><div class="empty-ico">✏️</div><div class="empty-title">还没有现场草图</div><div class="empty-sub">在现场用手机快速绘制房间轮廓、门窗、起火点与物品位置，并添加文字标注，作为回电脑端正式绘制平面图 / 方位图和写勘验笔录的参考。</div></div>';
  return '<div class="list-head"><span class="muted">共 ' + sketches.length + ' 张 · 可绘制 / 标注 / 导出 / 分享</span><button type="button" class="btn primary small" data-act="sketch-new">＋ 新建草图</button></div>' +
    '<div class="sketch-list">' + cards + '</div>' +
    '<p class="hint">草图以矢量笔迹保存在项目 appMeta.mobile.sketches 中（随 .fsp 与局域网共享回传电脑端），记录报告中也会附带草图图片。回到电脑端后可按草图绘制正式平面图 / 方位图，并在勘验笔录中引用草图与关键点。</p>';
}
async function newSketchFlow(){
  const m = ensureMobile(ST.proj);
  const sk = { id: newLocalId('sk'), name: '现场草图 ' + ((m.sketches || []).length + 1), createdAt: Date.now(), updatedAt: Date.now(), w: SKETCH_W, h: SKETCH_H, strokes: [] };
  m.sketches.push(sk);
  ST.sketch = { id: sk.id, name: sk.name, strokes: [], redo: [], tool: 'pen', color: '#1c2430', width: 0.009, dirty: false };
  openSketchEditor(sk.id);
  await flushSave(true);
}
function openSketchEditor(id){
  const sk = findSketch(id);
  if (!sk) { toast('草图不存在', true); return; }
  if (!ST.sketch || ST.sketch.id !== id) {
    ST.sketch = { id: sk.id, name: sk.name || '现场草图', strokes: JSON.parse(JSON.stringify(sk.strokes || [])), redo: [], tool: 'pen', color: '#1c2430', width: 0.009, dirty: false };
  }
  renderSketchEditor();
}
function syncSketchName(){
  const ed = ST.sketch; if (!ed) return;
  const inp = $('sketchName'); if (inp) { const v = String(inp.value || '').trim(); if (v) ed.name = v; }
}
function renderSketchEditor(){
  const ed = ST.sketch; if (!ed) return;
  modalResolve = null;
  const colorBtns = SKETCH_COLORS.map(c => '<button type="button" class="sk-chip' + (ed.color === c[0] ? ' active' : '') + '" data-act="sketch-color" data-color="' + c[0] + '"><i style="background:' + c[0] + '"></i>' + c[1] + '</button>').join('');
  const widthBtns = SKETCH_WIDTHS.map(w => '<button type="button" class="sk-chip' + (Math.abs(ed.width - Number(w[0])) < 0.0005 ? ' active' : '') + '" data-act="sketch-width" data-width="' + w[0] + '">' + w[1] + '</button>').join('');
  const tip = ed.tool === 'text' ? '点击画布放置文字标注' : (ed.tool === 'eraser' ? '在画布上涂抹擦除笔迹' : '在网格画布上用手指 / 触控笔绘制');
  openModal('<div class="full-head sketch-head"><button type="button" class="btn small" data-act="sketch-close">关闭</button><span class="sketch-modal-title">' + esc(ed.name || '现场草图') + '</span><button type="button" class="btn small primary" data-act="sketch-save">保存</button></div>' +
    '<div class="sketch-tools">' +
      '<div class="sk-tool-row">' +
        '<button type="button" class="sk-tool' + (ed.tool === 'pen' ? ' active' : '') + '" data-act="sketch-tool" data-tool="pen">✏️ 画笔</button>' +
        '<button type="button" class="sk-tool' + (ed.tool === 'eraser' ? ' active' : '') + '" data-act="sketch-tool" data-tool="eraser">🧽 橡皮</button>' +
        '<button type="button" class="sk-tool' + (ed.tool === 'text' ? ' active' : '') + '" data-act="sketch-tool" data-tool="text">T 文字</button>' +
        '<button type="button" class="sk-tool" data-act="sketch-undo"' + (ed.strokes.length ? '' : ' disabled') + '>↶ 撤销</button>' +
        '<button type="button" class="sk-tool" data-act="sketch-redo"' + (ed.redo.length ? '' : ' disabled') + '>↷ 重做</button>' +
      '</div>' +
      '<div class="sk-tool-row">' + colorBtns + '<span class="sk-sep"></span>' + widthBtns + '</div>' +
      '<div class="sk-tool-row">' +
        '<button type="button" class="sk-tool" data-act="sketch-clear">清空</button>' +
        '<button type="button" class="sk-tool" data-act="sketch-export">导出 PNG</button>' +
        '<button type="button" class="sk-tool wechat" data-act="sketch-share">分享到微信</button>' +
        '<span class="sk-tip">' + tip + '</span>' +
      '</div>' +
    '</div>' +
    '<div class="sketch-body">' +
      '<div class="sketch-stage"><canvas id="sketchCanvas" width="' + SKETCH_W + '" height="' + SKETCH_H + '"></canvas></div>' +
      '<div class="sketch-name-row"><span class="muted small">草图名称</span><input id="sketchName" class="input" maxlength="40" value="' + esc(ed.name || '') + '" placeholder="如：客厅平面草图"></div>' +
      '<p class="hint sketch-hint">选择「文字」后点击画布添加标注（如 起火点、门窗、方位、尺寸）；「保存」后随项目存储，可在记录报告与局域网共享中携带。</p>' +
    '</div>', { focus: false, cls: 'full-modal sketch-modal' });
  bindSketchCanvas();
  liveRenderSketch();
}
let sketchRaf = 0;
function requestSketchRedraw(){
  if (sketchRaf) return;
  sketchRaf = requestAnimationFrame(() => { sketchRaf = 0; liveRenderSketch(); });
}
function liveRenderSketch(){
  const cv = $('sketchCanvas'); const ed = ST.sketch; if (!cv || !ed) return;
  const ctx = cv.getContext('2d'); ctx.clearRect(0, 0, cv.width, cv.height);
  drawSketchLayer(ctx, { strokes: ed.strokes || [] }, cv.width, cv.height);
}
function updateSketchToolbar(){
  const ed = ST.sketch; if (!ed) return;
  const ub = document.querySelector('.sketch-tools [data-act="sketch-undo"]'); if (ub) ub.disabled = !(ed.strokes || []).length;
  const rb = document.querySelector('.sketch-tools [data-act="sketch-redo"]'); if (rb) rb.disabled = !(ed.redo || []).length;
}
function bindSketchCanvas(){
  const cv = $('sketchCanvas'); const ed = ST.sketch; if (!cv || !ed) return;
  let drawing = false, activeId = null, stroke = null;
  function pos(e){
    const r = cv.getBoundingClientRect();
    let x = (e.clientX - r.left) / Math.max(1, r.width), y = (e.clientY - r.top) / Math.max(1, r.height);
    x = Math.max(0, Math.min(1, x)); y = Math.max(0, Math.min(1, y));
    return [Math.round(x * 10000) / 10000, Math.round(y * 10000) / 10000];
  }
  function addPoint(p){
    if (!stroke) return;
    const pts = stroke.pts; const n = pts.length;
    if (n >= 2) { const dx = pts[n - 2] - p[0], dy = pts[n - 1] - p[1]; if (dx * dx + dy * dy < 0.000004) return; }
    pts.push(p[0], p[1]);
  }
  cv.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    syncSketchName();
    const p = pos(e);
    if (ed.tool === 'text') { openSketchTextPrompt(p[0], p[1]); return; }
    drawing = true; activeId = e.pointerId;
    try { cv.setPointerCapture(e.pointerId); } catch (err) {}
    stroke = ed.tool === 'eraser' ? { t: 'e', w: 0.055, pts: [p[0], p[1]] } : { t: 'p', c: ed.color, w: ed.width, pts: [p[0], p[1]] };
    ed.strokes.push(stroke); ed.redo = []; ed.dirty = true;
    requestSketchRedraw();
  });
  cv.addEventListener('pointermove', e => {
    if (!drawing || e.pointerId !== activeId || !stroke) return;
    e.preventDefault();
    let evs = [];
    try { evs = (e.getCoalescedEvents && e.getCoalescedEvents()) || []; } catch (err) { evs = []; }
    if (evs.length) evs.forEach(ev => addPoint(pos(ev))); else addPoint(pos(e));
    requestSketchRedraw();
  });
  function end(e){
    if (!drawing) return;
    if (e && e.pointerId !== undefined && e.pointerId !== activeId) return;
    drawing = false; activeId = null; stroke = null;
    updateSketchToolbar();
  }
  cv.addEventListener('pointerup', end);
  cv.addEventListener('pointercancel', end);
  cv.addEventListener('lostpointercapture', end);
}
function openSketchTextPrompt(x, y){
  const ed = ST.sketch; if (!ed) return;
  syncSketchName();
  promptBox('添加文字标注', '标注文字（如：起火点、客厅、门窗、北）', '', { placeholder: '输入文字' }).then(txt => {
    if (!ST.sketch || ST.sketch.id !== ed.id) return;
    const t = String(txt == null ? '' : txt).trim();
    if (t) {
      const s = Math.max(0.032, Math.min(0.075, 0.42 / Math.max(6, t.length)));
      ed.strokes.push({ t: 't', x: Math.min(0.74, Math.max(0.02, x)), y: Math.min(0.92, Math.max(0.02, y)), text: t.slice(0, 40), c: ed.color || '#c62f2f', s: s });
      ed.redo = []; ed.dirty = true;
    }
    if (ST.sketch) renderSketchEditor();
  });
}
function sketchUndo(){
  const ed = ST.sketch; if (!ed || !ed.strokes.length) return;
  ed.redo.push(ed.strokes.pop()); ed.dirty = true; renderSketchEditor();
}
function sketchRedo(){
  const ed = ST.sketch; if (!ed || !ed.redo.length) return;
  ed.strokes.push(ed.redo.pop()); ed.dirty = true; renderSketchEditor();
}
async function clearSketchFlow(){
  const ed = ST.sketch; if (!ed) return;
  if (!ed.strokes.length) { toast('当前草图为空'); return; }
  syncSketchName();
  const ok = await confirmBox('清空草图', '确定清空当前草图的全部笔迹吗？可用「撤销」逐步恢复。', '清空', '取消');
  if (!ok) { renderSketchEditor(); return; }
  ed.redo = ed.strokes.slice().reverse().concat(ed.redo);
  ed.strokes = []; ed.dirty = true;
  renderSketchEditor();
}
async function saveSketchEditor(){
  const ed = ST.sketch; if (!ed) return;
  const sk = findSketch(ed.id);
  if (!sk) { toast('草图不存在', true); ST.sketch = null; closeModal(null); return; }
  const nm = (($('sketchName') && $('sketchName').value) || '').trim();
  sk.name = nm || ed.name || sk.name || '现场草图';
  sk.strokes = JSON.parse(JSON.stringify(ed.strokes || []));
  sk.updatedAt = Date.now(); sk.w = SKETCH_W; sk.h = SKETCH_H;
  ST.sketch = null; ST.thumbs = {};
  closeModal(null);
  render(); await flushSave(true);
  toast('草图已保存');
}
async function closeSketchEditor(){
  const ed = ST.sketch; if (!ed) { closeModal(null); return; }
  syncSketchName();
  if (ed.dirty) {
    const ok = await confirmBox('放弃草图修改', '当前草图有未保存的修改，确定放弃并关闭吗？', '放弃修改', '继续编辑');
    if (!ok) { renderSketchEditor(); return; }
  }
  ST.sketch = null;
  closeModal(null);
}
async function saveSketchDataUrl(sk, name){
  try {
    const url = sketchToDataUrl(sk, 1600, 1200);
    const base = safeFilename((ST.proj && ST.proj.projectName) || '项目');
    const r = await api('saveFile', { filename: base + '_' + safeFilename(name || '现场草图') + '.png', mime: 'image/png', base64: url.split(',')[1] });
    if (r && r.cancelled) return;
    if (r && r.ok) toast('草图 PNG 已保存'); else toast('导出失败：' + ((r && r.error) || '未知错误'), true);
  } catch (e) { toast('导出失败：' + errText(e), true); }
}
async function shareSketchDataUrl(sk, name){
  try {
    const url = sketchToDataUrl(sk, 1600, 1200);
    const base = safeFilename((ST.proj && ST.proj.projectName) || '项目');
    await shareFileToWechat({ filename: base + '_' + safeFilename(name || '现场草图') + '.png', mime: 'image/png', base64: url.split(',')[1] }, '草图 PNG');
  } catch (e) { toast('分享失败：' + errText(e), true); }
}
async function shareSketchById(id){
  const sk = findSketch(id); if (!sk) { toast('草图不存在', true); return; }
  await shareSketchDataUrl(sk, sk.name || '现场草图');
}
async function shareSketchEditorPng(){
  const ed = ST.sketch; if (!ed) return;
  syncSketchName();
  await shareSketchDataUrl({ strokes: ed.strokes || [] }, ed.name || '现场草图');
}
async function exportSketchById(id){
  const sk = findSketch(id); if (!sk) { toast('草图不存在', true); return; }
  await saveSketchDataUrl(sk, sk.name || '现场草图');
}
async function exportSketchEditorPng(){
  const ed = ST.sketch; if (!ed) return;
  syncSketchName();
  await saveSketchDataUrl({ strokes: ed.strokes || [] }, ed.name || '现场草图');
}
async function deleteSketchFlow(id){
  const sk = findSketch(id); if (!sk) return;
  const ok = await confirmBox('删除草图', '确定删除草图「' + (sk.name || '现场草图') + '」吗？删除后无法恢复。', '删除', '取消');
  if (!ok) return;
  const m = ensureMobile(ST.proj); m.sketches = (m.sketches || []).filter(x => x.id !== id);
  if (ST.sketch && ST.sketch.id === id) ST.sketch = null;
  ST.thumbs = {}; render(); await flushSave(true); toast('已删除草图');
}

/* ------------------------------ 现场勘验关键点（文字 / 语音 / 语音转文字） ------------------------------ */
const KP_CATS = ['起火点', '烟熏痕迹', '燃烧痕迹', '电气线路', '门窗状态', '物品位置', '人员活动', '其他'];
function kpSorted(m){ return ((m && m.keyPoints) || []).filter(k => k && typeof k === 'object').slice().sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)); }
function fmtDur(ms){ const s = Math.max(0, Math.round((Number(ms) || 0) / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
function kpAudioHtml(a){
  if (!a || !a.dataUrl) return '';
  return '<div class="kp-audio-preview"><audio controls preload="metadata" src="' + esc(a.dataUrl) + '"></audio><span class="muted small">已录语音 ' + fmtDur(a.durMs) + ' · ' + fmtBytes(a.size || 0) + '</span></div>';
}
function keyPointsHtml(m, keyPoints){
  const list = kpSorted(m);
  const items = list.length ? list.map((k, idx) => {
    const cat = k.category || '其他';
    const hasAudio = !!(k.audio && k.audio.dataUrl);
    return '<div class="kp-item"><div class="kp-head"><span class="kp-idx">' + (idx + 1) + '</span><span class="kp-cat">' + esc(cat) + '</span>' +
      (k.area ? '<span class="kp-area">' + esc(k.area) + '</span>' : '') +
      '<span class="kp-time">' + esc(fmtShort(k.createdAt || k.updatedAt)) + '</span>' +
      '<span class="kp-acts"><button type="button" class="mini-btn" data-act="kp-edit" data-id="' + esc(k.id) + '">改</button><button type="button" class="mini-btn danger" data-act="kp-del" data-id="' + esc(k.id) + '">删</button></span></div>' +
      (k.text ? '<div class="kp-text">' + esc(k.text) + '</div>' : '') +
      (hasAudio ? '<div class="kp-audio"><audio controls preload="none" src="' + esc(k.audio.dataUrl) + '"></audio><span class="muted small">语音 ' + fmtDur(k.audio.durMs) + '</span></div>' : '') +
      '</div>';
  }).join('') : '<div class="empty small"><div class="empty-ico">📍</div><div class="empty-title">还没有现场勘验关键点</div><div class="empty-sub">记录起火点、烟熏 / 燃烧痕迹、电气线路、门窗状态、物品位置等关键事实，支持文字输入、录音与语音转文字；回电脑端后用于绘制正式图纸和撰写勘验笔录。</div></div>';
  return '<div class="list-head"><span class="muted">共 ' + list.length + ' 条 · 文字 / 语音 / 语音转文字</span><button type="button" class="btn primary small" data-act="kp-add">＋ 添加关键点</button></div>' +
    (list.length ? '<div class="kp-toolbar"><button type="button" class="btn small" data-act="kp-digest">生成笔录要点</button><button type="button" class="btn small" data-act="kp-export-txt">导出要点 TXT</button><button type="button" class="btn small wechat" data-act="kp-share-txt">分享到微信</button></div>' : '') +
    '<div class="kp-list">' + items + '</div>' +
    '<p class="hint">关键点保存在项目 appMeta.mobile.keyPoints 中（文字与语音 dataUrl），随 .fsp、局域网共享回传电脑端，并写入记录报告；「生成笔录要点」可把全部关键点整理为可直接粘贴到勘验笔录 / 绘图说明的文字。</p>';
}
function stopKpTimer(){ if (ST.kpRecTimer) { clearInterval(ST.kpRecTimer); ST.kpRecTimer = null; } }
function renderKpRecState(){
  const btn = $('kpRecBtn'), tm = $('kpRecTime');
  if (btn) { btn.textContent = ST.kpRecording ? '⏹ 停止录音' : '🎙 开始录音'; btn.classList.toggle('recording', !!ST.kpRecording); }
  if (tm && ST.kpRecording) tm.textContent = '录音中 ' + fmtDur(Date.now() - ST.kpRecStartedAt);
}
function openKpModal(id){
  const m = ensureMobile(ST.proj);
  const k = id ? (m.keyPoints || []).find(x => x.id === id) : null;
  ST.kpAudio = k && k.audio ? k.audio : null;
  ST.kpRecording = false; stopKpTimer();
  const cat = (k && k.category) || KP_CATS[0];
  const opts = KP_CATS.map(c => '<option value="' + esc(c) + '"' + (c === cat ? ' selected' : '') + '>' + esc(c) + '</option>').join('');
  modalResolve = null;
  openModal(modalHead(k ? '编辑关键点' : '添加现场勘验关键点') +
    '<div class="modal-body">' +
      field('类别', '<select id="kpCat" class="input">' + opts + '</select>') +
      field('位置 / 区域', '<input id="kpArea" class="input" maxlength="60" value="' + esc(k ? (k.area || '') : '') + '" placeholder="如：客厅东墙 / 北侧卧室门口">') +
      field('关键点描述（可文字、录音或语音转文字）', '<textarea id="kpText" class="textarea" rows="4" placeholder="记录观察到的事实、位置、尺寸、状态等；可输入、录音或点「语音转文字」">' + esc(k ? (k.text || '') : '') + '</textarea>') +
      '<div class="kp-voice-box"><div class="kp-voice-head"><b>语音记录 · 语音转文字</b><span id="kpRecTime" class="muted small"></span></div>' +
        '<div class="kp-voice-btns"><button type="button" class="btn small" id="kpRecBtn" data-act="kp-rec">🎙 开始录音</button><button type="button" class="btn small" data-act="kp-stt">🗣 语音转文字</button><button type="button" class="btn small danger-ghost" id="kpRecClear" data-act="kp-rec-clear"' + (ST.kpAudio ? '' : ' style="display:none"') + '>删除语音</button></div>' +
        '<div id="kpAudioBox">' + kpAudioHtml(ST.kpAudio) + '</div>' +
        '<p class="hint">录音（m4a）保存在项目内，随 .fsp 与局域网共享回传电脑端；语音转文字调用手机系统语音识别，识别结果追加到描述中，可继续修改；设备没有语音识别服务时请直接输入文字或录音。</p>' +
      '</div>' +
    '</div>' +
    modalFoot('<button type="button" class="btn" data-act="modal-close">取消</button><button type="button" class="btn primary" data-act="kp-save" data-id="' + esc(id || '') + '">保存</button>'), { focus: false });
}
async function toggleKpRecord(){
  if (!ST.kpRecording) {
    const r = await api('recordStart', {});
    if (!r || !r.ok) { toast('无法开始录音：' + ((r && r.error) || '未知错误'), true); return; }
    ST.kpRecording = true; ST.kpRecStartedAt = Date.now();
    stopKpTimer(); ST.kpRecTimer = setInterval(renderKpRecState, 500);
    renderKpRecState();
    toast('开始录音，再次点击停止');
  } else {
    ST.kpRecording = false; stopKpTimer();
    const btn = $('kpRecBtn'); if (btn) btn.textContent = '处理中…';
    let r;
    try { r = await api('recordStop', {}); } catch (e) { r = { ok: false, error: errText(e) }; }
    if (!$('kpRecBtn')) return;
    if (r && r.ok && r.audio) {
      ST.kpAudio = r.audio; renderKpRecState();
      const box = $('kpAudioBox'); if (box) box.innerHTML = kpAudioHtml(r.audio);
      const clr = $('kpRecClear'); if (clr) clr.style.display = '';
      const tm = $('kpRecTime'); if (tm) tm.textContent = '已录制 ' + fmtDur(r.audio.durMs);
      toast('录音已保存，可点击试听');
    } else {
      renderKpRecState();
      const tm = $('kpRecTime'); if (tm) tm.textContent = '';
      toast('录音失败：' + ((r && r.error) || '未知错误'), true);
    }
  }
}
async function kpSpeechToText(){
  if (ST.kpRecording) { toast('请先停止录音，再使用语音转文字', true); return; }
  const btn = document.querySelector('[data-act="kp-stt"]');
  if (btn) { btn.disabled = true; btn.textContent = '🎤 识别中…'; }
  try {
    const r = await api('speechToText', { language: 'zh-CN' });
    if (r && r.ok && r.text) {
      const ta = $('kpText');
      if (ta) {
        const cur = ta.value.trim(); const t = String(r.text).trim();
        ta.value = cur ? (cur + (/[。；;，,、.\n]$/.test(cur) ? '' : '，') + t) : t;
        try { ta.focus(); } catch (e) {}
      }
      toast('已识别：' + r.text);
    } else if (!(r && r.cancelled)) {
      toast('语音识别失败：' + ((r && r.error) || '未识别到内容'), true);
    }
  } catch (e) { toast('语音识别失败：' + errText(e), true); }
  const b2 = document.querySelector('[data-act="kp-stt"]');
  if (b2) { b2.disabled = false; b2.textContent = '🗣 语音转文字'; }
}
async function saveKpFromModal(id){
  if (ST.kpRecording) { toast('正在录音，请先停止录音再保存', true); return; }
  const area = (($('kpArea') && $('kpArea').value) || '').trim();
  const category = ($('kpCat') && $('kpCat').value) || KP_CATS[0];
  const text = (($('kpText') && $('kpText').value) || '').trim();
  const audio = ST.kpAudio || null;
  if (!text && !audio) { toast('请填写关键点描述，或录制语音', true); return; }
  const m = ensureMobile(ST.proj); m.keyPoints = m.keyPoints || [];
  if (id) {
    const k = m.keyPoints.find(x => x.id === id);
    if (k) { k.area = area; k.category = category; k.text = text; k.audio = audio; k.updatedAt = Date.now(); }
  } else {
    m.keyPoints.push({ id: newLocalId('kp'), area: area, category: category, text: text, audio: audio, createdAt: Date.now(), updatedAt: Date.now() });
  }
  ST.kpAudio = null;
  closeModal(null); render(); await flushSave(true);
  toast(id ? '关键点已更新' : '关键点已保存');
}
async function deleteKpFlow(id){
  closeModal(null);
  const ok = await confirmBox('删除关键点', '确定删除这条勘验关键点吗？（含语音）', '删除', '取消');
  if (!ok) return;
  const m = ensureMobile(ST.proj); m.keyPoints = (m.keyPoints || []).filter(x => x.id !== id);
  render(); await flushSave(true); toast('已删除关键点');
}
function kpDigestText(){
  const list = kpSorted(ensureMobile(ST.proj));
  if (!list.length) return '';
  const lines = [];
  lines.push('现场勘验关键点（共 ' + list.length + ' 条）');
  lines.push('项目：' + ((ST.proj && ST.proj.projectName) || '') + '　生成时间：' + fmtDateTime(Date.now()));
  lines.push('');
  let n = 0;
  list.forEach(k => {
    n++;
    const head = '【' + (k.category || '其他') + '】' + (k.area ? '位置：' + k.area + '；' : '');
    const txt = (k.text || '').replace(/\n+/g, ' ');
    lines.push(n + '. ' + head + '说明：' + (txt || ('（仅有语音记录 ' + fmtDur(k.audio && k.audio.durMs) + '，请结合语音整理）')));
  });
  lines.push('');
  lines.push('说明：以上关键点来自手机端「现场勘验关键点」记录，可用于绘制平面图 / 方位图及撰写勘验笔录时参考。');
  return lines.join('\n');
}
function openKpDigestModal(){
  const text = kpDigestText();
  if (!text) { toast('还没有关键点记录', true); return; }
  modalResolve = null;
  openModal(modalHead('生成笔录 / 绘图要点') + '<div class="modal-body"><p class="hint">可直接复制粘贴到电脑端勘验笔录、绘图说明或报告备注中。</p><textarea id="kpDigestText" class="textarea" rows="12" readonly>' + esc(text) + '</textarea></div>' +
    '<div class="modal-foot"><button type="button" class="btn" data-act="modal-close">关闭</button><button type="button" class="btn primary" data-act="kp-copy-digest">复制要点</button></div>', { focus: false });
}
async function copyKpDigest(){
  const ta = $('kpDigestText'); const text = ta ? ta.value : kpDigestText();
  const r = await api('copyText', { text: text });
  if (r && r.ok) toast('已复制要点文本（' + text.split('\n').length + ' 行）'); else toast('复制失败', true);
}
async function exportKpTxt(){
  const text = kpDigestText(); if (!text) { toast('还没有关键点记录', true); return; }
  try {
    const base = safeFilename((ST.proj && ST.proj.projectName) || '项目');
    const r = await api('saveFile', { filename: base + '_现场勘验关键点.txt', mime: 'text/plain', text: text });
    if (r && r.cancelled) return;
    if (r && r.ok) toast('已导出关键点 TXT'); else toast('导出失败：' + ((r && r.error) || '未知错误'), true);
  } catch (e) { toast('导出失败：' + errText(e), true); }
}
async function shareKpTxt(){
  const text = kpDigestText(); if (!text) { toast('还没有关键点记录', true); return; }
  const base = safeFilename((ST.proj && ST.proj.projectName) || '项目');
  await shareFileToWechat({ filename: base + '_现场勘验关键点.txt', mime: 'text/plain', text: text }, '关键点要点 TXT');
}

/* ------------------------------ 导出 / 报告 ------------------------------ */
function buildReportHtml(){
  const p = ST.proj || {}; const m = ensureMobile(p);
  const evs = getEvents(p); const photos = m.photos || []; const videos = m.videos || []; const sketches = m.sketches || []; const keyPoints = kpSorted(m);
  const rows = evs.map((ev, i) => '<tr><td>' + (i + 1) + '</td><td>' + esc(fmtTimeline(ev.time)) + '</td><td>' + esc(ev.content || '').replace(/\n/g, '<br>') + '</td><td>' + esc(ev.source || '') + '</td></tr>').join('');
  const photoHtml = photos.map(ph => {
    const cap = [ph.caption || ph.name || '', ph.direction ? ('拍摄方位：' + ph.direction) : ''].filter(Boolean).join(' · ');
    return '<figure><img src="' + ph.dataUrl + '" alt=""><figcaption>' + esc(cap) + '</figcaption></figure>';
  }).join('');
  let sketchHtml = '';
  try {
    sketchHtml = sketches.map(sk => '<figure><img src="' + sketchToDataUrl(sk, 1200, 900) + '" alt=""><figcaption>' + esc(sk.name || '现场草图') + ' · ' + esc(fmtDateTime(sk.updatedAt || sk.createdAt)) + '</figcaption></figure>').join('');
  } catch (e) { sketchHtml = ''; }
  const videoRows = videos.map((v, i) => '<tr><td>' + (i + 1) + '</td><td>' + esc(v.name || ('现场视频_' + (i + 1))) + '</td><td>' + esc(fmtDur(v.durMs)) + '</td><td>' + esc(fmtBytes(v.size || 0)) + '</td><td>' + esc(fmtDateTime(v.addedAt)) + '</td><td>' + esc(v.caption || '') + '</td></tr>').join('');
  const kpRows = keyPoints.map((k, i) => '<tr><td>' + (i + 1) + '</td><td>' + esc(k.category || '其他') + '</td><td>' + esc(k.area || '') + '</td><td>' + esc(k.text || '').replace(/\n/g, '<br>') + '</td><td>' + (k.audio && k.audio.dataUrl ? ('有 · ' + esc(fmtDur(k.audio.durMs))) : '—') + '</td></tr>').join('');
  const st = p.stats; let statsLine = '';
  if (st && Array.isArray(st.households)) {
    let b = 0, e = 0; st.households.forEach(h => { b += ((h && h.buildings) || []).length; e += ((h && h.equipment) || []).length; });
    if (st.households.length || b || e) statsLine = '<h2>八、关联统计</h2><p>损失统计表：' + st.households.length + ' 户，建构筑物 ' + b + ' 行，设备及其他财产 ' + e + ' 行（详细金额请在电脑端查看或导出）。</p>';
  }
  const rcAll = recordsEnsure(p); let recHtml = '';
  if (rcAll.inquiries.length || rcAll.inspections.length) {
    const iqRows = rcAll.inquiries.map((q, i) => '<tr><td>询问笔录</td><td>' + (i + 1) + '</td><td>' + esc(q.name || '—') + '</td><td>' + esc([recFmtShortTime(q.timeStart), q.place || ''].filter(Boolean).join(' · ')) + '</td><td>' + (q.qa || []).length + ' 问</td></tr>').join('');
    const inRows = rcAll.inspections.map((q, i) => '<tr><td>勘验笔录</td><td>' + (i + 1) + '</td><td>' + esc(q.place || q.unitShort || '—') + '</td><td>' + esc([recFmtShortTime(q.timeStart), q.place || ''].filter(Boolean).join(' · ')) + '</td><td>' + esc(((q.personnel || []).map(x => x.name).filter(Boolean)).join('、') || '—') + '</td></tr>').join('');
    recHtml = '<h2>九、笔录清单（询问 ' + rcAll.inquiries.length + ' 份 / 勘验 ' + rcAll.inspections.length + ' 份）</h2><table><thead><tr><th style="width:74px">类型</th><th style="width:44px">序号</th><th>对象 / 地点</th><th>时间 / 地点</th><th>备注</th></tr></thead><tbody>' + iqRows + inRows + '</tbody></table><p class="sub">笔录正文保存在项目 records 中，随 .fsp 回传电脑端后可继续编辑并导出 Word / PDF。</p>';
  }
  return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>' + esc(p.projectName || '现场记录报告') + '</title><style>body{font-family:"Microsoft YaHei","PingFang SC",sans-serif;color:#1c2430;line-height:1.6;max-width:900px;margin:0 auto;padding:28px}h1{color:#b32424;font-size:24px;margin:0 0 4px}h2{font-size:17px;border-left:4px solid #c62f2f;padding-left:8px;margin:26px 0 10px}.sub{color:#6b7480;font-size:13px}table{width:100%;border-collapse:collapse;font-size:13px}th,td{border:1px solid #d7dce3;padding:6px 8px;vertical-align:top;text-align:left}th{background:#f3f4f6}.info td:nth-child(1),.info td:nth-child(3){width:100px;background:#f8f9fb;font-weight:600}.photos,.sketches{display:grid;grid-template-columns:repeat(2,1fr);gap:14px}figure{margin:0;border:1px solid #e2e6ec;border-radius:6px;padding:8px;page-break-inside:avoid}figure img{width:100%;display:block}figcaption{font-size:12px;color:#555;margin-top:6px}.note{white-space:pre-wrap;border:1px solid #e2e6ec;border-radius:6px;padding:10px;background:#fafbfc}.foot{margin-top:32px;color:#8a93a0;font-size:12px;text-align:center}@media print{body{padding:0}}</style></head><body>' +
    '<h1>' + esc(p.projectName || '火灾现场记录报告') + '</h1><div class="sub">现场记录报告 · 生成时间 ' + esc(fmtDateTime(Date.now())) + '</div>' +
    '<h2>一、基本信息</h2><table class="info"><tr><td>项目名称</td><td>' + esc(p.projectName || '') + '</td><td>起火时间</td><td>' + esc(m.fireTime || '') + '</td></tr>' +
    '<tr><td>起火单位</td><td>' + esc(m.unit || '') + '</td><td>勘查人</td><td>' + esc(m.investigator || '') + '</td></tr>' +
    '<tr><td>起火地址</td><td colspan="3">' + esc(m.address || '') + '</td></tr></table>' +
    '<h2>二、火灾时间线（' + evs.length + ' 条）</h2>' + (evs.length ? '<table><thead><tr><th style="width:36px">序号</th><th style="width:110px">时间</th><th>内容</th><th style="width:100px">数据来源</th></tr></thead><tbody>' + rows + '</tbody></table>' : '<p class="sub">暂无时间线记录。</p>') +
    '<h2>三、现场照片（' + photos.length + ' 张）</h2>' + (photos.length ? '<div class="photos">' + photoHtml + '</div>' : '<p class="sub">暂无现场照片。</p>') +
    '<h2>四、现场视频（' + videos.length + ' 段）</h2>' + (videos.length ? '<table><thead><tr><th style="width:36px">序号</th><th>文件名</th><th style="width:70px">时长</th><th style="width:80px">大小</th><th style="width:130px">添加时间</th><th>说明</th></tr></thead><tbody>' + videoRows + '</tbody></table><p class="sub">视频本体保存在项目 .fsp 中，回传电脑端后可查看、分析与取证；本报告仅列清单。</p>' : '<p class="sub">暂无现场视频。</p>') +
    '<h2>五、现场草图（' + sketches.length + ' 张）</h2>' + (sketches.length ? '<div class="sketches">' + sketchHtml + '</div>' : '<p class="sub">暂无现场草图。</p>') +
    '<h2>六、现场勘验关键点（' + keyPoints.length + ' 条）</h2>' + (keyPoints.length ? '<table><thead><tr><th style="width:36px">序号</th><th style="width:76px">类别</th><th style="width:100px">位置 / 区域</th><th>关键点描述</th><th style="width:70px">语音</th></tr></thead><tbody>' + kpRows + '</tbody></table>' : '<p class="sub">暂无关键点记录。</p>') +
    '<h2>七、现场备注</h2>' + (m.notes ? '<div class="note">' + esc(m.notes) + '</div>' : '<p class="sub">无。</p>') +
    statsLine +
    recHtml +
    '<div class="foot">由「特控火调勘查通 · 安卓版 v' + esc((ST.info && ST.info.version) || '1.8.0') + '」生成 · ' + esc(APP_COPYRIGHT) + '</div></body></html>';
}

function exportHtml(p, m){
  const src = (p.appMeta && p.appMeta.lanSource) || null;
  const lanOn = !!(ST.lan && ST.lan.enabled);
  const shared = !!(ST.curMeta && ST.curMeta.shared);
  const pageName = (ST.drawPage === 'map') ? '方位图' : '平面图';
  return '<div class="card"><div class="card-title">保存到手机</div>' +
    '<div class="btn-col">' +
      '<button type="button" class="btn block" data-act="save-phone" data-kind="fsp">导出项目文件 .fsp</button>' +
      '<button type="button" class="btn block" data-act="save-phone" data-kind="html">导出记录报告 .html</button>' +
      '<button type="button" class="btn block" data-act="save-phone" data-kind="png">导出' + pageName + ' PNG</button>' +
    '</div><p class="hint">导出时由系统选择保存位置（如“下载”目录）。.fsp 含现场草图笔迹、关键点（文字及语音）与现场视频，可在电脑端「设置 → 导入项目文件」中打开；电脑端会自动把照片 / 关键点语音 / 视频载入素材库，并把手机视频同步到「项目视频」；记录报告 HTML 附带草图图片、关键点表、现场视频清单与笔录清单；手机端笔录保存在项目 records 中，随 .fsp 回传电脑端后可在「询问笔录 / 勘验笔录」页继续编辑并导出 Word / PDF。</p></div>' +
    '<div class="card"><div class="card-title">分享到微信</div>' +
      '<div class="btn-col">' +
        '<button type="button" class="btn block wechat" data-act="share-wechat" data-kind="fsp">分享项目文件 .fsp 到微信</button>' +
        '<button type="button" class="btn block wechat" data-act="share-wechat" data-kind="html">分享记录报告 .html 到微信</button>' +
        '<button type="button" class="btn block wechat" data-act="share-wechat" data-kind="png">分享' + pageName + ' PNG 到微信</button>' +
      '</div><p class="hint">直接生成文件并调起微信发送给好友 / 群聊，无需先保存到手机再在微信里找文件；未安装微信或微信不接收该类型时，会自动打开系统分享面板。</p></div>' +
    '<div class="card"><div class="card-title">导出给局域网</div>' +
      '<div class="switch-row"><div><b>共享此项目到局域网</b><div class="muted small">开启后，电脑端「局域网空间」会自动发现本项目，可直接点击「导入到本机」，无需手动下载。</div></div>' +
      '<label class="switch"><input type="checkbox" id="projShareToggle" ' + (shared ? 'checked' : '') + '><span></span></label></div>' +
      '<div class="divider"></div>' +
      '<div class="muted small" style="margin-bottom:8px">生成局域网下载链接（需开启本机局域网服务）：同一 Wi‑Fi 下的电脑浏览器打开即可下载。</div>' +
      '<div class="btn-col">' +
        '<button type="button" class="btn block blue" data-act="lan-export" data-kind="fsp">生成项目文件下载链接（.fsp）</button>' +
        '<button type="button" class="btn block blue" data-act="lan-export" data-kind="html">生成记录报告下载链接（.html）</button>' +
        '<button type="button" class="btn block blue" data-act="lan-export" data-kind="png">生成' + pageName + ' PNG 下载链接</button>' +
      '</div>' +
      '<div class="lan-state-line' + (lanOn ? ' on' : '') + '">' + (lanOn ? ('局域网服务已开启 · ' + esc(((ST.lan.localIps || []).join(' / ')) || '无 IP') + ' · 端口 ' + esc(ST.lan.port || '')) : '局域网服务未开启；点击上方按钮时会提示开启') + '</div></div>' +
    (src ? '<div class="card"><div class="card-title">共享副本</div><div class="kv"><span>来源</span><b>' + esc(src.peerName || '') + '</b></div><div class="kv"><span>共享版本</span><b>第 ' + esc(src.rev || 0) + ' 版' + (src.lastUploadAt ? ' · 已上传 ' + esc(fmtShort(src.lastUploadAt)) : '') + '</b></div>' +
      '<div class="btn-row" style="margin:10px 0 0"><button type="button" class="btn primary" data-act="push-copy">上传更新到共享项目</button><button type="button" class="btn" data-act="copy-log">改动记录</button></div></div>' : '') +
    '<p class="hint">「导出给局域网」通过手机上的临时 HTTP 服务（默认 48765）或共享协议完成，仅在您手动开启局域网服务时有效；不连接互联网、不上传云端。</p>';
}

async function ensureLanOn(){
  if (ST.lan && ST.lan.enabled) return true;
  const ok = await confirmBox('开启局域网服务', '生成局域网下载链接需要开启本机局域网服务（HTTP 48765 / UDP 48766）。\n\n开启后，同一 Wi‑Fi 下的电脑可以发现本机共享的项目并导入，也可以打开下载链接。离开时可在「局域网」页关闭。', '开启并继续', '取消');
  if (!ok) return false;
  const r = await api('lanSetEnabled', { enabled: true });
  ST.lan = r;
  if (!r || !r.enabled) { toast('开启失败：' + ((r && r.error) || '未知错误'), true); return false; }
  ST.lastLanSig = lanSig(r);
  return true;
}
async function buildProjectFile(kind){
  const base = safeFilename((ST.proj && ST.proj.projectName) || '项目');
  if (kind === 'fsp') return { filename: base + '.fsp', mime: 'application/json', text: JSON.stringify(ST.proj) };
  if (kind === 'html') return { filename: base + '_现场记录报告.html', mime: 'text/html', text: buildReportHtml() };
  if (kind === 'png') {
    const page = ST.drawPage || 'plan';
    const cache = await ensureDrawCache(page);
    if (!cache) return null;
    return { filename: base + '_' + (page === 'map' ? '方位图' : '平面图') + '.png', mime: 'image/png', base64: cache.dataUrl.split(',')[1] };
  }
  return null;
}
async function shareFileToWechat(payload, label){
  try {
    const r = await api('shareFile', Object.assign({ target: 'wechat' }, payload));
    if (r && r.ok) {
      if (r.target === 'wechat') toast('已调起微信分享：' + (label || payload.filename));
      else toast('未直接调起微信，已打开系统分享面板：' + (label || payload.filename));
    } else toast('分享失败：' + ((r && r.error) || '未知错误'), true);
  } catch (e) { toast('分享失败：' + errText(e), true); }
}
async function saveToPhone(kind){
  try {
    const payload = await buildProjectFile(kind);
    if (!payload) { toast('图纸渲染失败，无法导出 PNG', true); return; }
    const r = await api('saveFile', payload);
    if (kind === 'png' && ST.tab === 'draw') updateDrawBox();
    if (!r || r.cancelled) return;
    if (r.ok) toast('已保存：' + (kind === 'png' ? 'PNG 图纸' : (kind === 'fsp' ? '项目文件 .fsp' : '记录报告 .html')));
    else toast('保存失败：' + ((r && r.error) || '未知错误'), true);
  } catch (e) { toast('保存失败：' + errText(e), true); }
}
async function shareProjectToWechat(kind){
  try {
    const payload = await buildProjectFile(kind);
    if (!payload) { toast('图纸渲染失败，无法分享 PNG', true); return; }
    if (kind === 'png' && ST.tab === 'draw') updateDrawBox();
    await shareFileToWechat(payload, kind === 'png' ? 'PNG 图纸' : (kind === 'fsp' ? '项目文件 .fsp' : '记录报告 .html'));
  } catch (e) { toast('分享失败：' + errText(e), true); }
}
function openExportModal(r){
  modalResolve = null;
  const urls = (r.urls || []).map(u => '<div class="url-row"><div class="url-ip">' + esc(u.ip) + '</div><div class="url-text">' + esc(u.url) + '</div><button type="button" class="btn small" data-act="copy-text" data-text="' + esc(u.url) + '">复制链接</button></div>').join('');
  openModal(modalHead('局域网下载链接') +
    '<div class="modal-body"><p class="modal-msg">文件：<b>' + esc(r.filename) + '</b></p>' +
    '<p class="hint">在同一 Wi‑Fi 下，用电脑浏览器打开下列链接即可下载；也可以直接打开 <b>http://电脑同网段的手机IP:' + esc(r.port || '') + '/</b> 查看全部共享项目与导出文件。</p>' +
    '<div class="url-list">' + (urls || '<div class="muted">未获取到本机局域网 IP，请确认手机已连接 Wi‑Fi。</div>') + '</div>' +
    '<p class="hint">电脑端「特控火调勘查通」也可在「局域网」页直接导入本机共享的项目。</p></div>' +
    '<div class="modal-foot"><button type="button" class="btn primary" data-act="modal-close">完成</button></div>', { focus: false });
}
async function exportToLan(kind){
  if (!(await ensureLanOn())) return;
  try {
    const base = safeFilename((ST.proj && ST.proj.projectName) || '项目');
    let data;
    if (kind === 'fsp') data = { filename: base + '.fsp', mime: 'application/json', text: JSON.stringify(ST.proj) };
    else if (kind === 'html') data = { filename: base + '_现场记录报告.html', mime: 'text/html', text: buildReportHtml() };
    else if (kind === 'png') {
      const page = ST.drawPage || 'plan';
      const cache = await ensureDrawCache(page);
      if (!cache) { toast('图纸渲染失败，无法生成 PNG 下载链接', true); return; }
      data = { filename: base + '_' + (page === 'map' ? '方位图' : '平面图') + '.png', mime: 'image/png', base64: cache.dataUrl.split(',')[1] };
    } else return;
    const r = await api('lanExport', data);
    if (!r || !r.ok) { toast('生成下载链接失败：' + ((r && r.error) || '未知错误'), true); return; }
    openExportModal(r);
  } catch (e) { toast('生成下载链接失败：' + errText(e), true); }
}

/* ------------------------------ 局域网 ------------------------------ */
function lanSig(st){
  if (!st) return '';
  return JSON.stringify({
    e: !!st.enabled, p: st.port, u: st.udpPort, pn: st.peerName, err: st.error || '',
    ips: st.localIps || [], s: st.shares || [],
    peers: (st.peers || []).map(p => ({ id: p.peerId, n: p.peerName, ip: p.ip, port: p.port, v: p.version, m: !!p.manual, s: p.shares || [] }))
  });
}
function updateHomePill(){
  const b = document.querySelector('.hero-pill');
  if (!b) return;
  const on = !!(ST.lan && ST.lan.enabled);
  b.className = 'hero-pill' + (on ? ' on' : '');
  b.innerHTML = '<i></i>' + (on ? '局域网已开启' : '局域网未开启');
}
function updateExportLanLine(){
  const el = document.querySelector('.lan-state-line');
  if (!el) return;
  const on = !!(ST.lan && ST.lan.enabled);
  el.className = 'lan-state-line' + (on ? ' on' : '');
  el.textContent = on ? ('局域网服务已开启 · ' + (((ST.lan.localIps || []).join(' / ')) || '无 IP') + ' · 端口 ' + (ST.lan.port || '')) : '局域网服务未开启；点击上方按钮时会提示开启';
}
async function refreshLan(force){
  try {
    const st = await api('lanStatus', {});
    if (!st || (st.ok === false && st.enabled === undefined)) return;
    const sig = lanSig(st);
    const changed = sig !== ST.lastLanSig;
    const enabledChanged = !ST.lan || (!!ST.lan.enabled) !== (!!st.enabled);
    ST.lan = st;
    if (changed) ST.lastLanSig = sig;
    if (changed && ST.view === 'lan' && !ST.modal) render();
    if (enabledChanged) updateHomePill();
    if (ST.view === 'project' && ST.tab === 'export') updateExportLanLine();
  } catch (e) {}
}
function lanHtml(){
  const st = ST.lan || {};
  const enabled = !!st.enabled;
  const projects = ST.projects || [];
  const shared = projects.filter(p => p.shared);
  const copies = projects.filter(p => p.lanSource && p.lanSource.peerId && p.lanSource.shareId);
  const peers = Array.isArray(st.peers) ? st.peers : [];
  const ips = Array.isArray(st.localIps) ? st.localIps : [];
  const sharedRows = shared.length ? shared.map(p => {
    const nm = p.projectName || p.name || '未命名项目'; const id = p.id;
    return '<div class="lan-row"><div class="lan-row-main"><b>' + esc(nm) + '</b><span><span class="lan-tag on">已共享 · 第 ' + esc(p.shareRev || 0) + ' 版</span><span class="lan-row-sub">修改 ' + esc(fmtShort(p.modified)) + '</span></span></div>' +
      '<div class="lan-row-acts"><button type="button" class="btn small" data-act="lan-llog" data-id="' + esc(id) + '" data-name="' + esc(nm) + '">记录</button>' +
      '<button type="button" class="btn small" data-act="lan-unshare" data-id="' + esc(id) + '">取消共享</button></div></div>';
  }).join('') : '<div class="lan-peer-none">本机暂无共享项目。打开项目 →「导出」页 → 开启「共享此项目到局域网」。</div>';
  const peerCards = peers.length ? peers.map(p => {
    const pid = p.peerId || ''; const pname = p.peerName || p.ip || '设备';
    const shares = Array.isArray(p.shares) ? p.shares : [];
    let rows = '';
    if (!shares.length) rows = '<div class="lan-peer-none">该设备暂未共享项目</div>';
    else shares.forEach(s => {
      const sid = s.id || ''; const sname = s.projectName || s.name || '共享项目';
      rows += '<div class="lan-row"><div class="lan-row-main"><b>' + esc(sname) + '</b><span>第 ' + esc(s.rev || 0) + ' 版 · ' + esc(fmtShort(s.shareUpdatedAt || s.updatedAt)) + (s.shareUpdatedBy ? ' · ' + esc(s.shareUpdatedBy) : '') + '</span></div>' +
        '<div class="lan-row-acts"><button type="button" class="btn small primary" data-act="lan-import" data-peer="' + esc(pid) + '" data-share="' + esc(sid) + '" data-name="' + esc(sname) + '">导入到本机</button>' +
        '<button type="button" class="btn small" data-act="lan-rlog" data-peer="' + esc(pid) + '" data-share="' + esc(sid) + '" data-name="' + esc(sname) + '">记录</button></div></div>';
    });
    return '<div class="card lan-peer"><div class="lan-peer-head"><b>' + esc(pname) + '</b>' + (p.manual ? '<span class="badge gray">手动</span>' : '') +
      '<span class="lan-peer-addr">' + esc(p.ip || '') + ':' + esc(p.port || '') + (p.version ? ' · v' + esc(p.version) : '') + '</span></div>' + rows + '</div>';
  }).join('') : '';
  const copiesRows = copies.length ? copies.map(p => {
    const src = p.lanSource || {}; const nm = p.projectName || p.name || '副本'; const id = p.id;
    return '<div class="lan-row"><div class="lan-row-main"><b>' + esc(nm) + '</b><span><span class="lan-tag src">来源：' + esc(src.peerName || '局域网') + '</span><span class="lan-row-sub">基于共享第 ' + esc(src.rev || 0) + ' 版' + (src.lastUploadAt ? ' · 已上传 ' + esc(fmtShort(src.lastUploadAt)) : '') + '</span></span></div>' +
      '<div class="lan-row-acts"><button type="button" class="btn small" data-act="lan-open" data-id="' + esc(id) + '">打开</button>' +
      '<button type="button" class="btn small blue" data-act="lan-push" data-id="' + esc(id) + '">上传更新</button></div></div>';
  }).join('') : '<div class="lan-peer-none">还没有从局域网导入的共享副本。发现设备后点击「导入到本机」即可生成。</div>';
  return '<div class="page lan">' +
    '<header class="appbar"><div class="appbar-main"><div class="appbar-title">局域网空间</div><div class="appbar-sub">与电脑端「特控火调勘查通」同一局域网互通 · 默认关闭</div></div></header>' +
    '<div class="tab-body">' +
    '<div class="card lan-status-card"><div class="switch-row"><div><b>开启局域网共享</b><div class="muted small">HTTP ' + esc(st.port || 48765) + ' · UDP 发现 ' + esc(st.udpPort || 48766) + '</div></div>' +
      '<label class="switch"><input type="checkbox" id="lanToggle"' + (enabled ? ' checked' : '') + '><span></span></label></div>' +
      '<div class="lan-status-line' + (enabled ? ' on' : '') + '">' + (enabled ? ('已开启 · 本机 IP：' + (esc(ips.join(' / ')) || '—') + ' · 设备名称：' + esc(st.peerName || '')) : '未开启（开启后电脑端可在「局域网空间」发现本机共享的项目；也可导入电脑共享的项目）') + (st.error ? '<br><span class="err">提示：' + esc(st.error) + '</span>' : '') + '</div>' +
      '<div class="lan-tools"><button type="button" class="btn small" data-act="lan-refresh">刷新</button><button type="button" class="btn small" data-act="lan-name">修改设备名称</button><button type="button" class="btn small" data-act="lan-manual">手动添加设备</button></div></div>' +
    '<div class="lan-section-title"><b>局域网设备</b><span>' + peers.length + ' 个设备</span></div>' +
    (peerCards || '<div class="lan-empty">正在搜索局域网设备…<br>1. 确保手机与电脑连接同一 Wi‑Fi；2. 电脑端已开启「局域网共享」并共享了项目；3. 通常 2～5 秒内出现。<br>若路由器禁止 UDP 广播，可点击「手动添加设备」输入电脑 IP（默认端口 48765）。</div>') +
    '<div class="lan-section-title"><b>本机共享项目</b><span>' + shared.length + ' 个</span></div>' +
    '<div class="card">' + sharedRows + '</div>' +
    '<div class="lan-section-title"><b>我导入的共享副本</b><span>' + copies.length + ' 个</span></div>' +
    '<div class="card">' + copiesRows + '</div>' +
    '</div>' + bottomNav('lan') + '</div>';
}
function findPeer(pid){ return ((ST.lan && ST.lan.peers) || []).find(p => String(p.peerId) === String(pid)); }
function findShare(peer, sid){ return ((peer && peer.shares) || []).find(s => String(s.id) === String(sid)); }
async function setLanEnabled(enabled){
  const r = await api('lanSetEnabled', { enabled: !!enabled });
  ST.lan = r; ST.lastLanSig = lanSig(r);
  if (r && r.enabled) toast('已开启局域网共享（HTTP ' + r.port + ' / UDP ' + r.udpPort + '）');
  else if (enabled) toast('开启失败：' + ((r && r.error) || '未知错误'), true);
  else toast('已关闭局域网共享');
  if (ST.view === 'lan') render(); else if (ST.view === 'home') updateHomePill(); else if (ST.view === 'project' && ST.tab === 'export') render();
  refreshLan(false);
  if (ST.view === 'lan' || ST.view === 'home') { await loadProjects(); if (ST.view === 'lan' || ST.view === 'home') render(); }
}
async function toggleShare(id, shared){
  if (ST.curId === id) await flushSave();
  const r = await api('shareToggle', { id: id, shared: !!shared });
  if (r && r.ok) {
    if (ST.curId === id && ST.curMeta) {
      ST.curMeta.shared = !!r.shared; ST.curMeta.shareRev = r.shareRev || 0;
      if (r.shared) ST.baseRev = r.shareRev || 0;
    }
    const lanOn = !!(ST.lan && ST.lan.enabled);
    toast(r.shared ? ('已开启项目共享（共享第 ' + (r.shareRev || 1) + ' 版）' + (lanOn ? '' : '；开启局域网共享后电脑才能发现')) : '已取消项目共享');
    await loadProjects(); await refreshLan(true);
    if (ST.view === 'lan') render();
    else if (ST.view === 'project' && ST.tab === 'export') render();
  } else {
    toast('操作失败：' + ((r && r.error) || '未知错误'), true);
    if (ST.view === 'lan') render(); else if (ST.view === 'project' && ST.tab === 'export') render();
  }
}
async function importShare(pid, sid, shareName){
  try {
    const peer = findPeer(pid); const share = findShare(peer, sid) || {};
    const r = await api('lanFetchProject', { peerId: pid, shareId: sid });
    if (!r || !r.ok) { toast('导入失败：' + ((r && r.error) || '未知错误'), true); return; }
    let data; try { data = JSON.parse(r.text); } catch (e) { toast('导入失败：共享项目内容无效', true); return; }
    if (!data || !data.pages) { toast('导入失败：共享项目内容无效', true); return; }
    const rev = Number(r.rev != null ? r.rev : (r.shareRev || 0));
    const peerName = r.peerName || (peer && peer.peerName) || '局域网';
    const shareDisplay = shareName || share.projectName || r.projectName || r.name || '共享项目';
    data.appMeta = (data.appMeta && typeof data.appMeta === 'object') ? data.appMeta : {};
    data.appMeta.lanSource = { peerId: pid, peerName: peerName, shareId: sid, shareName: shareDisplay, rev: rev, owner: r.shareUpdatedBy || peerName, importedAt: Date.now() };
    const text2 = JSON.stringify(data);
    const existing = (ST.projects || []).find(p => p.lanSource && String(p.lanSource.peerId) === String(pid) && String(p.lanSource.shareId) === String(sid));
    if (existing) {
      const ok = await confirmBox('导入共享最新版本', '本机已有共享项目副本「' + (existing.projectName || existing.name) + '」（基于共享第 ' + (existing.lanSource.rev || 0) + ' 版），共享方最新为第 ' + rev + ' 版。\n\n点击「确定」：用共享最新版本覆盖本机副本（本机副本中尚未上传的修改将丢失）；点击「取消」：不覆盖。', '覆盖导入', '取消');
      if (!ok) return;
      if (ST.curId === existing.id) await flushSave();
      const sr = await api('projectSave', { id: existing.id, text: text2, force: true });
      if (sr && sr.ok) {
        toast('已更新本机共享副本：' + (existing.name || ''));
        await loadProjects();
        if (ST.curId === existing.id) await openProject(existing.id);
        if (ST.view === 'lan') render();
      } else toast('导入失败：' + ((sr && sr.error) || '未知错误'), true);
      return;
    }
    const name = shareDisplay + '（来自 ' + peerName + '）';
    const cr = await api('projectImportText', { name: name, text: text2 });
    if (cr && cr.ok) {
      toast('已把共享项目导入到本机：' + cr.name + '（第 ' + rev + ' 版）');
      await loadProjects();
      if (ST.view === 'lan') render();
    } else toast('导入失败：' + ((cr && cr.error) || '未知错误'), true);
  } catch (e) { toast('导入失败：' + errText(e), true); }
}
async function pushCopy(id){
  await flushSave();
  const pr = (ST.projects || []).find(p => p.id === id) || (ST.curId === id && ST.curMeta ? { lanSource: (ST.proj.appMeta && ST.proj.appMeta.lanSource) } : null);
  const src = pr && pr.lanSource;
  if (!src || !src.peerId || !src.shareId) { toast('该项目不是局域网共享导入的副本', true); return; }
  try {
    const lr = await api('projectLoad', { id: id });
    if (!lr || !lr.ok) { toast('读取本机副本失败：' + ((lr && lr.error) || '未知错误'), true); return; }
    let data; try { data = JSON.parse(lr.text); } catch (e) { toast('本机副本内容无效', true); return; }
    data.appMeta = (data.appMeta && typeof data.appMeta === 'object') ? data.appMeta : {};
    data.appMeta.lanSource = Object.assign({}, src, { importedAt: src.importedAt || Date.now() });
    const myName = (ST.lan && ST.lan.peerName) || (ST.info && ST.info.peerName) || '安卓设备';
    const pushData = JSON.parse(JSON.stringify(data));
    if (pushData.appMeta) delete pushData.appMeta.lanSource;
    const res = await api('lanPushProject', { peerId: src.peerId, shareId: src.shareId, text: JSON.stringify(pushData), baseRev: Number(src.rev || 0), note: '来自「' + myName + '」的更新' });
    if (res && res.ok && !res.conflict) {
      const newRev = Number(res.shareRev != null ? res.shareRev : (Number(src.rev || 0) + 1));
      data.appMeta.lanSource = Object.assign({}, src, { rev: newRev, lastUploadAt: Date.now() });
      const sr = await api('projectSave', { id: id, text: JSON.stringify(data), force: true });
      if (ST.curId === id && ST.proj) {
        ST.proj.appMeta = ST.proj.appMeta || {}; ST.proj.appMeta.lanSource = data.appMeta.lanSource;
        if (sr && sr.ok && sr.shareRev != null) { if (ST.curMeta) { ST.curMeta.shareRev = sr.shareRev; ST.curMeta.shared = !!sr.shared; } if (sr.shared) ST.baseRev = sr.shareRev; }
      }
      toast('已上传更新到共享项目（第 ' + newRev + ' 版）');
      await loadProjects(); await refreshLan(true);
      if (ST.view === 'lan') render(); else if (ST.view === 'project' && ST.curId === id) render();
    } else if (res && res.conflict) {
      toast('上传冲突：共享项目已被其他设备更新到第 ' + (res.shareRev || '?') + ' 版；请重新导入最新版本后再修改', true);
      refreshLan(true);
    } else {
      toast('上传失败：' + ((res && res.error) || '未知错误'), true);
    }
  } catch (e) { toast('上传失败：' + errText(e), true); }
}
function openLogModal(title, note, logs){
  modalResolve = null;
  const items = (logs && logs.length) ? logs.map(l => '<div class="log-item"><div class="log-head"><b>' + esc(l.action || '更新') + '</b><span>第 ' + esc(l.rev || 0) + ' 版 · ' + esc(fmtDateTime(l.ts)) + (l.client_name ? ' · ' + esc(l.client_name) : '') + '</span></div>' + (l.note ? '<div class="log-note">' + esc(l.note) + '</div>' : '') + '</div>').join('') : '<div class="empty small"><div class="empty-title">暂无改动记录</div></div>';
  openModal(modalHead(title) + '<div class="modal-body"><p class="hint">' + esc(note || '') + '</p><div class="log-list">' + items + '</div></div>' + modalFoot('<button type="button" class="btn primary" data-act="modal-close">关闭</button>'), { focus: false });
}
async function showRemoteLog(pid, sid, name){
  try {
    const r = await api('lanFetchLog', { peerId: pid, shareId: sid });
    if (!r || !r.ok) { toast('读取改动记录失败：' + ((r && r.error) || '未知错误'), true); return; }
    openLogModal('共享改动记录 · ' + (name || ''), '来自共享方设备的版本记录（按时间倒序）', r.logs || []);
  } catch (e) { toast('读取改动记录失败：' + errText(e), true); }
}
async function showLocalLog(id, name){
  try {
    const r = await api('lanLocalLogs', { id: id });
    openLogModal('共享改动记录 · ' + (name || ''), '记录本机共享项目的开启/取消共享、更新与版本冲突（按时间倒序）', (r && r.logs) || []);
  } catch (e) { toast('读取改动记录失败：' + errText(e), true); }
}

/* ------------------------------ 设置页 ------------------------------ */
function settingsHtml(){
  const s = ST.settings || {}; const lan = ST.lan || s.lan || {};
  return '<div class="page settings"><header class="appbar"><div class="appbar-main"><div class="appbar-title">设置</div><div class="appbar-sub">特控火调勘查通 · 安卓版 v' + esc(s.version || (ST.info && ST.info.version) || '1.0.0') + '</div></div></header>' +
    '<div class="tab-body">' +
    '<div class="card"><div class="card-title">局域网设备名称</div><div class="row-inline"><input id="setPeerName" class="input" value="' + esc(lan.peerName || s.peerName || '') + '" maxlength="40" placeholder="本机在局域网中的显示名称"><button type="button" class="btn primary" data-act="save-peer-name">保存</button></div><p class="hint">电脑端「局域网空间」看到的设备名；修改后自动广播。</p></div>' +
    '<div class="card"><div class="card-title">数据与存储</div><div class="kv"><span>项目数量</span><b>' + esc(s.projectCount != null ? s.projectCount : (ST.projects || []).length) + ' 个项目</b></div><div class="kv"><span>数据库</span><b class="mono">' + esc(s.dbPath || '应用私有目录') + '</b></div><p class="hint">项目保存在本机应用数据库（SQLite）；卸载应用或清除应用数据会删除本机项目，请及时导出 .fsp 或通过局域网回传到电脑端备份。</p></div>' +
    '<div class="card"><div class="card-title">与电脑端局域网对接</div><ul class="rules"><li>电脑端「特控火调勘查通」v3.x 在顶部「局域网」或设置页开启局域网共享（默认关闭）。</li><li>手机与电脑连接同一 Wi‑Fi，手机开启「局域网」页的共享开关后即可互相发现。</li><li>发现电脑共享项目后点击「导入到本机」生成本机副本；修改后可「上传更新到共享项目」，版本冲突时会拒绝覆盖并记录改动日志。</li><li>手机共享的项目会出现在电脑端「局域网空间」，电脑点「导入到本机」即可。</li><li>路由器若禁止 UDP 广播（48766），可在「局域网」页使用「手动添加设备」输入电脑 IP。</li></ul></div>' +
    '<div class="card"><div class="card-title">使用范围说明</div><p class="hint">安卓版聚焦现场记录与局域网协同：项目基本信息、时间线、现场照片、现场备注、图纸预览（复用电脑端渲染引擎）与导出。平面图/方位图绘制、损失统计表编辑、询问/勘验笔录排版与视频分析请在电脑端完成；本机可预览图纸、查看统计摘要，并将修改随项目回传。</p></div>' +
    '<div class="card"><div class="card-title">关于</div><div class="kv"><span>软件</span><b>特控火调勘查通 · 安卓版</b></div><div class="kv"><span>版本</span><b>v' + esc(s.version || '1.0.0') + '</b></div><div class="kv"><span>作者</span><b>刘灿</b></div><div class="kv"><span>版权</span><b>' + esc(APP_COPYRIGHT) + '</b></div><p class="hint">离线工具：不连接互联网、不上传云端；局域网共享与导出到局域网默认关闭，由用户手动开启。</p></div>' +
    '</div>' + bottomNav('settings') + '</div>';
}

/* ------------------------------ 弹窗：新建 / 菜单 ------------------------------ */
function openNewProjectModal(){
  modalResolve = null;
  openModal(modalHead('新建火灾项目') + '<div class="modal-body">' +
    field('项目名称 *', '<input id="npName" class="input" maxlength="60" placeholder="如：XX 小区 3 栋 2 单元 501 室火灾">') +
    field('起火单位（选填）', '<input id="npUnit" class="input" placeholder="单位 / 住宅名称">') +
    field('起火地址（选填）', '<input id="npAddr" class="input" placeholder="详细地址">') +
    '</div>' + modalFoot('<button type="button" class="btn" data-act="modal-close">取消</button><button type="button" class="btn primary" data-act="new-project-create">创建并打开</button>'));
}
async function createNewProject(){
  const name = (($('npName') && $('npName').value) || '').trim();
  if (!name) { toast('请输入项目名称', true); return; }
  const info = { unit: (($('npUnit') && $('npUnit').value) || '').trim(), address: (($('npAddr') && $('npAddr').value) || '').trim() };
  const r = await api('projectCreate', { name: name, info: info });
  if (!r || !r.ok) { toast('创建失败：' + ((r && r.error) || '未知错误'), true); return; }
  closeModal(null);
  await loadProjects();
  await openProject(r.folder);
  toast('已创建项目：' + r.name);
}
async function renameProject(name){
  const nm = String(name || '').trim();
  if (!nm) { toast('项目名称不能为空', true); render(); return; }
  if (ST.curMeta && nm === ST.curMeta.name) { if (ST.proj) ST.proj.projectName = nm; return; }
  const r = await api('projectRename', { id: ST.curId, name: nm });
  if (r && r.ok) {
    if (ST.curMeta) { ST.curMeta.name = r.name; ST.curMeta.projectName = r.name; }
    if (ST.proj) ST.proj.projectName = r.name;
    if (r.shareRev != null && ST.curMeta) { ST.curMeta.shareRev = r.shareRev; if (ST.curMeta.shared) ST.baseRev = r.shareRev; }
  } else { toast('重命名失败：' + ((r && r.error) || '未知错误'), true); render(); }
}
function openProjectMenu(){
  const shared = !!(ST.curMeta && ST.curMeta.shared);
  modalResolve = null;
  openModal(modalHead('项目操作') + '<div class="modal-body menu-list">' +
    '<button type="button" class="menu-item" data-act="menu-rename">重命名项目</button>' +
    '<button type="button" class="menu-item" data-act="menu-share">' + (shared ? '取消共享到局域网' : '共享到局域网') + '</button>' +
    '<button type="button" class="menu-item danger" data-act="delete-project">删除项目</button>' +
    '</div>' + modalFoot('<button type="button" class="btn" data-act="modal-close">取消</button>'), { focus: false });
}
async function deleteProjectFlow(){
  closeModal(null);
  const name = (ST.proj && ST.proj.projectName) || '该项目';
  const ok = await confirmBox('删除项目', '确定删除项目「' + name + '」吗？\n\n删除后本机无法恢复（已导出的 .fsp 文件和电脑端副本不受影响）。', '删除', '取消');
  if (!ok) return;
  clearTimeout(ST.saveTimer); ST.saveTimer = null; ST.dirty = false;
  const r = await api('projectDelete', { id: ST.curId });
  if (r && r.ok) {
    toast('已删除项目');
    ST.curId = null; ST.proj = null; ST.curMeta = null; ST.dirty = false; ST.saving = false; ST.view = 'home';
    render(); await loadProjects(); render();
  } else toast('删除失败：' + ((r && r.error) || '未知错误'), true);
}
async function importFileFlow(){
  try {
    const r = await api('importProjectFile', {});
    if (!r || r.cancelled) return;
    if (!r.ok) { toast('导入失败：' + ((r && r.error) || '未知错误'), true); return; }
    let data; try { data = JSON.parse(r.text); } catch (e) { toast('导入失败：文件不是有效的项目文件', true); return; }
    if (!data || !data.pages) { toast('导入失败：文件不是有效的项目文件', true); return; }
    const nm = data.projectName || String(r.name || '').replace(/\.(fsp|json)$/i, '') || '导入项目';
    const cr = await api('projectImportText', { name: nm, text: r.text });
    if (cr && cr.ok) {
      toast('已导入项目：' + cr.name);
      await loadProjects();
      if (ST.view === 'home' || ST.view === 'lan') render();
    } else toast('导入失败：' + ((cr && cr.error) || '未知错误'), true);
  } catch (e) { toast('导入失败：' + errText(e), true); }
}

/* ------------------------------ 全局事件 ------------------------------ */
document.addEventListener('click', async e => {
  const el = e.target.closest ? e.target.closest('[data-act]') : null;
  if (!el) return;
  const act = el.dataset.act;
  try {
    if (act === 'modal-mask') { if (e.target === el) closeModal(null); return; }
    if (act === 'modal-close') { closeModal(null); return; }
    if (act === 'modal-cancel') { closeModal(false); return; }
    if (act === 'modal-ok') { closeModal(true); return; }
    if (act === 'prompt-ok') { submitPrompt(); return; }
    if (act === 'prompt-cancel') { closeModal(null); return; }
    if (act === 'conflict-reload') { closeModal('reload'); return; }
    if (act === 'conflict-overwrite') { closeModal('overwrite'); return; }
    switch (act) {
      case 'nav': {
        const v = el.dataset.view;
        if (v === 'home') await goHome(); else await switchTop(v);
        return;
      }
      case 'go-lan': await switchTop('lan'); return;
      case 'back': await goHome(); return;
      case 'open-project': await openProject(el.dataset.id); return;
      case 'new-project': openNewProjectModal(); return;
      case 'new-project-create': await createNewProject(); return;
      case 'import-file': await importFileFlow(); return;
      case 'project-menu': openProjectMenu(); return;
      case 'menu-rename': {
        closeModal(null);
        const cur = (ST.proj && ST.proj.projectName) || '';
        const nm = await promptBox('重命名项目', '新的项目名称', cur, { placeholder: '项目名称' });
        if (nm == null) return;
        await renameProject(nm);
        render();
        return;
      }
      case 'menu-share': closeModal(null); await toggleShare(ST.curId, !(ST.curMeta && ST.curMeta.shared)); return;
      case 'delete-project': await deleteProjectFlow(); return;
      case 'tab': await switchTab(el.dataset.tab); return;
      case 'draw-page': {
        ST.drawPage = el.dataset.page === 'map' ? 'map' : 'plan';
        render();
        return;
      }
      case 'draw-retry': ST.drawLoadingFor = null; await requestDrawing(); return;
      case 'draw-full': openDrawFull(); return;
      case 'zoom-in': zoomDraw(0.25); return;
      case 'zoom-out': zoomDraw(-0.25); return;
      case 'zoom-reset': ST.zoom = 1; { const img = $('zoomImg'); if (img) img.style.width = '100%'; const btn = document.querySelector('[data-act="zoom-reset"]'); if (btn) btn.textContent = '100%'; } return;
      case 'export-draw-png': await saveToPhone('png'); return;
      case 'rec-seg': ST.recSeg = el.dataset.seg === 'inspection' ? 'inspection' : 'inquiry'; render(); return;
      case 'rec-add': await addRecordFlow(el.dataset.kind); return;
      case 'rec-edit': ST.recKind = el.dataset.kind === 'inspection' ? 'inspection' : 'inquiry'; ST.recEditId = el.dataset.id || ''; render(); window.scrollTo(0, 0); return;
      case 'rec-back': ST.recEditId = ''; render(); window.scrollTo(0, 0); return;
      case 'rec-done': ST.recEditId = ''; render(); await flushSave(true); toast('笔录已保存（随项目文件同步到电脑端）'); return;
      case 'rec-del': await delRecordFlow(el.dataset.kind, el.dataset.id); return;
      case 'rec-qa-add': { const rec = recFind('inquiry', ST.recEditId); if (rec) { rec.qa.push({ q: '', a: '' }); scheduleSave(); render(); } return; }
      case 'rec-qa-del': { const rec = recFind('inquiry', ST.recEditId); const i = parseInt(el.dataset.idx, 10) || 0; if (rec && rec.qa.length > 1) { rec.qa.splice(i, 1); scheduleSave(); render(); } else toast('至少保留一条问答', true); return; }
      case 'rec-person-add': { const rec = recFind('inspection', ST.recEditId); if (rec) { rec.personnel.push({ name: '', unit: '', duty: '' }); scheduleSave(); render(); } return; }
      case 'rec-person-del': { const rec = recFind('inspection', ST.recEditId); const i = parseInt(el.dataset.idx, 10) || 0; if (rec && rec.personnel.length > 1) { rec.personnel.splice(i, 1); scheduleSave(); render(); } else toast('至少保留一名人员', true); return; }
      case 'rec-insert-kp': { const rec = recFind('inspection', ST.recEditId); if (!rec) return; const txt = kpDigestText(); if (!txt) { toast('还没有关键点记录', true); return; } rec.detail = (rec.detail ? rec.detail + '\n' : '') + txt; scheduleSave(); render(); toast('已把关键点要点追加到「（三）细项勘验」'); return; }
      case 'add-event': openEventModal(null); return;
      case 'edit-event': if (el.dataset.id) openEventModal(el.dataset.id); return;
      case 'ev-now': { const t = $('evTime'); if (t) { t.value = nowDisplayTime(); } return; }
      case 'ev-save': await saveEventFromModal(el.dataset.id || ''); return;
      case 'del-event': await deleteEventFlow(el.dataset.id); return;
      case 'add-photo': await addPhotoFlow(el.dataset.source); return;
      case 'view-photo': openPhotoModal(el.dataset.id); return;
      case 'photo-save': savePhotoCaption(); return;
      case 'photo-delete': await deletePhotoFlow(); return;
      case 'add-video': await addVideoFlow(el.dataset.source); return;
      case 'recon-start': await reconStartFlow(); return;
      case 'recon-export': await reconExportFlow(); return;
      case 'recon-discard': await reconDiscardFlow(); return;
      case 'view-video': openVideoModal(el.dataset.id); return;
      case 'video-save': saveVideoCaption(); return;
      case 'video-delete': await deleteVideoFlow(); return;
      case 'sketch-new': await newSketchFlow(); return;
      case 'sketch-edit': openSketchEditor(el.dataset.id); return;
      case 'sketch-del': await deleteSketchFlow(el.dataset.id); return;
      case 'sketch-png': await exportSketchById(el.dataset.id); return;
      case 'sketch-tool': { const ed = ST.sketch; if (ed) { syncSketchName(); ed.tool = (el.dataset.tool === 'eraser' || el.dataset.tool === 'text') ? el.dataset.tool : 'pen'; renderSketchEditor(); } return; }
      case 'sketch-color': { const ed = ST.sketch; if (ed) { syncSketchName(); ed.color = el.dataset.color || '#1c2430'; if (ed.tool === 'eraser') ed.tool = 'pen'; renderSketchEditor(); } return; }
      case 'sketch-width': { const ed = ST.sketch; if (ed) { syncSketchName(); ed.width = Number(el.dataset.width) || 0.009; renderSketchEditor(); } return; }
      case 'sketch-undo': syncSketchName(); sketchUndo(); return;
      case 'sketch-redo': syncSketchName(); sketchRedo(); return;
      case 'sketch-clear': await clearSketchFlow(); return;
      case 'sketch-export': await exportSketchEditorPng(); return;
      case 'sketch-share': if (el.dataset.id) await shareSketchById(el.dataset.id); else await shareSketchEditorPng(); return;
      case 'sketch-save': await saveSketchEditor(); return;
      case 'sketch-close': await closeSketchEditor(); return;
      case 'kp-add': openKpModal(null); return;
      case 'kp-edit': openKpModal(el.dataset.id); return;
      case 'kp-del': await deleteKpFlow(el.dataset.id); return;
      case 'kp-save': await saveKpFromModal(el.dataset.id || ''); return;
      case 'kp-rec': await toggleKpRecord(); return;
      case 'kp-stt': await kpSpeechToText(); return;
      case 'kp-rec-clear': { ST.kpAudio = null; const box = $('kpAudioBox'); if (box) box.innerHTML = ''; const clr = $('kpRecClear'); if (clr) clr.style.display = 'none'; const tm = $('kpRecTime'); if (tm) tm.textContent = ''; toast('已删除语音'); return; }
      case 'kp-digest': openKpDigestModal(); return;
      case 'kp-copy-digest': await copyKpDigest(); return;
      case 'kp-export-txt': await exportKpTxt(); return;
      case 'kp-share-txt': await shareKpTxt(); return;
      case 'save-phone': await saveToPhone(el.dataset.kind); return;
      case 'share-wechat': await shareProjectToWechat(el.dataset.kind); return;
      case 'lan-export': await exportToLan(el.dataset.kind); return;
      case 'push-copy': await pushCopy(ST.curId); return;
      case 'copy-log': await showLocalLog(ST.curId, (ST.proj && ST.proj.projectName) || ''); return;
      case 'copy-text': {
        const txt = el.dataset.text || '';
        const r = await api('copyText', { text: txt });
        if (r && r.ok) toast('已复制到剪贴板'); else toast('复制失败', true);
        return;
      }
      case 'lan-refresh': await refreshLan(true); render(); return;
      case 'lan-name': {
        const cur = (ST.lan && ST.lan.peerName) || '';
        const nm = await promptBox('修改设备名称', '本机在局域网中的显示名称（最多 40 字）', cur, { placeholder: '如：安卓-现场勘查手机' });
        if (nm == null) return;
        const r = await api('lanSetPeerName', { name: nm });
        if (r && r.ok) { if (ST.lan) ST.lan.peerName = r.peerName; if (ST.info) ST.info.peerName = r.peerName; toast('设备名称已保存：' + r.peerName); await refreshLan(true); render(); }
        else toast('保存失败：' + ((r && r.error) || '未知错误'), true);
        return;
      }
      case 'lan-manual': {
        const addr = await promptBox('手动添加设备', '输入电脑端 IP 或 IP:端口（默认端口 48765）', '', { placeholder: '如 192.168.1.100 或 192.168.1.100:48765', hint: '适用于路由器禁止 UDP 广播时；电脑端需已开启局域网共享。' });
        if (addr == null) return;
        const r = await api('lanAddManual', { addr: String(addr).trim() });
        if (r && r.ok) { toast('已添加设备：' + ((r.peer && r.peer.peerName) || '')); await refreshLan(true); render(); }
        else toast('添加失败：' + ((r && r.error) || '未知错误'), true);
        return;
      }
      case 'lan-import': await importShare(el.dataset.peer, el.dataset.share, el.dataset.name); return;
      case 'lan-rlog': await showRemoteLog(el.dataset.peer, el.dataset.share, el.dataset.name); return;
      case 'lan-llog': await showLocalLog(el.dataset.id, el.dataset.name); return;
      case 'lan-unshare': await toggleShare(el.dataset.id, false); return;
      case 'lan-open': await openProject(el.dataset.id); return;
      case 'lan-push': await pushCopy(el.dataset.id); return;
      case 'save-peer-name': {
        const inp = $('setPeerName'); const nm = ((inp && inp.value) || '').trim();
        if (!nm) { toast('设备名称不能为空', true); return; }
        const r = await api('settingsSet', { peerName: nm });
        if (r && r.ok) { ST.settings = r; if (r.lan) ST.lan = r.lan; if (ST.info) ST.info.peerName = r.peerName; toast('设备名称已保存：' + r.peerName); render(); }
        else toast('保存失败：' + ((r && r.error) || '未知错误'), true);
        return;
      }
      default: return;
    }
  } catch (err) {
    toast('操作失败：' + errText(err), true);
  }
});

document.addEventListener('input', e => {
  const el = e.target;
  if (!el || !el.dataset) return;
  if (applyRecInput(el)) return;
  const f = el.dataset.field;
  if (!f || ST.view !== 'project' || !ST.proj) return;
  if (f === 'projectName') { ST.proj.projectName = el.value; scheduleSave(); return; }
  if (['unit', 'address', 'fireTime', 'investigator', 'notes'].indexOf(f) >= 0) {
    const m = ensureMobile(ST.proj); m[f] = el.value; scheduleSave();
  }
});

document.addEventListener('change', async e => {
  const el = e.target;
  if (!el) return;
  if (el.type === 'checkbox' || el.tagName === 'SELECT') { if (applyRecInput(el)) return; }
  try {
    if (el.id === 'lanToggle') { await setLanEnabled(!!el.checked); return; }
    if (el.id === 'projShareToggle') { await toggleShare(ST.curId, !!el.checked); return; }
    if (el.dataset && el.dataset.change === 'rename' && el.dataset.field === 'projectName') {
      if (ST.view === 'project' && ST.proj) { await renameProject(el.value); el.value = (ST.proj && ST.proj.projectName) || el.value; const t = document.querySelector('.appbar-title'); if (t) t.textContent = (ST.proj && ST.proj.projectName) || ''; }
      return;
    }
    if (el.dataset && el.dataset.field === 'fireTime' && ST.view === 'project' && ST.proj) { ensureMobile(ST.proj).fireTime = el.value || ''; scheduleSave(); }
  } catch (err) { toast('操作失败：' + errText(err), true); }
});

/* ------------------------------ 安卓返回键 / 生命周期 ------------------------------ */
window.__tkBack = function(){
  if (ST.modal) {
    if (ST.sketch) { try { closeSketchEditor(); } catch (e) { closeModal(null); } return 'handled'; }
    closeModal(null); return 'handled';
  }
  if (ST.view === 'project') { goHome(); return 'handled'; }
  if (ST.view !== 'home') { switchTop('home'); return 'handled'; }
  return 'exit';
};
window.__tkPause = function(){
  stopCompassPreview();
  if (ST.kpRecording) { ST.kpRecording = false; stopKpTimer(); try { api('recordStop', { discard: true }).catch(() => {}); } catch (e) {} }
  if (ST.curId && ST.dirty) { try { flushSave(); } catch (e) {} }
};
window.__tkResume = function(){ syncPhotoCompass(); if (ST.view === 'lan' || ST.view === 'home') refreshLan(false); };
window.addEventListener('pagehide', () => { if (ST.curId && ST.dirty) { try { flushSave(); } catch (e) {} } });

/* ------------------------------ 启动 ------------------------------ */
async function boot(){
  try { const r = await api('appInfo', {}); if (r && r.ok) ST.info = r; } catch (e) {}
  await loadProjects();
  try { const st = await api('lanStatus', {}); if (st) ST.lan = st; } catch (e) {}
  ST.view = 'home';
  render();
  setInterval(() => { if (ST.view === 'lan' || ST.view === 'home') refreshLan(false); }, 3200);
}
boot().catch(e => {
  const app = $('app');
  if (app) app.innerHTML = '<div class="empty" style="margin:40px 16px"><div class="empty-ico">⚠️</div><div class="empty-title">加载失败</div><div class="empty-sub">' + esc(errText(e)) + '</div></div>';
});
