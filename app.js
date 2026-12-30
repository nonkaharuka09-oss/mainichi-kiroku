/* はるか式　まいにち記録
   記録はこのスマホの中（IndexedDB）だけに保存します。
   外に出るのは、本人が「先生に送る」「バックアップ」を押した時だけです。 */
'use strict';

/* ---------------- 基本 ---------------- */
const APP_VERSION = '1.9.1';
/* 先生の公式LINE（受講生さんは入力しません。ここに先生のURLを入れておきます） */
const TEACHER_LINE_URL = 'https://lin.ee/tQS1mSA1';
/* 先生のGoogleスプレッドシート（受けとり口のURL）。入っている時は「先生に送る」でここに直接届きます。
   空の時は、これまでどおりLINEで送る形になります。 */
const SHEET_URL = 'https://script.google.com/macros/s/AKfycbyEPH2m2bMT8TEjQKmrcqrp1pzLDnn4dHmmUiXa220efn1FSnPqHKbq-iGOKdopGB-j/exec';
const APP_TOKEN = 'mainichi-kiroku-2026';
const sheetMode = () => !!SHEET_URL;
const lineURL = () => TEACHER_LINE_URL || (S.settings.profile && S.settings.profile.lineUrl) || '';
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const WD = ['日', '月', '火', '水', '木', '金', '土'];
const pad = n => String(n).padStart(2, '0');
const keyOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const todayKey = () => keyOf(new Date());
const addDays = (k, n) => { const d = parseKey(k); d.setDate(d.getDate() + n); return keyOf(d); };
const daysBetween = (a, b) => Math.round((parseKey(b) - parseKey(a)) / 86400000);
const jpDate = k => { const d = parseKey(k); return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日（${WD[d.getDay()]}）`; };
const mdDate = k => { const d = parseKey(k); return `${d.getMonth() + 1}月${d.getDate()}日（${WD[d.getDay()]}）`; };
const MINUS = '\u2212';
const signed = (v, digits) => (v > 0 ? '+' : v < 0 ? MINUS : '±') + Math.abs(v).toFixed(digits);
const fmtL = ml => (ml / 1000).toFixed(1) + 'L';

/* ---------------- 1日のカロリーの目安 ----------------
   厚生労働省「日本人の食事摂取基準」の考え方（参考：先生が選んだ必要エネルギー量の計算）。受講生さんは女性の前提。
   ・BMI 25未満：基礎代謝基準値 × 体重 × 活動量
   ・BMI 25以上：肥満の人向けの式
   痩せたい時の目安：目標の日までに目標体重になる量（脂肪1kg＝7,200kcal）。基礎代謝より下にはしない */
const ACTIVITY = [
  { v: 1, label: 'レベルⅠ（ふつう）', desc: '座っていることが多い。家事や移動で歩くくらい' },
  { v: 2, label: 'レベルⅡ（よく動く）', desc: '立ち仕事・よく歩く仕事。または運動の習慣がある' },
  { v: 3, label: 'レベルⅢ（とてもよく動く）', desc: '力仕事。または毎日ハードな運動をしている' }];
const BMR_BASE_F = [[18, 29, 22.1], [30, 49, 21.9], [50, 64, 20.7], [65, 74, 20.7], [75, 200, 20.7]];
const PAL = { 1: 1.5, 2: 1.75, 3: 2 }, PAL_OB_F = { 1: 1.16, 2: 1.27, 3: 1.44 };
function energyInfo(weight, onKey) {
  const p = S.settings.profile; if (!p || !weight) return null;
  const age = calcAge(p.birth, onKey), h = Number(p.height), lv = Number(p.activity) || 1;
  if (!age || age < 18 || !h) return null;
  const bmi = weight / ((h / 100) ** 2);
  let keep;
  if (bmi < 25) keep = BMR_BASE_F.find(b => age >= b[0] && age <= b[1])[2] * weight * PAL[lv];
  else keep = 448 - 7.95 * age + PAL_OB_F[lv] * (11.4 * weight + 619 * (h / 100));
  const bmr = keep / PAL[lv];
  const goal = Number(p.goalWeight) || null, gd = p.goalDate || null;
  let target = null, days = null, floored = false;
  if (goal && weight > goal) {
    if (gd && gd > onKey) {
      days = Math.round((new Date(gd) - new Date(onKey)) / 864e5);
      target = keep - (weight - goal) * 7200 / days;
    } else if (!gd) {
      const g = BMR_BASE_F.find(b => age >= b[0] && age <= b[1])[2];
      target = (goal / ((h / 100) ** 2) < 25) ? g * goal * PAL[lv] : keep; // 目標体重の人がキープする量
    }
    if (target != null && target < bmr) { target = bmr; floored = true; }
  }
  const r10 = v => Math.round(v / 10) * 10;
  return { keep: r10(keep), bmr: r10(bmr), target: target != null ? r10(target) : null, floored, days, goal, gd, lv, bmi };
}
const kcal = v => v.toLocaleString('ja-JP');
function energyLine(r) {
  const w = r.weight != null ? r.weight : (prevWithWeight(r.date) || {}).weight;
  const e = energyInfo(w, r.date); if (!e) return null;
  return `1日の目安 ${e.target ? kcal(e.target) + 'kcal（キープ ' + kcal(e.keep) + '・基礎代謝 ' + kcal(e.bmr) + '）' : kcal(e.keep) + 'kcal（キープ）'}`;
}
function renderEnergy(r) {
  const w = r.weight != null ? r.weight : (prevWithWeight(S.date) || {}).weight;
  const e = energyInfo(w, S.date); if (!e) return '';
  const lvl = ACTIVITY.find(a => a.v === e.lv).label.replace(/（.*）/, '');
  const how = e.target == null ? '今の体重をキープする量です'
    : e.gd ? `${jpDate(e.gd)}に${e.goal}kgになるペースです（あと${e.days}日）`
    : `${e.goal}kgの人がキープする量です`;
  return `<div class="kcalbox">
    <div class="kcal-cap">🍚 あなたの1日の目安</div>
    <div class="kcal-num">${kcal(e.target || e.keep)}<span>kcal</span></div>
    <div class="kcal-how">${how}</div>
    ${e.floored ? '<div class="kind">このペースは少し急ぎすぎなので、体を守るために基礎代謝の量にしています。目標の日を先にすると、無理なく食べながら痩せられます。</div>' : ''}
    <div class="kcal-rows">
      ${e.target ? `<div><span>今の体重をキープする量</span><b>${kcal(e.keep)}kcal</b></div>` : ''}
      <div><span>基礎代謝（これより下げない）</span><b>${kcal(e.bmr)}kcal</b></div>
    </div>
    <div class="kcal-note">体重 ${w.toFixed(2)}kg・活動量 ${lvl}で計算しています。${e.gd ? '' : '「設定」で目標の日を入れると、その日に向けた量になります。'}</div>
  </div>`;
}

/** 生年月日（YYYY-MM-DD）から、その日の満年齢 */
function calcAge(birth, onKey) {
  if (!birth) return null;
  const [by, bm, bd] = birth.split('-').map(Number);
  const [ty, tm, td] = onKey.split('-').map(Number);
  let age = ty - by;
  if (tm < bm || (tm === bm && td < bd)) age--;
  return age;
}

/* ---------------- 線のアイコン（SVG） ---------------- */
const P = {
  check: '<path d="M5 12.5l4.2 4.2L19 7"/>',
  left: '<path d="M15 5l-7 7 7 7"/>',
  right: '<path d="M9 5l7 7-7 7"/>',
  up: '<path d="M6 15l6-6 6 6"/>',
  down: '<path d="M6 9l6 6 6-6"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  note: '<rect x="5" y="3.5" width="14" height="17" rx="2.5"/><path d="M8.5 8.5h7M8.5 12h7M8.5 15.5h4"/>',
  chart: '<path d="M4 4v16h16"/><path d="M7 15l4-4 3 3 5-6"/>',
  cal: '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.4M12 18.8v2.4M21.2 12h-2.4M5.2 12H2.8M18.5 5.5l-1.7 1.7M7.2 16.8l-1.7 1.7M18.5 18.5l-1.7-1.7M7.2 7.2L5.5 5.5"/>',
  book: '<path d="M12 6.5C10 5 7 4.5 4 5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5z"/><path d="M12 6.5v13"/>',
  send: '<path d="M21 3L10 14"/><path d="M21 3l-6.5 18-4.5-7-7-4.5z"/>',
  camera: '<path d="M4 8h3l1.8-2.5h6.4L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  trash: '<path d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13"/>',
  save: '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5"/><path d="M5 19h14"/>',
  open: '<path d="M12 20V9M7.5 13.5L12 9l4.5 4.5"/><path d="M5 5h14"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  line: '<path d="M4 11.5C4 7.4 7.6 4.5 12 4.5s8 2.9 8 7-3.6 7-8 7c-.8 0-1.6-.1-2.3-.3L6 20l.8-3.2C5.1 15.5 4 13.6 4 11.5z"/>',
  leaf: '<path d="M5 19c0-8 5-13 14-14-1 9-6 14-14 14z"/><path d="M5 19l7-7"/>'
};
const icon = (name, cls = '') => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name]}</svg>`;

/* 気持ちの顔（線のシンプルな図形） */
const MOODS = [
  { v: 5, label: 'とても\nいい', mouth: 'M7.5 13.5c1.2 3 7.8 3 9 0', eyes: 'arc' },
  { v: 4, label: 'いい', mouth: 'M8 14c1.2 1.8 6.8 1.8 8 0', eyes: 'dot' },
  { v: 3, label: 'ふつう', mouth: 'M8.5 15h7', eyes: 'dot' },
  { v: 2, label: 'ちょっと\nしんどい', mouth: 'M8.5 15.5c1.5-1 5.5-1 7 0', eyes: 'dot' },
  { v: 1, label: 'しんどい', mouth: 'M8 16c1.5-2 6.5-2 8 0', eyes: 'tired' }
];
function faceSvg(m) {
  let eyes;
  if (m.eyes === 'arc') eyes = '<path d="M8 10c.6-1 1.8-1 2.4 0M13.6 10c.6-1 1.8-1 2.4 0"/>';
  else if (m.eyes === 'tired') eyes = '<path d="M7.8 9.8h2.6M13.6 9.8h2.6"/>';
  else eyes = '<circle cx="9.2" cy="10" r=".9" fill="currentColor" stroke="none"/><circle cx="14.8" cy="10" r=".9" fill="currentColor" stroke="none"/>';
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/>${eyes}<path d="${m.mouth}"/></svg>`;
}
const cupSvg = (full) => `<svg viewBox="0 0 30 36" aria-hidden="true"><path d="M5 5h20l-2.5 26h-15z" fill="${full ? '#F3B7CB' : 'none'}" stroke="${full ? '#C2185B' : '#D8C3CC'}" stroke-width="1.8" stroke-linejoin="round"/>${full ? '<path d="M6.2 12h17.6" stroke="#C2185B" stroke-width="1.2" opacity=".5"/>' : ''}</svg>`;

/* お花（黄色・ピンク・白） */
const FL = {
  pink: ['#F7B8CD', '#E47AA0', '#F8D468'],
  yellow: ['#FBE38E', '#E9BE45', '#E9963F'],
  white: ['#FFFFFF', '#E6CCD7', '#F5C64C'],
  rose: ['#EE8FB1', '#C2185B', '#FBE38E']
};
const FL_ORDER = ['pink', 'yellow', 'white'];
function flower(kind, size = 24, rot = 0, extra = '') {
  const [fill, stroke, center] = FL[kind];
  const petals = [0, 72, 144, 216, 288].map(a => `<ellipse cx="0" cy="-7.4" rx="5.3" ry="7.4" fill="${fill}" stroke="${stroke}" stroke-width="1.1" transform="rotate(${a})"/>`).join('');
  return `<svg class="fl" viewBox="-16 -16 32 32" width="${size}" height="${size}" aria-hidden="true"><g transform="rotate(${rot})">${petals}<circle r="4.3" fill="${center}"/><circle r="1.4" cx="-1.2" cy="-1.2" fill="#fff" opacity=".55"/></g>${extra}</svg>`;
}
const leaf = (x, y, r, s = 1) => `<path d="M0 0c4-6 12-7 16-6-2 6-9 10-16 6z" fill="#9CC5A4" stroke="#6E9C79" stroke-width=".8" transform="translate(${x} ${y}) rotate(${r}) scale(${s})"/>`;
/** 見出しの右上の、小さな花束 */
function headerFlowers() {
  const f = (kind, x, y, s, r) => { const [fill, stroke, center] = FL[kind];
    return `<g transform="translate(${x} ${y}) scale(${s}) rotate(${r})">${[0, 72, 144, 216, 288].map(a => `<ellipse cx="0" cy="-7.4" rx="5.3" ry="7.4" fill="${fill}" stroke="${stroke}" stroke-width="1.1" transform="rotate(${a})"/>`).join('')}<circle r="4.3" fill="${center}"/></g>`; };
  return `<svg class="hdr-fl" viewBox="0 0 150 96" aria-hidden="true">
    ${leaf(70, 58, -20, 1.4)}${leaf(112, 30, 150, 1.2)}${leaf(128, 70, 200, 1.1)}${leaf(48, 22, 20, 1)}
    ${f('white', 84, 30, 1.25, 10)}${f('pink', 112, 56, 1.6, 0)}${f('yellow', 62, 70, 1.05, 20)}${f('pink', 136, 18, .8, 30)}${f('yellow', 140, 84, .7, 12)}${f('white', 38, 46, .7, 0)}
    <circle cx="96" cy="84" r="2.4" fill="#F6C64F"/><circle cx="30" cy="18" r="2" fill="#F2A7C3"/><circle cx="124" cy="6" r="1.8" fill="#9CC5A4"/>
  </svg>`;
}
/** 入力のすすみぐあい：入れた所がお花になる */
function progFlowers(done) {
  return done.map((d, i) => d ? `<span class="pf on">${flower(FL_ORDER[i % 3], 28, i * 17)}</span>`
    : `<span class="pf"><svg viewBox="-16 -16 32 32" width="28" height="28" aria-hidden="true"><circle r="6" fill="#fff" stroke="#E3CCD6" stroke-width="1.5"/><path d="M0 6v7" stroke="#C9DCCD" stroke-width="1.6" stroke-linecap="round"/></svg></span>`).join('');
}

/* ---------------- 選択肢 ---------------- */
const OPT = {
  bowelDone: [['yes', '出た'], ['no', '出なかった']],
  bowelCount: [['1', '1回'], ['2', '2回'], ['3', '3回以上']],
  bowelState: [['good', 'すっきり'], ['hard', 'かため'], ['soft', 'やわらかめ']],
  sleepHours: [['lt5', '5時間未満'], ['5-6', '5〜6時間'], ['6-7', '6〜7時間'], ['7+', '7時間以上']],
  sleepOnset: [['fast', 'すぐ眠れた'], ['bit', '少しかかった'], ['hard', 'なかなか眠れなかった']],
  sleepWake: [['0', 'なし'], ['1', '1回'], ['2', '2回以上']],
  sleepMorning: [['good', 'すっきり'], ['normal', 'ふつう'], ['tired', 'だるい']],
  bath: [['tub', '湯船につかった'], ['shower', 'シャワーだけ'], ['none', '入らなかった']],
  body: ['体が軽い', 'むくんでいる', 'お腹が張る', '肌の調子がいい', '肌荒れ', '甘いものがほしくなった', '甘いものがほしくならなかった', '頭痛', '生理中', '生理前', 'とくになし']
};
const SHORT = { // 送る文章用の短い言い方
  sleepOnset: { fast: 'すぐ', bit: '少しかかった', hard: 'なかなか' },
  sleepWake: { 0: 'なし', 1: '1回', 2: '2回以上' },
  bath: { tub: '湯船', shower: 'シャワー', none: '入らなかった' }
};
const label = (list, v) => (list.find(o => o[0] === v) || [, ''])[1];
const MEALS = [['breakfast', '朝'], ['lunch', '昼'], ['dinner', '夜'], ['snack', '間食']];
/* 食べたもののカロリー（ふつうの1人前の目安）。d = 飲み物 */
const FOODS = [
  ['主食', [['ごはん 小盛り', 160], ['ごはん 茶碗1杯', 240], ['おにぎり 1個', 180], ['パン 1枚', 150], ['さつまいも 半分', 150], ['甘栗 1袋', 130], ['オートミール', 110]]],
  ['たんぱく質', [['ゆで卵 1個', 80], ['目玉焼き・卵焼き', 100], ['納豆 1パック', 90], ['豆腐 半丁', 110], ['鶏むね・蒸し鶏', 100], ['牛肉', 200], ['豚肉', 180], ['鮭 1切れ', 130], ['サバ缶 半分', 150], ['ヨーグルト', 80]]],
  ['野菜・汁物', [['野菜・サラダ', 30], ['味噌汁', 50], ['具だくさんスープ', 100], ['海藻・きのこ', 15]]],
  ['果物', [['みかん 1個', 40], ['バナナ 1本', 90], ['キウイ 1個', 50], ['りんご 半分', 70], ['いちご 5粒', 30]]],
  ['飲み物', [['コーヒー・お茶', 5, 1], ['カフェオレ', 70, 1], ['ホットミルク', 130, 1], ['豆乳', 110, 1], ['アーモンドミルク', 40, 1], ['スムージー', 150, 1]]],
  ['おやつ', [['お菓子 小袋', 150], ['チョコ 数かけ', 100], ['和菓子 1個', 220], ['ケーキ 1個', 300], ['ナッツ ひとつかみ', 120]]]];
const FOOD_MAP = Object.fromEntries(FOODS.flatMap(([, a]) => a.map(f => [f[0], f])));
const mealKcal = m => (m.items || []).reduce((a, it) => a + (Number(it.k) || 0), 0);
const dayKcal = r => MEALS.reduce((a, [k]) => a + (r.meals[k].skipped ? 0 : mealKcal(r.meals[k])), 0);
const hasIntake = r => MEALS.some(([k]) => !r.meals[k].skipped && (r.meals[k].items || []).length);
const DRINK_RE = /コーヒー|珈琲|紅茶|お茶|緑茶|ミルク|牛乳|豆乳|アーモンド効果|カフェオレ|ラテ|スムージー|ジュース|白湯|水|プロテイン/;
/** 朝ごはんの様子：skip / drink（飲み物だけ）/ light（少なめ）/ good / none */
function breakfastState(r) {
  const m = r.meals.breakfast;
  if (m.skipped) return 'skip';
  const items = m.items || [];
  const food = items.filter(it => !it.d);
  if (items.length && !food.length) return 'drink';
  if (!items.length && m.text.trim()) {
    const parts = m.text.split(/[、,，・\s\n]+/).filter(Boolean);
    if (parts.length && parts.every(p => DRINK_RE.test(p))) return 'drink';
    return 'none';
  }
  if (!items.length) return 'none';
  return mealKcal(m) < 250 ? 'light' : 'good';
}
/** その日の「食べたカロリー − 目安」。入れていない日は null */
function overOf(r) {
  if (!r || !hasIntake(r)) return null;
  const w = r.weight != null ? r.weight : (prevWithWeight(r.date) || {}).weight;
  const e = energyInfo(w, r.date); if (!e) return null;
  return dayKcal(r) - (e.target || e.keep);
}
const yesterdayOver = r => { const o = overOf(S.records[addDays(r.date, -1)]); return o != null && o > 0 ? o : 0; };
const OVER_GUIDE = '抜くことよりも、今日は<b>脂質（油・揚げ物・お菓子）を減らす</b>ことを大事にしましょう。ゆで卵などのタンパク質とお野菜はしっかり、糖は旬の果物をメインにしていきましょう。';
const BF_OVER = {
  none: ['tip', o => `🌙 昨日は目安より ${kcal(o)}kcal オーバーでした。今朝は、お腹がすくまで無理に食べなくて大丈夫です。<br>ただ、夜にドカ食いしないように、お腹がすいたらすぐに食べましょう。ゆで卵や果物がおすすめです。<br>${OVER_GUIDE}`],
  skip: ['tip', o => `🌙 昨日は目安より ${kcal(o)}kcal オーバーだったので、今朝は食べなくて大丈夫です。<br>夜にドカ食いしないように、お腹がすいたらすぐに、ゆで卵や果物を食べましょう。<br>${OVER_GUIDE}`],
  drink: ['tip', o => `🌙 昨日は目安より ${kcal(o)}kcal オーバーだったので、お腹がすいていなければ飲み物だけでも大丈夫です。<br>お腹がすいたらすぐに、ゆで卵や果物を食べましょう。夜のドカ食いに気をつけてくださいね。<br>${OVER_GUIDE}`],
  light: ['good', o => `🌸 昨日のオーバー分も、ここから整えていけます。<br>${OVER_GUIDE}`],
  good: ['good', o => `🌸 朝ごはん、しっかり食べられました！<br>${OVER_GUIDE}`]
};
const BF_MSG = {
  none: ['tip', '🌅 朝ごはんは、しっかり食べましょう。お腹がすいていなくても、ゆで卵や果物など少しでも食べると、体があたたまって1日の代謝のスイッチが入ります。'],
  skip: ['warn', '🌅 お腹がすいていなくても、朝ごはんはしっかり食べていきましょう。抜くと体が「ためこむモード」になって、かえって痩せにくくなります。ゆで卵1個や果物からでいいので、何か食べてみましょうね。'],
  drink: ['warn', '☕ コーヒーやミルクなど、飲み物だけの朝ごはんはやめましょうね。ゆで卵・ごはん・お味噌汁など、「かんで食べるもの」を1つ足してください。'],
  light: ['tip', '🍙 朝ごはん、食べられてえらいです！もう少しだけ足せると、もっと痩せやすくなります。ゆで卵やごはん、さつまいもを1つ足してみましょう。'],
  good: ['good', '🌸 朝ごはん、しっかり食べられました！これで1日の代謝のスイッチが入りましたよ。']
};
const MEAL_TITLE = { breakfast: '朝ごはん', lunch: '昼ごはん', dinner: '夜ごはん', snack: '間食' };

/* ---------------- 保存（IndexedDB） ---------------- */
let db;
function openDB() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('mainichi-kiroku', 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
      if (!d.objectStoreNames.contains('records')) d.createObjectStore('records', { keyPath: 'date' });
      if (!d.objectStoreNames.contains('photos')) d.createObjectStore('photos');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
function tx(store, mode, fn) {
  return new Promise((res, rej) => {
    const t = db.transaction(store, mode);
    const r = fn(t.objectStore(store));
    let out;
    if (r) r.onsuccess = () => { out = r.result; };
    t.oncomplete = () => res(out);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  });
}
const idb = {
  get: (st, k) => tx(st, 'readonly', s => s.get(k)),
  put: (st, v, k) => tx(st, 'readwrite', s => (k === undefined ? s.put(v) : s.put(v, k))),
  del: (st, k) => tx(st, 'readwrite', s => s.delete(k)),
  all: st => tx(st, 'readonly', s => s.getAll()),
  keys: st => tx(st, 'readonly', s => s.getAllKeys()),
  clear: st => tx(st, 'readwrite', s => s.clear())
};

/* ---------------- 設定のはじめの値 ---------------- */
function defaultSettings() {
  return {
    profile: null,
    // 水分の目安（L）。いちばん多くて1.5L
    water: { lt150: 1.0, s150: 1.2, s160: 1.4, s170: 1.5 },
    saltName: '先生おすすめの天然の塩（海の塩）',
    checklist: [
      { id: 'c1', label: '朝ごはんを食べた' },
      { id: 'c2', label: '果物を食べた' },
      { id: 'c3', label: 'はちみつをとった' },
      { id: 'c4', label: 'お味噌汁を飲んだ' },
      { id: 'c5', label: '揚げ物・植物油脂のものを控えた' }
    ],
    lastBackup: null,
    // 毎日の記録がない月の「月ごとの平均体重」（手入力・読みこみ）。{ '2026-07': 54.4 }
    pastMonthly: {},
    // これまでの記録を読みこんだ時の、プロフィールの下書き
    profileDraft: null,
    createdAt: todayKey()
  };
}

/* ---------------- 状態 ---------------- */
const S = {
  settings: null,
  records: {},          // date -> record
  view: 'today',
  date: todayKey(),
  range: 'month',       // グラフ: week | month | all
  sumMode: 'week',      // まとめ: week | month
  sumAnchor: todayKey(),
  calMonth: todayKey().slice(0, 7),
  openGuide: null,
  editingProfile: false
};

function blankRecord(date) {
  return {
    date, weight: null, fat: null, cups: 0, salt: false,
    bowel: { done: null, count: null, state: null },
    sleep: { hours: null, onset: null, wake: null, morning: null, bed: '', rise: '' },
    bath: null, body: [], bodyOther: '',
    meals: Object.fromEntries(MEALS.map(([k]) => [k, { time: '', text: '', skipped: false, photos: [], items: [] }])),
    checks: {}, mood: null, comment: '', sentAt: null, updatedAt: null
  };
}
function rec(date = S.date) {
  if (!S.records[date]) S.records[date] = blankRecord(date);
  return S.records[date];
}
function hasContent(r) {
  if (!r) return false;
  return r.weight != null || r.fat != null || r.cups > 0 || r.salt || r.bowel.done || r.sleep.hours || r.sleep.onset ||
    r.sleep.wake || r.sleep.morning || r.bath || r.body.length || r.bodyOther || r.mood || r.comment ||
    Object.values(r.checks).some(Boolean) ||
    Object.values(r.meals).some(m => m.text || m.time || m.skipped || m.photos.length);
}
const savingTimers = {};
function saveRec(date = S.date, debounce = false) {
  const r = S.records[date];
  if (!r) return;
  r.updatedAt = new Date().toISOString();
  clearTimeout(savingTimers[date]); delete savingTimers[date];
  const write = () => { delete savingTimers[date]; return hasContent(r) || r.sentAt ? idb.put('records', r) : idb.del('records', date); };
  if (debounce) savingTimers[date] = setTimeout(write, 300); // 文字を打っている間は、少し待ってから保存
  else write();                                               // タップは、その場で保存
}
async function flushSaves() {
  const ps = [];
  for (const d of Object.keys(savingTimers)) {
    clearTimeout(savingTimers[d]); delete savingTimers[d];
    const r = S.records[d];
    if (r) ps.push(hasContent(r) || r.sentAt ? idb.put('records', r) : idb.del('records', d));
  }
  await Promise.all(ps);
}
const saveSettings = () => idb.put('kv', S.settings, 'settings');

/* ---------------- 計算 ---------------- */
function waterTargetL() {
  const h = Number(S.settings.profile?.height) || 0;
  const w = S.settings.water;
  let v = h < 150 ? w.lt150 : h < 160 ? w.s150 : h < 170 ? w.s160 : w.s170;
  return Math.min(1.5, v);
}
const targetCups = () => Math.round(waterTargetL() * 1000 / 200 * 2) / 2; // 0.5杯きざみ
function prevWithWeight(date) {
  const ks = Object.keys(S.records).filter(k => k < date && S.records[k].weight != null).sort();
  return ks.length ? S.records[ks[ks.length - 1]] : null;
}
function prevWithFat(date) {
  const ks = Object.keys(S.records).filter(k => k < date && S.records[k].fat != null).sort();
  return ks.length ? S.records[ks[ks.length - 1]] : null;
}
function secDone(id, r) {
  switch (id) {
    case 'weight': return r.weight != null;
    case 'water': return r.cups > 0;
    case 'bowel': return r.bowel.done === 'no' || (r.bowel.done === 'yes' && !!r.bowel.count && !!r.bowel.state);
    case 'sleep': return !!(r.sleep.hours && r.sleep.onset && r.sleep.wake && r.sleep.morning);
    case 'bath': return !!r.bath;
    case 'body': return r.body.length > 0 || !!r.bodyOther.trim();
    case 'meals': return MEALS.every(([k]) => { const m = r.meals[k]; return m.skipped || m.text.trim() || m.photos.length; });
    case 'checks': return Object.values(r.checks).some(Boolean);
    case 'mood': return !!r.mood;
  }
  return false;
}
const SECS = [['weight', '体重・体脂肪率'], ['water', '水分'], ['bowel', 'お通じ'], ['sleep', '睡眠'], ['bath', 'お風呂'], ['body', '体の変化'], ['meals', '食事の報告'], ['checks', '今日のできたこと'], ['mood', '今日の気持ち・コメント']];
const checkCount = r => S.settings.checklist.filter(c => r.checks[c.id]).length;
function dayNumber(k = todayKey()) {
  const s = S.settings.profile?.startDate;
  return s ? daysBetween(s, k) + 1 : null;
}
const nick = () => (S.settings.profile?.nickname || '') + 'さん';

/* ---------------- 写真 ---------------- */
const photoURLs = {};
async function photoURL(id) {
  if (photoURLs[id]) return photoURLs[id];
  const b = await idb.get('photos', id);
  if (!b) return '';
  return (photoURLs[id] = URL.createObjectURL(b));
}
/** 写真を、長い辺1280pxまでに小さくしてJPEGにする */
async function shrinkImage(file, max = 1280, q = 0.78) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch (e) {
    bmp = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = URL.createObjectURL(file); });
  }
  const w0 = bmp.width, h0 = bmp.height;
  const sc = Math.min(1, max / Math.max(w0, h0));
  const c = document.createElement('canvas');
  c.width = Math.round(w0 * sc); c.height = Math.round(h0 * sc);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return await new Promise(res => c.toBlob(res, 'image/jpeg', q));
}
async function hydratePhotos(root = document) {
  for (const img of root.querySelectorAll('img[data-photo]')) {
    if (!img.src) img.src = await photoURL(img.dataset.photo);
  }
}

/* ---------------- 小さなお知らせ ---------------- */
let toastT;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2600);
}

/* =================================================================
   画面
   ================================================================= */
function render() {
  const app = $('#app');
  const tabs = $('#tabs');
  if (!S.settings.profile || S.editingProfile) {
    tabs.hidden = !S.settings.profile;
    app.innerHTML = renderProfileForm();
    if (S.settings.profile) renderTabs();
    window.scrollTo(0, 0);
    return;
  }
  tabs.hidden = false;
  renderTabs();
  const v = S.view;
  app.innerHTML = v === 'today' ? renderToday() : v === 'graph' ? renderGraph() : v === 'cal' ? renderCalendar() : v === 'guide' ? renderGuide() : renderSettings();
  hydratePhotos(app);
}
function renderTabs() {
  const t = [['today', '今日の記録', 'note'], ['graph', 'グラフ', 'chart'], ['cal', 'カレンダー', 'cal'], ['guide', 'ガイド', 'book'], ['settings', '設定', 'gear']];
  const tabs = $('#tabs');
  tabs.style.gridTemplateColumns = `repeat(${t.length},1fr)`;
  tabs.innerHTML = t.map(([k, l, i]) => `<button data-act="tab" data-v="${k}" class="${S.view === k && !S.editingProfile ? 'on' : ''}" aria-label="${l}">${icon(i)}<span>${l}</span></button>`).join('');
}

/* ---------- 今日の記録 ---------- */
function greeting() {
  const h = new Date().getHours();
  return h < 10 ? 'おはようございます' : h < 17 ? 'こんにちは' : 'こんばんは';
}
function renderToday() {
  const r = rec();
  const today = todayKey();
  const isToday = S.date === today;
  const dn = dayNumber(S.date);
  const done = SECS.map(([id]) => secDone(id, r));
  return `
  <header class="top">${headerFlowers()}<div class="wrap">
    <div class="brand">はるか式　まいにち記録</div>
    <h1 class="hello">${esc(nick())}、${greeting()}</h1>
    ${dn && dn > 0 ? `<div class="daycount">スタートから ${dn}日目</div>` : ''}
  </div></header>
  <main class="wrap">
    <div class="datebar">
      <button class="iconbtn" data-act="day" data-v="-1" aria-label="前の日">${icon('left')}</button>
      <button class="d" data-act="tab" data-v="cal">${isToday ? '今日' : 'この日の記録'}<small>${jpDate(S.date)}</small></button>
      <button class="iconbtn" data-act="day" data-v="1" aria-label="次の日" ${isToday ? 'disabled' : ''}>${icon('right')}</button>
    </div>
    ${isToday ? '' : `<button class="btn ghost sm" data-act="gotoday">今日の記録にもどる</button>`}
    ${renderBanners()}
    <div class="progress" aria-label="入力のすすみぐあい">${progFlowers(done)}</div>
    <div class="small center">${done.filter(Boolean).length} / ${SECS.length} 入力しました</div>
    ${SECS.map(([id], i) => renderSec(id, i + 1)).join('')}
    <div id="sendbox">${renderSendBox()}</div>
  </main>`;
}
const DOWN_ARROW = `<svg class="arrow-down" viewBox="0 0 48 48" aria-hidden="true"><path d="M24 6v32M10 25l14 14 14-14" fill="none" stroke="currentColor" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const everSent = () => Object.values(S.records).some(r => r && r.sentAt);
function renderBanners() {
  if (S.date !== todayKey()) return '';
  let out = '';
  if (!S.settings.registeredSentAt) {
    out += `<div class="step-card">
      <div class="step-badge">まず最初に</div>
      <p class="step-text">先生に「はじめました」と知らせます。<br>下の<b>ピンクのボタン</b>を、<b>1回だけ</b>押してください。</p>
      <div class="step-point">${DOWN_ARROW}<span>ここを押してください</span>${DOWN_ARROW}</div>
      <button class="btn pulse" data-act="${sheetMode() ? 'sendreg-sheet' : 'sendreg'}">${icon('send')}先生に登録のお知らせを送る</button>
      <p class="small" style="margin:8px 0 0">お名前やスタートの日が、${sheetMode() ? '' : 'LINEで'}先生に届きます。押しても、ほかには何も起きないので安心してください。</p>
    </div>`;
  } else if (!everSent() && !S.settings.guideDone) {
    out += `<div class="step-card">
      <div class="step-badge">使い方は、3つだけです</div>
      <ol class="step-list">
        <li><span class="n">1</span><span>下の <b>1〜9</b> を、上から順に、あてはまる所を<b>タップ</b>します</span></li>
        <li><span class="n">2</span><span>食事は、食べた物を<b>文字</b>で入れます（写真もつけられます）</span></li>
        <li><span class="n">3</span><span>いちばん下の<b>「先生に送る」</b>を押します。これで先生に届きます</span></li>
      </ol>
      <p class="small" style="margin:6px 0 10px">全部うまらなくても大丈夫です。できた所だけで送ってくださいね。</p>
      <button class="btn ghost sm" data-act="guidedone">わかりました（この説明を閉じる）</button>
    </div>`;
  }
  const y = addDays(todayKey(), -1);
  const yr = S.records[y];
  const start = S.settings.profile?.startDate;
  if ((!start || start <= y) && !(yr && yr.sentAt)) {
    const before12 = new Date().getHours() < 12;
    out += `<div class="banner"><b>昨日（${Number(y.slice(5, 7))}月${Number(y.slice(8))}日）の分がまだです。</b><br>
      ${before12 ? '今日の12時までに送れば大丈夫ですよ。' : 'できる時に送ってくださいね。大丈夫ですよ。'}
      <button class="btn sub sm" data-act="goto" data-v="${y}">昨日の記録をひらく</button></div>`;
  }
  const lb = S.settings.lastBackup;
  const recCount = Object.keys(S.records).length;
  if (recCount >= 7 && (!lb || daysBetween(lb.slice(0, 10), todayKey()) >= 30)) {
    out += `<div class="banner soft">月に1回、記録をファイルに保存（バックアップ）しておくと安心です。
      <button class="btn ghost sm" data-act="tab" data-v="settings">設定でバックアップする</button></div>`;
  }
  return out;
}
function secWrap(id, n, title, inner) {
  const r = rec();
  const d = secDone(id, r);
  return `<section class="card" id="sec-${id}">
    <div class="sec-h"><span class="num fl-${FL_ORDER[(n - 1) % 3]}">${n}</span><h2>${title}</h2><span class="ok ${d ? 'on' : ''}" id="ok-${id}" aria-label="${d ? '入力ずみ' : ''}">${icon('check')}</span></div>
    ${inner}</section>`;
}
function chips(key, list, cur, cls = '') {
  return `<div class="chips ${cls}">${list.map(([v, l]) => `<button class="chip ${cur === v ? 'on' : ''}" data-act="set" data-k="${key}" data-v="${v}" aria-pressed="${cur === v}">${l}</button>`).join('')}</div>`;
}
function checkChip(act, attrs, on, text) {
  return `<button class="chip check ${on ? 'on' : ''}" data-act="${act}" ${attrs} aria-pressed="${on}"><span class="box">${icon('check')}</span><span>${text}</span></button>`;
}
function renderSec(id, n) {
  const r = rec();
  const title = SECS.find(s => s[0] === id)[1];
  switch (id) {
    case 'weight': return secWrap(id, n, title, renderWeight(r));
    case 'water': return secWrap(id, n, title, renderWater(r));
    case 'bowel': return secWrap(id, n, title, `
      ${chips('bowel.done', OPT.bowelDone, r.bowel.done, 'g2')}
      ${r.bowel.done === 'yes' ? `
        <div class="label">回数</div>${chips('bowel.count', OPT.bowelCount, r.bowel.count, 'g3')}
        <div class="label">状態</div>${chips('bowel.state', OPT.bowelState, r.bowel.state, 'g3')}` : ''}`);
    case 'sleep': return secWrap(id, n, title, `
      <div class="label">寝た時間</div>${chips('sleep.hours', OPT.sleepHours, r.sleep.hours, 'g4')}
      <div class="label">寝つき</div>${chips('sleep.onset', OPT.sleepOnset, r.sleep.onset)}
      <div class="label">夜中に目が覚めた</div>${chips('sleep.wake', OPT.sleepWake, r.sleep.wake, 'g3')}
      <div class="label">寝起き</div>${chips('sleep.morning', OPT.sleepMorning, r.sleep.morning, 'g3')}
      <div class="label">寝た時刻・起きた時刻 <span class="opt">入れたい方だけ</span></div>
      <div class="timepair">
        <label><span class="small">寝た時刻</span><input class="inp" type="time" data-field="sleep.bed" value="${esc(r.sleep.bed)}"></label>
        <label><span class="small">起きた時刻</span><input class="inp" type="time" data-field="sleep.rise" value="${esc(r.sleep.rise)}"></label>
      </div>`);
    case 'bath': return secWrap(id, n, title, chips('bath', OPT.bath, r.bath));
    case 'body': return secWrap(id, n, title, `
      <p class="small" style="margin:0 0 8px">あてはまるものを、いくつでもタップしてください</p>
      <div class="chips">${OPT.body.map(b => `<button class="chip ${r.body.includes(b) ? 'on' : ''}" data-act="body" data-v="${b}" aria-pressed="${r.body.includes(b)}">${b}</button>`).join('')}</div>
      <label class="field"><span>その他</span><input class="inp" type="text" data-field="bodyOther" value="${esc(r.bodyOther)}" placeholder="気になったことがあれば"></label>`);
    case 'meals': return secWrap(id, n, title, MEALS.map(([k]) => renderMeal(r, k)).join('') + renderIntake(r));
    case 'checks': {
      const list = S.settings.checklist;
      return secWrap(id, n, title, list.length ? `
        <div class="chips">${list.map(c => checkChip('check', `data-v="${c.id}"`, !!r.checks[c.id], esc(c.label))).join('')}</div>
        <p class="note">${checkCount(r)}つ / ${list.length}つ　できた日もできなかった日も、7割できていれば十分です。</p>`
        : '<p class="small">チェック項目は、設定の「チェック項目の編集」で入れられます。</p>');
    }
    case 'mood': return secWrap(id, n, title, `
      <div class="faces">${MOODS.map(m => `<button class="face ${r.mood === m.v ? 'on' : ''}" data-act="mood" data-v="${m.v}" aria-pressed="${r.mood === m.v}">${faceSvg(m)}<span>${m.label.replace('\n', '<br>')}</span></button>`).join('')}</div>
      <label class="field"><span>コメント</span>
        <textarea class="inp" data-field="comment" rows="4" placeholder="今日あったこと、気になったこと、先生に聞きたいこと">${esc(r.comment)}</textarea></label>`);
  }
}
function renderWeight(r) {
  const prev = prevWithWeight(S.date);
  const prevF = prevWithFat(S.date);
  const w = r.weight, f = r.fat;
  let diff = '';
  if (w != null && prev) {
    const dd = Math.round((w - prev.weight) * 100) / 100;
    const lbl = prev.date === addDays(S.date, -1) ? '前日' : `前回 ${mdDate(prev.date)}`;
    diff = `<div class="diff">${lbl}より ${signed(dd, 2)}kg</div>`;
    if (dd > 0) diff += `<div class="kind">水分の動きのことも多いので、1ヶ月の平均で見てくださいね。大丈夫ですよ。</div>`;
  }
  const wPh = w != null ? w.toFixed(2) : (prev ? prev.weight.toFixed(2) : (Number(S.settings.profile.startWeight) || 50).toFixed(2));
  const fPh = f != null ? f.toFixed(1) : (prevF ? prevF.fat.toFixed(1) : (S.settings.profile.startFat ? Number(S.settings.profile.startFat).toFixed(1) : '25.0'));
  return `
    <div class="label">体重</div>
    <div class="numline"><input class="numinput ${w == null ? 'is-empty' : ''}" inputmode="decimal" data-num="weight" value="${w != null ? w.toFixed(2) : ''}" placeholder="${wPh}" aria-label="体重"><span class="unit">kg</span></div>
    <div class="steps">
      <button data-act="step" data-k="weight" data-v="-0.1">−0.1</button><button data-act="step" data-k="weight" data-v="-0.05">−0.05</button>
      <button data-act="step" data-k="weight" data-v="0.05">+0.05</button><button data-act="step" data-k="weight" data-v="0.1">+0.1</button>
      <button data-act="step" data-k="weight" data-v="-1">−1</button><button data-act="step" data-k="weight" data-v="-0.01">−0.01</button>
      <button data-act="step" data-k="weight" data-v="0.01">+0.01</button><button data-act="step" data-k="weight" data-v="1">+1</button>
    </div>
    ${w == null ? `<button class="btn sub sm sameprev" data-act="sameW">${prev ? `前回と同じ ${prev.weight.toFixed(2)}kg で入れる` : `${wPh}kg で入れる`}</button>` : ''}
    ${diff}
    <div class="label" style="margin-top:18px">体脂肪率</div>
    <div class="numline"><input class="numinput ${f == null ? 'is-empty' : ''}" inputmode="decimal" data-num="fat" value="${f != null ? f.toFixed(1) : ''}" placeholder="${fPh}" aria-label="体脂肪率"><span class="unit">%</span></div>
    <div class="steps">
      <button data-act="step" data-k="fat" data-v="-1">−1</button><button data-act="step" data-k="fat" data-v="-0.1">−0.1</button>
      <button data-act="step" data-k="fat" data-v="0.1">+0.1</button><button data-act="step" data-k="fat" data-v="1">+1</button>
    </div>
    <p class="note">数字をタップすると、直接入れることもできます。</p>
    ${renderEnergy(r)}`;
}
function renderWater(r) {
  const tL = waterTargetL();
  const tc = targetCups();
  const ml = r.cups * 200;
  const nCups = Math.max(Math.ceil(tc), r.cups);
  const reached = ml >= tL * 1000;
  return `
    <div class="water-head"><div class="water-amt">${fmtL(ml)} <small>/ 目安 ${tL.toFixed(1)}L（コップ${tc}杯）</small></div></div>
    <div class="cups" aria-hidden="true">${Array.from({ length: nCups }, (_, i) => cupSvg(i < r.cups)).join('')}</div>
    ${reached ? `<div class="achieved">${flower('yellow', 26)}今日の目安に届きました。よくできました</div>` : ''}
    <div class="row">
      <button class="btn" data-act="cup" data-v="1" style="flex:2">${icon('plus')}コップ1杯（200ml）</button>
      <button class="btn ghost" data-act="cup" data-v="-1" style="flex:1" ${r.cups ? '' : 'disabled'}>1杯もどす</button>
    </div>
    ${tL >= 1.5 ? '<p class="note">1.5Lより多くとる必要はありません。</p>' : ''}
    <p class="salt-strong">毎日、白湯や水に、塩をひとつまみ入れてくださいね</p>
    ${checkChip('salt', '', r.salt, `白湯や水に、${esc(S.settings.saltName)}をひとつまみ入れた`)}
    <p class="note">塩分を控えるように言われている方は、お医者さんの指示を優先してください。</p>
    ${guideLink('water')}`;
}
function guideLink(id) {
  const g = (window.HARUKA_GUIDE || []).find(x => x.id === id);
  return g ? `<button class="btn ghost sm" style="margin-top:10px" data-act="guide" data-v="${id}">${icon('book')}ガイド「${esc(g.title)}」を読む</button>` : '';
}
function renderMeal(r, k) {
  const m = r.meals[k];
  return `<div class="meal ${m.skipped ? 'skipped' : ''}">
    <div class="meal-h"><h3>${MEAL_TITLE[k]}</h3>
      <button class="chip ${m.skipped ? 'on' : ''}" style="min-height:44px" data-act="skip" data-v="${k}" aria-pressed="${m.skipped}">食べなかった</button></div>
    ${m.skipped ? '' : `
    <div class="timerow"><input class="inp" type="time" data-field="meals.${k}.time" value="${esc(m.time)}" aria-label="${MEAL_TITLE[k]}の時刻">
      <button class="btn ghost sm" data-act="now" data-v="${k}">今</button></div>
    <textarea class="inp" rows="2" data-field="meals.${k}.text" placeholder="食べたもの">${esc(m.text)}</textarea>
    ${renderMealKcal(m, k)}
    <div class="photos">
      ${m.photos.map(id => `<div class="ph"><img data-photo="${id}" alt="${MEAL_TITLE[k]}の写真"><button data-act="delph" data-meal="${k}" data-v="${id}" aria-label="写真を消す">${icon('close')}</button></div>`).join('')}
      ${m.photos.length < 4 ? `<label class="addph">${icon('camera')}写真<input type="file" accept="image/*" data-photo-for="${k}" hidden></label>` : ''}
    </div>`}
    ${k === 'breakfast' ? renderBfMsg(r) : ''}
  </div>`;
}
function renderBfMsg(r) {
  const st = breakfastState(r), yo = yesterdayOver(r);
  if (yo) { const [cls, f] = BF_OVER[st]; return `<div class="bfmsg ${cls}">${f(yo)}</div>`; }
  const [cls, t] = BF_MSG[st]; return `<div class="bfmsg ${cls}">${t}</div>`;
}
function renderMealKcal(m, k) {
  const items = m.items || [], open = S.kcalOpen === k;
  return `<div class="mk">
    <div class="mk-h"><span>カロリー</span><b>${items.length ? '約 ' + kcal(mealKcal(m)) + 'kcal' : '―'}</b></div>
    ${items.length ? `<div class="mk-items">${items.map((it, i) => `<button class="mk-it" data-act="kdel" data-meal="${k}" data-v="${i}" aria-label="${esc(it.n)}を消す">${esc(it.n)} ${it.k}<span>×</span></button>`).join('')}</div>` : ''}
    <button class="btn ghost sm" data-act="kopen" data-v="${k}">${open ? 'とじる' : '＋ 食べたものをタップしてカロリーを入れる'}</button>
    ${open ? `<div class="mk-panel">
      ${FOODS.map(([g, a]) => `<div class="mk-g">${g}</div><div class="mk-btns">${a.map(f => `<button data-act="kadd" data-meal="${k}" data-v="${esc(f[0])}">${f[0]}<small>${f[1]}</small></button>`).join('')}</div>`).join('')}
      <div class="mk-g">一覧にないもの</div>
      <div class="mk-own"><input class="inp" id="kname-${k}" placeholder="名前（なくてもOK）"><input class="inp" id="kval-${k}" inputmode="numeric" placeholder="kcal"><button class="btn sub sm" data-act="kaddown" data-v="${k}">足す</button></div>
      <p class="note">数字は、ふつうの1人前のおよその目安です。多い・少ない時は、だいたいで大丈夫です。</p>
    </div>` : ''}
  </div>`;
}
function renderIntake(r) {
  if (!hasIntake(r)) return '';
  const total = dayKcal(r);
  const w = r.weight != null ? r.weight : (prevWithWeight(r.date) || {}).weight;
  const e = energyInfo(w, r.date);
  let diff = '';
  if (e) {
    const goal = e.target || e.keep, d = total - goal;
    diff = `<div class="ik-goal">1日の目安 ${kcal(goal)}kcal</div>
      <div class="ik-diff ${d > 0 ? 'over' : 'under'}">${d > 0 ? `目安より ${kcal(d)}kcal オーバー` : d < 0 ? `目安まで あと ${kcal(-d)}kcal` : 'ぴったり目安どおり！'}</div>`;
    const dn = r.meals.dinner; const dayDone = r.date < todayKey() || dn.skipped || (dn.items || []).length > 0;
    if (total < e.bmr && dayDone) diff += `<div class="kind">今日は基礎代謝（${kcal(e.bmr)}kcal）より少なめです。食べなさすぎると体が燃やすのをやめてしまうので、もう少し食べてくださいね。</div>`;
    else if (d > 0) diff += `<div class="kind">オーバーしても大丈夫です。明日の朝は、お腹がすくまで無理に食べなくてOK。お腹がすいたら、ゆで卵や果物をすぐに食べましょう。<br>抜くことよりも、<b>脂質（油・揚げ物・お菓子）を減らす</b>ことを大事に。タンパク質とお野菜はしっかり、糖は旬の果物をメインにしていきましょう。</div>`;
  }
  return `<div class="intake"><div class="ik-cap">🍽️ 今日食べたカロリー（およそ）</div>
    <div class="ik-num">${kcal(total)}<span>kcal</span></div>${diff}</div>`;
}
function rerenderSec(id) {
  const el = document.getElementById('sec-' + id);
  if (!el) return;
  const n = SECS.findIndex(s => s[0] === id) + 1;
  el.outerHTML = renderSec(id, n);
  hydratePhotos(document.getElementById('sec-' + id));
  updateProgress();
}
function updateProgress() {
  const r = rec();
  const done = SECS.map(([id]) => secDone(id, r));
  const p = $('.progress');
  if (p) p.innerHTML = progFlowers(done);
  const s = $('.progress + .small');
  if (s) s.textContent = `${done.filter(Boolean).length} / ${SECS.length} 入力しました`;
  SECS.forEach(([id]) => { const ok = document.getElementById('ok-' + id); if (ok) ok.classList.toggle('on', secDone(id, r)); });
  const sb = $('#sendbox'); if (sb) sb.innerHTML = renderSendBox();
}
function renderSendBox() {
  const r = rec();
  const hint = !r.sentAt && !everSent() && S.date === todayKey();
  return `<div class="sendwrap">
    ${hint ? `<div class="step-point">${DOWN_ARROW}<span>最後に、ここを押します</span>${DOWN_ARROW}</div>` : ''}
    <div class="fl-row" aria-hidden="true">${['pink', 'white', 'yellow', 'pink', 'white'].map((k, i) => flower(k, i === 2 ? 34 : 24, i * 20)).join('')}</div>
    <button class="btn sendbtn${hint ? ' pulse' : ''}" data-act="${sheetMode() ? 'send-sheet' : 'send'}" ${SENDING ? 'disabled' : ''}>${icon('send')}${SENDING ? '送っています…' : r.sentAt && r.updatedAt && r.updatedAt > r.sentAt ? '直した内容を先生に送る' : '先生に送る'}</button>
    ${r.sentAt ? `<div class="sent">${icon('check')}${sheetMode() ? '先生に届きました' : '送信済み'}（${new Date(r.sentAt).getMonth() + 1}/${new Date(r.sentAt).getDate()} ${pad(new Date(r.sentAt).getHours())}:${pad(new Date(r.sentAt).getMinutes())}）</div>` : ''}
    ${sheetMode() ? `<button class="btn ghost sm" style="margin-top:10px" data-act="send">${icon('line')}もう一度LINEで送る</button>` : ''}
    <p class="note center">食事の報告は、遅くても次の日の12時までに送ってくださいね。</p>
  </div>`;
}

/* ---------- 先生に送る文章 ---------- */
function buildReport(r) {
  const p = S.settings.profile;
  const L = [];
  L.push(`【まいにち記録】${jpDate(r.date)}${p.nickname}`);
  const dn = dayNumber(r.date);
  if (dn && dn > 0) L.push(`スタートから${dn}日目`);
  let wline = '体重 ';
  if (r.weight != null) {
    wline += `${r.weight.toFixed(2)}kg`;
    const prev = prevWithWeight(r.date);
    if (prev) {
      const dd = Math.round((r.weight - prev.weight) * 100) / 100;
      wline += `（${prev.date === addDays(r.date, -1) ? '前日' : '前回'} ${signed(dd, 2)}）`;
    }
  } else wline += '―';
  wline += `／体脂肪率 ${r.fat != null ? r.fat.toFixed(1) + '%' : '―'}`;
  L.push(wline);
  L.push(`水分 ${fmtL(r.cups * 200)}（目安${waterTargetL().toFixed(1)}L）・塩ひとつまみ ${r.salt ? '○' : '×'}`);
  if (r.bowel.done === 'yes') {
    const det = [r.bowel.count && label(OPT.bowelCount, r.bowel.count), r.bowel.state && label(OPT.bowelState, r.bowel.state)].filter(Boolean).join('・');
    L.push(`お通じ ○${det ? `（${det}）` : ''}`);
  } else L.push(`お通じ ${r.bowel.done === 'no' ? '×' : '―'}`);
  { const el = energyLine(r); if (el) L.splice(L.findIndex(x => x.startsWith('体重 ')) + 1, 0, el); }
  const s = r.sleep;
  let sl = `睡眠 ${s.hours ? label(OPT.sleepHours, s.hours) : '―'}／寝つき ${s.onset ? SHORT.sleepOnset[s.onset] : '―'}／夜中 ${s.wake ? SHORT.sleepWake[s.wake] : '―'}／寝起き ${s.morning ? label(OPT.sleepMorning, s.morning) : '―'}`;
  if (s.bed || s.rise) sl += `（${s.bed || '?'}〜${s.rise || '?'}）`;
  L.push(sl);
  L.push(`お風呂 ${r.bath ? SHORT.bath[r.bath] : '―'}`);
  const body = [...r.body, ...(r.bodyOther.trim() ? [r.bodyOther.trim()] : [])];
  L.push(`体の変化 ${body.length ? body.join('・') : '―'}`);
  for (const [k, short] of MEALS) {
    const m = r.meals[k];
    if (m.skipped) { L.push(`${short} 食べなかった`); continue; }
    const parts = [];
    if (m.time) parts.push(m.time.replace(/^0(\d):/, '$1:'));
    if (m.text.trim()) parts.push(m.text.trim().replace(/\s*\n\s*/g, '、'));
    if (m.photos.length) parts.push(`（写真${m.photos.length}枚）`);
    if ((m.items || []).length) parts.push(`【約${kcal(mealKcal(m))}kcal】`);
    L.push(`${short} ${parts.length ? parts.join(' ').replace(' （写真', '（写真') : '―'}`);
  }
  if (hasIntake(r)) {
    const total = dayKcal(r), w = r.weight != null ? r.weight : (prevWithWeight(r.date) || {}).weight, e = energyInfo(w, r.date);
    const goal = e ? (e.target || e.keep) : null, d = goal ? total - goal : 0;
    L.push(`食べたカロリー 約${kcal(total)}kcal${goal ? `（目安${kcal(goal)}・${d > 0 ? kcal(d) + 'オーバー' : d < 0 ? 'あと' + kcal(-d) : 'ぴったり'}）` : ''}`);
  }
  { const bs = breakfastState(r); if (bs === 'drink' && !yesterdayOver(r)) L.push('※朝ごはんが飲み物だけでした'); }
  const list = S.settings.checklist;
  if (list.length) {
    const doneL = list.filter(c => r.checks[c.id]);
    L.push(`できたこと ${list.length}つ中${doneL.length}つ${doneL.length ? `（${doneL.map(c => c.label).join('・')}）` : ''}`);
  }
  const mood = MOODS.find(m => m.v === r.mood);
  L.push(`今日の気持ち ${mood ? mood.label.replace('\n', '') : '―'}`);
  L.push(`コメント ${r.comment.trim() || '―'}`);
  return L.join('\n');
}
async function reportFiles(r) {
  const files = [];
  for (const [k, short] of MEALS) {
    const m = r.meals[k];
    if (m.skipped) continue;
    let i = 1;
    for (const id of m.photos) {
      const b = await idb.get('photos', id);
      if (b) files.push(new File([b], `${r.date}_${short}${m.photos.length > 1 ? i : ''}.jpg`, { type: 'image/jpeg' }));
      i++;
    }
  }
  return files;
}
const platform = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'ios' : /Android/.test(navigator.userAgent) ? 'android' : 'other';

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch (e) {
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, text.length);
    let ok = false; try { ok = document.execCommand('copy'); } catch (_) { }
    ta.remove(); return ok;
  }
}

let SHEET = null; // { kind:'day'|'summary', text, date?, files }
async function openSendSheet(kind = 'day', text = null, afterSheet = false) {
  await flushSaves();
  let files = [];
  if (kind === 'day') {
    const r = rec();
    text = buildReport(r);
    files = await reportFiles(r);
  }
  SHEET = { kind, text, date: S.date, files };
  const lineUrl = lineURL();
  const canShare = !!navigator.share;
  const canFiles = files.length && navigator.canShare && navigator.canShare({ files });
  $('#sheet-root').innerHTML = `<div class="sheet-bg" data-act="closesheet"><div class="sheet" role="dialog" aria-modal="true" aria-label="先生に送る">
    <div class="row" style="align-items:center"><h2 style="flex:1;margin:0">${kind === 'register' ? '登録のお知らせを送る' : '先生に送る'}</h2>
      <button class="iconbtn" style="flex:none" data-act="closesheet" aria-label="閉じる">${icon('close')}</button></div>
    ${afterSheet ? `<div class="sent" style="margin:4px 0 10px">${icon('check')}記録が届きました。つづけて、LINEで先生に送ってください</div>` : ''}
    <div class="preview">${esc(text)}</div>
    ${files.length ? `<p class="small">食事の写真：${files.length}枚</p>` : ''}
    <button class="btn" data-act="share">${icon('line')}${canShare ? (canFiles ? '文章と写真をLINEで送る' : '文章をLINEで送る') : 'LINEで送る'}</button>
    <div class="howto"><ol>
      <li>ボタンを押すと、送り先を選ぶ画面が出ます。「LINE」を選んでください。</li>
      <li>先生のトークを選んで、送信します。</li>
      ${files.length ? `<li>文章は、先にコピーしてあります。写真だけが届いた時は、LINEの入力欄を長押しして「ペースト（貼り付け）」で文章を送ってください。</li>` : ''}
    </ol></div>
    <div class="row">
      <button class="btn sub sm" data-act="copy">${icon('copy')}文章をコピー</button>
      ${lineUrl ? `<a class="btn sub sm" href="${esc(lineUrl)}" target="_blank" rel="noopener" data-act="openline">${icon('line')}先生のLINE</a>` : ''}
    </div>
    ${files.length && !canFiles ? `<p class="note">この機種では、写真をいっしょに送れないことがあります。その時は、LINEのトーク画面で、写真をアルバムから選んで送ってください。</p>
      <button class="btn ghost sm" data-act="savephotos">${icon('save')}写真をスマホに保存する</button>` : ''}
    ${kind === 'day' ? `<button class="btn ghost sm" data-act="marksent">${rec(SHEET.date).sentAt ? '「送信済み」をはずす' : '送った（送信済みにする）'}</button>` : ''}
    ${kind === 'register' ? `<button class="btn ghost sm" data-act="markreg">送った</button>` : ''}
  </div></div>`;
}
function closeSheet() { $('#sheet-root').innerHTML = ''; SHEET = null; }
async function markReg() {
  if (!S.settings.registeredSentAt) { S.settings.registeredSentAt = new Date().toISOString(); await saveSettings(); }
}
function markSent(date) {
  const r = rec(date);
  if (!r.sentAt || (r.updatedAt && r.updatedAt > r.sentAt)) { r.sentAt = new Date().toISOString(); idb.put('records', Object.assign(r, { updatedAt: r.sentAt })); }
}
async function doShare() {
  const { text, files, kind, date } = SHEET;
  await copyText(text);
  const lineShare = 'https://line.me/R/share?text=' + encodeURIComponent(text);
  if (navigator.share) {
    try {
      if (files.length && navigator.canShare && navigator.canShare({ files })) {
        await navigator.share({ files, text });
      } else {
        await navigator.share({ text });
      }
      if (kind === 'day') markSent(date); else if (kind === 'register') markReg();
      closeSheet(); render(); toast('送りました。おつかれさまでした');
    } catch (e) {
      if (e && e.name === 'AbortError') return; // 本人がやめた
      // 写真つきで失敗した時は、文章だけで送る
      try { await navigator.share({ text }); if (kind === 'day') markSent(date); else if (kind === 'register') markReg(); closeSheet(); render(); toast('文章を送りました。写真はLINEで選んで送ってください'); }
      catch (e2) { if (e2 && e2.name !== 'AbortError') location.href = lineShare; }
    }
  } else {
    if (kind === 'day') markSent(date); else if (kind === 'register') markReg();
    window.open(lineShare, '_blank', 'noopener');
    closeSheet(); render();
  }
}
async function savePhotos() {
  for (const f of SHEET.files) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(f); a.download = f.name;
    document.body.appendChild(a); a.click(); a.remove();
    await new Promise(r => setTimeout(r, 300));
  }
}

/* ---------- 先生のスプレッドシートに送る ---------- */
let SENDING = false;
function newId() { return (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)); }
async function ensureStudentId() { if (!S.settings.studentId) { S.settings.studentId = newId(); await saveSettings(); } return S.settings.studentId; }
async function postSheet(payload) {
  const res = await fetch(SHEET_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(Object.assign({ token: APP_TOKEN }, payload)) });
  const j = await res.json();
  if (!j.ok) throw new Error(j.error || 'failed');
  return j;
}
function sheetFields(r) {
  const L = buildReport(r).split('\n');
  const g = p => { const l = L.find(x => x.startsWith(p)); return l ? l.slice(p.length).trim() : ''; };
  return { water: g('水分 '), bowel: g('お通じ '), sleep: g('睡眠 '), bath: g('お風呂 '), body: g('体の変化 '), breakfast: g('朝 '), lunch: g('昼 '), dinner: g('夜 '), snack: g('間食 '), checks: g('できたこと '), mood: g('今日の気持ち '), comment: r.comment.trim() };
}
async function sendRegisterSheet(silent = false) {
  try {
    await postSheet({ type: 'register', studentId: await ensureStudentId(), profile: Object.assign({}, S.settings.profile, { consentAt: S.settings.consentAt }) });
    S.settings.registeredSentAt = S.settings.sheetRegAt = new Date().toISOString(); await saveSettings();
    syncImportedSheet();
    if (!silent) toast('先生に登録が届きました');
    return true;
  } catch (e) { if (!silent) toast('送れませんでした。電波のよい所で、もう一度押してください'); return false; }
}
/** 先生のリンク・ファイルで入れた「これまでの記録」を、先生のスプレッドシートにも届ける */
let SYNCING = false;
function importedReport(r) {
  const L = buildReport(r).split('\n');
  const i = L.findIndex(x => x.startsWith('体重 '));
  return L.slice(0, i + 1).concat('（アプリを使う前の、これまでの記録です）').join('\n');
}
async function syncImportedSheet() {
  if (!sheetMode() || SYNCING || !S.settings.profile) return;
  SYNCING = true;
  try {
    const list = Object.values(S.records).filter(r => r.imported && !r.sentAt).sort((a, b) => a.date < b.date ? -1 : 1);
    for (const r of list) {
      await postSheet({ type: 'day', studentId: await ensureStudentId(), nickname: S.settings.profile.nickname, date: r.date, weight: r.weight, fat: r.fat,
        fields: {}, text: importedReport(r), photos: [], photoUrls: {} });
      r.sentAt = new Date().toISOString(); r.updatedAt = r.sentAt;
      await idb.put('records', r);
    }
  } catch (e) { /* 電波が悪い時は、次に送る時にまた試す */ }
  SYNCING = false;
}
async function sendDaySheet() {
  if (SENDING) return;
  await flushSaves();
  const date = S.date, r = rec(date);
  SENDING = true; updateProgress();
  try {
    if (!S.settings.sheetRegAt) await sendRegisterSheet(true);
    syncImportedSheet();
    /* 写真はGoogleドライブに送らない（2026-12-29 先生のご希望）。写真は、このあとLINEで先生に送る */
    await postSheet({ type: 'day', studentId: await ensureStudentId(), nickname: S.settings.profile.nickname, date, weight: r.weight, fat: r.fat,
      fields: sheetFields(r), text: buildReport(r), photos: [], photoUrls: {} });
    r.sentAt = new Date().toISOString(); r.updatedAt = r.sentAt;
    await idb.put('records', r);
    SENDING = false;
    if (S.date === date && S.view === 'today') render();
    await openSendSheet('day', null, true);
  } catch (e) {
    SENDING = false; updateProgress();
    toast('送れませんでした。電波のよい所で、もう一度押してください');
  }
}
function buildRegisterText() {
  const p = S.settings.profile;
  const L = ['【登録のお知らせ】はるか式　まいにち記録'];
  L.push(`ニックネーム：${p.nickname}`);
  L.push(`フルネーム：${p.fullname}`);
  L.push(`生年月日：${birthText(p.birth)}（${calcAge(p.birth, todayKey())}歳）`);
  L.push(`身長：${p.height}cm`);
  L.push(`スタートの日：${p.startDate ? jpDate(p.startDate) : '―'}`);
  L.push(`スタート時：体重 ${p.startWeight}kg${p.startFat ? `／体脂肪率 ${p.startFat}%` : ''}`);
  L.push(`目標体重：${p.goalWeight ? p.goalWeight + 'kg' : '―'}${p.goalDate ? `（${jpDate(p.goalDate)}まで）` : ''}`);
  L.push(`活動量：${(ACTIVITY.find(a => a.v === (Number(p.activity) || 1)) || ACTIVITY[0]).label}`);
  L.push('アプリの登録をしました。よろしくお願いします。');
  return L.join('\n');
}

/* ---------- グラフ ---------- */
function weightSeries() {
  return Object.values(S.records).filter(r => r.weight != null).sort((a, b) => a.date < b.date ? -1 : 1);
}
function monthlyAverages(series, past = (S.settings && S.settings.pastMonthly) || {}) {
  const m = {};
  for (const r of series) { const k = r.date.slice(0, 7); (m[k] = m[k] || []).push(r.weight); }
  const out = {};
  for (const k of Object.keys(m)) out[k] = { month: k, avg: m[k].reduce((a, b) => a + b, 0) / m[k].length, n: m[k].length };
  // 手入力の月平均がある月は、そちらを使う（その月の毎日の記録が少ない時のため）
  for (const [k, v] of Object.entries(past)) if (typeof v === 'number' && v > 0) out[k] = { month: k, avg: v, n: 0, past: true };
  return Object.keys(out).sort().map(k => out[k]);
}
function niceTicks(min, max, count = 4) {
  const span = max - min || 1;
  const raw = span / count;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map(x => x * p).find(x => x >= raw);
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
  const t = []; for (let v = lo; v <= hi + step / 2; v += step) t.push(Math.round(v * 100) / 100);
  return t;
}
/** 折れ線グラフ（日付の間隔どおり） */
function lineChart(pts, { color = '#C2185B', digits = 1, unit = '', goal = null, from, to }) {
  const W = 340, H = 190, L = 40, R = 12, T = 14, B = 28;
  if (!pts.length) return '<p class="empty">まだ記録がありません</p>';
  const vals = pts.map(p => p.v).concat(goal != null ? [goal] : []);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi - lo < 1) { const c = (hi + lo) / 2; lo = c - 0.5; hi = c + 0.5; }
  const ticks = niceTicks(lo, hi, 4);
  lo = ticks[0]; hi = ticks[ticks.length - 1];
  const t0 = parseKey(from || pts[0].date).getTime(), t1 = parseKey(to || pts[pts.length - 1].date).getTime();
  const x = d => L + (t1 === t0 ? (W - L - R) / 2 : (parseKey(d).getTime() - t0) / (t1 - t0) * (W - L - R));
  const y = v => T + (hi - v) / (hi - lo) * (H - T - B);
  let g = '';
  const td = ticks.every(t => Number.isInteger(t)) ? 0 : ticks.every(t => Number.isInteger(Math.round(t * 10) / 10) || Math.abs(t * 10 - Math.round(t * 10)) < 1e-6) ? 1 : 2;
  for (const t of ticks) g += `<line x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}" stroke="#F0E3E8"/><text x="${L - 6}" y="${y(t) + 4}" font-size="11" fill="#7A6670" text-anchor="end">${t.toFixed(td)}</text>`;
  if (goal != null) g += `<line x1="${L}" x2="${W - R}" y1="${y(goal)}" y2="${y(goal)}" stroke="#5E8C6A" stroke-dasharray="5 4" stroke-width="1.5"/><text x="${W - R}" y="${y(goal) - 5}" font-size="11" fill="#5E8C6A" text-anchor="end">目標 ${goal}</text>`;
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.date).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
  const dots = pts.length <= 45 ? pts.map(p => `<circle cx="${x(p.date).toFixed(1)}" cy="${y(p.v).toFixed(1)}" r="3.2" fill="#fff" stroke="${color}" stroke-width="2"/>`).join('') : '';
  const last = pts[pts.length - 1];
  const fl = d => { const dd = parseKey(d); return `${dd.getMonth() + 1}/${dd.getDate()}`; };
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="グラフ">
    ${g}
    <path d="${path}" fill="none" stroke="${color}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>
    ${dots}
    <text x="${L}" y="${H - 8}" font-size="11" fill="#7A6670">${fl(from || pts[0].date)}</text>
    <text x="${W - R}" y="${H - 8}" font-size="11" fill="#7A6670" text-anchor="end">${fl(to || last.date)}</text>
    <text x="${Math.min(x(last.date), W - R - 2)}" y="${y(last.v) - 9}" font-size="12" font-weight="700" fill="${color}" text-anchor="${x(last.date) > W - 60 ? 'end' : 'middle'}">${last.v.toFixed(digits)}${unit}</text>
  </svg>`;
}
function barChart(months) {
  const W = 340, H = 200, L = 8, R = 8, T = 24, B = 30;
  if (!months.length) return '<p class="empty">まだ記録がありません</p>';
  const show = months.slice(-12);
  const vals = show.map(m => m.avg);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  const base = Math.floor(lo - Math.max(1, (hi - lo) * 0.6));
  const top = hi + (hi - lo) * 0.1 + 0.2;
  const bw = (W - L - R) / show.length;
  const y = v => T + (top - v) / (top - base) * (H - T - B);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="月ごとの平均体重">
    <line x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}" stroke="#EAD9E0"/>
    ${show.map((m, i) => {
      const cx = L + bw * i + bw / 2, w = Math.min(36, bw * 0.62);
      const isLast = i === show.length - 1;
      return `<rect x="${(cx - w / 2).toFixed(1)}" y="${y(m.avg).toFixed(1)}" width="${w.toFixed(1)}" height="${(H - B - y(m.avg)).toFixed(1)}" rx="6" fill="${isLast ? '#C2185B' : m.past ? '#F5D3E0' : '#EBA9C1'}" ${m.past ? 'stroke="#EBA9C1" stroke-width="1.5" stroke-dasharray="4 3"' : ''}/>
      <text x="${cx}" y="${(y(m.avg) - 6).toFixed(1)}" font-size="${show.length > 8 ? 9.5 : show.length > 5 ? 10.5 : 11}" text-anchor="middle" fill="#4A1F35" font-weight="700">${(Math.round(m.avg * 100 + 1e-6) / 100).toFixed(show.length > 8 ? 1 : 2)}</text>
      <text x="${cx}" y="${H - B + 17}" font-size="11" text-anchor="middle" fill="#7A6670">${Number(m.month.slice(5))}月</text>`;
    }).join('')}
  </svg>`;
}
function renderGraph() {
  const p = S.settings.profile;
  const series = weightSeries();
  const today = todayKey();
  const latest = series[series.length - 1];
  const startW = Number(p.startWeight);
  const dn = dayNumber();
  let from = null;
  if (S.range === 'week') from = addDays(today, -6);
  if (S.range === 'month') from = addDays(today, -29);
  const inRange = series.filter(r => !from || r.date >= from);
  const wPts = inRange.map(r => ({ date: r.date, v: r.weight }));
  const fPts = inRange.filter(r => r.fat != null).map(r => ({ date: r.date, v: r.fat }));
  const months = monthlyAverages(series);
  const goal = p.goalWeight ? Number(p.goalWeight) : null;
  const ch = latest ? Math.round((latest.weight - startW) * 100) / 100 : null;
  let mMsg = '';
  if (months.length >= 2) {
    const a = months[months.length - 2], b = months[months.length - 1];
    const d = Math.round((b.avg - a.avg) * 100) / 100;
    mMsg = d < 0 ? `${Number(b.month.slice(5))}月の平均は、先月より <b style="color:#5E8C6A">${Math.abs(d).toFixed(2)}kg</b> 下がっています。` :
      d > 0 ? `${Number(b.month.slice(5))}月の平均は、先月より ${d.toFixed(2)}kg 上がっています。月の途中は、上がったり下がったりしながら進みます。大丈夫ですよ。` :
        '先月と同じくらいです。';
  }
  return `<header class="top">${headerFlowers()}<div class="wrap"><div class="brand">はるか式　まいにち記録</div><h1 class="hello">グラフ・まとめ</h1></div></header>
  <main class="wrap">
    <section class="card">
      <h2 style="font-size:18px">スタートからの変化</h2>
      <div class="stat-row" style="margin-top:10px">
        <div><div class="k">スタート</div><div class="v">${startW ? startW.toFixed(2) : '―'}<small style="font-size:14px">kg</small></div><div class="k">${p.startDate ? mdDate(p.startDate) : ''}</div></div>
        ${icon('arrow')}
        <div><div class="k">いま</div><div class="v">${latest ? latest.weight.toFixed(2) : '―'}<small style="font-size:14px">kg</small></div><div class="k">${latest ? mdDate(latest.date) : ''}</div></div>
      </div>
      ${ch != null && startW ? `<div class="bigchange">${ch <= 0 ? `スタートから <b>${Math.abs(ch).toFixed(2)}kg</b> 減りました` : `スタートより ${ch.toFixed(2)}kg 多めです。月の平均で見ていきましょう`}</div>` : ''}
      <div class="tiles">
        <div class="tile"><div class="k">何日目</div><div class="v">${dn && dn > 0 ? dn : '―'}<small> 日目</small></div></div>
        <div class="tile"><div class="k">記録した日</div><div class="v">${Object.values(S.records).filter(hasContent).length}<small> 日</small></div></div>
        ${goal ? `<div class="tile"><div class="k">目標体重</div><div class="v">${goal.toFixed(1)}<small> kg</small></div></div>
        <div class="tile"><div class="k">目標まで</div><div class="v">${latest ? Math.max(0, latest.weight - goal).toFixed(2) : '―'}<small> kg</small></div></div>` : ''}
      </div>
    </section>

    <section class="card">
      <h2 style="font-size:18px">体重・体脂肪率の変化</h2>
      <div class="seg" style="margin-top:10px">${[['week', '1週間'], ['month', '1ヶ月'], ['all', '全部']].map(([k, l]) => `<button class="${S.range === k ? 'on' : ''}" data-act="range" data-v="${k}">${l}</button>`).join('')}</div>
      <div class="label" style="margin-top:14px">体重（kg）</div>
      ${lineChart(wPts, { color: '#C2185B', digits: 2, unit: 'kg', goal: S.range === 'all' ? goal : null, from: from || (wPts[0] && wPts[0].date), to: from ? today : (wPts.length ? wPts[wPts.length - 1].date : today) })}
      <div class="label">体脂肪率（%）</div>
      ${lineChart(fPts, { color: '#8A5A75', digits: 1, unit: '%', from: from || (fPts[0] && fPts[0].date), to: from ? today : (fPts.length ? fPts[fPts.length - 1].date : today) })}
    </section>

    <section class="card">
      <h2 style="font-size:18px">月ごとの平均体重</h2>
      <p class="small" style="margin:4px 0 0">1日の数字より、毎月の平均で見るのが、はるか式です。</p>
      ${barChart(months)}
      ${months.some(m => m.past) ? `<p class="small" style="margin:4px 0 0">うすい色の棒（${months.filter(m => m.past).map(m => Number(m.month.slice(5)) + '月').join('・')}）は、これまでの記録の「月の平均」です。</p>` : ''}
      ${mMsg ? `<p style="margin:8px 0 0;font-size:16px">${mMsg}</p>` : ''}
    </section>

    ${renderSummaryCard()}
  </main>`;
}

/* ---------- 1週間・1ヶ月のまとめ ---------- */
function periodOf(mode, anchor) {
  if (mode === 'week') {
    const d = parseKey(anchor);
    const mon = addDays(anchor, -((d.getDay() + 6) % 7)); // 月曜はじまり
    return { from: mon, to: addDays(mon, 6) };
  }
  const [y, m] = anchor.split('-').map(Number);
  return { from: `${y}-${pad(m)}-01`, to: keyOf(new Date(y, m, 0)) };
}
function prevAnchor(mode, anchor, dir) {
  if (mode === 'week') return addDays(anchor, 7 * dir);
  const [y, m] = anchor.split('-').map(Number);
  return keyOf(new Date(y, m - 1 + dir, 1));
}
function summarize(mode, anchor) {
  const { from, to } = periodOf(mode, anchor);
  const rs = Object.values(S.records).filter(r => r.date >= from && r.date <= to && hasContent(r)).sort((a, b) => a.date < b.date ? -1 : 1);
  const ws = rs.filter(r => r.weight != null);
  const fs = rs.filter(r => r.fat != null);
  const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
  const pp = periodOf(mode, prevAnchor(mode, anchor, -1));
  const prevW = Object.values(S.records).filter(r => r.date >= pp.from && r.date <= pp.to && r.weight != null).map(r => r.weight);
  const end = to > todayKey() ? todayKey() : to;
  const days = Math.max(0, daysBetween(from, end) + 1);
  const tCups = targetCups();
  const moods = {};
  rs.forEach(r => { if (r.mood) moods[r.mood] = (moods[r.mood] || 0) + 1; });
  const listN = S.settings.checklist.length;
  const checkRates = listN ? rs.map(r => checkCount(r) / listN) : [];
  return {
    from, to, days, n: rs.length,
    avgW: avg(ws.map(r => r.weight)), prevAvgW: avg(prevW),
    firstW: ws[0], lastW: ws[ws.length - 1],
    minW: ws.length ? ws.reduce((a, b) => b.weight < a.weight ? b : a) : null,
    avgF: avg(fs.map(r => r.fat)),
    water: rs.filter(r => r.cups >= tCups).length,
    salt: rs.filter(r => r.salt).length,
    bowel: rs.filter(r => r.bowel.done === 'yes').length,
    tub: rs.filter(r => r.bath === 'tub').length,
    sleepGood: rs.filter(r => r.sleep.morning === 'good').length,
    checkAvg: checkRates.length ? Math.round(avg(checkRates) * 100) : null,
    sent: rs.filter(r => r.sentAt).length,
    moods
  };
}
function periodTitle(mode, s) {
  if (mode === 'week') { const f = k => { const d = parseKey(k); return `${d.getMonth() + 1}/${d.getDate()}（${WD[d.getDay()]}）`; }; return `${f(s.from)} 〜 ${f(s.to)}`; }
  const [y, m] = s.from.split('-');
  return `${y}年${Number(m)}月`;
}
function renderSummaryCard() {
  const mode = S.sumMode;
  const s = summarize(mode, S.sumAnchor);
  const isCurrent = s.to >= todayKey();
  const word = mode === 'week' ? '週' : '月';
  const d = s.avgW != null && s.prevAvgW != null ? Math.round((s.avgW - s.prevAvgW) * 100) / 100 : null;
  const bar = (k, n) => `<div class="barline"><span>${k}</span><span class="track"><span class="fill" style="width:${s.days ? Math.min(100, n / s.days * 100) : 0}%;display:block"></span></span><span class="n">${n}日</span></div>`;
  return `<section class="card" id="summary">
    <h2 style="font-size:18px">まとめ</h2>
    <div class="seg" style="margin-top:10px">${[['week', '1週間ごと'], ['month', '1ヶ月ごと']].map(([k, l]) => `<button class="${mode === k ? 'on' : ''}" data-act="summode" data-v="${k}">${l}</button>`).join('')}</div>
    <div class="periodnav">
      <button class="iconbtn" data-act="sumnav" data-v="-1" aria-label="前の${word}">${icon('left')}</button>
      <div class="t">${periodTitle(mode, s)}<small>${isCurrent ? `今${word}（${s.days}日目まで）` : ''}</small></div>
      <button class="iconbtn" data-act="sumnav" data-v="1" aria-label="次の${word}" ${isCurrent ? 'disabled' : ''}>${icon('right')}</button>
    </div>
    ${s.n === 0 ? `<p class="empty">この${word}の記録はまだありません</p>` : `
    <div class="tiles">
      <div class="tile"><div class="k">平均体重</div><div class="v">${s.avgW != null ? s.avgW.toFixed(2) : '―'}<small> kg</small></div></div>
      <div class="tile"><div class="k">前の${word}の平均より</div><div class="v" style="color:${d != null && d < 0 ? '#5E8C6A' : '#4A1F35'}">${d != null ? signed(d, 2) : '―'}<small> kg</small></div></div>
      <div class="tile"><div class="k">はじめ → おわり</div><div class="v" style="font-size:17px">${s.firstW ? s.firstW.weight.toFixed(2) : '―'} → ${s.lastW ? s.lastW.weight.toFixed(2) : '―'}</div></div>
      <div class="tile"><div class="k">平均体脂肪率</div><div class="v">${s.avgF != null ? s.avgF.toFixed(1) : '―'}<small> %</small></div></div>
    </div>
    ${d != null && d < 0 ? `<p style="margin:10px 0 0">前の${word}より、平均で <b style="color:#5E8C6A">${Math.abs(d).toFixed(2)}kg</b> 下がっています。</p>` : d != null && d > 0 ? `<p style="margin:10px 0 0" class="small">前の${word}より少し上がっていますが、水分の動きのことも多いです。月の平均で見ていきましょう。</p>` : ''}
    <div class="label" style="margin-top:14px">記録した日 ${s.n}日 / ${s.days}日</div>
    <div class="bars-list">
      ${bar('水分の目安', s.water)}${bar('塩ひとつまみ', s.salt)}${bar('お通じ', s.bowel)}${bar('湯船', s.tub)}${bar('寝起きすっきり', s.sleepGood)}
    </div>
    ${s.checkAvg != null ? `<p class="small" style="margin:6px 0 0">できたことチェック：平均 ${s.checkAvg}%</p>` : ''}
    <p class="small" style="margin:4px 0 0">7割できていれば十分です。</p>
    <button class="btn sub" style="margin-top:14px" data-act="sendsum">${icon('send')}このまとめを先生に送る</button>`}
  </section>`;
}
function buildSummaryText(mode, anchor) {
  const s = summarize(mode, anchor);
  const p = S.settings.profile;
  const word = mode === 'week' ? '週' : '月';
  const t = mode === 'week' ? `${jpDate(s.from)}〜${mdDate(s.to)}` : periodTitle(mode, s);
  const d = s.avgW != null && s.prevAvgW != null ? Math.round((s.avgW - s.prevAvgW) * 100) / 100 : null;
  const L = [`【${mode === 'week' ? '1週間' : '1ヶ月'}のまとめ】${t} ${p.nickname}`];
  L.push(`記録した日 ${s.n}日／${s.days}日`);
  L.push(`平均体重 ${s.avgW != null ? s.avgW.toFixed(2) + 'kg' : '―'}${d != null ? `（前の${word}より ${signed(d, 2)}）` : ''}`);
  if (s.firstW) L.push(`体重 ${s.firstW.weight.toFixed(2)}kg → ${s.lastW.weight.toFixed(2)}kg`);
  if (s.avgF != null) L.push(`平均体脂肪率 ${s.avgF.toFixed(1)}%`);
  L.push(`水分の目安に届いた日 ${s.water}日・塩ひとつまみ ${s.salt}日`);
  L.push(`お通じが出た日 ${s.bowel}日`);
  L.push(`湯船につかった日 ${s.tub}日`);
  L.push(`寝起きすっきりの日 ${s.sleepGood}日`);
  if (s.checkAvg != null) L.push(`できたこと 平均${s.checkAvg}%`);
  const mm = MOODS.filter(m => s.moods[m.v]).map(m => `${m.label.replace('\n', '')} ${s.moods[m.v]}日`);
  if (mm.length) L.push(`気持ち ${mm.join('・')}`);
  if (p.startWeight && s.lastW) {
    const c = Math.round((s.lastW.weight - Number(p.startWeight)) * 100) / 100;
    L.push(`スタートから ${signed(c, 2)}kg（${dayNumber(s.lastW.date)}日目）`);
  }
  return L.join('\n');
}

/* ---------- カレンダー ---------- */
function renderCalendar() {
  const [y, m] = S.calMonth.split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const days = new Date(y, m, 0).getDate();
  const today = todayKey();
  const cells = [];
  for (let i = 0; i < first.getDay(); i++) cells.push('<span></span>');
  for (let d = 1; d <= days; d++) {
    const k = `${y}-${pad(m)}-${pad(d)}`;
    const r = S.records[k];
    const has = hasContent(r);
    const future = k > today;
    cells.push(`<button class="${has ? 'rec' : ''} ${k === today ? 'today' : ''} ${k === S.date && S.date !== today ? 'sel' : ''}" data-act="goto" data-v="${k}" ${future ? 'disabled' : ''} aria-label="${m}月${d}日${has ? ' 記録あり' : ''}${r && r.sentAt ? ' 送信済み' : ''}">${d}<span class="dot ${r && r.sentAt ? 'sent' : ''}"></span></button>`);
  }
  const monthKeys = Object.keys(S.records).filter(k => k.startsWith(S.calMonth) && hasContent(S.records[k]));
  const curMonth = today.slice(0, 7);
  const elapsed = S.calMonth === curMonth ? Number(today.slice(8)) : S.calMonth < curMonth ? days : 0;
  const total = Object.values(S.records).filter(hasContent).length;
  const last30 = Object.keys(S.records).filter(k => k > addDays(today, -30) && k <= today && hasContent(S.records[k])).length;
  return `<header class="top">${headerFlowers()}<div class="wrap"><div class="brand">はるか式　まいにち記録</div><h1 class="hello">カレンダー</h1></div></header>
  <main class="wrap">
    <section class="card">
      <div class="periodnav" style="margin-top:0">
        <button class="iconbtn" data-act="calnav" data-v="-1" aria-label="前の月">${icon('left')}</button>
        <div class="t">${y}年${m}月</div>
        <button class="iconbtn" data-act="calnav" data-v="1" aria-label="次の月" ${S.calMonth >= curMonth ? 'disabled' : ''}>${icon('right')}</button>
      </div>
      <div class="cal">${WD.map((w, i) => `<div class="wd ${i === 0 ? 'sun' : i === 6 ? 'sat' : ''}">${w}</div>`).join('')}${cells.join('')}</div>
      <div class="cal-legend"><span><i style="background:var(--pink2)"></i>記録した日</span><span><i style="background:var(--green);width:8px;height:8px;border-radius:50%"></i>送信済み</span></div>
      <p class="small" style="margin:10px 0 0">日付をタップすると、その日の記録を見たり、直したりできます。</p>
    </section>
    <section class="card">
      <h2 style="font-size:18px">記録のあゆみ</h2>
      <div class="tiles">
        <div class="tile"><div class="k">この月に記録した日</div><div class="v">${monthKeys.length}<small> 日${elapsed ? ` / ${elapsed}日` : ''}</small></div></div>
        <div class="tile"><div class="k">これまでに記録した日</div><div class="v">${total}<small> 日</small></div></div>
        <div class="tile" style="grid-column:1/-1"><div class="k">この30日で記録した日</div><div class="v">${last30}<small> 日 / 30日</small></div></div>
      </div>
      <p style="margin:10px 0 0;font-size:16px">${last30 >= 21 ? 'とてもよく続いています。' : 'できる日に、できる分だけで大丈夫ですよ。'}7割できていれば十分です。</p>
    </section>
  </main>`;
}

/* ---------- ガイド ---------- */
function renderGuide() {
  const G = window.HARUKA_GUIDE || [];
  return `<header class="top">${headerFlowers()}<div class="wrap"><div class="brand">はるか式　まいにち記録</div><h1 class="hello">はるか式ガイド</h1></div></header>
  <main class="wrap">
    <p class="small" style="margin:8px 0 0">知りたいことをタップすると、ひらきます。</p>
    ${G.map(g => {
      const open = S.openGuide === g.id;
      return `<section class="card" id="guide-${g.id}" style="padding:0;overflow:hidden">
        <button data-act="guide" data-v="${g.id}" aria-expanded="${open}" style="width:100%;min-height:60px;border:0;background:#fff;display:flex;align-items:center;gap:10px;padding:12px 16px;text-align:left">
          <span class="guide-ic" style="color:var(--rose);display:grid">${icon('leaf')}</span>
          <span style="flex:1;font-size:17px;font-weight:700;color:var(--bordeaux)">${esc(g.title)}</span>
          <span class="guide-ic" style="color:var(--muted);display:grid;width:24px">${icon(open ? 'up' : 'down')}</span>
        </button>
        ${open ? `<div style="padding:0 16px 16px">${g.body && g.body.length ? guideBody(g.body) : '<p class="small" style="margin:0">先生の内容を準備中です。もうしばらくお待ちください。</p>'}</div>` : ''}
      </section>`;
    }).join('')}
  </main>`;
}

function guideBody(body) {
  return body.map(b => {
    if (typeof b === 'string') return `<p class="g-p">${esc(b)}</p>`;
    if (b.h) return `<h3 class="g-h">${esc(b.h)}</h3>`;
    if (b.point) return `<p class="g-point">${esc(b.point)}</p>`;
    if (b.list) return `<ul class="g-list">${b.list.map(t => `<li>${esc(t)}</li>`).join('')}</ul>`;
    if (b.steps) return `<ol class="g-steps">${b.steps.map((t, i) => `<li><span class="n">${i + 1}</span><span>${esc(t)}</span></li>`).join('')}</ol>`;
    if (b.table) { const t = b.table; return `<div class="g-tbl"><table>${t.cap ? `<caption>${esc(t.cap)}</caption>` : ''}<thead><tr>${t.head.map(h => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${t.rows.map(r => `<tr>${r.map((c, i) => i ? `<td>${esc(c)}</td>` : `<th scope="row">${esc(c)}</th>`).join('')}</tr>`).join('')}</tbody></table></div>`; }
    if (b.img) return `<figure class="g-img"><img src="${esc(b.img)}" alt="${esc(b.alt || '')}" loading="lazy">${b.alt ? `<figcaption>${esc(b.alt)}</figcaption>` : ''}</figure>`;
    return '';
  }).join('');
}

/* ---------- 設定 ---------- */
function renderSettings() {
  const st = S.settings, p = st.profile;
  const age = calcAge(p.birth, todayKey());
  const lb = st.lastBackup;
  const W = st.water;
  const wrow = (k, l) => `<div class="stepper"><span class="k">${l}</span><button data-act="water" data-k="${k}" data-v="-0.1" aria-label="${l}を減らす">−</button><span class="v">${W[k].toFixed(1)}L</span><button data-act="water" data-k="${k}" data-v="0.1" aria-label="${l}を増やす" ${W[k] >= 1.5 ? 'disabled' : ''}>＋</button></div>`;
  return `<header class="top">${headerFlowers()}<div class="wrap"><div class="brand">はるか式　まいにち記録</div><h1 class="hello">設定</h1></div></header>
  <main class="wrap">
    <div class="privacy">${sheetMode() ? 'このアプリの記録は、あなたのスマホの中に保存されています。「先生に送る」を押した日の記録だけが、先生のGoogleスプレッドシートに届きます（見られるのは先生だけです）。' : 'このアプリの記録は、あなたのスマホの中だけに保存されています。'}</div>

    <section class="card">
      <h2 style="font-size:18px">プロフィール</h2>
      <div class="small" style="margin-top:6px;color:var(--text)">
        ${esc(p.nickname)}さん（${esc(p.fullname)}）<br>
        ${birthText(p.birth)}生まれ・${age}歳<br>
        身長 ${esc(p.height)}cm<br>
        スタート ${p.startDate ? jpDate(p.startDate) : '―'}／${esc(p.startWeight)}kg${p.startFat ? `・${esc(p.startFat)}%` : ''}<br>
        目標体重 ${p.goalWeight ? esc(p.goalWeight) + 'kg' : '―'}${p.goalDate ? `（${jpDate(p.goalDate)}まで）` : ''}<br>
        活動量 ${(ACTIVITY.find(a => a.v === (Number(p.activity) || 1)) || ACTIVITY[0]).label}<br>
      </div>
      <button class="btn sub" style="margin-top:12px" data-act="editprofile">プロフィールを直す</button>
      <button class="btn ghost sm" data-act="${sheetMode() ? 'sendreg-sheet' : 'sendreg'}">${icon('send')}先生に登録のお知らせを送る${S.settings.registeredSentAt ? '（送信済み）' : ''}</button>
    </section>

    <section class="card">
      <h2 style="font-size:18px">チェック項目の編集</h2>
      <p class="small" style="margin:4px 0 0">「今日のできたこと」の項目です。先生と相談して、足したり消したりできます。</p>
      <div class="listedit">${st.checklist.map((c, i) => `<div class="it"><span>${esc(c.label)}</span>
        <button data-act="cl-up" data-v="${i}" aria-label="上へ" ${i === 0 ? 'disabled' : ''}>${icon('up')}</button>
        <button data-act="cl-del" data-v="${i}" aria-label="消す">${icon('trash')}</button></div>`).join('')}</div>
      <div class="row" style="margin-top:6px"><input class="inp" id="cl-new" type="text" placeholder="新しい項目" style="flex:2"><button class="btn sm" style="flex:1" data-act="cl-add">${icon('plus')}足す</button></div>
    </section>

    <section class="card">
      <h2 style="font-size:18px">水分の目安（身長ごと）</h2>
      <p class="small" style="margin:4px 0 6px">いちばん多くて1.5Lまでです。いまの目安：<b>${waterTargetL().toFixed(1)}L</b></p>
      ${wrow('lt150', '150cm未満')}${wrow('s150', '150〜159cm')}${wrow('s160', '160〜169cm')}${wrow('s170', '170cm以上')}
      <label class="field"><span>おすすめの塩の名前</span><input class="inp" type="text" data-setting="saltName" value="${esc(st.saltName)}"></label>
    </section>

    <section class="card">
      <h2 style="font-size:18px">過去の月平均（手入力）</h2>
      <p class="small" style="margin:4px 0 8px">毎日の記録がない月の「月ごとの平均体重」です。グラフの「月ごとの平均体重」に出ます。</p>
      ${Object.keys(st.pastMonthly || {}).sort().map(k => `<div class="pm-row"><span class="k">${k.slice(0, 4)}年${Number(k.slice(5))}月</span>
        <input class="inp" inputmode="decimal" data-pm="${k}" value="${Number(st.pastMonthly[k]).toFixed(2)}" aria-label="${k.slice(0, 4)}年${Number(k.slice(5))}月の平均体重"><span>kg</span>
        <button class="iconbtn" data-act="pmdel" data-v="${k}" aria-label="${k.slice(0, 4)}年${Number(k.slice(5))}月を消す">${icon('trash')}</button></div>`).join('') || '<p class="small" style="margin:0 0 6px">まだありません</p>'}
      <div class="pm-add">
        <select class="inp" id="pm-y" aria-label="年">${[0, 1, 2].map(i => new Date().getFullYear() - i).map(y => `<option value="${y}">${y}年</option>`).join('')}</select>
        <select class="inp" id="pm-m" aria-label="月">${Array.from({ length: 12 }, (_, i) => `<option value="${pad(i + 1)}">${i + 1}月</option>`).join('')}</select>
        <input class="inp" id="pm-v" inputmode="decimal" placeholder="例：53.7" aria-label="平均体重（kg）">
      </div>
      <button class="btn ghost sm" data-act="pmadd">${icon('plus')}この月の平均を足す</button>
    </section>

    <section class="card">
      <h2 style="font-size:18px">記録のバックアップ</h2>
      <p class="small" style="margin:4px 0 0">機種変更や、うっかり消えた時のために、月に1回、ファイルに保存しておくと安心です。<br>
      前回の保存：${lb ? jpDate(lb.slice(0, 10)) : 'まだありません'}</p>
      <button class="btn" style="margin-top:10px" data-act="backup">${icon('save')}記録をファイルに保存（バックアップ）</button>
      ${navigator.canShare ? `<button class="btn ghost sm" data-act="backupshare">共有して保存する（うまく保存できない時）</button>` : ''}
      <button class="btn ghost sm" style="margin-top:10px" data-act="pastelink">${icon('open')}先生から届いたリンクを貼りつける</button>
      <label class="btn sub" style="margin-top:10px">${icon('open')}ファイルから戻す<input type="file" accept=".json,application/json" id="restore" hidden></label>
    </section>

    <section class="card">
      <h2 style="font-size:18px">ホーム画面に追加</h2>
      <p class="small" style="margin:4px 0 0;color:var(--text)">
      <b>iPhone</b>：Safariで開き、下の「共有」ボタン →「ホーム画面に追加」<br>
      <b>Android</b>：Chromeで開き、右上の「︙」→「ホーム画面に追加」（または「アプリをインストール」）<br>
      一度開けば、電波がない所でも使えます。</p>
    </section>

    <details class="more"><summary>そのほかの操作（記録を全部消す）</summary>
      <section class="card">
        <p class="small" style="margin:0 0 10px;color:var(--text)">このスマホの中の記録・写真・設定を、全部消します。消したものは元に戻せません。先にバックアップをおすすめします。</p>
        <button class="btn danger" data-act="wipe">${icon('trash')}記録を全部消す</button>
      </section>
    </details>
    <p class="note center">はるか式　まいにち記録　ver.${APP_VERSION}</p>
  </main>`;
}
function birthText(b) { if (!b) return '―'; const [y, m, d] = b.split('-').map(Number); return `${y}年${m}月${d}日`; }

/* ---------- プロフィール（はじめの1回） ---------- */
function dateSelects(name, val, minY, maxY) {
  const [y, m, d] = (val || '').split('-').map(Number);
  const ys = []; for (let i = maxY; i >= minY; i--) ys.push(i);
  const opt = (arr, cur, suf) => `<option value="">${suf}</option>` + arr.map(v => `<option value="${v}" ${v === cur ? 'selected' : ''}>${v}${suf}</option>`).join('');
  return `<div class="selects">
    <select class="inp" name="${name}-y" aria-label="年">${opt(ys, y, '年')}</select>
    <select class="inp" name="${name}-m" aria-label="月">${opt([...Array(12)].map((_, i) => i + 1), m, '月')}</select>
    <select class="inp" name="${name}-d" aria-label="日">${opt([...Array(31)].map((_, i) => i + 1), d, '日')}</select></div>`;
}
function renderProfileForm() {
  const draft = !S.settings.profile && S.settings.profileDraft;
  const p = S.settings.profile || S.settings.profileDraft || {};
  const nowY = new Date().getFullYear();
  const first = !S.settings.profile;
  return `${first ? `<div class="setup-hero wrap">
    <div class="logo-fl">${headerFlowers()}</div>
    <div class="brand">はるか式・内臓代謝ダイエット</div>
    <h1>まいにち記録</h1>
    <p class="small">はじめに、1回だけ教えてください。<br>あとから「設定」で直せます。</p></div>`
    : `<header class="top">${headerFlowers()}<div class="wrap"><div class="brand">はるか式　まいにち記録</div><h1 class="hello">プロフィールを直す</h1></div></header>`}
  <form class="wrap" id="profile-form" novalidate>
    ${draft ? `<div class="step-card"><div class="step-badge">これまでの記録を読みこみました</div>
      <p class="step-text">あとは、<b>空いている所</b>を入れて、いちばん下の<b>「はじめる」</b>を押してください。</p></div>` : ''}
    <section class="card">
      <label class="field"><span>ニックネーム<em class="req">必須</em></span><input class="inp" name="nickname" value="${esc(p.nickname)}" placeholder="アプリの中でお呼びする名前" autocomplete="nickname"></label>
      <label class="field"><span>フルネーム<em class="req">必須</em></span><input class="inp" name="fullname" value="${esc(p.fullname)}" autocomplete="name"></label>
      <div class="field"><span>生年月日（西暦）<em class="req">必須</em></span>${dateSelects('birth', p.birth, 1930, nowY - 10)}
        <div class="agebox" id="agebox">${p.birth ? `いま ${calcAge(p.birth, todayKey())}歳` : '年齢は、生年月日から自動で出ます'}</div></div>
      <label class="field"><span>身長（cm）<em class="req">必須</em></span><input class="inp" name="height" inputmode="decimal" value="${esc(p.height)}" placeholder="例：158"></label>
    </section>
    <section class="card">
      <div class="field"><span>スタートの日（講座を始めた日）<em class="req">必須</em></span>${dateSelects('start', p.startDate || todayKey(), 2024, nowY + 1)}</div>
      <label class="field"><span>スタート時の体重（kg）<em class="req">必須</em></span><input class="inp" name="startWeight" inputmode="decimal" value="${esc(p.startWeight)}" placeholder="例：55.20"></label>
      <label class="field"><span>スタート時の体脂肪率（%）</span><input class="inp" name="startFat" inputmode="decimal" value="${esc(p.startFat)}" placeholder="例：30.5"></label>
      <label class="field"><span>目標体重（kg）<em class="req">必須</em></span><input class="inp" name="goalWeight" inputmode="decimal" value="${esc(p.goalWeight)}" placeholder="例：48.0"></label>
      <div class="field"><span>目標の日（いつまでに）</span>${dateSelects('goal', p.goalDate || '', nowY, nowY + 3)}
        <div class="small">入れると、その日に目標体重になるための「1日の目安カロリー」が出ます</div></div>
    </section>
    <section class="card">
      <div class="field"><span>ふだんの動き方（活動量）<em class="req">必須</em></span>
        ${ACTIVITY.map(a => `<label class="actopt"><input type="radio" name="activity" value="${a.v}" ${(Number(p.activity) || 1) === a.v ? 'checked' : ''}><span><b>${a.label}</b><small>${a.desc}</small></span></label>`).join('')}
        <div class="small">迷ったら、レベルⅠを選んでください</div></div>
    </section>
    <p id="form-err" class="banner hidden" role="alert"></p>
    <button class="btn" type="submit" style="margin-top:6px">${first ? 'はじめる' : '保存する'}</button>
    ${first && !draft ? `<details class="more" style="margin-bottom:20px"><summary>機種変更などで、記録を戻したい方はこちら（ふだんは使いません）</summary>
      <p class="small" style="margin:0 0 4px">先生からリンクやファイルを受けとった方、前のスマホの記録を戻したい方だけ使ってください。</p>
      <button class="btn ghost sm" type="button" style="margin-top:6px" data-act="pastelink">${icon('open')}先生から届いたリンクを貼りつける</button>
      <label class="btn ghost sm" style="margin-top:10px">${icon('open')}ファイル（バックアップ）から戻す<input type="file" accept=".json,application/json" id="restore" hidden></label>
    </details>` : first ? '' : `<button class="btn ghost" type="button" data-act="cancelprofile">やめる</button>`}
    <p class="note center" style="margin-bottom:20px">${sheetMode() ? 'このアプリの記録は、あなたのスマホの中に保存されます。先生に届くのは「先生に送る」を押した時だけです。' : 'このアプリの記録は、あなたのスマホの中だけに保存されます。'}</p>
  </form>`;
}
function readDate(fd, name) {
  const y = fd.get(name + '-y'), m = fd.get(name + '-m'), d = fd.get(name + '-d');
  if (!y || !m || !d) return null;
  const dt = new Date(+y, +m - 1, +d);
  if (dt.getMonth() !== +m - 1) return 'bad';
  return keyOf(dt);
}
const num = v => { const s = String(v ?? '').trim().replace(/[０-９．]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/,/g, '.'); return s === '' ? '' : (isNaN(+s) ? NaN : +s); };
async function submitProfile(form) {
  const fd = new FormData(form);
  const birth = readDate(fd, 'birth'), start = readDate(fd, 'start');
  const p = {
    nickname: fd.get('nickname').trim(), fullname: fd.get('fullname').trim(), birth,
    height: num(fd.get('height')), startDate: start, startWeight: num(fd.get('startWeight')),
    startFat: num(fd.get('startFat')), goalWeight: num(fd.get('goalWeight')), lineUrl: '',
    goalDate: readDate(fd, 'goal'), activity: String(Number(fd.get('activity')) || 1)
  };
  const errs = [];
  if (!p.nickname) errs.push('ニックネーム');
  if (!p.fullname) errs.push('フルネーム');
  if (!birth || birth === 'bad') errs.push('生年月日');
  if (!(p.height > 100 && p.height < 220)) errs.push('身長');
  if (!start || start === 'bad') errs.push('スタートの日');
  if (!(p.startWeight > 20 && p.startWeight < 200)) errs.push('スタート時の体重');
  if (p.startFat !== '' && !(p.startFat > 1 && p.startFat < 70)) errs.push('体脂肪率');
  if (!(p.goalWeight > 20 && p.goalWeight < 200)) errs.push('目標体重');
  if (p.goalDate === 'bad') errs.push('目標の日');
  const box = $('#form-err');
  if (errs.length) { box.textContent = `${errs.join('・')} を確かめてください。`; box.classList.remove('hidden'); box.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
  p.height = String(p.height); p.startWeight = String(p.startWeight); p.startFat = p.startFat === '' ? '' : String(p.startFat); p.goalWeight = p.goalWeight === '' ? '' : String(p.goalWeight);
  const first = !S.settings.profile;
  S.settings.profile = p;
  await saveSettings();
  if (sheetMode()) sendRegisterSheet(true).then(ok => { if (ok && first) toast('先生に登録のお知らせが届きました'); if (ok && S.view === 'today') render(); });
  S.settings.profileDraft = null; await saveSettings();
  S.editingProfile = false;
  S.view = first ? 'today' : 'settings';
  render();
  toast(first ? `${p.nickname}さん、よろしくお願いします` : '保存しました');
}

/* ---------- バックアップ ---------- */
const blobToDataURL = b => new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(b); });
const dataURLToBlob = async u => (await fetch(u)).blob();
async function makeBackup() {
  await flushSaves();
  const photos = {};
  for (const k of await idb.keys('photos')) photos[k] = await blobToDataURL(await idb.get('photos', k));
  const data = { app: 'mainichi-kiroku', version: 1, exportedAt: new Date().toISOString(), settings: S.settings, records: await idb.all('records'), photos };
  return new File([JSON.stringify(data)], `mainichi-kiroku-backup-${todayKey()}.json`, { type: 'application/json' });
}
async function doBackup(share) {
  toast('保存の準備をしています…');
  const f = await makeBackup();
  if (share) {
    try { await navigator.share({ files: [f], title: 'まいにち記録のバックアップ' }); }
    catch (e) { if (e.name === 'AbortError') return; toast('共有できませんでした。「ファイルに保存」をお試しください'); return; }
  } else {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(f); a.download = f.name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  S.settings.lastBackup = new Date().toISOString();
  await saveSettings();
  render();
  toast('バックアップを保存しました');
}
async function doRestore(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch (e) { toast('このファイルは読めませんでした'); return; }
  if (data && data.app === 'mainichi-kiroku' && data.kind === 'import') { await doImport(data); return; }
  if (!data || data.app !== 'mainichi-kiroku' || !data.settings) { toast('まいにち記録のバックアップではないようです'); return; }
  const n = (data.records || []).length;
  if (!confirm(`バックアップ（${data.exportedAt ? jpDate(keyOf(new Date(data.exportedAt))) : ''}・記録${n}日分）から戻します。\nいまこのスマホにある記録は、バックアップの内容に置きかわります。よろしいですか？`)) return;
  await idb.clear('records'); await idb.clear('photos');
  for (const r of data.records || []) await idb.put('records', r);
  for (const [k, u] of Object.entries(data.photos || {})) await idb.put('photos', await dataURLToBlob(u), k);
  await idb.put('kv', data.settings, 'settings');
  Object.keys(photoURLs).forEach(k => delete photoURLs[k]);
  await loadAll();
  S.editingProfile = false; S.view = 'today'; S.date = todayKey();
  render();
  toast(`${n}日分の記録を戻しました`);
}
/** 先生が作った「これまでの記録」ファイルを、いまの記録に足す（いまの記録は消さない） */
/** 先生から届いたリンク（…#import=…）から、記録のデータを取り出す */
function parseImportLink(text) {
  const short = parseShortLink(text);
  if (short) return short;
  const m = String(text || '').match(/#import=([A-Za-z0-9_-]+)/);
  if (!m) return null;
  try {
    const bin = atob(m[1].replace(/-/g, '+').replace(/_/g, '/'));
    const data = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0))));
    return data && data.app === 'mainichi-kiroku' && data.kind === 'import' ? data : null;
  } catch (e) { return null; }
}
/** 短いリンク：#k=1~ニックネーム~生年月日(yymmdd)~スタート日~体重~体脂肪~記録(yymmdd_体重_体脂肪-…)~月平均(yymm_体重-…)~フルネーム~身長~目標 */
function parseShortLink(text) {
  const m = String(text || '').match(/#k=([^\s]+)/);
  if (!m) return null;
  try {
    const f = decodeURIComponent(m[1]).split('~');
    if (f[0] !== '1') return null;
    const d6 = v => { if (!/^\d{6}$/.test(v || '')) return ''; const y = +v.slice(0, 2); return `${y > 40 ? 19 : 20}${v.slice(0, 2)}-${v.slice(2, 4)}-${v.slice(4, 6)}`; };
    const records = (f[6] || '').split('-').filter(Boolean).map(x => { const [d, w, fa] = x.split('_'); const r = { date: d6(d), weight: +w }; if (fa) r.fat = +fa; return r; }).filter(r => r.date);
    const pastMonthly = Object.fromEntries((f[7] || '').split('-').filter(Boolean).map(x => { const [ym, w] = x.split('_'); return [`20${ym.slice(0, 2)}-${ym.slice(2, 4)}`, +w]; }));
    return { app: 'mainichi-kiroku', kind: 'import', profile: { nickname: f[1] || '', birth: d6(f[2]), startDate: d6(f[3]), startWeight: f[4] || '', startFat: f[5] || '', fullname: f[8] || '', height: f[9] || '', goalWeight: f[10] || '' }, records, pastMonthly };
  } catch (e) { return null; }
}
async function pasteImportLink() {
  const t = prompt('先生から届いたリンクを、ここに貼りつけてください\n（リンクを長押し →「コピー」でコピーできます）');
  if (t == null) return;
  const data = parseImportLink(t);
  if (!data) { toast('先生からのリンクが読みとれませんでした。もう一度コピーしてみてください'); return; }
  await doImport(data, true);
}
async function doImport(data, quiet = false) {
  const recs = (data.records || []).filter(r => r && /^\d{4}-\d{2}-\d{2}$/.test(r.date));
  const past = Object.fromEntries(Object.entries(data.pastMonthly || {}).filter(([k, v]) => /^\d{4}-\d{2}$/.test(k) && +v > 0).map(([k, v]) => [k, +v]));
  const who = data.profile && data.profile.nickname ? data.profile.nickname + 'さんの' : '';
  const fresh = !S.settings.profile && !Object.values(S.records).some(hasContent);
  if (!(quiet && fresh) && !confirm(`${who}これまでの記録（体重${recs.length}日分・月の平均${Object.keys(past).length}ヶ月分）を、このアプリに入れます。\nいまある記録は消えません。よろしいですか？`)) return;
  await flushSaves();
  for (const x of recs) {
    const cur = S.records[x.date] || blankRecord(x.date);
    if (cur.weight == null && +x.weight > 0) { cur.weight = Math.round(+x.weight * 100) / 100; cur.imported = true; }
    if (cur.fat == null && +x.fat > 0) cur.fat = Math.round(+x.fat * 10) / 10;
    cur.updatedAt = cur.updatedAt || new Date().toISOString();
    S.records[x.date] = cur;
    await idb.put('records', cur);
  }
  S.settings.pastMonthly = Object.assign({}, past, S.settings.pastMonthly || {});
  const ip = data.profile || {};
  const keys = ['nickname', 'fullname', 'birth', 'height', 'startDate', 'startWeight', 'startFat', 'goalWeight'];
  if (S.settings.profile) {
    const p = S.settings.profile;
    for (const k of keys) if ((p[k] == null || p[k] === '') && ip[k]) p[k] = String(ip[k]);
    // これまでの記録の方がスタートが早い時は、スタートをそちらに合わせる
    if (ip.startDate && (!p.startDate || ip.startDate < p.startDate)) { p.startDate = ip.startDate; if (ip.startWeight) p.startWeight = String(ip.startWeight); p.startFat = ip.startFat ? String(ip.startFat) : ''; }
  } else {
    S.settings.profileDraft = Object.fromEntries(keys.map(k => [k, ip[k] != null ? String(ip[k]) : '']));
  }
  await saveSettings();
  S.view = S.settings.profile ? 'graph' : 'today'; S.date = todayKey(); S.range = 'all';
  render(); window.scrollTo(0, 0);
  toast(`これまでの記録を入れました（${recs.length}日分）`);
  if (S.settings.sheetRegAt) syncImportedSheet();
}
async function wipeAll() {
  if (!confirm('このスマホの中の記録・写真・設定を、全部消します。\n消したものは元に戻せません。よろしいですか？')) return;
  if (!confirm('ほんとうに全部消しますか？（2回目の確認です）')) return;
  await idb.clear('records'); await idb.clear('photos'); await idb.del('kv', 'settings');
  await loadAll();
  S.view = 'today'; S.date = todayKey();
  render();
  toast('全部消しました');
}

/* =================================================================
   操作
   ================================================================= */
function setPath(obj, path, v) { const ks = path.split('.'); let o = obj; ks.slice(0, -1).forEach(k => (o = o[k])); o[ks[ks.length - 1]] = v; }
function getPath(obj, path) { return path.split('.').reduce((o, k) => o?.[k], obj); }
const secOfKey = k => k.split('.')[0] === 'bath' ? 'bath' : k.split('.')[0];

document.addEventListener('click', async e => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act, v = el.dataset.v;
  if (act === 'closesheet') { if (el.tagName === 'BUTTON' || e.target === el) closeSheet(); return; }
  const r = S.view === 'today' ? rec() : null;
  switch (act) {
    case 'tab': S.view = v; S.editingProfile = false; if (v === 'cal') S.calMonth = S.date.slice(0, 7); render(); window.scrollTo(0, 0); break;
    case 'day': { const k = addDays(S.date, +v); if (k <= todayKey()) { S.date = k; render(); } break; }
    case 'gotoday': S.date = todayKey(); render(); break;
    case 'goto': S.date = v; S.view = 'today'; render(); window.scrollTo(0, 0); break;
    case 'set': { const cur = getPath(r, el.dataset.k); setPath(r, el.dataset.k, cur === v ? null : v); if (el.dataset.k === 'bowel.done' && r.bowel.done !== 'yes') { r.bowel.count = null; r.bowel.state = null; } saveRec(); rerenderSec(secOfKey(el.dataset.k)); break; }
    case 'body': {
      const i = r.body.indexOf(v);
      if (i >= 0) r.body.splice(i, 1);
      else { if (v === 'とくになし') r.body = []; else r.body = r.body.filter(b => b !== 'とくになし'); r.body.push(v); }
      saveRec(); rerenderSec('body'); break;
    }
    case 'check': r.checks[v] = !r.checks[v]; saveRec(); rerenderSec('checks'); break;
    case 'salt': r.salt = !r.salt; saveRec(); rerenderSec('water'); break;
    case 'cup': r.cups = Math.max(0, r.cups + Number(v)); saveRec(); rerenderSec('water'); if (+v > 0 && r.cups * 200 === Math.ceil(waterTargetL() * 1000 / 200) * 200) toast('今日の目安に届きました'); break;
    case 'mood': r.mood = r.mood === +v ? null : +v; saveRec(); rerenderSec('mood'); break;
    case 'step': {
      const k = el.dataset.k;
      const base = r[k] != null ? r[k] : Number($(`[data-num="${k}"]`).placeholder);
      const scale = k === 'weight' ? 100 : 10;
      let nv = Math.round((base + Number(v)) * scale) / scale;
      nv = Math.max(k === 'weight' ? 20 : 1, Math.min(k === 'weight' ? 199 : 69, nv));
      r[k] = nv; saveRec(); rerenderSec('weight'); break;
    }
    case 'sameW': { r.weight = Number($('[data-num="weight"]').placeholder); saveRec(); rerenderSec('weight'); break; }
    case 'kopen': { S.kcalOpen = S.kcalOpen === v ? null : v; rerenderSec('meals'); break; }
    case 'kadd': {
      const k = el.dataset.meal, f = FOOD_MAP[v]; if (!f) break;
      const m = r.meals[k]; m.items = m.items || [];
      m.items.push({ n: f[0], k: f[1], ...(f[2] ? { d: 1 } : {}) });
      const nm = f[0].replace(/ .*$/, '').split('・')[0];
      if (!m.text.includes(nm)) m.text = m.text.trim() ? m.text.trim() + '、' + nm : nm;
      saveRec(); rerenderSec('meals'); break;
    }
    case 'kaddown': {
      const val = Number(num($('#kval-' + v).value)); const nm = $('#kname-' + v).value.trim();
      if (!(val > 0 && val < 3000)) { toast('kcal の数字を入れてください'); break; }
      const m = r.meals[v]; m.items = m.items || [];
      m.items.push({ n: nm || 'その他', k: Math.round(val), ...(DRINK_RE.test(nm) ? { d: 1 } : {}) });
      if (nm && !m.text.includes(nm)) m.text = m.text.trim() ? m.text.trim() + '、' + nm : nm;
      saveRec(); rerenderSec('meals'); break;
    }
    case 'kdel': { const m = r.meals[el.dataset.meal]; m.items.splice(Number(v), 1); saveRec(); rerenderSec('meals'); break; }
    case 'skip': { const m = r.meals[v]; m.skipped = !m.skipped; saveRec(); rerenderSec('meals'); break; }
    case 'now': { const d = new Date(); r.meals[v].time = `${pad(d.getHours())}:${pad(d.getMinutes())}`; saveRec(); rerenderSec('meals'); break; }
    case 'delph': {
      if (!confirm('この写真を消しますか？')) return;
      const m = r.meals[el.dataset.meal]; m.photos = m.photos.filter(x => x !== v);
      await idb.del('photos', v); saveRec(); rerenderSec('meals'); break;
    }
    case 'send': openSendSheet('day'); break;
    case 'share': doShare(); break;
    case 'copy': { const ok = await copyText(SHEET.text); toast(ok ? 'コピーしました。LINEに貼り付けてください' : 'コピーできませんでした'); break; }
    case 'openline': if (SHEET) await copyText(SHEET.text); break;
    case 'savephotos': savePhotos(); break;
    case 'marksent': { const d = SHEET.date; const rr = rec(d); rr.sentAt = rr.sentAt ? null : new Date().toISOString(); saveRec(d); closeSheet(); render(); break; }
    case 'range': S.range = v; render(); break;
    case 'summode': S.sumMode = v; S.sumAnchor = todayKey(); rerenderSummary(); break;
    case 'sumnav': { const a = prevAnchor(S.sumMode, S.sumAnchor, +v); if (periodOf(S.sumMode, a).from <= todayKey()) { S.sumAnchor = a; rerenderSummary(); } break; }
    case 'sendreg': openSendSheet('register', buildRegisterText()); break;
    case 'sendreg-sheet': { el.disabled = true; await sendRegisterSheet(); render(); break; }
    case 'send-sheet': sendDaySheet(); break;
    case 'guidedone': S.settings.guideDone = new Date().toISOString(); await saveSettings(); render(); break;
    case 'markreg': await markReg(); closeSheet(); render(); toast('ありがとうございます'); break;
    case 'sendsum': openSendSheet('summary', buildSummaryText(S.sumMode, S.sumAnchor)); break;
    case 'calnav': { const [y, m] = S.calMonth.split('-').map(Number); const d = new Date(y, m - 1 + +v, 1); S.calMonth = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; render(); break; }
    case 'guide': {
      if (S.view !== 'guide') { S.view = 'guide'; S.openGuide = v; render(); const g = document.getElementById('guide-' + v); if (g) g.scrollIntoView({ block: 'start' }); window.scrollBy(0, -10); }
      else { S.openGuide = S.openGuide === v ? null : v; render(); }
      break;
    }
    case 'pastelink': pasteImportLink(); break;
    case 'pmadd': {
      const k = `${$('#pm-y').value}-${$('#pm-m').value}`, val = parseFloat(String($('#pm-v').value).replace(/[０-９．]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)));
      if (!(val > 20 && val < 200)) { toast('平均体重を、数字で入れてください（例：53.7）'); return; }
      S.settings.pastMonthly = Object.assign({}, S.settings.pastMonthly, { [k]: Math.round(val * 100) / 100 });
      await saveSettings(); render(); toast(`${Number(k.slice(5))}月の平均を足しました`); break;
    }
    case 'pmdel': {
      if (!confirm(`${v.slice(0, 4)}年${Number(v.slice(5))}月の平均を消しますか？`)) return;
      const pm = Object.assign({}, S.settings.pastMonthly); delete pm[v]; S.settings.pastMonthly = pm;
      await saveSettings(); render(); break;
    }
    case 'editprofile': S.editingProfile = true; render(); break;
    case 'cancelprofile': S.editingProfile = false; S.view = 'settings'; render(); break;
    case 'water': { const k = el.dataset.k; S.settings.water[k] = Math.max(0.5, Math.min(1.5, Math.round((S.settings.water[k] + +v) * 10) / 10)); await saveSettings(); render(); break; }
    case 'cl-add': { const inp = $('#cl-new'); const t = inp.value.trim(); if (!t) { inp.focus(); return; } S.settings.checklist.push({ id: 'c' + Date.now().toString(36), label: t }); await saveSettings(); render(); toast('項目を足しました'); break; }
    case 'cl-del': { const c = S.settings.checklist[+v]; if (!confirm(`「${c.label}」を消しますか？`)) return; S.settings.checklist.splice(+v, 1); await saveSettings(); render(); break; }
    case 'cl-up': { const L = S.settings.checklist, i = +v; [L[i - 1], L[i]] = [L[i], L[i - 1]]; await saveSettings(); render(); break; }
    case 'backup': doBackup(false); break;
    case 'backupshare': doBackup(true); break;
    case 'wipe': wipeAll(); break;
  }
});
function rerenderSummary() {
  const el = $('#summary');
  if (el) el.outerHTML = renderSummaryCard();
}

document.addEventListener('input', e => {
  const el = e.target;
  if (el.dataset.field) {
    const r = rec();
    setPath(r, el.dataset.field, el.value);
    saveRec(S.date, true);
    updateProgress();
  } else if (el.dataset.setting) {
    S.settings[el.dataset.setting] = el.value;
    clearTimeout(el._t); el._t = setTimeout(saveSettings, 300);
  }
});
document.addEventListener('change', async e => {
  const el = e.target;
  if (el.dataset.pm) {
    const val = parseFloat(String(el.value).replace(/[０-９．]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)));
    if (!(val > 20 && val < 200)) { toast('平均体重を、数字で入れてください'); el.value = Number(S.settings.pastMonthly[el.dataset.pm]).toFixed(2); return; }
    S.settings.pastMonthly = Object.assign({}, S.settings.pastMonthly, { [el.dataset.pm]: Math.round(val * 100) / 100 });
    await saveSettings(); toast('直しました'); return;
  }
  if (el.dataset.num) {
    const k = el.dataset.num, r = rec();
    const v = num(el.value);
    if (v === '') r[k] = null;
    else if (isNaN(v) || (k === 'weight' ? (v < 20 || v > 199) : (v < 1 || v > 69))) { toast('数字を確かめてください'); }
    else r[k] = Math.round(v * (k === 'weight' ? 100 : 10)) / (k === 'weight' ? 100 : 10);
    saveRec(); rerenderSec('weight');
  } else if (el.dataset.photoFor) {
    const k = el.dataset.photoFor, r = rec();
    const files = [...el.files].slice(0, 4 - r.meals[k].photos.length);
    for (const f of files) {
      try {
        const b = await shrinkImage(f);
        const id = `${S.date}_${k}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
        await idb.put('photos', b, id);
        r.meals[k].photos.push(id);
      } catch (err) { toast('写真を読みこめませんでした'); }
    }
    saveRec(); rerenderSec('meals');
  } else if (el.id === 'restore' && el.files[0]) {
    await doRestore(el.files[0]); el.value = '';
  } else if (el.name && /^birth-/.test(el.name)) {
    const fd = new FormData(el.form);
    const b = readDate(fd, 'birth');
    const box = $('#agebox');
    if (box) box.textContent = b && b !== 'bad' ? `いま ${calcAge(b, todayKey())}歳` : '年齢は、生年月日から自動で出ます';
  }
});
document.addEventListener('submit', e => {
  if (e.target.id === 'profile-form') { e.preventDefault(); submitProfile(e.target); }
});
// 数字の欄でEnterを押したら確定
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.dataset && e.target.dataset.num) e.target.blur(); });

// アプリにもどってきた時、日付が変わっていたら今日に
let lastDay = todayKey();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { flushSaves(); return; }
  const t = todayKey();
  if (t !== lastDay) { if (S.date === lastDay) S.date = t; lastDay = t; if (!SHEET) render(); }
});
window.addEventListener('pagehide', () => { flushSaves(); });

/* =================================================================
   はじまり
   ================================================================= */
async function loadAll() {
  const st = await idb.get('kv', 'settings');
  S.settings = Object.assign(defaultSettings(), st || {});
  S.settings.water = Object.assign(defaultSettings().water, S.settings.water || {});
  S.records = {};
  for (const r of await idb.all('records')) {
    const b = blankRecord(r.date);
    S.records[r.date] = Object.assign(b, r, {
      bowel: Object.assign(b.bowel, r.bowel), sleep: Object.assign(b.sleep, r.sleep),
      meals: Object.fromEntries(MEALS.map(([k]) => [k, Object.assign(b.meals[k], (r.meals || {})[k])]))
    });
  }
}
(async function init() {
  try {
    db = await openDB();
    await loadAll();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => { });
    // 先生から届いたリンクで開いた時は、これまでの記録を入れる
    const linkData = parseImportLink(location.hash);
    if (linkData) {
      history.replaceState(null, '', location.pathname);
      render(); await doImport(linkData, true); 
    }
  } catch (e) {
    $('#app').innerHTML = `<div class="wrap"><div class="banner" style="margin-top:40px">記録を保存する場所が使えませんでした。<br>
      iPhoneの「プライベートブラウズ」では使えないことがあります。ふつうのSafari・Chromeで開いてください。</div></div>`;
    return;
  }
  render();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    // 新しい版が届いたら、1回だけ自動で読みこみなおす（古い画面が残らないように）
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloaded) return;
      reloaded = true; flushSaves().finally(() => location.reload());
    });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => reg.update()).catch(() => { });
  }
})();

// テスト用に公開（画面からは使いません）
window.__mk = { yesterdayOver, overOf, breakfastState, dayKcal, energyInfo, calcAge, buildReport, buildSummaryText, summarize, monthlyAverages, S, idb, loadAll, render, flushSaves };
