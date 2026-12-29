'use strict';
/* =====================================================================
   Автоматични тестове на пулта (регресия). Пускат се:
     • от командния ред:  tools/run_tests.sh   (или двоен клик на „Тестове.command“)
     • в браузъра:        http://127.0.0.1:8765/?test=run
   Работят БЕЗ звук (фалшиви аудио файлове, без връзка към изхода), БЕЗ ProPresenter
   (командите се записват в списък) и БЕЗ запис на сценария. Времето е „фалшив часовник“ –
   тестовете превъртат минути за миг.
   Всеки нов елемент/поведение в програмата → нов тест тук (виж docs/bg/КАРТА НА КОДА.md).
   ===================================================================== */
(async () => {
  const realSetTimeout = window.setTimeout.bind(window);
  const LAST_GO_INITIAL = lastGo;          // каквото е при отваряне на страницата
  const flush = () => new Promise(r => realSetTimeout(r, 0));

  /* ---------- фалшив часовник ---------- */
  const Clock = { t: 100000, timers: new Map(), seq: 1 };
  window.setTimeout = (fn, ms = 0, ...a) => { const id = Clock.seq++; Clock.timers.set(id, { id, at: Clock.t + Math.max(0, +ms || 0), fn: () => fn(...a) }); return id; };
  window.clearTimeout = id => { Clock.timers.delete(id); };
  performance.now = () => Clock.t;
  function tick(ms) {
    const end = Clock.t + ms;
    for (let guard = 0; guard < 100000; guard++) {
      let next = null;
      for (const tm of Clock.timers.values()) if (tm.at <= end && (!next || tm.at < next.at || (tm.at === next.at && tm.id < next.id))) next = tm;
      if (!next) break;
      Clock.t = Math.max(Clock.t, next.at); Clock.timers.delete(next.id); next.fn();
    }
    Clock.t = end;
  }

  /* ---------- фалшив аудио файл (без звук) ---------- */
  class FakeAudio extends EventTarget {
    constructor() { super(); this.preload = ''; this.loop = false; this._src = ''; this.readyState = 0; this.paused = true; this.error = null; this._pos = 0; this._t = 0; this._timers = []; }
    set src(v) {
      this._src = v; this.path = decodeURIComponent(v.replace(/^\/media\//, '').replace(/\?.*$/, ''));
      this.duration = durations[this.path] ?? NaN;
      this.readyState = isFinite(this.duration) ? 4 : 0;
      if (!isFinite(this.duration)) setTimeout(() => { this.error = { code: 4 }; this.dispatchEvent(new Event('error')); }, 10);
    }
    get src() { return this._src; }
    get currentTime() { return this.paused ? this._pos : this._pos + (performance.now() - this._t) / 1000; }
    set currentTime(v) { this._pos = v; if (!this.paused) { this._t = performance.now(); this._sched(); } }
    play() { if (this.paused) { this.paused = false; this._t = performance.now(); this._sched(); } return Promise.resolve(); }
    pause() { if (this.paused) return; this._pos = this.currentTime; this.paused = true; this._clear(); }
    removeAttribute() {}
    _clear() { this._timers.forEach(id => clearTimeout(id)); this._timers = []; }
    _sched() {
      this._clear();
      const tu = () => { if (this.paused) return; this.dispatchEvent(new Event('timeupdate')); this._timers.push(setTimeout(tu, 250)); };
      this._timers.push(setTimeout(tu, 250));
      const left = this.duration - this._pos;
      if (isFinite(left)) this._timers.push(setTimeout(() => this._end(), Math.max(0, left) * 1000));
    }
    _end() {
      if (this.loop) { this._pos = 0; this._t = performance.now(); this._sched(); return; }
      this._pos = this.duration; this.paused = true; this._clear(); this.dispatchEvent(new Event('ended'));
    }
  }
  AUDIO.createEl = () => new FakeAudio();
  AUDIO.source = () => ctx.createGain();
  AUDIO.preload = () => {};

  /* ---------- ProPresenter: само записва командите ---------- */
  let ppCalls = [];
  window.__ppMock = path => { ppCalls.push(path); return Promise.resolve({}); };
  window.confirm = () => true;

  /* ---------- тестов сценарий ---------- */
  const DUR = { 'T/music-a.mp3': 120, 'T/music-b.mp3': 90, 'T/voice-1.mp3': 8, 'T/voice-2.mp3': 6, 'T/song.mp3': 60, 'T/kid-1.mp3': 4 };
  const FIXTURE = {
    title: 'Тест', settings: { pp: { enabled: true }, autoAdvance: true },
    cues: [
      { id: 'c0', name: 'Начало', scene: 'Сцена 1', items: [
        { id: 'mA', type: 'music', start: 0, file: 'T/music-a.mp3', label: 'Музика А', loop: true, fadeIn: 3 },
        { id: 'v1', type: 'voice', start: 2, file: 'T/voice-1.mp3', label: 'Разказвач' },
        { id: 'pX', type: 'pp', start: 0, action: 'media', playlist: 'PL', target: 'X', targetName: 'Картина X', mediaType: 'image' }] },
      { id: 'c1', name: 'Деца', scene: 'Сцена 1', items: [
        { id: 'L1', type: 'line', start: 1, who: 'Мария', text: 'Първа реплика', backup: 'T/kid-1.mp3', duck: true },
        { id: 'L2', type: 'line', start: 6, who: 'Йосиф', text: 'Втора реплика', backup: '' },
        { id: 'pY', type: 'pp', start: 3, action: 'media', playlist: 'PL', target: 'Y', targetName: 'Картина Y', mediaType: 'image' }] },
      { id: 'c2', name: 'Песен', scene: 'Сцена 2', items: [
        { id: 's1', type: 'song', start: 0, file: 'T/song.mp3', label: 'Песента', stopMusic: true }] },
      { id: 'c3', name: 'След песента', scene: 'Сцена 2', autoNext: true, items: [
        { id: 'mB', type: 'music', start: 0, file: 'T/music-b.mp3', label: 'Музика Б', loop: true },
        { id: 'v2', type: 'voice', start: 10, file: 'T/voice-2.mp3', label: 'Глас 2' }] },
      { id: 'c4', name: 'Тихо', scene: 'Сцена 3', music: 'stop', items: [
        { id: 'L3', type: 'line', start: 0, who: 'Ангел', text: 'Не бойте се' }] },
      { id: 'c5', name: 'Отново', scene: 'Сцена 3', items: [
        { id: 'mA2', type: 'music', start: 0, file: 'T/music-a.mp3', label: 'Музика А – пак', loop: true },
        { id: 'pC', type: 'pp', start: 5, action: 'clearAll' }] },
      { id: 'c6', name: 'Към края', scene: 'Сцена 3', items: [
        { id: 'f1', type: 'fade', start: 8, fade: 3 }] },
      { id: 'c7', name: 'Край', scene: 'Сцена 3', items: [
        { id: 'L4', type: 'line', start: 0, who: 'Всички', text: 'Честито Рождество', backup: 'T/kid-1.mp3' }] },
    ],
  };
  const idx = id => show.cues.findIndex(c => c.id === id);
  const item = id => findItem(id);
  const pbOf = id => [...playing].find(p => p.item && p.item.id === id && !p.stopping);
  const key = (code, k, extra = {}) => document.dispatchEvent(new KeyboardEvent('keydown', Object.assign({ code, key: k, bubbles: true }, extra)));

  /* ---------- проекти и запис: нищо не отива към сървъра ---------- */
  const PROJECT0 = PROJECT, REV0 = showRev, SAVE_PUT0 = SAVE.put, navs = [];
  PROJ.nav = url => navs.push(url);                 // смяната на проект не презарежда тестовата страница
  function srvMock(list) {
    const calls = [];
    window.__srvMock = async (path, body, method) => {
      calls.push({ path, body, method });
      if (path === '/api/projects') return list;
      return { ok: true, name: body && (body.to || body.name) };
    };
    return calls;
  }
  const btn = (text, root = '#modalBody') => [...document.querySelectorAll(root + ' button')].find(b => b.textContent.trim() === text);

  function reset() {
    live.stoppedAt = 1; clearTimers(); playing.clear(); Clock.timers.clear();
    Object.assign(live, { cue: -1, t0: 0, showT0: 0, stoppedAt: null, stopLevel: 0, atEnd: false, sbId: null, engineSb: null, pausedAt: 0, pausedPbs: [], autoLeft: -1, timers: [], autoT: null, fired: new Set(), activeLine: null, backupUsed: new Set(),
      autoAt: 0, autoTo: -1, videoUntil: 0, repCue: null, repCount: 0, repeat: false });
    zoomManual = false; lvlDrag = false; $('#tlScroll').scrollLeft = 0;
    if (tourOpen()) endTour();
    lastGo = -1e9; lastStopAt = -1e9; live.holdAuto = false; notesOpen = null; for (const k in armed) delete armed[k];
    sel = { cue: 0, item: null, layer: null };
    show = JSON.parse(JSON.stringify(FIXTURE)); normalize();
    media = Object.keys(DUR).map(p => ({ path: p, size: 1, mtime: 1 }));
    Object.assign(durations, DUR);
    undoStack.length = 0; redoStack.length = 0;
    prefs = PREFS_DEFAULT(); prefsOk = true; clearTimeout(prefsTimer); serverInfo = null;
    ppCalls = []; wallShown = null; vidHeld = false; ppQueue = Promise.resolve(); loopTok++; for (const k in loopSeen) delete loopSeen[k]; ppPromptInfo = null; lookWarned = false; for (const k in ppCache) delete ppCache[k];
    mode = 'edit'; applySplit();                    // и разгъването на тайм-лайна (в Шоу е скрит)
    PROJECT = PROJECT0; showRev = REV0; SAVE.test = false; SAVE.put = SAVE_PUT0; window.__srvMock = null; navs.length = 0;
    closeModal(); closeCtx(); $('#toasts').innerHTML = '';
    renderAll();
  }
  const GO = () => { goNext(); tick(600); };        // GO + изчакване на защитата от двойно GO
  const jumpTo = (i, t) => { seekTo(i, t); if (live.cued) togglePause(); };      // скок; ако нищо не върви – и интервал
  const onRuler = (type, t) => { const tr = $('#timeline .ruler .track'), r = tr.getBoundingClientRect(); tr.dispatchEvent(new MouseEvent(type, { clientX: r.left + t * pps, clientY: r.top + 5, bubbles: true })); };
  const pick = i => selectCue(i, { standby: true });   // нарочен избор на СЛЕДВА (↑ ↓ / „Направи я СЛЕДВА“)

  /* ---------- мини рамка ---------- */
  const tests = [];
  const test = (name, fn) => tests.push({ name, fn });
  class Fail extends Error {}
  const ok = (c, msg) => { if (!c) throw new Fail(msg || 'очаквах вярно'); };
  const eq = (a, b, msg) => { if (a !== b) throw new Fail((msg ? msg + ': ' : '') + 'очаквах ' + JSON.stringify(b) + ', а е ' + JSON.stringify(a)); };
  const near = (a, b, eps, msg) => { if (!(Math.abs(a - b) <= eps)) throw new Fail((msg ? msg + ': ' : '') + 'очаквах ≈' + b + ', а е ' + a); };

  /* ======================= ТРАНСПОРТ ======================= */
  test('Клик на стъпка преди началото я прави СЛЕДВА (без да пуска нищо)', () => {
    selectCue(3);
    eq(standbyIdx(), 3); eq(live.cue, -1, 'нищо не е пуснато'); eq(playing.size, 0);
    ok($('#nextCue').textContent.startsWith('4.'), 'СЛЕДВА показва стъпка 4');
    ok($('#cues .cue.standby[data-i="3"]'), 'редът е маркиран СЛЕДВА');
  });
  test('GO пуска СЛЕДВА и избира следващата', () => {
    pick(0); GO();
    eq(live.cue, 0); eq(standbyIdx(), 1);
    ok(pbOf('mA'), 'музика А звучи'); ok(!pbOf('v1'), 'гласът още не е тръгнал');
    tick(2000); ok(pbOf('v1'), 'гласът тръгва на 2-рата секунда');
  });
  test('Докато върви: клик на стъпка само я показва – СЛЕДВА не се мени; „Направи я СЛЕДВА“ я мени', () => {
    pick(0); GO(); tick(3000);
    selectCue(3);
    eq(sel.cue, 3, 'показва стъпка 4'); eq(standbyIdx(), 1, 'СЛЕДВА си е стъпка 2');
    ok($('#cues .cue.sel[data-i="3"]') && $('#cues .cue.standby[data-i="1"]'), 'двата маркера са на различни стъпки');
    ok($('#tlTitle').textContent.startsWith('4.'), 'тайм-лайнът показва стъпка 4');
    eq(live.cue, 0, 'текущата си е същата'); ok(pbOf('mA') && pbOf('v1'), 'всичко още звучи');
    pick(3); eq(standbyIdx(), 3, 'нарочно – става СЛЕДВА');
    GO();
    eq(live.cue, 3, 'GO пусна нея');
    ok(!pbOf('v1'), 'гласът от предишната стъпка затихва'); ok(pbOf('mB') && !pbOf('mA'), 'музиката се сменя');
  });
  test('GO работи веднага след отваряне на страницата', () => {
    lastGo = LAST_GO_INITIAL; Clock.t = 300;          // 0,3 сек след зареждане
    pick(0); goNext(); eq(live.cue, 0);
  });
  test('Двойно GO (бързо) се игнорира', () => {
    pick(0); goNext(); goNext();
    eq(live.cue, 0); eq(standbyIdx(), 1, 'второто натискане не пусна стъпка 2');
    ok($('#btnGo').classList.contains('locked'), 'GO показва, че е заключен');
    tick(600); goNext(); eq(live.cue, 1, 'след 0,5 с GO пак работи');
  });
  test('СТОП 1× – всичко затихва и нищо не продължава само', () => {
    pick(0); GO(); tick(500);
    stopPressed(); eq(transportState(), 'fading');
    tick(3000);
    eq(playing.size, 0, 'тишина'); eq(transportState(), 'stopped');
    ok(!live.fired.has('v1'), 'гласът (на 2 сек) не тръгна след СТОП');
  });
  test('СТОП още веднъж докато затихва – веднага', () => {
    pick(0); GO(); stopPressed(); stopPressed(); tick(150);
    eq(playing.size, 0);
  });
  test('След СТОП: избор на стъпка + GO пуска избраната', () => {
    pick(0); GO(); stopPressed(); tick(2000);
    pick(4); GO();
    eq(live.cue, 4);
  });
  test('СТОП 2× – пак същата стъпка; 3× – началото на сценката', () => {
    pick(1); GO(); tick(2000);
    stopPressed(); tick(2000);
    stopPressed(); eq(standbyIdx(), 1, 'СЛЕДВА е спряната стъпка'); near(cueElapsed(), 0, 0.01, 'часовникът на стъпката е 0');
    ok($('#nextFrom').textContent.includes('пак отначало'));
    eq($('#btnStop small').textContent, 'Esc · към началото', 'бутонът казва какво ще направи');
    tick(1100); stopPressed(); eq(live.cue, -1); eq(standbyIdx(), 0, 'СЛЕДВА е стъпка 1');
  });
  test('Home връща в началото само когато е спряно', () => {
    pick(2); GO(); key('Home', 'Home'); eq(live.cue, 2, 'докато върви – не');
    stopPressed(); tick(3000); key('Home', 'Home'); eq(live.cue, -1); eq(standbyIdx(), 0);
  });
  test('Последната стъпка: GO няма какво да пусне', () => {
    pick(7); GO();
    eq(live.cue, 7); eq(standbyIdx(), show.cues.length);
    eq($('#nextCue').textContent, 'Край на сценката'); ok($('#btnGo').disabled, 'GO е неактивен');
    goNext(); eq(live.cue, 7);
    selectCue(7); eq(standbyIdx(), show.cues.length, 'клик докато върви – не');
    pick(7); eq(standbyIdx(), 7, 'нарочен избор отново я прави СЛЕДВА');
  });

  /* ======================= СКОК (двоен клик на линийката / блок, влачене на зелената линия) ======================= */
  test('GO пуска стъпката винаги отначало – и след клик на линийката', () => {
    pick(0);
    const tr = $('#timeline .ruler .track'), r = tr.getBoundingClientRect();
    tr.dispatchEvent(new MouseEvent('click', { clientX: r.left + 5 * pps, clientY: r.top + 5, bubbles: true }));
    eq(live.cue, -1, 'единичен клик не пуска'); ok(!$('#startMark'), 'няма жълт знак');
    near(live.cued.t, 5, 0.06, 'мястото е избрано'); GO(); near(cueElapsed(), 0.6, 0.01, 'отначало'); eq(live.cued, null);
  });
  test('Скок: линийката и интервал – стъпката тръгва от тази секунда, звукът – от същото място', () => {
    pick(0);
    const tr = $('#timeline .ruler .track'), r = tr.getBoundingClientRect();
    tr.dispatchEvent(new MouseEvent('dblclick', { clientX: r.left + 4 * pps, clientY: r.top + 5, bubbles: true }));
    eq(live.cue, -1, 'само се мести'); togglePause(); eq(live.cue, 0, 'пусната'); near(cueElapsed(), 4, 0.05, 'зелената линия е на 0:04');
    const v = pbOf('v1'); ok(v, 'гласът (започнал на 2 сек) звучи'); near(v.el.currentTime, 2, 0.05, 'от правилното място');
    ok(pbOf('mA'), 'музиката звучи'); near(pbOf('mA').el.currentTime, 4, 0.05);
    eq(standbyIdx(), 1, 'СЛЕДВА е следващата');
  });
  test('Скок: по-късните елементи тръгват навреме', () => {
    jumpTo(1, 3);
    eq(live.activeLine && live.activeLine.id, 'L1', 'репликата отпреди е активна');
    tick(2900); eq(live.activeLine.id, 'L1');
    tick(200); eq(live.activeLine.id, 'L2', 'следващата реплика – точно на 6-ата секунда');
  });
  test('Скок в стъпката, която върви: същата музика отива на мястото; СЛЕДВА не се пипа', () => {
    pick(0); GO(); tick(1000); const pb = pbOf('mA');
    pick(4);                                              // нарочно избрана СЛЕДВА
    jumpTo(0, 10);
    eq(pbOf('mA'), pb, 'същото пускане'); near(pb.el.currentTime, 10, 0.05, 'музиката е на 0:10');
    ok(!pbOf('v1'), 'гласът (2–10 сек) вече е минал'); near(cueElapsed(), 10, 0.05);
    eq(standbyIdx(), 4, 'СЛЕДВА си остава избраната');
  });
  test('Скок: двоен клик на блок (и в Шоу) – от началото на блока', () => {
    setMode('show'); selectCue(1);
    $('#timeline .blk[data-id="L2"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    eq(live.cue, -1, 'чака'); togglePause(); eq(live.cue, 1); near(cueElapsed(), 6, 0.05); eq(live.activeLine.id, 'L2'); eq(item('L2').start, 6, 'блокът не е мръднат');
  });
  test('Скок: влачене на главичката на зелената линия (Редакция)', () => {
    pick(0); GO(); tick(1000);
    const hd = $('#phHandle'), tr = $('#timeline .ruler .track'), r = tr.getBoundingClientRect();
    ok(hd && hd.style.display === 'block', 'главичката се вижда');
    hd.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientX: r.left + 1.6 * pps, bubbles: true, pointerId: 1 }));
    hd.dispatchEvent(new PointerEvent('pointermove', { clientX: r.left + 7 * pps, bubbles: true, pointerId: 1 }));
    ok(document.body.classList.contains('scrubbing'), 'докато се влачи');
    hd.dispatchEvent(new PointerEvent('pointerup', { clientX: r.left + 7 * pps, bubbles: true, pointerId: 1 }));
    near(cueElapsed(), 7, 0.1, 'тръгва оттам, където е пусната'); ok(pbOf('v1'), 'гласът звучи от средата');
  });
  /* Хванатото изчезва при прерисуване – затова местенето и пускането идват през прозореца (както от истинска мишка) */
  const grab = (el, o = {}) => el.dispatchEvent(new PointerEvent('pointerdown', { button: 0, buttons: 1, bubbles: true, pointerId: 1, pointerType: 'mouse', ...o }));
  const pt = (type, x, o = {}) => document.body.dispatchEvent(new PointerEvent(type, { clientX: x, buttons: type === 'pointerup' ? 0 : 1, bubbles: true, pointerId: 1, pointerType: 'mouse', ...o }));
  const tlX = t => $('#timeline .ruler .track').getBoundingClientRect().left + t * pps;
  const noDrag = (t, m) => { tickPlayhead(); ok(!document.body.classList.contains('scrubbing'), m + ': не се влачи'); ok(scrub === null, m); eq($('#playhead').style.display, 'block', m + ': линията се вижда'); near(parseFloat($('#playhead').style.left), LABEL_W + t * pps, 2, m + ': на място'); ok(!$('#playhead').classList.contains('scrub'), m); };
  test('Влачене на линията: пауза, GO, СТОП и смяна на стъпка по средата не я губят (23.12)', () => {
    pick(0); GO(); tick(1000); grab($('#phHandle'), { clientX: tlX(1.6) }); pt('pointermove', tlX(4)); togglePause(); ok(live.pausedAt);
    near(parseFloat($('#playhead').style.left), LABEL_W + 4 * pps, 1, 'прерисувана – пак е при мишката'); eq($('#playhead').style.display, 'block'); ok($('#playhead').classList.contains('scrub')); eq($('#phHandle').dataset.t, fmt(scrub.t));
    pt('pointermove', tlX(6)); near(parseFloat($('#phHandle').style.left), 6 * pps, 1, 'мести се и новата'); pt('pointerup', tlX(6)); near(live.cued.t, 6, 0.06, 'чака там'); noDrag(6, 'пауза'); togglePause(); near(cueElapsed(), 6, 0.06); tick(500); noDrag(6.5, 'продължена');
    grab($('#phHandle'), { clientX: tlX(6.5) }); pt('pointermove', tlX(3)); tick(100); goNext(); eq(live.cue, 1); tick(200); const e1 = cueElapsed(); noDrag(e1, 'GO'); pt('pointermove', tlX(8)); pt('pointerup', tlX(8)); near(cueElapsed(), e1, 0.05, 'няма скок в другата стъпка'); eq(live.cued, null); tick(500);
    grab($('#phHandle'), { clientX: tlX(1) }); pt('pointermove', tlX(3)); stopPressed(); tick(3000); pt('pointerup', tlX(3)); near(live.cued.t, 3, 0.06, 'СТОП – пуснатата главичка чака'); noDrag(3, 'СТОП'); eq(playing.size, 0, 'тишина');
    stopPressed(); rewindShow(); pick(0); GO(); tick(1000); noDrag(1.6, 'и пак от началото');
  });
  test('Влачене на линията: накъсано пускане пак е пускане (24.12); изтървано и чужд пръст не я оставят скрита (23.12)', () => {
    pick(0); GO(); tick(1000); const at = cueElapsed(); grab($('#phHandle'), { clientX: tlX(1.6) }); pt('pointermove', tlX(7)); pt('pointermove', tlX(2), { pointerId: 9 }); near(scrub.t, 7, 0.05, 'друг показалец не мести');
    pt('pointermove', tlX(7) + 200, { buttons: 0 }); noDrag(at, 'изтървано – мишката е другаде'); near(cueElapsed(), at, 0.05, 'без скок'); ok(/отказ/.test(dragEnd), dragEnd);
    grab($('#phHandle'), { clientX: tlX(1.6) }); pt('pointermove', tlX(7)); pt('pointermove', tlX(7) + 4, { buttons: 0 }); near(cueElapsed(), 7 + 4 / pps, 0.1, 'отпуснат бутон преди pointerup – продължава оттам'); noDrag(cueElapsed(), 'накъсано'); eq(dragEnd, 'без бутон'); eq(statusReport().dragEnd, 'без бутон'); pt('pointerup', tlX(7) + 4); near(cueElapsed(), 7 + 4 / pps, 0.1, 'и само веднъж');
    seekTo(0, 1.6); tickPlayhead(); const at2 = cueElapsed();
    grab($('#phHandle'), { clientX: tlX(1.6) }); pt('pointermove', tlX(7)); window.dispatchEvent(new Event('blur')); ok(scrub, 'изгубен фокус – още е хваната'); near(scrub.t, 7, 0.05); pt('pointerup', tlX(7)); near(cueElapsed(), 7, 0.06, 'и се пуска, където е'); eq(dragEnd, 'пуснато'); seekTo(0, 1.6); tickPlayhead();
    grab($('#phHandle'), { clientX: tlX(1.6) }); pt('pointermove', tlX(7)); pt('pointercancel', tlX(7), { pointerType: 'touch' }); noDrag(at2, 'пръст – отказ'); grab($('#phHandle'), { clientX: tlX(1.6) }); pt('pointermove', tlX(7)); pt('pointercancel', tlX(7)); near(cueElapsed(), 7, 0.06, 'мишка, прекъсната от системата – остава, където се вижда'); seekTo(0, 1.6); tickPlayhead();
    grab($('#phHandle'), { clientX: tlX(1.6) }); pt('pointerup', tlX(1.6)); noDrag(at2, 'само клик'); near(cueElapsed(), at2, 0.05);
  });
  test('Влачене на линията, докато върви: хваща се горе и през слоевете, стои при мишката и продължава оттам (24.12)', () => {
    const lane = () => $('#timeline .blk[data-id="mA"]'), line = () => (parseFloat($('#playhead').style.left) - LABEL_W) / pps;
    for (const m of ['edit', 'show']) {
      stopPressed(); tick(3000); rewindShow(); setMode(m); pick(0); GO(); tick(1000); tickPlayhead(); const n = undoStack.length, s0 = item('mA').start, sb = standbyIdx();
      grab(lane(), { clientX: tlX(1.6) }); ok(scrub, m + ': хваната през слоя'); near(line(), 1.6, 0.05); tick(700); tickPlayhead(); near(line(), 1.6, 0.05, m + ': стои при мишката'); near(cueElapsed(), 2.3, 0.05, m + ': сценката тече');
      pt('pointermove', tlX(7)); near(line(), 7, 0.05); near(cueElapsed(), 2.3, 0.05, 'още не е скочила'); pt('pointerup', tlX(7)); near(cueElapsed(), 7, 0.06, m + ': продължава оттам'); ok(!live.pausedAt && isRunning()); eq(live.cued, null); near(pbOf('mA').el.currentTime, 7, 0.06, 'и звукът');
      tick(500); near(cueElapsed(), 7.5, 0.06, m + ': върви'); eq(item('mA').start, s0, 'блокът отдолу не е мръднат'); eq(undoStack.length, n); eq(standbyIdx(), sb, 'СЛЕДВА – същата'); noDrag(7.5, m);
      grab($('#timeline .ruler .track'), { clientX: tlX(7.5) }); pt('pointermove', tlX(3)); pt('pointerup', tlX(3)); near(cueElapsed(), 3, 0.06, m + ': и назад, от линийката');
    }
    setMode('edit');
  });
  test('Влачене на линията: зоната за хващане – по-широка отляво, защото линията бяга; далеч от нея блокът си е блок', () => {
    pick(0); GO(); tick(1000); tickPlayhead(); const X = tlX(1.6), rt = () => $('#timeline .ruler .track'), at = (el, x) => lineHit({ target: el, clientX: x }), lag = Math.min(28, pps * 0.25), bl = $('#timeline .blk[data-id="mA"]');
    ok(lag > 3); eq(at(rt(), X + 11), 'line'); eq(at(rt(), X - 11 - lag), 'line', 'закъсняла ръка'); eq(at(rt(), X + 14), 'ruler'); eq(at(rt(), X - 14 - lag), 'ruler'); eq(at(bl, X + 5), 'line'); eq(at(bl, X - 5 - lag), 'line'); eq(at(bl, X + 8), null); eq(at(bl, X - 8 - lag), null);
    eq(at($('#timeline .lane-label'), X), null, 'името на слоя'); eq(at($('#endFlag'), X), null, '„край“ си е „край“');
    onTlHover({ target: bl, clientX: X, buttons: 0 }); ok($('#timeline').classList.contains('near-line'), 'показалецът казва, че се хваща'); onTlHover({ target: bl, clientX: X + 60, buttons: 0 }); ok(!$('#timeline').classList.contains('near-line'));
    setMode('show'); tickPlayhead(); const r2 = $('#timeline .ruler .track'), X2 = tlX(1.6); eq(at(r2, X2 + 60), null, 'в Шоу – само самата линия'); eq(at(r2, X2), 'line', 'в Шоу'); setMode('edit'); tickPlayhead();
    togglePause(); const b2 = $('#timeline .blk[data-id="mA"]'); eq(at(b2, X), null, 'на пауза блокът е отгоре'); eq(at(rt(), X - 11 - lag), 'ruler', 'стои – няма закъснение'); eq(at(rt(), X), 'line'); togglePause();
    selectCue(1); eq(at($('#timeline .blk'), tlX(0)), null, 'показана е друга стъпка');
  });
  test('Влачене на линията: от празно място на линийката (Редакция); клик без местене не скача и избира блока отдолу', () => {
    pick(0); GO(); tick(1000); tickPlayhead(); const rt = () => $('#timeline .ruler .track'), at = cueElapsed();
    grab(rt(), { clientX: tlX(8) }); ok(!document.body.classList.contains('scrubbing'), 'само натиснато – линията не мърда'); near(parseFloat($('#playhead').style.left), LABEL_W + at * pps, 2); pt('pointermove', tlX(8) + 2); pt('pointerup', tlX(8) + 2); near(cueElapsed(), at, 0.05, 'клик – нищо'); noDrag(at, 'клик');
    grab(rt(), { clientX: tlX(8) }); pt('pointermove', tlX(9)); near(scrub.t, 9, 0.05, 'линията идва при мишката'); pt('pointerup', tlX(9)); near(cueElapsed(), 9, 0.06, 'продължава оттам');
    seekTo(0, 1); sel.item = null; const e1 = cueElapsed(); grab($('#timeline .blk[data-id="mA"]'), { clientX: tlX(e1) }); pt('pointerup', tlX(e1)); eq(sel.item, 'mA', 'избран'); ok($('#timeline .blk[data-id="mA"]').classList.contains('sel')); near(cueElapsed(), e1, 0.05, 'без скок');
    grab(rt(), { clientX: tlX(4), button: 2, buttons: 2 }); ok(!scrub, 'десен бутон – не');
    tick(600); togglePause(); ok(live.pausedAt, 'пауза'); grab(rt(), { clientX: tlX(6) }); pt('pointermove', tlX(4)); pt('pointerup', tlX(4)); near(live.cued.t, 4, 0.06, 'на пауза – чака'); ok(live.pausedAt); tick(1000); ok(pbOf('mA').el.paused, 'тихо е');
    const h2 = $('#phHandle'); h2.dispatchEvent(new MouseEvent('click', { clientX: tlX(4.3), bubbles: true })); near(live.cued.t, 4.3, 0.06, 'клик до линията на пауза – фино местене');
  });
  test('Влачене на „край“ и на блок: прерисуване по средата не ги губи (23.12)', () => {
    pick(0); GO(); tick(500); const c = show.cues[0], x0 = $('#endFlag').getBoundingClientRect().left + 2, L = tlX(0); grab($('#endFlag'), { clientX: x0 }); pt('pointermove', L + 12 * pps); togglePause(); pt('pointermove', tlX(9)); eq($('#endMark').className, 'manual', 'мести се новият');
    pt('pointerup', tlX(9)); near(c.endAt, 9, 0.3, 'краят е там'); ok(!document.body.classList.contains('scrubbing')); undo(); eq(show.cues[0].endAt, undefined);
    grab($('#endFlag'), { clientX: $('#endFlag').getBoundingClientRect().left + 2 }); pt('pointermove', tlX(9)); selectCue(1); pt('pointermove', tlX(5)); ok(!document.body.classList.contains('scrubbing'), 'другата стъпка не се пипа'); pt('pointerup', tlX(5)); eq(show.cues[0].endAt, undefined, 'друга стъпка – отказ'); eq(show.cues[1].endAt, undefined);
    pick(0); grab($('#endFlag'), { clientX: $('#endFlag').getBoundingClientRect().left + 2 }); pt('pointermove', tlX(9)); selectCue(1); pt('pointerup', tlX(9)); eq(show.cues[0].endAt, undefined, 'и без местене – отказ');
    stopPressed(); tick(3000); pick(0); const v = item('v1'), s0 = v.start, n = undoStack.length, bl = () => $('#timeline .blk[data-id="v1"]'), bx = bl().getBoundingClientRect(), o = { clientX: bx.left + 8, clientY: bx.top + 5 };
    grab(bl(), o); pt('pointermove', o.clientX + pps, { clientY: o.clientY }); renderAll(); pt('pointermove', o.clientX + 3 * pps, { clientY: o.clientY }); near(parseFloat(bl().style.left), (s0 + 3) * pps, 0.3 * pps, 'новият блок е при мишката'); pt('pointerup', o.clientX + 3 * pps, { clientY: o.clientY });
    near(item('v1').start, s0 + 3, 0.3); eq(undoStack.length, n + 1, 'записано, с една отмяна'); undo(); near(item('v1').start, s0, 0.001);
    const b2 = bl().getBoundingClientRect(), o2 = { clientX: b2.left + 8, clientY: b2.top + 5 }; grab(bl(), o2); pt('pointermove', o2.clientX + 2 * pps, { clientY: o2.clientY }); selectCue(1); pt('pointermove', o2.clientX + 5 * pps, { clientY: o2.clientY }); pt('pointerup', o2.clientX, { clientY: o2.clientY });
    near(item('v1').start, s0 + 2, 0.3, 'остава, където е видян'); eq(show.cues[0].items.filter(i => i.id === 'v1').length, 1); eq(show.cues[1].items.some(i => i.id === 'v1'), false, 'не е прехвърлен'); undo(); near(item('v1').start, s0, 0.001);
    pick(0); const b3 = bl().getBoundingClientRect(), row = $('#cues .cue[data-i="1"]').getBoundingClientRect(); grab(bl(), { clientX: b3.left + 8, clientY: b3.top + 5 }); pt('pointermove', row.left + 60, { clientY: row.top + row.height / 2 }); ok($('#cues .droptarget'), 'над друга стъпка'); pt('pointermove', row.left + 400, { clientY: row.top + 300, buttons: 0 }); ok(!$('#cues .droptarget')); eq(show.cues[1].items.some(i => i.id === 'v1'), false, 'изтървано – остава в своята стъпка'); ok(show.cues[0].items.some(i => i.id === 'v1'));
  });
  test('Местене на пауза: клик на линийката – линията отива там и стои; интервал пуска оттам', () => {
    pick(0); GO(); tick(2400); togglePause(); ppCalls = []; tick(500); const mt = pbOf('mA').el.currentTime;
    onRuler('click', 6); ok(live.pausedAt, 'още е пауза'); near(live.cued.t, 6, 0.06); tick(4000);
    near(cueElapsed(), 3, 0.05, 'часовникът стои'); eq(pbOf('mA').el.currentTime, mt, 'музиката стои'); ok(pbOf('v1').el.paused, 'гласът стои'); eq(ppCalls.length, 0, 'стената не се пипа');
    near(parseFloat($('#playhead').style.left), LABEL_W + 6 * pps, 1, 'линията е там'); ok($('#playhead').classList.contains('stopped')); eq($('#btnPause .lbl').textContent, 'ПРОДЪЛЖИ');
    onRuler('click', 5); near(live.cued.t, 5, 0.06, 'може да се мести пак'); togglePause(); ok(!live.pausedAt); eq(live.cued, null);
    near(cueElapsed(), 5, 0.06, 'тръгва оттам'); near(pbOf('mA').el.currentTime, 5, 0.06); near(pbOf('v1').el.currentTime, 3, 0.06); eq(playing.size, 2 + [...playing].filter(p => p.stopping).length, 'нищо двойно');
    tick(1000); onRuler('click', 1); near(cueElapsed(), 6, 0.1, 'докато върви – един клик не мести'); onRuler('dblclick', 4); near(cueElapsed(), 4, 0.06, 'двоен клик – мести и върви'); eq(live.cued, null);
    setMode('show'); const st = $('#strip'), sr = st.getBoundingClientRect(), len = Math.max(5, cueSpan(show.cues[0])), hit = t => st.dispatchEvent(new MouseEvent('click', { clientX: sr.left + sr.width * t / len, clientY: sr.top + 3, bubbles: true }));
    ok(sr.width > 50); hit(1); near(cueElapsed(), 4, 0.06, 'лентата в СЕГА: докато върви – нищо'); tick(600); togglePause(); ok(live.pausedAt); hit(3); near(live.cued.t, 3, 0.1, 'на пауза – мести и в Шоу'); near(parseFloat($('#strip .ph').style.left), 100 * 3 / len, 1); setMode('edit'); renderAll();
    onRuler('click', 2); tick(600); goNext(); eq(live.cue, 1, 'GO на пауза – СЛЕДВА'); near(cueElapsed(), 0, 0.05); eq(live.cued, null);
  });
  test('Местене, когато нищо не върви: чака интервал („ПУСНИ“); СТОП и друга стъпка го махат; в Шоу – само двоен клик', () => {
    pick(0); onRuler('click', 4); eq(live.cue, -1); const b = $('#btnPause'); ok(!b.disabled); eq($('.lbl', b).textContent, 'ПУСНИ'); ok(/0:04/.test(b.title), b.title);
    near(parseFloat($('#playhead').style.left), LABEL_W + live.cued.t * pps, 1); selectCue(1); eq(live.cued, null, 'друга стъпка'); ok(b.disabled); eq($('.lbl', b).textContent, 'ПАУЗА');
    pick(0); onRuler('click', 4); document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', key: ' ', bubbles: true })); eq(live.cue, 0); near(cueElapsed(), 4, 0.06, 'интервал – оттам'); ok(pbOf('v1'));
    tick(600); stopPressed(); tick(3000); const hd = $('#phHandle'), x = $('#timeline .ruler .track').getBoundingClientRect().left, ev = (t, s) => hd.dispatchEvent(new PointerEvent(t, { button: 0, clientX: x + s * pps, bubbles: true, pointerId: 1 }));
    ev('pointerdown', 1); ev('pointermove', 7); ev('pointerup', 7); eq(live.stoppedAt != null, true, 'пуснатата главичка не пуска'); near(live.cued.t, 7, 0.06); tick(2000); eq(playing.size, 0, 'тишина');
    stopPressed(); eq(live.cued, null, 'СТОП'); rewindShow(); pick(0); GO(); tick(1000); togglePause(); onRuler('click', 3); ok(live.cued); stopPressed(); eq(live.cued, null, 'СТОП на пауза'); eq($('.lbl', b).textContent, 'ПАУЗА'); tick(3000);
    rewindShow(); pick(0); setMode('show'); onRuler('click', 4); eq(live.cued, null, 'в Шоу един клик – нищо'); onRuler('dblclick', 4); near(live.cued.t, 4, 0.06); eq(live.cue, -1);
  });
  test('Скрол върху плъзгач: силата се мени на стъпки, записва се веднъж, ⌘Z; превъртане, което минава отгоре, не го пипа', () => {
    pick(0); GO(); const MA = item('mA').file, f = lvIn('#livePlaying', MA), w = (el, d, o = {}) => el.dispatchEvent(new WheelEvent('wheel', { deltaY: d, bubbles: true, cancelable: true, ...o })), up = WHEEL_NAT ? 1 : -1;
    tick(1000); ok(!w(f, up * 4), 'колоната не се превърта'); eq(+f.value, 0.5, 'и малък скрол – една стъпка'); w(f, up * 40); eq(+f.value, 1.5); near(pbOf('mA').vol, dbToVol(1.5), 0.001, 'чува се веднага');
    tick(100); w(f, -up * 60); eq(+f.value, 0); w(f, up * 80); const n = undoStack.length; tick(500); near(item('mA').lvl, dbToVol(2), 0.001, 'в стъпката'); eq(undoStack.length, n + 1, 'една отмяна'); undo(); eq(item('mA').lvl, undefined);
    tick(1000); w($('#livePlaying'), 30); tick(50); const g = lvIn('#livePlaying', MA); ok(w(g, up * 60), 'превъртането продължава'); eq(+g.value, 0, 'не е пипнат'); tick(1000); w(g, up * 60, { ctrlKey: true }); eq(+g.value, 0, 'щипване – не');
    const m = $('#lvMaster'), v = +m.value; tick(1000); w(m, -up * 20); near(+m.value, v - 0.02, 0.001, 'и „Общо“'); tick(500); w(m, up * 20); tick(500);
    const L = $('#mixer input[data-lv="L-music"]'), l = +L.value; tick(1000); w(L, -up * 20); near(show.settings.layerVol['L-music'], l - 0.02, 0.001, 'и слоят'); tick(500);
  });
  test('Линийката с времето е залепена горе (вижда се, докато се превъртат слоевете)', () => {
    eq(getComputedStyle($('#timeline .ruler')).position, 'sticky');
  });
  test('След GO тайм-лайнът показва стъпката, която върви (зелената); СЛЕДВА остава жълта в списъка', () => {
    pick(0); GO();
    eq(sel.cue, 0, 'показва пуснатата'); ok($('#tlTitle').textContent.startsWith('1.'));
    ok($('#cues .cue.standby[data-i="1"]'), 'СЛЕДВА е маркирана');
    GO(); eq(sel.cue, 1);
  });

  /* ======================= МУЗИКА ======================= */
  test('Скок към стъпка: тръгва музиката, която трябва да звучи там', () => {
    pick(1); GO();
    ok(pbOf('mA'), 'музика А от стъпка 1');
  });
  test('Поред: музиката продължава, без да се рестартира', () => {
    pick(0); GO(); const pb = pbOf('mA'); tick(4000);
    GO(); eq(live.cue, 1); eq(pbOf('mA'), pb, 'същото пускане продължава');
  });
  test('Песента е в слоя „Музика“ и сменя музиката в него', () => {
    pick(1); GO(); GO();
    eq(live.cue, 2); ok(pbOf('s1'), 'песента звучи'); ok(!pbOf('mA'), 'музиката затихва');
    eq(item('s1').layer, 'L-music'); eq(item('s1').type, 'audio'); eq(item('s1').loop, false);
    eq(layerPlaying('L-music').map(p => p.item.id).join(), 's1');
  });
  test('„Без музика“ в стъпка спира музиката', () => {
    pick(3); GO(); ok(pbOf('mB')); GO();
    eq(live.cue, 4); eq(musicPlaying().length, 0);
  });
  test('Ранно GO преди „Спри музика“ – музиката пак спира', () => {
    pick(6); GO(); ok(pbOf('mA2'), 'музиката от стъпка 6 тръгва при скок');
    tick(1000); GO();
    eq(live.cue, 7); eq(musicPlaying().length, 0, 'няма забравена музика');
  });
  test('Музиката се приглушава под глас и реплика', () => {
    pick(0); GO(); eq(duckTarget, 1);
    tick(2000); eq(duckTarget, show.settings.duck, 'под гласа');
    pick(1); GO(); tick(1000); eq(duckTarget, show.settings.duck, 'докато детето говори');
  });

  /* ======================= АВТО-ПРОДЪЛЖАВАНЕ ======================= */
  test('Авто: след гласа продължава сама', () => {
    pick(3); GO(); tick(17000);
    eq(live.cue, 4);
  });
  test('Авто: не продължава след СТОП', () => {
    pick(3); GO(); tick(11000); stopPressed(); tick(10000);
    eq(live.cue, 3);
  });
  test('Ръчна СЛЕДВА е над „в края“: стъпката свършва както е зададено, но отива на ръчно избраната', () => {
    pick(3); GO(); pick(0);                            // стъпка 4: „сама към следващата“ (16 с)
    ok(manualNext(), 'ръчен избор');
    tick(14000); eq(live.cue, 3, 'стъпката си върви до края');
    tick(3000); eq(live.cue, 0, 'и отиде на ръчно избраната (стъпка 1), не на 5');
    eq(standbyIdx(), 1, 'после СЛЕДВА пак е по програмата'); ok(!manualNext(), 'ръчният избор е изпълнен');
  });
  test('Ръчна СЛЕДВА: вижда се в СЛЕДВА и до часовника; „× по програмата“ я маха', () => {
    pick(3); GO(); pick(6); renderAll(); tickLive();
    ok(/ръчно/.test($('#nextBox .lbl').textContent), $('#nextBox .lbl').textContent);
    ok($('#nextBox').classList.contains('manual') && $('#cues .cue[data-i="6"] .tag.sb.manual'), 'маркирана и в списъка');
    ok(/после сама → стъпка 7 \(ръчно\)/.test($('#cueLen').textContent), $('#cueLen').textContent);
    const b = [...document.querySelectorAll('#nextFrom button')].find(x => /по програмата/.test(x.textContent)); ok(b, 'бутон');
    b.click(); eq(standbyIdx(), 4); ok(!manualNext());
    tickLive(); ok(/после сама → стъпка 5$/.test($('#cueLen').textContent.trim()), $('#cueLen').textContent);
    tick(17000); eq(live.cue, 4, 'по програмата');
  });
  test('Ръчна СЛЕДВА: сменена по време на отброяването – отива на новата', () => {
    show.cues[3].endDelay = 5;
    pick(3); GO(); tick(17000); ok(live.autoAt > 0, 'отброява към 5');
    pick(6); tickLive(); ok(/→ стъпка 7 \(ръчно\) след/.test($('#cueLen').textContent), $('#cueLen').textContent);
    tick(5000); eq(live.cue, 6);
  });
  test('Ръчна СЛЕДВА е над „отначало“ и „към стъпка…“', () => {
    Object.assign(show.cues[3], { end: 'loop', endTimes: 0 });
    pick(3); GO(); pick(5); tick(17000); eq(live.cue, 5, 'вместо да се повтори');
    Object.assign(show.cues[3], { end: 'goto', endTarget: 'c1' });
    pick(3); GO(); pick(7); tick(17000); eq(live.cue, 7, 'вместо към стъпка 2');
  });
  test('Ръчна СЛЕДВА при „чака GO“: чака GO, GO пуска нея', () => {
    show.cues[3].end = 'wait';
    pick(3); GO(); pick(6); tick(30000); eq(live.cue, 3, 'не тръгва сама');
    GO(); eq(live.cue, 6);
  });
  test('Ръчна СЛЕДВА в Шоу (десен клик) – и стъпката отива там сама', () => {
    setMode('show'); pick(3); GO(); renderAll();
    $('#cues .cue[data-i="1"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 50, clientY: 50 }));
    [...document.querySelectorAll('#ctx button')][0].click();
    eq(standbyIdx(), 1); tick(17000); eq(live.cue, 1);
  });

  test('В края „чака GO“: стъпката чака, GO продължава', () => {
    show.cues[3].end = 'wait'; renderAll();
    pick(3); GO(); tick(30000);
    eq(live.cue, 3, 'не продължава сама');
    eq($('#cues .cue[data-i="3"] .endi').dataset.end, 'wait', 'иконка „чака GO“');
    ok(cueDone(), 'стъпката е изиграна');
    tickLive(); eq($('#cueLen').textContent.trim(), '· чака GO');
    GO(); eq(live.cue, 4, 'GO продължава');
  });
  test('Стари данни: „авто →“ става „сама към следващата“ само ако общият ключ е бил включен', () => {
    const keep = show;
    show = { settings: { autoAdvance: true }, cues: [{ id: 'a', autoNext: true, autoDelay: 2, items: [] }, { id: 'b', items: [] }] }; normalize();
    eq(show.cues[0].end, 'next'); eq(show.cues[0].endDelay, 2); eq(show.cues[1].end, 'wait');
    ok(!('autoNext' in show.cues[0]) && !('autoAdvance' in show.settings), 'старите полета ги няма');
    show = { settings: { autoAdvance: false }, cues: [{ id: 'a', autoNext: true, items: [] }] }; normalize();
    eq(show.cues[0].end, 'wait', 'при изключен ключ всичко е било с GO – така и остава');
    show = { cues: [{ id: 'n', items: [] }] }; normalize();
    eq(show.cues[0].end, 'wait', 'нова стъпка чака GO');
    show = keep;
  });
  test('Музиката (в цикъл) и картината остават, докато стъпката чака GO', () => {
    pick(0); GO(); tick(120000);
    eq(live.cue, 0); ok(pbOf('mA') && !pbOf('mA').stopping, 'музиката още звучи');
    eq(ppCalls.filter(c => /clear/.test(c)).length, 0, 'екранът не се чисти');
  });
  test('Какво липсва: стъпка, след която на стената няма картина', () => {
    const r = readiness().filter(x => /Няма картина/.test(x.what));
    ok(r.length >= 1, 'има предупреждение'); ok(r.every(x => x.kind === 'pp'));
  });

  /* ======================= ДЕЦА / СУФЛЬОР ======================= */
  test('Запис за резерва (B): пуска и спира', () => {
    pick(1); GO(); tick(1000);
    eq(live.activeLine.id, 'L1');
    key('KeyB', 'b'); ok([...playing].some(p => p.kind === 'backup' && !p.stopping), 'записът звучи');
    eq(lastPrompter.backup, true, 'суфльорът знае');
    key('KeyB', 'b'); ok(![...playing].some(p => p.kind === 'backup' && !p.stopping), 'второ B го спира');
  });
  test('Суфльорът получава текущата и следващата реплика', () => {
    pick(1); GO(); tick(1000);
    eq(lastPrompter.who, 'Мария'); eq(lastPrompter.next && lastPrompter.next.who, 'Йосиф');
  });

  /* ======================= ProPresenter ======================= */
  test('ProPresenter: GO праща картината', async () => {
    pick(0); GO(); await flush(); await flush();
    ok(ppCalls.includes('v1/media/playlist/PL/X/trigger'), JSON.stringify(ppCalls));
  });
  test('ProPresenter изключен – нищо не се праща', async () => {
    show.settings.pp.enabled = false;
    pick(0); GO(); await flush(); await flush();
    eq(ppCalls.length, 0);
  });
  test('ProPresenter: при скок излиза фонът, който трябва да е там', async () => {
    pick(2); GO(); await flush(); await flush();
    ok(ppCalls.includes('v1/media/playlist/PL/Y/trigger'), 'картина Y от стъпка 2: ' + JSON.stringify(ppCalls));
  });
  test('ProPresenter: скок след смяната – правилната картина', async () => {
    jumpTo(5, 6); await flush(); await flush();
    ok(ppCalls.includes('v1/clear/layer/media'), 'екранът се изчиства (Изчисти всичко на 5-ата секунда)');
  });

  /* ---------- суфльорът на сцената: слайдове от „Презентация с реплики“ + Look ---------- */
  const PP_PRES = { presentation: { groups: [{ slides: [
    { text: 'АНГЕЛ\u2028Не бойте се!' }, { text: 'Заглавие' }, { text: 'МАРИЯ\nПърва реплика' }, { text: 'ЙОСИФ\nВтора реплика.' }] }] } };
  const PP_LOOKS = [{ id: { uuid: 'LK', name: 'Сценка' } }, { id: { uuid: 'LD', name: 'Default' } }];
  async function withStage(fn) {
    const m0 = window.__ppMock, calls = [], look = { name: 'Default' }, P = JSON.parse(JSON.stringify(PP_PRES));
    window.__ppMock = (path, o) => {
      calls.push((o && o.method ? o.method + ' ' : '') + path); ppCalls.push(path);
      const lk = path.match(/^v1\/look\/(\w+)\/trigger$/);
      if (lk) { const x = PP_LOOKS.find(l => l.id.uuid === lk[1]); if (x) look.name = x.id.name; }
      const r = path === 'v1/presentation/PR' ? P : path === 'v1/look/current' ? { id: { uuid: 'CUR', name: look.name } } : path === 'v1/looks' ? PP_LOOKS
        : path === 'v1/libraries' ? [{ uuid: 'LB', name: 'Библ' }] : path === 'v1/library/LB' ? { items: [{ uuid: 'PR', name: 'Реплики' }, { uuid: 'P2', name: 'Друга' }] } : {};
      return Promise.resolve(JSON.parse(JSON.stringify(r)));
    };
    Object.assign(show.settings.pp, { pres: 'PR', presName: 'Реплики', look: 'LK', lookName: 'Сценка' });
    try { await fn(calls, look, P); } finally { window.__ppMock = m0; }
  }
  const settleS = async () => { for (let i = 0; i < 5; i++) await flush(); };
  const slideCalls = calls => calls.filter(c => /^v1\/presentation\/PR\/\d+\/trigger$/.test(c));
  test('Суфльор на сцената: първото GO включва Look за сценката; всяка реплика пуска своя слайд (по текста)', () => withStage(async calls => {
    pick(1); GO(); await settleS();
    const iL = calls.indexOf('v1/look/LK/trigger');
    ok(iL >= 0, 'Look при първото GO: ' + JSON.stringify(calls));
    tick(1000); await settleS();                                   // Мария – на 1-вата секунда
    const iS = calls.indexOf('v1/presentation/PR/2/trigger');
    ok(iS > iL, 'Мария → слайд 2 (по текста, не по номер), след Look-а: ' + JSON.stringify(calls));
    tick(5000); await settleS();                                   // Йосиф – на 6-ата
    eq(slideCalls(calls).join(), 'v1/presentation/PR/2/trigger,v1/presentation/PR/3/trigger', 'Йосиф → слайд 3');
    GO(); await settleS();
    eq(calls.filter(c => c === 'v1/look/LK/trigger').length, 1, 'Look-ът – само при първото GO');
    ok(!calls.some(c => /stage\/message/.test(c)), 'без Stage Message, когато е изключено');
  }));
  test('Суфльор на сцената: друг Look → слайдът НЕ се праща (би излязъл на стената); казва го веднъж; резерва – Stage Message', () => withStage(async (calls, look) => {
    show.settings.pp.stage = true;
    pick(1); GO(); await settleS();
    look.name = 'Default';                                        // някой върна Default в ProPresenter
    tick(1000); await settleS();
    eq(slideCalls(calls).length, 0, 'без слайд: ' + JSON.stringify(calls));
    ok(calls.includes('PUT v1/stage/message'), 'резервата – Stage Message');
    ok(/Look е „Default“/.test($('#toasts').textContent), 'казва защо: ' + $('#toasts').textContent);
    $('#toasts').innerHTML = '';
    tick(5000); await settleS();
    ok(!/Look е/.test($('#toasts').textContent), 'само веднъж');
    look.name = 'Сценка'; calls.length = 0;
    jumpTo(1, 6.5); await settleS();                               // пак Йосиф – вече с Look-а
    ok(calls.includes('v1/presentation/PR/3/trigger') && calls.includes('DELETE v1/stage/message'), 'слайд, а съобщението се маха: ' + JSON.stringify(calls));
  }));
  test('Суфльор на сцената: слайдът се намира по текста – по реда в сценката, името има предимство', () => {
    item('L2').text = 'Първа реплика';                             // две еднакви реплики
    const m = slideMap(['ЙОСИФ\nпърва   реплика!', 'МАРИЯ\nПърва реплика', 'Първа реплика', 'Не бойте се']);
    eq(m.L1, 1, 'Мария – слайдът с нейното име'); eq(m.L2, 0, 'Йосиф – своя'); eq(m.L3, 3, 'без име – по текста');
    ok(!('L4' in m), 'реплика без слайд – няма');
    item('L1').who = item('L2').who = '';
    const m2 = slideMap(['Първа реплика', 'Първа реплика']);
    eq(m2.L1 + ',' + m2.L2, '0,1', 'еднакви реплики без имена – различни слайдове, по ред');
  });
  test('Суфльор на сцената: обратно в началото – слайдът се изчиства и идва „Look в края“', () => withStage(async calls => {
    Object.assign(show.settings.pp, { lookEnd: 'LD', lookEndName: 'Default' });
    pick(1); GO(); tick(1000); await settleS();
    calls.length = 0;
    rewindShow(); await settleS();
    const c = calls.indexOf('v1/clear/layer/slide'), e = calls.indexOf('v1/look/LD/trigger');
    ok(c >= 0 && e > c, 'първо изчиства, после Default: ' + JSON.stringify(calls));
  }));
  test('„Преди началото“: ред „Сцена“ – колко реплики имат слайд и има ли го Look-а', () => withStage(async (calls, look, P) => {
    const row = () => $$('#preflight .pf-row').find(r => r.querySelector('b').textContent === 'Сцена');
    setMode('show'); renderLive(); await settleS();
    ok(row() && row().classList.contains('warn') && /1 от 4 реплики без слайд: стъпка 8/.test(row().textContent), row() && row().textContent);
    P.presentation.groups[0].slides.push({ text: 'ВСИЧКИ\nЧестито Рождество!' });
    ppPromptInfo = null; renderLive(); await settleS();
    ok(row().classList.contains('ok') && /всичките 4 реплики имат слайд/.test(row().textContent) && /Look „Сценка“/.test(row().textContent), row().textContent);
    Object.assign(show.settings.pp, { look: 'LX', lookName: 'Стар' }); renderLive(); await settleS();
    ok(row().classList.contains('bad') && /„Стар“ го няма/.test(row().textContent), row().textContent);
    Object.assign(show.settings.pp, { look: '', lookName: '' }); renderLive(); await settleS();
    ok(row().classList.contains('warn') && /избери „Look за сценката“/.test(row().textContent), row().textContent);
    show.settings.pp.pres = ''; renderLive(); ok(!row(), 'без презентация – няма ред');
  }));
  test('Настройки: презентацията с реплики и Look-овете се избират от списъците на ProPresenter', () => withStage(async () => {
    Object.assign(show.settings.pp, { pres: '', presName: '', look: '', lookName: '' });
    await openSettings(); await settleS();
    const s = k => $('#modalBody select[data-k="' + k + '"]');
    ok(s('pres') && s('look') && s('lookEnd'), 'три избора');
    ok([...s('pres').options].some(o => o.textContent === 'Реплики · Библ'), 'презентациите – с библиотеката');
    s('pres').value = 'PR'; s('pres').dispatchEvent(new Event('change'));
    s('look').value = 'LK'; s('look').dispatchEvent(new Event('change'));
    eq(show.settings.pp.pres, 'PR'); eq(show.settings.pp.presName, 'Реплики'); eq(show.settings.pp.lookName, 'Сценка');
  }));

  /* ---------- екраните за сценката и „както беше“: пултът връща само каквото сам е сменил ---------- */
  async function withWas(fn, set = {}) {
    const m0 = window.__ppMock, calls = [], S = { look: 'Default', S1: 'V1', S2: 'V9', dead: '' };
    const LOOKS = [['LD', 'Default'], ['LH', 'Хваление'], ['LK', 'Сценка']], LAY = [['V1', 'Проповед'], ['V2', 'Сценка 26'], ['V3', 'Текст'], ['V4', 'Текст'], ['V9', 'Часовник']];
    const nm = (l, u) => (l.find(x => x[0] === u) || [])[1], list = l => l.map(([uuid, name], index) => ({ id: { uuid, name, index } }));
    window.__ppMock = (path, o) => {
      calls.push((o && o.method ? o.method + ' ' : '') + path);
      if (S.dead && path.includes(S.dead)) return Promise.reject(new Error('няма връзка'));
      const lk = path.match(/^v1\/look\/(\w+)\/trigger$/), ly = path.match(/^v1\/stage\/screen\/(S\d)\/layout\/(\w+)$/);
      if (lk) S.look = nm(LOOKS, lk[1]);
      if (ly) S[ly[1]] = ly[2];
      return Promise.resolve(path === 'v1/look/current' ? { id: { uuid: 'CUR', name: S.look } } : path === 'v1/looks' ? list(LOOKS) : path === 'v1/stage/layouts' ? list(LAY)
        : path === 'v1/stage/screens' ? [{ uuid: 'S1', name: 'Stage 75"' }, { uuid: 'S2', name: 'Друг екран' }]
        : path === 'v1/stage/layout_map' ? ['S2', 'S1'].map(s => ({ screen: { uuid: s }, layout: { uuid: S[s], name: nm(LAY, S[s]) } }))
        : path === 'v1/libraries' ? [] : path === 'v1/presentation/PR' ? JSON.parse(JSON.stringify(PP_PRES)) : {});
    };
    localStorage.removeItem(wasKey());
    Object.assign(show.settings.pp, { pres: 'PR', presName: 'Реплики', look: 'LK', lookName: 'Сценка', lookEnd: LOOK_WAS, lookEndName: 'както беше',
      stageScreen: 'S1', stageScreenName: 'Stage 75"', stageLayout: 'V2', stageLayoutName: 'Сценка 26' }, set);
    try { await fn(calls, S); } finally { window.__ppMock = m0; localStorage.removeItem(wasKey()); wasLeft = { at: 0, txt: '' }; }
  }
  const acts = calls => calls.filter(c => /trigger$|\/layout\/|clear/.test(c) && !/media|presentation/.test(c));
  const eRow = () => $$('#preflight .pf-row').find(r => r.querySelector('b').textContent === 'Екрани');
  test('Както беше: първото GO слага Look и изглед за сценката, в началото се връщат предишните', () => withWas(async (calls, S) => {
    S.look = 'Хваление'; setMode('show');
    pick(1); GO(); await settleS();
    eq(S.look + ' ' + S.S1 + ' ' + S.S2, 'Сценка V2 V9', 'само избраният екран: ' + JSON.stringify(calls));
    GO(); await settleS();
    eq(calls.filter(c => /\/layout\/|look\/LK/.test(c)).length, 2, 'само при първото GO');
    calls.length = 0; rewindShow(); await settleS();
    eq(S.look + ' ' + S.S1 + ' ' + S.S2, 'Хваление V1 V9', 'както беше: ' + JSON.stringify(calls));
    ok(calls.indexOf('v1/clear/layer/slide') >= 0 && calls.indexOf('v1/clear/layer/slide') < calls.indexOf('v1/look/LH/trigger'), 'репликата се маха преди Look-а: ' + JSON.stringify(calls));
    eq(localStorage.getItem(wasKey()), null, 'нищо не остава запомнено');
    ok(!eRow(), 'и „Преди началото“ не твърди, че са останали');
    calls.length = 0; rewindShow(); await settleS();
    ok(!acts(calls).some(c => /look|layout/.test(c)), 'втори път – нищо: ' + JSON.stringify(calls));
  }));
  test('Както беше: сменено на ръка по време на сценката не се пипа', () => withWas(async (calls, S) => {
    pick(1); GO(); await settleS();
    S.look = 'Хваление'; S.S1 = 'V3'; calls.length = 0;
    rewindShow(); await settleS();
    eq(S.look + ' ' + S.S1, 'Хваление V3', JSON.stringify(calls));
    eq(localStorage.getItem(wasKey()), null, 'и се забравя');
  }));
  test('Както беше: екраните вече са за сценката → нищо не се праща за изгледа и нищо не се връща', () => withWas(async (calls, S) => {
    S.look = 'Сценка'; S.S1 = 'V2';
    pick(1); GO(); await settleS();
    ok(!calls.some(c => /screen\/S1\/layout\//.test(c)), JSON.stringify(calls));
    rewindShow(); await settleS();
    eq(S.look + ' ' + S.S1, 'Сценка V2', 'остава, както е било');
  }));
  test('Както беше: пултът е затворен по средата – помни какво е било преди сценката', () => withWas(async (calls, S) => {
    pick(1); GO(); await settleS();
    live.cue = -1; live.showT0 = 0; clearTimers();                 // пултът е отворен наново: екраните са още за сценката
    pick(2); GO(); await settleS();
    rewindShow(); await settleS();
    eq(S.look + ' ' + S.S1, 'Default V1', JSON.stringify(calls));
  }));
  test('Както беше: „Преди началото“ – екраните са останали за сценката, „Върни“ ги връща', () => withWas(async (calls, S) => {
    setMode('show'); renderLive(); await settleS();
    ok(!eRow(), 'нищо сменено – няма ред');
    pick(1); GO(); await settleS();
    live.cue = -1; live.showT0 = 0; clearTimers(); calls.length = 0;
    renderLive(); await settleS();
    ok(eRow() && eRow().classList.contains('warn') && /Look и изгледът на сцената са останали за сценката/.test(eRow().textContent), $('#preflight').textContent);
    eq(acts(calls).length, 0, 'само чете: ' + JSON.stringify(calls));
    eRow().querySelector('button').click(); await settleS();
    eq(S.look + ' ' + S.S1, 'Default V1', JSON.stringify(calls));
    ok(calls.indexOf('v1/clear/layer/slide') < calls.indexOf('v1/look/LD/trigger') && calls.includes('v1/clear/layer/slide'), 'първо репликата');
    ok(!eRow(), 'редът го няма');
  }));
  test('Както беше: върнато на ръка, докато пултът е затворен – няма ред', () => withWas(async (calls, S) => {
    setMode('show'); pick(1); GO(); await settleS();
    live.cue = -1; live.showT0 = 0; clearTimers(); S.look = 'Default'; S.S1 = 'V1';
    renderLive(); await settleS();
    ok(!eRow(), $('#preflight').textContent);
    rewindShow(); await settleS(); ok(!eRow(), 'и след връщане в началото');
  }));
  test('Както беше: ProPresenter не отговаря – сценката върви, запомненото се пази и се връща по-късно', () => withWas(async (calls, S) => {
    setMode('show'); S.dead = '/layout/'; pick(1); GO(); await settleS();
    ok(/Stage 75" – изгледът: няма връзка/.test($('#toasts').textContent), $('#toasts').textContent);
    eq(S.look, 'Сценка', 'Look-ът си е сменен'); tick(1000); await settleS();
    ok(calls.includes('v1/presentation/PR/2/trigger'), 'репликите вървят');
    S.dead = ''; rewindShow(); await settleS(); eq(S.look + ' ' + S.S1, 'Default V1', 'изгледът не е сменян – не се пипа');
    pick(1); GO(); await settleS(); eq(S.S1, 'V2');
    S.dead = 'v1/'; rewindShow(); await settleS();
    ok(readWas().look && readWas().layout, 'помни се: ' + localStorage.getItem(wasKey()));
    S.dead = ''; await ppBack(); eq(S.look + ' ' + S.S1, 'Default V1');
  }));
  test('Както беше: предишният Look не се прочита – сценката пак включва своя', () => withWas(async (calls, S) => {
    S.dead = 'look/current'; pick(1); GO(); await settleS();
    eq(S.look, 'Сценка', JSON.stringify(calls));
  }));
  test('Както беше: стената изключена или без избран изглед – нищо не се праща', () => withWas(async (calls, S) => {
    show.settings.pp.stageLayout = ''; pick(1); GO(); await settleS(); rewindShow(); await settleS();
    ok(!calls.some(c => /layout/.test(c)), JSON.stringify(calls));
    Object.assign(show.settings.pp, { stageLayout: 'V2', enabled: false }); calls.length = 0;
    pick(1); GO(); await settleS(); rewindShow(); await settleS();
    eq(calls.length, 0, JSON.stringify(calls)); eq(S.S1, 'V1');
  }));
  test('Както беше: избран Look в края си остава той, изгледът се връща', () => withWas(async (calls, S) => {
    S.look = 'Хваление'; pick(1); GO(); await settleS(); rewindShow(); await settleS();
    eq(S.look + ' ' + S.S1, 'Default V1', JSON.stringify(calls));
  }, { lookEnd: 'LD', lookEndName: 'Default' }));
  test('Както беше: ред „Сцена“ казва изгледа и дали го има', () => withWas(async () => {
    const row = () => $$('#preflight .pf-row').find(r => r.querySelector('b').textContent === 'Сцена');
    item('L3').text = 'Не бойте се'; show.cues.forEach(c => { c.items = c.items.filter(i => i.id !== 'L4'); });
    ppPromptInfo = null; setMode('show'); renderLive(); await settleS();
    ok(row().classList.contains('ok') && /Look „Сценка“, Stage 75" – „Сценка 26“/.test(row().textContent), row().textContent);
    Object.assign(show.settings.pp, { stageLayout: 'V7', stageLayoutName: 'Стар' }); renderLive(); await settleS();
    ok(row().classList.contains('bad') && /Stage 75" с изглед „Стар“ го няма/.test(row().textContent), row().textContent);
    Object.assign(show.settings.pp, { stageLayout: 'V2', stageScreen: 'S7' }); renderLive(); await settleS();
    ok(row().classList.contains('bad'), 'екранът го няма: ' + row().textContent);
  }));
  test('Както беше: Настройки – екран, изглед и „както беше“ се избират от списъците', () => withWas(async () => {
    Object.assign(show.settings.pp, { lookEnd: '', lookEndName: '', stageScreen: '', stageScreenName: '', stageLayout: '', stageLayoutName: '' });
    await openSettings('project'); await settleS();
    const s = k => $('#modalBody select[data-k="' + k + '"]'), put = (k, v) => { s(k).value = v; s(k).dispatchEvent(new Event('change')); };
    eq([...s('stageLayout').options].map(o => o.textContent).slice(3, 5).join(), 'Текст · № 1,Текст · № 2', 'еднаквите имена се различават');
    put('stageScreen', 'S1'); put('stageLayout', 'V2'); put('lookEnd', LOOK_WAS);
    const p = show.settings.pp;
    eq([p.stageScreen, p.stageScreenName, p.stageLayout, p.stageLayoutName, p.lookEnd, p.lookEndName].join('|'), 'S1|Stage 75"|V2|Сценка 26|was|както беше');
  }));

  test('Стената се върна: пултът сам показва пак картината, която трябва да е там', async () => {
    const X = 'v1/media/playlist/PL/X/trigger', Y = 'v1/media/playlist/PL/Y/trigger';
    const back = async () => { setPP(false); ppCalls = []; setPP(true); await flush(); await flush(); };
    try {
      await back(); eq(ppCalls.length, 0, 'преди първото GO – стената не се пипа');
      pick(0); GO(); await flush(); await flush(); ok(ppCalls.includes(X));
      await back(); ok(ppCalls.includes(X), 'картина X пак: ' + JSON.stringify(ppCalls));
      ppCalls = []; setPP(true); await flush(); await flush(); eq(ppCalls.length, 0, 'без прекъсване – нищо');
      GO(); await flush(); await flush();                                  // стъпка 2: Y идва на 3-тата секунда
      await back(); ok(ppCalls.includes(X) && !ppCalls.includes(Y), 'преди Y – още X: ' + JSON.stringify(ppCalls));
      tick(3000); await flush(); await flush(); ok(ppCalls.includes(Y));
      await back(); ok(ppCalls.includes(Y) && !ppCalls.includes(X), 'след Y – Y: ' + JSON.stringify(ppCalls));
      item('pY').mediaType = 'video';
      await back(); ok(!ppCalls.some(p => /trigger/.test(p)), 'видео не почва отначало: ' + JSON.stringify(ppCalls));
      item('pY').mediaType = 'image'; show.settings.pp.enabled = false; $('#toasts').innerHTML = '';
      await back(); eq(ppCalls.length, 0, 'стената е изключена – нищо');
      ok(!/Стената се върна/.test($('#toasts').textContent), 'и без съобщение');
    } finally { setPP(null); }
  });
  test('Стената се върна с първата команда след прекъсването – не я праща втори път', async () => {
    try {
      setPP(false); ppCalls = [];
      pick(0); GO(); await flush(); await flush(); await flush();
      eq(ppCalls.filter(p => p === 'v1/media/playlist/PL/X/trigger').length, 1, JSON.stringify(ppCalls));
      eq(ppOnline, true);
    } finally { setPP(null); }
  });
  test('Стената: какво трябва да е там (картина в слой, който не продължава, вече е изчистена)', () => {
    const none = () => false;
    eq(wallAt(0, none), null, 'стъпка 1, преди картината – стената не е ползвана');
    eq(wallAt(0, () => true).id, 'pX');
    eq(wallAt(3, none).id, 'pY', 'стъпка 4 – последната картина преди нея');
    eq(wallAt(6, none).action, 'clearAll', 'след „Изчисти всичко“');
    layerOf(item('pY')).carry = false;
    eq(wallAt(3, none).action, 'clearMedia', 'еднократен слой – изчистена');
  });

  /* ======================= КЛАВИАТУРА / РЕЖИМИ ======================= */
  test('Клавиши: Enter – GO, интервал – пауза, ↓ ↑ – СЛЕДВА, Esc – СТОП', () => {
    pick(0); key('Enter', 'Enter'); eq(live.cue, 0);
    key('ArrowDown', 'ArrowDown'); key('ArrowDown', 'ArrowDown'); eq(standbyIdx(), 3);
    key('ArrowUp', 'ArrowUp'); eq(standbyIdx(), 2); eq(sel.cue, 2, 'и я показва');
    tick(600); key('Space', ' '); ok(live.pausedAt > 0, 'интервал – пауза'); eq(live.cue, 0, 'не пуска стъпка');
    key('Space', ' '); eq(live.pausedAt, 0, 'още веднъж – продължава');
    key('Escape', 'Escape'); eq(transportState(), 'fading');
  });
  test('Задържан Enter не пуска втори път; задържан интервал не мига', () => {
    pick(0); key('Enter', 'Enter'); tick(600); key('Enter', 'Enter', { repeat: true });
    eq(live.cue, 0);
    key('Space', ' '); key('Space', ' ', { repeat: true }); ok(live.pausedAt > 0, 'остава на пауза');
  });
  test('Интервал: когато нищо не върви – GO; докато върви – пауза; след СТОП – пак GO', () => {
    key('Space', ' '); eq(live.cue, 0, 'в началото пуска'); eq(live.pausedAt, 0);
    key('Space', ' '); eq(live.pausedAt, 0, 'веднага след GO второ натискане не спира');
    tick(600); key('Space', ' '); ok(live.pausedAt > 0, 'после е пауза'); eq(live.cue, 0);
    key('Space', ' '); eq(live.pausedAt, 0);
    stopPressed(); tick(3000); eq(transportState(), 'stopped');
    key('Space', ' '); eq(live.cue, 1, 'след СТОП – пак GO'); eq(transportState(), 'running');
  });
  test('Режим Шоу заключва редакцията', () => {
    pick(0); sel.item = 'v1'; setMode('show');
    eq(sel.item, null, 'изборът на елемент се маха'); ok(document.body.classList.contains('show-mode'));
    eq(getComputedStyle($('#insp')).display, 'none', 'Свойства са скрити');
    sel.item = 'v1'; key('Delete', 'Delete'); ok(item('v1'), 'Delete не трие');
    key('KeyZ', 'z', { metaKey: true }); eq(show.cues.length, FIXTURE.cues.length);
    key('KeyE', 'e', { metaKey: true }); eq(mode, 'edit', '⌘E превключва');
  });
  test('Клавиши: ← → сменят СЛЕДВА като ↑ ↓ (Шоу; Редакция без избран блок)', () => {
    try {
      setMode('show'); pick(2);
      key('ArrowRight', 'ArrowRight'); eq(standbyIdx(), 3, '→ – надолу'); eq(sel.cue, 3, 'и я показва');
      key('ArrowRight', 'ArrowRight'); key('ArrowLeft', 'ArrowLeft'); eq(standbyIdx(), 3, '← – нагоре');
      setMode('edit'); pick(1); sel.item = null;
      key('ArrowRight', 'ArrowRight'); eq(standbyIdx(), 2, 'Редакция без блок – също');
      pick(0); sel.item = 'v1'; key('ArrowRight', 'ArrowRight'); eq(standbyIdx(), 0, 'с избран блок – не сменя СЛЕДВА'); ok(item('v1').start > 2, '…а мести блока');
    } finally { setMode('edit'); }
  });
  test('Режим Редакция: ← → мести, Delete трие, ⌘Z връща', () => {
    pick(0); sel.item = 'v1'; const st = snapStep();
    key('ArrowRight', 'ArrowRight'); near(item('v1').start, 2 + st, 1e-9, '→ – едно деление на мрежата');
    key('Delete', 'Delete'); ok(!item('v1'), 'изтрит');
    key('KeyZ', 'z', { metaKey: true }); ok(item('v1'), 'върнат'); near(item('v1').start, 2 + st, 1e-9);
    key('KeyZ', 'z', { metaKey: true }); eq(item('v1').start, 2);
  });

  /* ======================= РЕДАКЦИЯ ======================= */
  test('Пренареждане пази коя стъпка върви', () => {
    pick(1); GO();
    moveCueTo(1, 4);
    eq(show.cues[live.cue].id, 'c1', 'върви си „Деца“'); eq(idx('c1'), 3);
    undo(); eq(idx('c1'), 1); eq(live.cue, 1);
  });
  test('Нова / дублирай / изтрий стъпка + отмяна', () => {
    const n = show.cues.length;
    pick(0); addCue(); eq(show.cues.length, n + 1); eq(sel.cue, 1);
    duplicateCue(); eq(show.cues.length, n + 2); ok(show.cues[2].name.includes('копие'));
    deleteCue(sel.cue); eq(show.cues.length, n + 1);
    undo(); undo(); undo(); eq(show.cues.length, n);
  });
  test('Влачене на стъпка в списъка я пренарежда', () => {
    const row0 = $('#cues .cue[data-i="0"]'), row3 = $('#cues .cue[data-i="3"]');
    const r0 = row0.getBoundingClientRect(), r3 = row3.getBoundingClientRect();
    row0.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientX: r0.left + 50, clientY: r0.top + 5, bubbles: true }));
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: r0.left + 50, clientY: r3.top + r3.height * 0.8, bubbles: true }));
    document.dispatchEvent(new PointerEvent('pointerup', { clientX: r0.left + 50, clientY: r3.top + r3.height * 0.8, bubbles: true }));
    eq(show.cues[3].id, 'c0', '„Начало“ е след „След песента“');
  });
  const dragBy = (id, secs, extra = {}) => {
    const b = $('#timeline .blk[data-id="' + id + '"]'), r = b.getBoundingClientRect();
    const y = r.top + 5, x = r.left + 5;
    b.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientX: x, clientY: y, bubbles: true, pointerId: 1 }));
    b.dispatchEvent(new PointerEvent('pointermove', Object.assign({ clientX: x + secs * pps, clientY: y, bubbles: true, pointerId: 1 }, extra)));
    b.dispatchEvent(new PointerEvent('pointerup', { clientX: x + secs * pps, clientY: y, bubbles: true, pointerId: 1 }));
  };
  test('Влачене на блок мести началото му (по мрежата на мащаба)', () => {
    pick(0); const st = snapStep();
    dragBy('v1', 3.2); near(item('v1').start, Math.round((2 + 3.2) / st) * st, 1e-6, 'залепва през ' + st + ' сек');
    undo(); eq(item('v1').start, 2);
  });
  test('Залепване: колкото по-близо, толкова по-фино – до стотни; Alt – без залепване', () => {
    pick(0); zoomManual = true;
    pps = 30; renderTimeline(); eq(snapStep(), 0.5, 'отдалече – 0,5 сек');
    dragBy('v1', 3.13); eq(item('v1').start, 5);
    pps = 300; renderTimeline(); eq(snapStep(), 0.05, 'по-близо – 0,05 сек');
    dragBy('v1', 0.337); eq(item('v1').start, 5.35);
    pps = 900; renderTimeline(); eq(snapStep(), 0.01, 'най-близо – стотни');
    dragBy('v1', 0.0712); eq(item('v1').start, 5.42);
    ok(/0:05\.42/.test($('#timeline .blk[data-id="v1"] .bs').textContent), 'на блока пише 0:05.42');
    pps = 30; renderTimeline();
    dragBy('v1', 0.37, { altKey: true }); eq(item('v1').start, 5.79, 'с Alt – точно, без мрежата');
    ok(maxPps(curCue()) >= 800, 'мащабът стига до стотни');
    pps = 600; renderTimeline();
    ok([...$$('#timeline .ruler .tick')].some(t => /\./.test(t.textContent)), 'линийката показва части от секундата');
  });
  test('Блок, пуснат върху стъпка вляво, отива в нея', () => {
    pick(0);
    const b = $('#timeline .blk[data-id="v1"]'), r = b.getBoundingClientRect();
    const row = $('#cues .cue[data-i="3"]'), rr = row.getBoundingClientRect();
    ok(rr.bottom <= innerHeight && rr.top >= 0, 'редът се вижда на екрана');
    b.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientX: r.left + 5, clientY: r.top + 5, bubbles: true, pointerId: 1 }));
    b.dispatchEvent(new PointerEvent('pointermove', { clientX: rr.left + 60, clientY: rr.top + rr.height / 2, bubbles: true, pointerId: 1 }));
    b.dispatchEvent(new PointerEvent('pointerup', { clientX: rr.left + 60, clientY: rr.top + rr.height / 2, bubbles: true, pointerId: 1 }));
    ok(show.cues[3].items.some(i => i.id === 'v1'), 'в стъпка 4'); ok(!show.cues[0].items.some(i => i.id === 'v1'), 'не е в стъпка 1');
    eq(item('v1').start, 2, 'запазва секундата си');
  });
  test('Двоен клик в празен ред добавя елемент', () => {
    pick(2);
    const tr = $('#timeline .lane[data-layer="L-voice"] .track'), r = tr.getBoundingClientRect();   // ред „Гласове“
    tr.dispatchEvent(new MouseEvent('dblclick', { clientX: r.left + 4 * pps, clientY: r.top + 5, bubbles: true }));
    const v = show.cues[2].items.find(i => i.layer === 'L-voice'); ok(v, 'нов глас'); eq(v.type, 'audio'); eq(v.loop, false); eq(v.start, 4); eq(sel.item, v.id);
    const tt = $('#timeline .lane[data-layer="L-text"] .track'), rt = tt.getBoundingClientRect();
    tt.dispatchEvent(new MouseEvent('dblclick', { clientX: rt.left + 2 * pps, clientY: rt.top + 5, bubbles: true }));
    eq(show.cues[2].items.find(i => i.layer === 'L-text').type, 'line', 'в текстов слой – реплика');
  });
  test('Бутоните „Добави“ слагат елемент след последния в реда', () => {
    pick(0); addItemFromBar('L-voice');
    const vs = show.cues[0].items.filter(i => i.layer === 'L-voice'); eq(vs.length, 2); eq(vs[1].start, 10.5);
    addItemFromBar('text'); eq(show.cues[0].items.filter(i => i.type === 'line' && i.layer === 'L-text').length, 1, '„Реплика“ – в текстовия слой');
    selectLayer('L-voice'); addItemFromBar('audio');
    eq(show.cues[0].items.filter(i => i.layer === 'L-voice').length, 3, '„Звук“ при избран слой „Гласове“ – в него');
    sel.layer = null; sel.item = null; addItemFromBar('audio'); eq(show.cues[0].items.filter(i => i.layer === 'L-music').length, 2, 'иначе – в първия аудио слой');
  });

  /* ======================= ВРЪЗКИ / СВОЙСТВА ======================= */
  test('Връзки: докъде звучи музиката и какво е на екрана', () => {
    const cx = showContext();
    eq(cx[0].end.music.id, 'mA'); eq(cx[1].end.music.id, 'mA'); eq(cx[2].end.music.id, 's1', 'песента е в слоя „Музика“ – сменя я');
    eq(cx[3].end.music.id, 'mB'); eq(cx[4].prev.music.id, 'mB'); eq(cx[4].go.music, null, '„без музика“');
    eq(cx[2].end.screen.id, 'pY'); eq(cx[5].end.screen, null, 'изчистено');
    eq(cx[2].go.musicFrom, 0, 'музика А идва от стъпка 1');
  });
  test('Свойства на музика: „звучи в стъпки 1–2, спира в 3“', () => {
    pick(0); sel.item = 'mA'; renderInspector();
    const t = $('#insp').textContent;
    ok(t.includes('Звучи в стъпки 1–2'), t.slice(0, 300)); ok(t.includes('Спира в 3. Песен'), 'причина');
  });
  test('Свойства на стъпка: какво звучи и какво е на екрана при GO', () => {
    pick(2); renderInspector();
    const t = $('#insp').textContent;
    ok(t.includes('„Музика А“') && t.includes('стъпка 1'), 'музика'); ok(t.includes('„Картина Y“') && t.includes('стъпка 2'), 'екран');
  });
  const rail = (i, L) => $('#cues .cue[data-i="' + i + '"] .rail[data-layer="' + L + '"]');
  test('Релсата на музиката в списъка', () => {
    eq(rail(0, 'L-music').className, 'rail start');
    eq(rail(1, 'L-music').className, 'rail thru');
    eq(rail(2, 'L-music').className, 'rail thru dot', 'песента сменя музиката');
    eq(rail(4, 'L-music').className, 'rail end', '„спира при GO“');
    ok(/Музика „Музика А“ започва тук/.test(rail(0, 'L-music').title), rail(0, 'L-music').title);
  });
  test('Релси: по една за всеки слой, който продължава и има нещо – картината също', () => {
    eq([...$$('#cues .cue[data-i="0"] .rail')].map(r => r.dataset.layer).join(), 'L-music,L-screen', '„Гласове“ не продължава');
    eq(['start', 'thru dot', 'thru', 'thru', 'thru', 'end', ''].map((c, i) => rail(i, 'L-screen').className.replace('rail', '').trim()).join('|'),
      'start|thru dot|thru|thru|thru|end|', '„Картина X“ → „Картина Y“ (точка) → … → „Изчисти“ (кръгче)');
    ok(/Екран „Картина Y“ започва тук/.test(rail(1, 'L-screen').title), rail(1, 'L-screen').title);
    ok(rail(0, 'L-screen').getBoundingClientRect().left > rail(0, 'L-music').getBoundingClientRect().right - 1, 'една до друга');
    const num = $('#cues .cue[data-i="0"] .num').getBoundingClientRect().left;
    ok(num > rail(0, 'L-screen').getBoundingClientRect().right, 'номерът не е върху релсите');
    // втори екранен слой с видео в стъпка 4 – трета релса; картината от „Екран“ спира там (ProPresenter показва едно нещо)
    show.layers.splice(2, 0, Object.assign(makeLayer('screen', { name: 'Екран 2' }), { id: 'L-two' }));
    edit(() => show.cues[3].items.push(Object.assign(newItem('pp', 0, 'L-two'), { action: 'media', target: 'V', targetName: 'Видео V', mediaType: 'video' })));
    eq([...$$('#cues .cue[data-i="0"] .rail')].map(r => r.dataset.layer).join(), 'L-music,L-two,L-screen');
    eq(rail(3, 'L-two').className, 'rail start'); eq(rail(3, 'L-screen').className, 'rail end', 'видеото сменя картината на стената');
    ok($('#cues .cue[data-i="0"] .num').getBoundingClientRect().left > rail(0, 'L-screen').getBoundingClientRect().right, 'мястото расте с релсите');
    undo();
  });
  test('Релсата е в цвета на слоя „Музика“ и се сменя с него', () => {
    const M = primaryMusic(), was = M.color, col = () => getComputedStyle(rail(0, 'L-music'), '::after').backgroundColor;
    eq(rail(0, 'L-music').style.getPropertyValue('--c'), M.color);
    const hex = c => 'rgb(' + [1, 3, 5].map(k => parseInt(c.slice(k, k + 2), 16)).join(', ') + ')';
    eq(col(), hex(M.color), 'точката е в цвета на слоя');
    selectLayer(M.id); renderInspector();
    const other = LAYER_COLORS.find(c => c !== M.color);
    $('#insp .swatches .sw[data-c="' + other + '"]').click();
    eq(M.color, other); eq(col(), hex(other), 'смени се заедно със слоя');
    undo(); eq(col(), hex(was), 'и се връща с ⌘Z');
  });
  test('„Какво липсва“: реплика без запис за резерва не липсва (децата говорят на микрофон); ПРИМЕР – да', () => {
    let r = readiness();
    eq(r.filter(x => x.kind === 'backup').length, 0, 'Йосиф и Ангел нямат запис – това е нормално');
    eq(r.filter(x => x.kind === 'rec').length, 0);
    ok(!/резервни/.test($('#readyPill').textContent), $('#readyPill').textContent);
    item('L2').backup = 'Деца (бекъп)/ПРИМЕР – Йосиф.m4a'; r = readiness();
    eq(r.filter(x => x.kind === 'backup').length, 1, 'примерният запис се брои');
  });
  test('Индикатори: ProPresenter и изход', () => {
    renderTop(); ok($('#ppPill').textContent.includes('ВКЛ')); ok($('#ppPill').classList.contains('warn'), 'на пробния адрес – жълто, не зелено');
    show.settings.pp.enabled = false; renderTop(); ok($('#ppPill').classList.contains('off'));
  });
  test('Пробният адрес личи: „ПРОБА“ горе, в заглавието, на ProPres и на „Започни“', () => {
    renderTop();
    ok(document.body.classList.contains('test-mode'));
    const tag = $('#top #testTag'); ok(tag, 'знак ПРОБА'); eq(tag.textContent, 'ПРОБА');
    ok(!/[?&]test/.test(tag.getAttribute('href')), 'води към истинския пулт: ' + tag.getAttribute('href'));
    ok(/проба – не праща/.test($('#ppPill').textContent), $('#ppPill').textContent);
    ok(/^ПРОБА – /.test(pageTitle('X')), 'заглавието на прозореца');
    const ov = h('div', { id: 'startOverlay' }, h('div', { class: 'start-box' }, h('button', { id: 'btnStart' }, 'Започни')));   // истинският вече е махнат след „Започни“
    document.body.append(ov); markTestMode();
    ok(/ПРОБЕН АДРЕС/.test(ov.textContent), 'и на екрана „Започни“'); eq($$('#testTag').length, 1, 'знакът е един');
    ov.remove();
    const u = new URL('http://h/?test=run&p=Сценка'); eq((u.searchParams.delete('test'), u.pathname + u.search), '/?p=%D0%A1%D1%86%D0%B5%D0%BD%D0%BA%D0%B0');
  });

  /* ======================= ОТМЯНА (⌘Z) ======================= */
  test('Бутоните ↶ ↷: отменят и връщат, неактивни когато няма какво', () => {
    ok($('#btnUndo').disabled && $('#btnRedo').disabled, 'в началото са неактивни');
    const n0 = show.cues[0].items.length; pick(0); addItemFromBar('screen');
    ok(!$('#btnUndo').disabled, '↶ става активен');
    $('#btnUndo').click(); eq(show.cues[0].items.length, n0, 'отменено');
    ok(!$('#btnRedo').disabled, '↷ става активен');
    $('#btnRedo').click(); eq(show.cues[0].items.length, n0 + 1, 'върнато');
  });
  test('⌘Z отменя промяна в поле на Свойства', () => {
    pick(1); renderInspector();
    const inp = $('#insp input[type=text]');                 // „Име на стъпката“
    inp.dispatchEvent(new Event('focus')); inp.value = 'Ново име'; inp.dispatchEvent(new Event('input')); inp.dispatchEvent(new Event('change'));
    eq(show.cues[1].name, 'Ново име');
    key('KeyZ', 'z', { metaKey: true }); eq(show.cues[1].name, 'Деца');
    key('KeyZ', 'z', { metaKey: true, shiftKey: true }); eq(show.cues[1].name, 'Ново име');
  });
  test('⌘Z отменя дължина (влачене на десния край)', () => {
    pick(0);
    const b = $('#timeline .blk[data-id="v1"]'), rz = b.querySelector('.rz'), r = rz.getBoundingClientRect();
    rz.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientX: r.left + 2, clientY: r.top + 5, bubbles: true, pointerId: 1 }));
    b.dispatchEvent(new PointerEvent('pointermove', { clientX: r.left + 2 - 3 * pps, clientY: r.top + 5, bubbles: true, pointerId: 1 }));
    b.dispatchEvent(new PointerEvent('pointerup', { clientX: r.left + 2 - 3 * pps, clientY: r.top + 5, bubbles: true, pointerId: 1 }));
    eq(item('v1').to, 5, 'гласът е скъсен до 5 сек');
    undo(); eq(item('v1').to, undefined);
  });
  test('⌘Z не пипа управлението на живо (нива, изход, ProPresenter)', () => {
    pick(0); addItemFromBar('L-voice');
    prefs.master = 0.4; show.settings.layerVol['L-music'] = 0.3; prefs.sinkName = 'Друг изход'; togglePP();
    eq(show.settings.pp.enabled, false);
    eq(undoStack.length, 1, 'включването на ProPresenter не е стъпка за отмяна');
    undo();
    eq(prefs.master, 0.4); eq(show.settings.layerVol['L-music'], 0.3, 'силата на слоя остава'); eq(prefs.sinkName, 'Друг изход'); eq(show.settings.pp.enabled, false);
    eq(show.cues[0].items.filter(i => i.layer === 'L-voice').length, 1, 'но добавеният глас е отменен');
  });
  test('⌘Z докато върви: следващите елементи на стъпката пак тръгват', () => {
    pick(0); GO();
    sel.cue = 0; addItemFromBar('audio'); undo();               // смяна на обектите по време на стъпката
    tick(2000); ok(pbOf('v1'), 'гласът тръгва навреме след отмяната');
  });
  test('⌘Z докато детето говори: репликата остава активна, B пуска нейния запис', () => {
    pick(1); GO(); tick(1000);
    const id = live.activeLine?.id; ok(id, 'има активна реплика');
    sel.cue = 1; addItemFromBar('L-voice'); undo();
    eq(live.activeLine.id, id); ok(live.activeLine === findItem(id), 'сочи към новите данни');
    ok($('#liveLines .lrow.active'), 'още е маркирана в СЕГА');
  });
  test('В режим Шоу ↶ ↷ ги няма, ⌘Z не прави нищо', () => {
    pick(0); addItemFromBar('L-voice'); setMode('show');
    eq($('#btnUndo').offsetParent, null, 'бутонът не се вижда');
    undo(); eq(show.cues[0].items.filter(i => i.layer === 'L-voice').length, 2, 'нищо не е отменено');
  });

  /* ======================= ЦВЕТОВЕ ПО ВИД ======================= */
  test('Приглушен цвят по слой: блокове, знаци, реплики; смяната на цвета на слоя се вижда навсякъде', () => {
    pick(0);
    const css = getComputedStyle(document.documentElement);
    const rgb = v => { const d = document.createElement('i'); d.style.color = v; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; };
    eq(getComputedStyle($('#timeline .blk[data-id="mA"]')).borderLeftColor, rgb(layerById('L-music').color), 'музиката – синкав ръб');
    eq(getComputedStyle($('#timeline .blk[data-id="v1"]')).borderLeftColor, rgb(layerById('L-voice').color), 'гласът – лавандула');
    eq(getComputedStyle($('#cues .cue[data-i="0"] .ic b')).color, rgb(layerById('L-music').color), 'знакът в списъка');
    selectLayer('L-voice'); $('#insp .swatches .sw[data-c="#bb8aa0"]').click();
    eq(layerById('L-voice').color, '#bb8aa0');
    eq(getComputedStyle($('#timeline .blk[data-id="v1"]')).borderLeftColor, rgb('#bb8aa0'), 'новият цвят – в блока');
    undo(); eq(layerById('L-voice').color, '#9d8cc0', '⌘Z връща цвета');
    pick(1); GO(); ok($('#liveLines .lrow.kid'), 'репликите са маркирани като деца');
    // ярките цветове за състояние си остават различни от приглушените
    ok(css.getPropertyValue('--go').trim() !== css.getPropertyValue('--c-pp').trim());
  });

  /* ---- картата на зеленото и червеното: какво значи всяко и кое се обръща ---- */
  const hueOf = c => { const m = c.match(/[\d.]+/g).map(Number), [r, g, b] = m, x = Math.max(r, g, b), n = Math.min(r, g, b), d = x - n; if (d < 12) return 'сиво';
    const h = (x === r ? ((g - b) / d + 6) % 6 : x === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60; return h < 12 || h > 345 ? 'червено' : h < 34 ? 'оранжево' : h < 60 ? 'жълто' : h > 95 && h < 165 ? 'зелено' : 'друго ' + Math.round(h); };
  const withColors = (v, f) => { const was = prefs.colors; prefs.colors = v; applyColors(); try { return f(); } finally { prefs.colors = was; applyColors(); } };
  test('Цветове: GO и „върви“ се обръщат със СТОП; „наред“ и триенето – не; проблемът никога не е с цвета на „върви“', () => {
    pick(0); GO();
    const made = [], mk = (cls, inner = '', tag = 'div') => { const d = document.createElement(tag); d.className = cls; d.innerHTML = inner; document.body.append(d); made.push(d); return d; };
    const alarm = $('#alarm'), S = (e, p = 'color', ps) => { ok(e, 'няма такъв елемент'); return hueOf(getComputedStyle(e, ps)[p]); };
    const look = () => ({
      go: [S($('#btnGo'), 'backgroundColor'), S($('#btnGo'), 'borderTopColor'), S($('#nowBox'), 'borderTopColor'), S($('#nowState'), 'backgroundColor'), S($('.cue.running'), 'backgroundColor', '::before'), S($('.cue.running .tag.run'), 'backgroundColor'), S($('#playhead'), 'backgroundColor'), S($('#phHandle'), 'backgroundColor', '::after'), S($('#strip .ph'), 'backgroundColor'), S(mk('blk on'), 'borderTopColor'), S(mk('scr', '<b class="pic"><i class="bar"></i></b>').querySelector('.bar'), 'backgroundColor')],
      stop: [S($('#btnStop'), 'backgroundColor'), S($('#btnStop'), 'borderTopColor'), S($('#btnStop'))],
      ok: [S(mk('chip ok', '<i class="led"></i>').firstChild, 'backgroundColor'), S(mk('pf-row ok', '<i class="led"></i>').firstChild, 'backgroundColor'), S(mk('pf-sum ok')), S(mk('proj cur'), 'borderLeftColor')],
      bad: [S(mk('chip bad'), 'borderTopColor'), S(mk('pf-row bad', '<i class="led"></i>').firstChild, 'backgroundColor'), S(mk('toast'), 'borderTopColor'), S(mk('save bad')), S(mk('blk missing'), 'borderTopColor'), S(alarm, 'backgroundColor'), S($('#focusWarn'), 'backgroundColor')],
      del: [S(mk('danger', '', 'button'))], next: [S(mk('next-box'), 'borderTopColor')],
    });
    const one = (l, want, what) => l.forEach((x, i) => eq(x, want, what + ' № ' + (i + 1)));
    try {
      for (const [v, go, stop, bad] of [['', 'зелено', 'червено', 'червено'], ['air', 'червено', 'зелено', 'оранжево']]) withColors(v, () => {
        const L = look(), m = v ? 'обърнати: ' : 'основни: ';
        one(L.go, go, m + 'върви/GO'); one(L.stop, stop, m + 'СТОП'); one(L.ok, 'зелено', m + 'наред'); one(L.bad, bad, m + 'проблем'); one(L.del, 'червено', m + 'триене'); one(L.next, 'жълто', m + 'следва');
        ok(L.bad[0] !== L.go[0], m + 'проблемът не прилича на „върви“');
      });
    } finally { made.forEach(d => d.remove()); }
  });
  test('Цветове: Настройки → Програма – сменят се веднага и се пазят за компютъра; помощта казва кое какво е', async () => {
    const k0 = prefsOk, p0 = SAVE.put, t0 = SAVE.test, was = prefs.colors, sent = [];
    reset(); prefsOk = true; prefs.colors = ''; applyColors(); SAVE.test = true; SAVE.put = async (u, o) => { sent.push([u, JSON.parse(o.body).colors]); return { ok: true, json: async () => ({ ok: true }) }; };
    try {
      await openSettings('program');
      const s = $('#modalBody [data-k="colors"]'); ok(s, 'има избор'); eq([...s.options].map(o => o.value).join('|'), '|air'); eq(s.value, '', 'основните си остават, докато човек не избере');
      s.value = 'air'; s.dispatchEvent(new Event('change'));
      eq(document.documentElement.dataset.colors, 'air', 'веднага'); await savePrefs(true); eq(sent.pop().join(), '/api/prefs,air', 'записано за компютъра');
      openHelp(); const red = LANG === 'bg' ? 'Червено – върви' : 'Red – runs'; ok($('#modalBody').textContent.includes(red), 'помощта – за обърнатите');
      prefs.colors = ''; applyColors(); eq(document.documentElement.dataset.colors, ''); openHelp(); ok(!$('#modalBody').textContent.includes(red), 'помощта – за основните');
      prefs.colors = 'xx'; applyColors(); eq(document.documentElement.dataset.colors, '', 'непознато – основните');
    } finally { prefsOk = k0; prefs.colors = was; applyColors(); SAVE.put = p0; SAVE.test = t0; closeModal(); reset(); }
  });

  /* ======================= АУДИО ИЗХОД ======================= */
  test('Изход: намира се по име, а иначе пише ясно накъде отива звукът', () => {
    const W = 'Studio 24c', hidden = [{ deviceId: 'x', label: '' }];
    let r = outDecision(W, [{ deviceId: 'd1', label: 'Studio 24c (1234:abcd)' }], null);
    eq(r.ok, true); eq(r.deviceId, 'd1'); eq(r.name, 'Studio 24c');
    r = outDecision(W, hidden, { ok: true, outputs: ['Studio 24c', 'Samsung TV'], defaultOutput: 'Studio 24c' });
    eq(r.ok, true, 'без имена, но системният изход е Studio 24c → зелено'); eq(r.deviceId, '');
    r = outDecision(W, hidden, { ok: true, outputs: ['Studio 24c', 'Samsung TV'], defaultOutput: 'Samsung TV' });
    eq(r.ok, false, 'системният изход е телевизорът → червено'); ok(/Samsung TV/.test(r.name), r.name);
    ok(/Системни настройки → Звук/.test(r.hint) && /иконата/.test(r.hint), 'казва какво да се направи');
    r = outDecision(W, hidden, { ok: true, outputs: ['Samsung TV'], defaultOutput: 'Samsung TV' });
    ok(!r.ok && /НЕ Е СВЪРЗАН/.test(r.name) && /кабел/.test(r.hint), 'откачен интерфейс');
    r = outDecision(W, [{ deviceId: 'y', label: 'Samsung TV' }], { ok: true, outputs: ['Studio 24c', 'Samsung TV'], defaultOutput: 'Samsung TV' });
    ok(!r.ok && /НЕ Е НАМЕРЕН/.test(r.name), 'браузърът вижда имената, но не и него');
  });

  /* ======================= ПРОЕКТИ ======================= */
  const NOW = Date.now() / 1000;
  const PLIST = { root: '/Users/x/Documents/Пулт за сценки/Проекти', current: 'Рождество', folders: ['Аудио'], projects: [
    { name: 'Рождество', cues: 28, audioFiles: 14, audioBytes: 9e7, modified: NOW },
    { name: 'Великден', cues: 0, audioFiles: 0, audioBytes: 0, modified: NOW - 86400 * 3 }] };
  const settle = async (n = 4) => { for (let i = 0; i < n; i++) await flush(); };
  test('Проект: файловете и сценарият вървят към проекта на този прозорец', () => {
    PROJECT = 'Великден 2027';
    const q = 'p=' + encodeURIComponent('Великден 2027');
    ok(mediaUrl('Музика/фон.mp3').endsWith('?' + q), mediaUrl('Музика/фон.mp3'));
    eq(withP('/api/media'), '/api/media?' + q);
    eq(withP('/api/x?a=1'), '/api/x?a=1&' + q);
    renderAll(); eq($('#showTitle').textContent, 'Великден 2027', 'името на проекта горе');
    pick(0); GO(); tick(500);
    ok(pbOf('mA') && !pbOf('mA').el.error, 'музиката тръгва и с проект в адреса');
  });
  /* ---------- настройки: „Програма“ (този компютър, всички проекти) и „Проект“ – отделно ---------- */
  function capturePuts() {
    const puts = []; SAVE.test = true;
    SAVE.put = (url, init) => { puts.push({ url, body: JSON.parse(init.body) }); return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, rev: 'r', saved: '12:00' }) }); };
    return puts;
  }
  test('Настройки на табове: „Проект“ · „Програма“ · „Версии“ – всяко поле в своя таб, видим е само единият', async () => {
    prefs.sinkName = 'Studio 24c';
    const pane = k => $('#modalBody .set-panel[data-tab="' + k + '"]'), tabs = () => $$('#modalBody .set-tabs [role=tab]');
    const vis = () => $$('#modalBody .set-panel').filter(x => !x.hidden).map(x => x.dataset.tab).join();
    setTab = 'project'; await openSettings(); await flush();
    eq(tabs().map(b => b.querySelector('b').textContent).join(), 'Проект,Програма,Версии');
    ok(tabs()[0].textContent.includes(PROJECT || show.title), 'табът на проекта казва кой е проектът');
    eq(vis(), 'project', 'отваря се на проекта');
    ok(tabs()[0].classList.contains('on') && tabs()[0].getAttribute('aria-selected') === 'true', 'избраният таб се вижда');
    const prog = pane('program').textContent, proj = pane('project').textContent;
    ok(/Изход/.test(prog) && /Адрес/.test(prog) && /Порт/.test(prog) && /Общо/.test(prog) && /Папка на програмата/.test(prog), 'изходът, Общо, адресът и папката – в програмата');
    ok(/Приглушаване/.test(proj) && /Преливане/.test(proj) && /Пултът я управлява/.test(proj) && /Stage Message/.test(proj), 'приглушаване, преливане, стена и суфльор – в проекта');
    ok(!/Изход|Адрес|Папка/.test(proj) && !/Приглушаване|управлява|Stage Message/.test(prog), 'нищо не е в два таба');
    ok(/Върни по-стара/.test(pane('versions').textContent) && !/Върни по-стара/.test(proj + prog), 'версиите – в своя таб');
    tabs()[1].click(); eq(vis(), 'program', 'клик на таба – показва него');
    ok(tabs()[1].classList.contains('on') && !tabs()[0].classList.contains('on'));
    closeModal(); await openSettings(); eq(vis(), 'program', 'помни последния таб');
    closeModal(); await openSettings('project'); eq(vis(), 'project', 'може и направо на таб');
    closeModal(); $('#outPill').click(); await flush(); eq(vis(), 'program', 'изходът горе → „Програма“');
    ok(!$('#modalBody .ver-lock'), 'в Редакция, без да върви – версиите не са заключени');
    closeModal(); setTab = 'versions'; setMode('show'); await openSettings(); await flush();
    eq(tabs().map(b => b.querySelector('b').textContent).join(), 'Проект,Програма,Версии', 'и в Шоу всичко е там – нищо не се крие');
    eq(vis(), 'versions', 'отваря се на последния таб');
    ok(/само се разглеждат/.test(pane('versions').textContent) && /Редакция/.test(pane('versions').textContent), 'в Шоу казва защо връщането е заключено');
    ok(btn('Запази версия…', '#modalBody') && btn('Върни по-стара…', '#modalBody'), 'бутоните са там');
    closeModal(); await openSettings('нещо'); eq(vis(), 'project', 'непознат таб – първият');
    closeModal(); setTab = 'project';
  });
  test('Настройки на програмата: изходът, адресът и Общо се записват отделно (/api/prefs), не в проекта', async () => {
    const puts = capturePuts();
    prefs.sinkName = 'Studio 24c';
    await openSettings(); await flush();
    const out = $('#modalBody select[data-k="sinkName"]'); out.value = ''; out.dispatchEvent(new Event('change'));
    tick(500); await flush(); await flush();
    let pr = puts.filter(x => x.url === '/api/prefs');
    ok(pr.length === 1 && pr[0].body.sinkName === '', 'изходът се записва в програмата: ' + JSON.stringify(puts));
    puts.length = 0;
    const host = $('#modalBody input[data-k="host"]'); host.value = ' 10.0.0.7 '; host.dispatchEvent(new Event('change'));
    tick(500); await flush(); await flush();
    pr = puts.filter(x => x.url === '/api/prefs');
    ok(pr.length === 1 && pr[0].body.pp.host === '10.0.0.7', 'адресът – в програмата, без интервалите: ' + JSON.stringify(puts));
    ok(!('sinkName' in show.settings) && !('host' in show.settings.pp), 'не и в проекта: ' + JSON.stringify(show.settings));
    closeModal(); puts.length = 0;
    const m = $('#lvMaster'); m.value = 0.8; m.dispatchEvent(new Event('input')); m.dispatchEvent(new Event('change'));
    tick(500); await flush(); await flush();
    eq(prefs.master, 0.8);
    ok(puts.some(x => x.url === '/api/prefs' && x.body.master === 0.8), 'Общо – в програмата: ' + JSON.stringify(puts));
    ok(!puts.some(x => /\/api\/show/.test(x.url) && 'master' in x.body.settings), 'не в сценария');
  });
  test('Стари проекти: изходът, Общо и адресът на ProPresenter се махат от проекта (вече са на програмата)', () => {
    Object.assign(show.settings, { sinkName: 'X', master: 0.5, follow: true }); Object.assign(show.settings.pp, { host: '1.2.3.4', port: 1 });
    normalize();
    ok(!['sinkName', 'master', 'follow'].some(k => k in show.settings) && !('host' in show.settings.pp) && !('port' in show.settings.pp), JSON.stringify(show.settings));
    eq(show.settings.duck, 0.35, 'на проекта остават');
    eq(prefs.sinkName, '', 'програмата не се пипа от проекта');
  });
  test('Стар сървър (без настройки на програмата): нищо не се губи – остават в проекта', async () => {
    const puts = capturePuts();
    prefsOk = false;
    Object.assign(show.settings, { sinkName: 'Studio 24c', master: 1.2 }); Object.assign(show.settings.pp, { host: '10.0.0.5', port: 50001 });
    normalize();
    eq(prefs.sinkName, 'Studio 24c'); eq(prefs.master, 1.2); eq(prefs.pp.port, 50001, 'взема ги от проекта');
    eq(show.settings.sinkName, 'Studio 24c', 'и не ги маха от проекта');
    prefs.master = 0.9; savePrefs(); tick(600); await flush(); await flush();
    ok(!puts.some(x => x.url === '/api/prefs'), 'не праща към стария сървър');
    ok(puts.some(x => /\/api\/show/.test(x.url) && x.body.settings.master === 0.9), 'записва се в проекта, както преди');
  });

  test('Стар сървър: „Започни“ и „Преди началото“ казват какво да направиш – иконата, пътя, файловете, „Покажи папката“', async () => {
    try { localStorage.removeItem(FOLDER_KEY); } catch {}
    const ov = h('div', { id: 'startOverlay' }, h('div', { class: 'start-box' }, h('button', { id: 'btnStart' }, 'Започни')));   // истинският вече е махнат
    document.body.append(ov);
    try {
      const calls = [];
      window.__srvMock = (path, body, method) => { calls.push(method + ' ' + path); return path === '/api/version' ? Promise.resolve({ code: 'a', fresh: false, folder: '/Програма/Пулт', start: 'Старт сценка.command', stop: 'Спри сценка.command' }) : Promise.resolve({ ok: true }); };
      await checkServer();
      const t = () => ($('#startOverlay .srv-note') || {}).textContent || '';
      ok(/по-стара версия/.test(t()) && /от десктопа/.test(t()) && /\/Програма\/Пулт/.test(t()) && /„Спри сценка“, после „Старт сценка“/.test(t()), t());
      btn('Покажи папката', '#startOverlay').click(); await flush();
      ok(calls.includes('POST /api/reveal-app'), 'отваря папката на програмата: ' + JSON.stringify(calls));
      setMode('show'); renderLive();
      const row = $$('#preflight .pf-row').find(r => r.querySelector('b').textContent === 'Сървър');
      ok(row && row.classList.contains('warn') && /стара версия/.test(row.textContent), 'и в „Преди началото“');
      btn('Как?', '#preflight').click(); ok(modalOpen() && /„Спри сценка“/.test($('#modalBody').textContent), '„Как?“ показва същото');
      closeModal();
      window.__srvMock = () => Promise.reject(new Error('грешка 404'));
      await checkServer();
      ok(/по-стара версия/.test(t()) && !btn('Покажи папката', '#startOverlay'), 'съвсем стар сървър (без версия) – пак казва, само без бутона');
      ok(/\/Програма\/Пулт/.test(t()) && /⌘⇧G/.test(t()), 'и пак пише пътя (запомнен от предишния сървър) и как да го отвориш: ' + t());
      ok(/Настройки → Програма/.test(t()), 'казва къде са винаги пътят и бутонът');
      window.__srvMock = () => Promise.resolve({ fresh: true, folder: '/x' });
      prefsOk = false; await checkServer(); ok(t(), 'сървър без настройки на програмата – също стар');
      prefsOk = true; await checkServer(); ok(!$('#startOverlay .srv-note'), 'нов сървър – нищо');
      renderLive(); ok(!$$('#preflight .pf-row').some(r => r.querySelector('b').textContent === 'Сървър'), 'и в „Преди началото“ – нищо');
    } finally { ov.remove(); }
  });

  test('Настройки → Програма: „Папка на програмата“ – пътят и „Покажи папката“ (и при стар сървър – запомненият път)', async () => {
    try { localStorage.removeItem(FOLDER_KEY); } catch {}
    const calls = [];
    window.__srvMock = (path, body, method) => { calls.push(method + ' ' + path); return path === '/api/version' ? Promise.resolve({ fresh: true, folder: '/Програма/Пулт' }) : Promise.resolve({ ok: true }); };
    await openSettings(); await flush(); await flush();
    const sec = [...$('#modalBody .set-panel[data-tab="program"]').children].find(x => /Папка на програмата/.test(x.textContent));
    ok(sec, 'в таба „Програма“');
    ok(/\/Програма\/Пулт/.test(sec.textContent) && /„Старт сценка“ и „Спри сценка“/.test(sec.textContent), sec.textContent);
    btn('Покажи папката').click(); await flush();
    ok(calls.includes('POST /api/reveal-app'), 'отваря папката: ' + JSON.stringify(calls));
    closeModal();
    window.__srvMock = () => Promise.reject(new Error('грешка 404'));
    await openSettings(); await flush(); await flush();
    ok(/\/Програма\/Пулт/.test($('#modalBody .srv-path').textContent), 'стар сървър – запомненият път: ' + $('#modalBody .srv-path').textContent);
    try { localStorage.removeItem(FOLDER_KEY); } catch {}
  });

  test('Запис: не презаписва чужда промяна (409) и пита какво да прави', async () => {
    const calls = [];
    SAVE.test = true; showRev = 'r1';
    SAVE.put = async (url, init) => {
      calls.push({ url, rev: init.headers['X-Rev'], force: init.headers['X-Force'] });
      return calls.length === 1 ? { status: 409, json: async () => ({ ok: false, conflict: true }) }
        : { status: 200, json: async () => ({ ok: true, saved: '12:00', rev: 'r2' }) };
    };
    await save();
    eq(calls[0].rev, 'r1', 'носи версията, която е заредил');
    ok(modalOpen() && $('#modalTitle').textContent === CONFLICT_TITLE, 'пита');
    ok($('#saveState').classList.contains('bad'), 'горе пише, че не е записано');
    ok(btn('Зареди другата версия'), 'може да зареди другата');
    btn('Запиши моята версия върху нея').click(); await settle();
    eq(calls.length, 2); eq(calls[1].force, '1', 'вторият път – съзнателно върху нея'); eq(showRev, 'r2');
  });
  test('Запис: два бързи записа вървят един след друг с новата версия', async () => {
    const revs = []; let release;
    SAVE.test = true; showRev = 'r1';
    SAVE.put = (url, init) => { revs.push(init.headers['X-Rev']); const n = revs.length;
      return new Promise(res => { release = () => res({ status: 200, json: async () => ({ ok: true, saved: 'x', rev: 'r' + (n + 1) }) }); }); };
    const a = save(); save();
    await flush(); eq(revs.length, 1, 'вторият чака първия');
    release(); await settle(6);
    eq(revs.length, 2); eq(revs[1], 'r2', 'вторият носи версията от първия');
    release(); await a; eq(showRev, 'r3');
  });
  test('Проекти: списък, отвореният е отбелязан, смяна на проект', async () => {
    PROJECT = 'Рождество'; const calls = srvMock(PLIST);
    await openProjects();
    eq($$('#modalBody .proj').length, 2);
    const cur = $('#modalBody .proj.cur');
    ok(cur && cur.dataset.name === 'Рождество' && cur.querySelector('.tag'), 'отвореният е отбелязан');
    ok(!btn('Отвори', '#modalBody .proj.cur'), 'отвореният няма „Отвори“');
    ok(/28 стъпки/.test(cur.textContent) && /90 MB/.test(cur.textContent), cur.textContent);
    btn('Отвори', '#modalBody .proj[data-name="Великден"]').click(); await settle();
    ok(calls.some(c => c.path === '/api/projects/open' && c.body.name === 'Великден'), 'казва на сървъра');
    eq(navs[0], '/', 'презарежда с новия проект');
  });
  test('Проекти: в „Шоу“ и докато върви само се разглеждат', async () => {
    PROJECT = 'Рождество'; const calls = srvMock(PLIST);
    setMode('show'); await openProjects();
    ok($('#modalBody .note.warn'), 'обяснява защо');
    ok(btn('Отвори', '#modalBody .proj[data-name="Великден"]').disabled, '„Отвори“ е изключено');
    ok(btn('+ Нов проект').disabled, 'нов – изключено');
    ok(!btn('Във Finder', '#modalBody .proj.cur').disabled, 'да се погледне във Finder може');
    setMode('edit'); pick(0); GO();
    await projOpen('Великден');
    ok(!calls.some(c => c.path === '/api/projects/open'), 'докато върви – не сменя'); eq(navs.length, 0);
  });
  test('Проекти: нов празен проект и копие', async () => {
    PROJECT = 'Рождество'; const calls = srvMock(PLIST);
    await openProjects();
    btn('+ Нов проект').click();
    $('#modalBody input[type=text]').value = 'Великден 2027';
    btn('Създай').click(); await settle();
    const c = calls.find(c => c.path === '/api/projects/new');
    ok(c && c.body.name === 'Великден 2027' && !c.body.copyFrom, 'празен нов проект');
    ok(/създаден/.test($('#modalBody').textContent) && btn('Отвори „Великден 2027“'), 'потвърждава и предлага да се отвори');
    await openProjects();
    btn('Копие…', '#modalBody .proj.cur').click();
    eq($('#modalBody input[type=text]').value, 'Рождество – копие', 'предлага име');
    btn('Направи копие').click(); await settle();
    ok(calls.some(c => c.path === '/api/projects/new' && c.body.copyFrom === 'Рождество'), 'копие на източника');
  });

  /* ---------- в края на стъпката ---------- */
  test('В края: знак в списъка, „после →“ и отброяване в СЕГА; GO прескача веднага', () => {
    show.cues[3].endDelay = 3; renderAll();
    ok($('#cues .cue[data-i="3"] .endi.e-next'), 'иконка „сама към следващата“');
    pick(3); GO(); tickLive();
    ok(/после сама → стъпка 5/.test($('#cueLen').textContent), 'показва какво следва: ' + $('#cueLen').textContent);
    tick(16200); tickLive();
    ok(/→ стъпка 5 след \d с/.test($('#cueLen').textContent), 'отброява: ' + $('#cueLen').textContent);
    eq(live.cue, 3, 'още не е продължила');
    GO(); eq(live.cue, 4, 'GO не чака паузата'); tick(5000); eq(live.cue, 4, 'отброяването е спряно');
  });
  test('В края: СТОП по време на отброяването спира продължаването', () => {
    show.cues[3].endDelay = 5;
    pick(3); GO(); tick(17000); ok(live.autoAt > 0, 'отброява');
    stopPressed(); tick(10000); eq(live.cue, 3); eq(live.autoAt, 0);
  });
  test('В края: „към стъпка…“ отива там и СЛЕДВА е след нея', () => {
    Object.assign(show.cues[3], { end: 'goto', endTarget: 'c6' }); renderAll();
    eq($('#cues .cue[data-i="3"] .endi.e-goto').textContent, '7', 'иконка „към стъпка 7“');
    pick(3); GO(); tick(17000);
    eq(live.cue, 6, 'отиде на стъпка 7'); eq(standbyIdx(), 7, 'СЛЕДВА е следващата след нея');
  });
  test('В края: „към стъпка…“ без избрана стъпка чака GO и е в „Липсват“', () => {
    Object.assign(show.cues[3], { end: 'goto', endTarget: '' }); renderAll();
    pick(3); GO(); tick(30000); eq(live.cue, 3);
    ok(readiness().some(x => x.kind === 'end' && x.ci === 3), 'в списъка „Липсват“');
  });
  test('В края: „отначало“ N пъти – музиката не прекъсва, после следващата', () => {
    Object.assign(show.cues[3], { end: 'loop', endTimes: 2 }); renderAll();
    eq($('#cues .cue[data-i="3"] .endi.e-loop').textContent, '×2', 'иконка „отначало ×2“');
    pick(3); GO(); const m = pbOf('mB'); ok(m, 'музиката звучи');
    tick(17000); eq(live.cue, 3, 'пак стъпка 4'); eq(live.repCount, 2, 'втори път');
    ok(pbOf('mB') === m, 'същата музика продължава, не почва отначало');
    eq(standbyIdx(), 4, 'СЛЕДВА не се пипа');
    tick(10000); eq(live.cue, 3, 'вторият път още върви');
    tick(10000); eq(live.cue, 4, 'след 2 пъти общо – следващата');
  });
  test('В края: „отначало“ до GO – повтаря се, GO излиза', () => {
    Object.assign(show.cues[3], { end: 'loop', endTimes: 0 }); renderAll();
    pick(3); GO(); tick(60000);
    eq(live.cue, 3); ok(live.repCount >= 3, 'повтори се ' + live.repCount + ' пъти');
    GO(); eq(live.cue, 4, 'GO излиза към СЛЕДВА');
  });
  test('В края: видео в ProPresenter – продължава, когато видеото свърши', () => {
    show.cues[0].items.push({ id: 'vid', type: 'pp', start: 0, action: 'media', playlist: 'PL', target: 'V', targetName: 'Видео', mediaType: 'video', duration: 20 });
    show.cues[0].end = 'next'; renderAll();
    pick(0); GO(); tick(12000);
    eq(live.cue, 0, 'гласът свърши, но видеото още върви'); ok(!cueDone(), 'не е свършила');
    tick(9000); eq(live.cue, 1, 'видеото свърши → следващата');
  });
  test('В края: картина със „Стои на екрана 15 сек“ се брои като видео', () => {
    show.cues[5].end = 'next';
    show.cues[5].items.push({ id: 'pT', type: 'pp', start: 0, action: 'media', playlist: 'PL', target: 'T', targetName: 'Картина T', mediaType: 'image', duration: 15 });
    renderAll();
    ok(!$('#cues .cue[data-i="5"] .endi.off'), 'иконката не е бледа');
    ok(!readiness().some(x => x.kind === 'end' && x.ci === 5), 'не е в „Липсват“');
    pick(5); GO(); tick(14000); eq(live.cue, 5, 'картината още стои');
    tick(1500); eq(live.cue, 6, '15 сек → следващата');
    pick(5); sel.item = 'pT'; renderAll();
    ok(/Стои на екрана/.test($('#insp').textContent), 'полето е в Свойства');
  });
  test('В края: стъпка без нищо, което свършва само, чака GO (и го казва)', () => {
    show.cues[5].end = 'next'; renderAll();
    ok($('#cues .cue[data-i="5"] .endi.off'), 'иконката е бледа');
    ok(/ще чака GO/.test($('#cues .cue[data-i="5"] .endi').title), 'и обяснява защо');
    ok(readiness().some(x => x.kind === 'end' && x.ci === 5), 'в „Липсват“');
    pick(5); GO(); tick(60000); eq(live.cue, 5, 'чака GO');
  });
  test('Свойства на стъпка: „В края на стъпката“ показва полетата според избора', () => {
    pick(3); renderAll();
    const sec = () => [...document.querySelectorAll('#insp .sec')].find(x => /В края на стъпката/.test(x.querySelector('.sec-h').textContent));
    ok(sec(), 'има раздел'); eq(sec().querySelector('select').value, 'next');
    const s1 = sec().querySelector('select'); s1.value = 'goto'; s1.dispatchEvent(new Event('change'));
    eq(show.cues[3].end, 'goto'); ok(/Към стъпка/.test(sec().textContent), 'избор на стъпка');
    const s2 = sec().querySelectorAll('select')[1]; s2.value = 'c1'; s2.dispatchEvent(new Event('change'));
    eq(show.cues[3].endTarget, 'c1');
    const s3 = sec().querySelector('select'); s3.value = 'loop'; s3.dispatchEvent(new Event('change'));
    ok(/Колко пъти общо/.test(sec().textContent), 'брой повторения');
    undo(); undo(); undo(); eq(show.cues[3].end, 'next', '⌘Z връща');
  });

  /* ---------- мащаб на тайм-лайна ---------- */
  test('Мащаб: автоматично – цялата стъпка + 20% място; колелце върху линийката', () => {
    pick(3); renderAll();
    const cue = show.cues[3], sc = $('#tlScroll');
    ok(!zoomManual, 'автоматично');
    const W = parseFloat($('#timeline .ruler .track').style.width), endPx = cueLength(cue) * pps;
    ok(Math.abs(W / endPx - 1.2) < 0.03, 'след последния елемент остават 20%: ' + (W / endPx).toFixed(3));
    const p0 = pps, r = $('#timeline .ruler .track').getBoundingClientRect();
    $('#timeline .ruler .track').dispatchEvent(new WheelEvent('wheel', { deltaY: -300, clientX: r.left + 200, clientY: r.top + 5, bubbles: true, cancelable: true }));
    ok(pps > p0 * 1.5 && zoomManual, 'по-близо: ' + p0.toFixed(1) + ' → ' + pps.toFixed(1));
    ok(+$('#zoom').value > 0, 'плъзгачът се мести с мащаба');
    ok(sc.scrollLeft > 0, 'мястото под мишката остава под нея');
    const p1 = pps;
    $('#timeline .lane .track').dispatchEvent(new WheelEvent('wheel', { deltaY: -300, bubbles: true, cancelable: true }));
    eq(pps, p1, 'колелце върху редовете превърта, не мени мащаба');
    $('#timeline .lane .track').dispatchEvent(new WheelEvent('wheel', { deltaY: -30, ctrlKey: true, bubbles: true, cancelable: true }));
    ok(pps > p1, 'щипване / ⌘ + колелце – мени');
    $('#timeline .ruler .track').dispatchEvent(new WheelEvent('wheel', { deltaY: 5000, bubbles: true, cancelable: true }));
    ok(pps < p0, 'отдалечава се повече от автоматичното');
    const secs = parseFloat($('#timeline .ruler .track').style.width) / pps;
    ok(secs >= 90 * 1.2 - 0.5, 'вижда се цялата музика (90 сек) + 20%: ' + secs.toFixed(1) + ' сек');
    eq(+$('#zoom').value, 0);
    zoomSlider(0);
    ok(!zoomManual, 'плъзгачът вляво докрай = пак автоматично'); eq(pps, p0, 'същият мащаб като в началото');
  });

  /* ---------- сила на звука: на файла, навсякъде в проекта ---------- */
  const V1 = 'T/voice-1.mp3', KID = 'T/kid-1.mp3';
  const lvIn = (root, f) => $(root + ' input[data-f="' + CSS.escape(f) + '"]');
  const lvTx = (root, f) => $(root + ' [data-fv="' + CSS.escape(f) + '"]');
  test('Сила на звука: фейдър в dB в Свойства – само за този блок, другаде същият файл има своя; ⌘Z, без звук, двоен клик – 0 dB', () => {
    show.cues[5].items.push({ id: 'v1b', type: 'audio', layer: 'L-voice', loop: false, start: 1, file: V1, label: 'Разказвач пак' });
    pick(0); sel.item = 'v1'; renderAll();
    const f = lvIn('#insp', V1); ok(f, 'фейдър в Свойства');
    eq(lvTx('#insp', V1).textContent, '0 dB'); eq(+f.max, 30, 'до +30 dB'); ok(/само тук/.test(f.title), f.title);
    f.dispatchEvent(new Event('focus')); f.value = 6; f.dispatchEvent(new Event('input')); f.dispatchEvent(new Event('change'));
    near(item('v1').lvl, 1.9953, 0.001, 'пази се в стъпката'); ok(!(V1 in show.levels), 'не на файла');
    ok(/\+6\.0 dB/.test($('.blk[data-id="v1"]').textContent), 'нивото се вижда на блока');
    ok(!/dB/.test($('.blk[data-id="mA"]').textContent), 'при 0 dB блокът е без надпис');
    pick(5); ok(!/dB/.test($('.blk[data-id="v1b"]').textContent), 'другото място със същия файл не се мени');
    undo(); eq(item('v1').lvl, undefined, '⌘Z връща');
    pick(0); sel.item = 'v1'; renderAll();
    const f2 = lvIn('#insp', V1); f2.value = -30; f2.dispatchEvent(new Event('input')); f2.dispatchEvent(new Event('change'));
    eq(item('v1').lvl, 0, 'вляво докрай = без звук'); eq(lvTx('#insp', V1).textContent, '−∞');
    lvIn('#insp', V1).dispatchEvent(new MouseEvent('dblclick')); eq(item('v1').lvl, undefined, 'двоен клик – 0 dB');
    show.levels[V1] = 2; renderAll(); eq(+lvIn('#insp', V1).value, 6, 'стар проект: силата на файла важи, докато блокът няма своя');
    lvIn('#insp', V1).dispatchEvent(new MouseEvent('dblclick')); eq(item('v1').lvl, 1, 'своя 0 dB'); normalize(); eq(itemVol(item('v1')), 1); eq(itemVol(item('v1b')), 2);
  });
  test('Сила на файла: старата сила на елемент (it.vol) става сила на файла', () => {
    const old = JSON.parse(JSON.stringify(FIXTURE)); old.cues[0].items[1].vol = 2; old.cues[1].items[0].vol = 0.5;
    show = old; normalize();
    eq(show.levels[V1], 2); eq(show.levels[KID], 0.5, 'записът на дете – по файла си');
    ok(show.cues.every(c => c.items.every(i => !('vol' in i))), 'полето vol го няма');
  });
  test('Сила на звука: на живо в „Звучи сега“ – в Редакция и в Шоу; звучащото се мени веднага', () => {
    pick(0); GO(); tick(2500);
    const pb = pbOf('v1'); ok(pb, 'гласът звучи');
    ok(pb.trim && pb.trim !== pb.g, 'силата е отделно от влизането/затихването');
    ok(lvIn('#livePlaying', V1) && lvIn('#livePlaying', 'T/music-a.mp3'), 'в Редакция: фейдър до гласа и до музиката');
    ok($('#livePlaying').getBoundingClientRect().height >= 60, 'поне един ред с фейдъра се вижда: ' + $('#livePlaying').getBoundingClientRect().height);
    setMode('show'); renderLive();
    const f = lvIn('#livePlaying', V1); ok(f, 'и в Шоу');
    f.dispatchEvent(new PointerEvent('pointerdown')); f.value = -6; f.dispatchEvent(new Event('input'));
    near(pb.vol, 0.5012, 0.001, 'звучащото копие'); near(item('v1').lvl, 0.5012, 0.001, 'и в стъпката');
    renderLive(); ok(lvIn('#livePlaying', V1) === f, 'докато се плъзга, редът не се прерисува');
    f.dispatchEvent(new Event('change'));
    ok(!lvlDrag, 'пуснат');
    renderLive(); ok(lvIn('#livePlaying', V1) !== f, 'после се прерисува нормално');
    eq(+lvIn('#livePlaying', V1).value, -6);
  });
  test('„Звучи сега“: звуците на стъпката стоят, докато е стъпката – чака, звучи, мина; силата се мени и преди, и след това', () => {
    const rows = () => [...document.querySelectorAll('#livePlaying .prow')].map(r => r.dataset.it || '?'), row = id => $('#livePlaying .prow[data-it="' + id + '"]');
    const drag = (f, v) => { const e = lvIn('#livePlaying', f); e.dispatchEvent(new PointerEvent('pointerdown')); e.value = v; e.dispatchEvent(new Event('input')); e.dispatchEvent(new Event('change')); };
    pick(0); GO(); setMode('show'); renderLive();
    eq(rows().join(), 'mA,v1'); ok(row('v1').classList.contains('idle') && /в 0:02/.test(row('v1').textContent), 'още чака: ' + row('v1').textContent); ok(!row('mA').classList.contains('idle'));
    drag(V1, -6); near(item('v1').lvl, 0.5012, 0.001, 'нагласена, преди да тръгне');
    tick(2000); const pb = pbOf('v1'); near(pb.vol, 0.5012, 0.001, 'тръгва с нея'); ok(!row('v1').classList.contains('idle')); eq(rows().join(), 'mA,v1', 'на същото място');
    fadeStop(pb, 0); tick(200); ok(!pbOf('v1')); eq(rows().join(), 'mA,v1', 'свърши, но редът стои'); ok(/мина/.test(row('v1').textContent)); drag(V1, 3); near(item('v1').lvl, 1.4125, 0.001, 'и след това');
    pick(1); GO(); eq(rows().join(), '?', 'другата стъпка: само музиката от по-рано'); eq($('#livePlaying .prow').dataset.pb, [...playing].find(p => !p.stopping).id);
    tick(1500); playBackup(item('L1')); eq(rows().join(), '?,?', 'и записът за резерва, докато звучи');
    pick(3); GO(); tick(6000); eq(rows().join(), 'mB,v2', 'сменят се със стъпката');
    show.cues[4].items.push({ id: 'vT', type: 'audio', layer: 'L-voice', start: 0, file: 'T/voice-1.mp3', label: 'Глас', loop: false }); show.cues[4].stopLayers = []; renderAll();
    pick(4); GO(); eq(rows().join(), '?,vT', 'музиката от по-рано е над звуците на стъпката');
  });
  test('„Звучи сега“: в Редакция, когато нищо не върви – звуците на избраната стъпка; в Шоу преди началото – тишина', () => {
    const rows = () => [...document.querySelectorAll('#livePlaying .prow')].map(r => r.dataset.it).join();
    selectCue(3); eq(rows(), 'mB,v2'); ok(!$('#livePlaying .done')); selectCue(1); eq(rows(), 'mA', 'музиката, която ще продължи дотук'); ok(/от 1/.test($('#livePlaying').textContent)); selectCue(4); eq(rows(), ''); ok(/Тишина/.test($('#livePlaying').textContent));
    selectCue(3); setMode('show'); renderLive(); eq(rows(), '');
    setMode('edit'); pick(0); GO(); selectCue(3); eq(rows(), 'mA,v1', 'докато върви – стъпката, която върви');
  });
  test('Сила на файла: следващото пускане тръгва с нея; записите на деца – по файла', () => {
    show.levels[V1] = 2;
    pick(0); GO(); tick(2500);
    eq(pbOf('v1').vol, 2);
    show.levels[KID] = 0.5; pick(1); GO(); tick(1500); playBackup(item('L1'));
    const b = [...playing].find(p => p.kind === 'backup'); ok(b, 'записът звучи'); eq(b.vol, 0.5);
    ok(lvIn('#livePlaying', KID), 'фейдър и за записа');
    pick(7); sel.item = 'L4'; renderInspector(); eq(+lvIn('#insp', KID).value, dbOf(0.5), 'другата реплика със същия запис има същата сила');
  });

  /* ---------- пауза (интервал) ---------- */
  test('Пауза: звукът, часовникът и елементите спират на място; продължава оттам', () => {
    pick(0); GO(); tick(1000);                         // 1,6 с в стъпката; гласът е на 2-рата
    const m = pbOf('mA'); ok(m);
    togglePause(); tick(200);
    ok(live.pausedAt > 0); ok(m.paused && m.el.paused, 'музиката е спряна на място');
    const t = cueElapsed(); tick(5000); near(cueElapsed(), t, 0.001, 'часовникът стои');
    ok(!pbOf('v1'), 'гласът не тръгва по време на пауза');
    eq($('#nowState').textContent, 'ПАУЗА'); eq($('#btnPause .lbl').textContent, 'ПРОДЪЛЖИ');
    eq($('#cues .cue.running .tag').textContent, 'ПАУЗА', 'и в списъка');
    togglePause();
    ok(!m.paused && !m.el.paused, 'музиката продължава'); eq(live.pausedAt, 0); eq($('#btnPause .lbl').textContent, 'ПАУЗА');
    tick(300); ok(!pbOf('v1'), 'гласът още чака');
    tick(200); ok(pbOf('v1'), 'гласът тръгва точно след 2-рата секунда от стъпката');
  });
  test('Пауза: отброяването „в края“ продължава оттам, където беше', () => {
    show.cues[3].endDelay = 5;
    pick(3); GO(); tick(16500); ok(live.autoAt > 0, 'отброява');
    const left = live.autoAt - performance.now(); ok(left > 3000, 'остават ' + left);
    togglePause(); eq(live.autoAt, 0, 'отброяването стои');
    tick(20000); eq(live.cue, 3, 'на пауза не продължава');
    togglePause(); ok(Math.abs(live.autoAt - performance.now() - left) < 5, 'продължава с остатъка');
    tick(left - 300); eq(live.cue, 3, 'още малко');
    tick(600); eq(live.cue, 4, 'продължи');
  });
  test('Пауза: GO по време на пауза пуска СЛЕДВА (музиката продължава); СТОП спира', () => {
    pick(0); GO(); tick(3000);
    const m = pbOf('mA'); togglePause(); tick(200);
    GO();
    eq(live.cue, 1); eq(live.pausedAt, 0, 'паузата свърши');
    ok(pbOf('mA') === m && !m.el.paused, 'същата музика продължава');
    ok(![...playing].some(p => p.item && p.item.id === 'v1' && !p.stopping), 'гласът от спряната стъпка не тръгва пак');
    togglePause(); tick(100); const t = cueElapsed(); stopPressed();
    eq(live.pausedAt, 0); near(cueElapsed(), t, 0.001, 'часовникът остава, където е спрян');
    tick(3000); eq(transportState(), 'stopped');
  });

  /* ---------- в края на стъпката: иконка в списъка ---------- */
  test('В края: иконка под времето – мишката обяснява; клик сменя по кръг (с ⌘Z); в Шоу е заключено', () => {
    const ic = () => $('#cues .cue[data-i="0"] .endi');
    const side = $('#cues .cue[data-i="0"] .side');
    ok(side.querySelector('.len').compareDocumentPosition(ic()) & Node.DOCUMENT_POSITION_FOLLOWING, 'под времето');
    eq(ic().dataset.end, 'wait'); ok(/чака GO/.test(ic().title) && /Клик – смени/.test(ic().title), ic().title);
    ok(ic().querySelector('svg') && !/[\u{1F300}-\u{1FAFF}]/u.test(ic().textContent), 'рисувана иконка, не емоджи');
    ic().click(); eq(show.cues[0].end, 'next'); eq(sel.cue, 0, 'кликът на иконката не мени избраната стъпка');
    ic().click(); eq(show.cues[0].end, 'goto'); eq(show.cues[0].endTarget, 'c2', 'по подразбиране прескача една'); eq(ic().textContent, '3');
    ok(/стъпка 3 – „Песен“/.test(ic().title), ic().title);
    ic().click(); eq(show.cues[0].end, 'loop');
    ic().click(); eq(show.cues[0].end, 'wait', 'кръгът се затваря');
    undo(); eq(show.cues[0].end, 'loop', '⌘Z');
    setMode('show'); ic().click(); eq(show.cues[0].end, 'loop', 'в Шоу не се мени'); ok(/Редакция/.test(ic().title));
    eq($('#nextIcons .endi').dataset.end, 'loop', 'и в СЛЕДВА');
  });

  /* ---------- СЛЕДВА срещу показана стъпка ---------- */
  test('Докато върви: клик за преглед не спира „в края“ – сценката продължава по настройката', () => {
    pick(3); GO(); selectCue(0);                       // стъпка 4: „сама към следващата“
    tick(17000);
    eq(live.cue, 4, 'продължи сама'); eq(standbyIdx(), 5, 'СЛЕДВА е след нея');
    eq(sel.cue, 0, 'операторът си гледа стъпка 1');
  });
  test('Изгледът следва сценката: след GO показва пуснатата; ако операторът гледа друга – не я дърпа', () => {
    pick(0); GO(); eq(sel.cue, 0); GO(); eq(sel.cue, 1);
    selectCue(5); GO(); eq(live.cue, 2); eq(sel.cue, 5, 'гледа стъпка 6 – остава там');
  });
  test('След СТОП клик пак прави СЛЕДВА; десен клик в Шоу – „Направи я СЛЕДВА“', () => {
    pick(0); GO(); stopPressed(); tick(2000);
    selectCue(4); eq(standbyIdx(), 4, 'спряно – кликът я прави СЛЕДВА');
    GO(); setMode('show'); renderAll();
    $('#cues .cue[data-i="2"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 50, clientY: 50 }));
    const b = [...document.querySelectorAll('#ctx button')]; eq(b.length, 1, 'само това в Шоу');
    b[0].click(); eq(standbyIdx(), 2);
  });
  test('Прозорците се отварят без грешка: Файлове, Настройки, Липсват, Помощ', async () => {
    for (const [nm, fn] of [['Файлове', openMedia], ['Настройки', openSettings], ['Липсват', openReady], ['Помощ', openHelp]]) {
      await fn(); ok(modalOpen(), nm + ' е отворен'); closeModal();
    }
    openMedia(); eq([...$$('#modalBody select option')].slice(0, 4).map(o => o.value).join(), AUDIO_FOLDERS.join(), 'папките в „Файлове“'); closeModal();
    openHelp(); ok(/Слоеве/.test($('#modalBody').textContent), 'помощта обяснява слоевете'); closeModal();
  });
  /* ======================= НОМЕРА ======================= */
  test('Номера: общ (6) и сцена.стъпка (3.2) едновременно – в списъка, СЛЕДВА, СЕГА, тайм-лайна и дневника', () => {
    eq(sceneNo(0), '1.1'); eq(sceneNo(1), '1.2'); eq(sceneNo(2), '2.1'); eq(sceneNo(5), '3.2'); eq(sceneNo(7), '3.4');
    eq($('#cues .cue[data-i="5"] .num b').textContent, '6'); eq($('#cues .cue[data-i="5"] .num small').textContent, '3.2');
    pick(5);
    ok($('#nextCue').textContent.startsWith('6.'), 'СЛЕДВА – общ номер'); eq($('#nextCue .sno').textContent, '3.2', 'и сцена.стъпка');
    eq($('#tlTitle .sno').textContent, '3.2');
    GO(); eq($('#liveCue .sno').textContent, '3.2', 'в СЕГА');
    ok(/GO → 6 \(3\.2\)\. Отново/.test($('#liveLog') ? $('#liveLog').textContent : document.body.textContent), 'в дневника');
    show.cues[5].scene = ''; renderAll();
    eq(sceneNo(5), '', 'стъпка без сцена – само общ номер'); ok(!$('#cues .cue[data-i="5"] .num small')); eq(sceneNo(6), '3.2', 'и не прекъсва сцената');
  });

  /* ======================= СЛОЕВЕ ======================= */
  test('Слоеве: старите данни (музика, глас, песен, спри, реплика, екран) влизат в слоеве', () => {
    const o = JSON.parse(JSON.stringify(FIXTURE));
    o.settings.music = 0.8; o.settings.voice = 1.5;
    o.cues[2].items.push({ id: 's2', type: 'song', start: 30, file: 'T/song.mp3', stopMusic: false });
    show = o; normalize();
    eq(show.layers.map(l => l.id).join(), 'L-music,L-voice,L-screen,L-text');
    const t = id => { const i = item(id); return i.type + '@' + i.layer + (i.type === 'audio' ? (i.loop ? '↻' : '·') : ''); };
    eq(t('mA'), 'audio@L-music↻'); eq(t('v1'), 'audio@L-voice·'); eq(t('s1'), 'audio@L-music·', 'песента – в „Музика“, без повтаряне');
    eq(t('s2'), 'audio@L-voice·', 'песен, която не спира музиката – в еднократния слой');
    eq(t('f1'), 'fade@L-music'); eq(t('L1'), 'line@L-text'); eq(t('pX'), 'pp@L-screen');
    ok(!('stopMusic' in item('s1')), 'старото поле го няма');
    eq(show.cues[4].stopLayers.join(), 'L-music', '„без музика“ → спира слоя „Музика“'); ok(!('music' in show.cues[4]));
    eq(show.settings.layerVol['L-music'], 0.8); eq(show.settings.layerVol['L-voice'], 1.5, 'старите плъзгачи → сила на слоевете');
    ok(!('T/song.mp3' in show.levels), 'файлът се ползва и като еднократен звук – силата му не се пипа');
    const o2 = JSON.parse(JSON.stringify(FIXTURE)); o2.settings.music = 0.8; o2.settings.voice = 1.5;
    show = o2; normalize();
    near(show.levels['T/song.mp3'], 1.875, 1e-9, 'песента звучи както преди: силата на файла × 1,5 / 0,8');
    near(show.settings.layerVol['L-music'] * show.levels['T/song.mp3'], 1.5, 1e-9);
    ok(!('T/music-a.mp3' in show.levels), 'музиката не се пипа');
    normalize(); near(show.levels['T/song.mp3'], 1.875, 1e-9, 'второ зареждане не я вдига пак');
    show = o; 
    ok(!('music' in show.settings) && !('voice' in show.settings));
    const j = JSON.stringify(show); normalize(); eq(JSON.stringify(show), j, 'втори път – нищо не се мени');
  });
  test('Слоеве: всеки ред в тайм-лайна е слой – име, знак, цвят; „⟶“ за тези, които продължават', () => {
    pick(0);
    const rows = $$('#timeline .lane[data-layer]');
    eq(rows.map(r => r.querySelector('.ln').textContent).join(), 'Музика,Гласове,Екран,Текст');
    ok(rows[0].querySelector('.carry') && !rows[1].querySelector('.carry'), '„Музика“ продължава, „Гласове“ – не');
    eq(rows[1].style.getPropertyValue('--c'), '#9d8cc0');
  });
  test('Слоеве: клик на името – Свойства на слоя; двоен клик – преименуване на място (Enter, ⌘Z)', () => {
    pick(0);
    const lab = () => $('#timeline .lane-label[data-layer="L-screen"]');
    lab().click();
    eq(sel.layer, 'L-screen'); ok($('#timeline .lane.sel[data-layer="L-screen"]'), 'редът е маркиран');
    ok(/Слой: Екран/.test($('#insp').textContent), 'Свойства на слоя');
    lab().dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    const inp = lab().querySelector('input.lane-name'); ok(inp, 'поле за име в реда');
    inp.value = 'LED Стена'; inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    eq(layerById('L-screen').name, 'LED Стена'); eq(lab().querySelector('.ln').textContent, 'LED Стена');
    undo(); eq(layerById('L-screen').name, 'Екран', '⌘Z връща името');
    lab().dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    const i2 = lab().querySelector('input.lane-name'); i2.value = 'Друго'; i2.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    eq(layerById('L-screen').name, 'Екран', 'Esc – отказ');
  });
  test('Слоеве: в Шоу клик и десен клик на името не правят нищо', () => {
    setMode('show'); pick(0);
    $('#timeline .lane-label[data-layer="L-voice"]').click(); eq(sel.layer, null);
    $('#timeline .lane-label[data-layer="L-voice"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    ok(!$('#ctx'), 'няма меню');
  });
  test('Слоеве: меню (десен клик) – нов слой, дублирай, премести, изтрий; всичко с ⌘Z', () => {
    pick(0);
    const menu = id => $('#timeline .lane-label[data-layer="' + id + '"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 50, clientY: 200 }));
    menu('L-voice'); ok($('#ctx'), 'менюто е отворено');
    ok($('#ctx .swatches .sw'), 'с избор на цвят');
    btn('Нов слой: Аудио', '#ctx').click();
    eq(show.layers.length, 5); const A = show.layers[2];
    eq(A.kind, 'audio'); eq(A.name, 'Аудио'); ok(A.color && !['#7b96b8', '#9d8cc0'].includes(A.color), 'нов цвят');
    eq(sel.layer, A.id, 'новият е избран');
    menu('L-voice'); btn('Дублирай слоя (без блоковете)', '#ctx').click();
    eq(show.layers[2].name, 'Гласове (копие)'); eq(show.layers[2].carry, false); eq(show.layers[2].ducks, true, 'със същите настройки');
    ok(!show.cues.some(c => c.items.some(i => i.layer === show.layers[2].id)), 'без елементите');
    menu('L-text'); btn('Премести нагоре', '#ctx').click();
    eq(show.layers[show.layers.length - 2].id, 'L-text');
    menu('L-voice'); ok(btn('Изтрий слоя (има блокове в 2 стъпки)', '#ctx').disabled, 'слой с елементи не се трие');
    closeCtx();
    deleteLayer(layerById('L-voice')); eq(layerById('L-voice').id, 'L-voice', 'и отвън – не');
    deleteLayer(A); ok(!layerById(A.id), 'празният се трие');
    undo(); ok(layerById(A.id), '⌘Z го връща');
    undo(); undo(); undo(); eq(show.layers.length, 4, '⌘Z до началото');
  });
  test('Слоеве: „+ Слой“ – текст; бутоните „Добави“ и двоен клик слагат в правилния слой', () => {
    pick(0);
    $('#btnAddLayer').click(); btn('T  Нов слой: Текст – реплики (суфльор)', '#ctx').click();
    const T2 = show.layers[show.layers.length - 1]; eq(T2.kind, 'text'); eq(T2.name, 'Текст 2', 'име без повторение');
    addItemFromBar('text'); eq(show.cues[0].items.filter(i => i.layer === T2.id).length, 1, 'при избран текстов слой – в него');
    sel.item = null; sel.layer = null;
    addItemFromBar('screen'); const v = show.cues[0].items[show.cues[0].items.length - 1];
    eq(v.type, 'pp'); eq(v.layer, 'L-screen'); ok(!v.mediaType, 'картина или видео – казва го избраният файл');
  });
  test('Слоеве: влачене на блок в друг слой от същия вид (не и в чужд вид)', () => {
    pick(0);
    const drag = (id, laneId) => {
      const lane = $('#timeline .lane[data-layer="' + laneId + '"]'); lane.scrollIntoView({ block: 'nearest' });
      const b = $('#timeline .blk[data-id="' + id + '"]'), r = b.getBoundingClientRect();
      const tr = lane.querySelector('.track').getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + 5, tr.top + tr.height / 2);
      ok(hit && hit.closest('.lane') === lane, 'точката е върху реда „' + laneId + '“ (вижда се на екрана)');
      b.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientX: r.left + 5, clientY: r.top + 5, bubbles: true, pointerId: 1 }));
      b.dispatchEvent(new PointerEvent('pointermove', { clientX: r.left + 5, clientY: tr.top + tr.height / 2, bubbles: true, pointerId: 1 }));
      const lit = !!$('#timeline .lane.droplane[data-layer="' + laneId + '"]');
      b.dispatchEvent(new PointerEvent('pointerup', { clientX: r.left + 5, clientY: tr.top + tr.height / 2, bubbles: true, pointerId: 1 }));
      return lit;
    };
    ok(drag('v1', 'L-music'), 'редът свети'); eq(item('v1').layer, 'L-music'); eq(item('v1').start, 2, 'секундата остава');
    ok($('#timeline .lane[data-layer="L-music"] .blk[data-id="v1"]'), 'блокът е в новия ред');
    undo(); eq(item('v1').layer, 'L-voice', '⌘Z');
    ok(!drag('v1', 'L-text'), 'текстов ред не свети'); eq(item('v1').layer, 'L-voice', 'звук не отива в текстов слой');
    show.layers.splice(3, 0, Object.assign(makeLayer('screen', { name: 'Екран 2' }), { id: 'L-two' })); renderAll();
    drag('pX', 'L-two'); eq(item('pX').layer, 'L-two'); eq(item('pX').mediaType, 'image', 'картината си остава картина');
  });
  test('Слоеве: два слоя, които продължават, звучат независимо един от друг', () => {
    const A = makeLayer('audio', { name: 'Атмосфера', carry: true });
    show.layers.splice(1, 0, A);
    show.cues[0].items.push({ id: 'aW', type: 'audio', layer: A.id, start: 0, file: 'T/music-b.mp3', loop: true });
    renderAll();
    pick(0); GO(); ok(pbOf('mA') && pbOf('aW'), 'и двете звучат');
    const w = pbOf('aW'); GO(); GO(); GO();
    eq(live.cue, 3); ok(pbOf('mB'), 'в „Музика“ се смени'); eq(pbOf('aW'), w, '„Атмосфера“ продължава – същото пускане');
    GO(); eq(live.cue, 4, 'стъпката спира „Музика“'); ok(!pbOf('mB')); eq(pbOf('aW'), w, '„Атмосфера“ – не');
    jumpTo(0, 0); ok(pbOf('aW'), 'скок назад – пак звучи');
  });
  test('Слоеве: „продължава“ на аудио слой – гласът минава в следващата стъпка, без – затихва', () => {
    pick(0); GO(); tick(2500); ok(pbOf('v1'));
    GO(); ok(!pbOf('v1'), 'еднократен слой – затихва при GO');
    stopPressed(); tick(3000);
    selectLayer('L-voice'); $('#insp input[type=checkbox][data-k="carry"]').click();
    eq(layerById('L-voice').carry, true); ok($('#timeline .lane[data-layer="L-voice"] .carry'), '„⟶“ се появява');
    pick(0); GO(); tick(2500); const v = pbOf('v1'); ok(v);
    GO(); eq(pbOf('v1'), v, 'продължава в стъпка 2');
    undo(); eq(layerById('L-voice').carry, false, '⌘Z');
  });
  test('Слоеве: „продължава“ на текст – репликата остава на суфльора и в следващата стъпка', () => {
    pick(1); GO(); tick(7000); eq(live.activeLine.id, 'L2');
    GO(); eq(live.activeLine, null, 'без „продължава“ – суфльорът се чисти');
    stopPressed(); tick(3000);
    layerById('L-text').carry = true;
    pick(1); GO(); tick(7000); GO(); eq(live.cue, 2); eq(live.activeLine && live.activeLine.id, 'L2', 'остава');
  });
  test('Слоеве: екран без „продължава“ – картината се изчиства в следващата стъпка', async () => {
    pick(0); GO(); await flush(); ppCalls = [];
    pick(2); GO(); await flush(); await flush();
    ok(!ppCalls.includes('v1/clear/layer/media'), 'екранът продължава – нищо не се чисти');
    stopPressed(); tick(3000);
    layerById('L-screen').carry = false;
    pick(1); GO(); tick(4000); await flush(); ppCalls = [];
    GO(); await flush(); await flush();
    ok(ppCalls.includes('v1/clear/layer/media'), 'без „продължава“ – изчиства се');
  });
  test('Слоеве: „При GO“ в Свойства на стъпката – слоят продължава или спира (⌘Z)', () => {
    pick(1);
    const s = $('#insp select[data-stop="L-music"]'); ok(s, 'избор за „Музика“'); eq(s.value, '');
    ok(/Музика А/.test(s.closest('.gorow').textContent), 'показва какво идва от преди');
    s.value = 'stop'; s.dispatchEvent(new Event('change'));
    eq(show.cues[1].stopLayers.join(), 'L-music');
    pick(0); GO(); GO(); eq(live.cue, 1); ok(!pbOf('mA'), 'спира при GO');
    undo(); eq(show.cues[1].stopLayers.length, 0);
  });
  test('Слоеве: запис за резерва звучи през еднократния аудио слой („Гласове“) – неговият плъзгач го мени', () => {
    pick(1); GO(); tick(1500); playBackup(item('L1'));
    const b = [...playing].find(p => p.kind === 'backup'); ok(b, 'записът звучи');
    eq(b.bus, busOf('L-voice'), 'през „Гласове“');
  });
  test('Слоеве: силата на всеки аудио слой – плъзгач в „Звучи сега“ и в Свойства; на живо, без ⌘Z', () => {
    pick(0);
    const m = $('#mixer input[data-lv="L-music"]'), v = $('#mixer input[data-lv="L-voice"]');
    ok(m && v, 'плъзгач за всеки аудио слой'); eq($$('#mixer input[data-lv]').length, 2, 'само аудио слоевете');
    const g = busOf('L-music').gain, set0 = g.setTargetAtTime; let target = null;
    g.setTargetAtTime = function (v, ...r) { target = v; return set0.call(this, v, ...r); };
    m.value = 0.5; m.dispatchEvent(new Event('input')); g.setTargetAtTime = set0;
    eq(show.settings.layerVol['L-music'], 0.5); near(target, 0.5, 0.001, 'звукът на слоя');
    eq(undoStack.length, 0, 'не е стъпка за отмяна');
    selectLayer('L-music'); eq(+$('#insp input[data-lv="L-music"]').value, 0.5, 'и в Свойства на слоя');
    addLayer('audio'); ok($('#mixer input[data-lv="' + show.layers[show.layers.length - 1].id + '"]'), 'новият аудио слой има плъзгач');
  });
  test('Делител: влачи се, помни се отделно за Шоу и Редакция, двоен клик – както беше', () => {
    const key0 = 'scenka.bottomH.' + mode, old = localStorage.getItem(key0);
    try {
      localStorage.removeItem(key0); applySplit();
      const h0 = $('#tlWrap').getBoundingClientRect().height, sp = $('#split');
      sp.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientY: 500, bubbles: true }));
      document.dispatchEvent(new PointerEvent('pointermove', { clientY: 540, bubbles: true }));
      document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
      near($('#tlWrap').getBoundingClientRect().height, h0 - 40, 1.5, 'тайм-лайнът е по-нисък');
      eq(+localStorage.getItem(key0), Math.round(h0 - 40), 'запомнено');
      sp.dispatchEvent(new MouseEvent('dblclick')); near($('#tlWrap').getBoundingClientRect().height, h0, 1.5, 'както беше');
    } finally { if (old == null) localStorage.removeItem(key0); else localStorage.setItem(key0, old); applySplit(); }
  });

  test('Двоен клик върху стъпка я прави СЛЕДВА (и в Шоу, докато върви); един клик само показва; влачене и бавни кликове – не', () => {
    const click = i => { $('.cue[data-i="' + i + '"]').dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientY: 5, bubbles: true })); document.dispatchEvent(new PointerEvent('pointerup', { clientY: 5, bubbles: true })); };
    for (const m of ['edit', 'show']) {
      setMode(m); pick(0); GO(); tick(600); eq(live.cue, 0, m); eq(standbyIdx(), 1);
      click(3); eq(sel.cue, 3, 'един клик – показана'); eq(standbyIdx(), 1, 'СЛЕДВА не се мени'); ok($('.cue[data-i="3"]').classList.contains('sel'), 'синя');
      tick(900); click(3); eq(standbyIdx(), 1, 'два бавни клика – не'); tick(900); click(2); tick(100); click(3); eq(standbyIdx(), 1, 'две различни стъпки – не');
      tick(100); click(3); eq(standbyIdx(), 3, 'двоен – СЛЕДВА'); ok($('.cue[data-i="3"]').classList.contains('standby')); eq(live.cue, 0, 'нищо не тръгва'); ok(isRunning());
      tick(600); goNext(); tick(300); eq(live.cue, 3, 'GO пуска нея'); stopAll(0); tick(3000); rewindShow(); tick(600);
    }
    setMode('edit'); pick(0); GO(); tick(600); const r = $('.cue[data-i="3"]'), y = r.getBoundingClientRect().top + 4; click(3);
    r.isConnected || 0; const q = $('.cue[data-i="3"]'); q.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientY: y, bubbles: true })); document.dispatchEvent(new PointerEvent('pointermove', { clientY: y + 8, bubbles: true })); document.dispatchEvent(new PointerEvent('pointerup', { clientY: y + 8, bubbles: true })); eq(standbyIdx(), 1, 'влачене не е двоен клик');
    stopAll(0); tick(3000); click(2); eq(standbyIdx(), 2, 'когато не върви – и един клик, както досега');
  });

  /* ---------- странични ленти ---------- */
  const sideClean = () => { for (const m of ['show', 'edit']) for (const s of ['L', 'R']) for (const k of ['sideW', 'sideFold']) localStorage.removeItem('scenka.' + k + s + '.' + m); applySides(); };
  const dragSide = (s, dx) => { const sp = $('#split' + s), x = sp.getBoundingClientRect().left + 4; sp.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientX: x, bubbles: true })); document.dispatchEvent(new PointerEvent('pointermove', { clientX: x + dx, bubbles: true })); document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); };
  const wOf = q => $(q).getBoundingClientRect().width;
  test('Странични ленти: ръбът се влачи, помни се отделно за Шоу и Редакция, двоен клик – както беше; средата не изчезва', () => {
    sideClean();
    try {
      setMode('edit'); const l0 = wOf('#cuesPane'), r0 = wOf('#insp'), m0 = wOf('#live');
      near($('#splitL').getBoundingClientRect().left, $('#cuesPane').getBoundingClientRect().right, 6, 'ръбът е до стъпките'); near($('#splitR').getBoundingClientRect().right, $('#insp').getBoundingClientRect().left, 9, 'и до Свойства');
      dragSide('L', -40); near(wOf('#cuesPane'), l0 - 40, 1.5, 'стъпките'); near(wOf('#live'), m0 + 40, 1.5, 'мястото отива в средата');
      dragSide('R', -30); near(wOf('#insp'), r0 + 30, 1.5, 'Свойства – наляво е по-широко'); near(+localStorage.getItem('scenka.sideWL.edit'), l0 - 40, 1); near(+localStorage.getItem('scenka.sideWR.edit'), r0 + 30, 1);
      dragSide('L', 5000); ok(wOf('#live') >= Math.min(MID_MIN, m0) - 1, 'средата: ' + wOf('#live')); dragSide('L', -5000); near(wOf('#cuesPane'), SIDES.L.min, 1.5, 'най-тясно');
      setMode('show'); near(wOf('#cuesPane'), l0, 1.5, 'Шоу си има своя ширина'); ok(!$('#insp').getBoundingClientRect().width, 'в Шоу няма Свойства'); setMode('edit'); near(wOf('#cuesPane'), SIDES.L.min, 1.5, 'помни се');
      $('#splitL').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); $('#splitR').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); near(wOf('#cuesPane'), l0, 1.5, 'както беше'); near(wOf('#insp'), r0, 1.5);
      const sp = $('#splitL'), x = sp.getBoundingClientRect().left + 4; sp.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientX: x, bubbles: true })); document.dispatchEvent(new PointerEvent('pointermove', { clientX: x + 1, bubbles: true })); document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); eq(localStorage.getItem('scenka.sideWL.edit'), null, 'клик с трепване не записва нищо');
      eq(JSON.stringify(show).includes('sideW'), false, 'не е в проекта'); eq(undoStack.length, 0);
    } finally { sideClean(); }
  });
  test('Странични ленти: стрелката свива и отваря; отворен, списъкът е на текущата стъпка; обиколката ги показва', () => {
    sideClean(); const seen = localStorage.getItem(tourKey('news'));
    try {
      setMode('edit'); const m0 = wOf('#live'), l0 = wOf('#cuesPane'), L = $('#splitL .vfold'), Rb = $('#splitR .vfold');
      eq(L.textContent, '◂'); eq(Rb.textContent, '▸'); L.click(); ok(!wOf('#cuesPane'), 'стъпките са свити'); near(wOf('#live'), m0 + l0, 1.5); eq(L.textContent, '▸'); ok(/Покажи стъпките/.test(L.title));
      ok(L.getBoundingClientRect().left >= 0 && L.getBoundingClientRect().width > 8, 'стрелката остава на екрана'); dragSide('L', 60); ok(!wOf('#cuesPane')); eq(localStorage.getItem('scenka.sideWL.edit'), null, 'свитата не се влачи');
      Rb.click(); ok(!wOf('#insp')); eq(Rb.textContent, '◂'); ok(Rb.getBoundingClientRect().right <= innerWidth);
      setMode('show'); near(wOf('#cuesPane'), l0, 1.5, 'в Шоу си е отворена'); L.click(); ok(!wOf('#cuesPane')); pick(2); GO(); tick(600); eq(live.cue, 2, 'GO работи и със свита лента');
      const b = $('#cues'); b.style.cssText = 'height:110px;flex:none'; L.click(); const a = $('.cue.running').getBoundingClientRect(), c = b.getBoundingClientRect(); ok(a.top >= c.top - 1 && a.bottom <= c.bottom + 1, 'вижда се текущата');
      stopAll(0); tick(3000); setMode('edit'); ok(!wOf('#insp'), 'помни се'); startTour('news'); ok(wOf('#insp') && wOf('#cuesPane'), 'обиколката ги отваря'); endTour(); ok(!wOf('#insp') && !wOf('#cuesPane'), 'после пак са свити');
    } finally { $('#cues').style.cssText = $('#cues').style.getPropertyValue('--gutter') ? '--gutter:' + $('#cues').style.getPropertyValue('--gutter') : ''; if (tour) endTour(); if (seen == null) localStorage.removeItem(tourKey('news')); else localStorage.setItem(tourKey('news'), seen); sideClean(); }
  });

  /* ---------- Шоу: нощната работа 20.12 ---------- */
  test('СЛЕДВА: приглушено жълто (не като предупрежденията) – в списъка и в реда СЛЕДВА', () => {
    ok($('#transport #nowBox #liveCue'), 'горе вляво е СЕГА'); ok($('#now #nextBox'), 'СЛЕДВА е ред под горната лента');
    const cs = getComputedStyle(document.body), lum = c => { const m = c.trim().match(/^#(..)(..)(..)$/); return m.slice(1).map(x => parseInt(x, 16) / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0); };
    const next = cs.getPropertyValue('--sb-next'), warn = cs.getPropertyValue('--sb');
    ok(lum(next) < lum(warn) * 0.75, 'по-тъмно: ' + next + ' срещу ' + warn);
    const rgb = c => { const m = c.trim().match(/^#(..)(..)(..)$/); return 'rgb(' + m.slice(1).map(x => parseInt(x, 16)).join(', ') + ')'; };
    pick(2); renderAll();
    const row = $('.cue.standby'); ok(row, 'има ред СЛЕДВА'); ok(getComputedStyle(row).boxShadow.includes(rgb(next)), 'редът: ' + getComputedStyle(row).boxShadow);
    const nb = $('.next-box'); ok(nb, 'има ред СЛЕДВА'); eq(getComputedStyle(nb).borderLeftColor, rgb(next), 'редът СЛЕДВА');
    const tg = $('.cue.standby .tag.sb'); ok(tg, 'етикет „СЛЕДВА“'); ok(getComputedStyle(tg).backgroundColor !== rgb(warn), 'етикетът не е в ярко жълто: ' + getComputedStyle(tg).backgroundColor);
    ok(lum(next) < 0.16, 'почти сиво (третото приглушаване): ' + next);
  });
  test('СТОП: много бързо „тропане“ по Esc само спира – не връща СЛЕДВА назад', () => {
    pick(3); GO(); tick(2000);
    key('Escape', 'Escape'); tick(100); key('Escape', 'Escape'); tick(100); key('Escape', 'Escape'); tick(100); key('Escape', 'Escape');
    eq(transportState(), 'stopped'); eq(live.cue, 3, 'стъпката не е изтрита'); eq(standbyIdx(), 4, 'СЛЕДВА си остава следващата');
    tick(300); stopPressed(); eq(standbyIdx(), 3, 'след малко по-бавно натискане – пак тази стъпка');
  });
  test('СТОП: Esc с нормално темпо (по 0,3 сек) стига до началото', () => {
    pick(3); GO(); tick(2000);
    key('Escape', 'Escape'); eq(transportState(), 'fading', '1 – затихва');
    tick(300); key('Escape', 'Escape'); tick(70); eq(transportState(), 'stopped', '2 – веднага');
    tick(230); key('Escape', 'Escape'); eq(standbyIdx(), 3, '3 – пак тази стъпка'); eq(live.cue, 3);
    tick(300); key('Escape', 'Escape'); eq(live.cue, -1, '4 – началото'); eq(standbyIdx(), 0, 'СЛЕДВА е стъпка 1');
  });
  test('СТОП: задържан Esc само спира – не връща назад', () => {
    pick(3); GO(); tick(2000);
    key('Escape', 'Escape'); tick(3000); eq(transportState(), 'stopped');
    for (let i = 0; i < 5; i++) { tick(400); key('Escape', 'Escape', { repeat: true }); }
    eq(live.cue, 3, 'стъпката си стои'); eq(standbyIdx(), 4, 'СЛЕДВА не е мръднала');
    tick(400); key('Escape', 'Escape'); eq(standbyIdx(), 3, 'отделно натискане – пак тази стъпка');
  });
  test('СТОП: надписът под бутона казва какво ще стане', () => {
    pick(0); GO(); eq($('#btnStop small').textContent, 'Esc');
    stopPressed(); renderLive(); eq($('#btnStop small').textContent, 'Esc · веднага');
    tick(3000); renderLive(); eq($('#btnStop small').textContent, 'Esc · пак стъпката');
  });
  test('Шоу: реплика на живо – „GO, когато чуеш: …последните думи“ и не „чака GO“', () => {
    show.cues[4].items[0].text = 'Не бойте се, ето ви нося добра вест';
    setMode('show'); pick(4); GO(); tick(500); renderLive(); tickLive();
    const g = $('#liveLines .gocue'); ok(g, 'има ред „GO, когато чуеш“');
    ok(/„…ви нося добра вест“/.test(g.textContent), g.textContent);
    ok(/реплика на живо – GO, когато свърши/.test($('#cueLen').textContent), $('#cueLen').textContent);
    ok(!/чака GO$/.test($('#cueLen').textContent.trim()), 'не подканя за GO, докато детето говори');
    eq(goCue(idx('c3')), '', 'стъпка, която продължава сама – без „GO, когато“');
  });
  test('Шоу: бележката – само първото изречение и „още“; в Редакция цялата', () => {
    show.cues[0].notes = 'Залата е тъмна. После идва дълго обяснение за картината и видеото.';
    setMode('show'); pick(0); GO();
    ok(/^Залата е тъмна\.\s*още$/.test($('#liveNotes').textContent.trim()), $('#liveNotes').textContent);
    $('#liveNotes .more').click(); ok(/дълго обяснение/.test($('#liveNotes').textContent), '„още“ я показва цялата');
    setMode('edit'); notesOpen = null; renderLive(); ok(/дълго обяснение/.test($('#liveNotes').textContent), 'в Редакция – цялата');
  });
  test('„Задръж“: стъпка, която продължава сама, чака GO; GO маха задържането', () => {
    const i = idx('c3'); show.cues[i].end = 'next';
    pick(i); GO(); renderLive();
    const b = $('#btnHold'); ok(!b.classList.contains('hidden'), 'бутонът се вижда');
    b.click(); ok(live.holdAuto, 'задържано'); ok(/задържано – чака GO/.test($('#cueLen').textContent), $('#cueLen').textContent);
    tick(200000); eq(live.cue, i, 'не продължи сама');
    GO(); eq(live.cue, i + 1, 'GO продължава'); ok(!live.holdAuto, 'задържането е махнато');
  });
  test('„Задръж“ по време на отброяването спира отброяването; ×  – пак сама', () => {
    const i = idx('c3'); show.cues[i].end = 'next'; show.cues[i].endDelay = 5;
    pick(i); GO(); tick(17000); ok(live.autoAt > 0, 'отброява');
    holdStep(true); eq(live.autoAt, 0); tick(10000); eq(live.cue, i, 'остана');
    holdStep(false); ok(live.autoAt > 0, 'пак отброява'); tick(6000); eq(live.cue, i + 1, 'продължи сама');
  });
  test('Слой в Свойства: колелцето мени силата му – същата като в „Звучи сега“', () => {
    setMode('edit'); const L = show.layers.find(l => l.kind === 'audio'); selectLayer(L.id); const e = $('#insp input[data-lv="' + L.id + '"]'), v = +e.value;
    e.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true })); const a = +e.value; lvlDrag = false;
    ok(a !== v, 'мести се'); eq(show.settings.layerVol[L.id], a, 'силата на слоя'); eq(+$('#mixer input[data-lv="' + L.id + '"]').value, a, 'и в „Звучи сега“');
  });
  /* ---------- действия на сцената ---------- */
  const ids = () => [...$$('#liveLines .lrow')].map(r => r.dataset.id);
  const actBtn = (id, t) => [...$('#liveLines .lrow.act[data-id="' + id + '"]').querySelectorAll('.act-btns button')].find(b => b.textContent === t);
  test('Действие: „+ ◇“ на реплика – действие точно след нея; пишеш направо в СЕГА; не е в тайм-лайна; ⌘Z', () => {
    setMode('edit'); pick(1); eq(layersOf('action').length, 0, 'в началото няма слой „Действия“');
    ok(/^Стъпка /.test($('#linesH').textContent), 'Редакция без пусната стъпка – в СЕГА е избраната: ' + $('#linesH').textContent);
    ok(!$('[data-add="action"]'), 'в лентата на тайм-лайна няма бутон за действие');
    $('#liveLines .lrow.kid[data-id="L1"] .add-act').click();
    const a = show.cues[1].items.find(i => i.type === 'action'); ok(a, 'добави действие');
    eq(a.after, 'L1', 'след репликата'); ok(!('start' in a), 'без време');
    const L = layerOf(a); eq(L.kind, 'action'); eq(L.color, LAYER_KINDS.action.color, 'свой цвят');
    eq(ids()[ids().indexOf('L1') + 1], a.id, 'в списъка – точно под репликата');
    const ta = document.activeElement; ok(ta && ta.matches('#liveLines textarea.act-edit'), 'курсорът е в новото действие');
    ta.value = 'Чакай Йосиф да се разсъни\nпосле GO'; ta.dispatchEvent(new Event('input'));
    eq(a.text, 'Чакай Йосиф да се разсъни\nпосле GO', 'пише се свободно, и на няколко реда');
    ok(document.activeElement === ta, 'докато пишеш, списъкът не се прерисува');
    ta.dispatchEvent(new Event('change')); ta.blur(); renderAll();
    ok(!$('.blk[data-id="' + a.id + '"]'), 'не е блок в тайм-лайна'); ok(!$('.lane[data-layer="' + L.id + '"]'), 'няма ред „Действия“ в тайм-лайна');
    ok(/действия/.test($$('#cues .cue')[1].textContent), 'в списъка със стъпки: „◇ действия“');
    key('KeyZ', 'z', { metaKey: true }); eq(show.cues[1].items.find(i => i.type === 'action').text, '', '⌘Z – текстът');
    key('KeyZ', 'z', { metaKey: true }); ok(!show.cues[1].items.some(i => i.type === 'action'), '⌘Z – и действието');
  });
  test('Действие: ↑ ↓ го местят преди/след редовете и другите действия; ✕ го трие; „+ ◇“ идва най-горе след реда', () => {
    const c = show.cues[1], mk = (after, text) => { const x = newItem('action'); x.after = after; x.text = text; c.items.push(x); return x; };
    const a = mk('L1', 'Ангелът слиза'), b = mk('L1', 'Мария се обръща');
    setMode('edit'); pick(1);
    eq(ids().join(), ['L1', a.id, b.id, 'L2'].join(), 'след L1 – по реда си');
    actBtn(a.id, '↓').click(); eq(ids().join(), ['L1', b.id, a.id, 'L2'].join(), '↓ – под другото действие');
    actBtn(a.id, '↓').click(); eq(ids().join(), ['L1', b.id, 'L2', a.id].join(), '↓ – след втората реплика'); eq(findItem(a.id).after, 'L2');
    ok(actBtn(a.id, '↓').disabled, 'най-долу');
    actBtn(a.id, '↑').click(); actBtn(a.id, '↑').click(); actBtn(a.id, '↑').click();
    eq(ids().join(), [a.id, 'L1', b.id, 'L2'].join(), '↑ – преди първата реплика'); eq(findItem(a.id).after, '');
    ok(actBtn(a.id, '↑').disabled, 'най-горе');
    key('KeyZ', 'z', { metaKey: true }); eq(findItem(a.id).after, 'L1', '⌘Z – едно място назад');
    actBtn(b.id, '✕').click(); ok(!findItem(b.id), '✕ – изтрито');
    $('#liveLines .lrow.kid[data-id="L1"] .add-act').click();
    const n = show.cues[1].items.find(i => i.type === 'action' && i.id !== a.id); ok(n, 'ново');
    eq(ids().slice(0, 3).join(), ['L1', n.id, a.id].join(), 'новото – точно под реда, над старото');
    ok(document.activeElement.matches('textarea.act-edit'), 'курсорът е в него');
    setMode('show'); ok(!$('#liveLines textarea'), 'смяна към Шоу (⌘E) докато пишеш – списъкът е за Шоу');
  });
  test('Действие: бутонът „+ Действие“ слага новото най-долу – след действията, които вече са там', () => {
    setMode('edit'); pick(1); const add = t => { $('#liveLines .add-act-end').click(); const ta = document.activeElement; ok(ta.matches('textarea.act-edit'), 'курсорът е в новото'); ta.value = t; ta.dispatchEvent(new Event('input', { bubbles: true })); ta.dispatchEvent(new Event('change', { bubbles: true })); ta.blur(); };
    add('Първо'); add('Второ'); add('Трето');
    eq(ids().slice(-3).map(id => findItem(id).text).join(), 'Първо,Второ,Трето', 'по реда на писане');
    eq(scriptSeq(curCue()).filter(i => i.type === 'action').map(i => i.text).join(), 'Първо,Второ,Трето', 'и в сценария');
  });
  test('Действие в Шоу: стои до смяната; „● сега“, щом тръгне редът преди него; „станало“ при следващия; дължината не се мени', () => {
    const c = show.cues[1], len0 = cueLength(c), end0 = autoEnd(c).t;
    const mk = (after, text) => { const x = newItem('action'); x.after = after; x.text = text; c.items.push(x); return x; };
    const a0 = mk('', 'Мария влиза'), a1 = mk('L1', 'Чакай Йосиф да се разсъни'), aE = mk('L2', '');
    eq(cueLength(c), len0, 'дължината на стъпката е същата'); eq(autoEnd(c).t, end0, 'краят – също');
    setMode('show'); pick(1); GO(); renderLive();
    const row = x => $('#liveLines .lrow.act[data-id="' + x.id + '"]');
    eq($('#linesH').textContent, 'Реплики и действия');
    eq(ids().join(), [a0.id, 'L1', a1.id, 'L2'].join(), 'по реда на сценария');
    ok(row(a0).classList.contains('now') && /сега/.test(row(a0).textContent), 'в началото – сега');
    ok(!row(a1).classList.contains('now') && !/сега|станало/.test(row(a1).textContent), 'след репликата – още не');
    ok(!row(aE), 'празно действие не се вижда в Шоу');
    ok(!$('#liveLines textarea, #liveLines .act-btns, #liveLines .add-act, #liveLines .add-act-end'), 'в Шоу не се пише');
    eq(row(a1).style.getPropertyValue('--c').trim(), layerColor(layerOf(a1)), 'в цвета на слоя');
    tick(1000); renderLive();
    ok(row(a1).classList.contains('now'), 'репликата тръгна – действието е „сега“');
    ok(row(a0).classList.contains('done') && /станало/.test(row(a0).textContent), 'първото – станало');
    tick(5000); renderLive();
    ok(row(a1).classList.contains('done'), 'следващата реплика – станало');
    eq(live.activeLine && live.activeLine.type, 'line', 'текущата реплика си остава реплика');
    eq(nextLine() && nextLine().type, 'line', 'суфльорът показва реплики, не действия');
  });
  test('Действие след запис: „сега“, когато записът свърши; стъпката пак свършва (действието не я задържа)', () => {
    const i = idx('c3'), c = show.cues[i], x = newItem('action'); x.after = 'v2'; x.text = 'Чакай Йосиф'; c.items.push(x); c.end = 'wait';
    setMode('show'); pick(i); GO(); tick(12000); renderLive();
    const row = () => $('#liveLines .lrow.act[data-id="' + x.id + '"]');
    ok(row() && !row().classList.contains('now'), 'записът още звучи – не е „сега“');
    tick(4600); renderLive();
    ok(row().classList.contains('now'), 'записът свърши – „сега“');
    ok(stepEnded(i), 'стъпката е изиграна – действието не я задържа');
  });
  test('Стари действия (по време) отиват между редовете; копие на стъпка; изтрит ред – действието остава на мястото', () => {
    const c = show.cues[1];
    c.items.push({ id: 'aOld', type: 'action', layer: 'L-text', start: 3, dur: 5, text: 'Пастирите стават' }, { id: 'aOld0', type: 'action', start: 0.5, text: 'В началото' });
    normalize();
    eq(findItem('aOld').after, 'L1', 'на 0:03 – след репликата на 0:01'); eq(findItem('aOld0').after, '', 'на 0:00.5 – в началото');
    ok(!('start' in findItem('aOld')) && !('dur' in findItem('aOld')), 'без време'); eq(layerOf(findItem('aOld')).kind, 'action');
    eq(scriptSeq(c).map(x => x.id).join(), 'aOld0,L1,aOld,L2', 'редът');
    normalize(); eq(findItem('aOld').after, 'L1', 'второ отваряне – същото');
    const d = newItem('action'); d.after = 'L2'; d.text = 'Звездата светва'; c.items.push(d);
    setMode('edit'); selectCue(1); duplicateCue();
    const cp = show.cues[2], cl2 = cp.items.find(i => i.type === 'line' && i.start === 6), ca = cp.items.find(i => i.type === 'action' && i.text === 'Звездата светва');
    ok(cl2.id !== 'L2', 'копието има свои id'); eq(ca.after, cl2.id, 'действието в копието – след своята реплика');
    deleteItem(show.cues[1], findItem('L2'));
    eq(findItem(d.id).after, 'L1', 'изтрита реплика – действието е след реда преди нея');
    eq(scriptSeq(show.cues[1]).map(x => x.id).slice(-1)[0], d.id, 'и си е последно');
  });
  test('Действие в Свойства: само текст – без време и без „▶ Пробвай“; в „Блокове“ не се брои', () => {
    setMode('edit'); pick(1); const n0 = $$('#insp .irow').length;
    const a = newItem('action'); a.after = 'L1'; a.text = 'Ангелът се появява'; show.cues[1].items.push(a); renderAll();
    eq($$('#insp .irow').length, n0, 'не е в „Блокове“');
    sel.item = a.id; renderInspector();
    ok([...$$('#insp label')].some(l => l.textContent === 'Какво става'), 'поле за свободен текст');
    ok(![...$$('#insp label')].some(l => l.textContent === 'Начало'), 'без време');
    ok(![...$$('#insp button')].some(b => /Пробвай/.test(b.textContent)), 'без „▶ Пробвай“ – нищо не звучи');
  });
  test('Горе вляво е СЕГА: стъпката, която върви, и часовникът; рамката е по състоянието; СЛЕДВА е ред отдолу', () => {
    setMode('show'); pick(1);
    ok($('#transport #nowBox #liveCue') && $('#transport #nowBox #cueClock'), 'СЕГА и часовникът са горе вляво');
    ok($('#now > #nextBox'), 'СЛЕДВА е ред под горната лента');
    ok(!$('#nowBox').classList.contains('run'), 'преди GO – не е зелено');
    GO(); ok($('#nowBox').classList.contains('run'), 'върви – зелено'); ok(/Деца/.test($('#liveCue').textContent), 'името на стъпката');
    key('Escape', 'Escape'); renderLive(); ok($('#nowBox').classList.contains('stop'), 'СТОП – друга рамка');
  });
  test('Списъкът със стъпки следва сценката: текущата не слиза под 2/3 (отдолу има още); накрая маркерът стига до края', () => {
    for (let k = 0; k < 30; k++) show.cues.push({ id: 'z' + k, name: 'Празна ' + k, scene: '', items: [], end: 'wait', stopLayers: [] });
    const box = $('#cues'); box.style.flex = 'none'; box.style.height = '360px';
    try {
      setMode('show'); pick(0); box.scrollTop = 0; renderAll(); let scrolled = false;
      for (let k = 0; k < show.cues.length; k++) {
        go(k); renderAll();
        const r = box.querySelector('.cue.running'), a = r.getBoundingClientRect(), b = box.getBoundingClientRect();
        const atEnd = box.scrollTop >= box.scrollHeight - box.clientHeight - 1;
        ok(a.top >= b.top - 1 && a.bottom <= b.bottom + 1, 'стъпка ' + (k + 1) + ' се вижда');
        if (!atEnd) ok(a.bottom - b.top <= b.height * 0.67 + 1, 'стъпка ' + (k + 1) + ' – не под 2/3: ' + Math.round(a.bottom - b.top) + ' от ' + Math.round(b.height));
        if (box.scrollTop > 0) scrolled = true;
      }
      ok(scrolled, 'списъкът се превърта сам'); eq(live.cue, show.cues.length - 1, 'стигна последната');
      ok(box.scrollTop >= box.scrollHeight - box.clientHeight - 1, 'накрая – до края');
    } finally { box.style.flex = ''; box.style.height = ''; }
  });
  test('Действие в чужд слой (напр. от стар файл) отива в слоя „Действия“', () => {
    const it = { id: 'aX', type: 'action', layer: 'L-text', start: 1, text: 'Пастирите стават' };
    migrateItem(it); eq(layerOf(it).kind, 'action', 'в слой за действия'); eq(layerOf(it).name, 'Действия');
  });
  /* ---------- маркерът „край“ на стъпката ---------- */
  test('Край по блоковете: маркерът е в края на гласа (+ изчакването); музиката в цикъл не се брои', () => {
    const i = idx('c3'), c = show.cues[i];
    near(autoEnd(c).t, 16, 1e-9, 'гласът 10 + 6 сек; музиката в цикъл – не');
    eq(endMarkAt(c), 16, 'чака GO – без изчакване');
    c.end = 'next'; c.endDelay = 2; pick(i); renderTimeline();
    eq(endMarkAt(c), 18, 'с изчакване 2 сек');
    eq($('#endFlag').textContent, '→ ' + (i + 2), 'флагчето казва накъде');
    ok($('#endMark').classList.contains('auto'), 'по блоковете – пунктир');
    near(parseFloat($('#endMark').style.left), LABEL_W + 18 * pps, 0.5, 'линията е на 0:18');
    ok($('#endPause'), 'изчакването се вижда'); near(parseFloat($('#endPause').style.width), 2 * pps, 0.5);
    const k = idx('c4'); show.cues[k].end = 'next'; pick(k); renderTimeline();
    eq($('#endFlag').textContent, 'чака GO', 'нищо не свършва само – чака GO');
    show.cues[k].endAt = 5; renderTimeline(); eq($('#endFlag').textContent, '→ ' + (k + 2), 'с ръчен край – има край');
    ok(!readiness().some(r => r.ci === k && r.kind === 'end'), '„Липсват“ вече не я брои');
  });
  test('Ръчен край по-рано: стъпката продължава при маркера и гласът спира (изчакването не важи)', () => {
    const i = idx('c3'), c = show.cues[i]; c.end = 'next'; c.endDelay = 3; c.endAt = 12;
    pick(i); GO(); tick(10500); ok(pbOf('v2'), 'гласът тръгна');
    tick(800); eq(live.cue, i, 'до 0:12 – още тук');
    tick(400); eq(live.cue, i + 1, 'на 0:12 – следващата'); ok(!pbOf('v2'), 'гласът спира');
  });
  test('Ръчен край по-късно: тишина до маркера; лентата в СЕГА и тайм-лайнът го показват', () => {
    const i = idx('c3'), c = show.cues[i]; c.end = 'next'; c.endAt = 25;
    pick(i); renderTimeline();
    const trackW = parseFloat($('#timeline .ruler .track').style.width);
    ok(LABEL_W + 25 * pps < LABEL_W + trackW, 'маркерът се побира в тайм-лайна');
    ok($('#endMark').classList.contains('manual'), 'ръчен – плътна линия');
    GO(); tick(17000); eq(live.cue, i, 'гласът свърши, но краят е по-късно'); ok(!cueDone(), 'още не е краят');
    renderLive(); ok($('#strip .endm.manual'), 'краят е и на лентата в СЕГА'); tickLive(); ok(/\/ 0:25/.test($('#cueLen').textContent), $('#cueLen').textContent);
    tick(6800); eq(live.cue, i, '0:24.4'); tick(800); eq(live.cue, i + 1, '0:25 – следващата');
  });
  test('Ръчен край: пауза го отлага; блоковете след него са бледи', () => {
    const i = idx('c3'), c = show.cues[i]; c.end = 'next'; c.endAt = 12;
    pick(i); renderTimeline();
    ok($('.blk[data-id="v2"]').classList.contains('after-end') === false, 'гласът почва преди края');
    c.endAt = 8; renderTimeline(); ok($('.blk[data-id="v2"]').classList.contains('after-end'), 'след края – блед'); ok(!$('.blk[data-id="mB"]').classList.contains('after-end'));
    c.endAt = 12;
    GO(); tick(5000); togglePause(); ok(live.pausedAt > 0, 'пауза');
    tick(20000); eq(live.cue, i, 'на пауза не продължава');
    togglePause(); tick(6200); eq(live.cue, i, 'още 0:11.8'); tick(400); eq(live.cue, i + 1, '0:12 след паузата');
  });
  test('Маркерът „край“: влачене – ръчен край (чака GO → сама към следващата); двоен клик – по блоковете; ⌘Z', () => {
    const i = idx('c1'), c = show.cues[i]; pick(i); renderTimeline();
    const rt = $('#timeline .ruler .track'), fl = $('#endFlag'), x0 = fl.getBoundingClientRect().left + 2;
    const P = (type, x) => fl.dispatchEvent(new PointerEvent(type, { clientX: x, button: 0, pointerId: 1, bubbles: true }));
    P('pointerdown', x0); P('pointermove', x0 + 1); P('pointerup', x0 + 1);
    ok(!manualEnd(c), 'клик без движение не мести');
    const fl2 = $('#endFlag'), P2 = (type, x) => fl2.dispatchEvent(new PointerEvent(type, { clientX: x, button: 0, pointerId: 1, bubbles: true }));
    const x9 = rt.getBoundingClientRect().left + 9 * pps;
    P2('pointerdown', fl2.getBoundingClientRect().left + 2); P2('pointermove', x9); P2('pointerup', x9);
    ok(manualEnd(c), 'ръчен край'); near(c.endAt, 9, snapStep() + 1e-9, 'там, където го пусна');
    eq(c.end, 'next', 'чакаше GO → сама към следващата');
    $('#endFlag').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    ok(!manualEnd(c), 'двоен клик – пак по блоковете');
    key('KeyZ', 'z', { metaKey: true }); ok(manualEnd(show.cues[i]), '⌘Z връща ръчния край');
    key('KeyZ', 'z', { metaKey: true }); ok(!manualEnd(show.cues[i]), 'още ⌘Z – няма'); eq(show.cues[i].end, 'wait', '…и пак чака GO');
    setMode('show'); renderTimeline(); const f3 = $('#endFlag'), r3 = f3.getBoundingClientRect().left;
    f3.dispatchEvent(new PointerEvent('pointerdown', { clientX: r3 + 2, button: 0, pointerId: 1, bubbles: true }));
    f3.dispatchEvent(new PointerEvent('pointermove', { clientX: r3 + 80, button: 0, pointerId: 1, bubbles: true }));
    f3.dispatchEvent(new PointerEvent('pointerup', { clientX: r3 + 80, button: 0, pointerId: 1, bubbles: true }));
    ok(!manualEnd(show.cues[i]), 'в Шоу не се влачи');
  });
  test('Свойства: „Край“ – число = ръчен край, празно = по блоковете; изчакването се крие', () => {
    const i = idx('c3'), c = show.cues[i]; c.end = 'next'; pick(i); sel.item = null; renderInspector();
    const inp = () => [...$$('#insp input[type=number]')].find(x => x.placeholder && /0:16/.test(x.placeholder));
    ok(inp(), 'полето показва края по блоковете (0:16)');
    ok([...$$('#insp label')].some(l => l.textContent === 'Изчакване'), 'има изчакване');
    inp().value = '14'; inp().dispatchEvent(new Event('change')); eq(c.endAt, 14);
    ok(![...$$('#insp label')].some(l => l.textContent === 'Изчакване'), 'с ръчен край – без изчакване');
    ok(/0:14/.test($$('#cues .cue')[i].querySelector('.len').textContent), 'списъкът показва 0:14 (по блоковете е 0:20)');
    inp().value = ''; inp().dispatchEvent(new Event('change')); ok(!manualEnd(c), 'празно – по блоковете');
  });
  test('Шоу: „▶ Пак“ пуска изиграния глас още веднъж', () => {
    setMode('show'); pick(0); GO(); tick(11000); renderLive();
    const b = $('#liveLines .again'); ok(b, 'бутон „▶ Пак“ на изиграния глас');
    b.click(); ok(pbOf('v1'), 'гласът звучи пак');
  });
  test('Шоу: Home – само при второ натискане; в Редакция – веднага', () => {
    setMode('show'); pick(2); GO(); stopPressed(); tick(3000);
    key('Home', 'Home'); eq(live.cue, 2, 'първото натискане само пита');
    key('Home', 'Home'); eq(live.cue, -1, 'второто връща в началото');
  });
  test('Шоу: стената се изключва само при второ натискане на ProPres', () => {
    setMode('show'); ok(show.settings.pp.enabled);
    $('#ppPill').click(); ok(show.settings.pp.enabled, 'първото натискане само пита');
    $('#ppPill').click(); ok(!show.settings.pp.enabled, 'второто изключва');
    $('#ppPill').click(); ok(show.settings.pp.enabled, 'включването е с едно натискане');
  });
  test('Шоу: „Файлове“ и „Проекти“ са скрити (Файлове пускат звук в залата)', () => {
    setMode('show'); renderAll();
    eq(getComputedStyle($('#btnMedia')).display, 'none'); eq(getComputedStyle($('#btnProjects')).display, 'none');
    setMode('edit'); ok(getComputedStyle($('#btnMedia')).display !== 'none');
  });
  test('Прозорец отворен: Enter не пуска GO, а казва защо', () => {
    pick(0); openHelp(); key('Enter', 'Enter');
    eq(live.cue, -1, 'GO не тръгна'); ok(/затвори прозореца/.test($('#toasts').textContent), $('#toasts').textContent);
    closeModal();
  });
  test('Фокус в друг прозорец: червена ивица над GO в Шоу; клик – махна', () => {
    setMode('show'); window.dispatchEvent(new Event('blur'));
    ok(document.body.classList.contains('nofocus')); eq(getComputedStyle($('#focusWarn')).display, 'block');
    $('#focusWarn').click(); ok(!document.body.classList.contains('nofocus'));
    window.dispatchEvent(new Event('blur')); window.dispatchEvent(new Event('focus')); ok(!document.body.classList.contains('nofocus'));
  });
  test('Плъзгач, пипнат с мишката, пуска фокуса (стрелките не местят силата)', () => {
    const m = $('#lvMaster'); m.focus(); eq(document.activeElement, m);
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); ok(document.activeElement !== m, 'фокусът е пуснат');
  });
  test('Тайм-лайн: ▾ го скрива (само лентата) – помни се за режима', () => {
    const k = 'scenka.tlFold.' + mode, old = localStorage.getItem(k);
    try {
      localStorage.removeItem(k); applySplit();
      $('#btnTlFold').click(); ok(document.body.classList.contains('tl-fold'));
      near($('#tlWrap').getBoundingClientRect().height, TL_BAR_H, 1.5, 'само лентата');
      eq(getComputedStyle($('#tlScroll')).display, 'none');
      $('#btnTlFold').click(); ok(!document.body.classList.contains('tl-fold')); ok($('#tlWrap').getBoundingClientRect().height > 100);
    } finally { if (old == null) localStorage.removeItem(k); else localStorage.setItem(k, old); applySplit(); }
  });

  test('Тайм-лайн: в Шоу е скрит, докато не го отвориш; в Редакция – отворен', () => {
    const keys = ['show', 'edit'].map(m => { mode = m; return FOLD_KEY(); }); mode = 'edit';
    const old = keys.map(k => localStorage.getItem(k));
    try {
      keys.forEach(k => localStorage.removeItem(k));
      setMode('show'); ok(document.body.classList.contains('tl-fold'), 'Шоу – скрит');
      ok(/Тайм-лайн/.test($('#btnTlFold').textContent), 'бутонът казва какво отваря');
      eq(getComputedStyle($('#tlBar .zoom')).display, 'none', 'скрит – без „Мащаб“');
      $('#btnTlFold').click(); ok(!document.body.classList.contains('tl-fold'), 'отворен'); eq(localStorage.getItem(FOLD_KEY()), '0', 'запомнено');
      setMode('edit'); ok(!document.body.classList.contains('tl-fold'), 'Редакция – отворен');
      setMode('show'); ok(!document.body.classList.contains('tl-fold'), 'Шоу помни избора');
    } finally { keys.forEach((k, i) => old[i] == null ? localStorage.removeItem(k) : localStorage.setItem(k, old[i])); setMode('edit'); }
  });
  test('Продължи след презареждане: GO помни СЛЕДВА; стартовият екран го предлага (без звук)', () => {
    try {
      pick(2); GO(); eq(readResume(), 3, 'помни СЛЕДВА = стъпка 4');
      const ov = h('div', { id: 'startOverlay' }, h('div', { class: 'start-box' }, h('button', { id: 'btnStart' }, 'Започни')));
      document.body.append(ov); offerResume();
      const b = ov.querySelector('.resume'); ok(b && /Продължи от стъпка 4 .*– След песента/.test(b.textContent), b && b.textContent);
      ov.remove();
      stopPressed(); tick(3000); stopPressed(); tick(1100); stopPressed();
      eq(readResume(), null, 'в началото – нищо за продължаване');
    } finally { localStorage.removeItem(resumeKey()); }
  });
  test('Пробният адрес: аудио знакът е жълт („ПРОБА – без звук“), не зелен', () => {
    renderOut(); ok($('#outPill').classList.contains('warn'), $('#outPill').className); ok(/ПРОБА/.test($('#outPill').textContent));
  });

  test('Шоу: „Преди началото“ – проверка вместо празната колона; изчезва след GO; не в Редакция', () => {
    setMode('show'); renderLive();
    ok($('#preflight'), 'има проверка'); eq($('#linesH').textContent, 'Преди началото');
    const rows = $$('#preflight .pf-row'), txt = $('#preflight').textContent;
    ok(rows.length >= 5, 'редове: ' + rows.length);
    ok(/Адрес.*Пробен/.test(txt) && rows[0].classList.contains('bad'), 'пробният адрес е червен');
    ok(/Звук/.test(txt) && /Стена/.test(txt) && /Суфльор/.test(txt) && /Подготовка/.test(txt), txt);
    ok(/1 от 3 имат резервен запис|имат резервен запис/.test(txt), 'резервните записи на децата');
    ok(/СЛЕДВА е стъпка 1/.test(txt));
    pick(3); renderLive(); ok(/СЛЕДВА е стъпка 4/.test($('#preflight').textContent), 'предупреждава, ако СЛЕДВА не е 1');
    btn('Към стъпка 1', '#preflight').click(); eq(standbyIdx(), 0, 'бутонът връща СЛЕДВА на 1');
    show.settings.pp.enabled = false; renderLive(); ok(btn('Включи', '#preflight'), 'изключена стена – бутон „Включи“');
    show.settings.pp.enabled = true;
    GO(); ok(!$('#preflight'), 'след GO я няма'); eq($('#linesH').textContent, 'Реплики и гласове');
    reset(); renderLive(); ok(!$('#preflight'), 'в Редакция – няма');
  });
  test('„Преди началото“: суфльорът се вижда, когато каже „hello“', () => {
    setMode('show'); prompterSeenAt = 0; renderLive();
    ok(/не е отворен/.test($('#preflight').textContent));
    prompterSeenAt = Date.now(); renderLive(); ok(/Суфльор\s*отворен/.test($('#preflight').textContent), $('#preflight').textContent);
    prompterSeenAt = 0;
  });

  test('Суфльор: Enter, интервал, Esc и стрелките оттам действат като в пулта – само за този пулт', () => {
    const k = (code, key, to = INST) => onPrompterMsg({ type: 'key', code, key, to });
    pick(0);
    k('Enter', 'Enter', 'друг-пулт'); eq(live.cue, -1, 'клавиш за друг пулт – нищо');
    k('Enter', 'Enter'); eq(live.cue, 0, 'Enter – GO');
    k('ArrowRight', 'ArrowRight'); k('ArrowDown', 'ArrowDown'); eq(standbyIdx(), 3, '→ и ↓ – СЛЕДВА надолу');
    k('ArrowLeft', 'ArrowLeft'); eq(standbyIdx(), 2, '← – нагоре');
    tick(600); k('Space', ' '); ok(live.pausedAt > 0, 'интервал – пауза');
    k('Space', ' '); eq(live.pausedAt, 0, 'още веднъж – продължава');
    k('Escape', 'Escape'); eq(transportState(), 'fading', 'Esc – СТОП');
    tick(5000); k('Home', 'Home'); k('Home', 'Home'); ok(live.cue >= 0, 'Home от суфльора не минава');
    k('KeyE', 'e'); eq(mode, 'edit');
  });
  test('Суфльор: стрелките оттам никога не местят блок, дори когато в Редакция има избран', () => {
    setMode('edit'); pick(0); sel.item = 'v1'; const was = item('v1').start;
    const k = (code) => onPrompterMsg({ type: 'key', code, key: code, to: INST });
    k('ArrowRight'); eq(item('v1').start, was, '→ от суфльора – блокът стои'); eq(standbyIdx(), 1, '→ сменя СЛЕДВА');
    sel.item = 'v1'; k('ArrowLeft'); eq(item('v1').start, was, '← – също'); eq(standbyIdx(), 0, '← връща СЛЕДВА');
  });
  test('Суфльор: докато е отворена обиколка, клавишите оттам не стигат до пулта', () => {
    pick(0); startTour('intro');
    onPrompterMsg({ type: 'key', code: 'Enter', key: 'Enter', to: INST });
    eq(live.cue, -1); eq(tour.i, 0, 'и обиколката не се мести'); endTour();
  });
  test('Суфльор: „Следва“ показва репликата от СЛЕДВА нататък (↑ ↓ я сменят)', () => {
    pick(0); eq(lastPrompter.next && lastPrompter.next.who, 'Мария', 'преди началото – от стъпка 1');
    pick(4); eq(lastPrompter.next && lastPrompter.next.who, 'Ангел', 'СЛЕДВА = 5 → Ангел');
    pick(0); GO(); pick(6); eq(lastPrompter.next && lastPrompter.next.who, 'Всички', 'докато върви – от ръчната СЛЕДВА');
  });
  test('Суфльор: пултът праща само промените; на „hello“ – винаги', () => {
    let got = [];
    bc.postMessage = m => got.push(m);                 // броим изпратеното (каналът е асинхронен)
    try {
      renderAll(); got = [];
      renderAll(); renderAll(); eq(got.length, 0, 'без промяна – нищо');
      pick(4); eq(got.length, 1, 'нова СЛЕДВА – едно');
      onPrompterMsg({ type: 'hello' }); eq(got.length, 2, 'hello – винаги');
      eq(got[0].from, INST); eq(got[0].run, true);
    } finally { delete bc.postMessage; prompterSeenAt = 0; }
  });
  test('Суфльор: клавишите са в неговия прозорец – ивицата казва, че работят (не е червена)', () => {
    const red = () => /229, 83, 75/.test(getComputedStyle($('#focusWarn')).backgroundColor);
    try {
      setMode('show'); document.body.classList.add('nofocus');
      ok(red(), 'клавишите са другаде – червено');
      onPrompterMsg({ type: 'focus', on: true });
      ok(/идват от суфльора/.test($('#focusWarn').textContent) && !red(), 'в суфльора – спокойно');
      onPrompterMsg({ type: 'focus', on: false });
      ok(/не стигат до пулта/.test($('#focusWarn').textContent) && red(), 'пак другаде – червено');
    } finally { document.body.classList.remove('nofocus'); onPrompterMsg({ type: 'focus', on: false }); }
  });
  test('Суфльор (страницата): показва репликата, следва пулта, който върви, и му праща клавишите', async () => {
    const wait = ms => new Promise(r => realSetTimeout(r, ms));
    // Часовникът на тестовете е ускорен, а съобщенията между прозорците минават през браузъра в истинско време:
    // заявката до сървъра спира ускорения часовник, докато дойде отговор (иначе на натоварен компютър 12 s минават за миг).
    const f0 = window.fetch, until = async (f, ms = 12000) => { for (let t = 0; t < ms; t += 20) { if (f()) return true; await f0('/api/version'); await wait(20); } return false; };
    const fr = h('iframe', { src: '/prompter.html?test', style: 'position:fixed;left:0;top:0;width:640px;height:360px;opacity:0;pointer-events:none;border:0' });
    const ch = new BroadcastChannel('scenka-test');
    prompterSeenAt = 0; document.body.append(fr);
    try {
      ok(await until(() => Date.now() - prompterSeenAt < 5000), 'суфльорът каза „hello“');
      const doc = () => fr.contentDocument, txt = id => doc().getElementById(id).textContent;
      pick(1); GO(); tick(1200);
      ok(await until(() => txt('text') === 'Първа реплика'), 'репликата: ' + txt('text'));
      ok(/Следва – Йосиф/.test(txt('next')), txt('next'));
      ch.postMessage({ type: 'state', from: 'друг', run: false, scene: '', cue: 'x', who: 'Чужд', text: 'Чужда реплика', next: null });
      ok(await until(() => fr.contentWindow.eval('pults.has("друг")')), 'суфльорът получи чуждото съобщение');
      eq(txt('text'), 'Първа реплика', 'пулт, който не върви, не го мести');
      const sb = standbyIdx();
      doc().dispatchEvent(new fr.contentWindow.KeyboardEvent('keydown', { code: 'ArrowDown', key: 'ArrowDown', bubbles: true }));
      ok(await until(() => standbyIdx() === sb + 1), '↓ в суфльора смени СЛЕДВА: ' + standbyIdx());
      ok(/пулт: СЛЕДВА/.test(txt('echo')), 'суфльорът показва, че е пратил');
      doc().dispatchEvent(new fr.contentWindow.KeyboardEvent('keydown', { code: 'KeyF', key: '+', bubbles: true }));
      await wait(60); eq(standbyIdx(), sb + 1, 'неговите клавиши (размер) не отиват в пулта');
    } finally { ch.close(); fr.parentNode && fr.parentNode.removeChild(fr); prompterSeenAt = 0; }
  });
  test('Суфльор: пробният пулт отваря пробен суфльор (друг канал – не стига до истинския)', async () => {
    const src = await (await fetch('/prompter.html')).text();
    ok(/has\('test'\) \? 'scenka-test' : 'scenka'/.test(src), 'prompter.html избира канала по ?test');
    const o = window.open; let url = '';
    window.open = u => { url = u; return null; };
    try { openPrompter(); ok(/^\/prompter\.html\?test(&lang=(bg|en))?$/.test(url), url); } finally { window.open = o; }
  });
  test('СЛЕДВА показва първото изречение от бележката на следващата стъпка (в Шоу)', () => {
    show.cues[1].notes = 'Децата излизат. Дълга бележка за после.';
    setMode('show'); pick(1); renderLive();
    eq($('#nextNote').textContent, 'Децата излизат.'); ok(getComputedStyle($('#nextNote')).display !== 'none');
    setMode('edit'); eq(getComputedStyle($('#nextNote')).display, 'none', 'в Редакция – скрита');
  });
  test('GO свети, когато е ред (стъпката е изиграна), но не докато детето говори', () => {
    pick(0); GO(); tick(11000); tickLive(); ok($('#btnGo').classList.contains('ready'), 'гласът свърши – GO свети');
    pick(4); GO(); tick(500); tickLive(); ok(!$('#btnGo').classList.contains('ready'), 'реплика на живо – не свети');
  });
  test('Шоу: празните редове на тайм-лайна са скрити; в Редакция – всички', () => {
    pick(2); renderTimeline();
    const lanes = $$('#timeline .lane'), empty = $$('#timeline .lane.empty');
    ok(empty.length > 0 && empty.length < lanes.length, 'има празни');
    ok(getComputedStyle(empty[0]).display !== 'none', 'в Редакция се виждат');
    setMode('show'); renderTimeline(); eq(getComputedStyle($('#timeline .lane.empty')).display, 'none', 'в Шоу – скрити');
  });
  test('Шоу, сценката върви: Enter при отворен прозорец го затваря и пуска GO', () => {
    setMode('show'); pick(0); GO(); openHelp(); ok(modalOpen());
    key('Enter', 'Enter'); tick(600);
    ok(!modalOpen(), 'прозорецът се затвори'); eq(live.cue, 1, 'GO пусна стъпка 2');
  });
  test('Обиколката не тръгва, докато сценката върви (бутонът е неактивен)', () => {
    pick(0); GO(); renderAll(); ok($('#btnTour').disabled, 'бутонът е неактивен');
    startTour('intro'); ok(!tourOpen(), 'не се отвори');
    stopPressed(); tick(3000); renderAll(); ok(!$('#btnTour').disabled);
  });
  test('Стената не се изключва с едно натискане и в Редакция, докато сценката върви', () => {
    pick(0); GO(); $('#ppPill').click(); ok(show.settings.pp.enabled, 'първото само пита');
    $('#ppPill').click(); ok(!show.settings.pp.enabled, 'второто изключва');
  });
  test('Докато върви: „Върни“ версия е забранено; ▶ на файл е неактивен', async () => {
    const calls = srvMock([]);
    pick(0); GO();
    const f0 = window.fetch;
    window.fetch = async u => ({ json: async () => (String(u).includes('/api/backups') ? ['show-20261220-010203-проба.json'] : []) });
    try { await openBackups(); } finally { window.fetch = f0; }
    ok(/Само за разглеждане/.test($('#modalBody').textContent), 'казва го горе в списъка');
    btn('Върни').click(); await flush();
    ok(/представлението върви|Спри|Редакция/.test($('#toasts').textContent), $('#toasts').textContent);
    closeModal();
    await openMedia(); const play = [...$$('#modalBody button')].find(b => b.textContent === '▶');
    ok(play && play.disabled, '▶ е неактивен'); closeModal();
  });
  test('Празна бележка (.note) не се вижда като жълта ивица', () => {
    const n = h('div', { class: 'note warn' }); document.body.append(n);
    eq(getComputedStyle(n).display, 'none'); n.remove();
  });

  /* ---------- обиколка ---------- */
  test('Обиколка: всяка спирка (и двете обиколки) намира видим елемент в своя режим', () => {
    for (const name of ['intro', 'news']) {
      reset(); startTour(name); ok(tourOpen(), name + ' се отвори');
      for (let i = 0; i < TOURS[name].length; i++) {
        const s = TOURS[name][i];
        if (s.sel) ok(tourTarget(s), name + ' спирка ' + (i + 1) + ' „' + s.title + '“: няма видим ' + s.sel);
        if (s.mode) eq(mode, s.mode, name + ' спирка ' + (i + 1) + ' – режимът');
        ok($('#tour .tour-card h3').textContent === s.title, 'показва заглавието');
        if (i < TOURS[name].length - 1) tourStep(1);
      }
      endTour(); ok(!tourOpen());
    }
  });
  test('Обиколка: кратък текст (заглавие ≤ 4 думи, текст ≤ 200 знака)', () => {
    for (const name of ['intro', 'news']) for (const s of TOURS[name]) {
      ok(s.title.split(/\s+/).length <= 4, name + ': дълго заглавие „' + s.title + '“');
      ok(s.text.length <= 200, name + ': дълъг текст (' + s.text.length + ') „' + s.title + '“');
    }
    ok(TOURS.intro.length >= 6 && TOURS.intro.length <= 10, 'запознаването е 6–10 спирки');
  });
  test('Обиколка: Напред / Назад / Esc; Enter и интервал НЕ пускат GO; режимът се връща', () => {
    eq(mode, 'edit'); startTour('intro');
    key('Enter', 'Enter'); eq(tour.i, 1, 'Enter – напред'); eq(live.cue, -1, 'без GO');
    key('Space', ' '); eq(tour.i, 2, 'интервал – напред'); eq(live.cue, -1, 'без GO');
    key('ArrowLeft', 'ArrowLeft'); eq(tour.i, 1, '← назад');
    eq(mode, 'show', 'спирката е в Шоу');
    key('Escape', 'Escape'); ok(!tourOpen(), 'Esc затваря'); eq(transportState(), 'top', 'без СТОП');
    eq(mode, 'edit', 'режимът се върна'); ok(!$('#tour'));
  });
  test('Обиколка: „Готово“ на последната спирка я затваря; точката на „Обиколка“ изчезва след „Какво ново“', () => {
    const k = 'scenka.tour.news', old = localStorage.getItem(k);
    try {
      localStorage.removeItem(k); renderTourBtn(); ok($('#btnTour').classList.contains('new'), 'точка, докато не е разгледано');
      startTour('news'); for (let i = 0; i < TOURS.news.length - 1; i++) tourStep(1);
      eq($('#tour .tour-next').textContent, 'Готово'); $('#tour .tour-next').click();
      ok(!tourOpen()); ok(!$('#btnTour').classList.contains('new'), 'точката изчезна');
    } finally { if (old == null) localStorage.removeItem(k); else localStorage.setItem(k, old); renderTourBtn(); }
  });
  test('Обиколка: менюто на бутона има двете обиколки; „Първи път тук?“ е на екрана „Започни“', () => {
    $('#btnTour').click(); const m = $('#ctx').textContent;
    ok(/Запознаване/.test(m) && /Какво ново/.test(m), m); closeCtx();
    ok(document.querySelector('script[src*="ui-tour.js"]'), 'скриптът е зареден');
  });

  /* ---------- Свойства: един модел ---------- */
  const labels = () => $$('#insp .f > label').map(l => l.textContent);
  test('Свойства: етикетите са кратки (≤ 3 думи, без скоби) – за стъпка, слой и всеки вид блок', () => {
    const views = [() => pick(0), () => { pick(0); sel.item = 'mA'; }, () => { pick(0); sel.item = 'v1'; }, () => { pick(1); sel.item = 'L1'; },
      () => { pick(0); sel.item = 'pX'; }, () => { pick(6); sel.item = 'f1'; }, () => { pick(0); selectLayer('L-music'); }, () => { pick(3); show.cues[3].end = 'loop'; }];
    for (const v of views) {
      v(); renderInspector();
      for (const l of labels()) { ok(l.split(/\s+/).length <= 3, 'дълъг етикет „' + l + '“'); ok(!/[()]/.test(l), 'скоби в „' + l + '“'); }
      ok(!$$('#insp .note:not(.warn)').some(n => n.textContent.trim()), 'без сиви абзаци (само предупреждения)');
    }
  });
  test('Свойства: всеки блок – заглавие + подред; Начало е в „Време“; рядкото (От/До/Слой) е под „Още“', () => {
    pick(0); sel.item = 'mA'; renderInspector();
    ok(/Музика/.test($('#insp .insp-sub').textContent) && /продължава/.test($('#insp .insp-sub').textContent), $('#insp .insp-sub').textContent);
    const secT = $$('#insp .sec-h').map(x => x.textContent); eq(secT.join('|'), 'Звук|Време|Продължава');
    const more = $('#insp details.more'); ok(more, 'има „Още“');
    ok(/От/.test(more.textContent) && /До/.test(more.textContent) && /Слой/.test(more.textContent), more.textContent);
    sel.item = 'v1'; renderInspector(); ok(/затихва при GO/.test($('#insp .insp-sub').textContent));
    pick(1); sel.item = 'L1'; renderInspector(); eq($$('#insp .sec-h').map(x => x.textContent).join('|'), 'Реплика|Време|Резервен запис');
  });
  test('Свойства: „Повтаря се“ сменя обяснението веднага', () => {
    pick(0); sel.item = 'mA'; renderInspector();
    ok(/В цикъл/.test($('#insp').textContent));
    $('#insp input[data-k="loop"]').click(); ok(/Веднъж/.test($('#insp').textContent), 'обяснението се смени');
    undo(); renderInspector(); ok(/В цикъл/.test($('#insp').textContent));
  });
  test('Свойства на слоя: „Продължава“ – едно и също за всеки вид, с кратко обяснение', () => {
    for (const id of show.layers.map(l => l.id)) {
      selectLayer(id); const c = $('#insp label.chk input[data-k="carry"]').closest('label');
      eq(c.textContent.trim(), 'Продължава в следващите стъпки');
      ok($('#insp .chk + .hint-line'), 'кратко обяснение под отметката');
    }
    selectLayer('L-voice'); ok(/Не – при GO затихва/.test($('#insp').textContent), $('#insp').textContent.slice(0, 200));
  });
  test('Свойства: „Още“ помни дали е отворено', () => {
    const k = 'scenka.more.audio', old = localStorage.getItem(k);
    try {
      localStorage.setItem(k, ''); pick(0); sel.item = 'mA'; renderInspector();
      const d = $('#insp details.more'); ok(!d.open); d.open = true; d.dispatchEvent(new Event('toggle'));
      renderInspector(); ok($('#insp details.more').open, 'остава отворено');
    } finally { localStorage.setItem(k, old == null ? '' : old); }
  });

  test('Списъкът: името на слоя в изречение – „музика“, но „LED Стена“ (съкращението остава)', () => {
    reset(); edit(() => { layerById('L-screen').name = 'LED Стена'; });
    eq(lowName('Музика'), 'музика'); eq(lowName('LED Стена'), 'LED Стена'); eq(lowName('Т'), 'Т');
    const txt = cueSummary(show.cues[0]).map(e => e.textContent).join(' | ');
    ok(/музика/.test(txt) && !/Музика/.test(txt), txt);
    const all = show.cues.map(c => cueSummary(c).map(e => e.textContent).join(' ')).join(' ');
    ok(!/led стена/.test(all), 'без „led стена“: ' + all.slice(0, 200));
  });

  test('„Липсват“: брои правилно („1 файл“, „2 файла“), без „фон“', () => {
    reset();
    eq(plural(1, 'файл', 'файла'), '1 файл'); eq(plural(2, 'файл', 'файла'), '2 файла'); eq(plural(0, 'файл', 'файла'), '');
    show.cues[0].items.find(i => i.type === 'audio').file = 'Гласове/няма-го.mp3'; renderReady();
    const t = $('#readyPill').textContent;
    ok(/Липсват: 1 файл( |$)/.test(t) && !/фон/.test(t), t);
  });

  test('Тайм-лайн: лентата се събира в колоната си и при 1280 px (не влиза под Свойства)', async () => {
    reset(); setMode('edit'); pick(0); renderAll();
    const old = document.body.style.width;
    try {
      for (const w of [1280, 1440, 1920]) {
        document.body.style.width = w + 'px'; await flush();
        const bar = $('#tlBar'), wrap = $('#tlWrap').getBoundingClientRect(), insp = $('#insp').getBoundingClientRect();
        ok(bar.scrollWidth <= bar.clientWidth + 1, w + ' px: лентата прелива (' + bar.scrollWidth + ' > ' + bar.clientWidth + ')');
        ok(wrap.right <= insp.left + 1, w + ' px: тайм-лайнът влиза под Свойства');
        ok($('#btnTlFold').getBoundingClientRect().right <= wrap.right + 1, w + ' px: ▾ не се вижда');
      }
    } finally { document.body.style.width = old; }
  });

  test('Грешка при пускане – на български, без английския текст на браузъра', () => {
    const E = (name, message) => Object.assign(new Error(message), { name });
    ok(/кликни/.test(playErr(E('NotAllowedError', "play() failed because the user didn't interact with the document first. https://goo.gl/xX8pDD"))));
    ok(/липсва/.test(playErr(E('NotSupportedError', 'The element has no supported sources.'))));
    ok(!/https?:/.test(playErr(E('X', 'boom https://x.y/z'))), 'без връзки');
  });

  test('Помощ: таблиците са еднакво широки – колоните са една под друга', async () => {
    reset(); openHelp(); await flush();
    // Съвсем къса таблица: подравняването не бива да зависи от това колко дълъг е текстът в помощта.
    $('#modalBody table.keys').after(h('table', { class: 'keys' }, h('tr', {}, h('td', {}, 'A'), h('td', {}, 'b'))));
    const ws = [...$$('#modalBody table.keys')].map(t => Math.round(t.getBoundingClientRect().width));
    const xs = [...$$('#modalBody table.keys tr td:nth-child(2)')].map(td => Math.round(td.getBoundingClientRect().left));
    ok(ws.length >= 4 && new Set(ws).size === 1, 'ширини: ' + ws.join(', '));
    ok(new Set(xs).size === 1, 'втората колона започва на: ' + [...new Set(xs)].join(', '));
    closeModal();
  });

  test('Тревога в СЕГА: след GO изчезне ли звукът или стената – червен ред; преди началото – не', () => {
    const o = outState;
    try {
      reset(); setMode('show'); pick(0);
      outState = { name: 'Studio 24c – не е свързан', ok: false }; renderOut();
      ok($('#alarm').classList.contains('hidden'), 'преди първото GO – само „Преди началото“');
      GO(); ok(!$('#alarm').classList.contains('hidden') && /НЯМА ЗВУК – Studio 24c/.test($('#alarm').textContent), $('#alarm').textContent);
      outState = { name: 'Studio 24c', ok: true }; renderOut();
      ok($('#alarm').classList.contains('hidden'), 'звукът се върна – тревогата изчезва');
      show.settings.pp.enabled = true; setPP(false);
      ok(/СТЕНАТА НЕ ОТГОВАРЯ/.test($('#alarm').textContent) && !$('#alarm').classList.contains('hidden'), 'стената');
      setPP(null); ok($('#alarm').classList.contains('hidden'), 'стената се върна');
      outState = { name: 'ПРОБА – без звук', ok: true, test: true }; renderOut();
      ok($('#alarm').classList.contains('hidden'), 'пробният адрес не е тревога');
    } finally { outState = o; setPP(null); }
  });

  test('Списъкът: името на сцената остава горе при превъртане (sticky, с фон)', () => {
    reset(); const sh = $('#cues .scene-h'); ok(sh, 'има заглавие на сцена');
    const cs = getComputedStyle(sh);
    eq(cs.position, 'sticky'); ok(cs.backgroundColor !== 'rgba(0, 0, 0, 0)', 'с фон – стъпките не прозират');
  });

  /* ---------- правила за текста (docs/bg/ПРАВИЛА – дизайн и текст.md) – пазят от „стени от текст“ ---------- */
  const TITLE_MAX = 110, TITLE_LINES = 4;
  const WORD = (w, f = 'u') => new RegExp('(?<!\\p{L})(?:' + w + ')(?!\\p{L})', f);   // цяла дума (\b не работи с кирилица)
  const FORBIDDEN = [/елемент/i, WORD('фон|фона|фонове', 'iu'), /НЕ Е ЗАПОЧНАЛО/, WORD('ВЪРВИ'), /екрана-суфльор/i, /жълтата рамка/i, /Тест звук/i, WORD('1 неща')];
  function collectTexts() {
    const out = [];
    for (const el of document.querySelectorAll('[title]')) if (el.title) out.push({ where: (el.id ? '#' + el.id : el.className || el.tagName), t: el.title, title: true });
    for (const sel of ['#insp', '#modalBody', '#live', '#cues', '#tlWrap', '#top']) { const e = $(sel); if (e) out.push({ where: sel, t: e.innerText || e.textContent }); }
    return out;
  }
  function textViews() {
    return [
      () => { pick(0); }, () => { pick(0); sel.item = 'mA'; }, () => { pick(0); sel.item = 'v1'; }, () => { pick(1); sel.item = 'L1'; },
      () => { pick(0); sel.item = 'pX'; }, () => { pick(6); sel.item = 'f1'; }, () => { pick(0); selectLayer('L-music'); }, () => { pick(1); const a = newItem('action', 2); a.text = 'Мария влиза'; show.cues[1].items.push(a); sel.item = a.id; },
      () => { setMode('show'); pick(0); GO(); }, () => { setMode('show'); }, () => openHelp(), () => openSettings(), () => openReady(),
      () => { show.cues[0].items.push(vid()); loopSeen.V = false; pick(0); sel.item = 'vV'; }, () => openReplace(), () => { show.cues[0].items.push(vid()); loopSeen.V = false; loopHelp(); },
      () => { for (const l of show.layers) show.settings.layerOff[l.id] = true; pick(0); selectLayer('L-screen'); }, () => { setMode('show'); show.settings.layerOff['L-text'] = true; },
    ];
  }
  test('Текст: подсказките са кратки (≤ ' + TITLE_MAX + ' знака на ред, ≤ ' + TITLE_LINES + ' реда)', async () => {
    const bad = new Set();
    for (const v of textViews()) {
      reset(); await v(); renderAll(); await flush();
      for (const x of collectTexts().filter(x => x.title)) {
        const lines = x.t.split('\n');
        if (lines.length > TITLE_LINES || lines.some(l => l.length > TITLE_MAX)) bad.add(x.where + ': ' + x.t.slice(0, 140));
      }
      closeModal();
    }
    ok(!bad.size, 'дълги подсказки:\n      ' + [...bad].join('\n      '));
  });
  test('Текст: правилото „цяла дума“ работи с кирилица', () => {
    ok(WORD('ВЪРВИ').test('стъпката ВЪРВИ сега') && !WORD('ВЪРВИ').test('ВЪРВИШ'), 'ВЪРВИ');
    ok(WORD('фон|фона|фонове', 'iu').test('Не е избран фон: X') && !WORD('фон|фона|фонове', 'iu').test('Микрофон'), 'фон');
  });
  test('Текст: забранени думи (речникът: „блок“, не „елемент“; „СЕГА“, не „ВЪРВИ“…)', async () => {
    const bad = new Set();
    for (const v of textViews()) {
      reset(); await v(); renderAll(); await flush();
      for (const x of collectTexts()) for (const re of FORBIDDEN) if (re.test(x.t)) bad.add(re + ' в ' + x.where + ': ' + (x.t.match(new RegExp('.{0,40}' + re.source + '.{0,40}', 'i')) || [''])[0]);
      closeModal();
    }
    ok(!bad.size, [...bad].join('\n      '));
  });

  /* ======================= ЕКРАН: КАРТИНИ И ВИДЕА В ЕДИН СЛОЙ (22.12.2026) ======================= */
  const X = 'v1/media/playlist/PL/X/trigger', Y = 'v1/media/playlist/PL/Y/trigger', V = 'v1/media/playlist/PL/V/trigger', CLR = 'v1/clear/layer/media';
  const settleW = async () => { for (let i = 0; i < 6; i++) await flush(); };
  const vid = (extra = {}) => Object.assign({ id: 'vV', type: 'pp', layer: 'L-screen', start: 0, action: 'media', playlist: 'PL', target: 'V', targetName: 'Видео V', mediaType: 'video', len: 10, duration: 0, loop: true }, extra);
  /* ProPresenter, който казва и какво върви (само четене): st.now = отговорът на transport/…/current */
  async function withTransport(fn) {
    const m0 = window.__ppMock, st = { now: { is_playing: true, uuid: 'u1', duration: 10 } };
    window.__ppMock = path => { ppCalls.push(path); return Promise.resolve(path === 'v1/transport/presentation/current' ? st.now : {}); };
    try { await fn(st); } finally { window.__ppMock = m0; }
  }
  test('Екран: старият слой „Видео“ се слива – празният изчезва, блоковете му минават в екрана', () => {
    const old = (carry, items) => { const s = JSON.parse(JSON.stringify(show)); s.layers.splice(2, 0, { id: 'OV', kind: 'video', name: 'Видео', carry, color: '#6fa8c7' }); s.cues[3].items.push(...items); s.cues[5].stopLayers = ['OV']; return s; };
    const v = () => ({ id: 'ov1', type: 'pp', layer: 'OV', start: 0, action: 'media', playlist: 'PL', target: 'V', mediaType: 'video', duration: 20 });
    show = old(true, []); normalize();
    eq(show.layers.map(l => l.id).join(), 'L-music,L-voice,L-screen,L-text', 'празният го няма');
    show = old(true, [v()]); normalize();
    eq(item('ov1').layer, 'L-screen'); ok(!layerById('OV')); eq(show.cues[5].stopLayers.join(), 'L-screen', '„спира при GO“ също');
    ok(!ppLoops(item('ov1')), 'старо видео си остава „веднъж“'); eq(itemDur(item('ov1')), 20);
    reset(); show = old(false, [v()]); normalize();
    eq(layerById('OV').kind, 'screen', 'не продължава – остава отделен екранен слой'); eq(item('ov1').layer, 'OV');
    const j = JSON.stringify(show); normalize(); eq(JSON.stringify(show), j, 'втори път – нищо');
    ok(!KIND_ORDER.includes('video') && !LAYER_KINDS.video, 'няма нов слой „Видео“');
  });
  test('Екран: знакът е по блока – ▶ видео, ▭ картина; ↻ – повтаря се', () => {
    eq(itemGlyph(item('pX')), '▭'); const v = vid(); show.cues[0].items.push(v);
    eq(itemGlyph(v), '▶'); ok(/↻/.test(ppLabel(v)), ppLabel(v)); setLoop(v, false); ok(!/↻/.test(ppLabel(v)));
  });
  test('Видео: безкрайно ↔ веднъж – „Дължина“ и „Стои на екрана“ не се объркват', () => {
    const v = vid({ loop: false, duration: 12, len: undefined });
    setLoop(v, true); eq(v.duration, 0, 'в цикъл – докато не се смени'); eq(v.len, 12, 'дължината се помни'); eq(itemDur(v), 0);
    setLoop(v, false); eq(v.duration, 12); eq(itemDur(v), 12);
    const p = { type: 'pp', action: 'media', mediaType: 'image', target: 'X', duration: 15 }, M = { id: { uuid: 'V', name: 'Ново' }, type: 'video', duration: 10 };
    setMedia(p, M); ok(ppLoops(p), 'ново видео се повтаря'); eq(p.duration, 15, '„Стои на екрана“ се пази'); eq(p.len, 10);
    setMedia(p, { id: { uuid: 'I', name: 'К' }, type: 'image' }); eq(p.duration, 15); ok(!('loop' in p) && !('len' in p));
    setMedia(p, M, false); ok(!ppLoops(p), 'веднъж по избор'); eq(p.duration, 10, 'веднъж – дължината на файла');
    setMedia(p, { id: { uuid: 'V2', name: 'Друго' }, type: 'video', duration: 7 }); ok(!ppLoops(p), 'смяна на файла не мени избора'); eq(p.duration, 7);
    setMedia(p, { id: { uuid: 'I', name: 'К' }, type: 'image' }); eq(p.duration, 0, 'дължината на видеото не става „Стои на екрана“');
  });
  test('Видео безкрайно: държи се като картина – не задържа края и минава през стъпките', async () => {
    show.cues[0].items = show.cues[0].items.filter(i => i.id !== 'pX').concat(vid()); show.cues[0].end = 'next'; show.cues[1].items = show.cues[1].items.filter(i => i.id !== 'pY'); renderAll();
    ok(!autoEnd(show.cues[0]).unknown, 'краят не е „?“');
    pick(0); GO(); tick(11000); eq(live.cue, 1, 'гласът свърши → следващата, без да чака видеото');
    await settleW(); GO(); await settleW();
    eq(ppCalls.filter(p => p === V).length, 1, 'пуснато е веднъж'); ok(!ppCalls.includes(CLR), 'и не се чисти');
    eq(showContext()[2].end.screen.id, 'vV', 'още е на екрана в стъпка 3');
  });
  test('Видео веднъж: стъпката го чака да свърши и минава сама към следващата', () => {
    show.cues[0].items.push(vid({ id: 'vI', loop: false, duration: 30 })); show.cues[0].end = 'next'; renderAll();
    pick(0); GO(); tick(28000); eq(live.cue, 0, 'видеото още върви'); tick(2500); eq(live.cue, 1, 'свърши → следващата сцена');
  });
  test('Видео в цикъл: в ProPresenter се повтаря – пултът само проверява и не пипа', () => withTransport(async () => {
    show.cues[0].items.push(vid({ start: 0.5 })); pick(0); GO(); await settleW(); ppCalls = [];
    tick(1500); await settleW(); tick(9800); await settleW(); tick(60000); await settleW();
    eq(ppCalls.filter(p => p === V).length, 0, 'не го пуска пак'); eq(ppCalls.filter(p => /transport/.test(p)).length, 2, 'две проверки, не постоянно');
    eq(loopSeen.V, true); eq(loopBad().length, 0);
  }));
  test('Видео в цикъл: стъпка, която се повтаря, не го пуска наново (своето и това от предишна стъпка)', async () => {
    const vids = () => ppCalls.filter(p => p === V).length;
    for (const at of [2, 3]) {
      reset(); show.cues[at].items.push(vid({ start: 0 })); Object.assign(show.cues[3], { end: 'loop', endTimes: 3 }); renderAll();
      pick(2); GO(); await settleW(); GO(); await settleW(); let k = 0;
      while (live.repCount < 3 && k++ < 400) { tick(200); await flush(); }
      eq(live.repCount, 3, 'повтори се'); await settleW(); eq(vids(), 1, at === 3 ? 'своето видео – веднъж' : 'видеото от предишната стъпка – веднъж');
      stopPressed(); tick(3000); ppCalls = []; pick(3); GO(); await settleW(); eq(vids(), 1, 'пусната с ръка – праща се');
    }
  });
  test('Видео в цикъл: спре ли в края (не е на Loop) – пултът го пуска пак и го казва', () => withTransport(async st => {
    show.cues[0].items.push(vid({ start: 0.5 })); pick(0); GO(); await settleW(); tick(1500); await settleW();
    st.now = { is_playing: false, uuid: '', duration: 0 }; ppCalls = [];
    tick(9800); await settleW(); eq(ppCalls.filter(p => p === V).length, 1, 'пуснато пак'); eq(loopSeen.V, false);
    ok(/не е на Loop/.test($('#toasts').textContent), $('#toasts').textContent);
    st.now = { is_playing: true, uuid: 'u1', duration: 10 }; tick(1500); await settleW();
    st.now = { is_playing: false }; ppCalls = []; stopPressed(); tick(20000); await settleW();
    eq(ppCalls.filter(p => p === V).length, 0, 'след СТОП – не');
    rewindShow(); setMode('show'); ok(/Loop/.test($('#preflight').textContent), 'и „Преди началото“ го казва');
  }));
  test('Видео в цикъл: не се вижда, че върви, или е пуснато друго – пултът не се меси', () => withTransport(async st => {
    st.now = { is_playing: false, uuid: '', duration: 0 };
    show.cues[0].items.push(vid({ start: 0.5 })); pick(0); GO(); await settleW(); ppCalls = [];
    tick(1500); await settleW(); tick(60000); await settleW(); eq(ppCalls.filter(p => p === V).length, 0, 'ProPresenter не го показва');
    ok(!('V' in loopSeen));
    st.now = { is_playing: true, uuid: 'u1', duration: 10 }; stopPressed(); tick(3000); pick(0); GO(); await settleW(); tick(1500); await settleW();
    st.now = { is_playing: true, uuid: 'u2', duration: 5 }; ppCalls = []; tick(20000); await settleW();
    eq(ppCalls.filter(p => p === V).length, 0); ok(!('V' in loopSeen), 'друго видео – не знаем');
  }));
  test('Видео в цикъл: стената се върна – показва се пак (веднъж пуснатото – не)', async () => {
    try {
      show.cues[0].items.push(vid({ start: 0.5 })); pick(0); GO(); tick(1000); await settleW();
      setPP(false); ppCalls = []; setPP(true); await settleW(); ok(ppCalls.includes(V), JSON.stringify(ppCalls));
      item('vV').loop = false; setPP(false); ppCalls = []; setPP(true); await settleW(); ok(!ppCalls.includes(V));
    } finally { setPP(null); }
  });

  test('Екран: „изчиства се при GO“ в избрана стъпка – на живо, при скок, в релсите и в Свойства', async () => {
    pick(3); const s = $('#insp select[data-stop="L-screen"]'); ok(s, 'избор до „Стена“'); ok(/Картина Y/.test(s.closest('.gorow').textContent));
    s.value = 'stop'; s.dispatchEvent(new Event('change')); eq(show.cues[3].stopLayers.join(), 'L-screen');
    eq(showContext()[3].prev.screen.id, 'pY'); eq(showContext()[3].go.screen, null); eq(showContext()[4].end.screen, null);
    eq(rail(3, 'L-screen').className, 'rail end', 'релсата спира тук');
    pick(2); GO(); await settleW(); ppCalls = []; GO(); await settleW(); eq(live.cue, 3); ok(ppCalls.includes(CLR), 'при GO: ' + JSON.stringify(ppCalls));
    stopPressed(); tick(3000); rewindShow(); await settleW(); ppCalls = []; jumpTo(4, 0); await settleW(); ok(ppCalls.includes(CLR) && !ppCalls.includes(Y), 'при скок след нея: ' + JSON.stringify(ppCalls));
    stopPressed(); tick(3000); pick(1); sel.item = 'pY'; renderInspector(); ok(/изчиства се при GO/.test($('#insp').textContent));
    undo(); eq(show.cues[3].stopLayers.length, 0, '⌘Z');
  });
  test('Свойства: „Спира“ – картина или видео до избрана стъпка (и музиката)', () => {
    pick(1); sel.item = 'pY'; renderInspector();
    const s = () => $('#insp select[data-k="stopAt"]'); ok(s(), 'има избор'); eq(s().value, '');
    eq([...s().options].map(o => o.value).join(), ',2,3,4,5', 'до стъпка 6, където по-късно се чисти');
    s().value = '4'; s().dispatchEvent(new Event('change')); eq(show.cues[4].stopLayers.join(), 'L-music,L-screen', '„L-music“ си остава'); eq(s().value, '4');
    s().value = '3'; s().dispatchEvent(new Event('change')); eq(show.cues[4].stopLayers.join(), 'L-music'); eq(show.cues[3].stopLayers.join(), 'L-screen', 'само на едно място');
    s().value = ''; s().dispatchEvent(new Event('change')); eq(show.cues[3].stopLayers.length, 0);
    pick(0); sel.item = 'pX'; renderInspector(); eq([...s().options].map(o => o.value).join(), ',1');
    pick(3); sel.item = 'mB'; renderInspector(); ok(s(), 'и за музика');
  });
  test('„↘ Спри“ при избран екранен слой слага „Изчисти“; при звук – както досега', () => {
    pick(2); selectLayer('L-screen'); addItemFromBar('fade'); let n = show.cues[2].items[show.cues[2].items.length - 1];
    eq(n.type + n.action + n.layer, 'ppclearMediaL-screen');
    sel.item = null; selectLayer('L-music'); addItemFromBar('fade'); n = show.cues[2].items[show.cues[2].items.length - 1]; eq(n.type, 'fade');
    ok(!$('[data-add="video"]') && $('[data-add="screen"]'), 'един бутон за картина и видео');
  });

  /* ---------- оченце / звук ---------- */
  const swOf = (id, root = '#timeline') => $(root + ' [data-sw="' + id + '"]');
  test('Заглушен слой: не се чува, но върви; не приглушава другите; ⌘Z не го пипа', () => {
    pick(0); GO(); tick(2500); ok(pbOf('v1')); eq(duckTarget, show.settings.duck);
    const g = busOf('L-voice').gain, s0 = g.setTargetAtTime; let target = null; g.setTargetAtTime = (v, ...a) => { target = v; return s0.call(g, v, ...a); };
    stopPressed(); tick(3000); pick(0); swOf('L-voice').click(); g.setTargetAtTime = s0;
    eq(target, 0, 'шината е на 0'); eq(busVol(layerById('L-voice')), 0); ok(!layerOn(layerById('L-voice')));
    ok($('#timeline .lane.off[data-layer="L-voice"]'), 'редът е блед'); ok(swOf('L-voice', '#mixer').classList.contains('off'), 'и в „Звучи сега“');
    GO(); tick(2500); ok(pbOf('v1'), 'гласът върви тихо – времето е същото'); eq(duckTarget, 1, 'музиката не се приглушава');
    eq(backupBus(), voiceBus, 'записът за резерва пак се чува');
    stopPressed(); tick(3000); edit(() => { show.cues[0].name = 'Друго'; }); undo(); ok(!layerOn(layerById('L-voice')), '⌘Z не го включва');
    edit(() => { show.cues[0].name = 'Трето'; }); setLayerOn(layerById('L-music'), false); undo(); ok(!layerOn(layerById('L-music')), 'заглушен след промяната – ⌘Z връща промяната, не слоя'); redo(); ok(!layerOn(layerById('L-music')), 'и ↷'); setLayerOn(layerById('L-music'), true);
    swOf('L-voice').click(); eq(busVol(layerById('L-voice')), layerVol(layerById('L-voice'))); eq(backupBus(), busOf('L-voice'));
    ok(!('L-voice' in show.settings.layerOff), 'не се пази излишно');
  });
  test('Изключване в Шоу – само при второ натискане; включване – веднага', () => {
    setMode('show'); pick(0); const b = () => swOf('L-music', '#mixer');
    b().click(); ok(layerOn(layerById('L-music')), 'първото само пита'); ok(/Натисни пак/.test($('#toasts').textContent));
    b().click(); ok(!layerOn(layerById('L-music'))); b().click(); ok(layerOn(layerById('L-music')), 'включване – веднага');
    setMode('edit'); GO(); b().click(); ok(layerOn(layerById('L-music')), 'и в Редакция, докато върви');
  });
  test('Скрит екран: картините не се пращат; скриване на живо чисти, показване връща правилната', async () => {
    pick(0); GO(); await settleW(); ok(ppCalls.includes(X)); ppCalls = [];
    setLayerOn(layerById('L-screen'), false); await settleW(); eq(ppCalls.join(), CLR, 'скрит → стената се чисти');
    ppCalls = []; GO(); tick(4000); await settleW(); ok(!ppCalls.some(p => /trigger|clear/.test(p)), 'нищо към стената: ' + JSON.stringify(ppCalls)); ok(live.fired.has('pY'), 'времето върви');
    setLayerOn(layerById('L-screen'), true); await settleW(); eq(ppCalls.filter(p => /trigger|clear/.test(p)).join(), Y, 'показан → това, което трябва да е там сега');
    stopPressed(); tick(3000); rewindShow(); await settleW(); ppCalls = []; setLayerOn(layerById('L-screen'), false); setLayerOn(layerById('L-screen'), true); await settleW();
    ok(!ppCalls.some(p => /trigger|clear/.test(p)), 'преди началото стената не се пипа');
  });
  test('Скрит екран: скриване веднага след GO не оставя картината (решава след пътуващата команда)', async () => {
    pick(0); goNext(); setLayerOn(layerById('L-screen'), false); await settleW(); eq(ppCalls.filter(p => /trigger|clear/.test(p)).join(), X + ',' + CLR);
  });
  test('Два екранни слоя: скриеш ли единия, стената показва другия', async () => {
    const R2 = makeLayer('screen', { name: 'Резерва' }); show.layers.splice(3, 0, R2); show.settings.layerOff[R2.id] = true;
    show.cues[0].items.push(vid({ id: 'r1', layer: R2.id })); renderAll();
    ok(!rail(0, R2.id), 'скритият няма релса'); eq(showContext()[0].end.screen.id, 'pX');
    pick(0); GO(); await settleW(); ok(!ppCalls.includes(V) && ppCalls.includes(X), JSON.stringify(ppCalls));
    setLayerOn(R2, true); await settleW(); ppCalls = []; setLayerOn(layerById('L-screen'), false); await settleW();
    ok(!ppCalls.includes(CLR), 'не минава през черно'); eq(wallAt(0, () => true).id, 'r1');
    // и обратно: на стената е картината от слоя, който скриваш → идва другият, без изчистване
    stopPressed(); tick(3000); rewindShow(); setLayerOn(layerById('L-screen'), true); item('r1').start = 0; item('pX').start = 1; renderAll();
    pick(0); GO(); tick(1500); await settleW(); eq(wallShown.layer, 'L-screen', 'на стената е неговата картина'); ppCalls = [];
    setLayerOn(layerById('L-screen'), false); await settleW(); eq(ppCalls.filter(p => /trigger|clear/.test(p)).join(), V, 'идва другият слой, не черно');
  });
  test('Скрит текст: репликата не излиза на суфльора и на сцената; операторът я вижда', () => withStage(async calls => {
    setLayerOn(layerById('L-text'), false); pick(1); GO(); tick(1500); await settleS();
    eq(live.activeLine.id, 'L1'); eq(lastPrompter.text, ''); eq(lastPrompter.next, null); ok(/Първа реплика/.test($('#liveLines').textContent));
    eq(slideCalls(calls).length, 0, 'без слайд');
    setLayerOn(layerById('L-text'), true); await settleS(); eq(lastPrompter.text, 'Първа реплика'); eq(slideCalls(calls).length, 1, 'показан → слайдът излиза');
  }));
  test('„Преди началото“: изключен слой се вижда и се включва оттам; „Резерва“ е нарочно скрита', () => {
    setMode('show'); show.settings.layerOff['L-voice'] = true; renderAll();
    const r = () => [...$$('#preflight .pf-row')].find(x => /^Слоеве/.test(x.textContent)); ok(r() && /„Гласове“ – заглушен/.test(r().textContent), r() && r().textContent);
    r().querySelector('button').click(); ok(layerOn(layerById('L-voice'))); ok(!r());
    const S = makeLayer('screen', { name: 'Резерва' }); S.spare = true; show.layers.push(S); show.settings.layerOff[S.id] = true; renderAll(); ok(!r(), 'скрита резерва – нищо');
    delete show.settings.layerOff[S.id]; renderAll(); ok(/заедно/.test(r().textContent)); r().querySelector('button').click(); ok(!layerOn(S));
  });
  test('Слоят в Свойства: „Включен“ и меню; изтрит или копиран слой – без остатъци', () => {
    pick(0); selectLayer('L-screen'); const b = $('#insp [data-sw="L-screen"]'); ok(/Показва се/.test(b.textContent)); b.click(); ok(!layerOn(layerById('L-screen')));
    ok(!readiness().some(x => /Няма картина на стената/.test(x.what)), 'не пълни „Липсват“ с всяка стъпка');
    const C = duplicateLayer(layerById('L-screen')); ok(layerOn(C), 'копието е включено'); show.settings.layerOff[C.id] = true; deleteLayer(C); ok(!(C.id in show.settings.layerOff));
    show.settings.layerOff.nqma = true; normalize(); ok(!('nqma' in show.settings.layerOff));
  });

  /* ---------- стъпка, която почва от секунда на видеото ---------- */
  const SND = 'Видеа/i.m4a', vpb = () => [...playing].find(p => p.kind === 'video' && !p.stopping), sndOn = (x = {}) => { Object.assign(item('vI'), { sndOn: true, snd: SND, sndOf: 'V' }, x); renderAll(); };
  async function withSeek(fn) {                      // ProPresenter mock: помни видеото, което върви, и местенето (PUT time)
    const m0 = window.__ppMock, st = { playing: null, paused: false, ended: false, slow: 0, puts: [] };
    window.__ppMock = (path, opts) => {
      ppCalls.push(path); if (/trigger/.test(path)) { st.playing = path.split('/')[4]; st.paused = false; }
      if (/presentation\/(pause|play)$/.test(path)) st.paused = /pause$/.test(path);
      if (path === 'v1/transport/presentation/time') { st.puts.push(+opts.body); eq(opts.method, 'PUT'); return Promise.resolve(''); }
      if (path === 'v1/transport/presentation/current') return Promise.resolve(st.slow-- > 0 ? { is_playing: true, uuid: 'друго', name: 'друго' } : { is_playing: !!st.playing && !st.paused && !st.ended, uuid: st.playing, name: 'x' });
      return Promise.resolve({});
    };
    const run = async (ms = 0) => { const k = Math.max(20, Math.ceil(ms / 100)); for (let i = 0; i < k; i++) { tick(ms / k); await flush(); } };   // на дребно – отговорите на ProPresenter идват навреме
    show.cues[2].items = [vid({ id: 'vI', start: 0, loop: false, duration: 40, len: 40 })]; Object.assign(show.cues[2], { end: 'next', endAt: 20 }); show.cues[3].items = show.cues[3].items.filter(i => i.type === 'audio'); renderAll();
    durations[SND] = 40; try { await fn(st, run); } finally { window.__ppMock = m0; delete durations[SND]; }
  }
  test('Почва от секунда: отметката е изключена по подразбиране; секундата и краят на предишната са едно; ⌘Z', () => withSeek(async () => {
    const q = k => $('#insp [data-k="' + k + '"]'), set = (el, v) => { el.value = v; el.dispatchEvent(new Event('change')); };
    selectCue(2); ok(!q('vid-on'), 'стъпката, която пуска видеото – няма отметка'); selectCue(1); ok(!q('vid-on'), 'картина – няма');
    selectCue(3); ok(q('vid-on') && !q('vid-on').checked, 'изключена'); ok(q('vid-at').disabled);
    q('vid-on').click(); eq(show.cues[3].vidAt, 20, 'взима края на предишната'); ok(!q('vid-at').disabled);
    set(q('vid-at'), 25); eq(show.cues[3].vidAt, 25); eq(show.cues[2].endAt, 25, 'краят на предишната – там');
    setCueEnd(show.cues[2], 22); eq(show.cues[3].vidAt, 22, 'и обратно: влачен край мести секундата');
    undo(); eq(show.cues[3].vidAt, 25); eq(show.cues[2].endAt, 25);
    set(q('vid-at'), 99); eq(show.cues[3].vidAt, 40, 'не повече от дължината');
    q('vid-on').click(); ok(!show.cues[3].vidOn);
    item('vI').loop = true; renderAll(); ok(!q('vid-on'), 'видео в цикъл – не го засяга');
  }));
  test('Почва от секунда: пусната направо – видеото отива там, колкото и да се забави; без отметка – отначало', () => withSeek(async (st, run) => {
    pick(3); GO(); await run(1000); eq(ppCalls.filter(p => p === V).length, 1); eq(st.puts.length, 0, 'без отметка – както досега');
    stopPressed(); tick(3000); setVidStart(3, true, 25); ppCalls = []; wallShown = null; st.slow = 5;
    pick(3); GO(); const t0 = live.t0; await run(1000);
    eq(ppCalls.filter(p => p === V).length, 1, 'пуска се веднъж'); eq(st.puts.length, 1);
    ok(st.puts[0] >= 25.5 && st.puts[0] < 26.7, 'с времето, което е минало: ' + st.puts[0]); ok(Math.abs(wallPos(item('vI')) - 25 - (performance.now() - t0) / 1000) < 0.1);
    const i = ppCalls.indexOf('v1/transport/presentation/time'); ok(ppCalls.slice(0, i).filter(p => /current/.test(p)).length > 5, 'чака точно това видео да тръгне');
  }));
  test('Почва от секунда: дошла сама от предишната – видеото не се пипа; ранно GO – отива на секундата', () => withSeek(async (st, run) => {
    setVidStart(3, true, 20);
    pick(2); goNext(); await run(20200); eq(live.cue, 3, 'сама'); await run(1000);
    eq(st.puts.length, 0, 'вече е там'); eq(ppCalls.filter(p => p === V).length, 1);
    stopPressed(); tick(3000); pick(2); GO(); await run(4000); ppCalls = []; st.puts = [];
    GO(); await run(500); eq(live.cue, 3); eq(ppCalls.filter(p => p === V).length, 0, 'не почва отначало'); eq(st.puts.length, 1, 'мести се'); ok(Math.abs(st.puts[0] - 20) < 0.7, String(st.puts[0]));
  }));
  test('Почва от секунда: СТОП, докато видеото тръгва – не се мести; не тръгне ли – казва го', () => withSeek(async (st, run) => {
    setVidStart(3, true, 20); st.slow = 8; pick(3); goNext(); await run(200); stopPressed(); await run(3000); eq(st.puts.length, 0, 'спряна – не пипа стената');
    tick(3000); wallShown = null; st.slow = 1000; $('#toasts').innerHTML = ''; pick(3); goNext(); await run(4000); eq(st.puts.length, 0, 'върви друго – не се мести'); ok(/не може да отиде/.test($('#toasts').textContent));
  }));
  test('Почва от секунда: стената се върна – видеото продължава оттам, откъдето трябва', () => withSeek(async (st, run) => {
    setVidStart(3, true, 20); pick(3); GO(); await run(3000); ppEpoch++; ppCalls = []; st.puts = []; wallResync(); await run(300);
    eq(ppCalls.filter(p => p === V).length, 1); eq(st.puts.length, 1); ok(st.puts[0] > 23 && st.puts[0] < 25, String(st.puts[0]));
  }));

  const PAUSE = 'v1/transport/presentation/pause', PLAY = 'v1/transport/presentation/play', cmds = () => ppCalls.filter(p => /trigger|pause|play$|clear/.test(p));
  test('СТОП и ПАУЗА спират и видеото, което върви веднъж; пауза → продължава оттам', () => withSeek(async (st, run) => {
    pick(2); goNext(); await run(4000); ppCalls = []; const w = () => wallPos(item('vI')), p0 = w();
    togglePause(); await run(300); eq(cmds().join(), PAUSE); await run(5000); ok(w() - p0 < 0.4, 'стои на кадъра'); eq(ppCalls.filter(p => p === PAUSE).length, 1);
    ppCalls = []; togglePause(); await run(300); eq(cmds().join(), PLAY); ok(Math.abs(w() - cueElapsed()) < 0.3, 'пултът и видеото са заедно: ' + w() + ' / ' + cueElapsed());
    ppCalls = []; stopPressed(); await run(300); eq(cmds().join(), PAUSE, 'СТОП'); stopPressed(); await run(300); eq(cmds().join(), PAUSE, 'още един – нищо повече');
    ppCalls = []; pick(2); goNext(); await run(300); eq(cmds().join(), V, 'стъпката пак – видеото отначало'); ok(w() < 0.6);
  }));
  test('СТОП, после GO на следващата: видеото тръгва пак – оттам, където е, или на секундата си', () => withSeek(async (st, run) => {
    pick(2); goNext(); await run(4000); stopPressed(); await run(3000); ppCalls = []; pick(3); goNext(); await run(300); eq(cmds().join(), PLAY, 'без отметка – продължава'); eq(st.puts.length, 0);
    stopPressed(); await run(3000); setVidStart(3, true, 20); ppCalls = []; pick(3); goNext(); await run(300); eq(cmds().join(), PLAY, 'без ново пускане'); eq(st.puts.length, 1); ok(Math.abs(st.puts[0] - 20) < 0.5, String(st.puts[0]));
    stopPressed(); await run(3000); pick(2); goNext(); await run(19300); eq(live.cue, 2); stopPressed(); await run(3000); ppCalls = []; pick(3); goNext(); await run(300); eq(cmds().join(), PLAY, 'спряно малко преди секундата – пак тръгва');
  }));
  test('СТОП веднага след GO: видеото спира, щом тръгне; свършило, в цикъл или картина – не се пипа', () => withSeek(async (st, run) => {
    st.slow = 6; pick(2); goNext(); await flush(); stopPressed(); await run(2000); eq(cmds().join(), V + ',' + PAUSE, 'не остава да върви');
    stopPressed(); tick(1000); pick(2); goNext(); await run(4000); st.ended = true; ppCalls = []; stopPressed(); await run(4000); eq(cmds().length, 0, 'свършило – стои на последния кадър');
    st.ended = false; item('vI').loop = true; tick(1000); pick(2); goNext(); await run(4000); ppCalls = []; togglePause(); await run(500); stopPressed(); await run(500); eq(cmds().length, 0, 'в цикъл – върви си');
    tick(3000); pick(0); goNext(); await run(4000); ppCalls = []; stopPressed(); await run(3000); eq(ppCalls.length, 0, 'картина');
  }));

  test('Заглушаване на един звук: върви без звук, помни се в стъпката; докато върви – второ натискане; ⌘Z', () => {
    const mb = id => $('#livePlaying [data-mute="' + id + '"]');
    pick(0); GO(); tick(2000); const pb = pbOf('v1'); eq(pb.vol, 1);
    mb('v1').click(); ok(!item('v1').mute, 'първо натискане – пита'); mb('v1').click(); eq(item('v1').mute, true); eq(pb.vol, 0, 'веднага'); ok(playing.has(pb), 'върви – времето не се мени'); eq(pbOf('mA').vol, 1, 'другите звучат');
    ok(/заглушен/.test($('.blk[data-id="v1"]').textContent)); eq(dbOf(itemLvl(item('v1'))), 0, 'плъзгачът си стои');
    undo(); ok(!item('v1').mute); eq(pb.vol, 1, '⌘Z – пак звучи'); redo(); eq(pb.vol, 0);
    stopPressed(); tick(3000); pick(0); GO(); tick(2000); eq(pbOf('v1').vol, 0, 'помни се'); mb('v1').click(); eq(pbOf('v1').vol, 1, 'пускането – с едно натискане');
  });
  test('Черна стена в началото: СТОП до „към началото“ маха видеото; чуждо видео и веднага натиснато GO – не се пипат', () => withSeek(async (st, run) => {
    const CL = 'v1/clear/layer/media', n = () => ppCalls.filter(p => p === CL).length;
    wallShown = null; ppCalls = []; rewindShow(); await run(500); eq(n(), 0, 'пултът не е показвал нищо');
    pick(2); goNext(); await run(3000); stopPressed(); await run(3000); ok(st.paused); eq(n(), 0, 'СТОП – кадърът стои'); stopPressed(); await run(500); eq(n(), 0, 'пак стъпката – стои');
    stopPressed(); await run(500); eq(live.cue, -1); eq(n(), 1, 'в началото – черна'); eq(ppCalls.filter(p => p === V).length, 1, 'видеото не се пуска'); rewindShow(); await run(500); eq(n(), 1, 'веднъж');
    ppCalls = []; pick(2); goNext(); await run(1000); eq(ppCalls.filter(p => p === V).length, 1, 'GO го пуска пак'); ok(!st.paused); stopPressed(); await run(3000);
    st.playing = 'друго'; st.paused = false; rewindShow(); await run(500); eq(n(), 0, 'друго видео, пуснато в ProPresenter – остава');
    pick(2); goNext(); await run(1000); stopPressed(); await run(3000); ppCalls = []; rewindShow(); pick(2); goNext(); await run(500); eq(n(), 0, 'GO веднага след това'); eq(ppCalls.filter(p => p === V).length, 1);
    show.cues[1].items.find(i => i.id === 'pY').start = 0; stopPressed(); await run(3000); pick(1); goNext(); await run(500); ppCalls = []; stopPressed(); await run(3000); rewindShow(); await run(500); eq(n(), 1, 'и картина');
  }));
  test('Местене на пауза: видеото стои, докато не се натисне интервал, и тръгва от избраното място', () => withSeek(async (st, run) => {
    sndOn(); pick(2); goNext(); await run(5000); togglePause(); await run(500); ok(st.paused); ppCalls = []; seekTo(2, 12); await run(3000);
    eq(st.puts.length, 0, 'само е избрано'); ok(st.paused); ok(!ppCalls.some(p => /trigger|play|clear/.test(p)), JSON.stringify(ppCalls));
    togglePause(); await run(1000); near(st.puts[0], 12, 0.5, 'видеото'); ok(!st.paused, 'върви'); eq(ppCalls.filter(p => p === V).length, 0, 'не се пуска отначало'); near(vpb().el.currentTime, cueElapsed(), 0.3, 'и звукът му');
    seekTo(2, 3); await run(1000); near(st.puts[1], 3, 0.5, 'докато върви – веднага'); await run(17500); eq(live.cue, 3); const d = wallPos(item('vI')) - cueElapsed(); ok(d > 15);
    seekTo(3, 5); await run(1000); near(wallPos(item('vI')) - cueElapsed(), d, 0.3, 'видео от по-рано – мести се наравно със стъпката'); near(vpb().el.currentTime, wallPos(item('vI')), 0.3);
    stopPressed(); await run(3000); st.puts.length = 0; seekTo(2, 8); await run(500); togglePause(); await run(1000); near(st.puts[0], 8, 0.5, 'след СТОП'); ok(!st.paused);
  }));
  test('Звук на видеото от пулта: тръгва с видеото, минава през стъпките, спира при друга картина; плъзгач и заглушаване', () => withSeek(async (st, run) => {
    pick(2); goNext(); await run(1000); ok(!vpb(), 'по подразбиране – от ProPresenter'); ok(!$('#livePlaying [data-it="vI"]')); stopPressed(); await run(3000);
    sndOn(); ok($('#livePlaying [data-it="vI"]'), 'ред с плъзгач още преди GO');
    pick(2); goNext(); await run(1000); const p = vpb(); ok(p, 'звучи'); eq(p.file, SND); ok(!p.loop); item('vI').lvl = 0.5; syncLevels(); eq(p.vol, 0.5);
    await run(19500); eq(live.cue, 3); eq(vpb(), p, 'минава нататък, без да почва пак'); ok($('#livePlaying [data-pb="' + p.id + '"] input'), 'плъзгачът е и тук');
    togglePause(); await run(300); const t = p.el.currentTime; await run(2000); near(p.el.currentTime, t, 0.01, 'пауза'); togglePause(); await run(1000); ok(p.el.currentTime > t + 0.5, 'продължава');
    show.cues[4].items.push({ id: 'pN', type: 'pp', layer: 'L-screen', start: 1, action: 'media', playlist: 'PL', target: 'N', mediaType: 'image' }); renderAll();
    goNext(); await run(500); eq(vpb(), p, 'до новата картина'); await run(1500); ok(!vpb(), 'друга картина – спира');
  }));
  test('Звук на видеото от пулта: на секундата, след СТОП, в цикъл; скрит екран – не звучи; сменено видео – пак от ProPresenter', () => withSeek(async (st, run) => {
    sndOn(); setVidStart(3, true, 20); pick(3); goNext(); await run(1000); ok(vpb()); ok(Math.abs(vpb().el.currentTime - 21) < 0.2, 'стъпка направо: ' + vpb().el.currentTime);
    stopPressed(); await run(3000); ok(!vpb(), 'СТОП'); setVidStart(3, false);
    pick(2); goNext(); await run(4000); stopPressed(); await run(3000); pick(3); goNext(); await run(500); ok(vpb() && Math.abs(vpb().el.currentTime - wallPos(item('vI'))) < 0.3, 'след СТОП – оттам, където е видеото');
    const L = layerById('L-screen'), g = busOf(L.id).gain, set0 = g.setTargetAtTime; let sent = null; g.setTargetAtTime = (v, ...a) => { sent = v; return set0.call(g, v, ...a); };
    setLayerOn(L, false); eq(busVol(L), 0, 'скрит екран'); eq(sent, 0, 'и силата наистина отива на нула'); await run(300);
    sent = null; setLayerOn(L, true); eq(sent, layerVol(L), 'показан – силата се връща'); g.setTargetAtTime = set0; await run(300); ok(vpb().el.currentTime < 1, 'показан – видеото и звукът отначало');
    stopPressed(); await run(3000); item('vI').loop = true; pick(2); goNext(); await run(1000); ok(vpb().loop, 'в цикъл'); goNext(); await run(300); ok(vpb()); seekTo(1, item('pY').start + 1); await run(300); ok(!vpb(), 'скок към друга картина');
    item('vI').target = 'друго'; ok(!sndPult(item('vI'))); eq(itemFile(item('vI')), '');
  }));
  test('Звук на видеото: пултът казва има ли звук – при избора, в Свойства и в „Преди началото“; обяснява как се спира в ProPresenter', () => withSeek(async (st, run) => {
    const m0 = window.__srvMock, asked = [], old = { ...vidSnd }; Object.keys(vidSnd).forEach(k => delete vidSnd[k]);
    try {
      window.__srvMock = async (path, body, method) => { asked.push(method + ' ' + decodeURIComponent(path)); return { sound: /Intro/.test(decodeURIComponent(path)) ? true : /Къща/.test(decodeURIComponent(path)) ? false : null }; };
      const v = item('vI'), insp = () => $('#insp').textContent; v.targetName = 'Intro'; selectCue(2); sel.item = 'vI'; renderAll(); ok(/Ако видеото има звук/.test(insp()), 'докато не се знае'); await run();
      ok(/има звук и той се чува от ProPresenter/.test(insp())); eq(asked.filter(x => /Intro/.test(x)).join(), 'GET /api/video-sound?name=Intro', 'пита веднъж');
      $('#insp [data-k="snd-help"]').click(); ok(/Inspector/.test($('#modal').textContent) && /Audio/.test($('#modal').textContent)); closeModal();
      vidSndTell(v); ok(/има звук/.test($('#toasts').textContent), 'при избора'); $('#toasts').innerHTML = '';
      rewindShow(); setMode('show'); ok(/„Intro“ – чува се от ProPresenter/.test($('#preflight').textContent), 'и преди началото'); Object.assign(v, { sndOn: true, snd: SND, sndOf: v.target }); renderLive(); ok(/„Intro“ – от пулта; в ProPresenter да е спрян/.test($('#preflight').textContent)); setMode('edit');
      delete v.sndOn; v.targetName = 'Къща'; selectCue(2); sel.item = 'vI'; renderAll(); await run(); ok(/няма звук/.test(insp())); ok(!$('#insp [data-k="snd-src"]'), 'няма какво да се избира'); vidSndTell(v); eq($('#toasts').textContent, '');
      setMode('show'); ok(!/Звук на видео/.test($('#preflight').textContent)); setMode('edit');
      window.__srvMock = async () => { throw new Error('404'); }; v.targetName = 'Старо'; selectCue(2); sel.item = 'vI'; renderAll(); await run(); ok(/Ако видеото има звук/.test(insp()), 'стар сървър – общото обяснение'); ok($('#insp [data-k="snd-src"]'));
    } finally { window.__srvMock = m0; Object.keys(vidSnd).forEach(k => delete vidSnd[k]); Object.assign(vidSnd, old); }
  }));
  test('Звук на видеото: „без звук“ важи за видеото навсякъде и напомня; видео със звук от ProPresenter се вижда в „Звучи сега“ и се взима с едно натискане', () => withSeek(async (st, run) => {
    const old = { ...vidSnd }, v = item('vI'); v.targetName = 'Intro'; vidSnd.Intro = true;
    const row = () => $('#livePlaying .prow[data-it="vI"]'), src = () => $('#insp [data-k="snd-src"]'), set = x => { const e = src(); e.value = x; e.dispatchEvent(new Event('change')); };
    try {
      setMode('edit'); selectCue(2); sel.item = 'vI'; renderAll(); ok(row(), 'има ред'); ok(/от ProPresenter/.test(row().textContent), 'казва откъде'); ok(!row().querySelector('input'), 'без плъзгач');
      pick(2); goNext(); await run(1000); ok(row(), 'и докато върви'); goNext(); await run(500); eq(live.cue, 3); ok(row() && /от 3/.test(row().textContent), 'и в следващата стъпка, докато е на стената');
      setMode('show'); ok(!$('[data-k="snd-take"]'), 'в Шоу само обяснява'); setMode('edit'); stopPressed(); await run(3000); rewindShow();
      const copy = JSON.parse(JSON.stringify(v)); copy.id = 'vI2'; show.cues[4].items.push(copy);
      selectCue(2); sel.item = 'vI'; renderAll(); set('none'); eq(src().value, 'none'); ok(/Спри звука му в ProPresenter/.test($('#insp').textContent), 'напомня'); ok(sndNone(copy), 'и в другата стъпка'); ok(!row(), 'вече не се брои за звук'); eq(itemFile(v), '');
      setMode('show'); ok(/„Intro“ – без звук; в ProPresenter да е спрян/.test($('#preflight').textContent), 'преди началото: ' + $('#preflight').textContent.slice(0, 300)); setMode('edit'); $('#toasts').innerHTML = ''; vidSndTell(v); eq($('#toasts').textContent, '');
      undo(); ok(!sndNone(item('vI')), 'отменя се'); redo(); ok(sndNone(item('vI')), 'и се връща'); selectCue(2); sel.item = 'vI'; renderAll(); set('pp'); eq(src().value, 'pp'); ok(!sndNone(item('vI2')), 'махнато навсякъде');
      Object.assign(item('vI'), { snd: SND, sndOf: item('vI').target }); renderAll(); $('[data-k="snd-take"]').click(); ok(sndPult(item('vI')), 'взет в пулта'); ok(/двойно/.test($('#toasts').textContent), 'съобщение: ' + $('#toasts').textContent); ok(row().querySelector('input'), 'вече има плъзгач');
    } finally { Object.keys(vidSnd).forEach(k => delete vidSnd[k]); Object.assign(vidSnd, old); }
  }));
  test('Звук на видеото от пулта: изборът в Свойства вади звука; няма ли звук – остава от ProPresenter', () => withSeek(async (st, run) => {
    const m0 = window.__srvMock, lm = loadMedia, calls = []; let fail = '';
    window.__srvMock = async (path, body) => { calls.push([path.replace(/\?.*/, ''), body.name]); if (fail) throw new Error(fail); return { ok: true, path: SND }; };
    try {
      const src = () => $('#insp [data-k="snd-src"]'), set = v => { const e = src(); e.value = v; e.dispatchEvent(new Event('change')); };
      item('vI').targetName = 'Intro'; selectCue(2); sel.item = 'vI'; renderAll(); eq(src().value, 'pp'); ok(!$('#insp [data-f]'));
      fail = 'в това видео няма звук'; set('pult'); await run(); eq(src().value, 'pp'); ok(!item('vI').sndOn); ok(/няма звук/.test($('#toasts').textContent));
      fail = ''; set('pult'); await run(); eq(calls[1].join(), '/api/video-sound,Intro'); eq(item('vI').snd, SND); eq(src().value, 'pult'); ok($('#insp [data-f="' + SND + '"]'), 'плъзгач'); ok(/двойно/.test($('#insp').textContent), 'казва да се спре в ProPresenter');
      set('pp'); ok(!sndPult(item('vI'))); eq(item('vI').snd, SND, 'файлът се помни'); set('pult'); await run(); eq(calls.length, 2, 'не се вади пак');
    } finally { window.__srvMock = m0; }
  }));

  /* ---------- „Замени картини“ ---------- */
  const MEDIA = { 'v1/media/playlists': [{ id: { uuid: 'PL', name: 'Картини' }, type: 'playlist' }, { id: { uuid: 'PV', name: 'Видеа' }, type: 'playlist' }],
    'v1/media/playlist/PL': { items: [{ id: { uuid: 'X', name: 'Картина X' }, type: 'image' }] },
    'v1/media/playlist/PV': { items: [{ id: { uuid: 'V1', name: 'Огнище' }, type: 'video', duration: 10 }, { id: { uuid: 'V2', name: 'Начало' }, type: 'video', duration: 40 }] } };
  async function withMedia(fn) {
    const m0 = window.__ppMock; window.__ppMock = path => { ppCalls.push(path); return Promise.resolve(MEDIA[path] || {}); };
    try { await fn(); } finally { window.__ppMock = m0; }
  }
  test('Замени картини: навсякъде наведнъж; повтаря ли се – за всяко видео поотделно; старите – в „Резерва“; ⌘Z', () => withMedia(async () => {
    show.cues[6].items.push(Object.assign(JSON.parse(JSON.stringify(item('pX'))), { id: 'pX2', start: 2, duration: 15 })); show.cues[4].stopLayers.push('L-screen'); renderAll();
    openReplace(); await settleW();
    const sel1 = k => $('#modalBody select[data-from="' + k + '"]'), lp = k => $('#modalBody input[data-loop="' + k + '"]');
    ok(sel1('X') && sel1('Y'), 'по един ред за картина'); ok(/1, 7/.test(sel1('X').closest('tr').textContent), 'със стъпките');
    const pl = $('#modalBody [data-k="rpl-list"]'); pl.value = 'PV'; pl.dispatchEvent(new Event('change')); await settleW();
    const set = (k, v) => { sel1(k).value = v; sel1(k).dispatchEvent(new Event('change')); }; set('X', 'V1'); set('Y', 'V2');
    ok(lp('X').checked && lp('Y').checked, 'по подразбиране се повтарят'); lp('Y').checked = false; lp('Y').dispatchEvent(new Event('change'));
    btn('Замени 2').click();
    eq(item('pX').target, 'V1'); eq(item('pX').playlist, 'PV'); ok(ppLoops(item('pX')) && ppLoops(item('pX2')), 'и в двете стъпки'); eq(item('pX2').duration, 15, '„Стои на екрана“ се пази');
    ok(!ppLoops(item('pY'))); eq(item('pY').duration, 40, 'веднъж – до края на файла');
    const S = show.layers.find(l => l.spare); ok(S && !layerOn(S), 'резервата е скрита'); eq(S.name, 'Резерва');
    const old = show.cues.flatMap(c => c.items).filter(i => i.layer === S.id); eq(old.map(i => i.target || i.action).join(), 'X,Y,clearAll,X', 'целият екран, както беше');
    eq(new Set(show.cues.flatMap(c => c.items).map(i => i.id)).size, show.cues.flatMap(c => c.items).length, 'всички с отделно id'); ok(show.cues[4].stopLayers.includes(S.id));
    ok(!usedMedia().some(u => u.key === 'X'), 'резервата не се брои за замяна');
    undo(); eq(item('pX').target, 'X'); ok(!show.layers.some(l => l.spare)); redo(); ok(!layerOn(show.layers.find(l => l.spare)), '↷ – пак скрита');
  }));

  /* ---------- „Екрани“ (ui-screens.js) ---------- */
  const SCR = () => ({ ok: true, on: true, time: 13,
    screens: [['A', 'LED Wall', 5120, 1536, 'audience'], ['B', 'Live Stream', 1920, 1080, 'audience'], ['C', 'Подове', 1920, 1080, 'stage'], ['D', 'Stage 75"', 1920, 1080, 'stage']].map(([u, name, width, height, t]) => ({ id: { uuid: u, name }, size: { width, height }, screen_type: t })),
    look: { screens: [{ media: true, slide: false, messages: true }, { media: false, slide: true, messages: false }] }, layers: { media: true, slide: true, messages: true },
    stage: [{ screen: { uuid: 'D' }, layout: { name: 'Сценка 26' } }], slide: { current: { text: 'АНГЕЛЪТ\nЗдравей' }, next: { text: 'после' } },
    item: { item: { uuid: 'M1', name: 'Огнище' } }, video: { uuid: 'M1', name: 'Огнище.mov', duration: 52, is_playing: true } });
  const scrBox = n => $$('#screens [data-scr]').find(x => x.dataset.scr === n);
  async function withScreens(fn) {
    const m0 = window.__srvMock, md = mode, keep = Object.fromEntries(Object.keys(localStorage).filter(k => /^scenka\.(screens|sideFoldR)/.test(k)).map(k => [k, localStorage[k]])), calls = []; let data = SCR(), fail = false;
    const clean = () => Object.keys(localStorage).filter(k => /^scenka\.(screens|sideFoldR)/.test(k)).forEach(k => localStorage.removeItem(k));
    window.__srvMock = async (path, body, method) => { calls.push(method + ' ' + path); if (fail) throw new Error('няма'); return data; };
    clean(); scrPics.set('M1', 'data:,x'); scrData = null; scrErr = ''; scrFails = 0;
    try { setMode('show'); await flush(); calls.length = 0; await fn({ calls, set: d => { data = d; }, fail: v => { fail = v; } }); }
    finally { window.__srvMock = m0; clean(); Object.assign(localStorage, keep); scrPics.clear(); scrData = null; scrErr = ''; scrFails = 0; setMode(md); }
  }
  test('Екрани: на всеки – каквото му дава Look-ът; текстът за децата е на сцената', () => withScreens(async x => {
    await scrPoll();
    eq($$('#screens [data-scr]').map(e => e.dataset.scr).join(), 'LED Wall,Stage 75",Live Stream', 'стената, децата, другите; останалите – по избор');
    const L = scrBox('LED Wall'), V = scrBox('Live Stream'), S = scrBox('Stage 75"');
    ok(/data:,x/.test($('.pic', L).style.backgroundImage), 'картинката'); ok(/Огнище \+ съобщение/.test(L.textContent), L.textContent); ok(/0:13 \/ 0:52/.test(L.textContent)); ok(!/АНГЕЛЪТ/.test(L.textContent), 'слайдът е изключен за стената');
    eq($('.pic', V).style.backgroundImage, '', 'без картина – Look-ът я спира'); ok(/АНГЕЛЪТ/.test(V.textContent)); ok(/АНГЕЛЪТ/.test(S.textContent)); ok(/Сценка 26/.test(S.textContent), 'кой изглед е на екрана');
    const d = SCR(); d.layers = { media: false, slide: false }; d.slide = null; d.item = null; x.set(d); await scrPoll();
    ok(/черно/.test(scrBox('LED Wall').textContent)); ok(/без текст/.test(scrBox('Stage 75"').textContent));
    x.set({ ...SCR(), on: false }); await scrPoll(); ok(/изключен/.test(scrBox('LED Wall').textContent)); eq($('.pic', scrBox('LED Wall')).style.backgroundImage, '');
  }));
  test('Екрани: само чете, и то докато е отворен; едно изпуснато четене не мига', () => withScreens(async x => {
    const n0 = ppCalls.length; await scrPoll(); eq(x.calls.join(), 'GET /api/screens'); eq(ppCalls.length, n0, 'към ProPresenter не е пратено нищо');
    $$('#screens .pic').forEach(e => e.click()); eq(ppCalls.length, n0); eq(live.cue, -1, 'клик върху картинка не прави нищо');
    x.fail(true); await scrPoll(); ok(scrBox('LED Wall'), 'веднъж – остава'); await scrPoll(); ok(!scrBox('LED Wall')); ok(/не отговаря/.test($('#screens').textContent), 'не показва старо като сегашно');
    x.fail(false); await scrPoll(); ok(scrBox('LED Wall'));
    $('#screens [data-k="scr-fold"]').click(); await flush(); const k = x.calls.length; await scrPoll(); eq(x.calls.length, k, 'свит – не чете'); ok(!scrBox('LED Wall'));
    setMode('edit'); ok(scrOpen(), 'Редакция е отделно'); setMode('show'); ok(!scrOpen(), 'помни се'); $('#splitR .vfold').click(); await flush(); ok(scrBox('LED Wall'));
  }));
  test('Екрани: неочакван отговор от ProPresenter не спира пулта', () => withScreens(async x => {
    x.set({ ok: true, screens: {}, stage: {}, look: null }); await scrPoll();
    setMode('edit'); setMode('show'); renderLive();
    ok(/Неочакван отговор/.test($('#screens').textContent), $('#screens').textContent);
    await flush(); x.set(SCR()); await scrPoll(); eq($$('#screens [data-scr]').length, 3, 'после пак се чете');
  }));
  test('Екрани: „Избери“ – кои се виждат, помни се', () => withScreens(async () => {
    await scrPoll(); const pick = t => { $$('#screens button').find(b => b.textContent === 'Избери').click(); $$('#ctx button').find(b => b.textContent.includes(t)).click(); };
    pick('Live Stream'); ok(!scrBox('Live Stream')); pick('Подове'); ok(scrBox('Подове')); ok(scrBox('LED Wall')); eq(JSON.parse(localStorage.getItem(SCR_PICK)).length, 3);
    for (const t of ['LED Wall', 'Stage 75"', 'Подове']) pick(t); ok(/Няма избран/.test($('#screens').textContent));
  }));

  test('Екрани: влачене – новият ред се помни; клик и пускане далеч не местят', () => withScreens(async () => {
    await scrPoll(); const order = () => $$('#screens [data-scr]').map(e => e.dataset.scr).join();
    const ev = (el, t, x, y, buttons = 1) => el.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, pointerId: 5, pointerType: 'mouse', button: 0, buttons, clientX: x, clientY: y }));
    const at = (n, k) => { const r = scrBox(n).getBoundingClientRect(); return [r.left + r.width * k, r.top + r.height / 2]; };
    const drag = (n, to, end = 'pointerup') => { const a = at(n, 0.5); ev(scrBox(n), 'pointerdown', ...a); ev(window, 'pointermove', a[0] + 6, a[1]); ev(window, 'pointermove', ...to); if (end === 'pointerup') ev(window, end, ...to, 0); else ev(window, 'pointermove', to[0] + 1, to[1], 0); };
    eq(order(), 'LED Wall,Stage 75",Live Stream');
    drag('Live Stream', at('LED Wall', 0.1)); eq(order(), 'Live Stream,LED Wall,Stage 75"', 'пред стената'); eq(JSON.parse(localStorage.getItem(SCR_PICK))[0], 'Live Stream');
    drag('Live Stream', at('Stage 75"', 0.9), 'без бутон'); eq(order(), 'LED Wall,Stage 75",Live Stream', 'и с накъсано пускане');
    const a = at('LED Wall', 0.5); ev(scrBox('LED Wall'), 'pointerdown', ...a); ev(window, 'pointerup', ...a, 0); eq(order(), 'LED Wall,Stage 75",Live Stream', 'клик');
    drag('LED Wall', [5, innerHeight - 5]); drag('Live Stream', [5, innerHeight - 5]); eq(order(), 'LED Wall,Stage 75",Live Stream', 'далеч – остава'); ok(!$('#screens .drag, #screens .drop-l, #screens .drop-r'), 'без следи');
    const b = at('LED Wall', 0.5); ev(scrBox('LED Wall'), 'pointerdown', ...b); ev(window, 'pointermove', b[0] + 20, b[1]); const el = scrBox('LED Wall'); scrData.time = 40; renderScreens(); eq(scrBox('LED Wall'), el, 'докато се влачи, не се прерисува'); ev(window, 'pointerup', b[0] + 20, b[1], 0); ok(/0:40/.test(scrBox('LED Wall').textContent));
  }));
  test('Екрани: плътно – каквито и да са по размер, без празно в реда и без застъпване', () => {
    const wall = 5120 / 1536, hd = 16 / 9, sets = [[wall], [hd], [wall, hd, hd], [hd, wall, hd], [hd, hd, hd, hd], [wall, hd, hd, wall, hd, hd, 9 / 16]];
    for (const rs of sets) for (const W of [260, 360, 600, 900]) for (const H of [90, 160, 300, 520]) {
      const f = scrFit(rs, W, H), rows = {}, tag = rs.map(r => r.toFixed(1)) + ' в ' + W + '×' + H; eq(f.at.length, rs.length);
      f.at.forEach((p, i) => { near(p.w / p.h, rs[i], 0.01, 'формата е запазена'); ok(p.x > -0.5 && p.x + p.w < W + 0.5, 'не излиза: ' + tag); (rows[Math.round(p.y)] ||= []).push(p); });
      const R = Object.values(rows), full = R.map(r => r.reduce((s, p) => s + p.w, 0) + SCR_GAP * (r.length - 1));
      R.forEach(r => { ok(Math.max(...r.map(p => p.h)) - Math.min(...r.map(p => p.h)) < 0.5, 'в реда – еднаква височина'); r.slice(1).forEach((p, i) => near(p.x - r[i].x - r[i].w, SCR_GAP, 0.5, 'плътно')); });
      if (H >= 160) ok(f.height <= H + 0.5, 'събира се на височина: ' + tag);
      if (f.height < H - 1) full.forEach(w => near(w, W, 1, 'има място – редът е запълнен: ' + tag));
    }
    const f = scrFit([wall, hd, hd], 360, 300).at; near(f[0].w, 360, 1, 'стената – на цял ред'); near(f[1].y, f[2].y, 0.1, 'другите два – под нея');
  });
  const rc = q => $(q).getBoundingClientRect(), scrSides = () => ['sideWR', 'sideFoldR', 'sideWL', 'sideFoldL', 'screensH'].forEach(k => ['show', 'edit'].forEach(m => localStorage.removeItem('scenka.' + k + '.' + m)));
  const pull = (q, dx, dy, end = 'pointerup') => {
    const r = rc(q), x = r.left + r.width / 2, y = r.top + r.height / 2, ev = (el, t, X, Y, buttons) => el.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'mouse', button: 0, buttons, clientX: X, clientY: Y }));
    ev($(q), 'pointerdown', x, y, 1); ev(window, 'pointermove', x + dx / 2, y + dy / 2, 1); ev(window, 'pointermove', x + dx, y + dy, 1); ev(window, end, x + dx, y + dy, 0);
  };
  test('Екрани: собствен панел горе вдясно – другите се съобразяват; свиване', () => withScreens(async () => {
    scrSides(); applySides(); await scrPoll();
    try {
      const corner = () => { near(rc('#screens').right, innerWidth, 1, 'в десния край'); near(rc('#screens').top, rc('#top').bottom, 1, 'най-горе'); near(rc('#live').right, rc('#side').left, 1, 'средата спира до него'); };
      corner(); ok(rc('#soundCol').top >= rc('#screens').bottom - 1, '„Звучи сега“ е под екраните'); near(rc('#soundCol').left, rc('#side').left, 2); const mid = rc('#live').width;
      $('#screens [data-k="scr-fold"]').click(); await flush(); ok(!rc('#side').width, 'в Шоу се прибира цялата лента'); ok(rc('#live').width > mid + 200, 'средата взима мястото'); ok($('.now-cols #soundCol') && rc('#soundCol').width > 100, '„Звучи сега“ е пак до репликите');
      $('#splitR .vfold').click(); await flush(); corner(); near(rc('#live').width, mid, 1); ok($('#side #soundCol')); ok(scrBox('LED Wall'));
      setMode('edit'); await scrPoll(); corner(); ok(scrBox('LED Wall'), 'и в Редакция'); ok(rc('#insp').top >= rc('#screens').bottom - 1 && rc('#insp').height > 100, 'Свойства са под екраните'); ok($('.now-cols #soundCol'));
      const y = rc('#insp').top; $('#screens [data-k="scr-fold"]').click(); await flush(); ok(!scrBox('LED Wall')); ok(rc('#insp').top < y - 60, 'Свойства взимат мястото'); setMode('show'); ok(scrBox('LED Wall'), 'в Шоу си остава');
    } finally { scrSides(); applySides(); }
  }));
  test('Екрани: ръбът и ъгълът го разширяват настрани и на височина; двоен клик – както беше', () => withScreens(async () => {
    scrSides(); applySides(); await scrPoll();
    try {
      for (const m of ['show', 'edit']) {
        setMode(m); await scrPoll(); const s0 = rc('#screens'), live0 = rc('#live').width, area = () => { const r = rc('#screens .scr .pic'); return r.width * r.height; }, a0 = area();
        pull('#splitS', 0, 40); ok(rc('#screens').height > s0.height + 25, 'надолу – расте: ' + rc('#screens').height + ' от ' + s0.height); ok(area() > a0 * 1.1, 'и картинките'); $('#splitS i').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
        pull('#splitS i', -40, 60); near(rc('#side').width, Math.min(s0.width + 40, sideClamp('R', 9999)), 2, 'по-широк'); ok(area() > a0, 'картинките растат'); near(rc('#live').width, live0 - (rc('#side').width - s0.width), 1.5, 'средата се стеснява с толкова');
        pull('#splitS', 0, -2000); const low = rc('#screens').height; ok(low < s0.height, 'по-нисък'); ok(rc('#screens .scr').height > 20, 'но се вижда'); pull('#splitS', 0, 5000, 'pointermove'); ok(rc('#screens').height > low, 'и с накъсано пускане');
        const under = rc(m === 'show' ? '#soundCol' : '#insp'); ok(under.height > 120 && under.bottom <= innerHeight + 1, 'под него остава място: ' + under.height); ok(!scrSizing && !document.body.matches('.splitting, .corner-drag'), 'без следи');
        near($('#screens .scr-list').clientHeight, Math.max(...$$('#screens .scr').map(c => c.offsetTop + c.offsetHeight)), 2, 'без празно отдолу');
        pull('#splitS i', -3000, 0); const L = rc('#live'); ok(L.width >= Math.min(MID_MIN, live0) - 1, 'средата не изчезва'); near(+localStorage.getItem('scenka.sideWR.' + m), rc('#side').width, 1.5, 'помни се това, което се вижда'); for (const q of ['#btnStop', '#btnPause', '#btnGo']) { const r = rc(q); ok(r.width >= 80 && r.height >= 60 && r.left >= L.left && r.right <= L.right + 1, q + ' е цял'); }
        if (m === 'show') ok(rc('#nowBox').width > 400, 'заглавието на СЕГА се чете: ' + rc('#nowBox').width);
        $('#splitS i').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); near(rc('#screens').width, s0.width, 1.5, 'както беше'); near(rc('#screens').height, s0.height, 2);
      }
    } finally { scrSides(); applySides(); }
  }));

  /* ---------- файл от всякъде ---------- */
  async function withFiles(fn) {
    const f0 = window.fetch, m0 = window.__srvMock, lm = media, sent = []; let how = 'new', free = 60e9;
    window.__srvMock = async p => { if (p === '/api/disk') return { free }; throw new Error('няма'); };
    window.fetch = async (u, o) => { const m = String(u).match(/\/api\/upload\/([^?]+)/); if (!m) return f0(u, o); const p = decodeURIComponent(m[1]); sent.push(p); return new Response(JSON.stringify({ ok: true, path: how === 'renamed' ? p.replace('.', ' 2.') : p, how })); };
    try { setMode('edit'); await fn({ sent, set: (a, b) => { how = a; free = b ?? free; } }); } finally { window.fetch = f0; window.__srvMock = m0; closeModal(); media = lm; $$('[data-k="from-disk"]').forEach(x => x.remove()); }
  }
  const aFile = (name, size = 3) => { const f = new File(['abc'], name, { type: 'audio/wav' }); if (size !== 3) Object.defineProperty(f, 'size', { value: size }); return f; };
  const settleF = async () => { for (let i = 0; i < 8; i++) await flush(); };
  test('Файл от всякъде: пита с големината и мястото, копира и го слага в блока; отказ не прави нищо', () => withFiles(async x => {
    const ci = show.cues.findIndex(c => c.items.some(i => i.type === 'audio')), it = show.cues[ci].items.find(i => i.type === 'audio'), was = it.file; selectCue(ci); sel.item = it.id; renderAll();
    const choose = async f => { $$('#insp .filepick button').find(b => b.textContent === 'От компютъра…').click(); const inp = $('[data-k="from-disk"]'); ok(inp, 'отваря избора на файл'); Object.defineProperty(inp, 'files', { value: f ? [f] : [] }); inp.dispatchEvent(new Event(f ? 'change' : 'cancel')); await settleF(); ok(!$('[data-k="from-disk"]'), 'без следи'); };
    await choose(null); ok(!modalOpen(), 'нищо не е избрано – нищо'); eq(x.sent.length, 0);
    await choose(aFile('Нова песен.wav', 48e6)); ok(modalOpen()); const m = $('#modalBody').textContent; ok(/Нова песен\.wav/.test(m) && /48 МБ/.test(m) && /два пъти на диска/.test(m) && /60,0 ГБ/.test(m), m);
    closeModal(); await settleF(); eq(x.sent.length, 0, 'затворен – отказ'); eq(it.file, was);
    await choose(aFile('Нова песен.wav')); $('[data-k="copy-ok"]').click(); await settleF(); eq(x.sent.length, 1); ok(/^(Музика|Гласове)\/Нова песен\.wav$/.test(x.sent[0]), x.sent[0]);
    const now = show.cues[ci].items.find(i => i.id === it.id); eq(now.file, x.sent[0], 'сложен е в блока'); undo(); eq(show.cues[ci].items.find(i => i.id === it.id).file, was, '⌘Z го връща');
    x.set('renamed'); await choose(aFile('Нова песен.wav')); $('[data-k="copy-ok"]').click(); await settleF(); ok(/ 2\.wav$/.test(show.cues[ci].items.find(i => i.id === it.id).file), 'заетото име – новото'); undo();
    x.set('new', 1e9); await choose(aFile('Огромен.wav', 5e8)); ok($('[data-k="copy-ok"]').disabled, 'без място не копира'); ok(/Няма достатъчно място/.test($('#modalBody').textContent)); closeModal();
    await choose(aFile('снимка.jpg')); ok(!modalOpen(), 'не е звук');
  }));
  test('Файл от всякъде: и за резервния запис, и от Finder върху реда – пак пита', () => withFiles(async x => {
    const ci = show.cues.findIndex(c => c.items.some(i => i.type === 'line')), cue = show.cues[ci]; selectCue(ci); sel.item = cue.items.find(i => i.type === 'line').id; renderAll(); ok($('#insp .filepick button'), 'реплика – резервен запис');
    const n = cue.items.length, p = dropFiles([aFile('глас.wav'), aFile('глас 3.wav')], layersOf('audio')[0], cue, 1, null); await settleF(); ok(/2 файла/.test($('#modalBody').textContent)); eq(x.sent.length, 0); $('[data-k="copy-ok"]').click(); await p; eq(x.sent.length, 2); eq(show.cues[ci].items.length, n + 2);
    const q = dropFiles([aFile('глас.wav')], layersOf('audio')[0], show.cues[ci], 1, null); let over = false; q.then(() => { over = true; }); await settleF(); closeModal(); await settleF(); ok(over, 'затворен прозорец – отговорът е „не“'); eq(show.cues[ci].items.length, n + 2, 'отказ');
  }));
  test('Нов файл за стената: гледа плейлиста на ProPresenter и предлага новото; нищо не пуска', async () => {
    const m0 = window.__ppMock, seen = []; let items = [{ id: { uuid: 'm1', name: 'Стара' }, type: 'image' }];
    window.__ppMock = async p => { seen.push(p); if (p === 'v1/media/playlists') return [{ id: { uuid: 'pl', name: 'Сценка' }, type: 'playlist' }]; return { items }; };
    try {
      setMode('edit'); selectCue(0); const cue = curCue(), it = newItem('pp', 0, layersOf('screen')[0].id); it.action = 'media'; it.playlist = 'pl'; it.playlistName = 'Сценка'; edit(() => cue.items.push(it)); sel.item = it.id; renderAll(); await settleF();
      $$('#insp button').find(b => b.textContent === 'Нов файл…').click(); await settleF(); ok(/„Сценка“/.test($('#modalBody').textContent)); ok(/Чакам новия файл/.test($('#modalBody').textContent)); eq($$('[data-k="new-media"] button').length, 0, 'старите не се предлагат');
      items = [...items, { id: { uuid: 'm2', name: 'Нова звезда' }, type: 'video', duration: 9 }]; tick(1700); await settleF(); const b = $$('[data-k="new-media"] button'); eq(b.length, 1); ok(/Нова звезда/.test(b[0].textContent)); b[0].click(); await settleF();
      const now = curCue().items.find(i => i.id === it.id); eq(now.target, 'm2'); eq(now.targetName, 'Нова звезда'); ok(!modalOpen() || !/Чакам/.test($('#modalBody').textContent)); ok(seen.every(p => /^v1\/media\/playlists?(\/pl)?(\?.*)?$/.test(p) || p === 'version'), 'само чете: ' + seen.join());
      const n = seen.length; tick(1700); await settleF(); eq(seen.length, n, 'затворен – спира да гледа');
    } finally { window.__ppMock = m0; closeModal(); }
  });

  /* ---------- собственият екран (own-wall.js, 29.12.2026) – истинският прозорец е в tests/wall_test.html ---------- */
  const OWN_FILES = [{ path: 'Картина X.png', type: 'image', size: 5, mtime: 7 }, { path: 'Стари/картина x.jpg', type: 'image', size: 5, mtime: 3 }, { path: 'Филм 1.mp4', type: 'video', size: 5, mtime: 9 }, { path: 'Лошо.mov', type: 'video', size: 5, mtime: 9 }];
  async function withOwn(fn, { files = OWN_FILES, choose = true } = {}) {
    const f0 = window.fetch, on0 = ppOnline, o0 = window.open, log = [], W = { open: true, uuid: '', name: '', kind: '', loop: false, playing: false, full: true, t: 0 }, srvs = [], puts = [], opened = []; let list = files.slice(), free = 60e9;
    const st = () => ({ uuid: W.uuid, name: W.name, kind: W.kind, is_playing: W.playing, time: W.t, duration: W.kind === 'video' ? 12.5 : 0, full: W.full, w: 1920, h: 1080, pic: 'data:image/jpeg;base64,AAAA' });
    wallCh.postMessage = m => {
      log.push(m); if (!W.open) return;
      if (m.cmd === 'show') Object.assign(W, { uuid: m.uuid, name: m.name, kind: m.kind, loop: m.loop, playing: m.kind === 'video', t: 0 });
      if (m.cmd === 'clear') Object.assign(W, { uuid: '', name: '', kind: '', playing: false });
      if (m.cmd === 'pause') W.playing = false; if (m.cmd === 'play') W.playing = true; if (m.cmd === 'seek') W.t = m.t;
      onWallMsg({ to: 'console', type: 'done', id: m.id, state: st(), ...(W.error && m.cmd === 'show' ? { error: W.error } : {}) });
    };
    for (const f of files) filmInfo[f.path] = { mtime: f.mtime, len: 12.5, bad: f.path === 'Лошо.mov' };
    window.open = (u, n) => { opened.push(u + ' ' + n); return W.blocked ? null : window; };
    const mock = async (p, body, method) => { srvs.push({ p, body, method }); if (/screen-files/.test(p)) return list; if (p === '/api/disk') return { free }; if (/video-sound/.test(p) && method === 'GET') return { sound: /%D0%A4%D0%B8%D0%BB%D0%BC/.test(p) }; if (/video-sound$/.test(p.split('?')[0])) return { ok: true, path: 'Видеа/Филм 1.m4a' }; throw new Error('няма ' + p); };
    window.fetch = async (u, o) => { const m = String(u).match(/\/api\/upload-screen\/([^?]+)/); if (!m) return f0(u, o); const p = decodeURIComponent(m[1]); puts.push(p); filmInfo[p] = { mtime: 1, len: /mp4$/.test(p) ? 3.2 : 0 }; list = [...list, { path: p, type: /mp4$/.test(p) ? 'video' : 'image', size: 1, mtime: 1 }]; return new Response(JSON.stringify({ ok: true, path: p, how: 'new' })); };
    window.__srvMock = mock; for (const k in vidSnd) delete vidSnd[k];
    try { if (choose) { await setOut('own'); await flush(); } ppCalls = []; await fn({ log, W, srvs, puts, opened, cmds: () => log.filter(m => m.cmd !== 'ask').map(m => m.cmd + (m.name ? ' ' + m.name : m.t != null ? ' ' + m.t : '')).join() }); }
    finally { delete wallCh.postMessage; window.open = o0; window.fetch = f0; window.__srvMock = null; closeModal(); wallWait.clear(); screenFiles = null; wallState = null; wallMiss = 0; scrData = null; scrErr = ''; ppOnline = on0; for (const o of [vidSnd, filmInfo]) for (const k in o) delete o[k]; $$('[data-k="from-disk"]').forEach(x => x.remove()); setPrompterFocus(false); reset(); renderScreens(); }
  }
  const settleO = async () => { for (let i = 0; i < 12; i++) await flush(); };
  const ownVideo = (cue, extra = {}) => { const it = newItem('pp', 0, layersOf('screen')[0].id); Object.assign(it, { action: 'media', playlist: 'own', playlistName: 'Екран', target: 'Филм 1.mp4', targetName: 'Филм 1', mediaType: 'video', loop: true, len: 12.5, duration: 0 }, extra); show.cues[cue].items = show.cues[cue].items.filter(i => i.type !== 'pp'); show.cues[cue].items.push(it); return it; };
  test('Собствен екран: избира се в Настройки → Проект; стъпките говорят с прозореца, а ProPresenter не получава нищо', () => withOwn(async x => {
    Object.assign(show.settings.pp, { pres: 'PR', look: 'LK', lookName: 'Сценка', stage: true, stageScreen: 'S1', stageLayout: 'L1' });
    await openSettings('project'); const s = $('#modalBody [data-k="out"]'); eq([...s.options].map(o => o.value).join(), ',own'); eq(s.value, '');
    ok(/Look за сценката|Зареждам|Няма връзка/.test($('#modalBody').textContent), 'с ProPresenter – неговите полета');
    s.value = 'own'; s.dispatchEvent(new Event('change')); await settleO(); eq(show.settings.pp.out, 'own'); ppCalls = [];
    const t = $('#modalBody').textContent; ok($('#modalBody [data-k="own-open"]') && $('#modalBody [data-k="fit"]') && /Преливане/.test(t), t); ok(!/Look за сценката/.test(t), 'полетата на ProPresenter ги няма: ' + t);
    $('#modalBody [data-k="own-open"]').click(); eq(x.opened.join().split('&')[0].split(' ')[0].replace(/&.*/, ''), '/wall.html?test'); closeModal();
    pick(0); GO(); await settleO(); const m = x.log.find(m => m.cmd === 'show'); ok(m, 'картината отиде в прозореца'); ok(!/Look|само с ProPresenter/.test($('#toasts').textContent), 'и без излишни съобщения: ' + $('#toasts').textContent);
    ok(/^\/screen\/%D0%9A.*X\.png\?v=7/.test(m.url), 'по името, по-новият файл: ' + m.url); eq([m.kind, m.uuid, m.fade, m.fit].join(), 'image,X,0.6,'); ok(wallHas(item('pX')));
    GO(); tick(7000); await settleO(); GO(); await settleO(); stopPressed(); tick(3000); rewindShow(); await settleO();
    eq(ppCalls.join(), '', 'ProPresenter: нито картини, нито Look, слайдове или съобщения'); ok(/clear/.test(x.cmds()), 'в началото – черно: ' + x.cmds());
  }, { choose: false }));
  test('Собствен екран: сменя се само преди началото; обратно към ProPresenter – казва кои блокове не са от него', () => withOwn(async x => {
    pick(0); GO(); await setOut(''); eq(show.settings.pp.out, 'own', 'върви – не се сменя'); ok(/върви/.test($('#toasts').textContent)); await openSettings('project'); ok($('#modalBody [data-k="out"]').disabled); closeModal();
    stopPressed(); stopPressed(); tick(200); rewindShow(); await settleO(); ownVideo(1); await setOut(''); eq(show.settings.pp.out, '');
    ok(readiness().some(r => /Не е от ProPresenter.*Филм 1/.test(r.what)), JSON.stringify(readiness().map(r => r.what))); ok(ppCalls.every(p => !/trigger|clear/.test(p)), 'смяната не пуска нищо: ' + ppCalls);
    await ppCommandNow(item('pX')); ok(ppCalls.includes('v1/media/playlist/PL/X/trigger'), 'пак говори с ProPresenter');
  }));
  test('Собствен екран: затворен – тревога, „Отвори“ и червена значка; отворен пак – картината се връща сама', () => withOwn(async x => {
    ok($('#btnWall') && !$('#btnWall').classList.contains('hidden'), 'бутон „Картини“ горе'); eq(ppOnline, true); ok(/Картини ВКЛ/.test($('#ppPill').textContent), $('#ppPill').textContent);
    eq(preflightRows().find(r => r.what === 'Стена').st, 'ok'); x.W.full = false; await ownPoll(); const r0 = preflightRows().find(r => r.what === 'Стена'); eq(r0.st, 'warn'); ok(/натисни F/.test(r0.txt), r0.txt); x.W.full = true;
    pick(0); GO(); await settleO(); x.log.length = 0;
    x.W.open = false; const one = ownPoll(); tick(1600); await one; eq(ppOnline, true, 'едно изпуснато – още не'); const two = ownPoll(); tick(1600); await two; eq(ppOnline, false);
    ok(/ПРОЗОРЕЦЪТ С КАРТИНИТЕ Е ЗАТВОРЕН – звукът продължава/.test($('#alarm').textContent), $('#alarm').textContent); ok(/затворен прозорец/.test($('#ppPill').textContent)); ok(pbOf('mA'), 'звукът върви');
    $('#ppPill').click(); eq(x.opened.length, 1, 'клик на червената значка го отваря'); ok(show.settings.pp.enabled, 'и не изключва картините');
    ok(!/не се отвори/.test($('#toasts').textContent)); x.W.blocked = true; openWall(); ok(/не се отвори/.test($('#toasts').textContent), 'блокиран прозорец – казва го'); x.W.blocked = false;
    x.W.open = true; x.log.length = 0; onWallMsg({ to: 'console', type: 'hello' }); await settleO(); eq(x.cmds(), 'show Картина X', 'връща картината'); eq($('#alarm').textContent, '');
    onWallMsg({ to: 'console', type: 'bye' }); eq(ppOnline, false, 'затваряне – веднага');
  }));
  test('Собствен екран: избирачът дава файловете от „Екран“; „Нов файл…“ пита и копира там; ⌘Z връща', () => withOwn(async x => {
    selectCue(0); sel.item = 'pX'; renderAll(); await settleO(); const s = $('#insp [data-k="target"]'); eq([...s.options].map(o => o.value).join(), OWN_FILES.map(f => f.path).join()); eq(s.value, 'Картина X.png', 'намерен по името');
    ok([...$('#insp select').options].filter(o => o.disabled).length === 4, 'слайдовете са само с ProPresenter');
    s.value = 'Филм 1.mp4'; s.dispatchEvent(new Event('change')); await settleO(); let it = item('pX'); eq([it.playlist, it.target, it.targetName, it.mediaType, it.len, it.loop].join(), 'own,Филм 1.mp4,Филм 1,video,12.5,true');
    sel.item = 'pX'; renderAll(); await settleO(); $('#insp [data-k="own-new"]').click(); const inp = $('[data-k="from-disk"]'); ok(/\.png/.test(inp.accept) && /\.mp4/.test(inp.accept) && !/mp3/.test(inp.accept), inp.accept);
    Object.defineProperty(inp, 'files', { value: [aFile('Звезда.png', 4e6)] }); inp.dispatchEvent(new Event('change')); await settleO(); ok(/копие в „Екран“/.test($('#modalBody').textContent), $('#modalBody').textContent); eq(x.puts.length, 0, 'първо пита');
    $('[data-k="copy-ok"]').click(); await settleO(); eq(x.puts.join(), 'Звезда.png'); it = item('pX'); eq([it.target, it.mediaType, it.loop].join(), 'Звезда.png,image,'); undo(); eq(item('pX').target, 'Филм 1.mp4');
    const l = await copyScreen([aFile('песен.mp3')]); eq(l.length, 0); ok(!modalOpen(), 'звук не става за екрана');
  }));
  test('Собствен екран: файлове от Finder върху екранния ред – нови блокове; върху блок – сменят го; с ProPresenter редът не ги приема', () => withOwn(async x => {
    const L = layersOf('screen')[0], over = () => { const tr = $$('#timeline .track').find(t => t.closest('[data-layer="' + L.id + '"]') || (t.parentNode.dataset || {}).layer === L.id) || $$('#timeline .trow .track').at(-1), e = new Event('dragover', { bubbles: true, cancelable: true }); e.dataTransfer = { types: ['Files'] }; tr.dispatchEvent(e); return e.defaultPrevented; };
    selectCue(2); renderAll(); const cue = show.cues[2], n = cue.items.length, p = dropFiles([aFile('А.png'), aFile('Б.mp4')], L, cue, 1, null); await settleO(); $('[data-k="copy-ok"]').click(); await p; await settleO();
    const now = show.cues[2].items.slice(n); eq(now.map(i => i.type + ' ' + i.target + ' ' + i.start).join(), 'pp А.png 1,pp Б.mp4 6'); eq(now[1].len, 3.2);
    const q = dropFiles([aFile('В.png')], L, show.cues[2], 1, { dataset: { id: now[0].id } }); await settleO(); $('[data-k="copy-ok"]').click(); await q; eq(show.cues[2].items.length, n + 2); eq(findItem(now[0].id).target, 'В.png');
    eq(layersOf('screen').length > 0 && over(), true, 'приема ги'); await setOut(''); eq(over(), false, 'ProPresenter – не');
  }));
  test('Собствен екран: видеото е без звук, докато не избереш „от пулта“ – тогава звучи точно с картината', () => withOwn(async x => {
    const it = ownVideo(0); selectCue(0); sel.item = it.id; renderAll(); await settleO(); const s = () => $('#insp [data-k="snd-src"]'); eq([...s().options].map(o => o.value).join(), 'none,pult'); eq(s().value, 'none'); ok(!/ProPresenter/.test($('#insp').textContent), 'нищо за ProPresenter: ' + $('#insp').textContent);
    ok(x.srvs.some(c => /video-sound\?.*file=%D0%A4/.test(c.p)), 'пита за файла от проекта'); ok(!vidLoud(it), 'не звучи от другаде'); const row = () => preflightRows().find(r => r.what === 'Звук на видео'); ok(row() && /не се чува/.test(row().txt), JSON.stringify(row()));
    s().value = 'pult'; s().dispatchEvent(new Event('change')); for (let k = 0; k < 60 && !findItem(it.id).snd; k++) { await (await fetch('/api/version')).text(); await flush(); } const c = x.srvs.find(c => c.method === 'POST'); eq(c && c.body.file, 'Филм 1.mp4'); const j = findItem(it.id); eq(j.snd, 'Видеа/Филм 1.m4a'); ok(sndPult(j));
    ok(!/Спри звука|ProPresenter/.test($('#toasts').textContent), $('#toasts').textContent); eq(row().txt, '„Филм 1“ – от пулта'); eq(vidLag(), VID_LAG_OWN); setVidSnd(j, 'none'); ok(!sndPult(findItem(it.id))); ok(!(show.settings.pp.silent || []).length, 'списъкът за ProPresenter не се пипа');
    show.settings.pp.out = ''; eq(vidLag(), VID_LAG); show.settings.pp.out = 'own';
  }));
  test('Собствен екран: видео от избрана секунда, ПАУЗА, СТОП и цикъл – с прозореца, без питане за Loop', () => withOwn(async x => {
    const it = ownVideo(1, { loop: false, duration: 12.5 }); pick(1); GO(); await settleO(); eq(x.cmds(), 'show Филм 1'); eq(x.log.find(m => m.cmd === 'show').loop, false);
    pauseShow(); await settleO(); ok(/pause$/.test(x.cmds()), x.cmds()); togglePause(); await settleO(); ok(/play$/.test(x.cmds()), x.cmds());
    x.log.length = 0; await ppVideoAt(it, () => 5); eq(x.cmds(), 'seek 5', 'вече върви – само се мести'); stopPressed(); await settleO(); ok(/pause/.test(x.cmds()), 'СТОП го спира');
    stopPressed(); tick(300); rewindShow(); await settleO(); x.log.length = 0; const lp = ownVideo(2); lp.id = 'lp'; loopSeen[lp.target] = false; pick(2); GO(); await settleO(); x.W.playing = false; tick(20000); await settleO(); eq(x.cmds(), 'show Филм 1', 'не го пуска пак – прозорецът сам го повтаря'); eq(loopBad().length, 0);
  }));
  test('Собствен екран: липсващ и счупен файл се виждат предварително; при GO го казва, а прозорецът си остава „наред“', () => withOwn(async x => {
    const a = readiness().filter(r => r.kind === 'pp').map(r => r.what).join('|'); ok(/Липсва в проекта: Картина Y/.test(a), a); ok(!/Картина X/.test(a), 'тази я има: ' + a);
    Object.assign(ownVideo(3), { target: 'Лошо.mov', targetName: 'Лошо' }); ok(readiness().some(r => /Не може да се покаже.*Лошо/.test(r.what))); selectCue(3); sel.item = show.cues[3].items.at(-1).id; renderAll(); await settleO(); ok(/ProRes/.test($('#insp').textContent));
    $('#toasts').innerHTML = ''; await ppCommandNow(item('pY')); ok(/„Картина Y“ го няма в папката „Екран“/.test($('#toasts').textContent), $('#toasts').textContent); eq(ppOnline, true);
    $('#toasts').innerHTML = ''; x.W.error = 'format'; await ppCommandNow(item('pX')); ok(/не може да покаже файла/.test($('#toasts').textContent)); eq(ppOnline, true); eq(wallShown, null, 'не се брои за показано'); x.W.error = '';
    $('#toasts').innerHTML = ''; await ppCommandNow({ type: 'pp', action: 'slide', pres: 'P', index: 1 }); ok(/само с ProPresenter/.test($('#toasts').textContent)); eq(ppOnline, true);
  }));
  test('Дълъг плейлист: ProPresenter го дава по 100, Screens – целия наведнъж; картините са по веднъж', async () => {
    const m0 = window.__ppMock, all = n => Array.from({ length: n }, (_, i) => ({ id: { uuid: 'u' + i, name: 'К' + i }, type: 'image' })); let asked = 0;
    try {
      for (const paged of [true, false]) for (const n of [0, 7, 100, 250]) {
        for (const k in ppCache) delete ppCache[k]; asked = 0;
        window.__ppMock = async p => { asked++; const at = +(p.split('start=')[1] || 0); return { items: paged ? all(n).slice(at, at + 100) : all(n) }; };
        const l = await ppMediaItems('PL'); eq(l.length, n, (paged ? 'по 100' : 'наведнъж') + ' ' + n); eq(new Set(l.map(m => m.id.uuid)).size, n); eq(asked, paged ? (n === 100 ? 2 : Math.floor(n / 100) + 1) : n === 100 ? 2 : 1, 'заявки за ' + n);
      }
    } finally { window.__ppMock = m0; for (const k in ppCache) delete ppCache[k]; }
  });
  test('Стена: пише коя програма отговаря – ProPresenter или Screens', async () => {
    const a0 = ppApp, on0 = ppOnline;
    try {
      eq(ppShort(), 'ProPres'); ppWho({ name: 'hall-mac', host_description: 'ProPresenter 21.4' }); eq(ppApp, 'ProPresenter'); ppWho({}); eq(ppApp, 'ProPresenter'); ppWho(null); eq(ppApp, 'ProPresenter', 'непознат отговор – както досега');
      ppWho({ name: 'Светлина - Екрани', host_description: 'Screens' }); eq(ppApp + '|' + ppShort(), 'Светлина - Екрани|Екрани'); ppWho({ name: 'Screens', host_description: 'Screens' }); eq(ppShort(), 'Screens');
      window.__ppMock = p => { ppCalls.push(p); return Promise.reject(new Error('спрян')); }; $('#toasts').innerHTML = ''; await ppCommandNow(item('pX')); ok(/^Screens: спрян/.test($('#toasts').textContent.trim()), $('#toasts').textContent);
    } finally { window.__ppMock = p => { ppCalls.push(p); return Promise.resolve({}); }; ppApp = a0; ppOnline = on0; $('#toasts').innerHTML = ''; }
  });
  test('Собствен екран: следващите картини се зареждат отрано; панелът „Екрани“ показва прозореца', () => withOwn(async x => {
    ownVideo(1); pick(0); x.log.length = 0; await ownPoll(); eq(x.log[0].next.map(n => n.kind).join(), 'image,video'); GO(); await settleO(); x.log.length = 0; await scrPoll(); ok(x.log[0].pic, 'иска и снимка');
    ok(/Прозорец с картините/.test($('#screens').textContent) && /Картина X/.test($('#screens').textContent), $('#screens').textContent); ok(/data:image/.test($('#screens .pic').style.backgroundImage)); ok(!x.srvs.some(c => c.p === '/api/screens'), 'ProPresenter не се чете');
    x.W.open = false; for (let i = 0; i < 2; i++) { const p = scrPoll(); tick(1600); await p; } ok(/затворен/.test($('#screens').textContent)); $('#screens .note button').click(); eq(x.opened.length, 1, '„Отвори“ в панела');
  }));
  test('Собствен екран: клавишите от прозореца управляват пулта; чуждите не', () => withOwn(async x => {
    pick(0); onWallMsg({ to: 'console', type: 'key', on: 'друг', key: 'Enter', code: 'Enter' }); eq(live.cue, -1); onWallMsg({ to: 'console', type: 'key', on: INST, key: 'Enter', code: 'Enter' }); eq(live.cue, 0);
    onWallMsg({ to: 'console', type: 'focus', on: true }); ok(document.body.classList.contains('pfocus')); onWallMsg({ to: 'console', type: 'bye' }); ok(!document.body.classList.contains('pfocus'));
    const src = await (await fetch('/wall.html')).text(); ok(/has\('test'\) \? 'scenka-wall-test' : 'scenka-wall'/.test(src), 'пробният прозорец е на друг канал'); ok(/m?uted = true/.test(src), 'видеото е без звук');
  }));

  test('Пускане: „Започни“ преди настройките – изходът и „Общо“ се слагат след зареждането', async () => {
    const f0 = window.fetch, a0 = applyOutput, l0 = applyLevels, P0 = PROJECT, r0 = showRev, title = document.title; let out = 0, lev = 0;
    const J = (o, h) => Promise.resolve(new Response(JSON.stringify(o), { headers: h || {} }));
    window.fetch = u => { u = String(u); return u.startsWith('/api/prefs') ? J({ sinkName: 'Studio 24c', master: .7 }) : u.startsWith('/api/show') ? J(JSON.parse(JSON.stringify(FIXTURE)), { 'X-Rev': r0 }) : J([]); };
    window.applyOutput = () => { eq(prefs.sinkName, 'Studio 24c', 'с прочетените настройки'); out++; }; window.applyLevels = () => { lev++; };
    try { ok(ctx, '„Започни“ вече е натиснато'); await load(); eq(out, 1, 'изходът се избира пак'); eq(lev, 1, 'и „Общо“'); }
    finally { window.fetch = f0; window.applyOutput = a0; window.applyLevels = l0; PROJECT = P0; showRev = r0; document.title = title; }
  });
  test('Пускане: преоразмеряване преди сценарият да е зареден не дава грешка', () => {
    const s = show, bad = [], on = e => { bad.push(e.message); e.preventDefault(); };
    window.addEventListener('error', on); show = null;
    try { window.dispatchEvent(new Event('resize')); } finally { show = s; window.removeEventListener('error', on); }
    eq(bad.join(), '');
  });

  /* ---------- език (29.12.2026) ---------- */
  test('Език: Настройки → Програма – сменя се веднага, но никога докато нещо звучи', async () => {
    const k0 = prefsOk, go0 = LANG_RELOAD.go, l0 = prefs.lang, p0 = SAVE.put, t0 = SAVE.test; let loads = 0; const sent = [];
    LANG_RELOAD.go = () => { loads++; };
    reset(); prefs.lang = LANG; prefsOk = true; SAVE.test = true; SAVE.put = async (u, o) => { sent.push([u, JSON.parse(o.body).lang]); return { ok: true, json: async () => ({ ok: true }) }; };
    try {
      await openSettings('program');
      const s = $('#modalBody [data-k="lang"]'); ok(s, 'има избор на език');
      eq([...s.options].map(o => o.value + ' ' + o.textContent).join(), 'en English,bg Български'); eq(s.value, LANG);
      const other = LANG === 'bg' ? 'en' : 'bg';
      await setLang(LANG); eq(loads, 0, 'същият език – нищо'); await setLang('xx'); eq(loads + sent.length, 0, 'непознат – нищо');
      await setLang(other); eq(loads, 1, 'нищо не звучи – зарежда се наново'); eq(sent.pop().join(), '/api/prefs,' + other, 'първо е записан');
      closeModal(); prefs.lang = l0; pick(0); GO(); await setLang(other);
      eq(loads, 1, 'сценката върви – прозорецът не се пипа'); eq(sent.pop().join(), '/api/prefs,' + other, 'но изборът е запомнен');
    } finally { prefsOk = k0; LANG_RELOAD.go = go0; prefs.lang = l0; SAVE.put = p0; SAVE.test = t0; closeModal(); reset(); }
  });
  test('Език: числа и имена на папки – „(3-и път)“, папките на диска не се сменят', () => {
    eq(txf(' (time {n})', { n: 3 }), LANG === 'bg' ? ' (3-и път)' : ' (time 3)');
    eq(folderName('Музика'), LANG === 'bg' ? 'Музика' : 'Music'); eq(folderName('Моя папка'), 'Моя папка');
    eq(AUDIO_FOLDERS.join(), 'Музика,Гласове,Песни,Деца (бекъп)');
    eq(document.documentElement.lang, LANG);
  });
  test('Език: адресът (?lang=) надделява над настройката; стар сървър без езици – български', () => {
    eq(LANG, new URLSearchParams(location.search).get('lang') || window.PULT_LANG, 'този прозорец');
    eq([pickLang('en', 'bg'), pickLang('bg', 'en'), pickLang(null, 'en'), pickLang('xx', 'en'), pickLang(null, undefined), pickLang(null, 'xx')].join(), 'en,bg,en,en,bg,bg');
  });
  test('Език: думите в самата страница (index.html) са на избрания език – и подсказките', () => {
    for (const s of [$('#btnHelp').title, $('#btnSettings').title || $('#btnGo').title, $('#btnSettings').textContent]) ok(s && /[А-Яа-я]/.test(s) === (LANG === 'bg'), s);
  });
  test('EN: на екрана няма български освен думите на самата сценка', async () => {
    const own = new Set((JSON.stringify(FIXTURE) + ' ' + JSON.stringify(show) + ' ' + ((serverInfo || {}).folder || '') + ' Мария влиза Видео V Сценка Документи Проекти Пулт за сценки Аудио Видеа Български Резерва Тест').toLowerCase().match(/[а-я]+/g));
    const bad = new Set();
    for (const v of textViews()) {
      reset(); await v(); renderAll(); await flush();
      for (const x of collectTexts()) for (const w of x.t.match(/[А-Яа-я]+/g) || []) if (!own.has(w.toLowerCase()) && !x.t.split('\n').some(l => l.includes('/') && l.includes(w))) bad.add(w + ' в ' + x.where + ': ' + (x.t.match(new RegExp('.{0,30}' + w + '.{0,30}')) || [''])[0]);
      closeModal();
    }
    ok(!bad.size, [...bad].join('\n      ')); eq([...txMissing].join(), '');
  });
  test('EN: „Файлове“ – имената на папките са преведени, файлът се търси по истинския си път', () => {
    const m0 = media; media = [{ path: 'Гласове/Narrator.m4a', name: 'Narrator.m4a' }]; openMedia();
    try { ok(/Voices\/Narrator\.m4a/.test($('#modalBody').textContent) && !/Гласове/.test($('#modalBody').textContent), $('#modalBody').textContent); } finally { media = m0; closeModal(); }
    eq(pathName('x.m4a'), 'x.m4a');
  });
  test('EN: СЕГА, СЛЕДВА, СТОП и GO казват същото на английски', () => {
    reset(); setMode('show'); eq($('#nowState').textContent, 'BEFORE THE START'); ok(/^■ STOP/.test($('#btnStop').textContent), $('#btnStop').textContent);
    pick(0); GO(); eq($('#nowState').textContent, 'NOW'); ok(/PAUSE(?!D)/.test($('#btnPause').textContent), $('#btnPause').textContent); ok(/NEXT/.test($('#nextBox').textContent)); stopPressed(); renderLive(); eq($('#nowState').textContent, 'STOPPED'); ok(/at once/.test($('#btnStop').textContent), $('#btnStop').textContent);
  });

  /* ---------- пускане ---------- */
  await startEngine();
  const out = [];
  let pass = 0, fail = 0;
  // ?test=run&only=<израз> – само част от тестовете (за tools/mutate.py); пише го в резултата
  const only = new URLSearchParams(location.search).get('only');
  // Старите проверки четат българския текст: на български се пускат всички без „EN:“, на английски – тези, които не зависят от езика (дължини, ширини, език).
  const IN_EN = /^(EN:|Език:|Текст: подсказките|Обиколка: кратък|Помощ: таблиците)/;
  for (let i = tests.length; i--;) if (LANG === 'bg' ? /^EN:/.test(tests[i].name) : !IN_EN.test(tests[i].name)) tests.splice(i, 1);
  if (only) { const re = new RegExp(only); for (let i = tests.length; i--;) if (!re.test(tests[i].name)) tests.splice(i, 1); }
  for (const t of tests) {
    try { await flush(); reset(); await t.fn(); pass++; out.push('✓ ' + t.name); }
    catch (e) { fail++; out.push('✗ ' + t.name + '\n    → ' + (e instanceof Fail ? e.message : (e.stack || e.message))); }
  }
  reset();
  const summary = (fail ? 'НЕУСПЕШНИ: ' + fail + ' от ' + tests.length : 'ВСИЧКИ ' + tests.length + ' ТЕСТА МИНАХА');
  const pre = h('pre', { id: 'testResult', style: 'position:fixed;inset:40px;z-index:999;overflow:auto;background:#0b0c0e;color:#ddd;padding:16px;border:2px solid ' + (fail ? '#e5534b' : '#3fa45b') + ';border-radius:10px;font:13px/1.5 ui-monospace,Menlo,monospace;white-space:pre-wrap' },
    'ТЕСТОВЕ НА ПУЛТА\n\n' + out.join('\n') + '\n\n' + summary + '\nRESULT: ' + (fail || (!tests.length && !(only && LANG !== 'bg')) ? 'FAIL' : 'PASS') + ' ' + pass + '/' + tests.length + (only ? ' (само част: ' + only + ')' : ''));
  document.body.append(pre);
  document.title = (fail ? 'FAIL ' : 'PASS ') + pass + '/' + tests.length;
  window.__testsDone = { pass, fail, total: tests.length, out };
  console.log(pre.textContent);
})();
