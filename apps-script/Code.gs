/**
 * PHẦN MỀM ĐĂNG KÝ GIẢI NGÂN – THU NỢ T+1 · PHÒNG KHƯT 2 · BIDV
 * Backend Google Apps Script: đọc/ghi trực tiếp vào Google Sheet đăng ký.
 *
 * CÁCH CÀI: xem mục "Cài đặt" trong nút "Hướng dẫn" của app, hoặc file hướng dẫn kèm theo.
 */

/* ======================= CẤU HÌNH – CÓ THỂ SỬA ======================= */
const VERSION = '2.0 (07/12/2026)'; // dùng để kiểm tra đã dán đúng bản mới
const SPREADSHEET_ID = '1haIy34GWWcWx3Aimb1TI7GBnZCoHxNr9saVmg_4M_Hs';
const TZ = 'Asia/Ho_Chi_Minh';

// Cột ghi dữ liệu trên sheet đăng ký (sheet "dd.mm.yyyy")
const COLS = {
  phong: 'C',      // Phòng
  ten: 'D',        // Tên khách hàng
  cif: 'E',        // Số CIF
  phanKhuc: 'F',   // Phân khúc
  loaiTien: 'G',   // Loại tiền
  laiSuat: 'H',    // Lãi suất
  kyHan: 'I',      // Kỳ hạn
  uuTien: 'J',     // Đối tượng ưu tiên
  duNo1: 'K',      // Dư nợ ngày làm việc T-2 (so với ngày giải ngân)
  duNo2: 'L',      // Dư nợ ngày làm việc T-1
  soTienGN: 'M',   // Số tiền đăng ký giải ngân
  mucDich: 'P',    // Mục đích vay
  thuNo: 'Q',      // Dự kiến thu nợ ngày giải ngân (T+1)
  mucDichCT: 'U',  // Mục đích cụ thể
  nim: 'V',        // NIM %
  roa: 'W',        // ROA
  lscv: 'Y'        // LSCV
};

// Cột trên sheet "THỰC TẾ dd.mm.yyyy" (phê duyệt)
const APPROVE_COLS = { approve: 'K', phong: 'C', ten: 'D', cif: 'E', soTienGN: 'M', mucDich: 'P', thuNo: 'Q' };

const TABLE_LAST_COL = 'AC';  // cột cuối của bảng đăng ký (bảng tổng hợp bên phải từ AD không bị đụng tới)
const PCT_KEYS = ['laiSuat', 'nim', 'roa', 'lscv']; // nếu ô định dạng %, app tự chia 100 khi ghi
const HEADER_KEYWORD = 'ten khach hang'; // dùng để tự dò dòng tiêu đề
const HEADER_ROW_FALLBACK = 7;           // nếu không dò được
const NOTE_TAG = 'APP-KHUT2';            // ghi chú đánh dấu món do app nhập (ở ô Tên KH)
const APP_PIN = '';                      // đặt mã PIN (vd '2468') nếu muốn chỉ người có mã mới ghi được. Để '' = không dùng.

/* ======================= ĐIỂM VÀO WEB APP ======================= */
function doGet(e) {
  if (e && e.parameter && e.parameter.action) {
    let pl = {};
    try { pl = JSON.parse(e.parameter.payload || '{}'); } catch (err) {}
    const res = safeRun_(e.parameter.action, pl);
    const cb = String(e.parameter.callback || '');
    if (/^[A-Za-z_$][\w$]{0,60}$/.test(cb))
      return ContentService.createTextOutput(cb + '(' + JSON.stringify(res) + ');').setMimeType(ContentService.MimeType.JAVASCRIPT);
    return json_(res);
  }
  let out;
  try { out = HtmlService.createHtmlOutputFromFile('Index'); }
  catch (err) { // Không có file Index: chỉ dùng làm cổng kết nối cho app trên GitHub
    out = HtmlService.createHtmlOutput('<meta name="viewport" content="width=device-width,initial-scale=1"><div style="font-family:sans-serif;padding:24px;text-align:center"><h2 style="color:#006b68">✅ Kết nối Google Sheet đã sẵn sàng</h2><p>Phiên bản Code.gs: <b>' + VERSION + '</b></p><p>Mở app tại <a href="https://ctknvpf5zs-sudo.github.io/KHUT-2/">ctknvpf5zs-sudo.github.io/KHUT-2</a></p></div>');
  }
  return out.setTitle('KHƯT2 · Đăng ký giải ngân – thu nợ')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function doPost(e) {
  let body = {};
  try { body = JSON.parse(e.postData.contents || '{}'); } catch (err) {}
  return json_(safeRun_(body.action, body.payload || {}));
}

function safeRun_(action, payload) {
  try { return { ok: true, data: apiRouter(action, payload) }; }
  catch (err) { return { ok: false, error: String(err && err.message || err) }; }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** Được gọi bởi google.script.run hoặc doPost */
function apiRouter(action, p) {
  p = p || {};
  if (APP_PIN && action !== 'ping' && String(p.pin || '') !== String(APP_PIN)) throw new Error('PIN_REQUIRED');
  switch (action) {
    case 'ping': return { pong: true, pin: !!APP_PIN, version: VERSION };
    case 'load': return load_(p.ymd, p.sheetName);
    case 'add': return withLock_(() => add_(p));
    case 'update': return withLock_(() => update_(p));
    case 'delete': return withLock_(() => del_(p));
    default: throw new Error('Hành động không hợp lệ: ' + action);
  }
}

/* ======================= TIỆN ÍCH ======================= */
function colIdx_(L) { let n = 0; for (const c of String(L).toUpperCase()) n = n * 26 + (c.charCodeAt(0) - 64); return n; }
function norm_(s) {
  return String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/\s+/g, ' ').trim();
}
function nowStr_() { return Utilities.formatDate(new Date(), TZ, 'dd/MM/yyyy HH:mm:ss'); }
function cellOut_(v) { return v instanceof Date ? Utilities.formatDate(v, TZ, 'dd/MM/yyyy') : v; }
function withLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) throw new Error('Hệ thống đang bận (nhiều người cùng cập nhật). Vui lòng thử lại sau vài giây.');
  try { return fn(); } finally { lock.releaseLock(); }
}
function ss_() { return SpreadsheetApp.openById(SPREADSHEET_ID); }

function dateKeys_(ymd) {
  const m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) throw new Error('Chưa chọn ngày giải ngân hợp lệ.');
  const y = +m[1], mo = +m[2], d = +m[3], p = n => ('0' + n).slice(-2);
  return { main: p(d) + '.' + p(mo) + '.' + y, keys: [p(d) + '.' + p(mo) + '.' + y, d + '.' + mo + '.' + y, p(d) + '/' + p(mo) + '/' + y] };
}

/** Tìm sheet đăng ký + sheet THỰC TẾ theo ngày */
function findSheets_(ss, ymd) {
  const dk = dateKeys_(ymd);
  const reg = [], actual = [];
  ss.getSheets().forEach(sh => {
    const n = sh.getName();
    const hit = dk.keys.some(k => new RegExp('(^|[^0-9])' + k.replace(/[./]/g, '\\$&') + '([^0-9]|$)').test(n));
    if (!hit) return;
    if (norm_(n).indexOf('thuc te') >= 0) actual.push(n); else reg.push(n);
  });
  reg.sort((a, b) => (a.trim() === dk.main ? -1 : 0) - (b.trim() === dk.main ? -1 : 0) || a.length - b.length);
  return { main: dk.main, reg, actual };
}

function headerRow_(sh) {
  const n = Math.min(25, sh.getLastRow());
  if (n < 1) return HEADER_ROW_FALLBACK;
  const vals = sh.getRange(1, 1, n, Math.min(sh.getLastColumn(), 30)).getValues();
  const cD = colIdx_(COLS.ten) - 1;
  for (let i = 0; i < n; i++) if (norm_(vals[i][cD]).indexOf(HEADER_KEYWORD) >= 0) return i + 1;
  for (let i = 0; i < n; i++) if (vals[i].some(v => norm_(v).indexOf(HEADER_KEYWORD) >= 0)) return i + 1;
  return HEADER_ROW_FALLBACK;
}

/** Trạng thái khoá: dựa trên chức năng "Bảo vệ trang tính/dải ô" của Google Sheet */
function lockInfo_(sh, headerRow) {
  const cTen = colIdx_(COLS.ten);
  try {
    const ps = sh.getProtections(SpreadsheetApp.ProtectionType.SHEET);
    for (const p of ps) {
      if (p.isWarningOnly()) continue;
      const un = p.getUnprotectedRanges();
      const open = un.some(r => r.getColumn() <= cTen && r.getLastColumn() >= cTen && r.getLastRow() > headerRow);
      if (!open) return { locked: true, reason: 'Sheet đang được bảo vệ (đã khoá đăng ký).' };
    }
    const rs = sh.getProtections(SpreadsheetApp.ProtectionType.RANGE);
    for (const p of rs) {
      if (p.isWarningOnly()) continue;
      const r = p.getRange();
      if (r.getColumn() <= cTen && r.getLastColumn() >= cTen && r.getRow() <= headerRow + 1 && r.getLastRow() >= sh.getLastRow())
        return { locked: true, reason: 'Vùng nhập liệu đang bị khoá.' };
    }
  } catch (e) {
    return { locked: false, reason: 'Không đọc được trạng thái bảo vệ: ' + e.message };
  }
  return { locked: false, reason: '' };
}

function validationList_(sh, row, col) {
  try {
    const dv = sh.getRange(row, col).getDataValidation();
    if (!dv) return [];
    const t = dv.getCriteriaType(), a = dv.getCriteriaValues();
    if (t === SpreadsheetApp.DataValidationCriteria.VALUE_IN_LIST) return a[0].map(String);
    if (t === SpreadsheetApp.DataValidationCriteria.VALUE_IN_RANGE)
      return a[0].getValues().flat().filter(v => v !== '' && v != null).map(String);
  } catch (e) {}
  return [];
}

function readRows_(sh, headerRow) {
  const last = sh.getLastRow();
  if (last <= headerRow) return [];
  const maxC = Math.max.apply(null, Object.keys(COLS).map(k => colIdx_(COLS[k])));
  const rng = sh.getRange(headerRow + 1, 1, last - headerRow, maxC);
  const vals = rng.getValues(), disp = rng.getDisplayValues();
  const notes = sh.getRange(headerRow + 1, colIdx_(COLS.ten), last - headerRow, 1).getNotes();
  const fmts = rng.getNumberFormats();
  const out = [];
  for (let i = 0; i < vals.length; i++) {
    const g = k => vals[i][colIdx_(COLS[k]) - 1];
    const ten = String(g('ten')).trim(), cif = String(g('cif')).trim();
    if (!ten || (!cif && !String(g('phong')).trim())) continue;
    if (/^tong/.test(norm_(ten)) || /^tong/.test(norm_(g('phong')))) continue;
    const data = {}, show = {};
    Object.keys(COLS).forEach(k => {
      let v = cellOut_(g(k));
      if (PCT_KEYS.indexOf(k) >= 0 && typeof v === 'number' && String(fmts[i][colIdx_(COLS[k]) - 1]).indexOf('%') >= 0) v = Math.round(v * 1e6) / 1e4;
      data[k] = v; show[k] = disp[i][colIdx_(COLS[k]) - 1];
    });
    const note = String(notes[i][0] || '');
    const tagged = note.indexOf(NOTE_TAG + '|') === 0;
    out.push({ row: headerRow + 1 + i, id: tagged ? note.split('|')[1] : '', app: tagged, by: tagged ? (note.split('|')[3] || '') : '', data, show });
  }
  return out;
}

function approvals_(ss, name) {
  const sh = ss.getSheetByName(name);
  if (!sh) return [];
  const hr = headerRow_(sh), last = sh.getLastRow();
  if (last <= hr) return [];
  const maxC = Math.max.apply(null, Object.keys(APPROVE_COLS).map(k => colIdx_(APPROVE_COLS[k])));
  const rng = sh.getRange(hr + 1, 1, last - hr, maxC);
  const vals = rng.getValues(), disp = rng.getDisplayValues();
  const out = [];
  const ticked = v => v === true || ['x', 'v', '✓', '✔', 'true', 'co', 'ok', 'duyet', 'da duyet', 'phe duyet', 'dong y', '1'].indexOf(norm_(v)) >= 0;
  vals.forEach((r, i) => {
    const g = k => r[colIdx_(APPROVE_COLS[k]) - 1], s = k => disp[i][colIdx_(APPROVE_COLS[k]) - 1];
    if (!String(g('ten')).trim() || !ticked(g('approve'))) return;
    out.push({ row: hr + 1 + i, phong: s('phong'), ten: s('ten'), cif: s('cif'), soTienGN: s('soTienGN'), thuNo: s('thuNo'), mucDich: s('mucDich') });
  });
  return out;
}

/* ======================= API ======================= */
function load_(ymd, sheetName) {
  const ss = ss_();
  const f = findSheets_(ss, ymd);
  const res = { now: nowStr_(), expectedName: f.main, candidates: f.reg, sheet: null, rows: [], options: {}, headers: {}, approval: null };
  const name = sheetName && f.reg.indexOf(sheetName) >= 0 ? sheetName : f.reg[0];
  if (name) {
    const sh = ss.getSheetByName(name);
    const hr = headerRow_(sh);
    const li = lockInfo_(sh, hr);
    res.sheet = { name, headerRow: hr, locked: li.locked, reason: li.reason, gid: sh.getSheetId() };
    res.rows = readRows_(sh, hr);
    const hv = sh.getRange(hr, 1, 1, Math.max(sh.getLastColumn(), 1)).getDisplayValues()[0];
    Object.keys(COLS).forEach(k => res.headers[k] = hv[colIdx_(COLS[k]) - 1] || '');
    ['phong', 'phanKhuc', 'loaiTien', 'uuTien', 'mucDich', 'mucDichCT'].forEach(k => {
      const l = validationList_(sh, hr + 1, colIdx_(COLS[k]));
      if (l.length) res.options[k] = l;
    });
    const sug = {};
    ['phanKhuc', 'mucDich', 'mucDichCT'].forEach(k => {
      sug[k] = Array.from(new Set(res.rows.map(r => String(r.show[k] || '').trim()).filter(Boolean))).slice(0, 60);
    });
    res.suggest = sug;
  }
  return res;
}

function openFor_(p) {
  const ss = ss_();
  const f = findSheets_(ss, p.ymd);
  const name = p.sheetName && f.reg.indexOf(p.sheetName) >= 0 ? p.sheetName : f.reg[0];
  if (!name) throw new Error('Chưa có sheet "' + f.main + '" cho ngày giải ngân này.');
  const sh = ss.getSheetByName(name);
  const hr = headerRow_(sh);
  const li = lockInfo_(sh, hr);
  if (li.locked) throw new Error('Sheet "' + name + '" đang KHOÁ. ' + li.reason);
  return { ss, sh, hr, name };
}

function cleanData_(d) {
  const out = {};
  Object.keys(COLS).forEach(k => {
    if (!(k in d)) return;
    let v = d[k];
    if (typeof v === 'string') v = v.trim();
    out[k] = v;
  });
  if (!out.phong) throw new Error('Thiếu Phòng.');
  if (!out.ten) throw new Error('Thiếu Tên khách hàng.');
  return out;
}

/** Ghi từng ô, bỏ qua ô đang có công thức để không phá sheet */
function writeRow_(sh, row, data, isUpdate) {
  const maxC = Math.max.apply(null, Object.keys(COLS).map(k => colIdx_(COLS[k])));
  const formulas = sh.getRange(row, 1, 1, maxC).getFormulas()[0];
  const fmts = sh.getRange(row, 1, 1, maxC).getNumberFormats()[0];
  const ref = row > 1 ? sh.getRange(row - 1, 1, 1, maxC).getNumberFormats()[0] : fmts;
  const skipped = [];
  Object.keys(data).forEach(k => {
    const c = colIdx_(COLS[k]);
    const v = data[k];
    if (formulas[c - 1]) { if (v !== '' && v != null) skipped.push(COLS[k]); return; }
    if (!isUpdate && (v === '' || v == null)) return;
    let val = v == null ? '' : v;
    if (PCT_KEYS.indexOf(k) >= 0 && typeof val === 'number' && (String(fmts[c - 1]) + String(ref[c - 1])).indexOf('%') >= 0) val = val / 100;
    sh.getRange(row, c).setValue(val);
  });
  return skipped;
}

function findWriteRow_(sh, hr, data) {
  const last = Math.max(sh.getLastRow(), hr);
  const n = last - hr;
  if (n <= 0) return hr + 1;
  const cA = 1, cC = colIdx_(COLS.phong), cD = colIdx_(COLS.ten), cE = colIdx_(COLS.cif);
  const vals = sh.getRange(hr + 1, 1, n, Math.max(cC, cD, cE)).getValues();
  const key = s => norm_(s).replace(/[^a-z0-9]/g, '');
  const np = key(data.phong);
  const empty = r => !String(r[cC - 1]).trim() && !String(r[cD - 1]).trim() && !String(r[cE - 1]).trim();
  let lastSame = -1, firstEmpty = -1, totalRow = -1;
  for (let i = 0; i < n; i++) {
    const r = vals[i], c = key(r[cC - 1]), d = String(r[cD - 1]).trim();
    if (c === np && !d && !String(r[cE - 1]).trim()) { data.phong = String(r[cC - 1]).trim(); return hr + 1 + i; } // dòng trống kẻ sẵn
    if (c === np && d) lastSame = i;
    if (firstEmpty < 0 && empty(r) && i > 0) firstEmpty = i;
    if (/^tong cong|^tong chi nhanh/.test(norm_(r[cD - 1]))) totalRow = i;
  }
  if (lastSame >= 0) {
    const r = hr + 1 + lastSame;
    data.phong = String(vals[lastSame][cC - 1]).trim(); // giữ đúng cách viết tên phòng trên sheet
    // Chèn dòng TRƯỚC món cuối của phòng rồi đẩy món cuối lên, để công thức "Tổng phòng" tự bao gồm dòng mới
    const W = colIdx_(TABLE_LAST_COL);
    sh.getRange(r, 1, 1, W).insertCells(SpreadsheetApp.Dimension.ROWS); // chỉ đẩy bảng A:AC xuống
    sh.getRange(r + 1, 1, 1, W).copyTo(sh.getRange(r, 1, 1, W));
    const nr = r + 1;
    const f = sh.getRange(nr, 1, 1, W).getFormulas()[0];
    for (let c = cC; c <= W; c++) if (!f[c - 1]) sh.getRange(nr, c).clearContent();
    sh.getRange(nr, cD).clearNote();
    const stt = sh.getRange(r, cA).getValue();
    if (typeof stt === 'number' && !f[cA - 1]) sh.getRange(nr, cA).setValue(stt + 1);
    return nr;
  }
  if (firstEmpty >= 0 && (totalRow < 0 || firstEmpty < totalRow)) return hr + 1 + firstEmpty;
  if (totalRow >= 0) { sh.getRange(hr + 1 + totalRow, 1, 1, colIdx_(TABLE_LAST_COL)).insertCells(SpreadsheetApp.Dimension.ROWS); return hr + 1 + totalRow; }
  return last + 1;
}

/** Xác định đúng dòng cần sửa/xoá (phòng khi người khác chèn dòng làm lệch) */
function locate_(sh, hr, p) {
  const cD = colIdx_(COLS.ten), cE = colIdx_(COLS.cif);
  const check = r => {
    if (r <= hr || r > sh.getLastRow()) return false;
    const note = String(sh.getRange(r, cD).getNote() || '');
    if (p.id && note.indexOf(NOTE_TAG + '|' + p.id + '|') === 0) return true;
    const ten = String(sh.getRange(r, cD).getValue()).trim(), cif = String(sh.getRange(r, cE).getValue()).trim();
    return !p.id && p.fp && norm_(ten) === norm_(p.fp.ten) && cif === String(p.fp.cif || '').trim();
  };
  if (check(p.row)) return p.row;
  const rows = readRows_(sh, hr);
  const hit = rows.find(r => (p.id && r.id === p.id) ||
    (!p.id && p.fp && norm_(r.data.ten) === norm_(p.fp.ten) && String(r.data.cif).trim() === String(p.fp.cif || '').trim()));
  if (!hit) throw new Error('Không tìm thấy món này trên sheet (có thể đã bị xoá/sửa). Hãy bấm Tải lại.');
  return hit.row;
}

function add_(p) {
  const o = openFor_(p);
  const data = cleanData_(p.data || {});
  const row = findWriteRow_(o.sh, o.hr, data);
  const skipped = writeRow_(o.sh, row, data, false);
  const id = Utilities.getUuid().slice(0, 8);
  o.sh.getRange(row, colIdx_(COLS.ten)).setNote([NOTE_TAG, id, nowStr_(), p.user || ''].join('|'));
  SpreadsheetApp.flush();
  const res = load_(p.ymd, o.name);
  res.message = 'Đã ghi vào sheet "' + o.name + '", dòng ' + row + (skipped.length ? ' (giữ nguyên công thức ở cột ' + skipped.join(', ') + ')' : '') + '.';
  return res;
}

function update_(p) {
  const o = openFor_(p);
  const data = cleanData_(p.data || {});
  const row = locate_(o.sh, o.hr, p);
  const skipped = writeRow_(o.sh, row, data, true);
  const cell = o.sh.getRange(row, colIdx_(COLS.ten));
  const note = String(cell.getNote() || '');
  if (note.indexOf(NOTE_TAG + '|') === 0) {
    const parts = note.split('|'); parts[2] = nowStr_(); parts[3] = p.user || parts[3] || '';
    cell.setNote(parts.join('|'));
  }
  SpreadsheetApp.flush();
  const res = load_(p.ymd, o.name);
  res.message = 'Đã cập nhật dòng ' + row + '.' + (skipped.length ? ' Giữ nguyên công thức ở cột ' + skipped.join(', ') + '.' : '');
  return res;
}

function del_(p) {
  const o = openFor_(p);
  if (!p.id) throw new Error('Chỉ xoá được các món đã nhập bằng app. Món nhập tay vui lòng xoá trực tiếp trên sheet.');
  const row = locate_(o.sh, o.hr, p);
  const maxC = Math.max.apply(null, Object.keys(COLS).map(k => colIdx_(COLS[k])));
  const formulas = o.sh.getRange(row, 1, 1, maxC).getFormulas()[0];
  Object.keys(COLS).forEach(k => {
    const c = colIdx_(COLS[k]);
    if (!formulas[c - 1]) o.sh.getRange(row, c).clearContent();
  });
  o.sh.getRange(row, colIdx_(COLS.ten)).clearNote();
  SpreadsheetApp.flush();
  const res = load_(p.ymd, o.name);
  res.message = 'Đã xoá món ở dòng ' + row + '.';
  return res;
}

/** Chạy hàm này 1 lần trong trình soạn thảo để cấp quyền và kiểm tra kết nối */
function testKetNoi() {
  const ss = ss_();
  Logger.log('Kết nối OK: ' + ss.getName() + ' – ' + ss.getSheets().length + ' sheet');
}
