'use strict';
/* =====================================================================
   main.js – свързва всичко: бутони, клавиатура, „Започни“, прерисуване,
   индикатор на нивото, диагностика към сървъра, стартиране.
   ===================================================================== */

function renderAll() {
  if (!show) return;
  renderTop(); renderOut(); renderReady(); renderUndo(); renderCueList(); renderLive(); renderTimeline(); renderInspector(); renderTourBtn();
  sendPrompter();                                  // СЛЕДВА може да е сменена – суфльорът показва следващата реплика оттам
}

/* ---------- диагностика: всеки прозорец праща състоянието си на сървъра (/api/status) ---------- */
let lastPeak = 0;
const CLIENT_ID = Math.random().toString(36).slice(2, 7);
function statusReport() {
  return {
    id: CLIENT_ID, project: PROJECT, ua: navigator.userAgent, at: new Date().toLocaleTimeString(LOCALE), mode,
    ctx: ctx ? ctx.state : tx('none (“Start” was not pressed)'), sampleRate: ctx?.sampleRate, sinkId: ctx ? (ctx.sinkId ?? tx('(not supported)')) : null,
    out: outState, levels: { master: prefs.master, layers: Object.fromEntries(show.layers.filter(l => l.kind === 'audio').map(l => [l.name, layerVol(l)])), off: show.layers.filter(l => !layerOn(l)).map(l => l.name), duck: +(duckNode?.gain.value ?? 1).toFixed(2) },
    cue: live.cue + 1, standby: standbyIdx() + 1, view: sel.cue + 1, transport: transportState(), dragEnd, peakDb: lastPeak > 0 ? +(20 * Math.log10(lastPeak)).toFixed(1) : null,
    playing: [...playing].map(p => ({ kind: p.kind, layer: layerById(p.layer)?.name, file: p.file, t: +p.el.currentTime.toFixed(1), paused: p.el.paused, ready: p.el.readyState, err: p.el.error ? p.el.error.code : null, gain: +p.g.gain.value.toFixed(3) })),
    errors: errLog.slice(-8),
  };
}
function reportStatus() { if (show) fetch('/api/status', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(statusReport()) }).catch(() => {}); }

/* ---------- индикатор на нивото + опресняване на часовниците ---------- */
function drawMeter() {
  const c = $('#meter'), g = c.getContext('2d');
  g.clearRect(0, 0, c.width, c.height);
  g.fillStyle = '#262a31'; g.fillRect(0, 2, c.width, c.height - 4);
  if (analyser) {
    const buf = new Float32Array(analyser.fftSize); analyser.getFloatTimeDomainData(buf);
    let pk = 0; for (const v of buf) pk = Math.max(pk, Math.abs(v));
    lastPeak = pk;
    const db = 20 * Math.log10(pk || 1e-6), x = clamp((db + 48) / 48, 0, 1) * c.width;
    g.fillStyle = db > -3 ? '#e5534b' : db > -12 ? '#d29922' : '#57ab5a'; g.fillRect(0, 2, x, c.height - 4);
  }
}
function loop() { if (show) { tickLive(); tickPlayhead(); drawMeter(); } requestAnimationFrame(loop); }

/* ---------- „Започни“ (браузърът пуска звук само след натискане) ---------- */
async function startEngine() {
  if (!ctx) initAudio();
  if (!TEST) await ctx.resume();
  const o = $('#startOverlay'); if (o) o.remove();
  keepAwake();
  renderAll();
}
/* Екранът не заспива, докато пултът е отворен (само в този раздел; нищо не се мени по компютъра) */
let wakeLock = null;
async function keepAwake() {
  if (TEST || !navigator.wakeLock || document.visibilityState !== 'visible') return;
  try { wakeLock = await navigator.wakeLock.request('screen'); } catch {}
}
/* „Продължи от стъпка N“ на стартовия екран (след ⌘R или затворен прозорец по време на сценката) */
/* ---------- стар сървър (програмата е обновена, а сървърът върви стария код) ----------
   GET /api/version → { fresh, folder, start, stop }; съвсем стар сървър няма този адрес. Казва се в екрана „Започни“
   и в „Преди началото“: какво да направиш, пътя до папката на програмата и „Покажи папката“. */
let serverInfo = null;
/* Папката на програмата (там са „Старт сценка“ и „Спри сценка“): сървърът я казва (/api/version); пултът я помни,
   за да я покаже и когато сървърът е толкова стар, че не я знае. */
const FOLDER_KEY = 'scenka.programFolder';
const knownFolder = () => { try { return localStorage.getItem(FOLDER_KEY) || ''; } catch { return ''; } };
function rememberFolder(f) { if (f) try { localStorage.setItem(FOLDER_KEY, f); } catch {} }
const revealApp = () => srv('/api/reveal-app').catch(e => toast(tx('The folder did not open – ') + e.message, true));
async function checkServer() {
  let v = null;
  try { v = await srv('/api/version', null, 'GET'); } catch {}
  if (v && v.folder) rememberFolder(v.folder);
  const old = !v || v.fresh === false || !prefsOk;
  serverInfo = { old, folder: (v && v.folder) || knownFolder(), start: (v && v.start) || tx('Start.command'), stop: (v && v.stop) || tx('Stop.command'), reveal: !!v };
  renderServerNote();
  if (show && live.cue < 0) renderLive();
}
function serverHelp() {
  const I = serverInfo || {}, nm = f => tx('“') + f.replace(/\.command$/, '') + tx('”');
  return h('div', { class: 'srv-help' },
    h('p', null, h('b', null, tx('The console’s server is an older version.')), tx(' The program has been updated, but the server still runs the old code.')),
    h('p', null, tx('1. Close this window and open the console from its icon on the desktop – the server restarts by itself if nothing is playing.')),
    h('p', null, tx('2. If that does not help: in the program’s folder double-click ') + nm(I.stop || tx('Stop.command','name')) + tx(', then ') + nm(I.start || tx('Start.command','name')) + '.'),
    h('div', { class: 'srv-path' }, I.folder || tx('The program’s folder is the one that holds “Start” and “Stop”.')),
    I.reveal ? h('button', { class: 'sm', onclick: revealApp }, tx('Show the folder')) : hintLine(tx('There is no button for the folder, because the server is very old. In Finder press ⌘⇧G and paste the path.')),
    h('p', { class: 'dim' }, tx('The path and the button are always in Settings → Program → “Program folder”.')));
}
function renderServerNote() {
  const box = $('#startOverlay .start-box'); if (!box) return;
  box.querySelector('.srv-note')?.remove();
  if (serverInfo && serverInfo.old) box.append(h('div', { class: 'srv-note' }, serverHelp()));
}
function offerResume() {
  const box = $('#startOverlay .start-box'); if (!box || box.querySelector('.resume')) return;
  const i = readResume(); if (i == null) return;
  const b = h('button', { class: 'resume', title: tx('This cue becomes NEXT. Nothing starts by itself – press GO after that.') },
    tx('Continue from cue ') + cueNum(i) + ' – ' + show.cues[i].name);
  b.addEventListener('click', async () => { await startEngine(); selectCue(i, { standby: true }); toast(tx('NEXT is cue ') + cueNum(i) + tx('. Press GO when you are ready.')); });
  $('#btnStart').after(b);
}
/* Двойно натискане за опасни неща в Шоу (Home – към началото, изключване на стената): първото само пита */
const armed = {};
function armedTwice(k, msg, ms = 2500) {
  const now = performance.now();
  if (armed[k] && now - armed[k] < ms) { armed[k] = 0; return true; }
  armed[k] = now; toast(msg, true); return false;
}

/* ---------- бутони и клавиатура ---------- */
/* Бутоните „Добави“: what = вид слой (audio, screen, text), 'fade' (Спри: в аудио слой – звукът, в избран екран – „Изчисти“) или id на слой.
   Слага елемента в избрания слой, ако е от този вид, иначе в първия такъв; след последния елемент в реда. */
function addItemFromBar(what) {
  const cue = curCue(); if (!cue) return toast(tx('Add a cue first'), true);
  let L = layerById(what), type;
  if (L) type = LAYER_KINDS[L.kind].types[0];
  else {
    const cur = layerById(sel.layer) || layerOf(cue.items.find(i => i.id === sel.item));
    const kind = what !== 'fade' ? what : cur && cur.kind === 'screen' ? 'screen' : 'audio';
    if (!LAYER_KINDS[kind]) return;
    type = kind === 'audio' && what === 'fade' ? 'fade' : LAYER_KINDS[kind].types[0];
    L = cur && cur.kind === kind ? cur : layersOf(kind)[0];
    if (!L) L = addLayer(kind);
  }
  const same = cue.items.filter(i => i.layer === L.id);
  const t = same.length ? Math.max(...same.map(i => i.start + (i.type === 'audio' && i.loop ? 0 : (itemDur(i) || 0)))) + (same.some(i => i.type === 'audio' && i.loop) ? 5 : 0.5) : 0;
  const it = newItem(type, Math.round(t * 2) / 2, L.id);
  if (what === 'fade' && type === 'pp') it.action = 'clearMedia';
  edit(() => cue.items.push(it), { render: false }); sel.item = it.id; renderAll();
}
const prompterQuery = () => { const l = new URLSearchParams(location.search).get('lang'), q = [TEST ? 'test' : '', l ? 'lang=' + encodeURIComponent(l) : ''].filter(Boolean).join('&'); return q ? '?' + q : ''; };
function openPrompter() { window.open('/prompter.html' + prompterQuery(), TEST ? 'scenka-prompter-test' : 'scenka-prompter', 'width=1280,height=720'); setTimeout(() => sendPrompter(true), 800); }
function togglePP() {
  if (ownOut() && show.settings.pp.enabled && ppOnline === false) return openWall();      // червеното „затворен“ го отваря
  if ((!editing() || isRunning()) && show.settings.pp.enabled && !armedTwice('pp', tx('Press again to STOP the commands to the wall.'))) return;
  show.settings.pp.enabled = !show.settings.pp.enabled;      // управление на живо – без отмяна
  scheduleSave(); renderAll(); if (show.settings.pp.enabled) ppPoll();
  if (ownOut() && show.settings.pp.enabled && !ppOnline) openWall();
  toast((ownOut() ? tx('The pictures are ') : tx('The commands to ProPresenter are ')) + (show.settings.pp.enabled ? tx('ON','commands') : tx('off','commands')), false);
}
function onKey(e) {
  if (tourOpen()) return tourKeyDown(e);            // обиколка: клавишите са само за нея – без GO/СТОП по погрешка
  const tag = (e.target.tagName || '').toLowerCase();
  const typing = tag === 'input' && !['range', 'checkbox'].includes(e.target.type) || tag === 'textarea' || tag === 'select';
  const cmd = e.metaKey || e.ctrlKey;
  if (cmd && e.code === 'KeyE') { e.preventDefault(); setMode(editing() ? 'show' : 'edit'); return; }
  if (cmd && e.code === 'KeyZ' && !typing) {
    e.preventDefault();
    e.shiftKey ? redo() : undo(); return;
  }
  if (e.key === 'Escape') {
    if ($('#ctx')) { closeCtx(); return; }
    if (modalOpen()) { closeModal(); return; }
    if (typing) e.target.blur();
    if (e.repeat && transportState() === 'stopped') return;   // задържан Esc не връща назад – само отделните натискания
    stopPressed(); return;
  }
  if (typing || cmd) return;
  if (modalOpen()) {
    const goKey = (e.key === 'Enter' || e.code === 'Space') && !typing && !(e.target.closest && e.target.closest('button, a'));
    if (!goKey) return;
    if (editing() || !isRunning()) { toast(tx('Close the window first (Esc) – then GO.'), true); return; }
    closeModal();                                   // Шоу, сценката върви: прозорецът не бива да „изяжда“ GO
  }
  if (e.key === 'Enter' || e.code === 'NumpadEnter') { e.preventDefault(); if (!e.repeat) goNext(); return; }   // GO; задържан не пуска пак
  if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) togglePause(); return; }                        // пауза / продължи
  if (e.key === 'Home') {
    e.preventDefault();
    if (transportState() === 'running') toast(tx('Stop first (Esc), then “Home”.'), true);
    else if (editing() || live.cue < 0 || armedTwice('home', tx('Home once more – to the start of the play.'))) rewindShow();
    return;
  }
  if (e.code === 'KeyB') { if (live.activeLine) playBackup(live.activeLine); else toast(tx('There is no line right now'), true); return; }
  const step = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -1, ArrowRight: 1 }[e.key];
  const nudge = (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && editing() && sel.item && findItem(sel.item);
  if (step && !nudge) { e.preventDefault(); selectCue(standbyIdx() + step, { standby: true }); return; }   // ↑ ↓ ← → – сменят СЛЕДВА (и я показват); ← → в Редакция с избран блок – местят блока
  if (!editing()) return;
  if ((e.key === 'Delete' || e.key === 'Backspace') && sel.item) { const c = curCue(), it = c.items.find(i => i.id === sel.item); if (it) deleteItem(c, it); return; }
  if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && sel.item) {
    const it = findItem(sel.item); if (!it) return; e.preventDefault();
    const d = (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 0.01 : snapStep());     // едно деление на мрежата (по мащаба); Shift – 0,01 сек
    edit(() => { it.start = Math.max(0, Math.round((it.start + d) * 100) / 100); });
  }
}
/* Делител между средата и тайм-лайна: влачи се; помни се отделно за Шоу и Редакция */
const SPLIT_KEY = () => 'scenka.bottomH.' + mode;
const FOLD_KEY = () => 'scenka.tlFold.' + (mode === 'show' ? 'show2' : mode);   // скрит тайм-лайн (само лентата му) – отделно за всеки режим (Шоу: нов ключ от 20.12)
const tlFolded = () => { const v = localStorage.getItem(FOLD_KEY()); return v == null ? mode === 'show' : v === '1'; };   // Шоу – скрит, докато не го отвориш
const TL_BAR_H = 31;
const splitMax = () => Math.max(150, innerHeight - 48 - 300);          // средата пази поне 300 px
function applySplit() {
  const fold = tlFolded();
  document.body.classList.toggle('tl-fold', fold);
  const fb = $('#btnTlFold'); if (fb) { fb.textContent = fold ? tx('▴ Timeline') : '▾'; fb.classList.toggle('on', fold); }
  if (fold) { document.body.style.setProperty('--bottomH', TL_BAR_H + 'px'); return; }
  const def = editing() ? clamp(innerHeight * 0.34, 200, 340) : clamp(innerHeight * 0.28, 160, 250);
  const v = +localStorage.getItem(SPLIT_KEY()) || def;
  document.body.style.setProperty('--bottomH', Math.round(clamp(v, 120, splitMax())) + 'px');
}
function wireSplit() {
  const sp = $('#split');
  sp.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    e.preventDefault();
    const y0 = e.clientY, h0 = $('#tlWrap').getBoundingClientRect().height;
    document.body.classList.add('splitting');
    const mv = ev => {
      const v = Math.round(clamp(h0 - (ev.clientY - y0), 120, splitMax()));
      document.body.style.setProperty('--bottomH', v + 'px'); localStorage.setItem(SPLIT_KEY(), v);
    };
    const up = () => { document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up); document.body.classList.remove('splitting'); };
    document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up);
  });
  sp.addEventListener('dblclick', () => { localStorage.removeItem(SPLIT_KEY()); applySplit(); });
  window.addEventListener('resize', applySplit);
  applySplit();
}
/* Страничните ленти (вляво стъпките; вдясно „Екрани“ и под тях Свойства, а в Шоу – „Звучи сега“): влачи се ширината, стрелката ги свива. Помни се на този компютър, отделно за Шоу и Редакция.
   Средата пази поне MID_MIN. По време на обиколка свитата лента се отваря (sideFolded гледа tour) и после пак се свива. */
const SIDES = { L: { v: '--listW', min: 220, name: tx('the cues') }, R: { v: '--inspW', min: 280, name: tx('Properties') } };
const MID_MIN = 620;
const sideKey = (k, s) => 'scenka.' + k + s + '.' + mode;             // sideW… – ширината, sideFold… – свита
const sideFolded = s => !tour && localStorage.getItem(sideKey('sideFold', s)) === '1';
const sideShowR = s => s === 'R' && !editing();                        // в Шоу дясната лента расте с прозореца
const sideW = s => sideFolded(s) ? 0 : +localStorage.getItem(sideKey('sideW', s)) || (sideShowR(s) ? Math.round(clamp(innerWidth * .27, 300, 620)) : parseFloat(getComputedStyle(document.documentElement).getPropertyValue(SIDES[s].v)));
const sideClamp = (s, v) => Math.round(clamp(v, SIDES[s].min, Math.max(SIDES[s].min, innerWidth - sideW(s === 'L' ? 'R' : 'L') - MID_MIN)));
function applySides() {
  for (const s of ['L', 'R']) {
    const fold = sideFolded(s), w = +localStorage.getItem(sideKey('sideW', s)), b = $('#split' + s + ' .vfold');
    document.body.classList.toggle('fold-' + s, fold);
    if (fold || w || sideShowR(s)) document.body.style.setProperty(SIDES[s].v, (fold ? 0 : sideClamp(s, w || sideW(s))) + 'px'); else document.body.style.removeProperty(SIDES[s].v);
    b.textContent = (s === 'L') === fold ? '▸' : '◂';
    b.title = (fold ? tx('Show ') : tx('Hide ')) + (sideShowR(s) ? tx('the screens') : SIDES[s].name) + tx(' (remembered for each mode)');
  }
  const col = $('#soundCol'), home = editing() || sideFolded('R') ? $('.now-cols') : $('#side');
  if (col.parentElement !== home) home.append(col);                      // „Звучи сега“: под екраните в Шоу, иначе до репликите
  renderScreens();
}
function sidesChanged(s) {
  applySides();
  if (s === 'L') { lastListKey = ''; lastListCue = -2; renderCueList(); }                  // отворен пак – списъкът застава на текущата стъпка
  if (s === 'R') scrPoll();
  renderTimeline();
}
function wireSides() {
  for (const s of ['L', 'R']) {
    const sp = $('#split' + s);
    sp.addEventListener('pointerdown', e => {
      if (e.button !== 0 || sideFolded(s) || e.target.closest('.vfold')) return;
      e.preventDefault();
      const x0 = e.clientX, w0 = sideW(s), dir = s === 'L' ? 1 : -1; let moved = false;
      sp.classList.add('on'); document.body.classList.add('side-drag');
      const mv = ev => { if (!moved && Math.abs(ev.clientX - x0) < 3) return; moved = true; localStorage.setItem(sideKey('sideW', s), sideClamp(s, w0 + dir * (ev.clientX - x0))); applySides(); };
      const up = () => { document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up); sp.classList.remove('on'); document.body.classList.remove('side-drag'); if (moved) renderTimeline(); };
      document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up);
    });
    sp.addEventListener('dblclick', e => { if (e.target.closest('.vfold')) return; localStorage.removeItem(sideKey('sideW', s)); sidesChanged(s); });
    $('.vfold', sp).addEventListener('click', () => { localStorage.setItem(sideKey('sideFold', s), sideFolded(s) ? '0' : '1'); $('.vfold', sp).blur(); sidesChanged(s); });
  }
  const ss = $('#splitS'), corner = e => e.target.tagName === 'I';
  ss.addEventListener('pointerdown', e => scrSize(e, corner(e)));
  ss.addEventListener('dblclick', e => { localStorage.removeItem(SCR_H()); if (corner(e)) localStorage.removeItem(sideKey('sideW', 'R')); sidesChanged('R'); });
  window.addEventListener('resize', applySides);
  applySides();
}
function wire() {
  wireSplit(); wireSides();
  $('#btnStart').addEventListener('click', startEngine);
  $('#btnStartTour').addEventListener('click', async () => { await startEngine(); startTour('intro'); });
  $('#btnTour').addEventListener('click', tourMenu);
  $('#btnGo').addEventListener('click', goNext);
  $('#btnStop').addEventListener('click', stopPressed);
  $('#btnPause').addEventListener('click', togglePause);
  $('#btnAddCue').addEventListener('click', addCue);
  $('#btnUndo').addEventListener('click', undo);
  $('#btnRedo').addEventListener('click', redo);
  $('#btnPrompter').addEventListener('click', openPrompter);
  $('#btnWall').addEventListener('click', openWall);
  $('#btnMedia').addEventListener('click', openMedia);
  $('#btnProjects').addEventListener('click', openProjects);
  $('#btnStartProjects').addEventListener('click', openProjects);
  $('#showTitle').addEventListener('click', openProjects);
  $('#btnSettings').addEventListener('click', openSettings);
  $('#btnHelp').addEventListener('click', openHelp);
  $('#readyPill').addEventListener('click', openReady);
  $('#outPill').addEventListener('click', () => openSettings('program'));
  $('#ppPill').addEventListener('click', togglePP);
  $('#modalClose').addEventListener('click', closeModal);
  $('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });
  $$('#modeSeg button').forEach(b => b.addEventListener('click', () => setMode(b.dataset.mode)));
  $('#lvMaster').addEventListener('input', e => { prefs.master = +e.target.value; applyLevels(); });
  $('#lvMaster').addEventListener('change', () => savePrefs());      // Общо – за всички проекти
  wheelRange($('#lvMaster'), 0.02);
  $('#strip').addEventListener('click', e => {                       // лентата в СЕГА: на пауза клик мести мястото (в Шоу тайм-лайнът е скрит)
    const c = show && show.cues[live.cue], r = $('#strip').getBoundingClientRect();
    if (c && live.pausedAt) seekTo(live.cue, (e.clientX - r.left) / r.width * Math.max(5, cueSpan(c)));
  });
  $$('[data-add]').forEach(b => b.addEventListener('click', () => addItemFromBar(b.dataset.add)));
  $('#btnAddLayer').addEventListener('click', e => { const r = e.currentTarget.getBoundingClientRect(); openCtx(r.left, r.bottom + 4, KIND_ORDER.map(k => ({ label: LAYER_KINDS[k].glyph + tx('  New layer: ') + LAYER_KINDS[k].long, act: () => addLayer(k) }))); });
  $('#zoom').addEventListener('input', e => zoomSlider(+e.target.value));
  $('#tlScroll').addEventListener('wheel', onTlWheel, { passive: false });
  $('#timeline').addEventListener('pointerdown', onTlDown, true); $('#timeline').addEventListener('pointermove', onTlHover);      // зелената линия – преди блоковете
  window.addEventListener('resize', () => { if (show) renderTimeline(); });      // преди сценарият да е зареден няма какво да се рисува
  document.addEventListener('keydown', onKey);
  // бутон, натиснат с мишката, не задържа фокуса → интервалът не го натиска втори път
  // плъзгач, пипнат с мишката, също пуска фокуса → стрелките и End не местят силата на звука по погрешка
  document.addEventListener('mouseup', () => { const a = document.activeElement; if (a && (a.tagName === 'BUTTON' || (a.tagName === 'INPUT' && a.type === 'range'))) a.blur(); });
  // клавишите отиват в друг прозорец → ивица над GO (в Шоу)
  window.addEventListener('blur', () => document.body.classList.add('nofocus'));
  window.addEventListener('focus', () => document.body.classList.remove('nofocus'));
  $('#focusWarn').addEventListener('click', () => { window.focus(); document.body.classList.remove('nofocus'); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && ctx) keepAwake(); });
  $('#btnTlFold').addEventListener('click', () => { localStorage.setItem(FOLD_KEY(), tlFolded() ? '0' : '1'); applySplit(); renderTimeline(); });
  document.addEventListener('pointerdown', e => { if (!e.target.closest('#ctx')) closeCtx(); }, true);
  if (!TEST) window.addEventListener('beforeunload', e => { if (playing.size || live.cue >= 0) { e.preventDefault(); e.returnValue = ''; } });
}

/* Пробен адрес: жълт знак „ПРОБА“ горе вляво (връзка към истинския пулт) и ред на екрана „Започни“ */
function markTestMode() {
  if (!TEST) return;
  document.body.classList.add('test-mode');
  const tip = tx('Test address: no sound, no wall, nothing is saved · click – the real console');
  if (!$('#testTag')) $('#top').prepend(h('a', { id: 'testTag', href: normalUrl(), title: tip }, tx('TEST')));
  const box = $('#startOverlay .start-box');
  if (box && !box.querySelector('.test-note')) box.insertBefore(h('p', { class: 'test-note' }, tx('TEST ADDRESS – no sound and no wall. '), h('a', { href: normalUrl() }, tx('Open the real console'))), $('#btnStart'));
}
/* Снимки на екраните (tools/screens.sh): всяко име подрежда пулта за една снимка. Само на пробния адрес. */
const SHOTS = {
  start: null,
  show: () => { setMode('show'); selectCue(shotCue(3)); },
  'show-run': async () => { setMode('show'); go(shotCue(3), 0); await sleepMs(2500); },
  edit: () => { setMode('edit'); selectCue(shotCue(2)); },
  'edit-item': () => shotItem(i => i.type === 'audio' && !isCarry(layerOf(i))),
  'edit-music': () => shotItem(i => i.type === 'audio' && isCarry(layerOf(i))),
  'edit-picture': () => shotItem(i => i.type === 'pp'),
  'edit-line': () => shotItem(i => i.type === 'line'),
  'edit-action': () => { setMode('edit'); shotActions(shotCue(3)); renderAll(); },
  'show-action': async () => { setMode('show'); shotActions(shotCue(3)); go(shotCue(3), 0); await sleepMs(2500); },
  layer: () => { setMode('edit'); selectCue(shotCue(2)); selectLayer(show.layers[0].id); renderInspector(); },
  'layer-screen': () => { setMode('edit'); shotVideo(); selectCue(shotCue(2)); show.settings.layerOff[layersOf('text')[0].id] = true; renderAll(); selectLayer(layersOf('screen')[0].id); },
  'sounds': async () => { setMode('show'); go(shotCue(1), 0); await sleepMs(4500); },
  'sounds-edit': async () => { setMode('edit'); go(shotCue(1), 0); await sleepMs(4500); },
  'video-sound': async () => { setMode('edit'); shotVideo(); const i = shotCue(1), v = wallItems(show.cues[i - 1])[0]; Object.assign(v, { sndOn: true, sndOf: v.target, snd: 'Видеа/Opening.m4a', lvl: 0.4 }); selectCue(i - 1); sel.item = v.id; renderAll(); },
  'video-sound-pp': () => { setMode('edit'); shotVideo(); shotItem(i => ppLoops(i)); vidSnd[findItem(sel.item).targetName] = true; renderInspector(); },
  'video-sound-help': () => vidSndHelp(),
  'sides': () => { setMode('edit'); shotItem(i => i.type === 'audio' && !isCarry(layerOf(i))); localStorage.setItem(sideKey('sideW', 'L'), 420); localStorage.setItem(sideKey('sideW', 'R'), 300); applySides(); renderTimeline(); },
  'sides-min': () => { setMode('edit'); shotItem(i => i.type === 'pp'); localStorage.setItem(sideKey('sideW', 'L'), 220); localStorage.setItem(sideKey('sideW', 'R'), 280); applySides(); renderTimeline(); },
  'sides-folded': () => { setMode('edit'); selectCue(shotCue(2)); for (const s of ['L', 'R']) localStorage.setItem(sideKey('sideFold', s), '1'); applySides(); renderTimeline(); },
  'sides-show': async () => { setMode('show'); localStorage.setItem(sideKey('sideFold', 'L'), '1'); applySides(); go(shotCue(2), 0); await sleepMs(2500); },
  'video-sound-row': () => { setMode('edit'); shotVideo(); const i = shotCue(1), v = wallItems(show.cues[i - 1])[0]; vidSnd[v.targetName] = true; selectCue(i - 1); },
  'video-sound-none': () => { setMode('edit'); shotVideo(); shotItem(i => ppLoops(i)); const v = findItem(sel.item); vidSnd[v.targetName] = true; setVidSnd(v, 'none'); },
  'moved': async () => { setMode('edit'); const i = shotCue(1), a = show.cues[i].items.find(x => x.type === 'audio' && !isCarry(layerOf(x))); if (a) a.mute = true; go(i, 0); await sleepMs(2500); pauseShow(); seekTo(i, 12); },
  'edit-video': () => { setMode('edit'); shotVideo(); shotItem(i => ppLoops(i)); },
  replace: async () => { setMode('edit'); shotVideo(); await openReplace(); },
  'video-at': () => { setMode('edit'); shotVideo(); const i = shotCue(1), v = wallItems(show.cues[i - 1])[0]; show.cues[i].items = show.cues[i].items.filter(x => !isWall(x)); Object.assign(v, { loop: false, len: 52, duration: 52 }); show.cues[i - 1].end = 'next'; setVidStart(i, true, 31); selectCue(i); },
  'show-off': async () => { setMode('show'); shotVideo(); for (const l of show.layers) if (l.kind === 'text') show.settings.layerOff[l.id] = true; loopSeen.v0 = false; selectCue(0, { standby: true }); renderAll(); },
  'show-off-run': async () => { setMode('show'); shotVideo(); show.settings.layerOff[layersOf('text')[0].id] = true; go(shotCue(3), 0); await sleepMs(1500); },
  'colors-show': async () => { prefs.colors = 'air'; applyColors(); await SHOTS['show-run'](); },
  'colors-edit': async () => { prefs.colors = 'air'; applyColors(); await SHOTS['sounds-edit'](); },
  'colors-problem': async () => { prefs.colors = 'air'; applyColors(); await SHOTS['show-run'](); show.settings.pp.enabled = true; setPP(false); toast(tx('The program settings are NOT saved – the server is not answering')); },
  'colors-before': async () => { prefs.colors = 'air'; applyColors(); await SHOTS['show-pp'](); },
  'own-show': async () => { await shotWall(); setMode('show'); go(shotCue(3), 0); await sleepMs(2500); await scrPoll(); renderLive(); },
  'own-before': async () => { await shotWall(); setMode('show'); selectCue(0, { standby: true }); renderLive(); await sleepMs(300); },
  'own-closed': async () => { await shotWall(false); setMode('show'); go(shotCue(3), 0); await sleepMs(1500); setPP(false); renderLive(); },
  'own-item': async () => { await shotWall(); shotItem(i => isWall(i)); await sleepMs(500); },
  'own-settings': async () => { await shotWall(); await openSettings('project'); $('#modalBody [data-k="out"]').scrollIntoView({ block: 'start' }); },
  settings: () => openSettings('project'),
  'settings-pp': () => { shotPP(); return openSettings(); },
  'settings-program': () => { shotPP(); return openSettings('program'); },
  'settings-versions': () => openSettings('versions'),
  'settings-versions-show': () => { setMode('show'); return openSettings('versions'); },
  'start-old': () => { serverInfo = { old: true, folder: '/Users/…/Stage Play Console', start: tx('Start.command'), stop: tx('Stop.command'), reveal: true }; renderServerNote(); },
  'show-pp': async () => { shotPP(); setMode('show'); selectCue(0, { standby: true }); renderLive(); await sleepMs(400); },
  help: () => openHelp(),
  projects: () => openProjects(),
  files: () => openMedia(),
  ready: () => openReady(),
  'tour-intro': () => startTour('intro'),
  'tour-news': () => startTour('news'),
};
const sleepMs = ms => new Promise(r => setTimeout(r, ms));
const shotCue = i => Math.max(0, Math.min(i, show.cues.length - 1));
function shotItem(f) {
  setMode('edit');
  const i = show.cues.findIndex(c => c.items.some(f)); if (i < 0) return;
  selectCue(i); sel.item = show.cues[i].items.find(f).id; renderAll();
}
/* снимки: собственият екран – истинският прозорец (wall.html), скрит в страницата */
async function shotWall(open = true) {
  show.settings.pp.enabled = true; show.settings.pp.out = 'own'; await loadScreenFiles();
  if (open) { document.body.append(h('iframe', { src: '/wall.html?test', style: 'position:fixed;left:-3000px;width:1280px;height:480px;border:0' })); await sleepMs(900); await ownPoll(); wallState.full = true; }
  renderAll(); renderScreens();
}
/* Примерни действия за снимките (пробният адрес не записва) */
function shotActions(i) {
  const c = show.cues[i]; if (!c) return;
  const rows = scriptRows(c), add = (after, text) => { const a = newItem('action'); a.after = after; a.text = text; c.items.push(a); return a; };
  add('', 'The child comes in from the left, slowly\nThe shepherd stays by the fence');
  add(rows[0] ? rows[0].id : '', 'Wait until he turns around – then GO');
  selectCue(i);
}
/* снимки: ProPresenter с примерна презентация (без последната реплика – да се види предупреждението) и Look-ове; без истински ProPresenter */
function shotPP() {
  const lines = show.cues.flatMap(c => sortItems(c.items).filter(i => i.type === 'line'));
  const slides = lines.slice(0, -1).map(l => ({ text: (l.who || '').toUpperCase() + '\n' + (l.text || '') }));
  const R = { 'v1/libraries': [{ uuid: 'LB', name: 'New Library 2' }], 'v1/library/LB': { items: [{ uuid: 'PR', name: 'Demo – lines' }, { uuid: 'P2', name: 'Songs' }] },
    'v1/presentation/PR': { presentation: { groups: [{ slides }] } }, 'v1/look/current': { id: { name: 'Stage Screen Only' } },
    'v1/looks': [{ id: { uuid: 'LD', name: 'Default' } }, { id: { uuid: 'LK', name: 'Stage Screen Only' } }] };
  window.__ppMock = p => Promise.resolve(R[p] || {});
  Object.assign(show.settings.pp, { enabled: true, pres: 'PR', presName: 'Demo – lines', look: 'LK', lookName: 'Stage Screen Only', lookEnd: 'LD', lookEndName: 'Default' });
}
/* снимки: видеа в цикъл на мястото на картините + плейлист с видеа (без истински ProPresenter) */
function shotVideo() {
  const used = usedMedia(), vids = used.map((u, i) => ({ id: { uuid: 'v' + i, name: tx('Video ') + (u.it.hint || u.it.targetName || i + 1) }, type: 'video', duration: 10 }));
  const pics = used.map(u => ({ id: { uuid: u.it.target, name: u.it.targetName }, type: 'image' }));
  shotPP(); const pp0 = window.__ppMock, old = used[0].it.playlist;
  window.__ppMock = p => p === 'v1/media/playlists' ? Promise.resolve([{ id: { uuid: 'PV', name: 'Demo videos' } }, { id: { uuid: old, name: 'Demo pictures' } }])
    : p.startsWith('v1/media/playlist/PV') ? Promise.resolve({ items: vids }) : p.startsWith('v1/media/playlist/') ? Promise.resolve({ items: pics }) : pp0(p);
  replaceMedia({ [used[1].key]: { playlist: 'PV', playlistName: 'Demo videos', m: vids[1] }, [used[2].key]: { playlist: 'PV', playlistName: 'Demo videos', m: vids[2] }, [used[0].key]: { playlist: 'PV', playlistName: 'Demo videos', m: vids[0] } });
}
async function runShot(name) {
  window.__ppMock = () => Promise.resolve({});
  if (!(name in SHOTS) || !SHOTS[name]) return;
  if (name.startsWith('start')) return SHOTS[name]();      // екранът „Започни“ остава
  await startEngine();
  for (const k of Object.keys(localStorage)) if (/^scenka\.side/.test(k)) localStorage.removeItem(k);     // страничните ленти – както са по подразбиране
  applySides(); await SHOTS[name]();
}
wire();
markTestMode();
/* снимки: tools/shot_hold.py задържа „load“, докато екранът не е готов (Chrome снима веднага след „load“) */
const SHOT = new URLSearchParams(location.search).get('shot') || '', SHOT_HOLD = TEST && new URLSearchParams(location.search).get('hold');
if (SHOT_HOLD) document.head.append(h('link', { rel: 'stylesheet', href: 'http://127.0.0.1:' + SHOT_HOLD + '/hold?' + SHOT }));
const shotReady = () => { if (SHOT_HOLD) setTimeout(() => fetch('http://127.0.0.1:' + SHOT_HOLD + '/ready?' + SHOT, { mode: 'no-cors' }).catch(() => {}), 300); };
load().then(() => {
  requestAnimationFrame(loop);
  offerResume();
  if (TEST) {   // ?test – пясъчник без звук; ?test=run – пуска и автоматичните тестове; ?test&shot=<име> – за tools/screens.sh
    if (SHOT) runShot(SHOT).finally(shotReady);
    if (new URLSearchParams(location.search).get('test') !== 'run' && !SHOT) { setInterval(ownPoll, 2000); setInterval(scrPoll, 1000); ownPoll(); }      // собственият екран се пробва и тук: каналът е друг (wall.html?test)
    if (new URLSearchParams(location.search).get('test') === 'run') { const s = document.createElement('script'); s.src = '/tests/app_tests.js?' + Date.now(); document.body.append(s); }
    return;
  }
  ppPoll(); setInterval(() => ownOut() || ppPoll(), 8000); setInterval(ownPoll, 2000);
  setInterval(reportStatus, 2000);
  renderScreens(); setInterval(scrPoll, 1000);
  checkServer();
}).catch(e => {
  document.body.innerHTML = ''; shotReady();
  document.body.append(h('div', { style: 'padding:30px;color:#fff;font:15px system-ui' }, h('p', null, tx('Cannot load the script: ') + e.message),
    h('p', null, h('a', { href: '/', style: 'color:#9dbbf7' }, tx('Open the last project')))));
});
