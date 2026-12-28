'use strict';
/* =====================================================================
   transport.js – управлението на представлението (по модела на QLab / SCS):
   СЛЕДВА (standby), GO, СТОП, скок (двоен клик на линийката / блок), „в края на стъпката“, двигател на стъпките.

   • СЛЕДВА (live.sbId) е стъпката, която GO пуска; след GO СЛЕДВА става следващата.
   • Клик на стъпка никога не пуска нищо. Преди началото и след СТОП кликът прави стъпката СЛЕДВА.
     Докато сценката върви, кликът само я показва (за преглед и редакция) – сценката си продължава
     според „в края на стъпката“. СЛЕДВА се сменя нарочно: ↑ ↓, двоен клик или десен клик → „Направи я СЛЕДВА“.
   • Ръчно избраната СЛЕДВА е горен слой над „в края на стъпката“ (override): стъпката, която върви, свършва
     както е зададено (сама, след паузата), но отива на ръчно избраната вместо на своята. При „чака GO“ – чака GO.
     „× по програмата“ (в СЛЕДВА) връща избора на програмата. Ръчният избор се изпълнява веднъж и изчезва.
   • Интервал: когато нищо не върви (в началото или след СТОП) – GO; докато върви – пауза / продължи.
     Пауза: всичко спира на място (звук, часовник, отброяване); още веднъж – продължава оттам. Enter е винаги GO.
     GO е Enter. GO по време на пауза пуска СЛЕДВА (музиката продължава, ако следващата стъпка я пази).
   • GO пуска стъпката винаги отначало. Скок вътре в стъпка: влачене на зелената линия или двоен клик на линийката (или на блок)
     → seekTo: докато върви – продължава от тази секунда; на пауза или спряно – линията отива там и чака интервал (live.cued).
   • Слоеве: аудио слой, който продължава (carry), звучи и в следващите стъпки, докато в него не дойде друг звук,
     „Спри“ или стъпка, която го спира (cue.stopLayers). Еднократните слоеве затихват при GO.
   • СТОП / Esc: 1× всичко затихва (още 1× докато затихва – веднага)
                 2× СЛЕДВА става спряната стъпка (за да се пусне пак отначало)
                 3× в началото на сценката
   • В края на стъпката (cue.end, по модела на QLab auto-follow / GoTo и Prime Flow / Trigger):
       wait – чака GO (по подразбиране) · next – сама към следващата · goto – сама към cue.endTarget
       loop – отначало (cue.endTimes пъти общо, 0 = докато не натиснеш GO), после следващата.
     Край = всичко е пуснато и не звучи звук без цикъл, запис, не върви видео / картина с време. GO винаги прескача веднага.
   • Защита от двойно GO: 0,5 сек след GO бутонът не приема ново натискане.
   ===================================================================== */

function stopAll(fade = 1.5) {
  clearTimers();
  if (live.cue >= 0 && live.stoppedAt == null) { live.stoppedAt = live.pausedAt || performance.now(); vidHold(); }
  live.pausedAt = 0; live.pausedPbs = [];          // СТОП по време на пауза: спрените файлове само затихват (не тръгват пак)
  for (const p of [...playing]) fadeStop(p, fade);
  live.activeLine = null;
  updateDuck(); sendPrompter(); renderLive(); renderCueList(); renderTimeline();
  logLive(fade < 0.1 ? tx('■ Everything stopped at once') : tx('■ Everything fades out'));
}

const GO_LOCK_MS = 500;
const isRunning = () => live.cue >= 0 && live.stoppedAt == null;      // сценката върви (и на пауза)
function standbyIdx() {
  if (!show.cues.length) return 0;
  if (live.atEnd) return show.cues.length;
  const k = show.cues.findIndex(c => c.id === live.sbId);
  if (k >= 0) return k;
  return isRunning() ? Math.min(live.cue + 1, show.cues.length) : clamp(sel.cue, 0, show.cues.length - 1);   // стъпката е изтрита
}
function setStandby(i) {
  const c = show.cues[i]; if (!c) return;
  live.sbId = c.id; live.atEnd = false; live.stopLevel = 0;
}
/* Клик / избор на стъпка: показва я. Прави я СЛЕДВА само ако сценката не върви (или opts.standby – нарочно) */
function selectCue(i, opts = {}) {
  if (!show.cues.length) return;
  i = clamp(i, 0, show.cues.length - 1);
  sel.cue = i; sel.item = null; sel.layer = null;
  if (!isRunning()) live.cued = null;
  if (opts.standby || !isRunning()) setStandby(i);
  if (opts.standby && manualNext()) logLive(tx('NEXT (by hand): ') + cueNum(i) + '. ' + show.cues[i].name + ' – ' + (cueAutoEnds(live.cue) ? tx('at the end of the current cue the play comes here') : tx('GO starts it')));
  renderAll();
}
/* Ръчно избрана СЛЕДВА, докато сценката върви – тя е над „в края на стъпката“ */
const manualNext = () => isRunning() && !live.atEnd && !!live.sbId && live.sbId !== live.engineSb && show.cues.some(c => c.id === live.sbId);
function clearManualNext() {
  if (!manualNext()) return;
  live.sbId = live.engineSb; live.atEnd = !show.cues[live.cue + 1] && live.engineSb === show.cues[live.cue]?.id;
  logLive(tx('NEXT – back to the running order'));
  renderAll();
}
/* Когато сценката не върви, СЛЕДВА следва избраната стъпка (нова, дублирана, преместена) */
function syncStandby() { if (!isRunning() && show.cues[sel.cue]) setStandby(sel.cue); }
/* Скок (линийката, блок, влачене на зелената линия). Докато сценката върви – показаната стъпка продължава от секунда t.
   На пауза или спряно – само мести мястото: нищо не тръгва и нищо не се праща, докато не се натисне интервал. Не минава през GO и не пипа СЛЕДВА. */
function seekTo(i, t) {
  if (!ctx) return toast(tx('Press “Start” first'), true);
  if (!show.cues[i]) return;
  t = Math.max(0, Math.round(t * 10) / 10);
  if (!isRunning() || live.pausedAt) return cueAt(i, t);
  lastGo = performance.now();
  go(i, t, { seek: true });
}
function cueAt(i, t) {
  live.cued = { id: show.cues[i].id, t };
  logLive(tx('⇥ Ready to play from ') + fmt(t) + tx(' – Space'));
  renderLive(); tickPlayhead();
}
const cuedAt = i => live.cued && show.cues[i] && live.cued.id === show.cues[i].id ? live.cued.t : null;      // избраното място в стъпка i
function playCued() {
  const c = live.cued, i = c ? show.cues.findIndex(x => x.id === c.id) : -1;
  live.cued = null; if (i < 0) return false;
  lastGo = performance.now(); go(i, c.t, { seek: true });
  return true;
}
function transportState() {
  if (live.cue < 0) return 'top';
  if (live.stoppedAt == null) return 'running';
  if (playing.size) return 'fading';
  return 'stopped';
}
/* СТОП (Esc): затихва → веднага → СЛЕДВА = спряната стъпка → началото.
   Връщането (3-то и 4-то натискане) иска поне STOP_GAP_MS след предишното – само много бързо „тропане“ по Esc само спира
   (нормално натискане 3–4 пъти стига до началото). Задържан Esc не връща назад (onKey). */
const STOP_GAP_MS = 250;
let lastStopAt = -Infinity;
function stopPressed() {
  const now = performance.now(), quick = now - lastStopAt < STOP_GAP_MS;
  lastStopAt = now; live.cued = null;
  switch (transportState()) {
    case 'running': stopAll(1.5); break;
    case 'fading': stopAll(0); break;
    case 'stopped':
      if (quick) { toast(tx('Stopped. To go back, press STOP again, a little slower.')); break; }
      if (live.stopLevel === 0) rewindStep(); else rewindShow();
      break;
    default: for (const p of [...playing]) fadeStop(p, 0.2);
  }
}
/* Какво ще направи следващото натискане на СТОП (надпис под бутона) */
function stopNextText() {
  switch (transportState()) {
    case 'running': return 'Esc';
    case 'fading': return tx('Esc · at once');
    case 'stopped': return live.stopLevel === 0 ? tx('Esc · this cue again') : tx('Esc · to the start');
    default: return 'Esc';
  }
}
/* „Задръж“: стъпката, която би продължила сама, чака GO (само за този път; GO го маха) */
function holdStep(on) {
  if (!isRunning()) return;
  live.holdAuto = !!on;
  if (on) { clearTimeout(live.autoT); live.autoAt = 0; logLive(tx('✋ Held – cue ') + cueNum(live.cue) + tx(' waits for GO')); }
  else { logLive(tx('Back to the running order – goes on by itself')); checkAuto(live.cue); }
  renderLive();
}
function rewindStep() {
  const n = live.cue;
  live.t0 = live.stoppedAt;
  live.fired = new Set(); live.activeLine = null; live.backupUsed = new Set();
  selectCue(n);
  live.stopLevel = 1; renderLive();
  logLive(tx('⏮ Next is again cue ') + (n + 1) + tx(' – GO plays it from the start. STOP once more → the start of the play.'));
  sendPrompter();
}
function rewindShow() {
  clearTimers();
  for (const p of [...playing]) fadeStop(p, 0.3);
  live.cue = -1; live.stoppedAt = null; live.showT0 = 0;
  live.fired = new Set(); live.activeLine = null; live.backupUsed = new Set();
  selectCue(0);
  live.stopLevel = 2; renderLive();
  try { localStorage.removeItem(resumeKey()); } catch {}
  wallBlack(); ppStage(null); ppLook('end'); ppLayout('end');
  logLive(tx('⏮⏮ At the start of the play – GO starts cue 1'));
  sendPrompter();
}

/* ------------------------------------------------------------------ пауза (интервал) */
function togglePause() {
  if (live.cued && (live.pausedAt || !isRunning()) && playCued()) return;
  if (live.pausedAt) return resumeShow();
  if (transportState() !== 'running') return goNext();               // нищо не върви – интервалът пуска (GO)
  if (performance.now() - lastGo < GO_LOCK_MS) return;                // второ натискане веднага след GO не спира току-що пуснатото
  pauseShow();
}
function pauseShow() {
  if (live.pausedAt || transportState() !== 'running') return;
  const now = performance.now();
  live.autoLeft = live.autoAt ? Math.max(0, live.autoAt - now) : -1;   // отброяване „в края“ – продължава оттам
  clearTimers();
  live.pausedAt = now;
  live.pausedPbs = [...playing].filter(p => p.cue !== -2 && !p.stopping);   // „Пробвай“ от Свойства не се спира
  live.pausedPbs.forEach(pausePlayback); vidHold();
  logLive(tx('❚❚ Paused – Space: resume'));
  renderAll();
}
function resumeShow() {
  if (!live.pausedAt) return;
  const n = live.cue, cue = show.cues[n], d = performance.now() - live.pausedAt;
  live.pausedAt = 0;
  live.t0 += d; live.showT0 += d;
  if (live.videoUntil) live.videoUntil += d;
  for (const p of live.pausedPbs) if (playing.has(p)) resumePlayback(p);
  live.pausedPbs = []; vidResume();
  if (cue && live.stoppedAt == null) {
    const el = cueElapsed();
    for (const it of sortItems(cue.items)) {
      if (it.type === 'action' || live.fired.has(it.id)) continue;
      const w = it.start - el;
      if (w < 0.02) fire(it); else live.timers.push(setTimeout(() => fire(it), w * 1000));
    }
    const vLeft = (live.videoUntil || 0) - performance.now();
    if (vLeft > 0) live.timers.push(setTimeout(() => checkAuto(n), vLeft + 30));
    if (manualEnd(cue) && cue.endAt > el) live.timers.push(setTimeout(() => checkAuto(n), (cue.endAt - el) * 1000 + 10));
    if (live.autoLeft >= 0) scheduleAuto(n, live.autoLeft / 1000); else checkAuto(n);
  }
  live.autoLeft = -1;
  logLive(tx('▶ Resumed'));
  renderAll();
}
/* GO по време на пауза: музиката тръгва пак (следващата стъпка решава дали остава), гласовете само затихват */
function endPauseForGo() {
  if (!live.pausedAt) return;
  for (const p of live.pausedPbs) if (playing.has(p) && (pbCarry(p) || p.kind === 'video')) resumePlayback(p);
  live.pausedAt = 0; live.pausedPbs = []; live.autoLeft = -1;
}

/* ------------------------------------------------------------------ cue engine */
function clearTimers() { live.timers.forEach(clearTimeout); live.timers = []; clearTimeout(live.autoT); live.autoAt = 0; }
let lastGo = -Infinity;
function goNext() {
  if (!ctx) return toast(tx('Press “Start” first'), true);
  const now = performance.now();
  if (now - lastGo < GO_LOCK_MS) return;          // защита от двойно GO
  const n = standbyIdx();
  if (n >= show.cues.length) { toast(tx('That was the last cue. For another cue: ↑ ↓ or double-click in the list. STOP – to the start.'), true); return; }
  lastGo = now;
  const b = $('#btnGo');
  b.classList.remove('flash'); void b.offsetWidth; b.classList.add('flash', 'locked');
  setTimeout(() => b.classList.remove('locked'), GO_LOCK_MS);
  go(n, 0);
}

function go(n, offset = 0, opts = {}) {
  if (!ctx || n < 0 || n >= show.cues.length) return;
  offset = offset > 0.05 ? offset : 0;
  const jump = n !== live.cue + 1 || offset > 0;
  const keepSb = opts.seek && isRunning() && live.sbId !== show.cues[n].id;     // скок: СЛЕДВА не се пипа
  const follow = live.cue < 0 || live.stoppedAt != null || sel.cue === standbyIdx() || sel.cue === live.cue || sel.cue === n;   // гледа това, което върви (или СЛЕДВА) – изгледът отива на пуснатата
  const plan = vidPlan(n, offset, opts.seek && n === live.cue ? cueElapsed() : null);      // преди часовникът да се смени
  live.cued = null;
  endPauseForGo();
  clearTimers();
  // еднократните слоеве (гласове) и записите затихват; слоевете, които продължават, решават по-долу
  for (const p of playing) if (p.kind === 'backup' || (p.kind === 'audio' && !pbCarry(p))) fadeStop(p, opts.seek ? 0.15 : 0.6);
  const keepLine = live.activeLine && isCarry(layerOf(live.activeLine)) ? live.activeLine : null;   // текст, който продължава
  if (live.cue < 0 || !live.showT0) { live.showT0 = performance.now(); ppLook('start'); ppLayout('start'); }   // начало на сценката – Look и изглед за нея
  live.cue = n; live.t0 = performance.now() - offset * 1000; live.stoppedAt = null; live.stopLevel = 0;
  live.fired = new Set(); live.activeLine = keepLine; live.backupUsed = new Set(); live.videoUntil = 0; live.holdAuto = false;
  const cue = show.cues[n];
  live.repeat = !!opts.repeat;                           // повторение: същата музика продължава
  if (opts.repeat && live.repCue === cue.id) live.repCount++; else { live.repCue = cue.id; live.repCount = 1; }
  const items = sortItems(cue.items).filter(i => i.type !== 'action');   // действията не са по време – не се пускат
  const past = offset ? items.filter(i => i.start < offset) : [];
  const ahead = items.filter(i => !past.includes(i));

  // ---- слоевете, които продължават: какво трябва да звучи във всеки в тази точка ----
  for (const L of carryAudio()) {
    const mine = items.filter(i => i.layer === L.id && (i.type === 'audio' || i.type === 'fade'));
    const cur = layerPlaying(L.id)[0];
    const pastEv = past.filter(i => mine.includes(i));
    if (pastEv.length) {
      const e = pastEv[pastEv.length - 1];
      if (e.type !== 'audio') { stopLayer(L.id, 1); continue; }
      if (!cur || cur.item.id !== e.id) startLayerItem(e, n, offset - e.start);
      else if (opts.seek) { const f = layerFrom(e, offset - e.start); if (f == null) stopLayer(L.id, 0.3); else cur.el.currentTime = f; }   // скок: същият файл отива на мястото
      continue;
    }
    if (ahead.some(i => mine.includes(i) && i.start - offset < 0.05)) continue;     // сменя се веднага така или иначе
    if ((cue.stopLayers || []).includes(L.id)) { stopLayer(L.id); continue; }
    if (mine.some(i => i.type === 'audio') && !jump) continue;                       // сменя се по-късно в стъпката – дотогава звучи предишното
    const exp = expectedBefore(n, L.id);
    if (exp && cur && cur.item.id === exp.id) continue;                              // вече звучи
    if (exp && exp.loop !== false) startLayerItem(exp, n);                           // еднократен файл (напр. песен) не почва пак отначало
    else if (cur) stopLayer(L.id);
  }
  // ---- старт от средата (скок): започналото вече тръгва от правилното място ----
  for (const it of past) {
    live.fired.add(it.id);
    const into = offset - it.start;
    if (it.type === 'audio' && !isCarry(layerOf(it))) {
      const d = itemDur(it);
      if (d && into < d - 0.3) startLayerItem(it, n, into);
    }
    if (it.type === 'line') live.activeLine = it;
    if (it.type === 'pp' && itemDur(it) > into) videoRuns(n, itemDur(it) - into);
  }
  const held = vidHeld; vidHeld = false;                     // видеото, спряно от СТОП / ПАУЗА
  if (!videoGo(n, jump || held, plan)) {
    if (jump) chasePP(n, offset); else { clearAtGo(n); if (held && !wallItems(cue).some(i => i.start < 0.05)) vidResume(); }
  }
  wallSoundGo(n, offset, jump, held, plan);
  ppStage(live.activeLine);
  for (const it of ahead) {
    const d = it.start - offset;
    if (d < 0.02) fire(it);
    else live.timers.push(setTimeout(() => fire(it), d * 1000));
  }
  if (manualEnd(cue) && cue.endAt > offset) live.timers.push(setTimeout(() => checkAuto(n), (cue.endAt - offset) * 1000 + 10));   // маркерът „край“ пуска края
  // ---- СЛЕДВА отива на следващата стъпка (ръчният избор вече е изпълнен); изгледът я следва, ако операторът не гледа друга ----
  if (!keepSb) {
    if (n + 1 < show.cues.length) { live.sbId = show.cues[n + 1].id; live.atEnd = false; }
    else { live.sbId = cue.id; live.atEnd = true; }
    live.engineSb = live.sbId;
  }
  if (opts.seek || follow) { sel.cue = n; sel.item = null; }      // изгледът (тайм-лайн, Свойства) показва стъпката, която върви; СЛЕДВА остава жълта в списъка
  logLive((opts.seek ? tx('⇥ Jump → ') : opts.auto ? (opts.repeat ? '↻ ' : '→ ') : 'GO → ') + cueNum(n) + '. ' + cue.name + (offset ? tx(' (from ') + fmt(offset) + ')' : '') + (opts.repeat ? txf(' (time {n})', { n: live.repCount }) : ''));
  preloadCue(n + 1);
  saveResume();
  updateDuck(); sendPrompter(); renderAll();
  checkAuto(n);
}
/* След презареждане (⌘R, затворен прозорец): стартовият екран предлага „Продължи от стъпка N“ – само СЛЕДВА, без звук */
const RESUME_MAX_MS = 3 * 3600 * 1000;
const resumeKey = () => 'scenka.resume.' + (TEST ? 'test.' : '') + PROJECT;
function saveResume() {
  const s = show.cues[standbyIdx()];
  try { if (s) localStorage.setItem(resumeKey(), JSON.stringify({ sb: s.id, at: Date.now() })); else localStorage.removeItem(resumeKey()); } catch {}
}
function readResume() {
  try {
    const r = JSON.parse(localStorage.getItem(resumeKey()) || 'null');
    if (!r || Date.now() - r.at > RESUME_MAX_MS) return null;
    const i = show.cues.findIndex(c => c.id === r.sb);
    return i > 0 ? i : null;                       // стъпка 1 – нищо за продължаване
  } catch { return null; }
}
/* Стената при GO: картина/видео в слой, който не продължава, или слой, който „се изчиства при GO“ в тази стъпка (stopLayers) –
   изчиства се, ако тук не идва нова веднага */
function clearAtGo(n) {
  if (!show.settings.pp.enabled) return;
  const x = showContext()[n];
  if (x.prev.screen && !x.go.screen && !wallItems(show.cues[n]).some(i => i.start < 0.05)) ppCommand({ type: 'pp', action: 'clearMedia' });
}
/* ---------- стъпка, която почва от секунда на видеото ----------
   Видеото е пуснато в предишна стъпка, върви веднъж и продължава тук (напр. разговорът върху края на началното видео).
   С отметката (cue.vidOn, cue.vidAt) тази стъпка винаги е на същата секунда от него: пусната направо или повторена – видеото отива там;
   дошла сама от предишната – то вече е там и не се пипа (само ако се е разминало с повече от VID_DRIFT сек: ранно GO, пауза). */
const VID_DRIFT = 1;
function vidFrom(n) {                                         // { it, from } – видеото, което идва от предишна стъпка; null – няма такова
  const x = n > 0 && showContext()[n], it = x && x.prev.screen;
  return it && it.action === 'media' && it.mediaType === 'video' && !ppLoops(it) && x.go.screen === it ? { it, from: x.prev.screenFrom } : null;
}
const vidStart = n => show.cues[n] && show.cues[n].vidOn ? vidFrom(n) : null;
/* Видео, което върви веднъж: { it, want } – на коя секунда трябва да е, когато стъпка n тръгва от offset; null – не се знае (пуска се отначало).
   Пуснато в самата стъпка – колкото е минало оттогава; с отметката „Почва от секунда“ – оттам; скок в същата стъпка (was – къде беше) – мести се наравно с нея. */
function vidPlan(n, offset, was) {
  const own = wallItems(show.cues[n]), past = own.filter(i => i.start < offset), e = past[past.length - 1];
  const at = (it, sec) => ({ it, want: () => { const len = it.len || it.duration || 0, t = sec(); return Math.max(0, len ? Math.min(t, len - 0.1) : t); } });
  if (e) return e.action === 'media' && e.mediaType === 'video' && !ppLoops(e) ? at(e, () => cueElapsed() - e.start) : null;
  if (own.some(i => i.start - offset < 0.05)) return null;       // тук идва друга картина
  const v = vidStart(n); if (v) return at(v.it, () => vidWant(n));
  const f = was != null && vidFrom(n), p = wallPb(); if (!f) return null;
  const d = (wallHas(f.it) ? wallPos(f.it) : p && p.item.id === f.it.id ? p.el.currentTime : NaN) - was;
  return isNaN(d) ? null : at(f.it, () => d + cueElapsed());
}
function videoGo(n, jump, plan) {
  if (!plan || !show.settings.pp.enabled) return false;
  if (jump || !(Math.abs(wallPos(plan.it) - plan.want()) < VID_DRIFT)) ppVideoAt(plan.it, () => live.cue === n && live.stoppedAt == null ? plan.want() : null);
  return true;
}
const vidWant = n => show.cues[n].vidAt + cueElapsed();       // къде трябва да е видеото сега
/* Отметката и секундата от Свойства. Ако предишната стъпка пуска видеото и минава сама насам, краят ѝ отива на същата секунда – едно число за двете. */
function setVidStart(n, on, sec) {
  const v = vidFrom(n), cue = show.cues[n]; if (!v) return;
  const p = v.from === n - 1 && show.cues[n - 1].end === 'next' ? show.cues[n - 1] : null;
  edit(() => {
    if (!on) { delete cue.vidOn; return; }
    if (sec == null) sec = p ? stepLen(p) - v.it.start : cue.vidAt || 0;
    cue.vidOn = true; cue.vidAt = Math.max(0, Math.round((v.it.len ? Math.min(sec, v.it.len) : sec) * 100) / 100);
    if (p) p.endAt = Math.max(END_MIN, Math.round((v.it.start + cue.vidAt) * 100) / 100);
  });
}
/* При скок (не поред) екранът показва това, което би трябвало да е там в тази точка */
function chasePP(n, offset) {
  if (!show.settings.pp.enabled) return;
  const own = wallItems(show.cues[n]);
  if (!own.some(i => i.start < offset) && own.some(i => i.start - offset < 0.05)) return;    // сменя се веднага така или иначе
  const it = wallAt(n, i => i.start < offset);
  if (it && !loopStays(it)) ppCommand(it);
}
/* Повторение на стъпката: видеото в цикъл вече е на стената – не се пуска пак (може да подскочи). При скок с ръка се праща, както картината. */
const loopStays = it => live.repeat && ppLoops(it) && wallHas(it);
function fire(it) {
  const cue = show.cues[live.cue];
  if (!cue || live.stoppedAt != null || live.pausedAt) return;
  it = cue.items.find(i => i.id === it.id);      // по id – след ⌘Z обектите са нови
  if (!it) return;
  const n = live.cue;
  live.fired.add(it.id);
  switch (it.type) {
    case 'audio':
      if (live.repeat && isCarry(layerOf(it)) && layerPlaying(it.layer).some(p => p.item.id === it.id)) break;   // повторение: същата музика продължава
      startLayerItem(it, n); break;
    case 'fade': stopLayer(it.layer, it.fade ?? 3); break;
    case 'line': live.activeLine = it; updateDuck(); sendPrompter(); ppStage(it); break;
    case 'pp': if (layerOn(layerOf(it))) { if (!loopStays(it)) { ppCommand(it); if (PP_STATE.includes(it.action)) wallSound(it); } } else logLive(tx('Hidden layer – not sent: ') + ppLabel(it)); if (itemDur(it) > 0) videoRuns(n, itemDur(it)); break;
  }
  renderLive(); renderTimeline(); renderCueList();
  checkAuto(n);
}
/* Видео в ProPresenter с известна дължина или картина с време („Стои на екрана N сек“): стъпката не е свършила, докато тече */
function videoRuns(n, sec) {
  live.videoUntil = Math.max(live.videoUntil || 0, performance.now() + sec * 1000);
  live.timers.push(setTimeout(() => checkAuto(n), sec * 1000 + 30));
}
function onPlaybackEnded(pb) {
  if (pb.kind === 'backup') sendPrompter();
  if (live.stoppedAt != null) return;              // при СТОП нищо не продължава само
  if (pb.cue !== live.cue || !(pb.kind === 'backup' || (pb.kind === 'audio' && !pb.loop))) return;
  checkAuto(live.cue);
}
/* ---- В края на стъпката ---- */
const END_KINDS = ['wait', 'next', 'goto', 'loop'];
const endsItself = i => (i.type === 'audio' && !i.loop) || (i.type === 'pp' && itemDur(i) > 0);
const manualEnd = c => !!c && typeof c.endAt === 'number' && isFinite(c.endAt);   // ръчен край: маркерът „край“ е влачен (сек от началото на стъпката)
const hasEnd = c => !!c && (manualEnd(c) || c.items.some(endsItself));          // има ли нещо, което свършва само (или ръчен край)
const END_MIN = 0.5;                                                            // ръчният край – поне 0,5 сек („отначало“ не се върти на място)
/* Краят по блоковете: всичко е тръгнало и е свършило каквото свършва само (глас, песен, видео, картина с време).
   unknown – има звук или видео с неизвестна дължина (маркерът е с „?“). */
function autoEnd(c) {
  let t = 0, unknown = false;
  for (const i of c.items) {
    if (i.type === 'action') continue;
    const s = i.start || 0, d = itemDur(i);
    if (i.type === 'audio' && !i.loop && !d) unknown = true;
    if (i.type === 'pp' && i.action === 'media' && i.mediaType === 'video' && !ppLoops(i) && !(d > 0)) unknown = true;
    t = Math.max(t, endsItself(i) && d ? s + d : s);
  }
  return { t, unknown };
}
/* Маркерът „край“: моментът, в който стъпката прави избраното „В края на стъпката“ (по блоковете + изчакването или ръчно) */
function endMarkAt(c) {
  if (manualEnd(c)) return c.endAt;
  return autoEnd(c).t + (c.end && c.end !== 'wait' && hasEnd(c) ? Math.max(0, +c.endDelay || 0) : 0);
}
/* Колко трае стъпката: до ръчния край, ако продължава сама; иначе по блоковете */
const stepLen = c => manualEnd(c) && c.end && c.end !== 'wait' ? c.endAt : cueLength(c);
const cueSpan = c => Math.max(cueLength(c), manualEnd(c) ? c.endAt : 0);       // мащаб за лентата в СЕГА
/* Ръчен край (t, сек) или пак по блоковете (null). Влачен край на стъпка, която чака GO → тя става „сама към следващата“. */
function setCueEnd(cue, t) {
  const toNext = t != null && (!cue.end || cue.end === 'wait');
  const k = show.cues.indexOf(cue) + 1, v = vidStart(k);       // следващата почва от секунда на видеото оттук – мести се заедно с края
  edit(() => {
    if (t == null) delete cue.endAt; else { cue.endAt = Math.max(END_MIN, Math.round(t * 100) / 100); if (toNext) cue.end = 'next'; }
    if (v && v.from === k - 1 && cue.end === 'next') show.cues[k].vidAt = Math.max(0, Math.round((stepLen(cue) - v.it.start) * 100) / 100);
  });
  const n = live.cue;
  if (n >= 0 && show.cues[n] === cue && live.stoppedAt == null && !live.pausedAt) {     // стъпката върви – новият край важи веднага
    const left = manualEnd(cue) ? cue.endAt - cueElapsed() : 0;
    live.timers.push(setTimeout(() => checkAuto(n), Math.max(0, left) * 1000 + 10));
  }
  if (toNext) toast(tx('The end is at ') + fmt(cue.endAt) + tx(' – then by itself to the next one. Change it in Properties.'), false);
}
/* Стъпката е изиграна: всичко е пуснато и не звучи глас, песен, запис и не върви видео.
   Музиката (в цикъл) и картината не се броят – те остават до следващата стъпка. */
function stepEnded(n) {
  const cue = show.cues[n];
  if (manualEnd(cue)) return live.cue === n && cueElapsed() >= cue.endAt - 0.01;     // ръчен край – само времето (по-рано: спира гласовете; по-късно: тишина)
  if (!cue || cue.items.some(i => i.type !== 'action' && !live.fired.has(i.id))) return false;   // действията не задържат края
  if ([...playing].some(p => p.cue === n && !p.stopping && (p.kind === 'backup' || (p.kind === 'audio' && !p.loop)))) return false;
  return !((live.videoUntil || 0) > performance.now() + 5);
}
function cueDone() {
  if (live.cue < 0 || live.stoppedAt != null) return false;
  return stepEnded(live.cue);
}
/* Към коя стъпка отива сама след стъпка n (null = чака GO) */
function endTargetIdx(n) {
  const c = show.cues[n]; if (!c) return null;
  switch (c.end) {
    case 'next': return n + 1 < show.cues.length ? n + 1 : null;
    case 'goto': { const k = show.cues.findIndex(x => x.id === c.endTarget); return k >= 0 ? k : null; }
    case 'loop': {
      const times = Math.max(0, Math.round(+c.endTimes || 0));
      const done = live.repCue === c.id ? live.repCount : 1;
      if (!times || done < times) return n;
      return n + 1 < show.cues.length ? n + 1 : null;
    }
  }
  return null;
}
/* Кратък текст: какво прави стъпката в края (за списъка, СЕГА и Свойства) */
function endText(n) {
  const c = show.cues[n]; if (!c || !c.end || c.end === 'wait') return '';
  const k = c.end === 'goto' ? show.cues.findIndex(x => x.id === c.endTarget) : -1;
  return c.end === 'next' ? tx('by itself to the next one')
    : c.end === 'goto' ? (k >= 0 ? tx('by itself to cue ') + (k + 1) : tx('to cue … (not chosen)'))
    : tx('from the start again') + (+c.endTimes > 0 ? ' (' + Math.round(+c.endTimes) + tx(' times in all)') : tx(' until GO'));
}
/* Накъде отива сама стъпка n в края: ръчно избраната СЛЕДВА (ако има), иначе по настройката */
function autoTargetIdx(n) {
  if (manualNext()) { const s = standbyIdx(); return s < show.cues.length ? s : null; }
  return endTargetIdx(n);
}
/* Свършва ли стъпката сама (не „чака GO“ и има нещо, което свършва само) */
const cueAutoEnds = n => { const c = show.cues[n]; return !!c && !!c.end && c.end !== 'wait' && hasEnd(c); };
function checkAuto(n) {
  const cue = show.cues[n];
  if (!cue || live.cue !== n || live.stoppedAt != null || live.pausedAt || live.autoAt || live.holdAuto) return;
  if (!cueAutoEnds(n)) return;
  if (!stepEnded(n)) return;
  scheduleAuto(n);
}
function scheduleAuto(n, left) {                 // left – след пауза: остатъкът от отброяването
  clearTimeout(live.autoT);
  if (autoTargetIdx(n) == null) return;
  const d = left != null ? left : manualEnd(show.cues[n]) ? 0 : Math.max(0, +show.cues[n].endDelay || 0);   // ръчният край вече е мястото
  live.autoAt = performance.now() + d * 1000; live.autoTo = autoTargetIdx(n);
  live.autoT = setTimeout(() => {
    live.autoAt = 0;
    if (live.cue !== n || live.stoppedAt != null) return;
    const man = manualNext(), to = autoTargetIdx(n);     // накъде – в момента на тръгване (ръчният избор може да е сменен по време на отброяването)
    if (to == null) { renderLive(); return; }
    go(to, 0, { auto: true, repeat: to === n && !man });
  }, d * 1000);
  renderLive();
}
function preloadCue(n) {
  const c = show.cues[n]; if (!c) return;
  for (const it of c.items) for (const f of [it.file, it.backup, itemFile(it)]) if (f) AUDIO.preload(f);
}
/* Следващата реплика за суфльора: остатъкът от текущата стъпка, после от СЛЕДВА нататък (↑ ↓ я сменят) */
function nextLine() {
  const cue = show.cues[live.cue];
  if (cue && live.stoppedAt == null) {
    const rest = sortItems(cue.items).filter(i => i.type === 'line' && layerOn(layerOf(i)) && !live.fired.has(i.id) && i.id !== live.activeLine?.id);
    if (rest.length) return rest[0];
  }
  for (let k = standbyIdx(); k < show.cues.length; k++) {
    const l = sortItems(show.cues[k].items).find(i => i.type === 'line' && layerOn(layerOf(i)));
    if (l) return l;
  }
  return null;
}

