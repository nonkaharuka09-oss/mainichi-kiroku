/**
 * はるか式　まいにち記録　― 先生のスプレッドシート用プログラム
 *
 * 受講生さんのアプリで「先生に送る」を押すと、このスプレッドシートに記録がたまります。
 * 食事の写真は、先生のGoogleドライブの「まいにち記録_写真」フォルダに保存されます。
 *
 * ▼ 最初に1回だけ変えるところ
 *   下の ADMIN_KEY の 'ここにあいことば' を、先生だけが知っている言葉に変えてください。
 *   （管理ページで記録を見る時に使います。半角の英数字で8文字以上がおすすめです）
 */
const ADMIN_KEY = 'ここにあいことば';

/* ここから下は、変えなくて大丈夫です */
const APP_TOKEN = 'mainichi-kiroku-2026';
const PHOTO_FOLDER = 'まいにち記録_写真';
const SHEETS = {
  students: { name: '受講生', head: ['登録・更新日時', 'ニックネーム', 'フルネーム', '生年月日', '身長(cm)', 'スタートの日', 'スタート体重(kg)', 'スタート体脂肪率(%)', '目標体重(kg)', '同意した日時', '受講生ID'] },
  days: { name: '毎日の記録', head: ['受信日時', '日付', 'ニックネーム', '体重(kg)', '体脂肪率(%)', '水分', 'お通じ', '睡眠', 'お風呂', '体の変化', '朝', '昼', '夜', '間食', 'できたこと', '今日の気持ち', 'コメント', '写真', '報告の文章', '受講生ID', 'キー'] }
};

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const d = JSON.parse(e.postData.contents);
    if (d.token !== APP_TOKEN || !d.studentId) return out_({ ok: false, error: 'bad request' });
    const ss = SpreadsheetApp.getActive();
    ensureSheets_(ss);
    const now = new Date();
    if (d.type === 'register') {
      const p = d.profile || {};
      upsert_(ss.getSheetByName(SHEETS.students.name), d.studentId,
        [now, p.nickname, p.fullname, p.birth, num_(p.height), p.startDate, num_(p.startWeight), num_(p.startFat), num_(p.goalWeight), p.consentAt || '', d.studentId]);
      return out_({ ok: true });
    }
    if (d.type === 'day') {
      const urls = Object.assign({}, d.photoUrls || {});
      if (d.photos && d.photos.length) {
        const folder = folder_();
        d.photos.forEach(ph => {
          const m = String(ph.data).match(/^data:(image\/\w+);base64,(.*)$/);
          if (!m) return;
          const blob = Utilities.newBlob(Utilities.base64Decode(m[2]), m[1], `${d.date}_${d.nickname}_${ph.meal}_${ph.id.slice(-4)}.jpg`);
          urls[ph.id] = folder.createFile(blob).getUrl();
        });
      }
      const f = d.fields || {};
      const photoCell = Object.values(urls).join('\n');
      upsert_(ss.getSheetByName(SHEETS.days.name), d.studentId + '|' + d.date,
        [now, d.date, d.nickname, num_(d.weight), num_(d.fat), f.water || '', f.bowel || '', f.sleep || '', f.bath || '', f.body || '',
          f.breakfast || '', f.lunch || '', f.dinner || '', f.snack || '', f.checks || '', f.mood || '', f.comment || '', photoCell, d.text || '', d.studentId, d.studentId + '|' + d.date]);
      return out_({ ok: true, photoUrls: urls });
    }
    return out_({ ok: false, error: 'unknown type' });
  } catch (err) {
    return out_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

/** 管理ページが、全員の記録を読みこむ時に使います（あいことばが必要です） */
function doGet(e) {
  const key = e && e.parameter && e.parameter.key;
  if (!key || ADMIN_KEY === 'ここにあいことば' || key !== ADMIN_KEY) return out_({ ok: false, error: 'あいことばが違います' });
  const ss = SpreadsheetApp.getActive();
  ensureSheets_(ss);
  const read = def => {
    const sh = ss.getSheetByName(def.name);
    const n = sh.getLastRow() - 1;
    if (n < 1) return [];
    return sh.getRange(2, 1, n, def.head.length).getDisplayValues();
  };
  const students = read(SHEETS.students).map(r => ({ nickname: r[1], fullname: r[2], birth: r[3], height: r[4], startDate: r[5], startWeight: r[6], startFat: r[7], goal: r[8], consentAt: r[9], id: r[10], updatedAt: r[0] }));
  const days = read(SHEETS.days).map(r => ({ receivedAt: r[0], date: r[1], nickname: r[2], photos: r[17] ? r[17].split('\n') : [], text: r[18], id: r[19] }));
  return out_({ ok: true, students, days, at: new Date().toISOString() });
}

/** 動作の確認用（スプレッドシートの準備だけをします） */
function setup() {
  ensureSheets_(SpreadsheetApp.getActive());
  folder_();
}

function ensureSheets_(ss) {
  Object.values(SHEETS).forEach(def => {
    let sh = ss.getSheetByName(def.name);
    if (!sh) sh = ss.insertSheet(def.name);
    if (sh.getLastRow() === 0) {
      sh.appendRow(def.head);
      sh.setFrozenRows(1);
      sh.getRange(1, 1, 1, def.head.length).setFontWeight('bold').setBackground('#FCEEF3');
    }
  });
  const first = ss.getSheets()[0];
  if (first.getName() === 'シート1' && first.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(first);
}
function upsert_(sh, key, row) {
  const keyCol = row.length;
  const last = sh.getLastRow();
  if (last > 1) {
    const hit = sh.getRange(2, keyCol, last - 1, 1).createTextFinder(key).matchEntireCell(true).findNext();
    if (hit) { sh.getRange(hit.getRow(), 1, 1, row.length).setValues([row]); return; }
  }
  sh.appendRow(row);
}
function folder_() {
  const it = DriveApp.getFoldersByName(PHOTO_FOLDER);
  return it.hasNext() ? it.next() : DriveApp.createFolder(PHOTO_FOLDER);
}
function num_(v) { const n = parseFloat(v); return isNaN(n) ? '' : n; }
function out_(obj) { return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON); }
