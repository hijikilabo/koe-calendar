// Koe：確認画面、もしかして候補
'use strict';
// ---------- 確認画面（登録・変更で共通） ----------
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const minToHM = (m) => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;
const hmToMin = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
const REMINDS = [
  { v: '', label: '通知なし' }, { v: '0', label: '開始時刻' }, { v: '10', label: '10分前' }, { v: '30', label: '30分前' },
  { v: '60', label: '1時間前' }, { v: '120', label: '2時間前' }, { v: 'prevday', label: '前の日' },
];
const minLabel = (m) => (m === 0 ? '開始時刻' : m % 1440 === 0 ? `${m / 1440}日前` : m % 60 === 0 ? `${m / 60}時間前` : `${m}分前`);
const RECURS = [
  { v: '', label: '繰り返さない' }, { v: 'DAILY', label: '毎日／○日ごと' }, { v: 'WEEKDAYS', label: '平日のみ' }, { v: 'WEEKLY', label: '毎週／○週ごと' },
  { v: 'MONTHLY', label: '毎月／○か月ごと' }, { v: 'YEARLY', label: '毎年' },
];
const defaultList = (id) => id || (state.taskLists.some((l) => l.id === cfg('defList', '')) ? cfg('defList', '') : state.taskLists[0] && state.taskLists[0].id);
// 比較用に、画面から読み取る形と揃える
function normalizeRec(r) {
  return { freq: r.freq, interval: r.interval || 1, days: r.freq === 'WEEKLY' ? r.days : undefined, monthMode: r.freq === 'MONTHLY' ? (r.monthMode || 'day') : undefined, ...(r.count ? { count: r.count } : {}), ...(r.until ? { until: startOfDay(r.until) } : {}) };
}

// 繰り返しの内容を言葉にする
function recurText(r, d) {
  const n = Number(r.interval) || 1;
  let t = '';
  if (r.freq === 'DAILY') t = n > 1 ? `${n}日ごと` : '毎日';
  else if (r.freq === 'WEEKDAYS') t = '平日のみ';
  else if (r.freq === 'WEEKLY') t = `${n > 1 ? `${n}週ごと` : '毎週'} ${(r.days || []).map((x) => WD[x]).join('・')}曜`;
  else if (r.freq === 'MONTHLY') {
    const head = n > 1 ? `${n}か月ごと` : '毎月';
    t = isNaN(d) ? head : `${head} ${{ day: `${d.getDate()}日`, nth: `第${Math.ceil(d.getDate() / 7)}${WD[d.getDay()]}曜`, last: `最終${WD[d.getDay()]}曜`, end: '月末' }[r.monthMode || 'day']}`;
  } else if (r.freq === 'YEARLY') t = isNaN(d) ? '毎年' : `毎年 ${d.getMonth() + 1}月${d.getDate()}日`;
  if (r.count) t += `（${r.count}回）`;
  if (r.until) t += `（${r.until.getMonth() + 1}月${r.until.getDate()}日まで）`;
  return t;
}
const writableCals = () => state.calendars.filter((c) => c.writable);
const noWriteMsg = () => '書き込めるカレンダーがありません';

// 画面に出した開始・終了日時と、保存する期間を一致させる。翌日には自動変更しない。
function formScheduleRange(date, endDate, start, end, allDay) {
  const a = parseYMD(date), b = parseYMD(endDate);
  const days = Math.round((b - a) / 86400000);
  if (isNaN(a) || isNaN(b)) return { valid: false, summary: '開始日と終了日を入力してください' };
  if (days < 0) return { valid: false, summary: '終了日が開始日より前になっています' };
  const from = hmToMin(start), to = days * 1440 + hmToMin(end);
  if (!allDay && (!start || !end || !Number.isFinite(from) || !Number.isFinite(to))) return { valid: false, summary: '開始時刻と終了時刻を入力してください' };
  if (!allDay && to <= from) return { valid: false, summary: '終了日時は開始日時より後にしてください。日をまたぐ場合は終了日を変更してください' };
  const label = (d) => `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
  const min = to - from, hours = Math.floor(min / 60), minutes = min % 60;
  const duration = allDay ? `${days + 1}日間・終日` : `${hours ? `${hours}時間` : ''}${minutes ? `${minutes}分` : ''}`;
  return { valid: true, days, summary: `開始 ${label(a)}${allDay ? '' : ` ${start}`} → 終了 ${label(b)}${allDay ? '' : ` ${end}`}（${days === 1 ? '翌日・' : days > 1 ? `${days}日後・` : '同日・'}${duration}）` };
}

// 聞こえた文字のうち、どこがどの項目になったかを色で示す（読み取りの結果から、元の文の該当部分を探す）
const MK_NUM = '[0-9０-９〇一二三四五六七八九十]';
const MK_T = `(?:午前|午後|朝|昼|夕方|夜)?\\s*${MK_NUM}{1,2}\\s*(?:時|[:：])\\s*(?:半|${MK_NUM}{1,2}\\s*分?)?`;
const MK_RULES = [
  ['remind', new RegExp(`(?:${MK_NUM}+\\s*(?:分|時間|日)前[とに、,\\s]*)+(?:に)?通知(?:して)?|通知(?:は|を)?\\s*(?:${MK_NUM}+\\s*(?:分|時間|日)前[と、,\\s]*)+|前の日に通知`, 'g')],
  ['when', new RegExp(`${MK_T}(?:\\s*(?:から|より|〜|～|-)?\\s*(?:翌日の?|次の日の?|翌(?=朝))?\\s*${MK_T})?(?:\\s*(?:から|まで))?|\\d{3,4}\\s*(?:から|〜)\\s*\\d{3,4}`, 'g')],
  ['when', new RegExp(`(?:今日|明日|明後日|あさって|明々後日|今夜|今晩|今朝|明朝|明晩|再?来月|(?:再?来週|今週)の?(?:[日月火水木金土]曜日?)?|[日月火水木金土]曜日?|${MK_NUM}{1,2}月${MK_NUM}{1,2}日|\\d{1,2}\\/\\d{1,2}|毎(?:日|週|月|年)|平日)(?:の|に|から)?`, 'g')],
];
function heardHTML(text, v, cals) {
  const marks = [];
  const free = (a, b) => a < b && !marks.some(([x, y]) => a < y && b > x);
  const addAt = (a, b, kind, color) => { if (free(a, b)) marks.push([a, b, kind, color]); };
  const addStr = (s, kind, color) => { if (!s) return; const i = text.indexOf(s); if (i >= 0) addAt(i, i + s.length, kind, color); };
  addStr(v.location, 'loc');
  addStr(v.title, 'title');
  const cal = cals.find((c) => c.id === v.calId);
  if (cal && window.KoeParse.calendarAliases) {
    for (const { alias } of window.KoeParse.calendarAliases([cal])) {
      const i = text.indexOf(alias);
      if (i >= 0 && free(i, i + alias.length)) { addAt(i, i + alias.length, 'cal', cal.color); break; }
    }
  }
  for (const [kind, re] of MK_RULES) { re.lastIndex = 0; let m; while ((m = re.exec(text))) { if (!m[0]) { re.lastIndex++; continue; } addAt(m.index, m.index + m[0].length, kind); } }
  marks.sort((a, b) => a[0] - b[0]);
  let out = '', at = 0;
  for (const [a, b, kind, color] of marks) {
    out += esc(text.slice(at, a)) + `<span class="mk mk-${kind}"${color ? ` style="--c:${color}"` : ''}>${esc(text.slice(a, b))}</span>`;
    at = b;
  }
  return out + esc(text.slice(at));
}

// v: {kind,calId,title,date,noDue,allDay,start,end,location,remind,spanDays}
// opt: {heading, heard, okLabel, busyLabel, changed:Set, keepRemind, fixedKind, onOk(v)}
function openForm(v, opt) {
  const cals = writableCals();
  const customItems = (v.notificationOverrides || []).map((r) => ({ ...r }));
  const notificationLimit = state.apple ? 2 : 5;
  const selectedReminder = customItems.length ? 'custom' : v.remind || '';
  let reminds = [...REMINDS, { v: 'custom', label: '自由に指定・複数の通知' }];
  if (opt.keepRemind && !state.local) reminds.unshift({ v: 'default', label: opt.keepLabel || 'そのまま（カレンダーの設定）' });
  if (v.remind != null && !reminds.some((r) => r.v === v.remind)) reminds.push({ v: v.remind, label: v.remindLabel || minLabel(Number(v.remind)) });
  const start = v.allDay || v.start == null ? 9 * 60 : v.start;
  const end = v.allDay || v.end == null ? 10 * 60 : v.end;
  const ch = (k) => (opt.changed && opt.changed.has(k) ? ' changed' : '');
  // 「23時から1時」のように終わりが24時を越えるとき（読み取りで25:00など）は、終了日を翌日にして見せる
  const endDays = v.endDays || (!v.allDay && v.end != null && v.end >= 1440 ? Math.floor(v.end / 1440) : 0);
  let kind = v.kind || 'event';
  // 声・文字で入れたときは、結果の要約を上に出し、細かい欄はたたむ（合っていればそのまま登録できる）
  const brief = !!opt.heard;

  openSheet(`
    <h2>${opt.heading}</h2>
    ${opt.heard ? `<p class="heard">「${heardHTML(opt.heard, v, cals)}」</p>` : ''}
    <button type="button" class="fix-btn" id="c-fix">✎ ミス変換を選んで辞書に登録</button>
    <div class="fix" id="c-fix-panel" hidden></div>
    <div class="kind">
      ${opt.fixedKind
        ? `<span class="tag ${kind === 'task' ? 't-task' : 't-ev'}">${kind === 'task' ? 'タスク' : '予定'}</span>`
        : `<div class="kind-seg"><button type="button" data-k="event">予定</button><button type="button" data-k="task">タスク</button></div>`}
      <span class="kind-note" id="c-kind-note"></span>
    </div>
    <div class="c-card" id="c-card" aria-live="polite"></div>
    <div class="conflict ev-only" id="c-conflict" hidden></div>
    <button type="button" class="c-more" id="c-more" aria-expanded="${!brief}" aria-controls="c-details">${brief ? '詳しく編集 ▾' : '詳しい項目をたたむ ▴'}</button>
    <div class="c-details" id="c-details" ${brief ? 'hidden' : ''}>
    <div class="f ev-only${ch('calId')}" id="c-calrow"><span class="fl">カレンダー</span><div class="cal-chips">${cals.map((c) =>
      `<button type="button" class="cc${c.id === v.calId ? ' on' : ''}" data-id="${esc(c.id)}" style="--c:${c.color};--ct:${c.text || '#fff'}">${esc(c.name)}</button>`).join('')}</div></div>
    <label class="f${ch('title')}"><span class="fl">内容</span><input id="c-title" value="${esc(v.title || '')}" placeholder="例：打ち合わせ"></label>
    <div class="sugg" id="s-title" hidden></div>
    ${opt.quick ? '<div class="sugg" id="s-quick" hidden></div>' : ''}
    <div class="f${ch('date')}"><span class="fl" id="c-date-l">日付</span><div class="trow">
      <input id="c-date" type="date" value="${ymd(v.date || startOfDay(new Date()))}" ${v.noDue ? 'disabled' : ''}>
      <label class="sw task-only"><input id="c-nodue" type="checkbox" ${v.noDue ? 'checked' : ''}>期限なし</label>
    </div></div>
    <div class="f ev-only${ch('time')}"><span class="fl">終日</span><label class="sw"><input id="c-allday" type="checkbox" ${v.allDay ? 'checked' : ''}>時刻を指定しない</label></div>
    <label class="f ev-only${ch('time')}"><span class="fl">開始時刻</span><input id="c-start" type="time" value="${minToHM(start)}" ${v.allDay ? 'disabled' : ''}></label>
    <div class="f ev-only" id="c-endrow"><span class="fl">終了日</span><input id="c-enddate" type="date" value="${ymd(addDays(v.date || startOfDay(new Date()), v.allDay ? (v.spanDays || 1) - 1 : endDays))}"></div>
    ${!opt.lockDate ? '<button type="button" class="link ev-only" id="c-sameday">終了日を開始日と同じにする</button>' : ''}
    <label class="f ev-only${ch('time')}"><span class="fl">終了時刻</span><input id="c-end" type="time" value="${minToHM(end)}" ${v.allDay ? 'disabled' : ''}></label>
    <div class="schedule-summary ev-only" id="c-schedule-summary"></div>
    ${opt.recurLocked ? '<p class="note ev-only" style="margin:4px 0 0">この繰り返しは複雑な指定なので、規則の変更はGoogleカレンダーで行ってください。</p>' : ''}
    ${opt.lockDate ? '<p class="note ev-only" style="margin:4px 0 0">この範囲では開始日を変えられません。時間・内容・場所・通知・繰り返しの規則は変えられます。</p>' : ''}
    ${opt.allowRecur ? `<label class="f ev-only"><span class="fl">繰り返し</span><select id="c-recur">${RECURS.filter((r) => !opt.recurRequired || r.v).map((r) => `<option value="${r.v}" ${r.v === ((v.recur && v.recur.freq) || '') ? 'selected' : ''}>${r.label}</option>`).join('')}</select></label>
    <div class="ev-only" id="c-rbox" hidden>
      <div class="f" id="c-rint-row"><span class="fl">間隔</span><div class="trow"><input id="c-rint" type="number" inputmode="numeric" min="1" max="99" value="${(v.recur && v.recur.interval) || 1}"><span id="c-rint-unit" class="runit"></span></div></div>
      <div class="f" id="c-rdays-row"><span class="fl">曜日</span><div class="rdays">${[0, 1, 2, 3, 4, 5, 6].map((i) => (i + cfg('weekStart', 0)) % 7).map((d) => `<button type="button" data-d="${d}">${WD[d]}</button>`).join('')}</div></div>
      <label class="f" id="c-rmon-row"><span class="fl">毎月の日</span><select id="c-rmon"></select></label>
      <div class="f"><span class="fl">終わり</span><div class="trow"><select id="c-rend"><option value="">ずっと</option><option value="count">回数で</option><option value="until">日付まで</option></select><input id="c-rcount" type="number" inputmode="numeric" min="1" max="999" placeholder="回" hidden><input id="c-runtil" type="date" hidden></div></div>
      <p class="note" id="c-rsum" style="margin:6px 0 0"></p>
    </div>` : ''}
    ${!opt.fixedKind && state.taskLists.length > 1 ? `<div class="f task-only" id="c-listrow"><span class="fl">リスト</span><div class="cal-chips">${state.taskLists.map((l) => `<button type="button" class="cc lc${l.id === defaultList(v.listId) ? ' on' : ''}" data-id="${esc(l.id)}" style="--c:var(--task);--ct:var(--on-task)">${esc(l.title)}</button>`).join('')}</div></div>` : ''}
    <label class="f ev-only${ch('location')}"><span class="fl">場所</span><input id="c-loc" value="${esc(v.location || '')}" placeholder="なし"></label>
    <label class="f ev-only"><span class="fl">詳細・メモ</span><textarea id="c-description" class="memo-input" rows="4" placeholder="持ち物、連絡事項、URLなど">${esc(v.description || '')}</textarea></label>
    <div class="sugg ev-only" id="s-loc" hidden></div>
    ${opt.quick ? '<div class="sugg ev-only" id="s-lquick" hidden></div>' : ''}
    <label class="f ev-only${ch('remind')}"><span class="fl">通知</span><select id="c-remind">${reminds.map((r) =>
      `<option value="${r.v}" ${r.v === selectedReminder ? 'selected' : ''}>${r.label}</option>`).join('')}</select></label>
    <div class="ev-only notification-editor" id="c-notifications" hidden>
      <div id="c-notification-rows"></div>
      <button type="button" class="link" id="c-notification-add">＋ 通知を追加</button>
      <p class="note">開始時刻の何分・何時間・何日前かを指定できます（最大${notificationLimit}件・4週間前まで）。0分は開始時刻です。</p>
    </div>
    </div>
    <button class="ok" id="c-ok">${opt.okLabel || 'OK'}</button>
    <button class="act" id="c-cancel">やめる</button>`);

  const sh = $('#sheet');
  const readNotificationRows = () => [...sh.querySelectorAll('.notification-row')].map((row) => ({
    method: row.dataset.method || 'popup', minutes: Number(row.querySelector('input').value) * Number(row.querySelector('select').value),
  }));
  const drawNotifications = () => {
    $('#c-notifications').hidden = $('#c-remind').value !== 'custom';
    $('#c-notification-rows').innerHTML = customItems.map((r, i) => `<div class="notification-row" data-method="${r.method === 'email' ? 'email' : 'popup'}">
      <input type="number" min="0" max="40320" step="1" value="${Number(r.minutes)}" aria-label="通知${i + 1}の時間" inputmode="numeric">
      <select aria-label="通知${i + 1}の単位"><option value="1">分前</option><option value="60">時間前</option><option value="1440">日前</option><option value="10080">週間前</option></select>
      ${r.method === 'email' ? '<span>メール</span>' : ''}<button type="button" data-remove="${i}" aria-label="通知${i + 1}を削除">削除</button></div>`).join('');
    $('#c-notification-add').disabled = customItems.length >= notificationLimit;
    sh.querySelectorAll('[data-remove]').forEach((button) => button.onclick = () => {
      const rows = readNotificationRows(); rows.splice(Number(button.dataset.remove), 1);
      customItems.splice(0, customItems.length, ...rows); drawNotifications();
    });
  };
  $('#c-notification-add').onclick = () => {
    customItems.splice(0, customItems.length, ...readNotificationRows());
    if (customItems.length < notificationLimit) customItems.push({ method: 'popup', minutes: 10 });
    drawNotifications();
  };
  $('#c-remind').onchange = () => {
    customItems.splice(0, customItems.length, ...readNotificationRows());
    if ($('#c-remind').value === 'custom' && !customItems.length) customItems.push({ method: 'popup', minutes: 10 });
    drawNotifications();
  };
  drawNotifications();

  const setKind = (k) => {
    kind = k;
    sh.classList.toggle('as-task', k === 'task');
    sh.querySelectorAll('.kind-seg button').forEach((b) => b.classList.toggle('on', b.dataset.k === k));
    $('#c-kind-note').textContent = state.local ? '「こえ。」の中に保存します' : k === 'task' ? (state.apple ? 'Appleのリマインダーに入ります' : 'Google ToDoリストに入ります') : state.apple ? 'Appleカレンダーに入ります' : 'Googleカレンダーに入ります';
    $('#c-date-l').textContent = k === 'task' ? '期限' : '開始日';
    $('#c-date').disabled = k === 'task' && $('#c-nodue').checked;
  };
  sh.querySelectorAll('.kind-seg button').forEach((b) => b.onclick = () => setKind(b.dataset.k));
  $('#c-fix').onclick = () => openFixPanel(() => kind, opt);
  attachSuggest($('#c-title'), $('#s-title'), 'titles');
  attachSuggest($('#c-loc'), $('#s-loc'), 'locs');
  setKind(kind);
  let calId = v.calId;
  sh.querySelectorAll('.cc:not(.lc)').forEach((b) => b.onclick = () => {
    calId = b.dataset.id;
    sh.querySelectorAll('.cc:not(.lc)').forEach((x) => x.classList.toggle('on', x === b));
  });
  let listId = defaultList(v.listId);
  sh.querySelectorAll('.cc.lc').forEach((b) => b.onclick = () => {
    listId = b.dataset.id;
    sh.querySelectorAll('.cc.lc').forEach((x) => x.classList.toggle('on', x === b));
  });
  if (opt.lockDate) { ['c-date', 'c-enddate', 'c-allday'].forEach((id) => { $('#' + id).disabled = true; }); }
  if (opt.lockCal) sh.querySelectorAll('.cc:not(.lc)').forEach((b) => { b.disabled = true; b.style.opacity = b.classList.contains('on') ? 1 : .35; });
  // 同じ時間の予定があれば知らせる（登録は止めない）
  const dayCache = new Map();
  let conflictSeq = 0;
  const checkConflict = async () => {
    const box = $('#c-conflict'); if (!box) return;
    const id = ++conflictSeq;
    const d = parseYMD($('#c-date').value);
    if (kind !== 'event' || $('#c-allday').checked || isNaN(d) || !$('#c-start').value || !$('#c-end').value) { box.hidden = true; return; }
    const startMin = hmToMin($('#c-start').value);
    let endMin = hmToMin($('#c-end').value);
    const endVal = parseYMD($('#c-enddate').value);
    const diff = $('#c-endrow').hidden || isNaN(endVal) ? 0 : Math.round((endVal - d) / 86400000);
    endMin += diff * 1440;
    if (diff < 0 || endMin <= startMin) { box.hidden = true; return; }
    const from = new Date(d); from.setMinutes(startMin);
    const to = new Date(d); to.setMinutes(endMin);
    const key = `${ymd(d)}|${diff}`;
    if (!dayCache.has(key)) dayCache.set(key, eventsBetween(d, addDays(d, diff + 2)));
    let list;
    try { list = await dayCache.get(key); }
    catch {
      dayCache.delete(key); // 失敗したPromiseを残すと同じ日の再確認ができなくなる。
      if (id === conflictSeq && $('#c-conflict')) {
        box.hidden = false;
        box.textContent = '予定の重複を確認できませんでした。通信状況を確認してください。';
      }
      return;
    }
    if (id !== conflictSeq || !$('#c-conflict')) return;
    const hit = list.filter((e) => !e.allDay && !e.transparent && e.start < to && e.end > from && !(opt.notConflict && opt.notConflict(e)));
    box.hidden = !hit.length;
    box.textContent = hit.length ? `この時間には ${hit.slice(0, 3).map((e) => `「${e.title}」${hm(e.start)}〜${hm(e.end)}`).join('、')}${hit.length > 3 ? ` ほか${hit.length - 3}件` : ''} があります` : '';
  };
  ['c-date', 'c-start', 'c-end', 'c-allday', 'c-enddate'].forEach((x) => $('#' + x).addEventListener('change', checkConflict));
  sh.querySelectorAll('.kind-seg button').forEach((b) => b.addEventListener('click', checkConflict));
  checkConflict();
  // 内容が空のときは、よく使う予定を候補に出す
  if (opt.quick) {
    const box = $('#s-quick');
    const drawQuick = () => {
      const list = $('#c-title').value.trim() ? [] : quickTitles();
      box.hidden = !list.length;
      box.innerHTML = list.length ? `<span>よく使う</span>${list.map((t, i) => `<button type="button" data-i="${i}">${esc(t)}</button>`).join('')}` : '';
      box.querySelectorAll('button').forEach((b) => b.onclick = () => { $('#c-title').value = list[Number(b.dataset.i)]; $('#c-title').dispatchEvent(new Event('input')); });
    };
    $('#c-title').addEventListener('input', drawQuick);
    drawQuick();
    const lbox = $('#s-lquick');
    const drawLoc = () => {
      const list = $('#c-loc').value.trim() ? [] : quickPlaces();
      lbox.hidden = !list.length;
      lbox.innerHTML = list.length ? `<span>よく使う</span>${list.map((t, i) => `<button type="button" data-i="${i}">${esc(t)}</button>`).join('')}` : '';
      lbox.querySelectorAll('button').forEach((b) => b.onclick = () => { $('#c-loc').value = list[Number(b.dataset.i)]; $('#c-loc').dispatchEvent(new Event('input')); });
    };
    $('#c-loc').addEventListener('input', drawLoc);
    drawLoc();
  }
  // 繰り返しの詳しい指定
  const rec = { days: new Set((v.recur && v.recur.days) || []), mode: (v.recur && v.recur.monthMode) || 'day' };
  const drawRecur = () => {
    if (!$('#c-recur')) return;
    const freq = $('#c-recur').value, d = parseYMD($('#c-date').value);
    $('#c-rbox').hidden = !freq;
    if (!freq) return;
    $('#c-rint-row').hidden = freq === 'WEEKDAYS' || freq === 'YEARLY';
    $('#c-rint-unit').textContent = { DAILY: '日ごと', WEEKLY: '週ごと', MONTHLY: 'か月ごと' }[freq] || '';
    $('#c-rdays-row').hidden = freq !== 'WEEKLY';
    $('#c-rmon-row').hidden = freq !== 'MONTHLY';
    if (freq === 'WEEKLY' && !rec.days.size && !isNaN(d)) rec.days.add(d.getDay());
    sh.querySelectorAll('.rdays button').forEach((b) => b.classList.toggle('on', rec.days.has(Number(b.dataset.d))));
    if (!isNaN(d)) {
      const lastWeek = addDays(d, 7).getMonth() !== d.getMonth();
      const opts = [['day', `毎月${d.getDate()}日`], ['nth', `第${Math.ceil(d.getDate() / 7)}${WD[d.getDay()]}曜`]];
      if (lastWeek) opts.push(['last', `最終${WD[d.getDay()]}曜`]);
      if (addDays(d, 1).getMonth() !== d.getMonth()) opts.push(['end', '月末']);
      if (!opts.some((o) => o[0] === rec.mode)) rec.mode = 'day';
      $('#c-rmon').innerHTML = opts.map(([k, l]) => `<option value="${k}" ${k === rec.mode ? 'selected' : ''}>${l}</option>`).join('');
    }
    const end = $('#c-rend').value;
    $('#c-rcount').hidden = end !== 'count';
    $('#c-runtil').hidden = end !== 'until';
    const r = readRecur();
    $('#c-rsum').textContent = r ? recurText(r, d) : '';
  };
  const readRecur = () => {
    const freq = $('#c-recur') && $('#c-recur').value;
    if (!freq) return null;
    const r = { freq, interval: Math.max(Number($('#c-rint').value) || 1, 1), days: freq === 'WEEKLY' ? [...rec.days].sort((a, b) => a - b) : undefined, monthMode: freq === 'MONTHLY' ? rec.mode : undefined };
    const end = $('#c-rend').value;
    if (end === 'count' && Number($('#c-rcount').value) > 0) r.count = Number($('#c-rcount').value);
    if (end === 'until' && $('#c-runtil').value) r.until = parseYMD($('#c-runtil').value);
    return r;
  };
  if ($('#c-recur')) {
    if (v.recur && v.recur.count) { $('#c-rend').value = 'count'; $('#c-rcount').value = v.recur.count; }
    if (v.recur && v.recur.until) { $('#c-rend').value = 'until'; $('#c-runtil').value = ymd(v.recur.until); }
    ['c-recur', 'c-rint', 'c-rend', 'c-rcount', 'c-runtil', 'c-date'].forEach((id) => { $('#' + id).addEventListener('change', drawRecur); $('#' + id).addEventListener('input', drawRecur); });
    $('#c-rmon').addEventListener('change', () => { rec.mode = $('#c-rmon').value; drawRecur(); });
    sh.querySelectorAll('.rdays button').forEach((b) => b.onclick = () => {
      const d = Number(b.dataset.d);
      if (rec.days.has(d)) { if (rec.days.size > 1) rec.days.delete(d); } else rec.days.add(d);
      drawRecur();
    });
    drawRecur();
  }
  let prevDate = $('#c-date').value;
  $('#c-date').addEventListener('change', () => { // 開始日を動かしたら終わりの日も同じだけ動かす
    const a = parseYMD($('#c-date').value), o = parseYMD(prevDate), e = parseYMD($('#c-enddate').value);
    if (!isNaN(a) && !isNaN(o) && !isNaN(e)) $('#c-enddate').value = ymd(addDays(e, Math.round((a - o) / 86400000)));
    prevDate = $('#c-date').value;
    checkConflict();
  });
  $('#c-nodue').onchange = (e) => { $('#c-date').disabled = e.target.checked; };
  $('#c-allday').onchange = (e) => { $('#c-start').disabled = $('#c-end').disabled = e.target.checked; };
  const updateScheduleSummary = () => {
    const result = formScheduleRange($('#c-date').value, $('#c-enddate').value, $('#c-start').value, $('#c-end').value, $('#c-allday').checked);
    $('#c-schedule-summary').textContent = result.summary;
    $('#c-schedule-summary').classList.toggle('invalid', !result.valid);
  };
  ['c-date', 'c-enddate', 'c-start', 'c-end', 'c-allday'].forEach((id) => {
    $('#' + id).addEventListener('input', updateScheduleSummary);
    $('#' + id).addEventListener('change', updateScheduleSummary);
  });
  updateScheduleSummary();
  if ($('#c-sameday')) $('#c-sameday').onclick = () => {
    $('#c-enddate').value = $('#c-date').value;
    updateScheduleSummary(); checkConflict();
  };
  // 要約カード：下の欄の今の値から作り直す。項目を押すと、その欄を開いて移る
  const details = $('#c-details'), more = $('#c-more');
  const openDetails = (open = true) => {
    details.hidden = !open;
    more.setAttribute('aria-expanded', String(open));
    more.textContent = open ? '詳しい項目をたたむ ▴' : '詳しく編集 ▾';
  };
  more.onclick = () => openDetails(details.hidden);
  const goField = (id) => {
    openDetails(true);
    const f = $('#' + id);
    if (!f) return;
    (f.closest('.f') || f).scrollIntoView({ block: 'center' });
    if (!f.disabled && f.focus) f.focus({ preventScroll: true });
  };
  const drawCard = () => {
    const card = $('#c-card'); if (!card) return;
    const day = (d) => `${d.getMonth() + 1}/${d.getDate()}（${WD[d.getDay()]}）`;
    const rows = [];
    const d = parseYMD($('#c-date').value);
    if (kind === 'task') {
      rows.push(['c-date', '期限', $('#c-nodue').checked ? '期限なし' : isNaN(d) ? '' : day(d), !$('#c-nodue').checked && isNaN(d)]);
    } else {
      const r = formScheduleRange($('#c-date').value, $('#c-enddate').value, $('#c-start').value, $('#c-end').value, $('#c-allday').checked);
      const e = parseYMD($('#c-enddate').value);
      let when = r.summary;
      if (r.valid) {
        when = $('#c-allday').checked
          ? `${day(d)}${r.days ? `〜${day(e)}` : ''} 終日`
          : r.days ? `${day(d)} ${$('#c-start').value} 〜 ${day(e)} ${$('#c-end').value}` : `${day(d)} ${$('#c-start').value}〜${$('#c-end').value}`;
      }
      rows.push(['c-date', '日時', when, !r.valid]);
    }
    const title = $('#c-title').value.trim();
    rows.push(['c-title', '内容', title || '（未入力）', !title]);
    if (kind === 'event') {
      const cal = cals.find((c) => c.id === calId);
      if (cal) rows.push(['c-cal', 'カレンダー', cal.name, false, cal.color]);
      const loc = $('#c-loc').value.trim();
      if (loc) rows.push(['c-loc', '場所', loc]);
      const rm = $('#c-remind');
      if (rm.value === 'custom') rows.push(['c-remind', '通知', readNotificationRows().map((x) => minLabel(x.minutes)).join('・') || '未設定']);
      else if (rm.value) rows.push(['c-remind', '通知', rm.options[rm.selectedIndex].text]);
      const rr = readRecur();
      if (rr) rows.push(['c-recur', '繰り返し', recurText(rr, d)]);
    } else if (state.taskLists.length > 1 && !opt.fixedKind) {
      const l = state.taskLists.find((x) => x.id === listId);
      if (l) rows.push(['c-list', 'リスト', l.title]);
    }
    // 変更のときは、変えた項目に印を付ける
    const keys = { 'c-date': ['date', 'time'], 'c-title': ['title'], 'c-cal': ['calId'], 'c-loc': ['location'], 'c-remind': ['remind'] };
    const changed = (go) => !!opt.changed && (keys[go] || []).some((k) => opt.changed.has(k));
    const mk = { 'c-date': 'when', 'c-title': 'title', 'c-cal': 'cal', 'c-loc': 'loc', 'c-remind': 'remind' };
    card.innerHTML = rows.map(([go, label, value, bad, color]) => `<button type="button" class="c-row${bad ? ' bad' : ''}${changed(go) ? ' chg' : ''}${opt.heard && mk[go] ? ` mk-row mk-${mk[go]}` : ''}" data-go="${go}"${color ? ` style="--c:${color}"` : ''}><span class="c-l">${label}${changed(go) ? '<em>変更</em>' : ''}</span><span class="c-v">${color ? `<i class="c-dot" style="--c:${color}"></i>` : ''}${esc(value)}</span></button>`).join('');
    card.querySelectorAll('.c-row').forEach((b) => b.onclick = () => goField({ 'c-cal': 'c-calrow', 'c-list': 'c-listrow' }[b.dataset.go] || b.dataset.go));
  };
  sh.addEventListener('input', drawCard);
  sh.addEventListener('change', drawCard);
  sh.addEventListener('click', (e) => { if (e.target.closest('.cc, .kind-seg button, .rdays button, [data-remove], #c-notification-add, #c-sameday')) setTimeout(drawCard); });
  drawCard();
  $('#c-cancel').onclick = closeSheet;
  $('#c-ok').onclick = async () => {
    if (!$('#c-title').value.trim()) { toast('内容を入力してください'); goField('c-title'); return; } // 空のままでは登録しない
    let notificationOverrides;
    if (kind === 'event' && $('#c-remind').value === 'custom') {
      if ([...sh.querySelectorAll('.notification-row input')].some((input) => !input.value.trim())) { toast('通知の時間を入力してください'); goField('c-remind'); return; }
      try { notificationOverrides = validateNotifications(readNotificationRows(), notificationLimit); }
      catch (err) { toast(err.message); goField('c-remind'); return; }
    }
    const out = {
      kind,
      calId,
      title: $('#c-title').value.trim(),
      location: $('#c-loc').value.trim(),
      description: $('#c-description').value,
      date: parseYMD($('#c-date').value),
      noDue: kind === 'task' && $('#c-nodue').checked,
      allDay: $('#c-allday').checked,
      start: hmToMin($('#c-start').value || '09:00'),
      end: hmToMin($('#c-end').value || '10:00'),
      remind: $('#c-remind').value,
      notificationOverrides,
      spanDays: v.spanDays || 1,
      endDays: v.endDays || 0,
      listId,
      recur: null,
    };
    if (!out.noDue && isNaN(out.date)) { toast('日付を入れてください'); goField('c-date'); return; }
    if (kind === 'event' && !isNaN(out.date)) {
      const range = formScheduleRange($('#c-date').value, $('#c-enddate').value, $('#c-start').value, $('#c-end').value, out.allDay);
      if (!range.valid) { toast(range.summary); goField('c-date'); return; }
      const diff = range.days;
      out.spanDays = out.allDay ? diff + 1 : 1;
      out.endDays = out.allDay ? 0 : diff;
      out.recur = readRecur();
      if (out.recur) {
        if ($('#c-rend').value === 'until' && (!out.recur.until || out.recur.until < out.date)) { toast('繰り返しの終わりの日を確かめてください'); goField('c-runtil'); return; }
        if ($('#c-rend').value === 'count' && !out.recur.count) { toast('繰り返す回数を入れてください'); goField('c-rcount'); return; }
        // 選んだ曜日に当たる最初の日から始める（Googleで余分な1回が増えないように）
        if (out.recur.freq === 'WEEKLY') { while (!out.recur.days.includes(out.date.getDay())) out.date = addDays(out.date, 1); }
        if (out.recur.freq === 'WEEKDAYS') { while (out.date.getDay() === 0 || out.date.getDay() === 6) out.date = addDays(out.date, 1); }
      }
    }
    const ok = $('#c-ok');
    ok.disabled = true; ok.textContent = opt.busyLabel || '保存中…';
    try {
      await opt.onOk(out);
      closeSheet();
      if (!out.noDue) { state.anchor = out.date; state.scrollTop = null; }
      load();
    } catch (err) {
      ok.disabled = false; ok.textContent = opt.okLabel || 'OK';
      handleError(err);
    }
  };
}

// ---------- もしかして（過去の予定名・場所から候補を出す） ----------
// カレンダーから読んだ予定名と場所を、この端末にだけ保存する（ログアウトで消す）
let corpus = store.get('corpus', null);
let corpusStatus = ''; // メニューに出す読み込み状態
const CORPUS_TTL = 12 * 3600 * 1000;
function getCorpus(kind, eventsOnly) {
  if (state.demo) {
    const add = (m, t) => { if (t) m[t] = (m[t] || 0) + 1; return m; };
    const list = demoEvents();
    return kind === 'titles'
      ? ['週次スタッフ会議', '太郎代休', '太郎早出番'].reduce(add, list.reduce((m, e) => add(m, e.title), {}))
      : ['本館3階大会議室'].reduce(add, list.reduce((m, e) => add(m, e.location), {}));
  }
  // 保存分に、いま表示している予定とタスクも足す（読み込み前や失敗時でも候補が出るように）
  const m = { ...((corpus && corpus[kind]) || {}) };
  state.events.forEach((e) => { const t = kind === 'titles' ? e.title : e.location; if (t && !e.diary) m[t] = (m[t] || 0) + 1; });
  if (kind === 'titles' && !eventsOnly) state.tasks.forEach((t) => { if (t.title) m[t.title] = (m[t.title] || 0) + 1; });
  return m;
}
function noteCorpus(v) {
  if (state.demo || v.kind === 'task') return; // ここは予定の言葉だけ（タスクは一覧から候補にする）
  corpus = corpus || { at: 0, titles: {}, locs: {} };
  if (v.title) corpus.titles[v.title] = (corpus.titles[v.title] || 0) + 1;
  if (v.location) corpus.locs[v.location] = (corpus.locs[v.location] || 0) + 1;
  store.set('corpus', corpus);
}
async function refreshCorpus(force) {
  if (state.demo || !state.token) return;
  if (!force && corpus && Date.now() - corpus.at < CORPUS_TTL) return;
  const now = new Date();
  const titles = {}, locs = {};
  corpusStatus = '読み込み中…';
  try {
    for (const c of writableCals()) {
      let pageToken = '', pages = 0;
      do {
        const q = new URLSearchParams({
          timeMin: addDays(now, -365).toISOString(), timeMax: addDays(now, 90).toISOString(),
          singleEvents: 'false', maxResults: '2500', fields: 'items(summary,location,status),nextPageToken',
        });
        if (pageToken) q.set('pageToken', pageToken);
        const data = await api(`/calendars/${encodeURIComponent(c.id)}/events?${q}`);
        (data.items || []).forEach((it) => {
          if (it.status === 'cancelled') return;
          if (it.summary && !it.summary.startsWith('📝')) titles[it.summary] = (titles[it.summary] || 0) + 1;
          if (it.location) locs[it.location] = (locs[it.location] || 0) + 1;
        });
        pageToken = data.nextPageToken || '';
      } while (pageToken && ++pages < 5);
    }
    corpus = { at: Date.now(), titles, locs };
    store.set('corpus', corpus);
    corpusStatus = '';
    // 確認画面を開いたままなら候補を出し直す
    ['c-title', 'c-loc'].forEach((id) => { const x = $('#' + id); if (x) x.dispatchEvent(new Event('input')); });
  } catch (err) {
    console.warn('候補の読み込みに失敗', err); // 候補が減るだけなので作業は止めない
    corpusStatus = `読み込み失敗（${err && err.message ? err.message : '不明'}）`;
  }
}
// よく使う予定：予定の名前で多い順に6つ（2回以上使ったもの）
function quickTitles() {
  const min = state.demo ? 1 : 2;
  return Object.entries(getCorpus('titles', true))
    .filter(([t, n]) => n >= min && [...t].length <= 14)
    .sort((a, b) => b[1] - a[1]).slice(0, 6).map(([t]) => t);
}
function quickPlaces() {
  const min = state.demo ? 1 : 2;
  return Object.entries(getCorpus('locs', true))
    .filter(([t, n]) => n >= min && [...t].length <= 18)
    .sort((a, b) => b[1] - a[1]).slice(0, 5).map(([t]) => t);
}
function drawVoiceQuick() {
  const box = $('#v-quick');
  const show = voice.onText === openConfirm || voice.slot;
  const list = show ? quickTitles() : [];
  box.hidden = !list.length;
  box.innerHTML = list.map((t, i) => `<button data-i="${i}">${esc(t)}</button>`).join('');
  box.querySelectorAll('button').forEach((b) => b.onclick = () => {
    const cb = voice.onText, t = list[Number(b.dataset.i)];
    closeVoice();
    cb(t);
  });
}
function attachSuggest(input, box, kind) {
  const draw = () => {
    const list = window.KoeParse.suggest(input.value, getCorpus(kind));
    box.hidden = !list.length;
    box.innerHTML = list.length ? `<span>もしかして</span>${list.map((t, i) => `<button type="button" data-i="${i}">${esc(t)}</button>`).join('')}` : '';
    box.querySelectorAll('button').forEach((b) => b.onclick = () => { input.value = list[Number(b.dataset.i)]; draw(); });
  };
  input.addEventListener('input', draw);
  draw();
}

// ミス変換を選んで、その場で直して辞書に登録する
function openFixPanel(getKind, opt) {
  const panel = $('#c-fix-panel');
  if (!panel.hidden) { panel.hidden = true; return; }
  const fields = [{ label: '内容', input: $('#c-title') }];
  if (getKind() !== 'task') fields.push({ label: '場所', input: $('#c-loc') });
  let sel = null, typed = '';
  const draw = () => {
    const rows = fields.filter((f) => f.input.value.trim());
    if (!rows.length) { panel.innerHTML = '<p class="fix-hint">直す文字がまだありません。</p>'; return; }
    const from = sel ? fields[sel.f].input.value.slice(sel.a, sel.b + 1) : '';
    panel.innerHTML = `<p class="fix-hint">間違っている字を押してください（2文字以上は、最初と最後の字を順に押す）</p>
      ${fields.map((f, fi) => (f.input.value.trim() ? `<div class="fix-row"><span class="fl">${f.label}</span><div class="fix-chars">${[...f.input.value].map((c, i) =>
        `<button type="button" data-f="${fi}" data-i="${i}" class="${sel && sel.f === fi && i >= sel.a && i <= sel.b ? 'on' : ''}">${c === ' ' ? '&nbsp;' : esc(c)}</button>`).join('')}</div></div>` : '')).join('')}
      ${sel ? `<form class="fix-form" id="fix-form"><b>「${esc(from)}」→</b><input id="fix-to" value="${esc(typed)}" placeholder="正しい表記" autocomplete="off" enterkeyhint="done"><button>登録して直す</button></form>` : ''}`;
    panel.querySelectorAll('.fix-chars button').forEach((b) => b.onclick = () => {
      const f = Number(b.dataset.f), i = Number(b.dataset.i);
      if (!sel || sel.f !== f) sel = { f, a: i, b: i };
      else if (sel.a === sel.b && sel.a === i) sel = null; // 同じ字をもう一度押すと解除
      else if (sel.a === sel.b) sel = { f, a: Math.min(sel.a, i), b: Math.max(sel.a, i) };
      else sel = { f, a: i, b: i };
      const old = $('#fix-to'); if (old) typed = old.value;
      draw();
      const inp = $('#fix-to'); if (inp) inp.focus();
    });
    const form = $('#fix-form');
    if (form) form.onsubmit = (e) => {
      e.preventDefault();
      const to = $('#fix-to').value.trim();
      if (!to) { $('#fix-to').focus(); return; }
      const input = fields[sel.f].input, text = input.value;
      // 1文字で言葉の途中なら、前の字も含めて登録する（「佐藤隆」の「隆」など。頭以外の1文字は辞書が置き換えないため）
      const atHead = sel.a === 0 || /[\s、,，・と]/.test(text[sel.a - 1]);
      const useCtx = from.length === 1 && !atHead;
      const regFrom = useCtx ? text[sel.a - 1] + from : from;
      const regTo = useCtx ? text[sel.a - 1] + to : to;
      addDict([regFrom], regTo);
      input.value = text.slice(0, sel.a) + to + text.slice(sel.b + 1);
      // もう一方の欄にも同じ間違いがあれば直す
      fields.forEach((f) => { f.input.value = applyDictField(applyDict(f.input.value)); f.input.dispatchEvent(new Event('input')); });
      if (opt.onFixed) opt.onFixed($('#c-title').value, $('#c-loc').value);
      toast(`辞書に登録：${regFrom} → ${regTo}`);
      sel = null; typed = '';
      panel.hidden = true;
    };
  };
  panel.hidden = false;
  draw();
}

// 新しく登録する
// slot: 長押しした枠 {date, start(分)|null}。言わなかった日付・時間をここから入れる
function openConfirm(text, slot, raw) {
  text = applyDict(text);
  // 「明日の予定は？」「歯医者を削除」などの命令。枠を長押しして話した文は登録として扱う
  if (!slot && !raw) {
    const cmd = window.KoeParse.parseCommand(text, pOpts());
    if (cmd) { runCommand(cmd, text); return; }
  }
  const cals = writableCals();
  if (!cals.length) { toast(noWriteMsg()); return; }
  openConfirmDraft(text, slot, cals, draftNew(text, slot, cals));
}

// 文から登録の下書きを作る（確認画面と、話している間の読み取り表示で共通）。text は辞書を当てた後の文
function draftNew(text, slot, cals = writableCals()) {
  const p = window.KoeParse.parse(text, pOpts({ calendars: cals }));
  if (!p.calSaid && cals.some((c) => c.id === cfg('defCal', ''))) p.calId = cfg('defCal', '');
  const lastCal = state.local ? 'localCal' : 'appleCal';
  if (state.offGoogle && !p.calSaid && cals.some((c) => c.id === store.get(lastCal, ''))) p.calId = store.get(lastCal, ''); // 前回選んだカレンダー
  if (p.kind === 'task' && !p.taskWord && cfg('noTimeKind', 'task') === 'event') p.kind = 'event'; // 時刻のない文の扱い
  p.title = applyDictField(p.title); p.location = applyDictField(p.location);
  // 過去に予定として使った言葉（に近いもの）は、時刻がなくても終日の予定にする
  if (p.kind === 'task' && !p.taskWord && p.title) {
    const past = getCorpus('titles', true);
    if (past[p.title] || window.KoeParse.suggest(p.title, past, 1).length) p.kind = 'event';
  }
  if (slot) {
    if (!p.dateSaid) p.date = slot.date;
    if (p.allDay && slot.start != null) { p.allDay = false; p.start = slot.start; p.end = slot.end != null ? slot.end : slot.start + 60; p.kind = 'event'; }
  }
  return p;
}
function openConfirmDraft(text, slot, cals, p) {
  const lastCal = state.local ? 'localCal' : 'appleCal';
  // リマインダーの許可がないときは、時間のない文を終日の予定にする
  const asEvent = state.apple && !state.appleTasks && p.kind === 'task';
  openForm({
    kind: asEvent ? 'event' : p.kind, calId: p.calId, title: p.title, date: p.date || startOfDay(new Date()), noDue: p.kind === 'task' && !p.dateSaid && !slot && !asEvent,
    allDay: asEvent ? true : p.allDay, start: p.start != null ? p.start : asEvent ? 540 : p.start, end: p.end != null ? p.end : asEvent ? 600 : p.end,
    location: p.location, remind: p.remind ? String(p.remind.minutes) : cfg('defRemind', ''), remindLabel: p.remind && p.remind.label,
    notificationOverrides: p.remind?.items?.map((r) => ({ method: 'popup', minutes: r.minutes === 'prevday' ? (p.allDay || asEvent ? 900 : 1440) : r.minutes })),
    spanDays: p.spanDays, endDays: p.endDays, recur: p.recur,
    listId: (p.calSaid && state.taskLists.find((l) => { const c = cals.find((x) => x.id === p.calId); return c && (c.name.includes(l.title) || l.title.includes(c.name)); }) || {}).id,
  }, {
    heading: 'この内容で登録しますか？', heard: text, okLabel: '登録する', busyLabel: '登録中…', allowRecur: true, quick: true, fixedKind: !!state.apple && !state.appleTasks,
    onFixed: (title, location) => { p.title = title; p.location = location; }, // 直した後を基準に、案内の重複を防ぐ
    onOk: async (v) => {
      const undo = v.kind === 'task' ? await insertTask(v) : await insertEvent(v);
      if (state.offGoogle && v.kind !== 'task') store.set(lastCal, v.calId);
      noteCorpus(v);
      setInText('');
      showUndo(`${v.kind === 'task' ? 'タスクを' : ''}登録しました：${v.title}${hiddenNote(v)}`, async () => { await undo(); load(); });
      offerDict([window.KoeParse.dictDiff(p.title, v.title), v.kind === 'task' ? null : window.KoeParse.dictDiff(p.location, v.location)]);
    },
  });
}
