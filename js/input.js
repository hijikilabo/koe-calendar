// Koe：声で登録・変更、空き時間の長押し
'use strict';
// ---------- 声で登録・変更 ----------
const voice = { open: false, rec: null, heard: '', final: '', error: '', onText: null, prompt: '' };
const VOICE_ERR = {
  'not-allowed': NATIVE ? 'マイクか音声認識が許可されていません。設定アプリの「こえ。」で許可してください' : 'マイクの使用が許可されていません。ブラウザの設定で許可してください',
  'service-not-allowed': 'このブラウザでは音声認識が使えません。文字で入力してください',
  'audio-capture': 'マイクが見つかりません',
  'recognition-failed': '音声認識を続けられませんでした。もう一度録音するか、文字で入力してください',
  'network': '音声認識につながりませんでした。通信を確認してください',
};

function startVoice(onText = openConfirm, prompt = '話してください\n例：明日14時、会議、本館3階会議室、10分前に通知', preview = null) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { toast('このブラウザは声の入力に対応していません。文字で入力してください'); return; }
  voice.open = true; voice.onText = onText; voice.prompt = prompt;
  voice.preview = preview || (onText === openConfirm ? (t) => previewNew(t) : null);
  if (onText === openConfirm) voice.slot = null;
  $('#voice').hidden = false; $('#sheet-bg').hidden = false;
  drawVoiceQuick();
  listen(SR);
}

function setHeard(text) {
  const h = $('#v-heard');
  h.textContent = text || voice.prompt;
  h.classList.toggle('empty', !text);
  drawPreview(text);
}

// ---------- 話している間の読み取り表示 ----------
// 確認画面と同じ読み取りで、カレンダー・日時・内容などを並べる。言っていない項目（既定の値）は薄く出す
function drawPreview(text) {
  const box = $('#v-preview'); if (!box) return;
  let items = null;
  try { items = text && voice.preview ? voice.preview(text) : null; } catch (err) { console.warn(err); }
  box.hidden = !items || !items.length;
  box.innerHTML = (items || []).map((it) => `<span class="vp${it.dim ? ' dim' : ''}${it.kind ? ` vp-${it.kind}` : ''}">${it.label ? `<small>${esc(it.label)}</small>` : ''}${it.color ? `<i class="c-dot" style="--c:${it.color}"></i>` : ''}${esc(it.v)}</span>`).join('');
}
const vpDay = (d) => `${d.getMonth() + 1}/${d.getDate()}（${WD[d.getDay()]}）`;
const vpTime = (m) => (m >= 1440 ? `翌${minToHM(m - 1440)}` : minToHM(m));
function previewNew(text, slot) {
  const cals = writableCals(); if (!cals.length) return null;
  const t = applyDict(text);
  if (!slot && window.KoeParse.parseCommand(t, pOpts())) return null; // 「明日の予定は？」などの操作
  const p = draftNew(t, slot, cals);
  const out = [];
  const task = p.kind === 'task' && !(state.apple && !state.appleTasks);
  out.push({ v: task ? 'タスク' : '予定', kind: task ? 'task' : 'ev' });
  const dateSaid = p.dateSaid || !!slot;
  if (task) out.push({ label: '期限', v: dateSaid ? vpDay(p.date) : 'なし', dim: !dateSaid });
  else if (p.allDay) out.push({ v: `${vpDay(p.date)}${p.spanDays > 1 ? `〜${vpDay(addDays(p.date, p.spanDays - 1))}` : ''} 終日`, dim: !dateSaid });
  else out.push({ v: `${vpDay(p.date)} ${vpTime(p.start)}〜${vpTime(p.end + (p.endDays || 0) * 1440)}`, dim: !dateSaid && p.start == null });
  if (p.title) out.push({ label: '内容', v: p.title });
  if (!task) {
    const cal = cals.find((c) => c.id === p.calId);
    if (cal) out.push({ v: cal.name, color: cal.color, dim: !p.calSaid });
    if (p.location) out.push({ label: '場所', v: p.location });
    if (p.remind) out.push({ label: '通知', v: p.remind.label });
    if (p.recur) out.push({ label: '繰り返し', v: recurText(p.recur, p.date) });
  }
  return out;
}
// 予定の変更：言った項目だけを出す
function previewChange(text) {
  const c = window.KoeParse.parseChange(applyDict(text), pOpts({ calendars: writableCals() }));
  const out = [];
  if (c.date) out.push({ label: '日付', v: vpDay(c.date) });
  if (c.allDay === true) out.push({ label: '時刻', v: '終日' });
  if (c.start != null) out.push({ label: '時刻', v: c.end != null ? `${vpTime(c.start)}〜${vpTime(c.end)}` : `${vpTime(c.start)}から` });
  else if (c.end != null) out.push({ label: '終わり', v: vpTime(c.end) });
  if (c.title !== undefined) out.push({ label: '内容', v: c.title || '（なし）' });
  if (c.location !== undefined) out.push({ label: '場所', v: c.location || '（なし）' });
  if (c.calId) { const cal = state.calendars.find((x) => x.id === c.calId); if (cal) out.push({ v: cal.name, color: cal.color }); }
  if (c.remind) out.push({ label: '通知', v: c.remind.label });
  return out.length ? [{ v: '変更', kind: 'ev' }, ...out] : null;
}

function listen(SR = window.SpeechRecognition || window.webkitSpeechRecognition) {
  voice.heard = voice.final = voice.error = '';
  setHeard('');
  const pause = [3000, 5000, 8000, 0].includes(Number(cfg('speechPause', 3000))) ? Number(cfg('speechPause', 3000)) : 3000;
  $('#v-hint').textContent = pause ? `聞き取り中…話し終えて約${pause / 1000}秒待つと確認画面へ` : '聞き取り中…話し終えたら停止ボタンを押してください';
  $('#voice').classList.add('on');
  const rec = new SR();
  rec.lang = 'ja-JP';
  rec.interimResults = true;
  rec.continuous = true; // Web版では発話の間で止めず、選択した待ち時間で停止する
  rec.maxAlternatives = 1;
  const stopLater = () => {
    clearTimeout(voice.silence);
    if (pause) voice.silence = setTimeout(() => { if (voice.rec === rec) rec.stop(); }, pause);
  };
  rec.onactivity = ({ speaking }) => {
    if (voice.rec !== rec) return;
    if (speaking && voice.heard) stopLater();
  };
  rec.onresult = (e) => {
    if (voice.rec !== rec) return;
    // iPhoneは結果を累積して返すことがあるので、同じ内容を二重に足さない
    const join = (acc, t) => (t.startsWith(acc) ? t : acc.startsWith(t) ? acc : acc + t);
    let fin = '', all = '';
    for (let i = 0; i < e.results.length; i++) {
      const r = e.results[i], t = r[0].transcript;
      all = join(all, t);
      if (r.isFinal) fin = join(fin, t);
    }
    voice.final = fin; voice.heard = all;
    setHeard(all);
    stopLater();
  };
  rec.onerror = (e) => { if (voice.rec === rec) voice.error = e.error; };
  rec.onend = () => {
    if (voice.rec !== rec) return;
    clearTimeout(voice.silence);
    $('#voice').classList.remove('on');
    voice.rec = null;
    if (!voice.open) return;
    const text = (voice.heard || voice.final).trim();
    if (text && !VOICE_ERR[voice.error]) { const cb = voice.onText; closeVoice(); cb(text); return; }
    $('#v-hint').textContent = VOICE_ERR[voice.error] || '聞き取れませんでした。マイクを押してもう一度話してください';
  };
  voice.rec = rec;
  try { rec.start(); } catch (err) { console.error(err); rec.onend(); }
}

function closeVoice() {
  voice.open = false;
  clearTimeout(voice.silence);
  voice.slot = null;
  if (voice.rec) { try { voice.rec.abort(); } catch {} voice.rec = null; }
  $('#voice').hidden = true;
  if ($('#sheet').hidden) $('#sheet-bg').hidden = true;
  document.querySelectorAll('.slot-mark').forEach((m) => m.remove());
}

// ---------- 空き時間の長押しで登録 ----------
let pendingSlot = null; // 長押し後に「文字で入力する」を選んだときの枠
function slotLabel(slot) { return slot.start != null ? `${md(slot.date)} ${minToHM(slot.start)}` : `${md(slot.date)}`; }

function startSlot(slot, markParent, markTop) {
  if (!writableCals().length) { toast(noWriteMsg()); return; }
  if (navigator.vibrate) navigator.vibrate(15);
  document.querySelectorAll('.slot-mark').forEach((m) => m.remove());
  if (markParent) {
    const mk = el('div', 'slot-mark');
    if (markTop != null) mk.style.top = `${markTop}px`;
    mk.textContent = slotLabel(slot);
    markParent.appendChild(mk);
  }
  voice.slot = slot;
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { useTextForSlot(slot); return; }
  startVoice((t) => openConfirm(t, slot), `${slotLabel(slot)} の予定を話してください\n例：会議、本館3階会議室、10分前に通知`, (t) => previewNew(t, slot));
}

function useTextForSlot(slot) {
  pendingSlot = slot;
  $('#intext').placeholder = `${slotLabel(slot)} に登録…（内容を打つ）`;
  $('#intext').focus();
}
function clearSlot() {
  pendingSlot = null;
  $('#intext').placeholder = '打って登録（例：明日14時 会議）';
}

// 長押しを検出。指が動いたら（スクロール）取り消す
function attachLongPress(target, onFire, touchOnly) {
  let timer = null, sx = 0, sy = 0;
  const cancel = () => { clearTimeout(timer); timer = null; };
  target.addEventListener('pointerdown', (e) => {
    if (e.button > 0 || e.target.closest('.ev, .chip, .m-ev')) return;
    if (touchOnly && e.pointerType === 'mouse') return; // マウスはなぞる操作を使う
    sx = e.clientX; sy = e.clientY;
    const pt = { x: e.clientX, y: e.clientY };
    cancel();
    timer = setTimeout(() => { timer = null; target.dataset.fired = '1'; onFire(pt); }, 500);
  });
  target.addEventListener('pointermove', (e) => { if (timer && Math.hypot(e.clientX - sx, e.clientY - sy) > 10) cancel(); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((t) => target.addEventListener(t, cancel));
  target.addEventListener('contextmenu', (e) => e.preventDefault());
  // 長押し直後のクリック（月表示の日付タップなど）を打ち消す
  target.addEventListener('click', (e) => { if (target.dataset.fired) { delete target.dataset.fired; e.stopImmediatePropagation(); e.preventDefault(); } }, true);
}
