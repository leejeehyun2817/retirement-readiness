/**
 * U-ACE 생애설계 진단 · 인증 코드 · 응답 수집용 Google Apps Script
 * 웹앱(index.html)의 인증 코드 검증, 중간 저장(다른 기기 이어하기),
 * 최종 제출·7일 열람, 지현님 전용 관리자 리포트를 담당합니다.
 *
 * ■ 설치 순서
 * 1) 구글 시트를 새로 만들고, 시트 이름을 'responses'로 바꿉니다. (기존 26열 응답 시트가 있으면 그대로 사용)
 * 2) 시트 메뉴 → 확장 프로그램 → Apps Script 를 엽니다.
 * 3) 이 파일의 내용을 모두 붙여넣고 저장합니다.
 * 4) 시트를 새로고침하면 상단에 「U-ACE 생애설계 진단 관리」 메뉴가 생깁니다.
 *    - '설정 시트 열기'로 ADMIN_KEY·EXPIRE_DAYS·RESPONDENT_URL 을 확인합니다.
 *    - '코드 일괄 발급…' 또는 '명단에 코드 채우기'로 인증 코드를 만듭니다.
 *    - 발송 전 '테스트 이메일 1통 보내기…'로 내 메일함에서 모습을 확인한 뒤,
 *      '안내 이메일 일괄 발송…'으로 인증 코드 안내 메일을 보냅니다.
 *      (메일은 시트 소유 계정에서 발송하므로 SPF/DKIM 이 맞고, 웹앱 재배포는 필요 없습니다)
 * 5) 배포 → 새 배포 → 유형 '웹 앱'
 *    - 실행 계정: 나
 *    - 액세스 권한: 모든 사용자 (익명 포함)
 * 6) 배포 후 나오는 웹 앱 URL( .../exec )을 복사해 index.html 의
 *    APPS_SCRIPT_URL 상수에 넣고(또는 웹앱 [설정]의 URL 칸에 넣고) 다시 배포합니다.
 *
 * ■ 통신 규칙 (중요)
 * GitHub Pages(https://leejeehyun2817.github.io)에서 Apps Script 로 fetch 할 때
 * Content-Type: application/json 은 preflight(OPTIONS)를 유발해 실패합니다.
 * 그래서 웹앱은 항상 Content-Type: text/plain;charset=utf-8 로 POST 하고,
 * 이 스크립트는 e.postData.contents 를 JSON.parse 해서 JSON 으로 응답합니다.
 */

var SHEET_RESPONSES = 'responses';
var SHEET_CODES = 'codes';
var SHEET_SETTINGS = 'settings';

/* 기존 26열 responses 시트와 호환되는 헤더 */
var RESP_HEADERS = [
  '제출시각', '성명', '소속/부서', '이메일', '연락처', '마케팅 동의', '연령', '성별', '퇴직 예정',
  '종합 준비도', '준비 유형',
  '직업/일', '자기계발', '가족·사회관계', '건강', '여가', '자산관리',
  '중요도(직업/일)', '중요도(자기계발)', '중요도(가족·사회관계)', '중요도(건강)', '중요도(여가)', '중요도(자산관리)',
  '1순위 진로', '2순위 진로', '응답 원문(JSON)'
];

var CODE_HEADERS = [
  '코드', '상태', '성명', '회사/기관', '이메일', '연락처',
  '진행단계', '진행률', '시작시각', '최종저장시각', '완료시각', '열람만료일', '관리자링크', '응답JSON',
  '메일발송'
];

var COL = { CODE:1, STATUS:2, NAME:3, ORG:4, EMAIL:5, PHONE:6,
            STEP:7, PCT:8, STARTED:9, SAVED:10, DONE:11, EXPIRE:12, LINK:13, ANS:14,
            MAIL_SENT:15 };

var SET_DEFAULTS = {
  'EXPIRE_DAYS': '7',
  'RESPONDENT_URL': 'https://leejeehyun2817.github.io/retirement-readiness/',
  'ADMIN_KEY': ''
};

/* ============================================================
   시트 준비
   ============================================================ */
function ensureResponses_(ss) {
  var sh = ss.getSheetByName(SHEET_RESPONSES);
  if (!sh) sh = ss.insertSheet(SHEET_RESPONSES);
  if (sh.getLastRow() === 0) {
    sh.appendRow(RESP_HEADERS);
    sh.getRange(1, 1, 1, RESP_HEADERS.length).setFontWeight('bold').setBackground('#EEF3FA');
    sh.setFrozenRows(1);
  }
  return sh;
}

function ensureCodes_(ss) {
  var sh = ss.getSheetByName(SHEET_CODES);
  if (!sh) {
    sh = ss.insertSheet(SHEET_CODES);
    sh.appendRow(CODE_HEADERS);
    sh.getRange(1, 1, 1, CODE_HEADERS.length).setFontWeight('bold').setBackground('#F4F8DA');
    sh.setFrozenRows(1);
    sh.setColumnWidth(COL.CODE, 150);
    sh.setColumnWidth(COL.NAME, 90);
    sh.setColumnWidth(COL.ORG, 150);
    sh.setColumnWidth(COL.LINK, 420);
    sh.setColumnWidth(COL.EXPIRE, 120);
  } else {
    ensureGridWidth_(sh);
    if (String(sh.getRange(1, 1).getValue()).trim() !== '코드') {
      /* 다른 시트를 codes 로 이름만 바꾼 경우: 기존 내용을 지우지 않고 머리글 행을 끼워 넣는다 */
      sh.insertRowBefore(1);
      sh.getRange(1, 1, 1, CODE_HEADERS.length).setValues([CODE_HEADERS]);
      sh.getRange(1, 1, 1, CODE_HEADERS.length).setFontWeight('bold').setBackground('#F4F8DA');
      sh.setFrozenRows(1);
    }
  }
  ensureMailHeader_(sh);
  return sh;
}

/* 그리드가 14열뿐인 시트에도 15열을 쓸 수 있게 열을 늘린다 */
function ensureGridWidth_(sh) {
  if (sh.getMaxColumns() < COL.MAIL_SENT) {
    sh.insertColumnsAfter(sh.getMaxColumns(), COL.MAIL_SENT - sh.getMaxColumns());
  }
}

/* 이미 만들어 둔 codes 시트(14열)에 [메일발송] 머리글만 덧붙인다. 1~14열은 건드리지 않는다. */
function ensureMailHeader_(sh) {
  if (sh.getLastRow() < 1) return;
  ensureGridWidth_(sh);
  var cell = sh.getRange(1, COL.MAIL_SENT);
  if (String(cell.getValue()).trim()) return;
  cell.setValue('메일발송').setFontWeight('bold').setBackground('#F4F8DA');
  sh.setColumnWidth(COL.MAIL_SENT, 190);
}

function ensureSettings_(ss) {
  var sh = ss.getSheetByName(SHEET_SETTINGS);
  if (!sh) {
    sh = ss.insertSheet(SHEET_SETTINGS);
    sh.appendRow(['설정', '값']);
    sh.getRange(1, 1, 1, 2).setFontWeight('bold').setBackground('#E9F2F0');
    sh.setFrozenRows(1);
    var rows = [];
    Object.keys(SET_DEFAULTS).forEach(function (k) { rows.push([k, SET_DEFAULTS[k]]); });
    if (rows.length) sh.getRange(2, 1, rows.length, 2).setValues(rows);
    sh.setColumnWidth(1, 170);
    sh.setColumnWidth(2, 460);
  }
  return sh;
}

/* ============================================================
   설정 값
   ============================================================ */
/* 한 번의 실행 안에서 settings 시트를 반복해 읽지 않도록 기억해 둡니다 */
var SETTING_CACHE_ = {};

function getSetting_(key) {
  if (Object.prototype.hasOwnProperty.call(SETTING_CACHE_, key)) return SETTING_CACHE_[key];
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ensureSettings_(ss);
  var last = sh.getLastRow();
  var values = last >= 2 ? sh.getRange(2, 1, last - 1, 2).getValues() : [];
  for (var i = 0; i < values.length; i++) {
    if (String(values[i][0]).trim() === key) {
      var v = values[i][1];
      if (key === 'ADMIN_KEY' && !String(v).trim()) {
        v = newAdminKey_();
        sh.getRange(i + 2, 2).setValue(v);
      }
      SETTING_CACHE_[key] = v;
      return v;
    }
  }
  var def = SET_DEFAULTS[key] || '';
  if (key === 'ADMIN_KEY' && !def) def = newAdminKey_();
  sh.appendRow([key, def]);
  SETTING_CACHE_[key] = def;
  return def;
}

function newAdminKey_() {
  var chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  var s = '';
  for (var i = 0; i < 10; i++) s += chars.charAt(Math.floor(Math.random() * chars.length));
  return 'ADM-' + s.slice(0, 5) + '-' + s.slice(5);
}

function randomCode_(prefix) {
  var chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  function block() {
    var s = '';
    for (var i = 0; i < 4; i++) s += chars.charAt(Math.floor(Math.random() * chars.length));
    return s;
  }
  var p = String(prefix || 'HC').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4) || 'HC';
  return p + '-' + block() + '-' + block();
}

function cleanCode_(v) {
  return String(v == null ? '' : v).trim().toUpperCase().replace(/\s+/g, '');
}

function adminLinkFor_(code) {
  var base = String(getSetting_('RESPONDENT_URL') || '').replace(/\/+$/, '');
  var key = String(getSetting_('ADMIN_KEY') || '');
  return base + '/?code=' + encodeURIComponent(code) + '&admin=' + encodeURIComponent(key);
}

/* ============================================================
   코드 시트 읽기
   ============================================================ */
function codeIndex_(sh) {
  var map = {};
  var last = sh.getLastRow();
  if (last < 2) return map;
  var vals = sh.getRange(2, COL.CODE, last - 1, 1).getValues();
  for (var i = 0; i < vals.length; i++) {
    var c = cleanCode_(vals[i][0]);
    if (c) map[c] = i + 2;
  }
  return map;
}

function readCodeRow_(sh, row) {
  var v = sh.getRange(row, 1, 1, CODE_HEADERS.length).getValues()[0];
  var answers = {};
  try { answers = v[COL.ANS - 1] ? JSON.parse(v[COL.ANS - 1]) : {}; } catch (e) { answers = {}; }
  return {
    code: cleanCode_(v[COL.CODE - 1]),
    status: String(v[COL.STATUS - 1] || '').trim(),
    name: String(v[COL.NAME - 1] || '').trim(),
    org: String(v[COL.ORG - 1] || '').trim(),
    email: String(v[COL.EMAIL - 1] || '').trim(),
    phone: String(v[COL.PHONE - 1] || '').trim(),
    stepId: String(v[COL.STEP - 1] || '').trim(),
    startedAt: v[COL.STARTED - 1],
    savedAt: v[COL.SAVED - 1],
    doneAt: v[COL.DONE - 1],
    expireAt: v[COL.EXPIRE - 1],
    answers: answers
  };
}

function iso_(v) {
  if (!v) return '';
  try { return new Date(v).toISOString(); } catch (e) { return ''; }
}

function expired_(rec) {
  if (!rec.expireAt) return false;
  var t = new Date(rec.expireAt).getTime();
  return isFinite(t) && new Date().getTime() > t;
}

function answeredOf_(answers) {
  var n = 0;
  Object.keys(answers || {}).forEach(function (k) {
    if (k.indexOf('__') >= 0) return;
    if (k === 'name' || k === 'org' || k === 'email' || k === 'phone') return;
    var v = answers[k];
    if (Array.isArray(v) ? v.length > 0 : (v !== '' && v != null)) n++;
  });
  var diag = answers && answers.diag;
  if (Array.isArray(diag)) {
    for (var i = 0; i < 48; i++) if (diag[i]) n++;
  } else if (diag && typeof diag === 'object') {
    Object.keys(diag).forEach(function (k2) { if (diag[k2]) n++; });
  }
  return Math.min(n, 80);
}

function codeState_(rec, status) {
  return {
    ok: true,
    code: rec.code,
    status: status,
    name: rec.name,
    org: rec.org,
    email: rec.email,
    phone: rec.phone,
    stepId: rec.stepId,
    answers: rec.answers || {},
    startedAt: iso_(rec.startedAt),
    savedAt: iso_(rec.savedAt),
    submittedAt: iso_(rec.doneAt),
    expiresAt: iso_(rec.expireAt),
    expireDays: Number(getSetting_('EXPIRE_DAYS')) || 7
  };
}

/* ============================================================
   웹 앱 API
   ============================================================ */
function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  var out;
  try {
    lock.waitLock(25000);
    var raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    var d = JSON.parse(raw || '{}');
    var action = d.action || 'legacy';
    if (action === 'verify') out = apiVerify_(d);
    else if (action === 'saveProgress') out = apiSave_(d);
    else if (action === 'submit') out = apiSubmit_(d);
    else if (action === 'adminReport') out = apiAdmin_(d);
    else out = appendLegacy_(d);
  } catch (err) {
    out = { ok: false, error: 'server', message: String(err) };
  } finally {
    try { lock.releaseLock(); } catch (e2) {}
  }
  return json_(out);
}

function doGet(e) {
  var p = (e && e.parameter) || {};
  if (p.ping || p.action === 'ping') {
    return json_({ ok: true, service: 'retirement-readiness', time: new Date().toISOString() });
  }
  return ContentService.createTextOutput(
    'U-ACE 생애설계 진단 인증·응답 수집 엔드포인트가 실행 중입니다.'
  );
}

/* 1) 코드 검증 · 이어하기 상태 조회 */
function apiVerify_(d) {
  var code = cleanCode_(d && d.code);
  if (!code) return { ok: false, error: 'invalid' };
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ensureCodes_(ss);
  var row = codeIndex_(sh)[code];
  if (!row) return { ok: false, error: 'invalid' };
  var rec = readCodeRow_(sh, row);
  if (rec.status === '중지') return { ok: false, error: 'revoked' };
  if (rec.status === '완료') return codeState_(rec, expired_(rec) ? 'expired' : 'done');

  if (rec.status !== '진행중') {
    sh.getRange(row, COL.STATUS).setValue('진행중');
    rec.status = '진행중';
  }
  if (!rec.startedAt) {
    sh.getRange(row, COL.STARTED).setValue(new Date());
    rec.startedAt = new Date();
  }
  var hasWork = (rec.answers && Object.keys(rec.answers).length > 0) || !!rec.stepId;
  return codeState_(rec, hasWork ? 'progress' : 'new');
}

/* 2) 중간 저장 (영역 완료·중간 저장 버튼) */
function apiSave_(d) {
  var code = cleanCode_(d.code);
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ensureCodes_(ss);
  var row = codeIndex_(sh)[code];
  if (!row) return { ok: false, error: 'invalid' };
  var rec = readCodeRow_(sh, row);
  if (rec.status === '중지') return { ok: false, error: 'revoked' };
  if (rec.status === '완료') return { ok: false, error: 'closed' };

  var answers = (d.answers && typeof d.answers === 'object') ? d.answers : {};
  var now = new Date();
  sh.getRange(row, COL.ANS).setValue(JSON.stringify(answers));
  if (d.stepId) sh.getRange(row, COL.STEP).setValue(String(d.stepId));
  var n = answeredOf_(answers);
  sh.getRange(row, COL.PCT).setValue(n + '/80');
  if (d.name && !rec.name) sh.getRange(row, COL.NAME).setValue(String(d.name).slice(0, 60));
  if (d.org && !rec.org) sh.getRange(row, COL.ORG).setValue(String(d.org).slice(0, 120));
  if (d.email && !rec.email) sh.getRange(row, COL.EMAIL).setValue(String(d.email).slice(0, 120));
  if (d.phone && !rec.phone) sh.getRange(row, COL.PHONE).setValue(String(d.phone).slice(0, 40));
  if (rec.status !== '진행중') sh.getRange(row, COL.STATUS).setValue('진행중');
  if (!rec.startedAt) sh.getRange(row, COL.STARTED).setValue(now);
  sh.getRange(row, COL.SAVED).setValue(now);
  return { ok: true, savedAt: now.toISOString(), answered: n };
}

/* 3) 최종 제출 · 완료시각·열람만료일 기록 */
function apiSubmit_(d) {
  var code = cleanCode_(d.code);
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ensureCodes_(ss);
  var row = codeIndex_(sh)[code];
  if (!row) return { ok: false, error: 'invalid' };
  var rec = readCodeRow_(sh, row);
  if (rec.status === '중지') return { ok: false, error: 'revoked' };

  var answers = (d.answers && typeof d.answers === 'object') ? d.answers : (rec.answers || {});
  var days = Number(getSetting_('EXPIRE_DAYS')) || 7;
  var already = rec.status === '완료';

  /* 이미 완료된 건은 응답을 덮어쓰지 않고 기존 완료시각·열람만료일을 그대로 돌려준다 */
  if (already) {
    var done0 = rec.doneAt ? new Date(rec.doneAt) : new Date();
    var exp0 = rec.expireAt ? new Date(rec.expireAt) : new Date(done0.getTime() + days * 86400000);
    return { ok: true, code: code, submittedAt: done0.toISOString(), expiresAt: exp0.toISOString(), expireDays: days, already: true };
  }

  var doneAt = new Date();
  var expireAt = new Date(doneAt.getTime() + days * 86400000);

  sh.getRange(row, COL.STATUS).setValue('완료');
  sh.getRange(row, COL.STEP).setValue('완료');
  sh.getRange(row, COL.PCT).setValue('100%');
  sh.getRange(row, COL.ANS).setValue(JSON.stringify(answers));
  if (!rec.startedAt) sh.getRange(row, COL.STARTED).setValue(doneAt);
  sh.getRange(row, COL.SAVED).setValue(new Date());
  sh.getRange(row, COL.DONE).setValue(doneAt);
  sh.getRange(row, COL.EXPIRE).setValue(expireAt);
  sh.getRange(row, COL.LINK).setValue(adminLinkFor_(code));
  if (d.name && !rec.name) sh.getRange(row, COL.NAME).setValue(String(d.name).slice(0, 60));
  if (d.org && !rec.org) sh.getRange(row, COL.ORG).setValue(String(d.org).slice(0, 120));
  if (d.email && !rec.email) sh.getRange(row, COL.EMAIL).setValue(String(d.email).slice(0, 120));
  if (d.phone && !rec.phone) sh.getRange(row, COL.PHONE).setValue(String(d.phone).slice(0, 40));

  appendResponse_(ss, d, answers, doneAt);
  return {
    ok: true, code: code, submittedAt: doneAt.toISOString(),
    expiresAt: expireAt.toISOString(), expireDays: days
  };
}

/* 4) 관리자 리포트 (ADMIN_KEY 검증 · 열람기간 무관) */
function apiAdmin_(d) {
  var key = String(getSetting_('ADMIN_KEY') || '');
  var given = String((d && d.adminKey) || '').trim();
  if (!key || given !== key) return { ok: false, error: 'forbidden' };
  var code = cleanCode_(d.code);
  if (!code) return { ok: false, error: 'invalid' };
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ensureCodes_(ss);
  var row = codeIndex_(sh)[code];
  if (!row) return { ok: false, error: 'invalid' };
  var rec = readCodeRow_(sh, row);
  if (rec.status === '중지') return { ok: false, error: 'revoked' };
  if (!rec.doneAt) return { ok: false, error: 'incomplete' };
  return {
    ok: true, admin: true, code: code, status: rec.status,
    name: rec.name, org: rec.org, email: rec.email, phone: rec.phone,
    answers: rec.answers || {},
    submittedAt: iso_(rec.doneAt), expiresAt: iso_(rec.expireAt)
  };
}

/* 5) 예전 방식(코드 없이 JSON 전송) 호환 */
function appendLegacy_(d) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  appendResponse_(ss, d, (d && d.answers) || {}, new Date());
  return { ok: true, legacy: true };
}

function appendResponse_(ss, d, answers, when) {
  var sh = ensureResponses_(ss);
  var scores = d.scores || [];
  var importance = d.importance || [];
  var overall = d.overall;
  var type = d.type || '';
  if ((!scores || !scores.length) && answers && Array.isArray(answers.diag)) {
    scores = [];
    for (var di = 0; di < 6; di++) {
      var sum = 0;
      for (var i = 0; i < 8; i++) sum += answers.diag[di * 8 + i] || 0;
      scores.push(Math.round(((sum - 8) / 32 * 100) * 10) / 10);
    }
    importance = answers.q24 || [];
    if (overall == null) {
      overall = Math.round(scores.reduce(function (a, b) { return a + b; }, 0) / 6);
    }
  }
  sh.appendRow([
    when || new Date(),
    d.name || '', d.org || '', d.email || '', d.phone || '', d.marketing ? '동의' : '',
    (answers && answers.q1) || '', (answers && answers.q2) || '', (answers && answers.q3) || '',
    overall == null ? '' : overall, type,
    scores[0] == null ? '' : scores[0], scores[1] == null ? '' : scores[1], scores[2] == null ? '' : scores[2],
    scores[3] == null ? '' : scores[3], scores[4] == null ? '' : scores[4], scores[5] == null ? '' : scores[5],
    importance[0] == null ? '' : importance[0], importance[1] == null ? '' : importance[1],
    importance[2] == null ? '' : importance[2], importance[3] == null ? '' : importance[3],
    importance[4] == null ? '' : importance[4], importance[5] == null ? '' : importance[5],
    d.career1 || '', d.career2 || '', JSON.stringify(answers || {})
  ]);
}

/* ============================================================
   시트 메뉴 「U-ACE 생애설계 진단 관리」
   ============================================================ */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('U-ACE 생애설계 진단 관리')
    .addItem('코드 일괄 발급…', 'menuBatchIssue')
    .addItem('명단(성명·이메일·연락처)에 코드 채우기', 'menuFillRoster')
    .addSeparator()
    .addItem('codes 시트 열기', 'menuOpenCodes')
    .addItem('설정(ADMIN_KEY·열람일수) 열기', 'menuOpenSettings')
    .addItem('관리자 키 보기', 'menuShowAdminKey')
    .addItem('완료 건 열람 기간 연장…', 'menuExtend')
    .addSeparator()
    .addItem('테스트 이메일 1통 보내기…', 'menuSendTestEmail')
    .addItem('안내 이메일 일괄 발송…', 'menuSendEmails')
    .addSeparator()
    .addItem('사용 안내', 'menuHelp')
    .addToUi();
}

function menuBatchIssue() {
  var ui = SpreadsheetApp.getUi();
  var r1 = ui.prompt('코드 일괄 발급 (1/3)', '회사/기관명을 입력하세요.', ui.ButtonSet.OK_CANCEL);
  if (r1.getSelectedButton() !== ui.Button.OK) return;
  var org = r1.getResponseText().trim();

  var r2 = ui.prompt('코드 일괄 발급 (2/3)', '발급할 인원 수를 숫자로 입력하세요. (최대 500)', ui.ButtonSet.OK_CANCEL);
  if (r2.getSelectedButton() !== ui.Button.OK) return;
  var n = parseInt(r2.getResponseText().replace(/[^0-9]/g, ''), 10);
  if (!n || n < 1) { ui.alert('인원 수를 확인해 주세요.'); return; }
  n = Math.min(n, 500);

  var r3 = ui.prompt('코드 일괄 발급 (3/3)', '접두어를 입력하세요. (기본 HC → HC-XXXX-XXXX)', ui.ButtonSet.OK_CANCEL);
  if (r3.getSelectedButton() !== ui.Button.OK) return;
  var prefix = r3.getResponseText().trim() || 'HC';

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ensureCodes_(ss);
  var used = codeIndex_(sh);
  var adminKey = String(getSetting_('ADMIN_KEY') || '');
  var base = String(getSetting_('RESPONDENT_URL') || '').replace(/\/+$/, '');
  var rows = [];
  var first = '', last = '';
  for (var i = 0; i < n; i++) {
    var c;
    do { c = randomCode_(prefix); } while (used[c]);
    used[c] = 1;
    if (!first) first = c;
    last = c;
    rows.push([c, '미사용', '', org, '', '', '', '', '', '', '', '',
      base + '/?code=' + encodeURIComponent(c) + '&admin=' + encodeURIComponent(adminKey), '', '']);
  }
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, CODE_HEADERS.length).setValues(rows);
  ui.alert('완료', org + ' · ' + n + '개 코드를 발급했습니다.\n예: ' + first + ' ~ ' + last +
    '\n\ncodes 시트의 [관리자링크] 열을 복사해 두면 완료 건을 바로 열어 볼 수 있습니다.', ui.ButtonSet.OK);
}

function menuFillRoster() {
  var ui = SpreadsheetApp.getUi();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getActiveSheet();
  if (sh.getName() === SHEET_SETTINGS) {
    ui.alert('설정 시트에서는 사용할 수 없습니다. 명단 시트나 codes 시트에서 실행해 주세요.');
    return;
  }
  var lastRow = sh.getLastRow();
  var lastCol = Math.max(sh.getLastColumn(), 1);
  if (lastRow < 2) {
    ui.alert('명단이 없습니다.\n2행부터 성명·이메일·연락처를 붙여넣은 뒤 다시 실행해 주세요.');
    return;
  }
  var head = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (v) { return String(v).trim(); });
  function findCol(names) {
    for (var i = 0; i < names.length; i++) {
      var k = head.indexOf(names[i]);
      if (k >= 0) return k + 1;
    }
    return 0;
  }
  var cName = findCol(['성명', '이름', 'name']);
  var cOrg = findCol(['회사/기관', '회사', '기관', '소속']);
  var cEmail = findCol(['이메일', 'email', '메일']);
  var cPhone = findCol(['연락처', '전화번호', '휴대폰', 'phone']);
  var cCode = findCol(['코드', '인증코드', 'code']);
  if (!cName && !cEmail && !cPhone) {
    ui.alert('성명·이메일·연락처 열을 찾지 못했습니다.\n1행에 열 이름을 넣어 주세요.');
    return;
  }
  var isCodes = (sh.getName() === SHEET_CODES);
  var cStatus = findCol(['상태']);
  var cLink = findCol(['관리자링크']);
  if (isCodes) ensureMailHeader_(sh);
  if (!cCode) {
    cCode = lastCol + 1;
    sh.getRange(1, cCode).setValue('코드').setFontWeight('bold').setBackground('#F4F8DA');
    if (cCode > lastCol) lastCol = cCode;
  }
  var codesSh = isCodes ? sh : ensureCodes_(ss);
  var used = codeIndex_(codesSh);
  var width = Math.max(lastCol, cCode);
  var vals = sh.getRange(2, 1, lastRow - 1, width).getValues();
  var adminKey = String(getSetting_('ADMIN_KEY') || '');
  var base = String(getSetting_('RESPONDENT_URL') || '').replace(/\/+$/, '');
  var made = 0;
  var newRows = [];
  for (var r = 0; r < vals.length; r++) {
    var nm = cName ? String(vals[r][cName - 1]).trim() : '';
    var em = cEmail ? String(vals[r][cEmail - 1]).trim() : '';
    var ph = cPhone ? String(vals[r][cPhone - 1]).trim() : '';
    var og = cOrg ? String(vals[r][cOrg - 1]).trim() : '';
    var cur = String(vals[r][cCode - 1] || '').trim();
    if (cur || (!nm && !em && !ph)) continue;
    var code;
    do { code = randomCode_('HC'); } while (used[code]);
    used[code] = 1;
    vals[r][cCode - 1] = code;
    made++;
    if (isCodes) {
      if (cStatus && !String(vals[r][cStatus - 1] || '').trim()) vals[r][cStatus - 1] = '미사용';
      if (cLink) vals[r][cLink - 1] = base + '/?code=' + encodeURIComponent(code) + '&admin=' + encodeURIComponent(adminKey);
    }
    if (!isCodes) {
      newRows.push([code, '미사용', nm, og, em, ph, '', '', '', '', '', '',
        base + '/?code=' + encodeURIComponent(code) + '&admin=' + encodeURIComponent(adminKey), '', '']);
    }
  }
  if (made) {
    sh.getRange(2, 1, vals.length, width).setValues(vals);
    if (newRows.length) {
      codesSh.getRange(codesSh.getLastRow() + 1, 1, newRows.length, CODE_HEADERS.length).setValues(newRows);
    }
  }
  ui.alert('코드 채우기', made ? made + '명에게 코드를 발급했습니다.' : '코드를 채울 새 행이 없습니다.', ui.ButtonSet.OK);
}

function menuOpenCodes() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ss.setActiveSheet(ensureCodes_(ss));
}

function menuOpenSettings() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ensureSettings_(ss);
  getSetting_('ADMIN_KEY');
  ss.setActiveSheet(sh);
}

function menuShowAdminKey() {
  var ui = SpreadsheetApp.getUi();
  var key = String(getSetting_('ADMIN_KEY') || '');
  ui.alert('관리자 키', key + '\n\n관리자 리포트 주소는 codes 시트의 [관리자링크] 열에 자동으로 채워집니다.\n이 키를 아는 사람은 열람기간과 관계없이 모든 리포트를 볼 수 있으니 외부에 공유하지 마세요.', ui.ButtonSet.OK);
}

function menuExtend() {
  var ui = SpreadsheetApp.getUi();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getActiveSheet();
  if (sh.getName() !== SHEET_CODES) sh = ensureCodes_(ss);
  var row = sh.getActiveRange().getRow();
  if (row < 2) { ui.alert('연장할 완료 건의 행을 먼저 선택해 주세요.'); return; }
  var rec = readCodeRow_(sh, row);
  if (rec.status !== '완료') { ui.alert('완료된 건만 연장할 수 있습니다. (현재 상태: ' + (rec.status || '미사용') + ')'); return; }
  var def = String(getSetting_('EXPIRE_DAYS') || '7');
  var r = ui.prompt('열람 기간 연장', '완료시각 기준으로 며칠 동안 열람할 수 있게 할까요? (기본 ' + def + '일)', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  var days = parseInt(r.getResponseText().replace(/[^0-9]/g, ''), 10);
  if (!days || days < 1) { ui.alert('일수를 확인해 주세요.'); return; }
  var baseDate = rec.doneAt ? new Date(rec.doneAt) : new Date();
  var exp = new Date(baseDate.getTime() + days * 86400000);
  sh.getRange(row, COL.EXPIRE).setValue(exp);
  ui.alert(rec.code + ' · 열람만료일을 ' + Utilities.formatDate(exp, Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm') + ' 로 바꿨습니다.', ui.ButtonSet.OK);
}

/* ============================================================
   안내 이메일 발송
   - codes 시트 소유 계정(jhlee@huntech.biz)에서 그대로 보내 SPF/DKIM 이 일치합니다.
   - 발신자 이름은 '휴먼코칭앤컨설팅 이지현', 회신 주소는 jeehyunlee@humancnc.com 입니다.
   - 제목에 느낌표·광고 문구 없이, 단축 URL·이미지 없이 본문에 주소와 코드를 그대로 적습니다.
   ============================================================ */
var MAIL_FROM_NAME = '휴먼코칭앤컨설팅 이지현';
var MAIL_REPLY_TO = 'jeehyunlee@humancnc.com';

function formatNow_() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');
}

function esc_(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function mailUrl_() {
  var url = String(getSetting_('RESPONDENT_URL') || '').trim();
  if (!/^https?:\/\//i.test(url)) url = 'https://leejeehyun2817.github.io/retirement-readiness/';
  return url;
}

/* 제목·본문(plain + 단색 html) 만들기 */
function mailContent_(nm, og, code) {
  var nmT = String(nm || '').trim();
  var ogT = String(og || '').trim();
  var c = cleanCode_(code);
  var url = mailUrl_();
  var days = Number(getSetting_('EXPIRE_DAYS')) || 7;

  var subject = '[휴먼코칭앤컨설팅] ' + (nmT ? nmT + '님, ' : '') + 'U-ACE 생애설계 진단 안내';
  var hello = nmT ? nmT + '님, 안녕하세요.' : '안녕하세요.';
  var lead = ogT ? ogT + ' U-ACE 생애설계 진단 안내를 드립니다.' : 'U-ACE 생애설계 진단 안내를 드립니다.';
  var intro = '다시, 에이스. 정년 이후를 위한 6대 영역 준비도 진단입니다. 직업/일, 자기계발, 가족·사회관계, 건강, 여가, 자산관리 6개 영역 75문항으로, 약 15~20분이 걸립니다.';
  var how1 = '진단 주소를 열고 위 인증 코드를 입력하시면 시작됩니다.';
  var how2 = '영역마다 자동으로 저장되어 중간에 멈추셔도 다른 기기에서 이어서 하실 수 있습니다.';
  var how3 = '마지막 문항까지 마치면 개인 리포트가 바로 열리고, 완료 후 ' + days +
    '일 동안 같은 코드로 다시 열람하거나 PDF로 저장하실 수 있습니다.';
  var contact = '문의: ' + MAIL_REPLY_TO;

  var text = [
    hello,
    '휴먼코칭앤컨설팅(주) 이지현입니다.',
    '',
    lead,
    intro,
    '',
    '■ 진단 주소',
    url,
    '',
    '■ 개인 인증 코드',
    c,
    '',
    how1,
    how2,
    how3,
    '',
    contact,
    '',
    '휴먼코칭앤컨설팅(주) 이지현',
    'https://humancnc.com'
  ].join('\n');

  var base = 'font-family:\'Malgun Gothic\',\'Apple SD Gothic Neo\',Dotum,sans-serif;color:#25262B;';
  var h = [];
  h.push('<div style="' + base + 'font-size:15px;line-height:1.85;max-width:600px;">');
  h.push('<p style="margin:0 0 4px;">' + esc_(hello) + '</p>');
  h.push('<p style="margin:0 0 20px;">휴먼코칭앤컨설팅(주) 이지현입니다.</p>');
  h.push('<p style="margin:0 0 6px;">' + esc_(lead) + '</p>');
  h.push('<p style="margin:0 0 20px;">' + esc_(intro) + '</p>');
  h.push('<table cellpadding="0" cellspacing="0" border="0" role="presentation" style="width:100%;margin:0 0 20px;border:1px solid #DDE1E6;background:#F8F9F5;"><tr><td style="padding:16px 18px;">');
  h.push('<p style="margin:0 0 4px;font-size:13px;color:#6B7280;">진단 주소</p>');
  h.push('<p style="margin:0 0 16px;font-size:15px;word-break:break-all;"><a href="' + esc_(url) + '" style="color:#25262B;text-decoration:underline;">' + esc_(url) + '</a></p>');
  h.push('<p style="margin:0 0 4px;font-size:13px;color:#6B7280;">개인 인증 코드</p>');
  h.push('<p style="margin:0;font-size:21px;font-weight:bold;letter-spacing:1px;">' + esc_(c) + '</p>');
  h.push('</td></tr></table>');
  h.push('<p style="margin:0 0 6px;">' + esc_(how1) + '</p>');
  h.push('<p style="margin:0 0 6px;">' + esc_(how2) + '</p>');
  h.push('<p style="margin:0 0 24px;">' + esc_(how3) + '</p>');
  h.push('<p style="margin:0 0 4px;font-size:14px;">' + esc_(contact) + '</p>');
  h.push('<p style="margin:18px 0 0;font-size:14px;line-height:1.7;">휴먼코칭앤컨설팅(주) 이지현<br><a href="https://humancnc.com" style="color:#25262B;">https://humancnc.com</a></p>');
  h.push('</div>');

  return { subject: subject, text: text, html: h.join('') };
}

/* 1통 발송 (제목·본문·발신자·회신 주소 고정) */
function sendGuideMail_(nm, og, code, to) {
  var c = mailContent_(nm, og, code);
  GmailApp.sendEmail(String(to).trim(), c.subject, c.text, {
    name: MAIL_FROM_NAME,
    replyTo: MAIL_REPLY_TO,
    htmlBody: c.html
  });
}

/* 테스트용: 성명이 있는 미사용 코드를 우선 고른다 */
function firstUnusedCode_(sh) {
  var last = sh.getLastRow();
  var out = { code: '', name: '', org: '' };
  if (last < 2) return out;
  var vals = sh.getRange(2, 1, last - 1, COL.ORG).getValues();
  var fallback = null;
  for (var i = 0; i < vals.length; i++) {
    var code = cleanCode_(vals[i][COL.CODE - 1]);
    if (!code) continue;
    var status = String(vals[i][COL.STATUS - 1] || '').trim();
    if (status && status !== '미사용') continue;
    var rec = {
      code: code,
      name: String(vals[i][COL.NAME - 1] || '').trim(),
      org: String(vals[i][COL.ORG - 1] || '').trim()
    };
    if (rec.name) return rec;
    if (!fallback) fallback = rec;
  }
  return fallback || out;
}

/* 테스트 이메일 1통 (시트의 [메일발송] 상태는 건드리지 않음) */
function menuSendTestEmail() {
  var ui = SpreadsheetApp.getUi();
  var r = ui.prompt('테스트 이메일 1통 보내기',
    '받을 이메일 주소를 입력하세요. (예: 지현님 네이버 메일)\n' +
    '실제 응답자에게 가는 것과 같은 제목·본문·발신자로 1통만 보냅니다. [메일발송] 상태는 바뀌지 않습니다.',
    ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  var to = r.getResponseText().trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    ui.alert('이메일 주소를 확인해 주세요.\n입력값: ' + (to || '(비어 있음)'));
    return;
  }
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ensureCodes_(ss);
  var pick = firstUnusedCode_(sh);
  var code = pick.code || 'HC-TEST-0000';
  try {
    sendGuideMail_(pick.name, pick.org, code, to);
    ui.alert('테스트 발송 완료',
      to + ' 으로 1통을 보냈습니다.\n' +
      '사용한 코드: ' + code + (pick.code ? '' : ' (예시 코드)') + '\n' +
      '오늘 남은 메일 한도: ' + Math.max(MailApp.getRemainingDailyQuota(), 0) + '통\n\n' +
      '받은편지함과 스팸함을 함께 확인해 주세요. 모습이 괜찮으면 [안내 이메일 일괄 발송…]을 실행하시면 됩니다.',
      ui.ButtonSet.OK);
  } catch (err) {
    ui.alert('테스트 발송 실패',
      '오류: ' + ((err && err.message) ? err.message : String(err)) + '\n' +
      '오늘 남은 메일 한도: ' + Math.max(MailApp.getRemainingDailyQuota(), 0) + '통',
      ui.ButtonSet.OK);
  }
}

/* 안내 이메일 일괄 발송 */
function menuSendEmails() {
  var ui = SpreadsheetApp.getUi();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ensureCodes_(ss);
  var last = sh.getLastRow();
  if (last < 2) {
    ui.alert('안내 이메일 일괄 발송', '발송할 대상이 없습니다.\ncodes 시트에 코드·이메일이 있는 행이 있어야 합니다.', ui.ButtonSet.OK);
    return;
  }

  var vals = sh.getRange(2, 1, last - 1, CODE_HEADERS.length).getValues();
  var targets = [];
  for (var i = 0; i < vals.length; i++) {
    var code = cleanCode_(vals[i][COL.CODE - 1]);
    if (!code) continue;
    var status = String(vals[i][COL.STATUS - 1] || '').trim();
    if (status !== '미사용') continue;
    var email = String(vals[i][COL.EMAIL - 1] || '').trim();
    if (email.indexOf('@') < 0) continue;
    var sent = String(vals[i][COL.MAIL_SENT - 1] || '').trim();
    if (sent && sent.indexOf('실패') !== 0) continue;
    targets.push({
      row: i + 2,
      code: code,
      email: email,
      name: String(vals[i][COL.NAME - 1] || '').trim(),
      org: String(vals[i][COL.ORG - 1] || '').trim()
    });
  }

  if (!targets.length) {
    ui.alert('안내 이메일 일괄 발송',
      '발송할 대상이 없습니다.\n\n' +
      '대상은 다음을 모두 만족하는 행만 고릅니다.\n' +
      '· 상태가 「미사용」\n· 이메일 주소가 있음\n· [메일발송] 칸이 비어 있거나 「실패」로 시작',
      ui.ButtonSet.OK);
    return;
  }

  var quota = MailApp.getRemainingDailyQuota();
  if (quota < targets.length) {
    ui.alert('발송 한도 부족',
      '대상: ' + targets.length + '명\n오늘 남은 메일 한도: ' + quota + '통\n\n' +
      '한도가 모자라 발송을 시작하지 않았습니다. 내일 다시 실행하거나 대상을 줄여 주세요.',
      ui.ButtonSet.OK);
    return;
  }

  var first = targets[0];
  var sample = first.name ? first.name + ' (' + first.email + ')' : first.email;
  var res = ui.alert('안내 이메일 일괄 발송',
    '대상: ' + targets.length + '명 (예: ' + sample + ')\n' +
    '오늘 남은 메일 한도: ' + quota + '통\n\n' +
    '발송을 진행할까요?',
    ui.ButtonSet.OK_CANCEL);
  if (res !== ui.Button.OK) return;

  var ok = 0, fail = 0, failList = [];
  for (var t = 0; t < targets.length; t++) {
    var tg = targets[t];
    try {
      sendGuideMail_(tg.name, tg.org, tg.code, tg.email);
      sh.getRange(tg.row, COL.MAIL_SENT).setValue('발송완료 (' + formatNow_() + ')');
      ok++;
    } catch (err) {
      var msg = (err && err.message) ? err.message : String(err);
      sh.getRange(tg.row, COL.MAIL_SENT).setValue('실패: ' + msg.slice(0, 200));
      fail++;
      if (failList.length < 10) failList.push(tg.email);
    }
    if (t < targets.length - 1) Utilities.sleep(600);
  }

  var summary = '성공 ' + ok + '건, 실패 ' + fail + '건\n';
  if (fail) {
    summary += '\n실패한 주소: ' + failList.join(', ') + (fail > failList.length ? ' 외' : '') +
      '\n[메일발송] 칸이 「실패」인 행은 다시 실행하면 재발송됩니다.';
  } else {
    summary += '\n오늘 남은 메일 한도: ' + Math.max(MailApp.getRemainingDailyQuota(), 0) + '통';
  }
  ui.alert('안내 이메일 일괄 발송 완료', summary, ui.ButtonSet.OK);
}

function menuHelp() {
  var ui = SpreadsheetApp.getUi();
  ui.alert('U-ACE 생애설계 진단 관리 · 사용 안내',
    '1) 코드 일괄 발급…\n   회사/기관명·인원수·접두어를 넣으면 codes 시트에 HC-XXXX-XXXX 코드가 생깁니다.\n\n' +
    '2) 명단에 코드 채우기\n   이름·이메일·연락처를 붙여넣은 시트에서 실행하면 빈 코드 칸을 자동으로 채웁니다.\n\n' +
    '3) 응답자는 웹앱 첫 화면에서 코드를 입력합니다.\n   영역이 끝날 때마다 자동 저장되어 다른 기기에서 이어서 할 수 있습니다.\n\n' +
    '4) 최종 제출 시 완료시각과 열람만료일(기본 7일)이 기록되고, [관리자링크]로 언제든 리포트를 열 수 있습니다.\n\n' +
    '5) 열람 기간은 설정 시트의 EXPIRE_DAYS로 전체 기본값을, [완료 건 열람 기간 연장…]으로 건별 값을 바꿉니다.\n\n' +
    '6) 안내 이메일\n   먼저 [테스트 이메일 1통 보내기…]로 내 메일함에서 모습을 확인한 뒤 [안내 이메일 일괄 발송…]을 실행합니다.\n' +
    '   대상은 상태 「미사용」·이메일 있음·[메일발송] 비어 있음(또는 「실패」)인 행입니다.\n' +
    '   성공하면 [메일발송]에 발송시각이, 실패하면 「실패: 사유」가 적힙니다.\n' +
    '   보낸 뒤 0.6초 간격으로 천천히 발송하며, 웹앱 재배포는 필요 없습니다.',
    ui.ButtonSet.OK);
}
