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
 * 4-1) 초대 링크(2026-12-04 추가)
 *    - '초대 링크 만들기…'로 기관명·허용인원·사용기한(기본 14일)을 정하면
 *      https://…/retirement-readiness/?invite=토큰 주소가 만들어집니다.
 *    - 이 주소로 들어온 사람이 이름·이메일·휴대폰을 남기면(action:'issue')
 *      그 자리에서 HC-XXXX-XXXX 코드가 만들어져 codes 시트에 기록되고 메일로 발송됩니다.
 *    - 링크는 invites 시트에 남고, '초대 링크 목록 보기'로 발급/허용·남은 인원·기한·상태를 봅니다.
 *    - 허용인원·사용기한·중지는 invites 시트에서 그 행을 고른 뒤 메뉴에서 바꿉니다.
 *      기존에 발급된 코드는 건드리지 않습니다.
 * 4-2) 한 페이지 발급기(2026-12-04 추가)
 *    - 메뉴 '한 페이지 발급기 (초대 + 현황)…' 은 연속 입력창(1/4 → 2/4 …) 대신
 *      한 화면에서 받는 곳·허용인원·사용기한·메모를 받고, 체크하면 담당자 현황 링크까지
 *      한 번에 만듭니다. 결과 링크와 최근 발급 목록이 같은 창 아래에 이어서 나옵니다.
 *    - 같은 일을 브라우저에서 하는 웹 발급기: https://…/retirement-readiness/admin.html
 *      (메뉴 '한 페이지 발급기 — 웹에서 열기'). 관리자 키를 한 번 입력하면 그 탭에서만 기억합니다.
 *    - 웹 발급기는 doPost 의 admin_list · admin_create 를 씁니다. 둘 다 ADMIN_KEY 를
 *      서버에서 확인하며, 키가 틀리면 { ok:false, error:'auth' } 를 돌려줍니다.
 * 5) 배포 → 새 배포 → 유형 '웹 앱'
 *    - 실행 계정: 나
 *    - 액세스 권한: 모든 사용자 (익명 포함)
 * 6) 배포 후 나오는 웹 앱 URL( .../exec )을 복사해 index.html 의
 *    APPS_SCRIPT_URL 상수에 넣고(또는 웹앱 [설정]의 URL 칸에 넣고) 다시 배포합니다.
 *
 * ■ 통신 규칙 (중요)
 * GitHub Pages(https://uace-life.humancnc.com, 이전 주소 leejeehyun2817.github.io/retirement-readiness)에서 Apps Script 로 fetch 할 때
 * Content-Type: application/json 은 preflight(OPTIONS)를 유발해 실패합니다.
 * 그래서 웹앱은 항상 Content-Type: text/plain;charset=utf-8 로 POST 하고,
 * 이 스크립트는 e.postData.contents 를 JSON.parse 해서 JSON 으로 응답합니다.
 */

var SHEET_RESPONSES = 'responses';
var SHEET_CODES = 'codes';
var SHEET_SETTINGS = 'settings';
var SHEET_INVITES = 'invites';
var SHEET_LOGS = 'logs';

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
  '메일발송', '요청시각', '초대토큰', '재발송', '알림', '구분'
];

/* 1~15열은 2026-12-03까지 쓰던 자리 그대로이고, 16~20열만 뒤에 덧붙였습니다. */
var COL = { CODE:1, STATUS:2, NAME:3, ORG:4, EMAIL:5, PHONE:6,
            STEP:7, PCT:8, STARTED:9, SAVED:10, DONE:11, EXPIRE:12, LINK:13, ANS:14,
            MAIL_SENT:15, REQ:16, INVITE:17, RESEND:18, ALERT:19, KIND:20 };

/* invites — 초대 링크 한 건이 한 줄입니다. */
var INVITE_HEADERS = [
  '초대토큰', '기관·회사명', '코드접두어', '허용인원', '발급수', '사용기한', '메모', '생성시각', '상태',
  '초대링크', '마지막발급시각'
];
var INV = { TOKEN:1, ORG:2, PREFIX:3, ALLOWED:4, USED:5, EXPIRE:6, MEMO:7, CREATED:8, STATUS:9, LINK:10, LAST:11 };

/* dashboards — 기업 담당자용 진행 현황 링크. 초대 링크와는 별개 시트·별개 토큰입니다. */
var SHEET_DASHBOARDS = 'dashboards';
var DASH_HEADERS = ['현황토큰', '받는 곳', '담당자', '연락처', '생성시각', '상태', '메모'];
var DASH = { TOKEN:1, ORG:2, MANAGER:3, CONTACT:4, CREATED:5, STATUS:6, MEMO:7 };

/* 같은 이메일로 연속 요청을 막는 최소 간격(초) */
var ISSUE_MIN_INTERVAL_SEC = 60;
/* 같은 이메일로 하루에 요청할 수 있는 최대 횟수 */
var ISSUE_MAX_PER_EMAIL_DAY = 5;
/* 전체 발급이 한 시간에 넘지 않아야 하는 건수 (대량 부정 발급 차단) */
var ISSUE_MAX_PER_HOUR = 60;

var SITE_URL_DEFAULT = 'https://uace-life.humancnc.com';
/* 예전에 settings 시트에 저장된 GitHub Pages 주소 — 읽을 때 새 도메인으로 바꿔 쓴다 */
var LEGACY_SITE_BASES = ['https://leejeehyun2817.github.io/retirement-readiness'];

/* 사이트 기본 주소(꼬리 슬래시 없이). 빈 값·예전 GitHub Pages 주소는 새 도메인으로 바꿔 돌려준다. */
function normalizeSiteBase_(v) {
  var s = String(v == null ? '' : v).trim().replace(/\/+$/, '');
  if (!s) return SITE_URL_DEFAULT;
  for (var i = 0; i < LEGACY_SITE_BASES.length; i++) {
    if (s.toLowerCase() === LEGACY_SITE_BASES[i].toLowerCase()) return SITE_URL_DEFAULT;
  }
  return s;
}

function isLegacySiteBase_(s) {
  var v = String(s == null ? '' : s).trim().toLowerCase().replace(/\/+$/, '');
  for (var i = 0; i < LEGACY_SITE_BASES.length; i++) {
    if (v === LEGACY_SITE_BASES[i].toLowerCase()) return true;
  }
  return false;
}

/* 도메인 이전은 한 번만 — 이후 지현님이 시트에 직접 넣은 주소는 건드리지 않는다 */
function siteMigrated_() { return scriptProp_('SITE_BASE_MIGRATED') === '1'; }
function markSiteMigrated_() {
  try { PropertiesService.getScriptProperties().setProperty('SITE_BASE_MIGRATED', '1'); } catch (e) {}
}

var SET_DEFAULTS = {
  'EXPIRE_DAYS': '7',
  'INVITE_DAYS': '14',
  'RESPONDENT_URL': SITE_URL_DEFAULT,
  'ADMIN_KEY': '',
  '알림수신': 'jhlee@huntech.biz',
  '알림방식': '건마다'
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
  ensureCodeTailHeaders_(sh);
  return sh;
}

/* invites 시트를 만들거나 그대로 돌려준다. 기존 줄은 건드리지 않는다. */
function ensureInvites_(ss) {
  var sh = ss.getSheetByName(SHEET_INVITES);
  if (!sh) sh = ss.insertSheet(SHEET_INVITES);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, INVITE_HEADERS.length).setValues([INVITE_HEADERS]);
    sh.getRange(1, 1, 1, INVITE_HEADERS.length).setFontWeight('bold').setBackground('#EAF0FA');
    sh.setFrozenRows(1);
    sh.setColumnWidth(INV.TOKEN, 300);
    sh.setColumnWidth(INV.ORG, 170);
    sh.setColumnWidth(INV.PREFIX, 80);
    sh.setColumnWidth(INV.ALLOWED, 80);
    sh.setColumnWidth(INV.USED, 70);
    sh.setColumnWidth(INV.EXPIRE, 110);
    sh.setColumnWidth(INV.MEMO, 200);
    sh.setColumnWidth(INV.STATUS, 80);
    sh.setColumnWidth(INV.LINK, 420);
    sh.setColumnWidth(INV.LAST, 140);
  } else if (sh.getMaxColumns() < INVITE_HEADERS.length) {
    sh.insertColumnsAfter(sh.getMaxColumns(), INVITE_HEADERS.length - sh.getMaxColumns());
  }
  return sh;
}

/* 그리드가 14열뿐인 시트에도 15~17열을 쓸 수 있게 열을 늘린다 */
function ensureGridWidth_(sh) {
  if (sh.getMaxColumns() < CODE_HEADERS.length) {
    sh.insertColumnsAfter(sh.getMaxColumns(), CODE_HEADERS.length - sh.getMaxColumns());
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

/* 16열 [요청시각] · 17열 [초대토큰] 머리글. 1~15열은 그대로 둔다. */
function ensureCodeTailHeaders_(sh) {
  if (sh.getLastRow() < 1) return;
  ensureGridWidth_(sh);
  var pairs = [[COL.REQ, '요청시각', 140], [COL.INVITE, '초대토큰', 300], [COL.RESEND, '재발송', 190], [COL.ALERT, '알림', 190], [COL.KIND, '구분', 90]];
  for (var i = 0; i < pairs.length; i++) {
    var cell = sh.getRange(1, pairs[i][0]);
    if (String(cell.getValue()).trim()) continue;
    cell.setValue(pairs[i][1]).setFontWeight('bold').setBackground('#F4F8DA');
    sh.setColumnWidth(pairs[i][0], pairs[i][2]);
  }
}

/* 스크립트 속성(PropertiesService) 값 — 없거나 사용할 수 없으면 빈 문자열 */
function scriptProp_(k) {
  try {
    var v = PropertiesService.getScriptProperties().getProperty(k);
    return v == null ? '' : String(v);
  } catch (e) { return ''; }
}

/* logs — 발급·재발송·현황 열람의 최소 기록(시각·구분·이메일·토큰 앞 6자) */
var LOG_HEADERS = ['시각', '구분', '이메일', '토큰앞6', '비고'];
function ensureLogs_(ss) {
  var sh = ss.getSheetByName(SHEET_LOGS);
  if (!sh) sh = ss.insertSheet(SHEET_LOGS);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, LOG_HEADERS.length).setValues([LOG_HEADERS]);
    sh.getRange(1, 1, 1, LOG_HEADERS.length).setFontWeight('bold').setBackground('#F1F2F4');
    sh.setFrozenRows(1);
    sh.setColumnWidth(1, 140);
    sh.setColumnWidth(3, 200);
    sh.setColumnWidth(5, 260);
  }
  return sh;
}
function countRecentRequests_(email) {
  var out = { day: 0, hour: 0 };
  try {
    var sh = ensureLogs_(SpreadsheetApp.getActiveSpreadsheet());
    var last = sh.getLastRow();
    if (last < 2) return out;
    var vals = sh.getRange(2, 1, last - 1, LOG_HEADERS.length).getValues();
    var now = new Date().getTime();
    for (var i = 0; i < vals.length; i++) {
      var t = vals[i][0] ? new Date(vals[i][0]).getTime() : 0;
      if (!isFinite(t) || !t) continue;
      if (now - t < 3600 * 1000) out.hour++;
      if (String(vals[i][2] || '').toLowerCase() !== String(email || '').toLowerCase()) continue;
      if (now - t < 24 * 3600 * 1000) out.day++;
    }
  } catch (e) {}
  return out;
}

function logEvent_(kind, email, token, note) {
  try {
    var sh = ensureLogs_(SpreadsheetApp.getActiveSpreadsheet());
    sh.appendRow([new Date(), String(kind || ''), String(email || '').slice(0, 120),
      String(token || '').slice(0, 6), String(note || '').slice(0, 200)]);
  } catch (e) {}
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
  /* 관리자 키는 스크립트 속성(PropertiesService)에만 두는 방식도 지원한다(시트보다 안전) */
  if (key === 'ADMIN_KEY') {
    var propKey = scriptProp_('ADMIN_KEY');
    if (propKey) { SETTING_CACHE_[key] = propKey; return propKey; }
  }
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
      if (key === 'RESPONDENT_URL') {
        /* 2026-12-05 커스텀 도메인 전환: 빈 값은 새 도메인, 예전 GitHub Pages 주소는 한 번만 새 주소로 바꿔 적는다.
           (이후 시트에 직접 넣은 주소 — 예전 주소 포함 — 는 그대로 둔다) */
        var raw = String(v == null ? '' : v).trim().replace(/\/+$/, '');
        if (!raw) {
          v = SITE_URL_DEFAULT;
          sh.getRange(i + 2, 2).setValue(v);
        } else if (isLegacySiteBase_(raw) && !siteMigrated_()) {
          v = SITE_URL_DEFAULT;
          sh.getRange(i + 2, 2).setValue(v);
          markSiteMigrated_();
        } else {
          v = raw;
        }
      }
      SETTING_CACHE_[key] = v;
      return v;
    }
  }
  var def = SET_DEFAULTS[key] || '';
  if (key === 'RESPONDENT_URL') def = normalizeSiteBase_(def);
  if (key === 'ADMIN_KEY' && !def) def = newAdminKey_();
  sh.appendRow([key, def]);
  SETTING_CACHE_[key] = def;
  return def;
}

function newAdminKey_() {
  return 'ADM-' + randomHex_(32);
}

/* 암호학적 용도의 난수 문자열 — uuid 여러 개와 시각을 SHA-256 으로 섞어 만든다 */
function randomHex_(len) {
  var seed = String(Utilities.getUuid()) + '|' + String(Utilities.getUuid()) + '|' +
    String(new Date().getTime()) + '|' + String(Math.random()) + '|' +
    String(Session.getScriptTimeZone()) + '|' + String(Math.random());
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, seed);
  var hex = '';
  for (var i = 0; i < bytes.length; i++) {
    var b = bytes[i];
    if (b < 0) b += 256;
    hex += ('0' + b.toString(16)).slice(-2);
  }
  while (hex.length < len) hex += hex;
  return hex.slice(0, len);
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
    answers: answers,
    kind: String(v[COL.KIND - 1] || '').trim()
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
  var out = {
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
  /* v17 — 인증을 통과한 사람에게만 문항을 내려준다(채점 정보 없음).
     완료된 건은 서버가 채점한 완성 결과만 내려준다. */
  if (status === 'done') out.result = rrCompute_(rec.answers || {});
  else if (status === 'new' || status === 'progress') out.survey = rrSurvey_();
  return out;
}

/* ============================================================
   초대 링크 — 링크로 들어온 사람에게 코드를 그 자리에서 발급·메일 발송
   ============================================================ */
function newInviteToken_() {
  return randomHex_(40);
}

function inviteBaseUrl_() {
  var base = String(getSetting_('RESPONDENT_URL') || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(base)) base = SITE_URL_DEFAULT;
  return base;
}

function inviteUrl_(token) {
  return inviteBaseUrl_() + '/?invite=' + encodeURIComponent(String(token || '').trim());
}

function dashUrl_(token) {
  return inviteBaseUrl_() + '/?dash=' + encodeURIComponent(String(token || '').trim());
}

/* dashboards 시트 */
function ensureDashboards_(ss) {
  var sh = ss.getSheetByName(SHEET_DASHBOARDS);
  if (!sh) sh = ss.insertSheet(SHEET_DASHBOARDS);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, DASH_HEADERS.length).setValues([DASH_HEADERS]);
    sh.getRange(1, 1, 1, DASH_HEADERS.length).setFontWeight('bold').setBackground('#EDF3EA');
    sh.setFrozenRows(1);
    sh.setColumnWidth(DASH.TOKEN, 300);
    sh.setColumnWidth(DASH.ORG, 180);
    sh.setColumnWidth(DASH.MANAGER, 100);
    sh.setColumnWidth(DASH.CONTACT, 130);
    sh.setColumnWidth(DASH.MEMO, 240);
  } else if (sh.getMaxColumns() < DASH_HEADERS.length) {
    sh.insertColumnsAfter(sh.getMaxColumns(), DASH_HEADERS.length - sh.getMaxColumns());
  }
  return sh;
}

function readDashboards_(sh) {
  var out = [];
  var last = sh.getLastRow();
  if (last < 2) return out;
  var vals = sh.getRange(2, 1, last - 1, DASH_HEADERS.length).getValues();
  for (var i = 0; i < vals.length; i++) {
    var v = vals[i];
    var token = String(v[DASH.TOKEN - 1] || '').trim();
    if (!token) continue;
    out.push({
      row: i + 2, token: token,
      org: String(v[DASH.ORG - 1] || '').trim(),
      manager: String(v[DASH.MANAGER - 1] || '').trim(),
      contact: String(v[DASH.CONTACT - 1] || '').trim(),
      createdAt: v[DASH.CREATED - 1] || '',
      status: String(v[DASH.STATUS - 1] || '').trim(),
      memo: String(v[DASH.MEMO - 1] || '').trim()
    });
  }
  return out;
}

function findDashboard_(token) {
  var t = String(token || '').trim().toLowerCase();
  if (!t) return null;
  var list = readDashboards_(ensureDashboards_(SpreadsheetApp.getActiveSpreadsheet()));
  for (var i = 0; i < list.length; i++) {
    if (list[i].token.toLowerCase() === t) return list[i];
  }
  return null;
}

function inviteDateText_(v) {
  if (!v) return '무기한';
  var d = new Date(v);
  if (!isFinite(d.getTime())) return '무기한';
  return Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd') + '까지';
}

function readInvites_(sh) {
  var out = [];
  var last = sh.getLastRow();
  if (last < 2) return out;
  var vals = sh.getRange(2, 1, last - 1, INVITE_HEADERS.length).getValues();
  for (var i = 0; i < vals.length; i++) {
    var v = vals[i];
    var token = String(v[INV.TOKEN - 1] || '').trim();
    if (!token) continue;
    out.push({
      row: i + 2,
      token: token,
      org: String(v[INV.ORG - 1] || '').trim(),
      prefix: String(v[INV.PREFIX - 1] || '').trim() || 'HC',
      allowed: Number(v[INV.ALLOWED - 1]) || 0,
      used: Number(v[INV.USED - 1]) || 0,
      expireAt: v[INV.EXPIRE - 1] || '',
      memo: String(v[INV.MEMO - 1] || '').trim(),
      createdAt: v[INV.CREATED - 1] || '',
      status: String(v[INV.STATUS - 1] || '').trim(),
      lastAt: v[INV.LAST - 1] || ''
    });
  }
  return out;
}

function findInvite_(token) {
  var t = String(token || '').trim().toLowerCase();
  if (!t) return null;
  var sh = ensureInvites_(SpreadsheetApp.getActiveSpreadsheet());
  var list = readInvites_(sh);
  for (var i = 0; i < list.length; i++) {
    if (list[i].token.toLowerCase() === t) return list[i];
  }
  return null;
}

/* 그 초대 링크로 실제 발급된 코드 수 — codes 시트의 [초대토큰] 열을 세므로
   시트에서 직접 필터해 본 숫자와 항상 같습니다. */
function inviteUsedCount_(token) {
  var t = String(token || '').trim().toLowerCase();
  if (!t) return 0;
  var sh = ensureCodes_(SpreadsheetApp.getActiveSpreadsheet());
  var last = sh.getLastRow();
  if (last < 2) return 0;
  var vals = sh.getRange(2, COL.INVITE, last - 1, 1).getValues();
  var n = 0;
  for (var i = 0; i < vals.length; i++) {
    if (String(vals[i][0] || '').trim().toLowerCase() === t) n++;
  }
  return n;
}

function inviteEval_(rec) {
  var used = inviteUsedCount_(rec.token);
  var allowed = Number(rec.allowed) || 0;
  var exp = rec.expireAt ? new Date(rec.expireAt) : null;
  var expired = !!(exp && isFinite(exp.getTime()) && new Date().getTime() > exp.getTime());
  var full = (allowed <= 0) || (used >= allowed);
  var stopped = (rec.status === '중지');
  var state = stopped ? '중지' : expired ? '기한만료' : full ? '소진' : '사용중';
  return {
    used: used, allowed: allowed, remaining: Math.max(allowed - used, 0),
    expired: expired, full: full, stopped: stopped, state: state,
    expiresAt: rec.expireAt ? iso_(rec.expireAt) : '',
    expiresText: inviteDateText_(rec.expireAt),
    kind: (allowed === 1) ? '개인' : '기관'
  };
}

function readCodesLite_(sh) {
  var out = [];
  var last = sh.getLastRow();
  if (last < 2) return out;
  var vals = sh.getRange(2, 1, last - 1, CODE_HEADERS.length).getValues();
  for (var i = 0; i < vals.length; i++) {
    var v = vals[i];
    out.push({
      row: i + 2,
      code: cleanCode_(v[COL.CODE - 1]),
      status: String(v[COL.STATUS - 1] || '').trim(),
      name: String(v[COL.NAME - 1] || '').trim(),
      email: String(v[COL.EMAIL - 1] || '').trim(),
      phone: String(v[COL.PHONE - 1] || '').trim(),
      org: String(v[COL.ORG - 1] || '').trim(),
      startedAt: v[COL.STARTED - 1],
      savedAt: v[COL.SAVED - 1],
      doneAt: v[COL.DONE - 1],
      reqAt: v[COL.REQ - 1],
      invite: String(v[COL.INVITE - 1] || '').trim(),
      kind: String(v[COL.KIND - 1] || '').trim()
    });
  }
  return out;
}

function validEmail_(v) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v || '').trim());
}

function validPhone_(v) {
  var s = String(v || '').replace(/[^0-9]/g, '');
  if (s.indexOf('82') === 0 && s.length > 10) s = '0' + s.slice(2);
  return /^0\d{8,10}$/.test(s);
}

/* 초대 확인(이름을 받기 전 단계) — 기관명·남은 인원·기한만 돌려준다 */
function apiInvite_(d) {
  var rec = findInvite_(d && d.invite);
  if (!rec) return { ok: false, error: 'notfound' };
  var ev = inviteEval_(rec);
  if (rec.status === '중지') return { ok: false, error: 'closed', org: rec.org };
  if (ev.expired) return { ok: false, error: 'expired', org: rec.org, expiresAt: ev.expiresAt, expiresText: ev.expiresText };
  if (ev.full) {
    return { ok: false, error: 'exhausted', org: rec.org, allowed: ev.allowed, used: ev.used };
  }
  return {
    ok: true, org: rec.org, memo: rec.memo, kind: ev.kind,
    allowed: ev.allowed, used: ev.used, remaining: ev.remaining,
    expiresAt: ev.expiresAt, expiresText: ev.expiresText
  };
}

/* 초대 링크로 코드 발급 + 메일 발송 + codes/invites 기록 */
function apiIssue_(d) {
  d = d || {};
  var rec = findInvite_(d.invite);
  if (!rec) return { ok: false, error: 'notfound' };
  var ev = inviteEval_(rec);
  if (rec.status === '중지') return { ok: false, error: 'closed', org: rec.org };

  if (!d.consent) return { ok: false, error: 'consent' };
  var name = String(d.name || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  var email = String(d.email || '').trim().slice(0, 120);
  var phone = String(d.phone || '').trim().slice(0, 40);
  var org = rec.org;
  if (!name) return { ok: false, error: 'name' };
  if (!validEmail_(email)) return { ok: false, error: 'email' };
  if (!validPhone_(phone)) return { ok: false, error: 'phone' };

  var ss = SpreadsheetApp.getActiveSpreadsheet();

  var out = issueCore_({
    org: org, prefix: rec.prefix, inviteToken: rec.token, kind: '',
    name: name, email: email, phone: phone,
    checkNew: function () {
      /* 기한 만료·인원 소진은 '새 코드'를 만들 때만 막는다.
         이미 받은 미사용 코드가 있으면 링크 기한이 지났어도 그 코드를 다시 안내한다. */
      if (ev.expired) return { ok: false, error: 'expired', org: rec.org, expiresText: ev.expiresText };
      if (ev.full) return { ok: false, error: 'exhausted', org: rec.org, allowed: ev.allowed, used: ev.used };
      return null;
    }
  });
  if (!out.ok) return out;

  var code = out.code, reused = out.reused, mailed = out.mailed, mailErr = out.mailErr, quota = out.quota;
  var mailStatus = out.mailStatus, alertRow = out.row;

  /* invites 발급수·상태 갱신 (기존 발급분은 건드리지 않는다) */
  var usedNow = inviteUsedCount_(rec.token);
  var invSh = ensureInvites_(ss);
  if (invSh) {
    invSh.getRange(rec.row, INV.USED).setValue(usedNow);
    invSh.getRange(rec.row, INV.LAST).setValue(new Date());
    if (rec.status !== '중지') {
      var st = (rec.allowed > 0 && usedNow >= rec.allowed) ? '소진' : '사용중';
      if (st !== rec.status) invSh.getRange(rec.row, INV.STATUS).setValue(st);
    }
  }

  /* 지현님 알림 — 실패해도 신청자 발급·발송은 막지 않는다 */
  notifyIssue_(alertRow, {
    name: name, org: org, email: email, phone: phone, code: code,
    allowed: rec.allowed, used: usedNow, remaining: Math.max(rec.allowed - usedNow, 0),
    token: rec.token, mailStatus: mailStatus, at: new Date(), manager: false
  });

  return {
    ok: true, code: code, name: name, org: org, email: email, phone: phone,
    reused: reused, status: out.status || '미사용',
    mailed: mailed, mailError: mailErr, quotaLeft: Math.max(quota, 0),
    marketing: !!d.marketing,
    survey: rrSurvey_(),
    invite: {
      org: rec.org, kind: ev.kind, allowed: rec.allowed, used: usedNow,
      remaining: Math.max(rec.allowed - usedNow, 0), expiresText: ev.expiresText
    }
  };
}

/* ============================================================
   지현님 알림 — 초대 링크로 코드가 발급될 때마다 알림 메일
   · settings 시트의 「알림수신」(받을 주소)과 「알림방식」(건마다/하루요약/끄기)
   · 신청자에게 가는 코드 메일과 발신자 이름·제목이 다릅니다.
   ============================================================ */
var ALERT_FROM_NAME = 'U-ACE 진단 알림';
var ALERT_DEFAULT_TO = 'jhlee@huntech.biz';

function alertMode_() {
  var v = String(getSetting_('알림방식') || '건마다').trim();
  if (v !== '하루요약' && v !== '끄기') v = '건마다';
  return v;
}

function alertTo_() {
  var v = String(getSetting_('알림수신') || '').trim();
  return validEmail_(v) ? v : ALERT_DEFAULT_TO;
}

function writeAlertCell_(sh, row, text) {
  if (!row) return;
  try { sh.getRange(row, COL.ALERT).setValue(text); } catch (e) {}
}

/* 발송 한 번 — 실패해도 예외를 밖으로 던지지 않고 사유를 돌려준다 */
function trySendMail_(content, to) {
  var quota = 0;
  try { quota = MailApp.getRemainingDailyQuota(); } catch (e) { quota = 0; }
  if (quota <= 0) return { ok: false, err: '오늘 메일 발송 한도(quota)를 모두 사용했습니다.' };
  try {
    GmailApp.sendEmail(String(to).trim(), content.subject, content.text, {
      name: ALERT_FROM_NAME,
      replyTo: MAIL_REPLY_TO,
      htmlBody: content.html
    });
    return { ok: true, err: '' };
  } catch (e2) {
    return { ok: false, err: String((e2 && e2.message) ? e2.message : e2).slice(0, 200) };
  }
}

function alertHtml_(lines) {
  var base = 'font-family:\'Malgun Gothic\',\'Apple SD Gothic Neo\',Dotum,sans-serif;color:#25262B;';
  var h = ['<div style="' + base + 'font-size:14px;line-height:1.85;max-width:620px;">'];
  for (var i = 0; i < lines.length; i++) {
    var ln = lines[i];
    h.push(ln ? '<p style="margin:0;">' + esc_(ln) + '</p>' : '<p style="margin:0;height:8px;"></p>');
  }
  h.push('<p style="margin:16px 0 0;font-size:12px;color:#8A9088;">휴먼코칭앤컨설팅(주) · U-ACE 생애설계 진단 · 지현님 알림</p>');
  h.push('</div>');
  return h.join('');
}

function issueAlertContent_(info) {
  var tz = Session.getScriptTimeZone();
  var who = (info.org && info.org !== info.name) ? (info.name + '(' + info.org + ')') : info.name;
  var at = Utilities.formatDate(new Date(info.at || new Date()), tz, 'yyyy-MM-dd HH:mm');
  var cum = info.used + '/' + info.allowed + '명';
  var subject = info.manager
    ? ('[U-ACE 진단] 담당자 코드 발급 · ' + who)
    : ('[U-ACE 진단] 새 코드 발급 · ' + who + ' · ' + cum);
  var lines = [
    info.manager ? '담당자가 현황 화면에서 본인 진단을 시작했습니다.' : '초대 링크로 인증 코드가 하나 나갔습니다.',
    '',
    '· 받는 곳: ' + (info.org || '—'),
    '· 신청자: ' + info.name,
    '· 이메일: ' + info.email,
    '· 휴대폰: ' + info.phone,
    '· 발급 시각: ' + at
  ];
  if (info.manager) {
    lines.push('· 구분: 담당자 본인 (허용인원 계산에서 제외)');
  } else {
    lines.push('· 누적 발급: ' + cum + ' (남은 ' + info.remaining + '명)');
    lines.push('· 초대 링크: ' + (info.org || '') + ' · 토큰 ' + String(info.token).slice(0, 6) + '…');
  }
  lines.push('', '· 코드: ' + info.code, '· 신청자 메일: ' + (info.mailStatus || ''), '',
    '메일을 받지 못했다는 연락이 오면 codes 시트에서 이 코드를 직접 전달하시거나 [선택한 행 코드 재발송]을 실행하세요.');
  return { subject: subject, text: lines.join('\n'), html: alertHtml_(lines) };
}

/* 아직 알림을 보내지 않은(또는 실패한) 초대 발급 건 */
function pendingAlertRows_(sh) {
  var last = sh.getLastRow();
  if (last < 2) return [];
  var vals = sh.getRange(2, 1, last - 1, CODE_HEADERS.length).getValues();
  var out = [];
  for (var i = 0; i < vals.length; i++) {
    if (!String(vals[i][COL.INVITE - 1] || '').trim()) continue;   /* 초대 링크로 발급된 건만 */
    var al = String(vals[i][COL.ALERT - 1] || '').trim();
    if (al && al.indexOf('실패') !== 0) continue;
    out.push({
      row: i + 2,
      code: cleanCode_(vals[i][COL.CODE - 1]),
      name: String(vals[i][COL.NAME - 1] || '').trim(),
      org: String(vals[i][COL.ORG - 1] || '').trim(),
      email: String(vals[i][COL.EMAIL - 1] || '').trim(),
      phone: String(vals[i][COL.PHONE - 1] || '').trim(),
      at: vals[i][COL.REQ - 1] || vals[i][COL.STARTED - 1] || '',
      invite: String(vals[i][COL.INVITE - 1] || '').trim()
    });
  }
  return out;
}

function digestContent_(rows) {
  var tz = Session.getScriptTimeZone();
  var today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var subject = '[U-ACE 진단] 새 코드 발급 요약 · ' + today + ' · ' + rows.length + '명';
  var lines = ['초대 링크로 발급된 코드 ' + rows.length + '건입니다.', ''];
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    var at = r.at ? Utilities.formatDate(new Date(r.at), tz, 'MM-DD HH:mm') : '';
    lines.push((i + 1) + '. ' + (r.name || '(이름 없음)') + ' · ' + (r.org || '—') +
      ' · ' + r.email + (at ? ' · ' + at : '') + ' · ' + r.code);
  }
  lines.push('', '자세한 내용은 codes 시트에서 확인하실 수 있습니다.');
  return { subject: subject, text: lines.join('\n'), html: alertHtml_(lines) };
}

/* 하루요약 모드: 발급 시점에 이전 날 미발송분이 있거나 21시가 지났으면 한 통으로 묶어 보낸다 */
function maybeSendDailyDigest_(sh, force) {
  var mode = alertMode_();
  if (!force && mode !== '하루요약') return { ok: true, sent: 0, skipped: 'mode' };
  var rows = pendingAlertRows_(sh);
  if (!rows.length) return { ok: true, sent: 0, skipped: 'none' };
  var tz = Session.getScriptTimeZone();
  var now = new Date();
  var today = Utilities.formatDate(now, tz, 'yyyy-MM-dd');
  var hasOld = false;
  for (var i = 0; i < rows.length; i++) {
    if (!rows[i].at) continue;
    var d = Utilities.formatDate(new Date(rows[i].at), tz, 'yyyy-MM-dd');
    if (d !== today) hasOld = true;
  }
  var hour = Number(Utilities.formatDate(now, tz, 'H'));
  if (!force && !hasOld && hour < 21) return { ok: true, sent: 0, skipped: 'wait' };

  var res = trySendMail_(digestContent_(rows), alertTo_());
  var txt = res.ok ? ('요약포함 (' + formatNow_() + ')') : ('실패: ' + res.err);
  for (var j = 0; j < rows.length; j++) writeAlertCell_(sh, rows[j].row, txt);
  return { ok: res.ok, sent: res.ok ? rows.length : 0, count: rows.length, error: res.err };
}

function menuSendAlertDigest() {
  var ui = SpreadsheetApp.getUi();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ensureCodes_(ss);
  var rows = pendingAlertRows_(sh);
  if (!rows.length) {
    ui.alert('알림 요약', '아직 보내지 않은 발급 알림이 없습니다.\n(알림방식: ' + alertMode_() + ' · 받는 곳: ' + alertTo_() + ')', ui.ButtonSet.OK);
    return;
  }
  var sample = rows.slice(0, 3).map(function (r) { return (r.name || '(이름 없음)') + '(' + (r.org || '—') + ')'; }).join(', ');
  var res = ui.alert('알림 요약 보내기',
    '아직 보내지 않은 발급 알림: ' + rows.length + '건\n받는 곳: ' + alertTo_() + '\n예: ' + sample + (rows.length > 3 ? ' 외' : '') +
    '\n\n한 통으로 묶어 보낼까요?',
    ui.ButtonSet.OK_CANCEL);
  if (res !== ui.Button.OK) return;
  var out = maybeSendDailyDigest_(sh, true);
  ui.alert('알림 요약',
    out.ok ? (out.sent + '건을 한 통으로 보냈습니다.\n받는 곳: ' + alertTo_())
           : ('보내지 못했습니다.\n사유: ' + (out.error || '알 수 없음') + '\n[알림] 열에 실패 사유가 적혔습니다.'),
    ui.ButtonSet.OK);
}

/* 코드 한 건 발급의 중심 — 초대 응시자와 담당자 본인 응시가 같이 쓴다.
   cfg: {org, prefix, inviteToken, kind, name, email, phone, checkNew} */
function issueCore_(cfg) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ensureCodes_(ss);
  var now = new Date();
  var rows = readCodesLite_(sh);
  var email = String(cfg.email || '').trim();

  /* 같은 이메일 연속 요청 제한 · 하루 횟수 · 시간당 전체 건수 */
  var lastReq = 0;
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i].email || '').toLowerCase() !== email.toLowerCase()) continue;
    var t = rows[i].reqAt ? new Date(rows[i].reqAt).getTime() : 0;
    if (isFinite(t) && t > lastReq) lastReq = t;
  }
  if (lastReq && (now.getTime() - lastReq) < ISSUE_MIN_INTERVAL_SEC * 1000) {
    return {
      ok: false, error: 'rate',
      retryAfter: Math.ceil((ISSUE_MIN_INTERVAL_SEC * 1000 - (now.getTime() - lastReq)) / 1000)
    };
  }
  /* 요청 횟수는 logs 시트로 센다(행은 재사용되므로) */
  var rc = countRecentRequests_(email);
  if (rc.day >= ISSUE_MAX_PER_EMAIL_DAY) {
    return { ok: false, error: 'rate_day', limit: ISSUE_MAX_PER_EMAIL_DAY };
  }
  if (rc.hour >= ISSUE_MAX_PER_HOUR) {
    return { ok: false, error: 'busy' };
  }

  /* 같은 이메일에 아직 안 끝난 코드가 있으면 새로 만들지 않고 그 코드를 다시 안내 */
  var existing = null;
  for (var j = 0; j < rows.length; j++) {
    if (String(rows[j].email || '').toLowerCase() !== email.toLowerCase()) continue;
    if (rows[j].status === '완료' || rows[j].status === '중지') continue;
    if (!existing || rows[j].row > existing.row) existing = rows[j];
  }

  var code, targetRow = 0, reused = false;
  if (existing) {
    code = existing.code;
    targetRow = existing.row;
    reused = true;
  } else {
    if (cfg.checkNew) {
      var err = cfg.checkNew();
      if (err) return err;
    }
    var usedCodes = codeIndex_(sh);
    do { code = randomCode_(cfg.prefix); } while (usedCodes[code]);
  }

  /* 메일 발송 (한도 확인 → 실패해도 코드는 살리고 사유를 남긴다) */
  var quota = 0;
  try { quota = MailApp.getRemainingDailyQuota(); } catch (e0) { quota = 0; }
  var mailed = false, mailErr = '';
  if (quota > 0) {
    try { sendGuideMail_(cfg.name, cfg.org, code, email); mailed = true; }
    catch (e1) { mailErr = String((e1 && e1.message) ? e1.message : e1); }
  } else {
    mailErr = '오늘 메일 발송 한도(quota)를 모두 사용했습니다.';
  }
  var mailStatus = mailed ? ('발송완료 (' + formatNow_() + ')') : ('실패: ' + mailErr);

  if (targetRow) {
    sh.getRange(targetRow, COL.NAME).setValue(cfg.name);
    if (!String(sh.getRange(targetRow, COL.PHONE).getValue()).trim()) sh.getRange(targetRow, COL.PHONE).setValue(cfg.phone);
    if (!String(sh.getRange(targetRow, COL.ORG).getValue()).trim()) sh.getRange(targetRow, COL.ORG).setValue(cfg.org);
    if (!String(sh.getRange(targetRow, COL.LINK).getValue()).trim()) sh.getRange(targetRow, COL.LINK).setValue(adminLinkFor_(code));
    if (!String(sh.getRange(targetRow, COL.INVITE).getValue()).trim()) sh.getRange(targetRow, COL.INVITE).setValue(cfg.inviteToken);
    if (!String(sh.getRange(targetRow, COL.KIND).getValue()).trim() && cfg.kind) sh.getRange(targetRow, COL.KIND).setValue(cfg.kind);
    sh.getRange(targetRow, COL.MAIL_SENT).setValue(mailStatus);
    sh.getRange(targetRow, COL.REQ).setValue(now);
  } else {
    sh.appendRow([code, '미사용', cfg.name, cfg.org, email, cfg.phone, '', '', '', '', '', '',
      adminLinkFor_(code), '', mailStatus, now, cfg.inviteToken, '', '', cfg.kind || '']);
  }

  logEvent_(reused ? '재안내' : '발급', email, cfg.inviteToken, (cfg.org || '') + (cfg.kind ? ' · ' + cfg.kind : ''));

  return {
    ok: true, code: code, reused: reused,
    status: existing ? existing.status : '미사용',
    mailed: mailed, mailErr: mailErr, quota: quota, mailStatus: mailStatus,
    row: targetRow || sh.getLastRow()
  };
}

/* 지현님 알림 한 건 — 실패해도 예외를 밖으로 던지지 않는다 */
function notifyIssue_(row, info) {
  try {
    var sh = ensureCodes_(SpreadsheetApp.getActiveSpreadsheet());
    var mode = alertMode_();
    if (mode === '건마다') {
      var sent = trySendMail_(issueAlertContent_(info), alertTo_());
      writeAlertCell_(sh, row, sent.ok ? ('알림발송 (' + formatNow_() + ')') : ('실패: ' + sent.err));
    } else if (mode === '하루요약') {
      maybeSendDailyDigest_(sh, false);
    }
  } catch (e) {
    try {
      writeAlertCell_(ensureCodes_(SpreadsheetApp.getActiveSpreadsheet()), row,
        '실패: ' + String((e && e.message) ? e.message : e));
    } catch (e2) {}
  }
}

/* 담당자 본인 응시 — 현황 화면(?dash)에서만. 허용인원 계산에서 제외한다. */
function apiIssueSelf_(d) {
  d = d || {};
  var board = findDashboard_(d.dash);
  if (!board) return { ok: false, error: 'notfound' };
  if (String(board.status || '').trim() === '중지') return { ok: false, error: 'closed', org: board.org };
  if (!d.consent) return { ok: false, error: 'consent' };
  var name = String(d.name || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  var email = String(d.email || '').trim().slice(0, 120);
  var phone = String(d.phone || '').trim().slice(0, 40);
  if (!name) return { ok: false, error: 'name' };
  if (!validEmail_(email)) return { ok: false, error: 'email' };
  if (!validPhone_(phone)) return { ok: false, error: 'phone' };

  var out = issueCore_({
    org: board.org, prefix: 'HC', inviteToken: 'dash:' + board.token, kind: '담당자',
    name: name, email: email, phone: phone, checkNew: null
  });
  if (!out.ok) return out;

  notifyIssue_(out.row, {
    name: name, org: board.org, email: email, phone: phone, code: out.code,
    allowed: 0, used: 0, remaining: 0, token: board.token,
    mailStatus: out.mailStatus, at: new Date(), manager: true
  });

  return {
    ok: true, code: out.code, name: name, org: board.org, email: email, phone: phone,
    reused: out.reused, status: out.status, manager: true,
    mailed: out.mailed, mailError: out.mailErr, quotaLeft: Math.max(out.quota, 0),
    marketing: !!d.marketing
  };
}

/* 담당자 진행 현황 — 응시 여부만. 점수·리포트·응답 내용은 돌려주지 않는다.
   dash 토큰만 인정하며, 초대토큰·응시코드로는 절대 열리지 않는다. */
function apiDash_(d) {
  var board = findDashboard_(d && d.dash);
  if (!board) return { ok: false, error: 'notfound' };
  if (String(board.status || '').trim() === '중지') return { ok: false, error: 'closed', org: board.org };
  logEvent_('현황열람', '', board.token, board.org);

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var invites = readInvites_(ensureInvites_(ss));
  /* 같은 받는 곳의 기관 초대(허용인원 2명 이상)만 묶는다. 개인 초대·다른 기관은 제외. */
  var tokens = {};
  var allowed = 0;
  for (var i = 0; i < invites.length; i++) {
    var iv = invites[i];
    if (String(iv.org).trim() !== String(board.org).trim()) continue;
    if (Number(iv.allowed) === 1) continue;
    tokens[String(iv.token).toLowerCase()] = 1;
    allowed += Number(iv.allowed) || 0;
  }

  var rows = readCodesLite_(ensureCodes_(ss));
  var dashTag = 'dash:' + String(board.token || '').toLowerCase();
  var people = [];
  var counts = { '미시작': 0, '진행중': 0, '완료': 0 };
  var usedCount = 0;
  for (var j = 0; j < rows.length; j++) {
    var r = rows[j];
    var inv = String(r.invite || '').toLowerCase();
    var isMgr = (r.kind === '담당자') || inv === dashTag;
    if (!isMgr && !tokens[inv]) continue;
    var st = '미시작';
    if (r.status === '완료') st = '완료';
    else if (r.status === '진행중') st = '진행중';
    people.push({
      name: r.name, email: r.email, phone: r.phone, status: st, manager: isMgr,
      savedAt: r.doneAt ? iso_(r.doneAt) : iso_(r.savedAt),
      doneAt: iso_(r.doneAt), startedAt: iso_(r.startedAt)
    });
    if (isMgr) continue;      /* 담당자 본인 응시는 허용인원·상태 집계에서 제외 */
    counts[st]++;
    usedCount++;
  }
  people.sort(function (a, b) {
    var ta = a.savedAt ? new Date(a.savedAt).getTime() : 0;
    var tb = b.savedAt ? new Date(b.savedAt).getTime() : 0;
    return tb - ta;
  });

  return {
    ok: true,
    org: board.org,
    manager: board.manager,
    allowed: allowed,
    used: usedCount,
    remaining: Math.max(allowed - usedCount, 0),
    counts: counts,
    people: people
  };
}

/* ============================================================
   v17 · 진단 문항·채점·해석 (서버 전용)
   ------------------------------------------------------------
   웹앱(index.html)에는 문항·가중치·채점 공식·해석 문구·유형 판정·
   행동계획 데이터가 없다. 인증(verify)을 통과한 사람에게만 문항을
   내려주고(채점 정보는 제외), 제출(submit)했을 때만 이 스크립트가
   채점해 완성된 결과 객체(result)를 돌려준다.
   ============================================================ */

function rrEsc_(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
  });
}

function rrToday_() {
  try {
    return Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy. M. d') + '.';
  } catch (e) {
    var d = new Date(Date.now() + 9 * 3600000);
    return d.getUTCFullYear() + '. ' + (d.getUTCMonth() + 1) + '. ' + d.getUTCDate() + '.';
  }
}


/* 진로 묶음 — 일(재취업·창업) / 귀농·귀촌 */
var RR_RURAL_CODES = ['⑥','⑦','⑧','⑨','⑩'];
var RR_WORK_CODES = ['①','②','③','④','⑤'];
var LEVEL_COLS = ['① 전혀 그렇지 않다','② 그렇지 않다','③ 보통이다','④ 그렇다','⑤ 매우 그렇다'];
var LEVEL_SHORT = ['전혀','아니오','보통','그렇다','매우'];
/* Q24 중요도: 1~100점 (예전 1~5점 저장값은 ×20으로 환산) */
var RR_IMP_BANDS = [[1,20,'전혀 중요하지 않다'],[21,40,'중요하지 않다'],[41,60,'보통'],[61,80,'중요하다'],[81,100,'매우 중요하다']];
var RR_IMP_HIGH = 70;   /* 중요도 높음 기준 (1~100점) */

/* ── 핵심 문항 가중치 (2026-12-05) ────────────────────────────
   영역마다 8문항 중 3문항을 '핵심 문항'으로 두고 RR_CORE_W배 가중한다.
   숫자는 영역 안 1-indexed 문항 번호(각 영역 1~8번)이며, 분위기를 보고
   조정하실 때는 아래 두 상수만 바꾸면 된다.
   영역 점수 = (가중 합계 − 최소) ÷ (최대 − 최소) × 100
   최소 9.5(8문항 모두 1점) · 최대 47.5(8문항 모두 5점) — 기존 (sum−8)/32와 같은 방식. */
var RR_CORE_W = 1.5;
var RR_CORE_ITEMS = {
  job:     [1, 3, 7],
  self:    [2, 3, 8],
  family:  [1, 4, 5],
  health:  [2, 3, 8],
  leisure: [1, 5, 8],
  money:   [3, 4, 5]
};
function rrWeightOf_(key, no1){
  var core = RR_CORE_ITEMS[key] || [];
  return core.indexOf(no1) >= 0 ? RR_CORE_W : 1;
}
/* 영역 8문항(1~5점)의 가중 합계·최소·최대 */
function rrWeightSum_(key, scores){
  var lo = 0, hi = 0, w = 0;
  for(var i = 0; i < 8; i++){
    var k = rrWeightOf_(key, i + 1);
    w += (scores[i] || 0) * k;
    lo += k; hi += 5 * k;
  }
  return { sum: Math.round(w * 100) / 100, min: lo, max: hi };
}
/* 영역 점수 0~100 (가중치 반영) */
function rrPctOf_(key, scores){
  var s = rrWeightSum_(key, scores);
  return Math.round(((s.sum - s.min) / (s.max - s.min) * 100) * 10) / 10;
}
function rrImpBand_(v){
  var n = Number(v) || 0;
  for(var i=0;i<RR_IMP_BANDS.length;i++){ if(n >= RR_IMP_BANDS[i][0] && n <= RR_IMP_BANDS[i][1]) return RR_IMP_BANDS[i][2]; }
  return n > 80 ? '매우 중요하다' : '보통';
}


/* ---------- 6대 영역 · 48문항 ---------- */

var RR_DOMAINS = [
  { key:'job', name:'직업/일', slogan:'제2의 직업, 제2의 전성기',
    color:'#256D85', soft:'#EAF2F6', border:'#C7DBE3',
    org:'중장년내일센터 경력설계·전직지원 상담',
    items:[
      ['퇴직 후에도 재취업, 창업, 프리랜서, 사회공헌형 일 등 어떤 형태로 일할지 방향을 정해 두었다.','일의 방향 설정',
        '관심 진로 2개를 골라 각각 "첫 3개월에 할 일"을 세 줄씩 적어 보기','중장년내일센터 경력설계 상담'],
      ['퇴직 후 내가 하고 싶은 일과 할 수 있는 일을 구체적으로 말할 수 있다.','하고 싶은 일·할 수 있는 일',
        '하고 싶은 일 5개, 할 수 있는 일 5개를 따로 적고 겹치는 것에 표시하기',''],
      ['지금까지의 경력에서 다른 곳에서도 통하는 나의 핵심역량(전문지식, 기술, 노하우)을 정리해 두었다.','핵심역량 정리',
        '핵심역량 3가지와 대표 성과 사례 3개로 경력기술서 초안 만들기',''],
      ['원하는 일에 필요한 자격증, 교육, 경력증명 등 준비를 이미 시작했다.','자격·교육 준비 착수',
        '원하는 일에 필요한 자격·교육 과정 1개를 정해 신청일을 달력에 표시하기','HRD-Net 직업능력개발 과정 검색'],
      ['중장년 채용시장 현황과 정부 지원제도(중장년내일센터, 재취업지원서비스 등)를 알아보았다.','지원제도 파악',
        '중장년내일센터·재취업지원서비스·고용24의 지원 내용을 한 장으로 정리하기','중장년내일센터 · 고용24'],
      ['이력서와 경력기술서를 지금 바로 제출할 수 있는 수준으로 갖춰 두었다.','이력서·경력기술서',
        '최근 10년 경력 중심으로 이력서 1장, 경력기술서 2장 완성하기',''],
      ['퇴직 후에는 지금보다 낮은 직급, 보수, 근무조건도 받아들일 마음의 준비가 되어 있다.','낮은 조건 수용',
        '"받아들일 수 있는 최소 조건"(직급·보수·근무일)을 숫자로 정해 두기',''],
      ['일자리 정보나 추천을 받을 수 있는 사람이나 기관이 있다.','일자리 네트워크',
        '추천이나 소개를 부탁할 사람 3명을 정해 안부 인사와 함께 의사를 전하기','']
    ]},
  { key:'self', name:'자기계발', slogan:'나를 알아야 방향을 볼 수 있다',
    color:'#63449C', soft:'#F1EDF9', border:'#DACFEE',
    org:'K-MOOC · 서울시50플러스 e배움 등 공공 학습 플랫폼',
    items:[
      ['나의 강점과 약점을 잘 알고 있다.','강점·약점 인식',
        '강점 5가지, 약점 3가지를 적고 약점마다 보완 방법을 한 줄씩 붙이기',''],
      ['내 삶에서 가장 중요하게 여기는 가치가 무엇인지 분명히 알고 있다.','가치 인식',
        '삶의 가치 목록에서 5개를 고른 뒤 3개로 좁혀 보기',''],
      ['퇴직 후 어떤 모습으로 살고 싶은지 나만의 비전이 있다.','퇴직 후 비전',
        '"퇴직 5년 뒤 나의 하루"를 한 페이지로 써 보기',''],
      ['최근 1년 동안 새로운 지식이나 기술을 배우는 데 꾸준히 시간을 썼다.','최근 1년의 학습',
        '주 2시간 학습 시간을 요일과 시간으로 고정하기','K-MOOC · 서울시50플러스 e배움'],
      ['앞으로 배우고 싶은 분야와 구체적인 학습 계획이 있다.','학습 계획',
        '배우고 싶은 분야 1개를 정해 6개월 학습 로드맵 만들기',''],
      ['스마트폰, 온라인 서비스, AI 등 디지털 도구를 일상에서 불편 없이 쓴다.','디지털 활용',
        '매주 하나씩 모바일 신분증, 간편결제, AI 검색 등을 직접 써 보기','디지털배움터(한국지능정보사회진흥원)'],
      ['큰 변화가 생겨도 새로운 환경에 적응할 수 있다는 자신감이 있다.','변화 적응 자신감',
        '최근 적응에 성공했던 경험 2가지를 적어 나만의 적응 방식을 정리하기',''],
      ['퇴직해서 직함이 없어져도 나의 정체성과 자존감을 지킬 수 있을 것이다.','정체성·자존감',
        '직함 없이 나를 소개하는 30초 문장 만들기','']
    ]},
  { key:'family', name:'가족·사회관계', slogan:'기회를 부르는 관계의 힘',
    color:'#A8445A', soft:'#FAEDF0', border:'#EFD2D8',
    org:'종합사회복지관 가족 프로그램 · 1365 자원봉사포털',
    items:[
      ['배우자(또는 가장 가까운 가족)와 퇴직 후 생활, 역할분담, 함께 보낼 시간에 대해 충분히 이야기했다.','배우자와 퇴직 후 생활 대화',
        '배우자와 퇴직 후 하루 시간표와 역할분담을 함께 그려 보기',''],
      ['가족과 대화가 원활하고 서로의 마음을 잘 이해한다.','가족과의 대화',
        '주 1회 30분 가족 대화 시간을 정해 달력에 넣기',''],
      ['요리, 청소, 세탁 등 집안일을 스스로 할 수 있다.','집안일 수행',
        '요리·청소·세탁 중 하나를 2주간 직접 맡아 보기',''],
      ['자녀 지원(교육, 결혼)과 부모 부양에 대한 역할과 범위를 가족과 합의해 두었다.','자녀·부모 역할 합의',
        '자녀 지원 범위와 부모 부양 분담을 금액과 기간으로 합의하기',''],
      ['고민을 털어놓을 수 있는 사람이 직장 밖에 2명 이상 있다.','직장 밖 지지자',
        '고민을 털어놓을 사람 2명을 정해 정기적으로 만나기',''],
      ['회사와 관계없는 모임(동창, 취미, 종교, 지역 등)에 정기적으로 참여한다.','정기 모임 참여',
        '동창·취미·종교·지역 모임 중 하나에 월 1회 참여를 달력에 넣기',''],
      ['새로운 사람을 만나 관계를 맺는 것이 어렵지 않다.','새로운 만남',
        '관심사 기반 모임 1곳에 이번 달 안에 가입하기',''],
      ['봉사나 재능기부처럼 지역사회에 기여하는 활동을 하고 있거나 계획하고 있다.','지역사회 기여',
        '재능기부 아이디어 1개를 적고 관련 기관에 문의하기','1365 자원봉사포털']
    ]},
  { key:'health', name:'건강', slogan:'흔들림 없는 체력',
    color:'#2E7D5B', soft:'#E9F4EF', border:'#C9E3D8',
    org:'보건소 건강증진 프로그램(금연·절주 등)',
    items:[
      ['나의 건강상태가 전반적으로 좋다고 생각한다.','전반적 건강',
        '올해 건강검진 결과를 꺼내 확인해야 할 수치 3개를 적기',''],
      ['정기적으로 건강검진을 받고, 결과에 따라 필요한 관리(만성질환 포함)를 하고 있다.','검진·만성질환 관리',
        '검진 주기와 복약·관리 항목을 달력에 등록하기',''],
      ['일주일에 3회 이상, 한 번에 30분 이상 운동(걷기 포함)을 한다.','규칙적 운동',
        '걷기 30분을 주 3회, 요일과 시간으로 고정하기',''],
      ['규칙적으로 식사하고 균형 잡힌 식단을 유지하려고 노력한다.','규칙적 식사',
        '하루 한 끼는 채소와 단백질 중심으로 바꾸기',''],
      ['잠을 충분히 자고, 자고 나면 개운하다.','수면',
        '취침·기상 시간을 정해 2주간 지켜 보기',''],
      ['담배를 피우지 않고, 술은 적정 수준 이하로 마신다.','흡연·음주',
        '2주 동안 음주 횟수와 양을 기록하기','보건소 금연·절주 프로그램'],
      ['스트레스를 나만의 방법으로 적절히 해소한다.','스트레스 해소',
        '나만의 해소법 3가지를 적고 주 2회 실천하기',''],
      ['최근 한 달 동안 마음이 평온했고 우울하거나 불안한 날이 적었다.','정서 상태',
        '2주간 기분 일기를 쓰고 우울감이 이어지면 전문 상담 받기','정신건강복지센터(1577-0199)']
    ]},
  { key:'leisure', name:'여가', slogan:'50-60이 잘 노는 법',
    color:'#B36B1E', soft:'#FBF2E6', border:'#EEDCC2',
    org:'지자체 문화센터·평생학습관 여가 프로그램',
    items:[
      ['꾸준히 즐기는 취미나 여가활동이 1가지 이상 있다.','꾸준한 취미',
        '1년 이상 이어갈 취미 1가지를 정해 첫 수업·첫 모임을 예약하기',''],
      ['현재 나의 여가생활에 만족한다.','여가 만족',
        '지금 만족하는 여가를 퇴직 후에도 계속할 방법 찾기',''],
      ['혼자서도 즐겁게 시간을 보낼 수 있는 활동이 있다.','혼자 즐기기',
        '혼자 할 수 있는 활동 3가지를 목록으로 만들기',''],
      ['다른 사람과 함께 즐기는 여가활동(동호회 등)이 있다.','함께 즐기기',
        '함께하는 모임 1곳을 정해 정기 일정 확인하기',''],
      ['퇴직 후 늘어나는 하루 시간을 어떻게 보낼지 구체적으로 계획해 두었다.','퇴직 후 시간 계획',
        '퇴직 후 일주일 시간표를 시간대별로 그려 보기',''],
      ['퇴직 후 해보고 싶은 활동(여행, 운동, 문화예술 등)을 미리 시작했거나 정보를 알아보았다.','해보고 싶은 활동',
        '여행·운동·문화 활동 3개를 골라 올해 안에 하나 미리 해 보기',''],
      ['여가활동에 드는 비용을 노후 생활비 계획에 반영해 두었다.','여가 비용 반영',
        '여가활동에 드는 월 예상 비용을 계산해 생활비 계획에 넣기',''],
      ['여가를 단순한 휴식이 아니라 삶의 활력과 의미를 찾는 시간으로 생각한다.','여가의 의미',
        '여가에서 얻고 싶은 것(활력·관계·의미)을 한 문장으로 적기','']
    ]},
  { key:'money', name:'자산관리', slogan:'돈 걱정 없는 노후 30년',
    color:'#4A3094', soft:'#F0EBF9', border:'#D8CDEF',
    org:'국민연금공단 노후준비서비스 재무 상담',
    items:[
      ['매월 우리 집 수입과 지출 흐름을 파악하고 있다.','수입·지출 파악',
        '최근 3개월 카드·통장 내역으로 월평균 지출표 만들기',''],
      ['나의 순자산(총자산에서 부채를 뺀 금액)을 정확히 알고 있다.','순자산 파악',
        '자산·부채 목록으로 순자산표 만들기',''],
      ['국민연금, 퇴직연금, 개인연금의 예상 수령액과 수령 시기를 확인했다.','연금 예상 수령액',
        '국민연금 예상 수령액과 수령 시기를 조회해 적어 두기','국민연금공단 내연금 알아보기'],
      ['퇴직 후 한 달에 필요한 생활비를 계산해 보았다.','퇴직 후 생활비',
        '퇴직 후 월 생활비를 최소와 희망 두 가지로 계산하기',''],
      ['정년퇴직부터 국민연금 수령 전까지 소득 공백기에 대한 대책이 있다.','소득 공백기 대책',
        '퇴직부터 국민연금 수령까지 연도별 현금흐름표 작성하기',''],
      ['남은 부채를 퇴직 전후로 감당할 수 있는 상환계획이 있다.','부채 상환계획',
        '남은 부채를 금액·기간·월 상환액으로 표로 정리하기',''],
      ['의료비, 간병 등 예상치 못한 지출에 대비한 보험이나 비상자금이 있다.','의료비·비상자금',
        '6개월치 생활비 규모의 비상자금 목표 정하기',''],
      ['주택 활용, 자녀 지원 범위, 상속·증여 등 자산 운용 방향을 정해 두었다.','자산 운용 방향',
        '주택 활용·자녀 지원 범위·상속·증여 방향을 가족과 한 번 정리하기','국민연금공단 노후준비서비스']
    ]}
];
var RR_ITEMS = [];
RR_DOMAINS.forEach(function(d, di){ d.items.forEach(function(it, ii){ RR_ITEMS.push({ no: di*8 + ii + 1, dom: di, idx: ii, text: it[0], short: it[1], tip: it[2], link: it[3] }); }); });

var RR_ITEM_KW = {
  1:'일 방향 설정',   2:'하고 싶은 일',   3:'핵심역량 정리', 4:'자격·교육 착수',
  5:'지원제도 파악',  6:'경력·이력서',    7:'조건 수용도',   8:'일자리 네트워크',
  9:'강점·약점 파악', 10:'가치관 정리',   11:'퇴직 후 비전', 12:'최근 1년 학습',
  13:'학습 계획',     14:'디지털 활용',   15:'변화 적응력',  16:'정체성·자존감',
  17:'배우자와 대화', 18:'가족 소통',     19:'집안일 수행',  20:'부양 역할 합의',
  21:'직장 밖 지지자',22:'정기 모임',     23:'새로운 만남',  24:'지역사회 기여',
  25:'전반적 건강',   26:'검진·질환 관리',27:'규칙적 운동',  28:'균형 잡힌 식사',
  29:'수면의 질',     30:'흡연·음주',     31:'스트레스 해소',32:'정서 안정',
  33:'꾸준한 취미',   34:'여가 만족도',   35:'혼자 즐기기',  36:'함께 즐기기',
  37:'퇴직 후 시간표',38:'해보고 싶은 활동',39:'여가 비용 계획',40:'여가의 의미',
  41:'수입·지출 파악',42:'순자산 파악',   43:'연금 수령액',  44:'퇴직 후 생활비',
  45:'소득 공백기 대책',46:'부채 상환계획',47:'의료비·비상자금',48:'자산 운용 방향'
};


var RR_CAREERS = [
  { c:'①', g:'일', t:'재취업 (같은 분야)', d:'지금까지의 직무·업종 경력을 살려 취업' },
  { c:'②', g:'일', t:'재취업 (다른 분야)', d:'새로운 직무·업종으로 전환해 취업' },
  { c:'③', g:'일', t:'창업', d:'자영업, 소상공인, 프랜차이즈 등' },
  { c:'④', g:'일', t:'프리랜서·컨설팅·강의', d:'전문성을 살려 독립적으로 활동' },
  { c:'⑤', g:'일', t:'사회공헌형 일자리', d:'신중년 사회공헌활동, 공공·비영리 일자리 등' },
  { c:'⑥', g:'지역 이주', t:'귀농', d:'농촌으로 이주해 농업에 종사' },
  { c:'⑦', g:'지역 이주', t:'귀촌', d:'농촌에 거주하되 농업 외 활동 중심' },
  { c:'⑧', g:'지역 이주', t:'귀어', d:'어촌으로 이주해 어업·양식업에 종사' },
  { c:'⑨', g:'지역 이주', t:'귀산촌', d:'산촌으로 이주해 임업(산림경영, 임산물 재배 등)에 종사' },
  { c:'⑩', g:'지역 이주', t:'두 지역 살기', d:'도시와 농어촌을 오가는 생활 (예: 5도 2촌)' },
  { c:'⑪', g:'배움·여가', t:'학업·자격 취득', d:'대학원, 전문교육, 자격 과정 등' },
  { c:'⑫', g:'배움·여가', t:'여가·휴식 중심', d:'취미, 여행, 봉사 등 소득활동 없이 생활' },
  { c:'⑬', g:'기타', t:'아직 정하지 못함', d:'' },
  { c:'⑭', g:'기타', t:'기타', d:'' }
];

/* 진로 선택지 조회 */
function rrCareerByCode_(c){ for (var i = 0; i < RR_CAREERS.length; i++) { if (RR_CAREERS[i].c === c) return RR_CAREERS[i]; } return null; }
function rrCareerLabel_(c){ var x = rrCareerByCode_(c); return x ? (x.c + ' ' + x.t) : (c || '—'); }

/* ---------- 설문 단계(문항) ---------- */

var RR_STEPS = [
  { id:'basic', title:'Ⅰ. 기본 정보', help:'연령, 퇴직 예정 시기, 가족 상황 등 기본적인 사항입니다.', qs:[
    { k:'q1', type:'num', label:'Q1. 귀하의 연령은? (만 나이, 숫자만)', unit:'세', min:40, max:75, req:true, hint:'40~75 사이 숫자로 입력해 주세요.' },
    { k:'q2', type:'radio', label:'Q2. 귀하의 성별은?', opts:['남성','여성'], req:true },
    { k:'q3', type:'radio', label:'Q3. 정년퇴직 예정 시기는 언제입니까?', opts:['1년 이내','1년 초과 ~ 2년 이내','2년 초과 ~ 3년 이내','3년 초과 ~ 5년 이내','5년 초과'], req:true },
    { k:'q4', type:'radio', label:'Q4. 현 직장 근속 연수는?', opts:['10년 미만','10년 ~ 20년 미만','20년 ~ 30년 미만','30년 이상'], req:true },
    { k:'q5', type:'radio', label:'Q5. 현재 직무(직종)는?', opts:['사무·관리직','연구·기술직','생산·기능직','영업·서비스직'], other:true, req:true },
    { k:'q6', type:'radio', label:'Q6. 현재 혼인 상태는?', opts:['기혼 (배우자 있음)','미혼','기타 (사별·이혼 등)'], req:true },
    { k:'q7', type:'radio', label:'Q7. 배우자가 현재 소득활동을 하고 있습니까?', opts:['예','아니오','해당 없음'], req:true },
    { k:'q8', type:'checks', label:'Q8. 현재 경제적으로 부양하고 있는 가족은? (해당하는 것 모두)', opts:['학생 자녀 (중·고·대학생)','미혼 성인 자녀','본인 또는 배우자의 부모','없음'], other:true, req:true },
    { k:'q9', type:'radio', label:'Q9. 현재 주거 형태는?', opts:['자가','전세','월세'], other:true, req:true }
  ]},
  { id:'career', title:'Ⅱ. 퇴직 후 진로 계획 (1/4)', help:'퇴직 후 무엇을 하며 살고 싶은지에 대한 질문입니다.', qs:[
    { k:'q10', type:'radio', label:'Q10. 퇴직 후 진로(무엇을 하며 살지)에 대해 얼마나 구체적으로 생각해 보셨습니까?',
      opts:['① 전혀 생각해 본 적 없다','② 막연하게 생각만 하고 있다','③ 몇 가지 대안을 놓고 검토 중이다','④ 방향을 정하고 준비하고 있다','⑤ 구체적인 계획이 있고 실행 중이다'], req:true },
    { k:'q11_1', type:'select', label:'Q11-1. 퇴직 후 희망하는 진로 (1순위)', careers:true, req:true, hint:'14가지 중에서 가장 가까운 것을 골라 주세요. 번호와 유형이 함께 표시됩니다.' },
    { k:'q11_2', type:'select', label:'Q11-2. 퇴직 후 희망하는 진로 (2순위)', careers:true, noneOpt:true, req:true },
    { k:'q11_3', type:'text', label:'Q11-3. ⑭ 기타를 고르셨다면 내용을 적어 주세요.', req:false, rows:2 },
    { k:'q12', type:'radio', label:'Q12. 퇴직 후 소득이 있는 일을 하고 싶은 가장 큰 이유는 무엇입니까?',
      opts:['생활비 마련','노후자금 추가 확보','건강·활력 유지','자아실현·보람','사회적 관계 유지',{ v:'일할 계획 없음', hint:'선택하면 일에 대한 계획(Q13~Q15)은 건너뜁니다' }], req:true },
    { k:'q12x', type:'text', label:'Q12-1. 기타 의견이 있으면 적어 주세요.', req:false, rows:2 }
  ]},
  { id:'work', title:'Ⅱ. 퇴직 후 진로 계획 (2/4)', title2:'일에 대한 계획', help:'일에 대한 계획입니다. Q12에서 \'일할 계획 없음\'을 고르신 경우 이 단계는 나타나지 않습니다.', qs:[
    { k:'q13', type:'radio', label:'Q13. 퇴직 후 일을 한다면 언제까지 하고 싶으십니까?', opts:['만 65세까지','만 70세까지','만 75세까지','건강이 허락하는 한 계속'], req:true },
    { k:'q14', type:'radio', label:'Q14. 희망하는 근무 형태는?', opts:['전일제 (주 5일)','시간제·단축근무','계약직 (일정 기간)','프로젝트·자유 근무','자영업·창업'], other:true, req:true },
    { k:'q15', type:'radio', label:'Q15. 퇴직 후 일을 통해 기대하는 월 소득은?', opts:['100만 원 미만','100만 ~ 200만 원 미만','200만 ~ 300만 원 미만','300만 ~ 400만 원 미만','400만 원 이상','소득보다 보람이 중요'], req:true }
  ]},
  { id:'prep', title:'Ⅱ. 퇴직 후 진로 계획 (3/4)', title2:'준비 현황', help:'지금까지 해 온 준비를 확인합니다.', qs:[
    { k:'q16', type:'checks', label:'Q16. 희망 진로를 위해 지금까지 해 본 준비는? (해당하는 것 모두)',
      opts:['관련 교육·훈련 이수','자격증 취득','이력서·경력기술서 작성','구인 정보 탐색·지원','인적 네트워크를 통한 정보 수집','창업·귀농어촌 현장 답사·체험','전문 상담 (진로·재무 등)','아직 준비한 것 없음'], req:true }
  ]},
  { id:'needs', title:'Ⅱ. 퇴직 후 진로 계획 (4/4)', title2:'걱정과 필요한 지원', help:'걱정과 필요한 지원에 대한 질문입니다.', qs:[
    { k:'q21', type:'checks', label:'Q17. 퇴직 후 가장 걱정되는 것은 무엇입니까? (2개 이내)',
      opts:['소득·생활비','건강','일자리','늘어난 여유 시간','부부·가족 관계','외로움·사회적 고립','자녀 교육·결혼','부모 부양·간병','주거'], other:true, max:2, req:true },
    { k:'q22', type:'checks', label:'Q18. 퇴직 준비를 위해 받고 싶은 교육이나 상담은? (해당하는 것 모두)',
      opts:['진로·경력 설계 상담','재취업 정보·알선','창업 교육','귀농·귀촌·귀어·귀산촌 교육','재무 설계','건강 관리','여가·취미 프로그램','부부·가족 관계 및 소통','디지털 활용 역량','변화 관리·심리 상담'], req:true },
    { k:'q23', type:'radio', label:'Q19. 퇴직 준비 교육에 참여하기 좋은 방식은?', opts:['근무시간 중 집합교육','근무시간 외 집합교육','온라인 교육','1:1 개인 상담','집합교육 + 개인 상담 병행'], req:true }
  ]},
  { id:'importance', title:'Ⅲ. 영역별 중요도', help:'퇴직 후 행복한 삶을 위해 각 영역이 귀하에게 얼마나 중요한지 1~100점으로 표시해 주십시오.', imp:true },
  { id:'d0', dom:0 }, { id:'d1', dom:1 }, { id:'d2', dom:2 }, { id:'d3', dom:3 }, { id:'d4', dom:4 }, { id:'d5', dom:5 },
  { id:'free', title:'Ⅴ. 자유 의견', help:'마지막입니다. 자유롭게 적어 주세요. (선택)', qs:[
    { k:'q25', type:'text', label:'Q21. 퇴직 후 꼭 해보고 싶은 일이나 이루고 싶은 것이 있다면 적어 주십시오.', req:false, rows:3 },
    { k:'q26', type:'text', label:'Q22. 퇴직 준비와 관련해 회사나 교육 기관에 바라는 점이 있다면 적어 주십시오.', req:false, rows:3 }
  ]}
];


/* ============================================================
   채점 · 해석 · 유형 판정
   ============================================================ */

var RR_PROBE = {
  job:'경력기술서 정비와 근무 조건의 우선순위',
  self:'퇴직 후 비전과 학습 계획',
  family:'부모 부양·자녀 지원 범위, 배우자와의 역할 합의',
  health:'검진 결과와 운동·음주 습관',
  leisure:'퇴직 후 시간표와 이어갈 취미',
  money:'소득 공백기 대책과 연도별 현금흐름'
};
var RR_BENEFIT = {
  job:'구직·전직에 드는 시간이 눈에 띄게 줄어듭니다',
  self:'퇴직 후 방향을 잡는 속도가 빨라집니다',
  family:'퇴직 후 새 생활에 적응하는 힘이 됩니다',
  health:'퇴직 후 활동의 폭 자체가 달라집니다',
  leisure:'늘어난 시간이 지루함이 아니라 활력이 됩니다',
  money:'노후 30년의 불안이 크게 줄어듭니다'
};
var RR_STRENGTH_LINE = {
  job:'경력과 네트워크가 살아 있어 일로 이어가기 좋은 조건입니다.',
  self:'자기이해가 탄탄해 변화가 와도 방향을 다시 잡을 힘이 있습니다.',
  family:'관계망이 두터워 퇴직 후에도 고립되지 않습니다.',
  health:'체력이 받쳐 주어 새 활동을 시작하기 좋습니다.',
  leisure:'잘 노는 힘이 있어 늘어난 시간이 두렵지 않습니다.',
  money:'돈의 흐름을 파악하고 있어 계획을 세우기 수월합니다.'
};

/* ---------- 영역별 해석 (점수 구간 · 응답 패턴 · 50대 후반의 의미) ---------- */
var RR_INTERP = {
  job:{
    hi:'일의 방향과 서류·인맥이 함께 서 있어, 퇴직 후 첫 1년이 빠르게 움직일 수 있습니다. 더 갖추기보다 먼저 제안하는 쪽에 서십시오.',
    mid:'방향은 잡혔으나 서류·자격·소개망 중 한두 가지가 비어 있습니다. 정한 방향의 증빙을 3개월 안에 채우는 편이 훨씬 빠릅니다.',
    low:'일을 계속할 뜻은 있으나 시장에 보여 줄 준비가 시작 단계입니다. 정보를 더 모으기보다 서류 한 장과 상담 약속 하나를 먼저 만드십시오.',
    bot:'소득과 하루의 구조를 좌우하는 축인데 손대기 어려워 미뤄 둔 상태입니다. 방향이 서지 않으면 다른 영역도 흩어지므로 여기가 출발점입니다.',
    why:'50대 후반에는 같은 경력도 채용의 문이 좁아지고, 마지막 근무 연도의 인맥이 가장 값진 자산이 됩니다. 그 인맥은 퇴직과 함께 줄어듭니다.'
  },
  self:{
    hi:'자기이해와 학습 습관이 함께 자리 잡아 변화가 와도 방향을 다시 잡을 힘이 있습니다. 배운 것을 올해 실행 결과 하나로 남겨 두십시오.',
    mid:'나를 아는 힘은 있으나 퇴직 후의 모습과 학습 계획으로 옮기는 데서 멈춰 있습니다. 무엇을 위해 배우는지 한 문장으로 정하십시오.',
    low:'강점·가치·비전의 정리가 얕고 최근 1년의 학습도 뜸했습니다. 관심 강좌 하나와 ‘퇴직 5년 뒤 나의 하루’부터 시작하십시오.',
    bot:'이 영역이 비면 여가·관계·건강의 계획도 남의 것을 따라가게 됩니다. 강점 5가지와 가치 3개를 적는 정리부터 하십시오.',
    why:'직함이 사라진 자리에 무엇을 세울지 준비한 사람이, 퇴직 전후의 흔들림을 상실이 아니라 시작으로 바꿉니다.'
  },
  family:{
    hi:'배우자와의 대화, 집안일, 직장 밖 인맥과 지역 활동이 함께 서 있어 고립될 위험이 낮습니다. 관계를 ‘무엇을 함께 하는가’로 다시 묶어 두십시오.',
    mid:'가까운 가족과의 관계는 유지되나 직장 밖 지지자와 정기 모임이 얇습니다. 모임 하나와 털어놓을 사람 두 명을 지금 정해 두십시오.',
    low:'가족과의 대화·집안일·직장 밖 관계 중 여러 곳이 비어 있습니다. 배우자와 하루 시간표를 함께 그리고 지역 활동 하나를 찾아가 보십시오.',
    bot:'관계가 비면 외로움이 건강과 여가까지 끌어내립니다. 넓히기보다 가까운 한 사람과의 대화를 먼저 회복하십시오.',
    why:'직장 인맥은 퇴직 후 1년 안에 절반이 사라집니다. 지금 관계를 직장 밖으로 옮겨 두는 일이 노후의 외로움을 막습니다.'
  },
  health:{
    hi:'검진·운동·수면·마음이 고르게 서 있어 새 활동을 시작할 체력과 회복력이 있습니다. 검진 수치를 기록으로 남겨 두십시오.',
    mid:'건강에 대한 인식과 실제 습관 사이에 간격이 있습니다. 새 운동을 늘리기보다 하는 것을 주 3회·시간 고정으로 만드십시오.',
    low:'검진·운동·수면·정서 중 여러 항목이 관리되지 않고 있습니다. 늘어난 시간이 생활 리듬을 무너뜨리기 전에 수치 3개와 걷기 30분부터 정하십시오.',
    bot:'다른 준비를 해도 그것을 누릴 체력이 없다는 뜻입니다. 계획을 늘리기보다 수면·식사·걷기로 몸의 기본을 되돌리십시오.',
    why:'퇴직 후 10년의 활동량은 50대 후반에 만든 습관이 정합니다. 지금의 검진·운동·수면이 은퇴 후 활동의 폭을 그대로 결정합니다.'
  },
  leisure:{
    hi:'혼자와 함께 즐기는 활동, 시간 계획, 여가 비용까지 갖춰져 늘어난 시간이 활력이 되는 상태입니다. 여가 비용만 생활비 계획과 맞춰 보십시오.',
    mid:'취미는 있으나 퇴직 후 늘어날 시간의 계획과 비용 반영이 약합니다. 1년 이상 이어갈 취미 하나를 정해 첫 모임을 예약하십시오.',
    low:'꾸준한 취미와 퇴직 후 시간 계획이 아직 자리 잡지 않았습니다. 혼자 할 수 있는 활동 3가지를 적고 강좌 하나를 신청해 보십시오.',
    bot:'여가가 비면 퇴직 후의 시간이 곧 고립과 무기력으로 이어집니다. 새로 배우기보다 예전에 즐겼던 일 하나를 다시 꺼내는 것으로 충분합니다.',
    why:'퇴직 후 하루는 8~10시간이 비어 있는 상태로 시작됩니다. 그 시간을 미리 채운 사람만이 여가를 의미 있는 시간으로 씁니다.'
  },
  money:{
    hi:'수입·지출·순자산·연금·공백기 대책이 숫자로 서 있어 노후의 불안이 가장 작습니다. 매년 표를 갱신하고 배우자와 함께 보십시오.',
    mid:'생활비와 연금은 파악했으나 순자산·부채·비상자금 중 일부가 비어 있습니다. 퇴직부터 연금 수령까지의 현금흐름표 한 장이 먼저입니다.',
    low:'수입·지출이나 연금·생활비 같은 핵심 항목의 파악이 부족합니다. 최근 3개월 내역으로 월 지출을 정리하고 연금 예상액을 조회하십시오.',
    bot:'퇴직 후 첫 1~2년이 가장 위험한 상태입니다. 투자·창업·큰 이사는 미루고, 6개월치 생활비 비상자금 목표부터 세우십시오.',
    why:'정년퇴직부터 국민연금 수령까지 5~10년의 소득 공백이 가장 큰 재무 위험입니다. 그 기간을 버틸 현금흐름이 노후 30년의 출발점입니다.'
  }
};
function rrBandOf_(p){ return p >= 80 ? 'hi' : p >= 60 ? 'mid' : p >= 40 ? 'low' : 'bot'; }

/* ---------- 해석 변주(편차형) — 응답이 문항별로 쏠렸을 때 쓰는 두 번째 해석 ---------- */
var RR_INTERP_ALT = {
  job:{
    hi:'문항별로 보면 대부분 높지만 두세 항목이 눈에 띄게 낮습니다. 평균 80점대에 가려진 그 문항이 실제 약점이니, 가장 낮은 항목 하나만 먼저 보완하십시오.',
    mid:'방향은 잡혔으나 문항마다 점수 차가 큽니다. 잘하는 항목과 못하는 항목이 섞여 있다는 뜻이니, 낮은 문항 두 개를 골라 3개월 안에 채우십시오.',
    low:'낮은 문항이 많지만 일부는 이미 서 있습니다. 그 한두 항목을 지렛대 삼아, 가장 낮은 문항부터 상담과 함께 메우십시오.',
    bot:'거의 모든 문항이 낮아 어디서 시작할지 막막한 상태입니다. 방향·서류·인맥을 한꺼번에 다루지 말고, 상담 예약 하나만 이번 주에 잡으십시오.'
  },
  self:{
    hi:'배움과 자기이해가 고루 높지만, 특정 문항은 아직 낮습니다. 그 문항이 퇴직 후 흔들릴 지점이니 하나만 골라 보완하십시오.',
    mid:'나를 아는 편이나 문항별 차이가 큽니다. 강점은 살아 있고 계획·실행 쪽이 비어 있다는 뜻이니, 학습 계획 한 줄을 먼저 적으십시오.',
    low:'정리의 깊이가 문항마다 다릅니다. 잘 답한 항목을 바탕으로 비전과 학습 계획 두 문항만 집중해서 채우십시오.',
    bot:'문항 대부분이 낮아 스스로를 정리할 시간이 없었던 상태입니다. 강점 5가지 적기처럼 30분이면 되는 일부터 시작하십시오.'
  },
  family:{
    hi:'관계가 전반적으로 좋으나 일부 문항은 낮습니다. 그 부분은 퇴직 후 대화가 줄어들 때 먼저 드러나니, 퇴직 전에 손봐 두십시오.',
    mid:'가까운 관계는 높고 직장 밖의 관계는 낮게 나왔습니다. 퇴직과 함께 줄어들 쪽이 낮은 문항이니, 모임 하나를 지금 정하십시오.',
    low:'문항별 편차가 큽니다. 집안일처럼 바로 할 수 있는 일부터 맡고, 대화와 모임은 요일과 시간을 정해 반복하십시오.',
    bot:'관계 문항이 전반적으로 낮습니다. 넓히기보다 가장 가까운 한 사람과의 대화부터 회복하십시오.'
  },
  health:{
    hi:'전반적으로 좋으나 한두 문항이 낮습니다. 그 항목은 몇 년 뒤 만성질환으로 드러나기 쉬우니, 올해 검진에서 확인하십시오.',
    mid:'하고 있는 것과 안 하는 것의 차이가 큽니다. 새 운동을 늘리지 말고, 비어 있는 항목 하나를 주 3회로 고정하십시오.',
    low:'관리되는 항목과 방치된 항목이 섞여 있습니다. 낮은 문항 두 개(예: 수면·검진)만 골라 이번 달에 시작하십시오.',
    bot:'대부분의 문항이 낮습니다. 계획을 늘리지 말고 걷기 30분과 검진 예약 두 가지부터 하십시오.'
  },
  leisure:{
    hi:'여가가 전반적으로 서 있으나 일부 문항이 낮습니다. 특히 비용·시간 계획 쪽이 낮다면 그 부분만 맞춰 보십시오.',
    mid:'취미는 있으나 계획·비용 문항이 낮습니다. 지금 하는 활동을 평일로 옮겨 보고, 그때 드러나는 빈틈을 채우십시오.',
    low:'문항 편차가 큽니다. 이미 즐기는 활동 하나를 정해 요일과 시간을 고정하는 것부터 시작하십시오.',
    bot:'여가 문항이 전반적으로 낮습니다. 새로 배우기보다 예전에 즐겼던 일 하나를 다시 꺼내십시오.'
  },
  money:{
    hi:'큰 항목은 서 있으나 일부 문항이 낮습니다. 비상자금·부채처럼 낮게 나온 항목만 따로 확인해 보십시오.',
    mid:'생활비·연금은 파악했고 순자산·공백기 쪽이 낮습니다. 그 두 항목만 숫자로 채우면 다른 결정의 기준이 생깁니다.',
    low:'핵심 항목의 파악이 고르지 않습니다. 월 지출 정리와 국민연금 예상액 조회 두 가지만 이번 달에 하십시오.',
    bot:'대부분의 문항이 낮아 지금 큰 결정을 내리기 어려운 상태입니다. 투자·창업은 미루고, 6개월치 생활비 목표부터 세우십시오.'
  }
};
/* 영역별 한 줄 근거 · 점검 대상 */
var RR_WHY_SHORT = { job:'인맥은 퇴직과 함께 줄어듭니다.', self:'직함이 사라진 자리에 설 것이 필요합니다.',
                  family:'직장 인맥은 1년 안에 절반으로 줄어듭니다.', health:'퇴직 후 활동량은 지금 만든 습관이 정합니다.',
                  leisure:'퇴직 후 하루는 8~10시간이 비어 있습니다.', money:'연금까지 5~10년의 소득 공백이 가장 위험합니다.' };
var RR_CHK = { job:['이력서와 인맥을','이력서와 인맥부터'], self:['학습 계획을','학습 계획부터'],
            family:['가족과의 대화를','가족과의 대화부터'], health:['검진과 운동을','검진과 운동부터'],
            leisure:['취미와 시간표를','취미와 시간표부터'], money:['현금흐름표를','현금흐름표부터'] };
function rrSpreadOf_(c){ var s = c.scores || []; return s.length ? Math.max.apply(null, s) - Math.min.apply(null, s) : 0; }
function rrImpSentence_(c){
  if(c.quad === 'A') return '중요도 ' + c.imp + '점인데 준비도 ' + c.pct + '점 — 순서상 여기가 먼저입니다.';
  if(c.quad === 'B') return '중요도 ' + c.imp + '점·준비도 ' + c.pct + '점 — 이미 60점을 넘겨 갖춘 편입니다.';
  if(c.quad === 'C') return '중요도는 ' + c.imp + '점으로 낮지만 준비도도 ' + c.pct + '점 — 퇴직 뒤에 먼저 부딪힐 지점입니다.';
  return '중요도 ' + c.imp + '점·준비도 ' + c.pct + '점 — 지금은 급히 손댈 자리는 아닙니다.';
}
function rrTimeSentence_(c, period){
  if(!period) return '';
  var chk = RR_CHK[c.key] || ['이 영역을','이 영역부터'];
  var keep = (c.quad === 'B' || c.quad === 'D');
  var span, when;
  if(period.indexOf('1년 이내') === 0){ span = '1년이 채 남지 않았으니,'; when = keep ? '이번 달에' : '이번 달 안에'; }
  else if(period.indexOf('1년 초과') === 0){ span = '1~2년이니,'; when = '올해 안에'; }
  else if(period.indexOf('2년 초과') === 0){ span = '2~3년이니,'; when = keep ? '내년에' : '6개월 안에'; }
  else if(period.indexOf('3년 초과') === 0){ span = '3~5년이니,'; when = keep ? '내년에' : '올해 계획을 세워'; }
  else { span = '5년이 넘으니,'; when = keep ? '몇 해에 걸쳐' : '서두르지 말고'; }
  return '퇴직까지 ' + span + ' ' + when + ' ' + chk[0] + ' ' + (keep ? '한 번 점검하면 됩니다.' : '챙기십시오.');
}
function rrWhyLine_(c, period){
  return (RR_WHY_SHORT[c.key] || '') + ' ' + rrImpSentence_(c) + ' ' + rrTimeSentence_(c, period);
}

function rrLevelOf_(p){ return p >= 80 ? '잘 준비됨' : p >= 60 ? '보통' : p >= 40 ? '보완 필요' : '우선 관리'; }
function rrTypeOf_(overall, gap, topName, botName){
  if(overall >= 80) return gap >= 20 ? topName + ' 강점형' : '균형 완성형';
  if(overall >= 60) return gap >= 20 ? topName + ' 중심 준비형' : '균형 준비형';
  if(overall >= 40) return gap >= 20 ? botName + ' 보완 집중형' : '기반 다지기형';
  return gap >= 20 ? botName + ' 우선 관리형' : '전반 보완형';
}
function rrLastHangul_(s){
  for(var i = s.length - 1; i >= 0; i--){
    var c = s.charCodeAt(i);
    if(c >= 0xAC00 && c <= 0xD7A3) return c;
    if(/[0-9A-Za-z]/.test(s.charAt(i))) return null;
  }
  return null;
}
function rrJosa_(s, withC, withoutC){
  var c = rrLastHangul_(s);
  if(c == null) return s + withoutC;
  return s + (((c - 0xAC00) % 28 !== 0) ? withC : withoutC);
}
function rrGroupScores_(list){
  var order = [], map = {};
  list.forEach(function(x){
    if(!(x.pct in map)){ map[x.pct] = []; order.push(x.pct); }
    map[x.pct].push(x.name);
  });
  return order.map(function(p){ return map[p].join('·') + '(' + p + '점)'; }).join(', ');
}
function rrRefOf_(it){ return it.short + '(문항 ' + it.no + ')'; }

function rrCompute_(a){
  var domains = RR_DOMAINS.map(function(d, di){
    var scores = [], sum = 0;
    for(var i = 0; i < 8; i++){ var v = (a.diag || [])[di * 8 + i] || 0; scores.push(v); sum += v; }
    /* 영역 점수: 8문항 × 1~5점을 0~100으로 환산하되, 핵심 3문항은 ×1.5 가중 */
    var w = rrWeightSum_(d.key, scores);
    var pct1 = Math.round(((w.sum - w.min) / (w.max - w.min) * 100) * 10) / 10;
    var imp = (a.q24 || [])[di];
    imp = (imp == null || imp === '') ? 50 : Math.max(1, Math.min(100, Math.round(Number(imp))));
    return { di:di, key:d.key, name:d.name, slogan:d.slogan, scores:scores, sum:sum, wSum:w.sum, wMax:w.max, pct1:pct1,
             pct:Math.round(pct1), imp:imp, level:rrLevelOf_(pct1), ready:pct1 >= 60, impHigh:imp >= RR_IMP_HIGH };
  });
  domains.forEach(function(d){ d.quad = d.impHigh ? (d.ready ? 'B' : 'A') : (d.ready ? 'D' : 'C'); });
  var overall1 = domains.reduce(function(s, d){ return s + d.pct1; }, 0) / 6;
  var overall = Math.round(overall1);
  var sorted = domains.slice().sort(function(x, y){ return y.pct1 - x.pct1 || x.di - y.di; });
  var gap = Math.round(sorted[0].pct1 - sorted[5].pct1);
  var type = rrTypeOf_(overall, gap, sorted[0].name, sorted[5].name);
  function S(no){ return (a.diag || [])[no - 1] || 0; }
  function D(key){ return domains.filter(function(d){ return d.key === key; })[0]; }
  var sel = domains.filter(function(d){ return d.key === a.q24_1; })[0] || null;
  var c1 = a.q11_1 || '', c2 = a.q11_2 || '';
  var q21 = a.q21 || [], q22 = a.q22 || [], q16 = a.q16 || [], q8 = a.q8 || [];
  var q10n = a.q10 ? (a.q10.match(/[①-⑤]/) || [''])[0] : '';
  var q10num = ['①','②','③','④','⑤'].indexOf(q10n) + 1;
  var q10short = a.q10 ? a.q10.replace(/^[①-⑤]\s*/, '') : '응답 없음';
  var job = D('job'), money = D('money'), health = D('health'), leisure = D('leisure');

  /* ── 한눈에 보기 ── */
  var allReady = domains.every(function(d){ return d.pct1 >= 60; });
  /* 최저·최고가 같은 점수로 여럿이면 한 영역만 짚지 않는다 */
  var botTie = domains.filter(function(d){ return d.pct1 === sorted[5].pct1; }).sort(function(x, y){ return x.di - y.di; });
  var botPhrase = botTie.length === domains.length
    ? '여섯 영역이 모두 ' + sorted[5].pct + '점입니다.'
    : (botTie.length > 1
      ? botTie.map(function(d){ return rrEsc_(d.name) + '(' + d.pct + '점)'; }).join('·') + '이 함께 가장 낮습니다.'
      : rrEsc_(sorted[5].name) + '(' + sorted[5].pct + '점)이 가장 낮습니다.');
  var s1 = allReady
    ? '6개 영역이 모두 60점 이상으로 고르게 준비된 <b>' + rrEsc_(type) + '</b>입니다.'
    : '6개 영역 평균 ' + overall + '점(' + rrLevelOf_(overall) + ' 구간)으로 <b>' + rrEsc_(type) + '</b>이며, ' + botPhrase;
  if(sorted[0].pct1 > sorted[5].pct1) s1 += ' 특히 <b>' + rrEsc_(sorted[0].name) + '(' + sorted[0].pct + '점)</b>, <b>' + rrEsc_(sorted[1].name) + '(' + sorted[1].pct + '점)</b>이 강점입니다.';

  var midList = domains.filter(function(d){ return d.pct1 >= 60 && d.pct1 < 80; }).sort(function(x, y){ return y.pct1 - x.pct1; });
  var lowList = domains.filter(function(d){ return d.pct1 < 60; }).sort(function(x, y){ return x.pct1 - y.pct1; });
  var lowCnt = 0, threeCnt = 0;
  domains.forEach(function(d){ d.scores.forEach(function(s){ if(s <= 2) lowCnt++; if(s === 3) threeCnt++; }); });
  var s2 = '';
  if(midList.length) s2 += "'보통'(60~79점) 구간에는 " + rrGroupScores_(midList) + '이 있습니다. ';
  if(lowList.length) s2 += '60점 미만인 영역은 ' + rrGroupScores_(lowList) + '입니다. ';
  if(!s2) s2 = '모든 영역이 80점 이상입니다. ';
  s2 += (lowCnt ? lowCnt + '개 문항이 1~2점, ' : '1~2점 응답은 없고, ') + threeCnt + '개 문항이 3점입니다. ';
  s2 += (lowCnt ? '낮은 문항부터 하나씩 실행으로 옮기면 전체 점수가 빠르게 올라갑니다.' : '3점 문항 몇 개만 다듬으면 한 단계 올라갈 수 있습니다.');

  /* ── 진로 점검 포인트 ── */
  var points = [];
  var partTime = ['시간제·단축근무','프로젝트·자유 근무','계약직 (일정 기간)'].indexOf(a.q14) >= 0;
  var bigIncome = ['300만 ~ 400만 원 미만','400만 원 이상'].indexOf(a.q15) >= 0;
  var prepList = q16.filter(function(x){ return x !== '아직 준비한 것 없음'; });

  if(partTime && bigIncome){
    points.push({ title:'근무 형태와 기대 소득', body:(a.q14 || '') + '을 원하시면서 월 ' + (a.q15 || '') + '을 기대하고 계십니다. 두 조건을 함께 충족하는 일자리가 실제로 있는지 확인하고, 둘 중 무엇을 우선할지 정해 두면 구직 기간을 줄일 수 있습니다. (문항 7 \'낮은 조건 수용\'은 ' + S(7) + '점으로 ' + (S(7) >= 4 ? '유연성은 있는 편입니다' : '조건을 낮출 준비는 아직 더 필요합니다') + '.)' });
  }
  if((RR_WORK_CODES.indexOf(c1) >= 0 || RR_WORK_CODES.indexOf(c2) >= 0) && (RR_RURAL_CODES.indexOf(c1) >= 0 || RR_RURAL_CODES.indexOf(c2) >= 0)){
    points.push({ title:'재취업과 귀촌의 순서', body:'1순위는 ' + rrCareerLabel_(c1) + ', 2순위는 ' + rrCareerLabel_(c2) + '입니다. 근무지와 거주지가 맞는지, \'재취업 몇 년 후 귀촌\'인지 \'귀촌 지역에서 일자리를 찾기\'인지 순서를 정해 보세요.' });
  }
  if((a.q10 && (a.q10.indexOf('①') === 0 || a.q10.indexOf('②') === 0)) || c1 === '⑬'){
    points.push({ title:'진로 탐색이 먼저', body:'진로가 \'' + q10short + '\' 단계입니다. 이럴 때는 결론을 서두르기보다 중장년내일센터 생애경력설계 상담으로 3~5개의 대안을 좁히는 것이 효율적입니다. 지금 직업/일 점수는 ' + job.pct + '점입니다.' });
  }
  if(a.q12 === '일할 계획 없음'){
    points.push({ title:'일 없이 사는 설계', body:'소득이 있는 일은 하지 않겠다고 답하셨습니다. 그러면 생활비의 원천과 하루 시간 구조가 두 축이 됩니다. 문항 39(여가 비용), 44(퇴직 후 생활비), 45(소득 공백기)를 우선 확인하고 여가·자기계발·관계 영역의 계획을 함께 세워 보세요.' });
  }
  if(['1년 이내','1년 초과 ~ 2년 이내','2년 초과 ~ 3년 이내'].indexOf(a.q3) >= 0 && S(45) > 0 && S(45) <= 3){
    points.push({ title:'소득 공백기 대책', body:'퇴직까지 ' + a.q3 + ' 남았는데 소득 공백기 대책(문항 45)이 ' + S(45) + '점입니다. 퇴직부터 국민연금 수령까지 연도별 현금흐름표를 지금 만들어 두면 필요한 준비 금액이 숫자로 드러납니다.' });
  }
  if(q8.indexOf('본인 또는 배우자의 부모') >= 0){
    points.push({ title:'부모 부양·간병 리스크', body:'부모 부양을 하고 계십니다. 간병은 시작 시기와 기간을 예측하기 어려워 퇴직 후 계획을 흔드는 대표적 변수입니다. 문항 20(역할 합의), 47(비상자금)을 가족과 함께 점검해 두세요.' });
  }
  if((a.q6 || '').indexOf('기혼') === 0 && a.q7 === '아니오'){
    points.push({ title:'부부 재무 대화', body:'배우자가 현재 소득활동을 하지 않고 있어, 퇴직 후에는 두 사람의 생활비를 한 사람의 연금·자산으로 감당하는 구조가 됩니다. 국민연금 수령 시기와 생활비 분담을 미리 맞춰 두세요.' });
  }
  if(['③','④'].indexOf(c1) >= 0 && money.pct < 60){
    points.push({ title:'창업·독립의 자금 계획', body:'1순위가 ' + rrCareerLabel_(c1) + '인데 자산관리가 ' + money.pct + '점입니다. 초기 투자비와 손익분기까지 버틸 생활비(최소 12개월)를 먼저 숫자로 정해 두세요.' });
  }
  if(c1 === '⑫'){
    points.push({ title:'생활비와 소득 공백기', body:'여가·휴식 중심의 진로를 골랐습니다. 소득이 없어지는 구조이므로 문항 39(여가 비용), 44(퇴직 후 생활비), 45(소득 공백기 대책)로 생활비와 공백기 대비를 먼저 확인하세요.' });
  }
  if(a.q12 === '생활비 마련' && money.pct < 60){
    points.push({ title:'재무 설계 우선', body:'일을 하는 가장 큰 이유가 \'생활비 마련\'인데 자산관리가 ' + money.pct + '점입니다. 어떤 일을 할지보다 한 달에 얼마가 필요한지부터 확정하는 편이 빠릅니다.' });
  }
  if(health.pct < 60 && q21.indexOf('건강') >= 0){
    points.push({ title:'건강이 먼저', body:'건강을 걱정하면서 건강 영역이 ' + health.pct + '점입니다. 운동·검진처럼 혼자 시작할 수 있는 항목부터 3개월 계획으로 잡아 보세요.' });
  }
  if(leisure.pct < 60 && q21.indexOf('늘어난 여유 시간') >= 0){
    points.push({ title:'늘어난 시간의 설계', body:'늘어난 여유 시간을 걱정하시면서 여가가 ' + leisure.pct + '점입니다. 퇴직 후 일주일 시간표를 먼저 그려 보세요.' });
  }
  if(q22.indexOf('부부·가족 관계 및 소통') >= 0 && (a.q6 || '').indexOf('기혼') === 0){
    points.push({ title:'부부 관계의 재설계', body:'부부·가족 관계 및 소통 교육을 희망하셨습니다. 퇴직 후 함께 있는 시간이 늘어나는 만큼 역할분담과 각자의 시간을 미리 합의해 두는 것이 좋습니다.' });
  }
  var positives = [];
  if(prepList.length >= 5){
    positives.push({ good:true, title:'강점: 높은 실행력', body:'진로 준비 활동 ' + prepList.length + '가지를 이미 해 보셨습니다' + (prepList.length === 7 ? '(7가지 모두)' : '') + '. ' + (S(8) >= 4 ? '일자리 정보를 얻을 네트워크(문항 8)도 ' + S(8) + '점으로 탄탄합니다. ' : '') + (RR_WORK_CODES.indexOf(c1) >= 0 ? '같은 분야 재취업에 유리한 조건입니다.' : '이 실행력을 다른 영역에도 옮겨 보세요.') });
  }
  if(health.pct >= 80 && leisure.pct >= 70){
    positives.push({ good:true, title:'강점: 체력과 여가 기반', body:'건강 ' + health.pct + '점, 여가 ' + leisure.pct + '점으로 퇴직 후 활동을 받쳐 줄 기반이 있습니다. 이 기반 위에 무엇을 채울지가 다음 과제입니다.' });
  }
  var chosen = points.slice(0, 4).concat(positives.slice(0, 1));
  if(!chosen.length) chosen = positives.slice(0, 2);

  var s3 = '진로는 5단계 중 ' + q10num + '단계(' + q10short + ')이고, 준비 활동을 ' + prepList.length + '가지 해 보셨습니다. ';
  if(chosen.length) s3 += '다음 과제는 ' + chosen.slice(0, 2).map(function(p){ return p.title.replace('강점: ', ''); }).join(', ') + '입니다.';
  var summary = [s1, s2, s3];

  /* ── 강점 · 다듬을 영역 ── */
  var strengthDomains = domains.filter(function(d){ return d.pct1 >= 80; }).sort(function(x, y){ return y.pct1 - x.pct1; });
  if(!strengthDomains.length) strengthDomains = sorted.slice(0, 2);
  var polishDomains = domains.filter(function(d){ return d.pct1 < 80; }).sort(function(x, y){ return x.pct1 - y.pct1; });
  var polishWords = [];
  polishDomains.slice(0, 3).forEach(function(d){
    var its = RR_ITEMS.filter(function(x){ return x.dom === d.di; }).map(function(x){ return { no:x.no, short:x.short, s:d.scores[x.idx] }; });
    var low = its.slice().sort(function(x, y){ return x.s - y.s || x.no - y.no; })[0];
    if(low) polishWords.push(low.short);
  });
  var strengthText = strengthDomains.slice(0, 2).map(function(d){ return RR_STRENGTH_LINE[d.key]; }).join(' ');
  var polishText = polishWords.length ? polishWords.slice(0, 3).join(', ') + ' 등이 공통 과제입니다.' : '특별히 낮은 항목이 없습니다. 지금 수준을 유지하며 균형을 점검해 보세요.';

  /* ── 우선 준비 영역 코멘트 ── */
  var selText = '';
  if(!sel){
    selText = '우선순위 영역을 고르지 않았습니다. 상담에서 아래 \'다듬을 영역\'의 첫 항목부터 정해 보세요.';
  } else if(sel.key === sorted[0].key){
    selText = '점수가 가장 높은 영역을 우선순위로 꼽으셨습니다. 이미 잘하고 있는 영역에서 무엇을 더 원하시는지(' + RR_PROBE[sel.key] + ')를 상담에서 함께 구체화하면 좋겠습니다.';
  } else if(sel.key === sorted[5].key && sorted[5].pct1 < sorted[4].pct1){
    selText = '가장 낮은 영역을 정확히 짚으셨습니다. 이 영역은 ' + sel.pct + '점으로, 아래 상세 피드백의 실천 제안 2가지를 3개월 안에 해 보시길 권합니다.';
  } else {
    selText = sel.name + ' ' + sel.pct + '점을 우선순위로 꼽으셨습니다. ' + RR_PROBE[sel.key] + '를 중심으로 첫 3개월 계획을 세워 보세요.';
  }

  /* ── 매트릭스 코멘트 ── */
  var Aq = domains.filter(function(d){ return d.quad === 'A'; });
  var Bq = domains.filter(function(d){ return d.quad === 'B'; });
  var Cq = domains.filter(function(d){ return d.quad === 'C'; });
  var mparts = [];
  if(Aq.length){
    mparts.push('<b>우선 개선(A)</b> ' + Aq.slice(0, 3).map(function(d){ return d.name + '(중요도 ' + d.imp + '/100, 준비도 ' + d.pct + ')'; }).join(', ') + (Aq.length > 3 ? ' 외 ' + (Aq.length - 3) + '개' : '') + ' — 중요도에 비해 준비도가 60점 미만입니다. ' + RR_PROBE[Aq[0].key] + '부터 시작하세요.');
  } else {
    mparts.push('우선 개선(A)에 해당하는 영역이 없습니다.');
    if(Bq.length){
      var bmax = Math.max.apply(null, Bq.map(function(d){ return d.pct1; }));
      var bmin = Math.min.apply(null, Bq.map(function(d){ return d.pct1; }));
      if(bmin < bmax){
        var bTop = Bq.filter(function(d){ return d.pct1 === bmin; });
        mparts.push('다만 B 영역 중 ' + bTop.slice(0, 3).map(function(d){ return d.name + '(중요도 ' + d.imp + '/100, 준비도 ' + d.pct + ')'; }).join(', ') + ' — 중요도에 비해 준비도가 중간 수준이라 먼저 손볼 만합니다.');
      }
    }
  }
  if(Cq.length){
    mparts.push('<b>인식 전환(C)</b> ' + Cq.map(function(d){ return d.name; }).join(', ') + ' — 중요도는 낮게 보셨지만 준비도도 낮아, 나중에 부딪힐 지점입니다.');
    if(Cq.some(function(d){ return d.key === 'leisure'; }) && a.q25 && String(a.q25).trim()){
      mparts.push('여가는 중요도를 ' + leisure.imp + '점으로 답하셨지만 Q21에 퇴직 후 하고 싶은 일로 \'' + rrEsc_(String(a.q25).trim()) + '\'를 적으셨습니다. 그 모습을 구체적인 활동 목록으로 바꾸면 여가가 강점이 될 수 있습니다.');
    }
  }
  var matrixText = mparts.join(' ');

  /* ── 영역별 상세 피드백 ── */
  var cards = domains.map(function(d){
    var its = RR_ITEMS.filter(function(x){ return x.dom === d.di; }).map(function(x){ return { no:x.no, short:x.short, tip:x.tip, link:x.link, s:d.scores[x.idx] }; });
    var five = its.filter(function(x){ return x.s === 5; });
    var four = its.filter(function(x){ return x.s === 4; });
    var asc = its.slice().sort(function(x, y){ return x.s - y.s || x.no - y.no; });
    var minS = asc[0].s;
    var maxS = asc[asc.length - 1].s;
    var lows = its.filter(function(x){ return x.s === minS; }).slice(0, 3);
    var good = '';
    if(five.length){
      good = '5점 문항 ' + five.length + '개(' + five.slice(0, 3).map(function(x){ return x.short; }).join('·') + (five.length > 3 ? ' 등' : '') + ')' + (four.length ? ' · 4점 ' + four.length + '개' : '') + '.';
    } else if(four.length){
      good = '4점 문항 ' + four.length + '개(' + four.slice(0, 3).map(function(x){ return x.short; }).join('·') + (four.length > 3 ? ' 등' : '') + ').';
    } else {
      good = '4점 이상 문항이 아직 없습니다.';
    }
    var watch = '';
    if(minS === maxS && minS === 4){
      watch = '4점 미만 문항이 없습니다. 지금 수준을 유지하며 균형을 보십시오.';
    } else if(minS === maxS && minS >= 5){
      watch = '8문항 모두 5점입니다. 강점으로 활용하십시오.';
    } else if(minS === maxS){
      watch = '8문항이 모두 ' + minS + '점으로 같습니다. 한 문항이 아니라 영역 전체를 한 단계 올리는 것이 과제입니다.';
    } else if(minS <= 3){
      watch = '가장 낮은 ' + minS + '점 · ' + lows.map(function(x){ return x.short + '(' + x.no + ')'; }).join(', ') + '.';
    } else if(minS === 4){
      watch = '4점 미만 문항이 없습니다. 지금 수준을 유지하며 균형을 보십시오.';
    } else {
      watch = '8문항 모두 5점입니다. 강점으로 활용하십시오.';
    }
    if(d.key === 'money' && q21.indexOf('소득·생활비') >= 0) watch += (q21[0] === '소득·생활비' ? ' 퇴직 후 걱정 1순위가 \'소득·생활비\'입니다.' : ' 퇴직 후 걱정으로 \'소득·생활비\'를 고르셨습니다.');
    if(d.key === 'health' && q21.indexOf('건강') >= 0) watch += ' 퇴직 후 걱정으로 \'건강\'을, 받고 싶은 지원으로 ' + (q22.indexOf('건강 관리') >= 0 ? '\'건강 관리\'를 고르셨습니다.' : '건강 관련 지원은 고르지 않으셨습니다.');
    if(d.key === 'job' && q21.indexOf('일자리') >= 0) watch += ' 퇴직 후 걱정으로 \'일자리\'를 골랐습니다.';
    if(d.key === 'family' && q21.indexOf('부부·가족 관계') >= 0) watch += ' 퇴직 후 걱정으로 \'부부·가족 관계\'를 골랐습니다.';
    if(d.key === 'leisure' && q21.indexOf('늘어난 여유 시간') >= 0) watch += ' 퇴직 후 걱정으로 \'늘어난 여유 시간\'을 골랐습니다.';
    if(d.key === 'self' && q22.indexOf('변화 관리·심리 상담') >= 0) watch += ' 변화 관리·심리 상담을 희망하셨으므로 이 영역을 상담 주제로 삼기 좋습니다.';
    if(sel && sel.key === d.key && d.pct1 >= 60 && minS >= 4){
      watch += ' 이 영역을 가장 먼저 준비하고 싶다고 하셨으므로, 더 채우고 싶은 부분이 무엇인지 상담에서 확인합니다.';
    }
    var tips = asc.slice(0, 1).map(function(x){ return x.tip; }).filter(Boolean);
    var linkItem = asc.filter(function(x){ return x.link; })[0];
    var org = linkItem ? linkItem.link : RR_DOMAINS[d.di].org;
    return { di:d.di, key:d.key, name:d.name, slogan:d.slogan, pct:d.pct, level:d.level, imp:d.imp, scores:d.scores,
             good:good, watch:watch, tips:tips, org:org, band:rrBandOf_(d.pct1), quad:d.quad,
             rank:(d.di === sorted[0].di ? 'top' : (d.di === sorted[5].di ? 'bottom' : '')),
             isSel:!!(sel && sel.key === d.key) };
  });

  /* ── 진로 프로필 ── */
  var rows = [];
  rows.push(['진로 구체화 수준 (Q10)', a.q10 || '—']);
  rows.push(['희망 진로 (Q11)', '<span class="chip b">1순위</span>' + rrEsc_(rrCareerLabel_(c1)) + ' &nbsp; <span class="chip y">2순위</span>' + rrEsc_(c2 === '없음' ? '없음' : rrCareerLabel_(c2))]);
  rows.push(['일하려는 이유 (Q12)', a.q12 || '—']);
  if(a.q12 === '일할 계획 없음'){
    rows.push(['일 기간·형태·기대 소득 (Q13~Q15)', '일할 계획 없음으로 응답해 해당 문항은 건너뛰었습니다.']);
  } else {
    rows.push(['일 기간·형태·소득 (Q13~Q15)', [(a.q13 || '—'), (a.q14 || '—'), (a.q15 || '—')].join(' · ')]);
  }
  var prepTxt = prepList.length ? prepList.join(', ') + (prepList.length >= 6 ? ' <b>(' + prepList.length + '가지)</b>' : '') : '아직 준비한 것 없음';
  rows.push(['해 본 준비 (Q16)', prepTxt]);
  rows.push(['걱정 (Q17) · 받고 싶은 지원 (Q18·Q19)',
    '걱정: ' + (q21.join(', ') || '—') + '<br>지원: ' + (q22.join(', ') || '—') + ' · 방식: ' + (a.q23 || '—')]);

  /* ── 추천 지원 ── */
  var method = (a.q23 || '').indexOf('1:1') >= 0 ? '1:1 개인 상담' : (a.q23 || '').indexOf('온라인') >= 0 ? '온라인 교육' : (a.q23 || '').indexOf('집합') >= 0 ? '집합교육' : (a.q23 || '—');
  var recMap = {
    '진로·경력 설계 상담': function(){ return '희망하신 지원 · 경력기술서 정비, 근무 형태와 기대 소득 조정, 진로 구체화 ' + q10num + '단계'; },
    '재취업 정보·알선': function(){ return '1순위 ' + rrCareerLabel_(c1) + ' · 일자리 네트워크(문항 8) ' + S(8) + '점, 지원제도 파악(문항 5) ' + S(5) + '점'; },
    '창업 교육': function(){ return '창업·독립 준비 · 자산관리 ' + money.pct + '점, 소득 공백기 대책(문항 45) ' + S(45) + '점'; },
    '귀농·귀촌·귀어·귀산촌 교육': function(){ return '희망하신 지원 · 진로 1순위 ' + rrCareerLabel_(c1) + ' · 귀농귀촌종합센터 등 관련 기관과 교육 과정 안내'; },
    '재무 설계': function(){ return '걱정 1순위 \'' + (q21[0] || '—') + '\' · 소득 공백기 대책(문항 45) ' + S(45) + '점, 순자산 파악(문항 42) ' + S(42) + '점'; },
    '건강 관리': function(){ return '걱정: ' + (q21.join(', ') || '—') + ' · 흡연·음주(문항 30) ' + S(30) + '점, 운동(문항 27) ' + S(27) + '점'; },
    '여가·취미 프로그램': function(){ return '여가 ' + leisure.pct + '점 · 꾸준한 취미(문항 33) ' + S(33) + '점, 퇴직 후 시간 계획(문항 37) ' + S(37) + '점'; },
    '부부·가족 관계 및 소통': function(){ return '배우자와 퇴직 후 대화(문항 17) ' + S(17) + '점 · 부양 역할 합의(문항 20) ' + S(20) + '점'; },
    '디지털 활용 역량': function(){ return '디지털 활용(문항 14) ' + S(14) + '점'; },
    '변화 관리·심리 상담': function(){ return '변화 적응(문항 15) ' + S(15) + '점, 정체성·자존감(문항 16) ' + S(16) + '점'; }
  };
  var recs = [];
  q22.slice(0, 3).forEach(function(x){
    recs.push({ title:x, reason:recMap[x] ? recMap[x]() : x, method:method });
  });
  if(!recs.length){
    polishDomains.slice(0, 2).forEach(function(d){
      var title = d.key === 'money' ? '재무 설계 상담' : d.key === 'job' ? '진로·경력 설계 상담' : d.key === 'health' ? '건강 관리' : d.key === 'leisure' ? '여가·취미 프로그램' : d.key === 'family' ? '부부·가족 관계 및 소통' : '변화 관리·심리 상담';
      recs.push({ title:title, reason:d.name + ' ' + d.pct + '점 · ' + RR_PROBE[d.key], method:method });
    });
  }

  var out = {
    date: rrToday_(), overall:overall, type:type, gap:gap, domains:domains, summary:summary,
    strengthText:strengthText, polishText:polishText, selText:selText, selName:sel ? sel.name : '',
    matrixText:matrixText, cards:cards, profileRows:rows, points:chosen, recs:recs,
    q10nice:q10short, q10num:q10num, prepCount:prepList.length, c1:rrCareerLabel_(c1), c2:rrCareerLabel_(c2),
    name:(a.name || '').trim(), org:(a.org || '').trim(), email:(a.email || '').trim(), phone:(a.phone || '').trim(), age:a.q1, gender:a.q2, retire:a.q3,
    tenure:a.q4 || '—', career:a.q5 || '—', marital:a.q6 || '—', spouseWork:a.q7 || '—',
    depend:(q8.length ? q8.join(', ') : '—'), housing:a.q9 || '—'
  };

  /* ── v17: 웹앱이 그대로 그릴 수 있도록 해석 문구·문항 키워드를 결과에 붙인다 ── */
  out.overallLevel = rrLevelOf_(overall);
  out.domains.forEach(function(d){ d.slogan = (RR_DOMAINS[d.di] || {}).slogan || ''; });
  out.cards.forEach(function(c){
    var alt = RR_INTERP_ALT[c.key] || {};
    var base = RR_INTERP[c.key] || {};
    c.interp = (rrSpreadOf_(c) >= 3 && alt[c.band]) ? alt[c.band] : (base[c.band] || '');
    c.why = rrWhyLine_(c, a.q3 || '');
    c.impBand = rrImpBand_(c.imp);
    c.items = RR_ITEMS.filter(function(x){ return x.dom === c.di; }).map(function(x){
      return { no:x.no, kw:RR_ITEM_KW[x.no] || x.short, text:x.text, s:c.scores[x.idx] || 0 };
    });
  });
  return out;
}



/* ============================================================
   v17 · 설문 문항 배포용 (인증 통과자에게만)
   채점 가중치·해석·유형 판정은 담지 않는다.
   ============================================================ */
function rrSurvey_() {
  return {
    version: 'v17',
    steps: RR_STEPS,
    careers: RR_CAREERS,
    domains: RR_DOMAINS.map(function (d, di) {
      return {
        di: di, key: d.key, name: d.name, slogan: d.slogan,
        items: d.items.map(function (it, ii) { return { no: di * 8 + ii + 1, text: it[0], short: it[1] }; })
      };
    })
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
    else if (action === 'invite') out = apiInvite_(d);
    else if (action === 'issue') out = apiIssue_(d);
    else if (action === 'dash') out = apiDash_(d);
    else if (action === 'issueSelf') out = apiIssueSelf_(d);
    else if (action === 'admin_list') out = apiAdminList_(d);
    else if (action === 'admin_create') out = apiAdminCreate_(d);
    else if (action === 'admin_batch_issue') out = apiAdminBatchIssue_(d);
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
    return { ok: true, code: code, submittedAt: done0.toISOString(), expiresAt: exp0.toISOString(), expireDays: days, already: true,
             result: rrCompute_(rec.answers || {}) };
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
    expiresAt: expireAt.toISOString(), expireDays: days,
    result: rrCompute_(answers)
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
    ok: true, admin: true, code: code, status: rec.status, manager: rec.kind === '담당자',
    name: rec.name, org: rec.org, email: rec.email, phone: rec.phone,
    answers: rec.answers || {},
    submittedAt: iso_(rec.doneAt), expiresAt: iso_(rec.expireAt),
    result: rrCompute_(rec.answers || {})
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
      var eight = [];
      for (var i = 0; i < 8; i++) eight.push(answers.diag[di * 8 + i] || 0);
      scores.push(rrPctOf_((RR_DOMAINS[di] || {}).key, eight));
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
    .addItem('한 페이지 발급기 (초대 + 현황)…', 'menuCreateInvite')
    .addItem('한 페이지 발급기 — 웹에서 열기', 'menuOpenWebAdmin')
    .addItem('초대 링크 목록 보기', 'menuListInvites')
    .addItem('선택한 초대: 허용인원 변경…', 'menuInviteAllowed')
    .addItem('선택한 초대: 사용기한 변경…', 'menuInviteExpire')
    .addItem('선택한 초대: 사용중지 / 재개', 'menuInviteToggle')
    .addItem('invites 시트 열기', 'menuOpenInvites')
    .addSeparator()
    .addItem('담당자 현황 링크 만들기…', 'menuCreateDashboard')
    .addItem('담당자 현황 링크 목록', 'menuListDashboards')
    .addItem('선택한 현황: 사용중지 / 재개', 'menuToggleDashboard')
    .addItem('선택한 현황: 담당자 안내문 보기', 'menuDashboardNotice')
    .addItem('dashboards 시트 열기', 'menuOpenDashboards')
    .addSeparator()
    .addItem('코드 일괄 발급 (회사명·개수·접두어)…', 'menuBatchIssue')
    .addItem('명단(성명·이메일·연락처)에 코드 채우기', 'menuFillRoster')
    .addItem('codes 시트 열기', 'menuOpenCodes')
    .addItem('선택한 행 코드 재발송', 'menuResendCodes')
    .addItem('완료 건 열람 기간 연장…', 'menuExtend')
    .addSeparator()
    .addItem('테스트 이메일 1통 보내기…', 'menuSendTestEmail')
    .addItem('안내 이메일 일괄 발송…', 'menuSendEmails')
    .addItem('발급 알림 요약 지금 보내기', 'menuSendAlertDigest')
    .addSeparator()
    .addItem('설정(ADMIN_KEY·열람일수·알림) 열기', 'menuOpenSettings')
    .addItem('보안 점검', 'menuSecurityCheck')
    .addItem('관리자 키 다시 만들기(24자)', 'menuRotateAdminKey')
    .addItem('오래된 응시자 정리(개인정보 삭제)…', 'menuPurgeOld')
    .addItem('관리자 키 보기', 'menuShowAdminKey')
    .addItem('사용 안내', 'menuHelp')
    .addToUi();
}

/* ============================================================
   코드 일괄 발급 — 회사/기관명 · 개수 · 접두어를 한 화면에서 받는다
   ------------------------------------------------------------
   시트 메뉴는 한 화면 대화상자(batchIssueDialogHtml_)를 먼저 띄우고,
   대화상자를 열 수 없는 환경에서만 예전 입력창(menuBatchIssuePrompt_)으로
   물러선다. 웹 발급기(admin.html)의 「코드 일괄 발급」 탭은
   admin_batch_issue 액션 → apiAdminBatchIssue_ → issueBatch_ 로
   같은 저장 로직을 쓴다.
   ============================================================ */
var BATCH_MAX = 500;

function cleanBatchPrefix_(v) {
  var p = String(v == null ? '' : v).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
  return p || 'HC';
}

/* 코드 n개를 만들어 codes 시트에 한 번에 저장하고 목록을 돌려준다.
   모든 행은 CODE_HEADERS(20열)와 같은 길이로 쓴다.
   (예전 menuBatchIssue 는 19열로 써서 setValues 가 실패했다) */
function issueBatch_(orgIn, countIn, prefixIn) {
  var orgT = String(orgIn == null ? '' : orgIn).replace(/\s+/g, ' ').trim().slice(0, 120);
  if (!orgT) return { ok: false, error: 'input', field: 'org', message: '회사/기관명을 입력해 주세요.' };
  var n = parseInt(String(countIn == null ? '' : countIn).replace(/[^0-9]/g, ''), 10);
  if (!n || n < 1) return { ok: false, error: 'input', field: 'count', message: '코드 개수를 1 이상의 숫자로 입력해 주세요.' };
  if (n > BATCH_MAX) return { ok: false, error: 'input', field: 'count', message: '코드는 한 번에 ' + BATCH_MAX + '개까지입니다. 나눠서 발급해 주세요.' };
  var prefix = cleanBatchPrefix_(prefixIn);

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ensureCodes_(ss);
  var used = codeIndex_(sh);
  var adminKey = String(getSetting_('ADMIN_KEY') || '');
  var base = String(getSetting_('RESPONDENT_URL') || '').replace(/\/+$/, '');
  var codes = [];
  var rows = [];
  for (var i = 0; i < n; i++) {
    var c = '', guard = 0;
    do { c = randomCode_(prefix); guard++; } while (used[c] && guard < 2000);
    if (used[c]) return { ok: false, error: 'server', message: '새 코드를 만들지 못했습니다. 잠시 뒤 다시 시도해 주세요.' };
    used[c] = 1;
    codes.push(c);
    rows.push([c, '미사용', '', orgT, '', '', '', '', '', '', '', '',
      base + '/?code=' + encodeURIComponent(c) + '&admin=' + encodeURIComponent(adminKey),
      '', '', '', '', '', '', '']);
  }
  var startRow = sh.getLastRow() + 1;
  sh.getRange(startRow, 1, rows.length, CODE_HEADERS.length).setValues(rows);
  var now = new Date();
  return {
    ok: true, org: orgT, count: n, prefix: prefix, codes: codes,
    first: codes[0], last: codes[codes.length - 1],
    base: base, createdAt: now.toISOString(),
    rowsFrom: startRow, rowsTo: startRow + n - 1
  };
}

/* 시트 메뉴: 한 화면 대화상자 → 열리지 않으면 연속 입력창 */
function menuBatchIssue() {
  try {
    var html = HtmlService.createHtmlOutput(batchIssueDialogHtml_()).setWidth(700).setHeight(720);
    SpreadsheetApp.getUi().showModalDialog(html, '코드 일괄 발급 — 회사명 · 개수 · 접두어');
  } catch (e) {
    menuBatchIssuePrompt_();
  }
}

/* 대화상자를 띄울 수 없는 환경을 위한 예전 방식 입력 */
function menuBatchIssuePrompt_() {
  var ui = SpreadsheetApp.getUi();
  var r1 = ui.prompt('코드 일괄 발급 (1/3)', '회사/기관명을 입력하세요.', ui.ButtonSet.OK_CANCEL);
  if (r1.getSelectedButton() !== ui.Button.OK) return;
  var r2 = ui.prompt('코드 일괄 발급 (2/3)', '발급할 코드 개수를 숫자로 입력하세요. (최대 ' + BATCH_MAX + ')', ui.ButtonSet.OK_CANCEL);
  if (r2.getSelectedButton() !== ui.Button.OK) return;
  var r3 = ui.prompt('코드 일괄 발급 (3/3)', '접두어를 입력하세요. (기본 HC → HC-XXXX-XXXX)', ui.ButtonSet.OK_CANCEL);
  if (r3.getSelectedButton() !== ui.Button.OK) return;

  var res = issueBatch_(r1.getResponseText(), r2.getResponseText(), r3.getResponseText());
  if (!res.ok) { ui.alert('발급하지 못했습니다', res.message || '다시 시도해 주세요.', ui.ButtonSet.OK); return; }
  ui.alert('완료', res.org + ' · ' + res.count + '개 코드를 발급했습니다.\n예: ' + res.first + ' ~ ' + res.last +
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
  if (isCodes) ensureCodeTailHeaders_(sh);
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
        base + '/?code=' + encodeURIComponent(code) + '&admin=' + encodeURIComponent(adminKey), '', '', '', '', '', '']);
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
  Object.keys(SET_DEFAULTS).forEach(function (k) { getSetting_(k); });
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
  if (!/^https?:\/\//i.test(url)) url = SITE_URL_DEFAULT + '/';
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
  var netNote = '회사 PC(사내 보안망)에서 화면이나 문항이 열리지 않을 경우, 사내 와이파이를 끄고 스마트폰 모바일 데이터(LTE/5G)로 접속해 주세요. 화면은 열리는데 문항이 보이지 않는 경우도 회사에서 구글 접속을 막아 둔 탓일 수 있습니다. 집 PC에서 같은 주소로 접속하셔도 되고, 영역마다 중간 저장되므로 기기를 바꾸어 이어서 하셔도 됩니다.';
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
    netNote,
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
  h.push('<p style="margin:0 0 14px;">' + esc_(how3) + '</p>');
  h.push('<p style="margin:0 0 20px;padding:9px 12px;background:#F8F9F5;border:1px solid #E4E6DC;font-size:12.5px;line-height:1.65;color:#545862;">' + esc_(netNote) + '</p>');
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

/* ============================================================
   시트 메뉴 — 초대 링크
   ============================================================ */
function inviteDialogCss_() {
  return '<style>'
    + '*{box-sizing:border-box}'
    + 'body{margin:0;padding:0;font-family:\'Malgun Gothic\',\'Apple SD Gothic Neo\',Dotum,sans-serif;color:#25262B;background:#fff}'
    + '.wrap{padding:18px 20px 20px}'
    + 'h2{margin:0 0 6px;font-size:17px;letter-spacing:-.02em;color:#25262B}'
    + '.hint{font-size:12px;color:#6B7280;line-height:1.65;margin:0 0 6px}'
    + 'label{display:block;font-size:12px;font-weight:700;color:#4B4F58;margin:12px 0 5px}'
    + 'input{width:100%;height:38px;border:1px solid #DDE1E6;border-radius:8px;padding:0 10px;font-size:14px;font-family:inherit;color:#25262B;background:#fff}'
    + 'input:focus{outline:none;border-color:#3F8278;box-shadow:0 0 0 3px rgba(63,130,120,.14)}'
    + '.row{display:flex;gap:12px}.row>div{flex:1;min-width:0}'
    + '.mini{display:block;font-size:11px;color:#8A9088;margin-top:4px;line-height:1.5}'
    + '.msg{margin:10px 0 0;font-size:12px;color:#B03A2E;line-height:1.5;min-height:15px}'
    + '.acts{display:flex;gap:8px;margin-top:14px}'
    + 'button{flex:1;height:42px;border-radius:9px;border:1px solid #DDE1E6;background:#fff;font-size:14px;font-weight:700;font-family:inherit;color:#25262B;cursor:pointer}'
    + 'button.primary{background:#25262B;border-color:#25262B;color:#fff}'
    + 'button:disabled{opacity:.55;cursor:default}'
    + '.sum{margin:12px 0 4px;border:1px solid #DDE1E6;background:#F8F9F5;border-radius:10px;padding:10px 14px}'
    + '.sum div{font-size:13px;line-height:1.95}.sum b{display:inline-block;min-width:104px;margin-right:8px;color:#4B4F58}'
    + '.lk{margin-top:2px}'
    + 'table{width:100%;border-collapse:collapse;font-size:12.5px}'
    + 'th,td{border-bottom:1px solid #EAECE4;padding:9px 8px;text-align:left;vertical-align:middle}'
    + 'th{background:#F4F6F0;color:#4B4F58;font-size:11.5px;font-weight:800;white-space:nowrap}'
    + 'td.n{text-align:right;white-space:nowrap}'
    + 'td.url input{height:30px;font-size:11.5px;color:#4B4F58}'
    + '.bg{display:inline-block;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:800;white-space:nowrap}'
    + '.bg.on{background:#E9F2F0;color:#2F6A61}.bg.full{background:#FBF3E3;color:#8A5A0D}'
    + '.bg.exp{background:#F1F2F4;color:#6B7280}.bg.stop{background:#FDECEA;color:#B03A2E}'
    + '.bg.p{background:#F2EFF9;color:#4A3094}'
    + '.org b{display:block;font-size:13px}.org .tk{font-size:11px;color:#8A9088;margin-top:3px}.org .tk .bg{margin-right:4px}'
    + '.empty{padding:26px 8px;text-align:center;color:#8A9088;font-size:12.5px;line-height:1.7}'
    + '.foot{margin:12px 0 0;font-size:11px;color:#8A9088;line-height:1.6}'
    + '.closebar{margin-top:14px;display:flex;justify-content:flex-end}'
    + '.closebar button{flex:0 0 110px}'
    + '.chk{display:flex;align-items:center;gap:8px;font-size:12.5px;font-weight:700;color:#4B4F58;margin:14px 0 0}'
    + '.chk input{width:16px;height:16px;margin:0}'
    + '#dashbox{border:1px solid #EAECE4;background:#FAFBF8;border-radius:10px;padding:0 12px 12px;margin-top:10px}'
    + '#dashbox.off{display:none}'
    + '.msg.good{color:#2F6A61}'
    + '.card{margin-top:14px;border:1px solid #DDE1E6;border-radius:12px;padding:12px 14px;background:#fff}'
    + '.card.ok{border-color:#BFDCD6;background:#F7FBFA}'
    + '.card h3{margin:0 0 4px;font-size:14px;color:#25262B}'
    + '.lkrow{display:flex;align-items:center;gap:8px;margin:8px 0 0}'
    + '.lkl{flex:0 0 122px;font-size:11.5px;font-weight:800;color:#4B4F58}'
    + '.lkrow input.lk{flex:1;min-width:0;height:32px;font-size:11.5px;color:#4B4F58;margin:0}'
    + 'button.sm{flex:0 0 auto;height:32px;padding:0 12px;font-size:12px;border-radius:8px;background:#25262B;border-color:#25262B;color:#fff}'
    + 'a.open{flex:0 0 auto;font-size:11.5px;color:#4A3094;text-decoration:none;font-weight:700}'
    + 'h3.sh{margin:18px 0 6px;font-size:13px;color:#25262B}'
    + '.mini.err{color:#B03A2E}'
    + 'td.org b{display:inline}'
    + 'td.org .tk{margin-left:6px}'
    + '</style>';
}

/* ============================================================
   한 페이지 발급기 — 시트 안 대화상자
   ------------------------------------------------------------
   연속 팝업(1/3 → 2/3 → 3/3) 대신 한 화면에서 받는 곳·인원·기한·
   메모를 넣고 [저장하고 링크 만들기]를 한 번만 누른다.
   결과 링크와 최근 발급 목록도 같은 화면 아래에 이어서 보여 준다.
   웹 발급기(admin.html)와 같은 서버 함수(adminCreateFromDialog /
   adminListFromDialog)를 쓰므로 어느 쪽에서 만들어도 결과가 같다.
   ============================================================ */
function webAdminUrl_() {
  return inviteBaseUrl_() + '/admin.html';
}

function menuCreateInvite() { openAdminDialog_(false); }
function menuCreateDashboard() { openAdminDialog_(true); }

function openAdminDialog_(dashFirst) {
  try {
    var html = HtmlService.createHtmlOutput(adminDialogHtml_(!!dashFirst))
      .setWidth(720).setHeight(720);
    SpreadsheetApp.getUi().showModalDialog(html, '한 페이지 발급기 — 초대 링크 · 담당자 현황');
  } catch (e) {
    /* 대화상자를 못 열면 예전 방식(연속 입력창)으로 물러선다 */
    if (dashFirst) menuCreateDashboardPrompt_();
    else menuCreateInvitePrompt_();
  }
}

function menuOpenWebAdmin() {
  var url = webAdminUrl_();
  var h = '<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><base target="_top">'
    + '<style>body{margin:0;padding:18px 20px;font-family:\'Malgun Gothic\',\'Apple SD Gothic Neo\',Dotum,sans-serif;color:#25262B}'
    + 'h2{margin:0 0 8px;font-size:16px}p{margin:0 0 10px;font-size:12.5px;color:#4B4F58;line-height:1.7}'
    + 'a.btn{display:block;text-align:center;background:#4A3094;color:#fff;text-decoration:none;font-weight:700;'
    + 'padding:12px;border-radius:9px;font-size:14px;margin:12px 0}'
    + 'input{width:100%;height:34px;border:1px solid #DDE1E6;border-radius:8px;padding:0 10px;font-size:11.5px;color:#4B4F58}'
    + '.n{font-size:11px;color:#8A9088;margin-top:8px;line-height:1.6}</style></head><body>'
    + '<h2>한 페이지 발급기 (웹)</h2>'
    + '<p>시트 대화상자 없이 브라우저에서 바로 여는 발급기입니다. 구글 계정이 여러 개 로그인된 환경이나 회사 방화벽이 있는 PC에서도 안정적으로 동작합니다.</p>'
    + '<a class="btn" href="' + url + '" target="_blank">새 창에서 열기</a>'
    + '<input readonly value="' + url + '">'
    + '<p class="n">열리지 않으면 위 주소를 복사해 브라우저 주소창에 붙여넣으세요. 관리자 키를 한 번 입력하면 그 탭에서만 기억합니다.</p>'
    + '</body></html>';
  try {
    SpreadsheetApp.getUi().showModalDialog(HtmlService.createHtmlOutput(h).setWidth(520).setHeight(280),
      '한 페이지 발급기 (웹)');
  } catch (e) {
    SpreadsheetApp.getUi().alert('한 페이지 발급기 (웹)', url, SpreadsheetApp.getUi().ButtonSet.OK);
  }
}

function adminDialogHtml_(dashFirst) {
  var dflt = Number(getSetting_('INVITE_DAYS') || 14) || 14;
  var web = webAdminUrl_();
  var h = [];
  h.push('<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><base target="_top">');
  h.push(inviteDialogCss_());
  h.push('</head><body><div class="wrap">');
  h.push('<h2>한 페이지 발급기</h2>');
  h.push('<p class="hint">받는 곳 · 인원 · 기한을 <b>한 화면</b>에서 넣고 <b>[저장하고 링크 만들기]</b>를 한 번 누르면 링크가 아래에 바로 나옵니다.</p>');
  h.push('<label for="org">받는 곳 / 받는 분</label>');
  h.push('<input id="org" type="text" placeholder="예: 롯데정밀화학 / 김진수" autocomplete="off">');
  h.push('<div class="row">');
  h.push('<div><label for="allowed">허용인원 (명)</label><input id="allowed" type="number" min="1" max="2000" placeholder="예: 6"><span class="mini">개인에게 보낼 때는 허용 1명</span></div>');
  h.push('<div><label for="days">사용기한 (일)</label><input id="days" type="text" value="' + dflt + '"><span class="mini">비우면 ' + dflt + '일 · 0 또는 무기한</span></div>');
  h.push('</div>');
  h.push('<label for="memo">메모 (선택)</label>');
  h.push('<input id="memo" type="text" placeholder="예: 12/17 진로설계 1일차">');
  h.push('<label class="chk"><input id="mkdash" type="checkbox"' + (dashFirst ? ' checked' : '') + '> 담당자 현황 링크도 함께 만들기</label>');
  h.push('<div id="dashbox"' + (dashFirst ? '' : ' class="off"') + '>');
  h.push('<div class="row"><div><label for="manager">담당자 이름 (선택)</label><input id="manager" type="text" placeholder="예: 김과장"></div>');
  h.push('<div><label for="contact">담당자 이메일 / 연락처 (선택)</label><input id="contact" type="text" placeholder="예: kim@lotte.co.kr"></div></div>');
  h.push('<span class="mini">현황 링크에는 이름·진행 상태만 보이고 점수·리포트는 보이지 않습니다.</span>');
  h.push('</div>');
  h.push('<div class="msg" id="msg"></div>');
  h.push('<div class="acts"><button class="primary" id="ok">저장하고 링크 만들기</button><button id="reset">입력 지우기</button></div>');
  h.push('<div id="out"></div>');
  h.push('<div id="recent"></div>');
  h.push('<p class="foot">전체 목록·관리는 <a href="' + web + '" target="_blank">웹 발급기</a>에서 볼 수 있습니다. (시트 안 창은 구글 계정이 여러 개 로그인된 브라우저에서 응답이 멈출 수 있습니다)</p>');
  h.push('</div>');
  h.push(adminDialogScript_(dashFirst));
  h.push('</body></html>');
  return h.join('\n');
}

function adminDialogScript_(dashFirst) {
  var s = [];
  s.push('<script>');
  s.push('var busy=false;');
  s.push('var timer=null;');
  s.push('var FAILTXT="응답이 없습니다. 창을 닫았다가 다시 열거나, 아래 \'웹 발급기\'에서 만들어 주세요.";');
  s.push('function $(i){return document.getElementById(i);}');
  s.push('function el(t,c,x){var e=document.createElement(t);if(c){e.className=c;}if(x!=null){e.textContent=x;}return e;}');
  s.push('function msg(t,ok){var m=$("msg");m.textContent=t||"";m.className="msg"+(ok?" good":"");}');
  s.push('function copy(t){');
  s.push('var a=document.createElement("textarea");a.value=t;a.style.position="fixed";a.style.top="-1000px";a.style.opacity="0";');
  s.push('document.body.appendChild(a);a.select();var ok=false;try{ok=document.execCommand("copy");}catch(e){ok=false;}');
  s.push('document.body.removeChild(a);');
  s.push('if(ok){return true;}');
  s.push('try{if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(t).catch(function(){});return true;}}catch(e){}');
  s.push('return false;}');
  s.push('function copyBtn(url){var b=el("button","sm","복사");b.type="button";b.addEventListener("click",function(){if(copy(url)){b.textContent="복사됨 ✓";setTimeout(function(){b.textContent="복사";},1600);}else{b.textContent="길게 눌러 복사";}});return b;}');
  s.push('function linkRow(label,url){var d=el("div","lkrow");d.appendChild(el("span","lkl",label));var u=el("input","lk");u.readOnly=true;u.value=url;d.appendChild(u);d.appendChild(copyBtn(url));var a=el("a","open","열기");a.href=url;a.target="_blank";d.appendChild(a);return d;}');
  s.push('function toggleDash(){var on=$("mkdash").checked;$("dashbox").className=on?"":"off";}');
  s.push('function showResult(o){var w=$("out");w.innerHTML="";if(!o||!o.ok){return;}');
  s.push('var c=el("div","card ok");c.appendChild(el("h3",null,"링크를 만들었습니다"));');
  s.push('c.appendChild(el("p","hint",(o.invite.org||"")+" · 허용 "+o.invite.allowed+"명 · 사용기한 "+o.invite.expiresText));');
  s.push('c.appendChild(linkRow("초대 링크",o.invite.url));');
  s.push('if(o.dashboard&&o.dashboard.url){c.appendChild(linkRow("담당자 현황 링크",o.dashboard.url));if(o.dashboard.reused){c.appendChild(el("p","mini","이미 있던 현황 링크를 그대로 다시 안내합니다."));}}');
  s.push('if(o.dashboardError){c.appendChild(el("p","mini err",o.dashboardError));}');
  s.push('c.appendChild(el("p","mini","이 링크를 받은 분만 인증 코드를 받을 수 있습니다."));');
  s.push('w.appendChild(c);}');
  s.push('function inviteTable(rows){if(!rows||!rows.length){return el("p","empty","아직 만든 초대 링크가 없습니다.");}');
  s.push('var t=el("table");var hd=el("tr");["받는 곳","상태","발급","사용기한","링크"].forEach(function(x){hd.appendChild(el("th",null,x));});t.appendChild(hd);');
  s.push('rows.forEach(function(r){var tr=el("tr");var o=el("td");o.appendChild(el("b",null,r.org||"—"));if(r.kind){o.appendChild(el("span","tk",r.kind));}tr.appendChild(o);');
  s.push('tr.appendChild(el("td",null,r.state||"사용중"));tr.appendChild(el("td","n",(r.used||0)+" / "+(r.allowed||0)+"명"));');
  s.push('tr.appendChild(el("td",null,r.expiresText||"무기한"));var u=el("td","url");u.appendChild(copyBtn(r.url));tr.appendChild(u);t.appendChild(tr);});');
  s.push('return t;}');
  s.push('function dashTable(rows){if(!rows||!rows.length){return el("p","empty","아직 만든 담당자 현황 링크가 없습니다.");}');
  s.push('var t=el("table");var hd=el("tr");["받는 곳","담당자","상태","링크"].forEach(function(x){hd.appendChild(el("th",null,x));});t.appendChild(hd);');
  s.push('rows.forEach(function(r){var tr=el("tr");tr.appendChild(el("td",null,r.org||"—"));');
  s.push('tr.appendChild(el("td",null,(r.manager||"—")+(r.contact?" · "+r.contact:"")));');
  s.push('tr.appendChild(el("td",null,r.status||"사용중"));var u=el("td","url");u.appendChild(copyBtn(r.url));tr.appendChild(u);t.appendChild(tr);});');
  s.push('return t;}');
  s.push('function showList(o){if(!o||!o.ok){return;}var w=$("recent");w.innerHTML="";');
  s.push('w.appendChild(el("h3","sh","최근 초대 링크"));w.appendChild(inviteTable(o.invites));');
  s.push('w.appendChild(el("h3","sh","담당자 현황 링크"));w.appendChild(dashTable(o.dashboards));}');
  s.push('function stopWait(){if(timer){clearTimeout(timer);timer=null;}}');
  s.push('function startWait(){stopWait();timer=setTimeout(function(){busy=false;var b=$("ok");b.disabled=false;b.textContent="저장하고 링크 만들기";msg(FAILTXT,false);},25000);}');
  s.push('function loadList(){');
  s.push('google.script.run.withSuccessHandler(function(r){showList(r);}).withFailureHandler(function(){}).adminListFromDialog(8);}');
  s.push('function submit(){');
  s.push('if(busy){return;}');
  s.push('var org=$("org").value.replace(/\\s+/g," ").trim();');
  s.push('var allowed=$("allowed").value.trim();');
  s.push('var days=$("days").value.trim();');
  s.push('var memo=$("memo").value.trim();');
  s.push('if(!org){msg("받는 곳 / 받는 분을 입력해 주세요.");$("org").focus();return;}');
  s.push('var n=parseInt(String(allowed).replace(/[^0-9]/g,""),10);');
  s.push('if(!n||n<1){msg("허용인원을 1 이상 숫자로 입력해 주세요.");$("allowed").focus();return;}');
  s.push('var withDash=$("mkdash").checked;');
  s.push('var manager=withDash?$("manager").value.trim():"";');
  s.push('var contact=withDash?$("contact").value.trim():"";');
  s.push('busy=true;msg("");var b=$("ok");b.disabled=true;b.textContent="만드는 중…";');
  s.push('google.script.run.withSuccessHandler(function(r){stopWait();busy=false;b.disabled=false;b.textContent="저장하고 링크 만들기";');
  s.push('if(!r||!r.ok){msg((r&&(r.message||r.error))||"만들지 못했습니다. 다시 시도해 주세요.",false);return;}');
  s.push('showResult(r);msg("저장했습니다. 아래 링크를 복사해 보내세요.",true);loadList();');
  s.push('}).withFailureHandler(function(e){stopWait();busy=false;b.disabled=false;b.textContent="저장하고 링크 만들기";');
  s.push('msg("오류: "+((e&&e.message)||e)+" — 웹 발급기를 이용해 주세요.",false);');
  s.push('}).adminCreateFromDialog(org,allowed,days,memo,withDash?1:0,manager,contact);');
  s.push('startWait();}');
  s.push('$("ok").addEventListener("click",submit);');
  s.push('$("mkdash").addEventListener("change",toggleDash);');
  s.push('$("reset").addEventListener("click",function(){$("org").value="";$("allowed").value="";$("days").value=String(DEF_DAYS);$("memo").value="";$("manager").value="";$("contact").value="";msg("");$("out").innerHTML="";toggleDash();$("org").focus();});');
  s.push('document.addEventListener("keydown",function(e){if(e.key==="Enter"&&e.target&&e.target.tagName==="INPUT"&&e.target.type!=="checkbox"){submit();}});');
  s.push('loadList();');
  s.push('</script>');
  return s.join('\n');
}

/* ============================================================
   코드 일괄 발급 — 시트 안 대화상자 (한 화면)
   ------------------------------------------------------------
   회사/기관명 · 코드 개수 · 접두어를 한 화면에서 넣고 한 번만 누른다.
   25초 동안 응답이 없으면(다중 구글 계정 환경 등) 안내와 함께
   웹 발급기 바로가기를 보여 준다.
   ============================================================ */
function batchIssueDialogHtml_() {
  var web = webAdminUrl_() + '#batch';
  var h = [];
  h.push('<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><base target="_top">');
  h.push(inviteDialogCss_());
  h.push('<style>'
    + '.prev{margin:7px 0 0;font-size:12.5px;font-weight:800;color:#4A3094;letter-spacing:.03em}'
    + '.prev span{color:#8A9088;font-weight:700;letter-spacing:0}'
    + '.codes{margin:10px 0 0;width:100%;min-height:120px;max-height:300px;border:1px solid #DDE1E6;border-radius:9px;padding:10px 11px;'
    + 'font:12.5px/1.75 ui-monospace,Menlo,Consolas,monospace;color:#25262B;background:#fff;white-space:pre;resize:vertical}'
    + '.rowact{display:flex;gap:10px;margin-top:10px;align-items:center}'
    + '.rowact button{flex:0 0 auto;height:34px;padding:0 14px;font-size:12.5px;border-radius:8px;background:#25262B;border-color:#25262B;color:#fff}'
    + '.rowact a.open{flex:0 0 auto;font-size:12px}'
    + '</style>');
  h.push('</head><body><div class="wrap">');
  h.push('<h2>코드 일괄 발급</h2>');
  h.push('<p class="hint">회사/기관명 · 코드 개수 · 접두어를 <b>한 화면</b>에서 넣고 <b>[코드 발급하고 저장]</b>을 한 번 누르면 codes 시트에 바로 저장됩니다.</p>');
  h.push('<label for="org">회사/기관명</label>');
  h.push('<input id="org" type="text" placeholder="예: 롯데정밀화학" autocomplete="off" maxlength="120">');
  h.push('<div class="row">');
  h.push('<div><label for="count">코드 개수 (1~' + BATCH_MAX + ')</label><input id="count" type="number" min="1" max="' + BATCH_MAX + '" inputmode="numeric" placeholder="예: 10"><span class="mini">한 번에 최대 ' + BATCH_MAX + '개</span></div>');
  h.push('<div><label for="prefix">접두어</label><input id="prefix" type="text" value="HC" maxlength="4" autocomplete="off" spellcheck="false"><span class="mini">영문·숫자 4자까지</span></div>');
  h.push('</div>');
  h.push('<p class="prev">미리보기 <span id="prev">HC-XXXX-XXXX</span></p>');
  h.push('<div class="msg" id="msg"></div>');
  h.push('<div class="acts"><button class="primary" id="ok">코드 발급하고 저장</button><button id="reset">입력 지우기</button></div>');
  h.push('<div id="out"></div>');
  h.push('<p class="foot">codes 시트에 저장되고, 관리자용 열람 링크는 codes 시트 [관리자링크] 열에 채워집니다. '
    + 'CSV 내려받기·기관별 현황은 <a href="' + web + '" target="_blank">웹 발급기</a>에서 볼 수 있습니다. '
    + '(시트 안 창은 구글 계정이 여러 개 로그인된 브라우저에서 응답이 멈출 수 있습니다)</p>');
  h.push('</div>');
  h.push(batchIssueDialogScript_());
  h.push('</body></html>');
  return h.join('\n');
}

function batchIssueDialogScript_() {
  var s = [];
  s.push('<script>');
  s.push('var busy=false,timer=null;');
  s.push('var MAX=' + BATCH_MAX + ';');
  s.push('var FAILTXT="응답이 없습니다. 창을 닫았다가 다시 열거나, 아래 \'웹 발급기\'에서 발급해 주세요.";');
  s.push('function $(i){return document.getElementById(i);}');
  s.push('function el(t,c,x){var e=document.createElement(t);if(c){e.className=c;}if(x!=null){e.textContent=x;}return e;}');
  s.push('function msg(t,ok){var m=$("msg");m.textContent=t||"";m.className="msg"+(ok?" good":"");}');
  s.push('function pref(){var p=$("prefix").value.toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,4);return p||"HC";}');
  s.push('function prev(){$("prev").textContent=pref()+"-XXXX-XXXX";}');
  s.push('function copy(t){var a=document.createElement("textarea");a.value=t;a.style.position="fixed";a.style.top="-1000px";a.style.opacity="0";document.body.appendChild(a);a.select();var ok=false;try{ok=document.execCommand("copy");}catch(e){ok=false;}document.body.removeChild(a);if(ok){return true;}try{if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(t).catch(function(){});return true;}}catch(e){}return false;}');
  s.push('function stopWait(){if(timer){clearTimeout(timer);timer=null;}}');
  s.push('function startWait(){stopWait();timer=setTimeout(function(){busy=false;var b=$("ok");b.disabled=false;b.textContent="코드 발급하고 저장";msg(FAILTXT,false);},25000);}');
  s.push('function showResult(o){var w=$("out");w.innerHTML="";if(!o||!o.ok){return;}');
  s.push('var c=el("div","card ok");c.appendChild(el("h3",null,o.count+"개 코드를 발급했습니다"));');
  s.push('c.appendChild(el("p","hint",(o.org||"")+" · 접두어 "+(o.prefix||"HC")+" · codes 시트 "+(o.rowsFrom||"")+"~"+(o.rowsTo||"")+"행에 저장"));');
  s.push('var ta=el("textarea","codes");ta.readOnly=true;ta.value=(o.codes||[]).join("\\n");ta.style.height=Math.min(300,Math.max(120,(o.codes||[]).length*21+24))+"px";c.appendChild(ta);');
  s.push('var bar=el("div","rowact");var b=el("button",null,"전체 복사");b.type="button";');
  s.push('b.addEventListener("click",function(){if(copy(ta.value)){b.textContent="복사됨 ✓";setTimeout(function(){b.textContent="전체 복사";},1600);}else{b.textContent="길게 눌러 복사";}});');
  s.push('bar.appendChild(b);c.appendChild(bar);');
  s.push('c.appendChild(el("p","mini","응답자에게는 코드만 알려 주면 됩니다. 관리자용 열람 링크는 codes 시트 [관리자링크] 열에 있습니다."));');
  s.push('w.appendChild(c);}');
  s.push('function submit(){if(busy){return;}');
  s.push('var org=$("org").value.replace(/\\s+/g," ").trim();');
  s.push('if(!org){msg("회사/기관명을 입력해 주세요.");$("org").focus();return;}');
  s.push('var n=parseInt(String($("count").value).replace(/[^0-9]/g,""),10);');
  s.push('if(!n||n<1){msg("코드 개수를 1 이상 숫자로 입력해 주세요.");$("count").focus();return;}');
  s.push('if(n>MAX){msg("코드는 한 번에 "+MAX+"개까지입니다.");$("count").focus();return;}');
  s.push('busy=true;msg("");var b=$("ok");b.disabled=true;b.textContent="발급하는 중…";');
  s.push('google.script.run.withSuccessHandler(function(r){stopWait();busy=false;b.disabled=false;b.textContent="코드 발급하고 저장";');
  s.push('if(!r||!r.ok){msg((r&&(r.message||r.error))||"발급하지 못했습니다. 다시 시도해 주세요.",false);return;}');
  s.push('showResult(r);msg("codes 시트에 저장했습니다. 아래 코드를 복사해 쓰세요.",true);');
  s.push('}).withFailureHandler(function(e){stopWait();busy=false;b.disabled=false;b.textContent="코드 발급하고 저장";');
  s.push('msg("오류: "+((e&&e.message)||e)+" — 웹 발급기를 이용해 주세요.",false);');
  s.push('}).adminBatchIssueFromDialog(org,n,pref());');
  s.push('startWait();}');
  s.push('$("ok").addEventListener("click",submit);');
  s.push('$("prefix").addEventListener("input",prev);');
  s.push('$("prefix").addEventListener("blur",function(){$("prefix").value=pref();prev();});');
  s.push('$("reset").addEventListener("click",function(){$("org").value="";$("count").value="";$("prefix").value="HC";prev();msg("");$("out").innerHTML="";$("org").focus();});');
  s.push('document.addEventListener("keydown",function(e){if(e.key==="Enter"&&e.target&&e.target.tagName==="INPUT"){submit();}});');
  s.push('prev();');
  s.push('</script>');
  return s.join('\n');
}

/* 대화상자·웹 발급기 → 초대(+현황) 링크를 한 번에 만든다.
   대화상자는 시트 소유자가 직접 연 것이므로 키를 다시 묻지 않는다. */
function adminCreateFromDialog(org, allowed, days, memo, withDash, manager, contact) {
  try {
    return apiAdminCreate_({
      org: org, allowed: allowed, days: days, memo: memo,
      dashboard: !!(withDash && String(withDash) !== '0' && String(withDash) !== 'false'),
      manager: manager, contact: contact,
      key: String(getSetting_('ADMIN_KEY') || '')
    });
  } catch (e) {
    return { ok: false, error: 'server', message: String((e && e.message) ? e.message : e) };
  }
}

function adminListFromDialog(limit) {
  try {
    return apiAdminList_({ limit: limit, key: String(getSetting_('ADMIN_KEY') || '') });
  } catch (e) {
    return { ok: false, error: 'server', message: String((e && e.message) ? e.message : e) };
  }
}

/* 대화상자에서 코드 일괄 발급 — 시트 소유자가 직접 연 창이므로 키를 다시 묻지 않는다 */
function adminBatchIssueFromDialog(org, count, prefix) {
  try {
    return issueBatch_(org, count, prefix);
  } catch (e) {
    return { ok: false, error: 'server', message: String((e && e.message) ? e.message : e) };
  }
}

/* 다이얼로그에서 호출 — 만들고 결과(기관·허용인원·기한·링크)를 돌려준다 */
function createInviteFromDialog(org, allowed, days, memo) {
  try {
    return JSON.stringify(createInvite_(org, allowed, days, memo));
  } catch (e) {
    return JSON.stringify({ ok: false, error: String((e && e.message) ? e.message : e) });
  }
}

function createInvite_(org, allowedIn, daysIn, memo) {
  var orgT = String(org || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  if (!orgT) return { ok: false, error: '받는 곳 / 받는 분을 입력해 주세요.' };
  var n = parseInt(String(allowedIn == null ? '' : allowedIn).replace(/[^0-9]/g, ''), 10);
  if (!n || n < 1) return { ok: false, error: '허용인원을 1 이상의 숫자로 입력해 주세요.' };
  n = Math.min(n, 2000);

  var dflt = Number(getSetting_('INVITE_DAYS') || 14) || 14;
  var txt = String(daysIn == null ? '' : daysIn).trim();
  var days = dflt;
  if (!txt) days = dflt;
  else if (/무기한|무제한|없|^0$/.test(txt)) days = 0;
  else {
    var d = parseInt(txt.replace(/[^0-9]/g, ''), 10);
    days = (!d || d < 1) ? dflt : Math.min(d, 3650);
  }
  var expireAt = days ? new Date(new Date().getTime() + days * 86400000) : '';

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ensureInvites_(ss);
  var taken = {};
  readInvites_(sh).forEach(function (r) { taken[r.token] = 1; });
  var token;
  do { token = newInviteToken_(); } while (taken[token]);
  var url = inviteUrl_(token);
  sh.appendRow([token, orgT, 'HC', n, 0, expireAt, String(memo || '').trim().slice(0, 200),
    new Date(), '사용중', url, '']);
  return {
    ok: true, org: orgT, token: token, url: url, allowed: n, days: days,
    expiresAt: expireAt ? iso_(expireAt) : '',
    expiresText: days ? (inviteDateText_(expireAt) + ' (' + days + '일)') : '무기한'
  };
}

/* 다이얼로그를 띄울 수 없는 환경을 위한 예전 방식 입력 */
function menuCreateInvitePrompt_() {
  var ui = SpreadsheetApp.getUi();
  var r1 = ui.prompt('초대 링크 만들기 (1/4)', '받는 곳 / 받는 분(기관명 또는 개인 이름)을 입력하세요.', ui.ButtonSet.OK_CANCEL);
  if (r1.getSelectedButton() !== ui.Button.OK) return;
  var r2 = ui.prompt('초대 링크 만들기 (2/4)', '허용인원(몇 명까지)을 숫자로 입력하세요.\n개인에게 보낼 때는 1을 넣으세요.', ui.ButtonSet.OK_CANCEL);
  if (r2.getSelectedButton() !== ui.Button.OK) return;
  var dflt = Number(getSetting_('INVITE_DAYS') || 14) || 14;
  var r3 = ui.prompt('초대 링크 만들기 (3/4)', '사용기한을 일수로 입력하세요. 비워 두면 ' + dflt + '일, 「무기한」도 됩니다.', ui.ButtonSet.OK_CANCEL);
  if (r3.getSelectedButton() !== ui.Button.OK) return;
  var r4 = ui.prompt('초대 링크 만들기 (4/4)', '메모 (선택). 비워도 됩니다.', ui.ButtonSet.OK_CANCEL);
  if (r4.getSelectedButton() !== ui.Button.OK) return;
  var res = createInvite_(r1.getResponseText(), r2.getResponseText(), r3.getResponseText(), r4.getResponseText());
  if (!res.ok) { ui.alert('만들지 못했습니다', res.error || '다시 시도해 주세요.', ui.ButtonSet.OK); return; }
  ui.alert('초대 링크를 만들었습니다',
    '받는 곳 / 받는 분: ' + res.org + '\n' +
    '허용인원: ' + res.allowed + '명\n' +
    '사용기한: ' + res.expiresText + '\n\n' +
    '초대 링크:\n' + res.url + '\n\n' +
    '이 링크를 보내신 분만 인증 코드를 받을 수 있습니다.',
    ui.ButtonSet.OK);
}

/* ---------------- 목록 ---------------- */
function menuListInvites() {
  try {
    var html = HtmlService.createHtmlOutput(inviteListHtml_()).setWidth(1000).setHeight(600);
    SpreadsheetApp.getUi().showModalDialog(html, '초대 링크 목록');
  } catch (e) {
    var data = JSON.parse(inviteListJson_());
    var lines = data.rows.map(function (r, i) {
      return (i + 1) + ') ' + r.org + ' [' + r.state + '] · 발급 ' + r.used + '/' + r.allowed + '명 · 남은 ' + r.remaining + '명 · ' + r.expiresText;
    });
    SpreadsheetApp.getUi().alert('초대 링크 목록',
      (lines.length ? lines.join('\n') : '아직 만든 초대 링크가 없습니다.') +
      '\n\n링크는 invites 시트의 [초대링크] 열에서 복사하세요.', SpreadsheetApp.getUi().ButtonSet.OK);
  }
}

function inviteListJson_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ensureInvites_(ss);
  var rows = readInvites_(sh);
  var out = [];
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    var ev = inviteEval_(r);
    if (ev.used !== r.used) sh.getRange(r.row, INV.USED).setValue(ev.used);
    if (r.status !== '중지' && (ev.state === '사용중' || ev.state === '소진') && ev.state !== r.status) {
      sh.getRange(r.row, INV.STATUS).setValue(ev.state);
    }
    out.push({
      row: r.row, org: r.org, token: r.token, url: inviteUrl_(r.token),
      allowed: ev.allowed, used: ev.used, remaining: ev.remaining,
      expiresText: ev.expiresText, state: (r.status === '중지') ? '중지' : ev.state,
      kind: ev.kind, memo: r.memo
    });
  }
  out.sort(function (a, b) { return b.row - a.row; });
  return JSON.stringify({
    ok: true, rows: out,
    today: Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd')
  });
}

function inviteBadge_(state) {
  var cls = 'on';
  if (state === '소진') cls = 'full';
  else if (state === '기한만료') cls = 'exp';
  else if (state === '중지') cls = 'stop';
  return '<span class="bg ' + cls + '">' + esc_(state) + '</span>';
}

function inviteListHtml_() {
  var data = { ok: true, rows: [], today: '' };
  try { data = JSON.parse(inviteListJson_()); } catch (e0) {}
  var rows = data.rows || [];
  var h = '<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8">' + inviteDialogCss_() + '</head><body><div class="wrap">';
  h += '<h2>초대 링크 목록</h2>';
  h += '<p class="hint">' + rows.length + '개 · ' + esc_(data.today || '') + ' 기준 · 허용인원에 도달한 링크는 <b>소진</b>으로 새 신청을 막고, 이미 발급된 코드는 그대로 쓸 수 있습니다.</p>';
  h += '<table><thead><tr><th>받는 곳 / 받는 분</th><th>상태</th><th>발급 / 허용</th><th>남은 인원</th><th>사용기한</th><th>메모</th><th>초대 링크</th></tr></thead><tbody>';
  if (!rows.length) {
    h += '<tr><td colspan="7" class="empty">아직 만든 초대 링크가 없습니다.<br>메뉴 「초대 링크 만들기…」로 만드세요.</td></tr>';
  }
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    h += '<tr>';
    h += '<td class="org"><b>' + esc_(r.org) + '</b><div class="tk">' + (r.kind === '개인' ? '<span class="bg p">개인</span>' : '') + '토큰 ' + esc_(String(r.token).slice(0, 10)) + '…</div></td>';
    h += '<td>' + inviteBadge_(r.state) + '</td>';
    h += '<td class="n"><b>' + r.used + '</b> / ' + r.allowed + '명</td>';
    h += '<td class="n">' + r.remaining + '명</td>';
    h += '<td class="n">' + esc_(r.expiresText) + '</td>';
    h += '<td>' + esc_(r.memo || '—') + '</td>';
    h += '<td class="url"><input readonly value="' + esc_(r.url) + '" onclick="this.select()"></td>';
    h += '</tr>';
  }
  h += '</tbody></table>';
  h += '<p class="foot">· 발급 숫자는 codes 시트의 [초대토큰] 열을 그 링크로 센 값입니다(회사/기관 열로 본 것과 같습니다).<br>';
  h += '· 인원·기한·중지는 invites 시트에서 그 행을 고른 뒤 메뉴 「선택한 초대: …」로 바꿉니다. 기존에 발급된 코드는 그대로 유지됩니다.</p>';
  h += '<div class="closebar"><button onclick="google.script.host.close()">닫기</button></div>';
  h += '</div></body></html>';
  return h;
}

/* ---------------- 선택한 초대 바꾸기 ---------------- */
function currentInviteRow_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ensureInvites_(ss);
  if (ss.getActiveSheet().getName() !== SHEET_INVITES) return null;
  var row = sh.getActiveRange().getRow();
  if (row < 2) return null;
  var list = readInvites_(sh);
  for (var i = 0; i < list.length; i++) {
    if (list[i].row === row) return { sh: sh, rec: list[i] };
  }
  return null;
}

function needInviteRow_(title) {
  var ui = SpreadsheetApp.getUi();
  var ctx = currentInviteRow_();
  if (ctx) return ctx;
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ss.setActiveSheet(ensureInvites_(ss));
  ui.alert(title, 'invites 시트를 열었습니다.\n바꿀 초대 링크의 행(2행부터)을 먼저 클릭한 뒤 메뉴를 다시 실행해 주세요.', ui.ButtonSet.OK);
  return null;
}

function menuInviteAllowed() {
  var ui = SpreadsheetApp.getUi();
  var ctx = needInviteRow_('허용인원 변경');
  if (!ctx) return;
  var rec = ctx.rec, ev = inviteEval_(rec);
  var r = ui.prompt('허용인원 변경',
    rec.org + '\n지금 허용 ' + rec.allowed + '명 · 발급 ' + ev.used + '명\n\n새 허용인원(몇 명까지)을 숫자로 입력하세요. (1~2000)\n줄여도 이미 발급된 코드는 그대로 쓸 수 있습니다.',
    ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  var n = parseInt(String(r.getResponseText()).replace(/[^0-9]/g, ''), 10);
  if (!n || n < 1) { ui.alert('허용인원을 1 이상의 숫자로 입력해 주세요.'); return; }
  n = Math.min(n, 2000);
  ctx.sh.getRange(rec.row, INV.ALLOWED).setValue(n);
  var st = (ev.used >= n) ? '소진' : (rec.status === '중지' ? '중지' : '사용중');
  ctx.sh.getRange(rec.row, INV.STATUS).setValue(st);
  ui.alert('허용인원 변경',
    rec.org + ' · 허용 ' + n + '명 / 발급 ' + ev.used + '명 → 남은 ' + Math.max(n - ev.used, 0) + '명\n상태: ' + st, ui.ButtonSet.OK);
}

function menuInviteExpire() {
  var ui = SpreadsheetApp.getUi();
  var ctx = needInviteRow_('사용기한 변경');
  if (!ctx) return;
  var rec = ctx.rec, ev = inviteEval_(rec);
  var r = ui.prompt('사용기한 변경',
    rec.org + '\n지금 기한: ' + ev.expiresText + ' · 발급 ' + ev.used + '/' + rec.allowed + '명\n\n' +
    '· 숫자만 (예: 7): 오늘부터 그 일수\n' +
    '· +30 처럼: 지금 기한에서 그만큼 더\n' +
    '· 0 또는 「무기한」: 기한 없음\n\n' +
    '기한이 지나면 새 코드 발급만 막고, 이미 발급된 코드는 계속 쓸 수 있습니다.',
    ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  var raw = String(r.getResponseText()).trim();
  var now = new Date();
  if (/무기한|무제한|^0$|없/.test(raw)) {
    ctx.sh.getRange(rec.row, INV.EXPIRE).setValue('');
  } else if (raw.charAt(0) === '+') {
    var add = parseInt(raw.replace(/[^0-9]/g, ''), 10);
    if (!add) { ui.alert('숫자를 확인해 주세요. 예: +30'); return; }
    var cur = rec.expireAt ? new Date(rec.expireAt) : null;
    var from = (cur && isFinite(cur.getTime()) && cur.getTime() > now.getTime()) ? cur : now;
    ctx.sh.getRange(rec.row, INV.EXPIRE).setValue(new Date(from.getTime() + add * 86400000));
  } else {
    var d = parseInt(raw.replace(/[^0-9]/g, ''), 10);
    if (!d || d < 1) { ui.alert('숫자를 확인해 주세요. 예: 14'); return; }
    ctx.sh.getRange(rec.row, INV.EXPIRE).setValue(new Date(now.getTime() + Math.min(d, 3650) * 86400000));
  }
  var rec2 = null;
  var list = readInvites_(ctx.sh);
  for (var i = 0; i < list.length; i++) if (list[i].row === rec.row) rec2 = list[i];
  if (rec2 && rec2.status !== '중지') {
    var ev2 = inviteEval_(rec2);
    ctx.sh.getRange(rec.row, INV.STATUS).setValue((rec2.allowed > 0 && ev2.used >= rec2.allowed) ? '소진' : '사용중');
  }
  var ev3 = rec2 ? inviteEval_(rec2) : ev;
  ui.alert('사용기한 변경', rec.org + '\n새 기한: ' + ev3.expiresText + '\n상태: ' + ev3.state, ui.ButtonSet.OK);
}

function menuInviteToggle() {
  var ui = SpreadsheetApp.getUi();
  var ctx = needInviteRow_('사용중지 / 재개');
  if (!ctx) return;
  var rec = ctx.rec, ev = inviteEval_(rec);
  if (rec.status === '중지') {
    var back = (rec.allowed > 0 && ev.used >= rec.allowed) ? '소진' : '사용중';
    ctx.sh.getRange(rec.row, INV.STATUS).setValue(back);
    ui.alert('초대 재개', rec.org + '\n상태: ' + back + '\n이제 이 링크로 다시 코드를 받을 수 있습니다.', ui.ButtonSet.OK);
    return;
  }
  var res = ui.alert('초대 사용중지',
    rec.org + '\n지금 상태: ' + ev.state + ' · 발급 ' + ev.used + '/' + rec.allowed + '명\n\n' +
    '이 링크를 중지할까요?\n중지해도 이미 발급된 코드는 그대로 쓸 수 있고, 새 신청만 막힙니다.',
    ui.ButtonSet.OK_CANCEL);
  if (res !== ui.Button.OK) return;
  ctx.sh.getRange(rec.row, INV.STATUS).setValue('중지');
  ui.alert('사용중지', rec.org + ' 링크를 중지했습니다.\n다시 열려면 같은 메뉴를 한 번 더 실행하세요.', ui.ButtonSet.OK);
}

function menuOpenInvites() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ss.setActiveSheet(ensureInvites_(ss));
}

/* ---------------- 선택한 행 코드 재발송 ---------------- */
function resendCountToday_(sh, row) {
  var v = String(sh.getRange(row, COL.RESEND).getValue() || '');
  var today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  if (v.indexOf(today) !== 0) return 0;
  var m = v.match(/(\d+)\s*회/);
  return m ? parseInt(m[1], 10) : 1;
}

function menuResendCodes() {
  var ui = SpreadsheetApp.getUi();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ensureCodes_(ss);
  if (ss.getActiveSheet().getName() !== SHEET_CODES) {
    ss.setActiveSheet(sh);
    ui.alert('코드 재발송', 'codes 시트를 열었습니다.\n재발송할 행(2행부터)을 선택한 뒤 메뉴를 다시 실행해 주세요.', ui.ButtonSet.OK);
    return;
  }
  var range = sh.getActiveRange();
  var last = sh.getLastRow();
  var r1 = Math.max(range.getRow(), 2);
  var r2 = Math.min(range.getRow() + range.getNumRows() - 1, last);
  if (r2 < r1) { ui.alert('코드 재발송', 'codes 시트에서 재발송할 행을 먼저 선택해 주세요.', ui.ButtonSet.OK); return; }

  var byRow = {};
  readCodesLite_(sh).forEach(function (r) { byRow[r.row] = r; });

  var targets = [], skipped = [];
  for (var r = r1; r <= r2; r++) {
    var rec = byRow[r];
    if (!rec || !rec.code) continue;
    var label = (rec.name || rec.code) + (rec.org ? '(' + rec.org + ')' : '');
    if (rec.status === '완료') { skipped.push(label + ' · 완료된 건'); continue; }
    if (rec.status === '중지') { skipped.push(label + ' · 중지된 건'); continue; }
    if (!validEmail_(rec.email)) { skipped.push(label + ' · 이메일 없음'); continue; }
    var n = resendCountToday_(sh, r);
    if (n >= 3) { skipped.push(label + ' · 오늘 3회 발송함'); continue; }
    targets.push({ row: r, rec: rec, n: n });
  }

  if (!targets.length) {
    ui.alert('코드 재발송',
      '재발송할 행이 없습니다.' + (skipped.length ? '\n\n제외된 행:\n· ' + skipped.slice(0, 10).join('\n· ') : ''),
      ui.ButtonSet.OK);
    return;
  }

  var quota = MailApp.getRemainingDailyQuota();
  if (quota < targets.length) {
    ui.alert('발송 한도 부족',
      '대상 ' + targets.length + '건 · 오늘 남은 한도 ' + quota + '통\n한도가 모자라 시작하지 않았습니다.', ui.ButtonSet.OK);
    return;
  }

  var sample = targets.slice(0, 3).map(function (t) { return t.rec.email; }).join(', ');
  var res = ui.alert('코드 재발송',
    '선택한 ' + (r2 - r1 + 1) + '행 중 ' + targets.length + '건을 재발송합니다.\n예: ' + sample + (targets.length > 3 ? ' 외' : '') +
    '\n오늘 남은 한도: ' + quota + '통' +
    (skipped.length ? '\n\n제외: ' + skipped.slice(0, 5).join(', ') + (skipped.length > 5 ? ' 외' : '') : '') +
    '\n\n진행할까요?',
    ui.ButtonSet.OK_CANCEL);
  if (res !== ui.Button.OK) return;

  var tz = Session.getScriptTimeZone();
  var ok = 0, fail = 0, failNotes = [];
  for (var k = 0; k < targets.length; k++) {
    var tg = targets[k];
    try {
      sendGuideMail_(tg.rec.name, tg.rec.org, tg.rec.code, tg.rec.email);
      var n2 = tg.n + 1;
      var stamp = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd HH:mm');
      sh.getRange(tg.row, COL.MAIL_SENT).setValue('재발송 (' + stamp + ')');
      sh.getRange(tg.row, COL.RESEND).setValue(Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd') + ' ' +
        Utilities.formatDate(new Date(), tz, 'HH:mm') + ' · ' + n2 + '회');
      logEvent_('재발송', tg.rec.email, tg.rec.invite, tg.rec.code);
      ok++;
    } catch (e) {
      var msg = String((e && e.message) ? e.message : e).slice(0, 200);
      sh.getRange(tg.row, COL.MAIL_SENT).setValue('실패: ' + msg);
      fail++;
      if (failNotes.length < 5) failNotes.push(tg.rec.email + ' (' + msg.slice(0, 60) + ')');
    }
    if (k < targets.length - 1) Utilities.sleep(600);
  }
  ui.alert('코드 재발송',
    '성공 ' + ok + '건, 실패 ' + fail + '건' +
    (fail ? '\n\n실패: ' + failNotes.join(' · ') + '\n[메일발송] 열의 「실패: 사유」를 확인하세요.' : '') +
    '\n\n같은 코드는 하루 3회까지 재발송할 수 있습니다.',
    ui.ButtonSet.OK);
}

/* ============================================================
   담당자용 진행 현황 링크 (dashboards)
   ============================================================ */
function menuCreateDashboardPrompt_() {
  var ui = SpreadsheetApp.getUi();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var invites = readInvites_(ensureInvites_(ss));
  var orgs = [];
  invites.forEach(function (r) {
    if (Number(r.allowed) === 1) return;
    if (r.org && orgs.indexOf(r.org) < 0) orgs.push(r.org);
  });

  var r1 = ui.prompt('담당자 현황 링크 만들기 (1/3)',
    '받는 곳(기관명)을 입력하세요.' + (orgs.length ? '\n(지금 만든 기관 초대: ' + orgs.slice(0, 6).join(', ') + (orgs.length > 6 ? ' 외' : '') + ')' : '') +
    '\n\n같은 기관명의 초대 링크로 발급된 응시자가 한 화면에 모입니다.',
    ui.ButtonSet.OK_CANCEL);
  if (r1.getSelectedButton() !== ui.Button.OK) return;
  var org = String(r1.getResponseText()).replace(/\s+/g, ' ').trim();
  if (!org) { ui.alert('받는 곳(기관명)을 입력해 주세요.'); return; }

  var r2 = ui.prompt('담당자 현황 링크 만들기 (2/3)',
    '담당자 이름을 입력하세요. (선택 · 비워도 됩니다)', ui.ButtonSet.OK_CANCEL);
  if (r2.getSelectedButton() !== ui.Button.OK) return;
  var manager = String(r2.getResponseText()).trim();

  var r3 = ui.prompt('담당자 현황 링크 만들기 (3/3)',
    '담당자 이메일(또는 연락처)을 입력하세요. (선택)\n이메일을 적어 두면 안내문을 바로 보내실 수 있습니다. 실제 발송은 지현님이 확인하신 뒤에 하세요.',
    ui.ButtonSet.OK_CANCEL);
  if (r3.getSelectedButton() !== ui.Button.OK) return;
  var contact = String(r3.getResponseText()).trim();

  var res = createDashboard_(org, manager, contact, '');
  if (!res.ok) { ui.alert('만들지 못했습니다', res.error || '', ui.ButtonSet.OK); return; }

  var matched = invites.filter(function (r) { return r.org === org && Number(r.allowed) !== 1; });
  ui.alert('담당자 현황 링크를 만들었습니다',
    '받는 곳: ' + res.org + '\n' +
    '담당자: ' + (manager || '—') + (contact ? ' · ' + contact : '') + '\n' +
    '묶이는 초대 링크: ' + matched.length + '개\n\n' +
    '현황 링크 (담당자에게만 보내세요):\n' + res.url + '\n\n' +
    '· 이 링크에는 이름·이메일·진행 상태만 보이고 점수·리포트는 보이지 않습니다.\n' +
    '· 담당자가 「나도 진단해 보기」로 본인 응시도 할 수 있습니다(허용인원 제외).',
    ui.ButtonSet.OK);
}

function createDashboard_(org, manager, contact, memo) {
  var orgT = String(org || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  if (!orgT) return { ok: false, error: '받는 곳(기관명)을 입력해 주세요.' };
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ensureDashboards_(ss);
  var taken = {};
  readDashboards_(sh).forEach(function (r) { taken[r.token] = 1; });
  var token;
  do { token = newInviteToken_(); } while (taken[token]);
  var url = dashUrl_(token);
  var mgrT = String(manager || '').trim().slice(0, 60);
  var conT = String(contact || '').trim().slice(0, 120);
  sh.appendRow([token, orgT, mgrT, conT, new Date(), '사용중', String(memo || '').trim().slice(0, 200)]);
  return { ok: true, org: orgT, token: token, url: url, manager: mgrT, contact: conT, status: '사용중' };
}

/* ============================================================
   관리자 발급 API — 웹 발급기(admin.html)와 시트 대화상자가 함께 쓴다
   ------------------------------------------------------------
   · admin_list  : 최근 초대 링크·담당자 현황 링크 목록
   · admin_create: 초대 링크(+담당자 현황 링크)를 한 번에 저장
   둘 다 ADMIN_KEY 가 맞아야만 실행하고, 틀리면
   { ok:false, error:'auth', message:'관리자 키가 올바르지 않습니다.' } 를 돌려준다.
   응답에는 응시자 개인정보·점수·코드가 담기지 않는다.
   ============================================================ */

/* 관리자 키 확인 — 길이와 모든 문자를 끝까지 비교한다(중간에 빠져나가지 않게) */
function adminKeyOk_(v) {
  var key = String(getSetting_('ADMIN_KEY') || '');
  var given = String(v == null ? '' : v).trim();
  if (!key || !given) return false;
  if (given.length !== key.length) return false;
  var diff = 0;
  for (var i = 0; i < key.length; i++) diff |= (key.charCodeAt(i) ^ given.charCodeAt(i));
  return diff === 0;
}

/* 초대 한 줄 요약 — usedIn 을 주면 codes 시트를 다시 읽지 않는다 */
function inviteBrief_(rec, usedIn) {
  var used = (usedIn == null) ? inviteUsedCount_(rec.token) : (Number(usedIn) || 0);
  var allowed = Number(rec.allowed) || 0;
  var exp = rec.expireAt ? new Date(rec.expireAt) : null;
  var expired = !!(exp && isFinite(exp.getTime()) && new Date().getTime() > exp.getTime());
  var full = (allowed <= 0) || (used >= allowed);
  var stopped = (String(rec.status || '').trim() === '중지');
  return {
    row: rec.row, token: rec.token, org: rec.org, kind: (allowed === 1) ? '개인' : '기관',
    allowed: allowed, used: used, remaining: Math.max(allowed - used, 0),
    state: stopped ? '중지' : expired ? '기한만료' : full ? '소진' : '사용중',
    status: String(rec.status || '사용중'),
    expiresText: inviteDateText_(rec.expireAt),
    expiresAt: rec.expireAt ? iso_(rec.expireAt) : '',
    createdAt: iso_(rec.createdAt), lastAt: iso_(rec.lastAt),
    memo: rec.memo || '', url: inviteUrl_(rec.token)
  };
}

/* 초대 + (체크 시) 담당자 현황 링크를 한 번에 만든다 */
/* 코드 일괄 발급 (웹 발급기 admin.html·외부 POST) — ADMIN_KEY 확인 후 codes 시트에 저장 */
function apiAdminBatchIssue_(d) {
  d = d || {};
  if (!adminKeyOk_(d.key)) return { ok: false, error: 'auth', message: '관리자 키가 올바르지 않습니다.' };
  try {
    return issueBatch_(d.org, d.count, d.prefix);
  } catch (e) {
    return { ok: false, error: 'server', message: String((e && e.message) ? e.message : e) };
  }
}

/* 초대 + (체크 시) 담당자 현황 링크를 한 번에 만든다 */
function apiAdminCreate_(d) {
  d = d || {};
  if (!adminKeyOk_(d.key)) return { ok: false, error: 'auth', message: '관리자 키가 올바르지 않습니다.' };

  var made = createInvite_(d.org, d.allowed, d.days, d.memo);
  if (!made.ok) return { ok: false, error: 'input', message: made.error };

  var out = {
    ok: true,
    invite: {
      org: made.org, token: made.token, url: made.url,
      allowed: made.allowed, used: 0, remaining: made.allowed,
      days: made.days, expiresAt: made.expiresAt, expiresText: made.expiresText,
      kind: (made.allowed === 1) ? '개인' : '기관', state: '사용중', status: '사용중'
    },
    dashboard: null,
    webUrl: webAdminUrl_()
  };
  if (d.dashboard) {
    var res = createDashboardFor_(made.org, d.manager, d.contact, d.memo);
    if (!res.ok) out.dashboardError = res.error || '현황 링크를 만들지 못했습니다.';
    else out.dashboard = res;
  }
  return out;
}

/* 같은 기관의 현황 링크가 이미 있으면 새로 만들지 않고 그 링크를 다시 안내한다
   (링크가 여러 개 생겨 담당자가 헷갈리는 일을 막는다) */
function createDashboardFor_(org, manager, contact, memo) {
  var orgT = String(org || '').replace(/\s+/g, ' ').trim();
  if (!orgT) return { ok: false, error: '받는 곳(기관명)을 입력해 주세요.' };
  var sh = ensureDashboards_(SpreadsheetApp.getActiveSpreadsheet());
  var list = readDashboards_(sh);
  for (var i = 0; i < list.length; i++) {
    if (String(list[i].org).trim() !== orgT) continue;
    if (String(list[i].status || '').trim() === '중지') continue;
    var mgr = list[i].manager, con = list[i].contact;
    var addMgr = manager && !mgr;
    var addCon = contact && !con;
    if (addMgr) { mgr = String(manager).trim().slice(0, 60); sh.getRange(list[i].row, DASH.MANAGER).setValue(mgr); }
    if (addCon) { con = String(contact).trim().slice(0, 120); sh.getRange(list[i].row, DASH.CONTACT).setValue(con); }
    return {
      ok: true, reused: true, org: orgT, token: list[i].token,
      url: dashUrl_(list[i].token), manager: mgr || '', contact: con || '',
      status: String(list[i].status || '사용중')
    };
  }
  var res = createDashboard_(orgT, manager, contact, memo);
  if (res.ok) res.reused = false;
  return res;
}

/* 기관별 참여 현황(이름 없이 숫자만) — 담당자 본인 응시는 뺀다 */
function orgCounts_(rows) {
  var map = {};
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    var org = String(r.org || '').trim();
    if (!org) continue;
    if (r.kind === '담당자') continue;
    if (!map[org]) map[org] = { used: 0, done: 0, progress: 0, none: 0 };
    map[org].used++;
    if (r.status === '완료') map[org].done++;
    else if (r.status === '진행중') map[org].progress++;
    else map[org].none++;
  }
  return map;
}

/* codes 시트 요약 — 기관별 발급·사용 현황(개인정보 없이 숫자만) */
function codeSummaryOf_(codes) {
  var out = { total: 0, unused: 0, progress: 0, done: 0, stopped: 0, orgs: [] };
  var map = {};
  for (var i = 0; i < codes.length; i++) {
    var r = codes[i];
    if (!r.code) continue;
    out.total++;
    var st = r.status;
    if (st === '완료') out.done++;
    else if (st === '진행중') out.progress++;
    else if (st === '중지') out.stopped++;
    else out.unused++;
    if (r.kind === '담당자') continue;
    var org = String(r.org || '').trim() || '(회사명 없음)';
    if (!map[org]) map[org] = { org: org, total: 0, unused: 0, progress: 0, done: 0, stopped: 0, lastAt: '' };
    var o = map[org];
    o.total++;
    if (st === '완료') o.done++;
    else if (st === '진행중') o.progress++;
    else if (st === '중지') o.stopped++;
    else o.unused++;
    var t = r.savedAt || r.startedAt || r.doneAt || r.reqAt || '';
    var ti = t ? new Date(t).getTime() : 0;
    var li = o.lastAt ? new Date(o.lastAt).getTime() : 0;
    if (ti && ti > li) o.lastAt = iso_(t);
  }
  var orgs = [];
  for (var k in map) if (Object.prototype.hasOwnProperty.call(map, k)) orgs.push(map[k]);
  orgs.sort(function (a, b) {
    var tb = b.lastAt ? new Date(b.lastAt).getTime() : 0;
    var ta = a.lastAt ? new Date(a.lastAt).getTime() : 0;
    if (tb !== ta) return tb - ta;
    return b.total - a.total;
  });
  out.orgs = orgs.slice(0, 12);
  out.orgCount = orgs.length;
  return out;
}

/* 최근 발급 목록 — 개인정보 없이 링크·상태만 */
function apiAdminList_(d) {
  d = d || {};
  if (!adminKeyOk_(d.key)) return { ok: false, error: 'auth', message: '관리자 키가 올바르지 않습니다.' };
  var limit = parseInt(d.limit, 10);
  if (!limit || limit < 1) limit = 20;
  if (limit > 100) limit = 100;

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var codes = readCodesLite_(ensureCodes_(ss));

  var usedByToken = {};
  for (var i = 0; i < codes.length; i++) {
    var k = String(codes[i].invite || '').trim().toLowerCase();
    if (k) usedByToken[k] = (usedByToken[k] || 0) + 1;
  }
  var byOrg = orgCounts_(codes);

  var allInvites = readInvites_(ensureInvites_(ss)).map(function (r) {
    return inviteBrief_(r, usedByToken[String(r.token).toLowerCase()] || 0);
  });
  /* 최신이 위로 — 같은 시각이면 시트 아래쪽(나중에 추가된 행)이 먼저 온다 */
  allInvites.sort(function (a, b) {
    var ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    var tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    if (tb !== ta) return tb - ta;
    return (b.row || 0) - (a.row || 0);
  });

  var allDash = readDashboards_(ensureDashboards_(ss)).map(function (r) {
    var c = byOrg[String(r.org || '').trim()] || { used: 0, done: 0, progress: 0, none: 0 };
    return {
      row: r.row, token: r.token, org: r.org, manager: r.manager || '', contact: r.contact || '',
      status: r.status || '사용중', createdAt: iso_(r.createdAt), memo: r.memo || '',
      url: dashUrl_(r.token),
      people: { used: c.used, done: c.done, progress: c.progress, none: c.none }
    };
  });
  allDash.sort(function (a, b) {
    var ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    var tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    if (tb !== ta) return tb - ta;
    return (b.row || 0) - (a.row || 0);
  });

  var active = 0;
  for (var j = 0; j < allInvites.length; j++) if (allInvites[j].state === '사용중') active++;

  return {
    ok: true,
    now: iso_(new Date()),
    base: inviteBaseUrl_(),
    webUrl: webAdminUrl_(),
    defaultDays: Number(getSetting_('INVITE_DAYS') || 14) || 14,
    totals: { invites: allInvites.length, active: active, dashboards: allDash.length },
    codeSummary: codeSummaryOf_(codes),
    invites: allInvites.slice(0, limit),
    dashboards: allDash.slice(0, limit)
  };
}

function dashListJson_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ensureDashboards_(ss);
  var rows = readDashboards_(sh);
  var out = rows.map(function (r) {
    return {
      row: r.row, org: r.org, manager: r.manager, contact: r.contact,
      url: dashUrl_(r.token), status: r.status || '사용중'
    };
  });
  out.sort(function (a, b) { return b.row - a.row; });
  return JSON.stringify({ ok: true, rows: out });
}

function menuListDashboards() {
  var html = HtmlService.createHtmlOutput(dashListHtml_()).setWidth(900).setHeight(560);
  SpreadsheetApp.getUi().showModalDialog(html, '담당자 현황 링크');
}

function dashListHtml_() {
  var data = { ok: true, rows: [] };
  try { data = JSON.parse(dashListJson_()); } catch (e) {}
  var rows = data.rows || [];
  var h = '<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8">' + inviteDialogCss_() + '</head><body><div class="wrap">';
  h += '<h2>담당자 현황 링크</h2>';
  h += '<p class="hint">담당자에게 보내는 링크입니다. 이름·이메일·진행 상태만 보이고 <b>점수·리포트·응답은 보이지 않습니다.</b> 초대 링크와는 별개 주소입니다.</p>';
  h += '<table><thead><tr><th>받는 곳</th><th>담당자</th><th>연락처</th><th>상태</th><th>현황 링크</th></tr></thead><tbody>';
  if (!rows.length) h += '<tr><td colspan="5" class="empty">아직 만든 현황 링크가 없습니다.<br>메뉴 「담당자 현황 링크 만들기…」로 만드세요.</td></tr>';
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    h += '<tr><td class="org"><b>' + esc_(r.org) + '</b></td>';
    h += '<td>' + esc_(r.manager || '—') + '</td>';
    h += '<td>' + esc_(r.contact || '—') + '</td>';
    h += '<td>' + inviteBadge_(r.status === '중지' ? '중지' : '사용중') + '</td>';
    h += '<td class="url"><input readonly value="' + esc_(r.url) + '" onclick="this.select()"></td></tr>';
  }
  h += '</tbody></table>';
  h += '<p class="foot">· 사용을 중지하려면 dashboards 시트에서 그 행을 고른 뒤 메뉴 「선택한 현황: 사용중지 / 재개」를 실행하세요.</p>';
  h += '<div class="closebar"><button onclick="google.script.host.close()">닫기</button></div>';
  h += '</div></body></html>';
  return h;
}

function currentDashRow_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ensureDashboards_(ss);
  if (ss.getActiveSheet().getName() !== SHEET_DASHBOARDS) return null;
  var row = sh.getActiveRange().getRow();
  if (row < 2) return null;
  var list = readDashboards_(sh);
  for (var i = 0; i < list.length; i++) if (list[i].row === row) return { sh: sh, rec: list[i] };
  return null;
}

function needDashRow_(title) {
  var ui = SpreadsheetApp.getUi();
  var ctx = currentDashRow_();
  if (ctx) return ctx;
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ss.setActiveSheet(ensureDashboards_(ss));
  ui.alert(title, 'dashboards 시트를 열었습니다.\n바꿀 현황 링크의 행(2행부터)을 먼저 클릭한 뒤 메뉴를 다시 실행해 주세요.', ui.ButtonSet.OK);
  return null;
}

function menuToggleDashboard() {
  var ui = SpreadsheetApp.getUi();
  var ctx = needDashRow_('현황 링크 사용중지 / 재개');
  if (!ctx) return;
  var rec = ctx.rec;
  if (rec.status === '중지') {
    ctx.sh.getRange(rec.row, DASH.STATUS).setValue('사용중');
    ui.alert('현황 링크 재개', rec.org + '\n상태: 사용중\n이제 담당자가 다시 열 수 있습니다.', ui.ButtonSet.OK);
    return;
  }
  var res = ui.alert('현황 링크 사용중지',
    rec.org + (rec.manager ? ' · ' + rec.manager : '') + '\n\n이 현황 링크를 중지할까요?\n담당자가 더 이상 진행 현황을 볼 수 없습니다. (응시자 코드·초대 링크는 그대로)',
    ui.ButtonSet.OK_CANCEL);
  if (res !== ui.Button.OK) return;
  ctx.sh.getRange(rec.row, DASH.STATUS).setValue('중지');
  ui.alert('사용중지', rec.org + ' 현황 링크를 중지했습니다.', ui.ButtonSet.OK);
}

/* 담당자에게 보낼 안내문 — 보내지는 않고 문안만 보여 준다 */
function dashboardNoticeText_(rec) {
  var links = readInvites_(ensureInvites_(SpreadsheetApp.getActiveSpreadsheet())).filter(function (r) {
    return r.org === rec.org && Number(r.allowed) !== 1;
  });
  var lines = [];
  lines.push('안녕하세요, ' + (rec.manager || '담당자') + '님.');
  lines.push('휴먼코칭앤컨설팅(주) 이지현입니다.');
  lines.push('');
  lines.push(rec.org + ' U-ACE 생애설계 진단(다시, 에이스)을 아래 링크로 진행해 주세요.');
  lines.push('');
  if (links.length) {
    for (var i = 0; i < links.length; i++) {
      var ev = inviteEval_(links[i]);
      lines.push('■ 응시자용 초대 링크 (' + links[i].org + ' · 허용 ' + links[i].allowed + '명 · ' + ev.expiresText + ')');
      lines.push(inviteUrl_(links[i].token));
      lines.push('');
    }
  } else {
    lines.push('■ 응시자용 초대 링크');
    lines.push('(아직 이 기관명으로 만든 초대 링크가 없습니다. 초대 링크를 먼저 만들어 주세요.)');
    lines.push('');
  }
  lines.push('응시자는 링크를 열고 이름·이메일·휴대폰을 입력하고 동의하면, 인증 코드를 메일로 받아 바로 시작합니다.(약 15분, 중간 저장 가능)');
  lines.push('');
  lines.push('■ 접속이 안 될 때 (회사 PC·사내 보안망)');
  lines.push('회사 PC(사내 보안망)에서 화면이나 문항이 열리지 않을 경우, 사내 와이파이를 끄고 스마트폰 모바일 데이터(LTE/5G)로 접속해 주세요.');
  lines.push('현황 화면(아래 담당자 현황 링크)도 같은 이유로 회사 PC에서 목록이 열리지 않을 수 있으니, 그때도 스마트폰 모바일 데이터로 열어 보세요.');
  lines.push('화면은 열리는데 문항·명단이 불러와지지 않는 경우도 회사에서 구글(script.google.com) 접속을 막아 둔 탓입니다. 집 PC에서 같은 링크로 응시하실 수 있고, 중간에 저장되므로 기기를 바꾸어 이어서 하셔도 됩니다.');
  lines.push('응시자분들께 배포하실 때 이 접속 안내도 함께 전달해 주세요. 기관 정보보안팀에 uace-life.humancnc.com 과 script.google.com 의 허용 등록을 요청하시면 더 편합니다.');
  lines.push('');
  lines.push('■ 담당자 현황 링크');
  lines.push(dashUrl_(rec.token));
  lines.push('누가 했는지·안 했는지와 진행 상태만 보실 수 있고, 개인 점수·결과는 보이지 않습니다.');
  lines.push('');
  lines.push('■ 유의 사항');
  lines.push('· 위 링크는 외부에 공개하지 마세요.');
  lines.push('· 인원이 차거나 기한이 지나면 저에게 연락 주시면 늘려 드립니다.');
  lines.push('· 담당자님도 현황 화면의 「나도 진단해 보기」로 직접 받아 보실 수 있습니다.');
  lines.push('');
  lines.push('문의: jeehyunlee@humancnc.com · 휴먼코칭앤컨설팅(주) 이지현');
  return lines.join('\n');
}

function menuDashboardNotice() {
  var ctx = needDashRow_('담당자 안내문');
  if (!ctx) return;
  var txt = dashboardNoticeText_(ctx.rec);
  var html = '<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8">' + inviteDialogCss_() + '</head><body><div class="wrap">'
    + '<h2>담당자 안내문 (문안)</h2>'
    + '<p class="hint">아래 문안을 그대로 복사해 담당자에게 보내세요. <b>자동 발송은 하지 않습니다</b> — 보내기 전에 지현님이 확인하세요.</p>'
    + '<textarea readonly style="width:100%;height:360px;border:1px solid #DDE1E6;border-radius:8px;padding:10px;font-family:inherit;font-size:12.5px;line-height:1.7;color:#25262B">' + esc_(txt) + '</textarea>'
    + '<div class="closebar"><button onclick="google.script.host.close()">닫기</button></div>'
    + '</div></body></html>';
  SpreadsheetApp.getUi().showModalDialog(HtmlService.createHtmlOutput(html).setWidth(640).setHeight(560), '담당자 안내문');
}

function menuOpenDashboards() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ss.setActiveSheet(ensureDashboards_(ss));
}

/* ============================================================
   보안 점검 · 관리자 키 새로 만들기 · 오래된 응시자 정리
   ============================================================ */
function menuSecurityCheck() {
  var ui = SpreadsheetApp.getUi();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var lines = [];

  var key = String(getSetting_('ADMIN_KEY') || '');
  var fromProp = !!scriptProp_('ADMIN_KEY');
  lines.push('· 관리자 키: ' + (fromProp ? '스크립트 속성(PropertiesService) 보관' : 'settings 시트 보관') +
    ' · ' + key.length + '자 ' + (key.length >= 24 ? 'OK' : '△ 24자 이상 권장'));

  try {
    var file = DriveApp.getFileById(ss.getId());
    var acc = String(file.getSharingAccess());
    var name = ({ PRIVATE: '비공개(초대된 사람만)', DOMAIN_WITH_LINK: '도메인 사용자 링크',
      ANYONE_WITH_LINK: '링크가 있는 모든 사용자', ANYONE: '공개' })[acc] || acc;
    lines.push('· 시트 공유 범위: ' + name + (acc === 'PRIVATE' ? ' OK' : ' △ 개별 계정 공유만 권장'));
  } catch (e) {
    lines.push('· 시트 공유 범위: 확인 불가 (' + String((e && e.message) ? e.message : e).slice(0, 60) + ')');
  }

  var inv = readInvites_(ensureInvites_(ss));
  var boards = readDashboards_(ensureDashboards_(ss));
  var codesSh = ensureCodes_(ss);
  var codeRows = Math.max(codesSh.getLastRow() - 1, 0);
  lines.push('· 초대 링크 ' + inv.length + '개 · 현황 링크 ' + boards.length + '개 · 발급 코드 ' + codeRows + '건');
  lines.push('· 링크 주소에 담기는 값: 초대토큰·현황토큰뿐 (이메일·이름·코드는 URL에 넣지 않음)');
  lines.push('· 알림: ' + alertTo_() + ' · ' + alertMode_());
  lines.push('· 모든 통신 HTTPS: GitHub Pages · Apps Script(/exec) 기본');
  lines.push('');
  lines.push('＊ 시트를 통째로 공유하면 응답 전부가 노출됩니다. 개별 계정 공유만 쓰세요.');
  ui.alert('보안 점검', lines.join('\n'), ui.ButtonSet.OK);
}

function menuRotateAdminKey() {
  var ui = SpreadsheetApp.getUi();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var res = ui.alert('관리자 키 다시 만들기',
    '새 24자 키를 만들어 settings 시트에 저장합니다.\n' +
    '지금까지 만든 관리자링크(?code=…&admin=…)는 새 키로 바꾸지 않는 한 열리지 않게 되며, codes 시트의 [관리자링크] 열도 새 키로 다시 채웁니다.\n\n계속할까요?',
    ui.ButtonSet.OK_CANCEL);
  if (res !== ui.Button.OK) return;

  var sh = ensureSettings_(ss);
  var key = newAdminKey_();
  var last = sh.getLastRow();
  var done = false;
  for (var r = 2; r <= last; r++) {
    if (String(sh.getRange(r, 1).getValue()).trim() === 'ADMIN_KEY') {
      sh.getRange(r, 2).setValue(key); done = true; break;
    }
  }
  if (!done) sh.appendRow(['ADMIN_KEY', key]);
  SETTING_CACHE_ = {};

  var cs = ensureCodes_(ss);
  var cl = cs.getLastRow();
  if (cl >= 2) {
    var codes = cs.getRange(2, COL.CODE, cl - 1, 1).getValues();
    var links = [];
    for (var i = 0; i < codes.length; i++) {
      var c = cleanCode_(codes[i][0]);
      links.push([c ? adminLinkFor_(c) : '']);
    }
    cs.getRange(2, COL.LINK, links.length, 1).setValues(links);
  }
  var extra = scriptProp_('ADMIN_KEY') ? '\n\n※ 스크립트 속성에 ADMIN_KEY가 들어 있어 실제로는 그 값이 쓰입니다. 새로 쓰려면 속성을 지우세요.' : '';
  ui.alert('관리자 키 변경 완료', '새 키: ' + key + '\n\nsettings 시트에 저장하고 [관리자링크] 열을 다시 채웠습니다.' + extra, ui.ButtonSet.OK);
}

/* 개인정보 보유기간 — 오래된 응시자 기록의 이름·연락처·응답을 지운다(행은 남겨 집계 유지) */
function menuPurgeOld() {
  var ui = SpreadsheetApp.getUi();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var r = ui.prompt('오래된 응시자 정리(개인정보 삭제)',
    '며칠이 지난 기록의 개인정보를 지울까요? (기본 90일)\n' +
    '· 성명·이메일·연락처·응답 내용을 지우고 상태를 「정리됨」으로 바꿉니다.\n' +
    '· 진행중인 건은 건너뜁니다. 행은 남겨 발급수·현황 집계는 그대로입니다.',
    ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  var days = parseInt(String(r.getResponseText()).replace(/[^0-9]/g, ''), 10);
  if (!days || days < 1) { ui.alert('일수를 확인해 주세요.'); return; }

  var sh = ensureCodes_(ss);
  var last = sh.getLastRow();
  if (last < 2) { ui.alert('지울 기록이 없습니다.'); return; }
  var vals = sh.getRange(2, 1, last - 1, CODE_HEADERS.length).getValues();
  var cutoff = new Date().getTime() - days * 86400000;
  var n = 0;
  for (var i = 0; i < vals.length; i++) {
    var st = String(vals[i][COL.STATUS - 1] || '').trim();
    if (st === '진행중') continue;
    if (st === '정리됨') continue;
    var base = vals[i][COL.DONE - 1] || vals[i][COL.SAVED - 1] || vals[i][COL.STARTED - 1] || vals[i][COL.REQ - 1];
    if (!base) continue;
    var t = new Date(base).getTime();
    if (!isFinite(t) || t > cutoff) continue;
    var row = i + 2;
    sh.getRange(row, COL.NAME).setValue('');
    sh.getRange(row, COL.EMAIL).setValue('');
    sh.getRange(row, COL.PHONE).setValue('');
    sh.getRange(row, COL.ANS).setValue('');
    sh.getRange(row, COL.LINK).setValue('');
    sh.getRange(row, COL.STATUS).setValue('정리됨');
    n++;
  }
  logEvent_('정리', '', '', days + '일 경과 ' + n + '건 개인정보 삭제');
  ui.alert('정리 완료', n + '건의 이름·이메일·연락처·응답을 지웠습니다.\n(행과 발급수는 그대로 둡니다.)', ui.ButtonSet.OK);
}

function menuHelp() {
  var ui = SpreadsheetApp.getUi();
  ui.alert('U-ACE 생애설계 진단 관리 · 사용 안내',
    '1) 초대 링크 만들기… (권장)\n   받는 곳/받는 분 + 허용인원 + 기한(기본 14일)을 넣으면 ?invite= 링크가 생깁니다.\n   그 링크로 들어온 사람이 이름·이메일·휴대폰을 남기면 코드가 그 자리에서 만들어져 메일로 가고, 지현님께도 알림 메일이 옵니다.\n   개인에게 보낼 때는 이름 + 허용 1명.\n\n' +
    '2) 초대 링크 목록 / 선택한 초대: 허용인원·기한·중지\n   invites 시트에서 행을 고른 뒤 메뉴를 실행합니다. 이미 발급된 코드는 건드리지 않습니다.\n   허용인원이 차면 [소진], 기한이 지나면 [기한만료]로 표시되고 새 신청만 막힙니다.\n\n' +
    '3) 담당자 현황 링크 만들기…\n   기관명을 넣으면 ?dash= 링크가 생깁니다. 담당자는 이름·이메일·진행 상태만 보고 점수·리포트는 보지 못합니다.\n   담당자가 「나도 진단해 보기」로 본인 응시도 할 수 있습니다(허용인원 제외).\n\n' +
    '4) 코드를 잃어버렸을 때\n   같은 이메일로 다시 신청하면 기존 미사용 코드를 재안내합니다.\n   codes 시트에서 행을 골라 [선택한 행 코드 재발송]을 실행하면 [재발송] 열에 시각·횟수가 적힙니다(하루 3회까지).\n\n' +
    '5) 코드 일괄 발급 / 명단에 코드 채우기 / 안내 이메일 일괄 발송\n   예전 방식도 그대로 쓸 수 있습니다(명단을 미리 아는 교육·행사에 편합니다).\n\n' +
    '6) 알림\n   settings 시트의 알림수신(기본 jhlee@huntech.biz)과 알림방식(건마다 / 하루요약 / 끄기)을 따릅니다.\n   하루요약은 다음 발급 때 이전 건을 묶어 보내거나, [발급 알림 요약 지금 보내기]로 바로 보냅니다.\n\n' +
    '7) 열람 기간\n   완료 후 기본 7일(EXPIRE_DAYS). [완료 건 열람 기간 연장…]으로 건별 변경, [관리자링크]로 언제든 리포트를 엽니다(지현님 전용).',
    ui.ButtonSet.OK);
}
