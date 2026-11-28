/**
 * 정년퇴직 준비도 진단 · 응답 수집용 Google Apps Script
 * 웹앱(documents/retirement-readiness/index.html)의 [설정]에서 응답을 구글 시트로 모을 때 사용합니다.
 *
 * 설치 순서
 * 1) 응답을 모을 구글 시트를 새로 만들고, 시트 이름을 'responses'로 바꿉니다.
 * 2) 시트 메뉴에서 확장 프로그램 → Apps Script 를 엽니다.
 * 3) 이 파일의 내용을 모두 붙여넣고 저장합니다.
 * 4) 배포 → 새 배포 → 유형 '웹 앱'
 *    - 실행 계정: 나
 *    - 액세스 권한: 모든 사용자 (익명 포함)
 * 5) 배포 후 나오는 웹 앱 URL( .../exec )을 복사해
 *    웹앱 [설정]의 'Apps Script 웹앱 URL'에 붙여넣고 '제출 시 자동 전송'을 켭니다.
 *
 * 참고: 웹앱은 CORS 응답을 읽지 않으므로(mode: 'no-cors') 전송 성공 여부는
 *       웹앱 화면이 아니라 이 시트에 행이 쌓이는지로 확인합니다.
 */

var SHEET_NAME = 'responses';

var HEADERS = [
  '제출시각', '성명', '소속/부서', '이메일', '연락처', '마케팅 동의', '연령', '성별', '퇴직 예정',
  '종합 준비도', '준비 유형',
  '직업/일', '자기계발', '가족·사회관계', '건강', '여가', '자산관리',
  '중요도(직업/일)', '중요도(자기계발)', '중요도(가족·사회관계)', '중요도(건강)', '중요도(여가)', '중요도(자산관리)',
  '1순위 진로', '2순위 진로', '응답 원문(JSON)'
];

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    var d = JSON.parse(raw);
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sh = ss.getSheetByName(SHEET_NAME);
    if (!sh) {
      sh = ss.insertSheet(SHEET_NAME);
    }
    if (sh.getLastRow() === 0) {
      sh.appendRow(HEADERS);
      sh.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold').setBackground('#EEF3FA');
      sh.setFrozenRows(1);
    }
    var scores = d.scores || [];
    var importance = d.importance || [];
    sh.appendRow([
      d.submittedAt || new Date(),
      d.name || '',
      d.org || '',
      d.email || '',
      d.phone || '',
      d.marketing ? '동의' : '',
      d.age || '',
      d.gender || '',
      d.retire || '',
      d.overall || '',
      d.type || '',
      scores[0], scores[1], scores[2], scores[3], scores[4], scores[5],
      importance[0], importance[1], importance[2], importance[3], importance[4], importance[5],
      d.career1 || '',
      d.career2 || '',
      raw
    ]);
    return ContentService.createTextOutput(JSON.stringify({ ok: true }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  } finally {
    lock.releaseLock();
  }
}

function doGet() {
  return ContentService.createTextOutput('정년퇴직 준비도 진단 응답 수집 엔드포인트가 실행 중입니다.');
}
