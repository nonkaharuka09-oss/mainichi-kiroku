/* まいにち記録　先生用の管理ページ
   受講生さんからLINEで届いた文章を貼ると、受講生さんの一覧ができます。
   データは、このページを開いている端末（先生のスマホ・パソコン）の中だけに保存されます。 */
'use strict';
{
/* ---------- 基本 ---------- */
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const WD = ['日', '月', '火', '水', '木', '金', '土'];
const pad = n => String(n).padStart(2, '0');
const keyOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const todayKey = () => keyOf(new Date());
const daysBetween = (a, b) => Math.round((parseKey(b) - parseKey(a)) / 86400000);
const mdDate = k => { const d = parseKey(k); return `${d.getMonth() + 1}/${d.getDate()}（${WD[d.getDay()]}）`; };
const ymd = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
const MINUS = '\u2212';
const signed = (v, n) => (v > 0 ? '+' : v < 0 ? MINUS : '±') + Math.abs(v).toFixed(n);
const P = {
  left: '<path d="M15 5l-7 7 7 7"/>', trash: '<path d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13"/>',
  save: '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5"/><path d="M5 19h14"/>', open: '<path d="M12 20V9M7.5 13.5L12 9l4.5 4.5"/><path d="M5 5h14"/>',
  plus: '<path d="M12 5v14M5 12h14"/>'
};
const icon = n => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n]}</svg>`;
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 3200); }

/* ---------- 保存（この端末の中だけ） ---------- */
let db;
const openDB = () => new Promise((res, rej) => {
  const r = indexedDB.open('mainichi-kiroku-sensei', 1);
  r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('students', { keyPath: 'id' }); d.createObjectStore('kv'); };
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
const tx = (st, mode, fn) => new Promise((res, rej) => {
  const t = db.transaction(st, mode); const r = fn(t.objectStore(st)); let out;
  if (r) r.onsuccess = () => { out = r.result; };
  t.oncomplete = () => res(out); t.onerror = () => rej(t.error);
});
const putStu = s => tx('students', 'readwrite', o => o.put(s));
const delStu = id => tx('students', 'readwrite', o => o.delete(id));
const allStu = () => tx('students', 'readonly', o => o.getAll());
const clearStu = () => tx('students', 'readwrite', o => o.clear());

const S = { students: {}, view: 'list', sel: null, q: '', sort: 'late', showAll: false, loading: false };
/* スプレッドシートとのつながり（この端末だけに保存） */
const CONF_KEY = 'mk-sensei-conf';
const conf = (() => { try { return JSON.parse(localStorage.getItem(CONF_KEY)) || {}; } catch (e) { return {}; } })();
const saveConf = () => { try { localStorage.setItem(CONF_KEY, JSON.stringify(conf)); } catch (e) { } };
const connected = () => !!(conf.url && conf.key);
function normDate(s) { const m = String(s || '').match(/(\d{4})[\/\-年.](\d{1,2})[\/\-月.](\d{1,2})/); return m ? ymd(+m[1], +m[2], +m[3]) : ''; }
async function refreshFromSheet(manual = false) {
  if (!connected() || S.loading) return false;
  S.loading = true; if (manual) render();
  try {
    let res;
    try { res = await fetch(conf.url + (conf.url.includes('?') ? '&' : '?') + 'key=' + encodeURIComponent(conf.key)); }
    catch (e) { throw new Error('NET'); }
    const body = await res.text();
    let j;
    try { j = JSON.parse(body); }
    catch (e) {
      const t = body.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#?\w+;/g, ' ').replace(/\s+/g, ' ').trim();
      throw new Error('GOOGLE:' + t.slice(0, 160));
    }
    if (!j.ok) throw new Error(j.error || '読みこめませんでした');
    const memos = {}; Object.values(S.students).forEach(s => { if (s.memo) memos[s.id] = s.memo; });
    const next = {};
    for (const p of j.students) {
      if (!p.id) continue;
      const s = next[p.id] = newStudent(p.nickname || '（名前なし）'); s.id = p.id;
      Object.assign(s, { fullname: p.fullname, birth: normDate(p.birth), height: p.height, startDate: normDate(p.startDate), startWeight: num(p.startWeight), startFat: num(p.startFat), goal: num(p.goal), registeredAt: p.updatedAt || 'sheet' });
    }
    for (const d of j.days) {
      if (!d.id) continue;
      const s = next[d.id] || (next[d.id] = Object.assign(newStudent(d.nickname || '（名前なし）'), { id: d.id }));
      const r = parseMessage(d.text || '');
      const date = normDate(d.date) || (r && r.date);
      if (!date) continue;
      const { type, nick, ...rest } = r && r.type === 'day' ? r : { text: d.text };
      s.reports[date] = Object.assign(rest, { photos: d.photos || [], receivedAt: d.receivedAt });
      if (d.nickname) s.nickname = d.nickname;
    }
    Object.values(next).forEach(s => { if (memos[s.id]) s.memo = memos[s.id]; });
    await clearStu(); for (const s of Object.values(next)) await putStu(s);
    S.students = next;
    conf.lastAt = new Date().toISOString(); saveConf();
    if (manual) toast(`最新にしました（${Object.keys(next).length}人・${j.days.length}件）`);
    return true;
  } catch (e) {
    const m = String(e.message);
    if (m.includes('あいことば')) toast('あいことばが違うようです。つなぎ方を確かめてください');
    else if (m.startsWith('GOOGLE:')) alert('Googleのプログラムからエラーが返ってきました。この画面の写真を送ってください。\n\n' + m.slice(7));
    else if (m === 'NET') toast('スプレッドシートを読みこめませんでした。インターネットのつながりを確かめてください');
    else alert('スプレッドシートを読みこめませんでした。この画面の写真を送ってください。\n\n' + m.slice(0, 160));
    return false;
  } finally { S.loading = false; render(); }
}
function newStudent(nick) {
  return { id: nick, nickname: nick, fullname: '', birth: '', height: '', startDate: '', startWeight: null, startFat: null, goal: null, registeredAt: null, memo: '', reports: {}, summaries: {} };
}

/* ---------- LINEの文章を読みとる ---------- */
const HEAD = /【(登録のお知らせ|まいにち記録|1週間のまとめ|1ヶ月のまとめ)】/;
/** 貼りつけた文章（1件ずつのコピーでも、LINEの「トーク履歴」ファイルでも）から、報告を1件ずつ取り出す */
function extractMessages(text) {
  const lines = text.replace(/\r/g, '').replace(/\u2028/g, '\n').split('\n');
  const msgs = []; let cur = null;
  const flush = () => { if (cur) msgs.push(cur); cur = null; };
  for (let line of lines) {
    // トーク履歴の日付の行（例：2026/12/18(金)、2026.12.18 金曜日）
    if (!HEAD.test(line) && /^\s*\d{4}[\/.]\d{1,2}[\/.]\d{1,2}/.test(line)) { flush(); continue; }
    // トーク履歴の発言の行（例：10:15<TAB>はるこ<TAB>"【まいにち記録】…）
    const ts = line.match(/^(?:午前|午後)?\d{1,2}:\d{2}\t[^\t]*\t(.*)$/);
    if (ts) { flush(); line = ts[1].replace(/^"/, ''); }
    const h = line.search(HEAD);
    if (h >= 0) { flush(); cur = [line.slice(h)]; continue; }
    if (cur) cur.push(line);
  }
  flush();
  return msgs.map(m => m.join('\n').replace(/""/g, '"').replace(/"\s*$/, '').trim());
}
const num = s => { const v = parseFloat(String(s).replace(/[０-９．]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))); return isNaN(v) ? null : v; };
const lineOf = (L, re) => { for (const l of L) { const m = l.match(re); if (m) return m; } return null; };
function jpToKey(s) { const m = s && s.match(/(\d{4})年(\d{1,2})月(\d{1,2})日/); return m ? ymd(+m[1], +m[2], +m[3]) : ''; }

function parseMessage(msg) {
  const L = msg.split('\n').map(l => l.trim());
  const first = L[0];
  if (first.startsWith('【登録のお知らせ】')) {
    const v = k => { const m = lineOf(L, new RegExp('^' + k + '[：:]\\s*(.*)$')); return m ? m[1].trim() : ''; };
    const nick = v('ニックネーム'); if (!nick) return null;
    const st = v('スタート時');
    return {
      type: 'register', nick, fullname: v('フルネーム'), birth: jpToKey(v('生年月日')), height: (v('身長').match(/[\d.]+/) || [''])[0],
      startDate: jpToKey(v('スタートの日')), startWeight: num((st.match(/体重\s*([\d.]+)/) || [])[1]), startFat: num((st.match(/体脂肪率\s*([\d.]+)/) || [])[1]),
      goal: num((v('目標体重').match(/[\d.]+/) || [])[0])
    };
  }
  let m = first.match(/^【まいにち記録】(\d{4})年(\d{1,2})月(\d{1,2})日（.）\s*(.+)$/);
  if (m) {
    const r = { type: 'day', nick: m[4].trim(), date: ymd(+m[1], +m[2], +m[3]), text: msg };
    let x;
    if ((x = lineOf(L, /^体重\s+([\d.]+)kg/))) r.weight = num(x[1]);
    if ((x = lineOf(L, /体脂肪率\s+([\d.]+)%/))) r.fat = num(x[1]);
    if ((x = lineOf(L, /^水分\s+([\d.]+)L（目安([\d.]+)L）(?:・塩ひとつまみ\s*(○|×))?/))) { r.water = num(x[1]); r.waterT = num(x[2]); r.salt = x[3] === '○'; }
    if ((x = lineOf(L, /^お通じ\s+(○|×)/))) r.bowel = x[1] === '○';
    if ((x = lineOf(L, /^できたこと\s+(\d+)つ中(\d+)つ/))) { r.ckTotal = +x[1]; r.ckDone = +x[2]; }
    if ((x = lineOf(L, /^今日の気持ち\s+(.+)$/))) r.mood = x[1] === '―' ? '' : x[1];
    const ci = L.findIndex(l => l.startsWith('コメント'));
    if (ci >= 0) { const c = [L[ci].replace(/^コメント\s*/, ''), ...L.slice(ci + 1)].join('\n').trim(); r.comment = c === '―' ? '' : c; }
    return r;
  }
  m = first.match(/^【(1週間|1ヶ月)のまとめ】(.+)\s+(\S+)$/);
  if (m) return { type: 'summary', kind: m[1], period: m[2].trim(), nick: m[3], text: msg };
  return null;
}

async function importText(text) {
  const msgs = extractMessages(text);
  const cnt = { day: 0, register: 0, summary: 0, bad: 0, newStu: 0 };
  const touched = new Set();
  for (const msg of msgs) {
    const r = parseMessage(msg);
    if (!r) { cnt.bad++; continue; }
    let s = S.students[r.nick];
    if (!s) { s = S.students[r.nick] = newStudent(r.nick); cnt.newStu++; }
    if (r.type === 'register') {
      Object.assign(s, { fullname: r.fullname || s.fullname, birth: r.birth || s.birth, height: r.height || s.height, startDate: r.startDate || s.startDate,
        startWeight: r.startWeight ?? s.startWeight, startFat: r.startFat ?? s.startFat, goal: r.goal ?? s.goal, registeredAt: s.registeredAt || new Date().toISOString() });
    } else if (r.type === 'day') {
      const { type, nick, ...rest } = r; s.reports[r.date] = rest;
    } else {
      s.summaries[r.kind + '|' + r.period] = { kind: r.kind, period: r.period, text: r.text, importedAt: new Date().toISOString() };
    }
    cnt[r.type]++; touched.add(r.nick);
  }
  for (const n of touched) await putStu(S.students[n]);
  return cnt;
}

/* ---------- 計算 ---------- */
const calcAge = (birth, on) => { if (!birth) return null; const [by, bm, bd] = birth.split('-').map(Number); const [ty, tm, td] = on.split('-').map(Number); let a = ty - by; if (tm < bm || (tm === bm && td < bd)) a--; return a; };
function info(s) {
  const dates = Object.keys(s.reports).sort();
  const last = dates[dates.length - 1] || null;
  const ws = dates.filter(d => s.reports[d].weight != null);
  const lastW = ws.length ? s.reports[ws[ws.length - 1]].weight : null;
  const startW = s.startWeight ?? (ws.length ? s.reports[ws[0]].weight : null);
  const change = lastW != null && startW != null ? Math.round((lastW - startW) * 100) / 100 : null;
  const months = monthly(s);
  const curM = todayKey().slice(0, 7);
  const thisM = months.find(m => m.month === curM);
  const prevM = months.filter(m => m.month < curM).pop();
  const since = last ? daysBetween(last, todayKey()) : null;
  const dayN = s.startDate ? daysBetween(s.startDate, todayKey()) + 1 : null;
  const last30 = dates.filter(d => daysBetween(d, todayKey()) < 30 && d <= todayKey()).length;
  return { dates, last, lastW, startW, change, months, thisM, prevM, since, dayN, last30 };
}
function monthly(s) {
  const m = {};
  for (const [d, r] of Object.entries(s.reports)) if (r.weight != null) (m[d.slice(0, 7)] = m[d.slice(0, 7)] || []).push(r.weight);
  return Object.keys(m).sort().map(k => ({ month: k, avg: m[k].reduce((a, b) => a + b, 0) / m[k].length, n: m[k].length }));
}
const sinceText = n => n == null ? '報告なし' : n <= 0 ? '今日' : n === 1 ? '昨日' : `${n}日前`;

/* ---------- グラフ ---------- */
function niceTicks(min, max, count = 4) {
  const span = max - min || 1, raw = span / count, p = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map(x => x * p).find(x => x >= raw);
  const t = []; for (let v = Math.floor(min / step) * step; v <= Math.ceil(max / step) * step + step / 2; v += step) t.push(Math.round(v * 100) / 100);
  return { t, step };
}
function lineChart(pts, goal) {
  const W = 340, H = 190, L = 40, R = 12, T = 14, B = 28;
  if (!pts.length) return '<p class="empty">まだ体重の記録がありません</p>';
  const vals = pts.map(p => p.v).concat(goal != null ? [goal] : []);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi - lo < 1) { const c = (hi + lo) / 2; lo = c - 0.5; hi = c + 0.5; }
  const { t: ticks, step } = niceTicks(lo, hi); lo = ticks[0]; hi = ticks[ticks.length - 1];
  const td = step >= 1 ? 0 : step >= 0.1 ? 1 : 2;
  const t0 = parseKey(pts[0].date).getTime(), t1 = parseKey(pts[pts.length - 1].date).getTime();
  const x = d => L + (t1 === t0 ? (W - L - R) / 2 : (parseKey(d).getTime() - t0) / (t1 - t0) * (W - L - R));
  const y = v => T + (hi - v) / (hi - lo) * (H - T - B);
  let g = ticks.map(t => `<line x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}" stroke="#F0E3E8"/><text x="${L - 6}" y="${y(t) + 4}" font-size="11" fill="#7A6670" text-anchor="end">${t.toFixed(td)}</text>`).join('');
  if (goal != null) g += `<line x1="${L}" x2="${W - R}" y1="${y(goal)}" y2="${y(goal)}" stroke="#5E8C6A" stroke-dasharray="5 4" stroke-width="1.5"/><text x="${W - R}" y="${y(goal) - 5}" font-size="11" fill="#5E8C6A" text-anchor="end">目標 ${goal}</text>`;
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.date).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
  const dots = pts.length <= 45 ? pts.map(p => `<circle cx="${x(p.date).toFixed(1)}" cy="${y(p.v).toFixed(1)}" r="3" fill="#fff" stroke="#C2185B" stroke-width="2"/>`).join('') : '';
  const f = d => { const dd = parseKey(d); return `${dd.getMonth() + 1}/${dd.getDate()}`; };
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="体重のグラフ">${g}<path d="${path}" fill="none" stroke="#C2185B" stroke-width="2.4" stroke-linejoin="round"/>${dots}
    <text x="${L}" y="${H - 8}" font-size="11" fill="#7A6670">${f(pts[0].date)}</text><text x="${W - R}" y="${H - 8}" font-size="11" fill="#7A6670" text-anchor="end">${f(pts[pts.length - 1].date)}</text></svg>`;
}
function barChart(months) {
  if (!months.length) return '';
  const W = 340, H = 180, L = 8, R = 8, T = 22, B = 28, show = months.slice(-12);
  const vals = show.map(m => m.avg), lo = Math.min(...vals), hi = Math.max(...vals);
  const base = Math.floor(lo - Math.max(1, (hi - lo) * 0.6)), top = hi + (hi - lo) * 0.1 + 0.2, bw = (W - L - R) / show.length;
  const y = v => T + (top - v) / (top - base) * (H - T - B);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="月ごとの平均体重"><line x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}" stroke="#EAD9E0"/>
    ${show.map((m, i) => { const cx = L + bw * i + bw / 2, w = Math.min(36, bw * 0.62); return `<rect x="${(cx - w / 2).toFixed(1)}" y="${y(m.avg).toFixed(1)}" width="${w.toFixed(1)}" height="${(H - B - y(m.avg)).toFixed(1)}" rx="6" fill="${i === show.length - 1 ? '#C2185B' : '#EBA9C1'}"/>
      <text x="${cx}" y="${(y(m.avg) - 6).toFixed(1)}" font-size="${show.length > 8 ? 9.5 : 11}" text-anchor="middle" fill="#4A1F35" font-weight="700">${m.avg.toFixed(1)}</text>
      <text x="${cx}" y="${H - B + 17}" font-size="11" text-anchor="middle" fill="#7A6670">${Number(m.month.slice(5))}月</text>`; }).join('')}</svg>`;
}

/* ---------- 画面：一覧 ---------- */
function render() {
  $('#app').innerHTML = S.view === 'detail' && S.students[S.sel] ? renderDetail(S.students[S.sel]) : renderList();
}
function renderList() {
  const list = Object.values(S.students).map(s => ({ s, i: info(s) }));
  const total = list.length;
  const recent = list.filter(x => x.i.since != null && x.i.since <= 1).length;
  const quiet = list.filter(x => x.i.since == null || x.i.since >= 3).length;
  return `<header class="top adm"><div class="wrap"><div class="brand">はるか式　まいにち記録</div><h1 class="hello">先生用の管理ページ</h1></div></header>
  <main class="wrap">
    ${connected() ? `<section class="card">
      <div class="row" style="align-items:center;flex-wrap:wrap">
        <div style="flex:2;min-width:200px"><h2 style="font-size:18px">スプレッドシートとつながっています</h2>
          <p class="small" style="margin:2px 0 0">最後に読みこんだ時：${conf.lastAt ? new Date(conf.lastAt).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'まだ'}</p></div>
        <button class="btn" style="flex:1;min-width:160px" data-act="refresh" ${S.loading ? 'disabled' : ''}>${S.loading ? '読みこんでいます…' : '最新にする'}</button>
      </div>
    </section>` : `<section class="card">
      <h2 style="font-size:18px">スプレッドシートとつなぐ</h2>
      <p class="small" style="margin:4px 0 8px">先生のGoogleスプレッドシートの「ウェブアプリのURL」と「あいことば」を入れると、受講生さんが送った記録を、ここで自動で見られます。（この端末だけに覚えておきます）</p>
      <label class="field"><span>ウェブアプリのURL</span><input class="inp" id="c-url" type="url" placeholder="https://script.google.com/macros/s/…/exec" value="https://script.google.com/macros/s/AKfycbyEPH2m2bMT8TEjQKmrcqrp1pzLDnn4dHmmUiXa220efn1FSnPqHKbq-iGOKdopGB-j/exec"></label>
      <label class="field"><span>あいことば</span><input class="inp" id="c-key" type="password" autocomplete="off"></label>
      <button class="btn" data-act="connect">つなぐ</button>
    </section>`}

    ${connected() ? `<details class="more"><summary>LINEの報告を貼りつけて取りこむ（予備）</summary>` : ''}
    <section class="card">
      <h2 style="font-size:18px">LINEの報告を貼りつける</h2>
      <p class="small" style="margin:4px 0 8px">受講生さんから届いた「登録のお知らせ」「まいにち記録」「まとめ」を、LINEでコピーして、ここに貼りつけてください。何件まとめて貼っても大丈夫です。</p>
      <textarea class="paste" id="paste" placeholder="ここに貼りつけ"></textarea>
      <button class="btn" style="margin-top:8px" data-act="import">${icon('plus')}取りこむ</button>
      <label class="btn ghost sm" style="margin-top:8px">${icon('open')}LINEのトーク履歴ファイル（.txt）から取りこむ<input type="file" id="txtfile" accept=".txt,text/plain" multiple hidden></label>
    </section>
    ${connected() ? `</details>` : ''}

    <div class="ov">
      <div class="tile"><div class="k">受講生さん</div><div class="v">${total}<small> 人</small></div></div>
      <div class="tile"><div class="k">昨日までに報告</div><div class="v">${recent}<small> 人</small></div></div>
      <div class="tile"><div class="k">3日以上報告なし</div><div class="v">${quiet}<small> 人</small></div></div>
    </div>

    ${overviewChart(list)}

    ${total ? `<div class="searchrow" style="margin-top:14px">
      <input class="inp" id="q" type="search" placeholder="名前でさがす" value="${esc(S.q)}">
      <select class="inp" id="sort" aria-label="並べ方">
        ${[['late', '報告が古い順'], ['new', '報告が新しい順'], ['loss', '減った量が多い順'], ['name', '名前順']].map(([k, l]) => `<option value="${k}" ${S.sort === k ? 'selected' : ''}>${l}</option>`).join('')}
      </select></div>
    <div id="rows">${rowsHTML(list)}</div>`
    : `<p class="empty">まだ受講生さんがいません。<br>${connected() ? "受講生さんがアプリで「先生に送る」を押すと、ここに出てきます。" : "LINEで届いた「登録のお知らせ」を貼りつけてください。"}</p>`}

    <section class="card" style="margin-top:24px">
      <h2 style="font-size:18px">この管理ページのデータ</h2>
      ${connected() ? '<p class="small" style="margin:4px 0 0">記録のもとは、先生のGoogleスプレッドシートにあります。パソコンでもスマホでも、このページを開いて同じURLとあいことばでつなげば、同じ内容が見られます。先生のメモは、この端末の中だけに保存されます。</p>' : `<p class="small" style="margin:4px 0 0">ここに取りこんだ内容は、いま開いているこの端末（スマホやパソコン）の中だけに保存されます。ほかの人には見えません。パソコンで「ファイルに保存」したファイルを、スマホのこのページで「ファイルから読みこむ」と、スマホでも同じ内容が見られます（いまの内容は消えずに、足し合わされます）。ときどきファイルに保存しておくと安心です。</p>`}
      <button class="btn sub" style="margin-top:10px" data-act="backup">${icon('save')}ファイルに保存（バックアップ）</button>
      <label class="btn ghost sm" style="margin-top:10px">${icon('open')}ファイルから読みこむ（足し合わせ）<input type="file" id="restore" accept=".json,application/json" hidden></label>
      ${connected() ? `<details class="more"><summary>スプレッドシートとのつながりを変える・やめる</summary>
        <button class="btn ghost" data-act="disconnect">つながりをやめる（記録は消えません）</button></details>` : ''}
      <details class="more"><summary>全部消す</summary>
        <button class="btn danger" data-act="wipe">${icon('trash')}この端末の管理データを全部消す</button></details>
    </section>
  </main>`;
}
/* ---------- みんなの一覧グラフ ---------- */
function overviewChart(list) {
  const mode = S.ovMode || 'change';
  const rows = list.map(({ s, i }) => {
    let val = null, label = '', cls = '';
    if (mode === 'change' && i.change != null) {
      val = i.change; cls = val < 0 ? 'down' : val > 0 ? 'up' : 'zero';
      label = (val < 0 ? '−' : val > 0 ? '+' : '±') + Math.abs(val).toFixed(2) + 'kg';
    }
    if (mode === 'goal' && i.lastW != null && i.startW != null && s.goal != null && i.startW > s.goal) {
      val = Math.max(0, Math.min(100, Math.round((i.startW - i.lastW) / (i.startW - s.goal) * 100)));
      cls = 'down'; label = val + '%';
    }
    return { s, i, val, label, cls };
  }).filter(r => r.val != null);
  if (!rows.length) return list.length ? `<section class="card ovc"><h2>みんなの体重の変化</h2><p class="small" style="margin:4px 0 0">体重の記録が届くと、ここにグラフが出ます。</p></section>` : '';
  rows.sort((a, b) => mode === 'change' ? a.val - b.val : b.val - a.val);
  const max = mode === 'goal' ? 100 : Math.max(0.5, ...rows.map(r => Math.abs(r.val)));
  return `<section class="card ovc">
    <h2>みんなの体重の変化</h2>
    <div class="seg" role="group" aria-label="グラフの種類">
      <button class="${mode === 'change' ? 'on' : ''}" data-act="ovmode" data-v="change">スタートから何kg</button>
      <button class="${mode === 'goal' ? 'on' : ''}" data-act="ovmode" data-v="goal">目標まで何%</button>
    </div>
    <p class="small" style="margin:6px 0 10px">${mode === 'change' ? 'いまの体重 − スタートの体重。<span class="key down"></span>減った <span class="key up"></span>増えた。名前を押すと、その人のページが開きます。' : 'スタートから目標体重までのうち、どこまで来たか（100%で目標に到着）。名前を押すと、その人のページが開きます。'}</p>
    <div class="ovbars">
      ${rows.map(r => `<button class="ovrow" data-act="open" data-v="${esc(r.s.id)}" title="${esc(r.s.nickname)}さん：${r.label}（いま ${r.i.lastW.toFixed(2)}kg／スタート ${r.i.startW.toFixed(2)}kg${r.s.goal != null ? '／目標 ' + r.s.goal + 'kg' : ''}）">
        <span class="ovname">${esc(r.s.nickname)}</span>
        <span class="ovtrack"><span class="ovbar ${r.cls}" style="width:${Math.max(r.val === 0 ? 0 : 2, Math.abs(r.val) / max * 100)}%"></span></span>
        <span class="ovval">${r.label}</span>
      </button>`).join('')}
    </div>
  </section>`;
}
function rowsHTML(list = Object.values(S.students).map(s => ({ s, i: info(s) }))) {
  const q = S.q.trim();
  const rows = list.filter(x => !q || x.s.nickname.includes(q) || (x.s.fullname || '').includes(q));
  const sorters = {
    late: (a, b) => (b.i.since ?? 9999) - (a.i.since ?? 9999),
    new: (a, b) => (a.i.since ?? 9999) - (b.i.since ?? 9999),
    loss: (a, b) => (a.i.change ?? 99) - (b.i.change ?? 99),
    name: (a, b) => a.s.nickname.localeCompare(b.s.nickname, 'ja')
  };
  rows.sort(sorters[S.sort]);
  return rows.map(x => stuCard(x.s, x.i)).join('') || '<p class="empty">見つかりません</p>';
}
function stuCard(s, i) {
  const late = i.since == null || i.since >= 3;
  const ch = i.change;
  const mDiff = i.thisM && i.prevM ? Math.round((i.thisM.avg - i.prevM.avg) * 100) / 100 : null;
  return `<button class="stu" data-act="open" data-v="${esc(s.id)}">
    <div class="stu-h"><b>${esc(s.nickname)}さん</b><span class="sub">${esc(s.fullname)}${i.dayN && i.dayN > 0 ? `・${i.dayN}日目` : ''}</span>
      <span class="last ${late ? 'late' : ''}">最後の報告 ${sinceText(i.since)}</span></div>
    ${!s.registeredAt ? '<div style="margin-top:6px"><span class="tag warn">登録のお知らせ まだ</span></div>' : ''}
    <div class="stu-g">
      <div>いまの体重<b>${i.lastW != null ? i.lastW.toFixed(2) : '―'}<small style="font-size:11px">kg</small></b></div>
      <div>スタートから<b class="${ch != null && ch < 0 ? 'down' : ''}">${ch != null ? signed(ch, 2) : '―'}<small style="font-size:11px">kg</small></b></div>
      <div>今月の平均<b class="${mDiff != null && mDiff < 0 ? 'down' : ''}">${i.thisM ? i.thisM.avg.toFixed(1) : '―'}${mDiff != null ? `<small style="font-size:11px">（${signed(mDiff, 1)}）</small>` : ''}</b></div>
    </div>
  </button>`;
}

/* ---------- 画面：ひとりずつ ---------- */
function renderDetail(s) {
  const i = info(s);
  const pts = i.dates.filter(d => s.reports[d].weight != null).map(d => ({ date: d, v: s.reports[d].weight }));
  const reps = [...i.dates].reverse();
  const shown = S.showAll ? reps : reps.slice(0, 14);
  const sums = Object.values(s.summaries).sort((a, b) => b.importedAt < a.importedAt ? -1 : 1);
  const age = calcAge(s.birth, todayKey());
  const ch = i.change;
  return `<header class="top adm"><div class="wrap"><button class="back" data-act="back">${icon('left')}一覧にもどる</button>
    <h1 class="hello">${esc(s.nickname)}さん</h1>${s.fullname ? `<div class="daycount">${esc(s.fullname)}</div>` : ''}</div></header>
  <main class="wrap"><div class="detail-grid"><div>
    <section class="card">
      <div class="kv">
        <span>スタート</span><span>${s.startDate ? mdDate(s.startDate).replace(/^/, s.startDate.slice(0, 4) + '年 ') : '―'}${i.dayN && i.dayN > 0 ? `（${i.dayN}日目）` : ''}</span>
        <span>生年月日</span><span>${s.birth ? `${s.birth.replace(/-/g, '/')}（${age}歳）` : '―'}</span>
        <span>身長</span><span>${s.height ? esc(s.height) + 'cm' : '―'}</span>
        <span>スタート時</span><span>${s.startWeight != null ? s.startWeight.toFixed(2) + 'kg' : '―'}${s.startFat != null ? `／${s.startFat}%` : ''}</span>
        <span>目標体重</span><span>${s.goal != null ? s.goal + 'kg' : '―'}</span>
        <span>いまの体重</span><span>${i.lastW != null ? i.lastW.toFixed(2) + 'kg' : '―'}${ch != null ? `（スタートから <b style="color:${ch < 0 ? '#5E8C6A' : 'inherit'}">${signed(ch, 2)}kg</b>）` : ''}</span>
        <span>目標まで</span><span>${s.goal != null && i.lastW != null ? Math.max(0, i.lastW - s.goal).toFixed(2) + 'kg' : '―'}</span>
        <span>報告</span><span>最後は${sinceText(i.since)}・この30日で${i.last30}日</span>
      </div>
      ${!s.registeredAt ? '<p class="note">「登録のお知らせ」がまだ取りこまれていません。届いたら貼りつけてください。</p>' : ''}
    </section>
    <section class="card">
      <h2 style="font-size:18px">先生のメモ</h2>
      <textarea class="inp" id="memo" rows="3" style="margin-top:8px" placeholder="気づいたこと、次に伝えたいことなど">${esc(s.memo)}</textarea>
      <p class="note">メモは自動で保存されます（この端末の中だけ）。</p>
    </section>
    <section class="card">
      <h2 style="font-size:18px">体重の変化</h2>
      ${lineChart(pts, s.goal)}
      ${i.months.length ? `<div class="label">月ごとの平均体重</div>${barChart(i.months)}` : ''}
    </section>
    </div><div>
    <section class="card">
      <h2 style="font-size:18px">まいにちの報告（${reps.length}日分）</h2>
      ${shown.map(d => { const r = s.reports[d]; return `<div class="rep">
        <div class="rep-h"><b>${d.slice(0, 4)}年 ${mdDate(d)}</b><span>${r.weight != null ? r.weight.toFixed(2) + 'kg' : ''}${r.mood ? `・${esc(r.mood)}` : ''}</span></div>
        <div class="small">${r.water != null ? `水分 ${r.water}L／${r.waterT}L` : ''}${r.salt != null ? `・塩 ${r.salt ? '○' : '×'}` : ''}${r.bowel != null ? `・お通じ ${r.bowel ? '○' : '×'}` : ''}${r.ckTotal ? `・できたこと ${r.ckDone}/${r.ckTotal}` : ''}</div>
        ${r.comment ? `<div class="cm">${esc(r.comment)}</div>` : ''}
        ${r.photos && r.photos.length ? `<div class="small" style="margin-top:4px">${r.photos.map((u, k) => /^https:\/\//.test(u) ? `<a href="${esc(u)}" target="_blank" rel="noopener" style="color:var(--rose);font-weight:700;margin-right:12px">写真${k + 1}を見る</a>` : '').join('')}</div>` : ''}
        <details><summary class="small" style="min-height:40px;display:flex;align-items:center;cursor:pointer">届いた文章を見る</summary><pre>${esc(r.text)}</pre></details>
      </div>`; }).join('') || '<p class="empty">まだ報告がありません</p>'}
      ${reps.length > 14 && !S.showAll ? `<button class="btn ghost sm" data-act="showall">もっと見る（全部で${reps.length}日分）</button>` : ''}
    </section>
    ${sums.length ? `<section class="card"><h2 style="font-size:18px">届いたまとめ</h2>
      ${sums.map(x => `<div class="rep"><div class="rep-h"><b>${esc(x.kind)}のまとめ</b><span class="small">${esc(x.period)}</span></div><pre>${esc(x.text)}</pre></div>`).join('')}</section>` : ''}
    </div></div>
    <details class="more"><summary>この受講生さんを一覧から消す</summary>
      <button class="btn danger" data-act="delstu">${icon('trash')}${esc(s.nickname)}さんのデータを消す</button></details>
  </main>`;
}

/* ---------- バックアップ ---------- */
async function backup() {
  const data = { app: 'mainichi-kiroku-sensei', version: 1, exportedAt: new Date().toISOString(), students: await allStu() };
  const f = new File([JSON.stringify(data)], `sensei-kanri-backup-${todayKey()}.json`, { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('ファイルに保存しました');
}
async function restore(file) {
  let d; try { d = JSON.parse(await file.text()); } catch (e) { toast('このファイルは読めませんでした'); return; }
  if (!d || d.app !== 'mainichi-kiroku-sensei') { toast('管理ページのバックアップではないようです'); return; }
  // 足し合わせる（いまのデータは消さない）。同じ日の報告は、ファイルの方で上書き
  let added = 0;
  for (const b of d.students) {
    const s = S.students[b.id];
    if (!s) { S.students[b.id] = b; added++; await putStu(b); continue; }
    for (const k of ['fullname', 'birth', 'height', 'startDate', 'registeredAt']) if (!s[k] && b[k]) s[k] = b[k];
    for (const k of ['startWeight', 'startFat', 'goal']) if (s[k] == null && b[k] != null) s[k] = b[k];
    if (b.memo && b.memo !== s.memo) s.memo = s.memo ? (s.memo.includes(b.memo) ? s.memo : s.memo + '\n' + b.memo) : b.memo;
    Object.assign(s.reports, b.reports || {});
    Object.assign(s.summaries, b.summaries || {});
    await putStu(s);
  }
  S.view = 'list'; render();
  toast(`ファイルの内容を足し合わせました（${d.students.length}人分${added ? `・新しい受講生さん ${added}人` : ''}）`);
}

/* ---------- 操作 ---------- */
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  const v = el.dataset.v;
  switch (el.dataset.act) {
    case 'import': {
      const t = $('#paste').value;
      if (!t.trim()) { toast('貼りつけてから押してください'); return; }
      const c = await importText(t);
      render();
      const parts = [c.day && `まいにち記録 ${c.day}件`, c.register && `登録のお知らせ ${c.register}件`, c.summary && `まとめ ${c.summary}件`].filter(Boolean);
      toast(parts.length ? `取りこみました：${parts.join('・')}${c.newStu ? `（新しい受講生さん ${c.newStu}人）` : ''}` : '読みとれる報告が見つかりませんでした');
      break;
    }
    case 'connect': {
      const u = $('#c-url').value.trim(), k = $('#c-key').value.trim();
      if (!/^https:\/\/script\.google(usercontent)?\.com\//.test(u)) { toast('URLは https://script.google.com/ から始まるものを入れてください'); return; }
      if (!k) { toast('あいことばを入れてください'); return; }
      conf.url = u; conf.key = k;
      const ok = await refreshFromSheet(true);
      if (ok) saveConf(); else { delete conf.url; delete conf.key; render(); }
      break;
    }
    case 'ovmode': S.ovMode = v; render(); break;
    case 'refresh': refreshFromSheet(true); break;
    case 'disconnect': if (!confirm('スプレッドシートとのつながりをやめますか？（スプレッドシートの記録は消えません）')) return; delete conf.url; delete conf.key; delete conf.lastAt; saveConf(); render(); break;
    case 'open': S.sel = v; S.view = 'detail'; S.showAll = false; render(); window.scrollTo(0, 0); break;
    case 'back': S.view = 'list'; render(); window.scrollTo(0, 0); break;
    case 'showall': S.showAll = true; render(); break;
    case 'backup': backup(); break;
    case 'delstu': {
      const s = S.students[S.sel];
      if (!confirm(`${s.nickname}さんのデータを、この管理ページから消します。よろしいですか？`)) return;
      await delStu(s.id); delete S.students[s.id]; S.view = 'list'; render(); toast('消しました'); break;
    }
    case 'wipe':
      if (!confirm('この端末の管理データを全部消します。よろしいですか？')) return;
      if (!confirm('ほんとうに全部消しますか？（2回目の確認です）')) return;
      await clearStu(); S.students = {}; render(); toast('全部消しました'); break;
  }
});
document.addEventListener('input', e => {
  if (e.target.id === 'q') { S.q = e.target.value; $('#rows').innerHTML = rowsHTML(); }
  if (e.target.id === 'memo') { const s = S.students[S.sel]; s.memo = e.target.value; clearTimeout(e.target._t); e.target._t = setTimeout(() => putStu(s), 300); }
});
document.addEventListener('change', async e => {
  if (e.target.id === 'sort') { S.sort = e.target.value; $('#rows').innerHTML = rowsHTML(); }
  if (e.target.id === 'txtfile') {
    let total = { day: 0, register: 0, summary: 0, newStu: 0 };
    for (const f of e.target.files) { const c = await importText(await f.text()); for (const k in total) total[k] += c[k]; }
    render();
    toast(`取りこみました：まいにち記録 ${total.day}件・登録のお知らせ ${total.register}件・まとめ ${total.summary}件`);
  }
  if (e.target.id === 'restore' && e.target.files[0]) { await restore(e.target.files[0]); }
});

async function load() { S.students = {}; for (const s of await allStu()) S.students[s.id] = s; }
(async () => {
  try { db = await openDB(); await load(); if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => { }); }
  catch (e) { $('#app').innerHTML = '<div class="wrap"><div class="banner" style="margin-top:40px">データを保存する場所が使えませんでした。プライベートブラウズでは使えないことがあります。</div></div>'; return; }
  render();
  if (connected()) refreshFromSheet(false);
})();

window.__adm = { extractMessages, parseMessage, importText, S };
}
