'use strict';
/* =====================================================================
   propresenter.js – връзка с ProPresenter през нашия сървър (/pp/… → 127.0.0.1:43567):
   команди (картина/видео, слайд, изчистване), сценично съобщение, проверка на връзката,
   и избирачите на картини/слайдове в панела „Свойства“.
   ===================================================================== */

/* Ниско ниво: заявка към ProPresenter (или към собствения екран – own-wall.js; it – блокът, за който е). В тестов режим – подменя се от тестовете. */
async function pp(path, opts, it) {
  if (ownOut()) return ownApi(path, opts, it);                 // картините са в прозорец на пулта
  if (TEST && !window.__ppMock) throw new Error(tx('ProPresenter is off in test mode'));
  if (TEST) return window.__ppMock(path, opts);
  const r = await fetch('/pp/' + path, opts);
  const t = await r.text();
  if (!r.ok) { let m = t; try { m = JSON.parse(t).error || t; } catch {} throw new Error(m || ('HTTP ' + r.status)); }
  try { return JSON.parse(t); } catch { return t; }
}
let ppQueue = Promise.resolve();
const ppSerial = fn => (ppQueue = ppQueue.then(fn, fn));     // командите отиват една след друга
function ppCommand(it) { return ppSerial(() => ppCommandNow(it)); }
function ppPaths(it) {
  const paths = [];
  switch (it.action) {
    case 'media': if (it.playlist && it.target) paths.push(`v1/media/playlist/${it.playlist}/${it.target}/trigger`); break;
    case 'slide': if (it.pres) paths.push(`v1/presentation/${it.pres}/${it.index || 0}/trigger`); break;
    case 'next': paths.push('v1/trigger/next'); break;
    case 'prev': paths.push('v1/trigger/previous'); break;
    case 'clearMedia': paths.push('v1/clear/layer/media'); break;
    case 'clearSlide': paths.push('v1/clear/layer/slide'); break;
    case 'clearAll': for (const l of ['slide', 'media', 'props', 'messages', 'announcements']) paths.push('v1/clear/layer/' + l); break;
  }
  return paths;
}
async function ppCommandNow(it) {
  if (!show.settings.pp.enabled) { logLive((ownOut() ? tx('The pictures are off – skipped: ') : tx('ProPresenter is off – skipped: ')) + ppLabel(it)); return; }
  const paths = ppPaths(it);
  if (!paths.length) { toast(tx('Screen: nothing chosen to show'), true); return; }
  try {
    for (const p of paths) await pp(p, undefined, it);
    if (PP_STATE.includes(it.action)) { wallShown = { key: wallKey(it), epoch: ppEpoch, it: it.action === 'media' ? it : null, layer: it.action === 'media' ? it.layer : '', t0: performance.now(), vid: it.action === 'media' && it.mediaType === 'video' && !ppLoops(it) ? it : null }; loopWatch(it); }     // стената го прие
    setPP(true); logLive(tx('Screen: ') + ppLabel(it));
  }
  catch (e) { if (!e.file) setPP(false); toast((ownOut() ? tx('Screen: ') : ppApp + ': ') + e.message, true); }      // e.file – виновен е файлът, прозорецът е наред
}
/* ---------- видео от избрана секунда ----------
   ProPresenter не може да пусне видео от средата: пуска се, чака се да тръгне и се мести (PUT …/time, секунди). Докато тръгне, минава и част от секундата –
   затова sec() се пита чак при местенето. sec() → null: операторът вече е другаде – не се пипа. */
const VID_WAIT = 2500, VID_POLL = 100;
const vidSame = (it, a) => !!a && (a.uuid === it.target || (!!it.targetName && String(a.name || '').startsWith(it.targetName)));
const vidIs = (it, a) => !!a && a.is_playing && vidSame(it, a);
const wallPos = it => wallHas(it) ? ((wallShown.heldAt || performance.now()) - wallShown.t0) / 1000 : NaN;     // на коя секунда е видеото, пуснато от пулта
function ppVideoAt(it, sec) {
  return ppSerial(async () => {
    if (sec() == null) return;
    let a = wallHas(it) ? await ppPlaying() : null;
    const held = wallHas(it) && !!wallShown.heldAt && vidSame(it, a);      // спряно от СТОП / ПАУЗА – стои на кадъра си: мести се и тръгва
    if (!held && !vidIs(it, a)) {
      await ppCommandNow(it);
      if (!wallHas(it)) return;                               // стената не го прие – грешката вече е казана
      for (let w = 0; w < VID_WAIT && sec() != null && !vidIs(it, a = await ppPlaying()); w += VID_POLL) await new Promise(r => setTimeout(r, VID_POLL));
    }
    if (sec() == null) return;
    if (!held && !vidIs(it, a)) { toast(tx('The video cannot jump to that second – it plays from the start.'), true); return; }
    try {
      const t = Math.round(sec() * 100) / 100;
      await pp('v1/transport/presentation/time', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(t) });
      if (held) { await pp('v1/transport/presentation/play'); delete wallShown.heldAt; }
      if (wallShown) wallShown.t0 = performance.now() - t * 1000;
      logLive(tx('The video is at ') + fmt(t));
    } catch (e) { toast(tx('The video did not jump to the second: ') + e.message, true); }
  });
}
/* ---------- СТОП и ПАУЗА за видео, което върви веднъж ----------
   То е част от стъпката (и звукът му излиза от ProPresenter), затова спира и тръгва с нея. Видеата в цикъл и картините си остават.
   vidHeld – какво иска операторът сега; командите минават по ред след пуснатите вече (СТОП веднага след GO). */
let vidHeld = false;
function vidHold() {
  vidHeld = true;
  if (!show.settings.pp.enabled) return;
  return ppSerial(async () => {
    const it = vidHeld && wallShown && !wallShown.heldAt && wallShown.vid; if (!it) return;
    let a = await ppPlaying();
    for (let w = 0; w < VID_WAIT && vidHeld && !vidIs(it, a) && performance.now() - wallShown.t0 < VID_WAIT; w += VID_POLL) {      // току-що пуснато – още тръгва
      await new Promise(r => setTimeout(r, VID_POLL)); a = await ppPlaying();
    }
    if (!vidHeld || (a && !vidIs(it, a))) return;             // свършило е или върви друго
    try { await pp('v1/transport/presentation/pause'); wallShown.heldAt = performance.now(); logLive(tx('The video on the wall is stopped')); }
    catch (e) { toast(tx('The video on the wall did not stop: ') + e.message, true); }
  });
}
function vidResume() {
  vidHeld = false;
  if (!show.settings.pp.enabled) return;
  return ppSerial(async () => {
    if (vidHeld || !wallShown || !wallShown.heldAt) return;
    try { await pp('v1/transport/presentation/play'); wallShown.t0 += performance.now() - wallShown.heldAt; delete wallShown.heldAt; }
    catch (e) { toast(tx('The video on the wall did not resume: ') + e.message, true); }
  });
}
/* ---------- черна стена в началото ----------
   Върне ли се сценката в началото (СТОП до „към началото“, Home), картината или спряното видео, показани от пулта, се махат – стената е черна до GO.
   Друго не се пипа: нищо от пулта ли няма, или върви видео, пуснато от някого в ProPresenter – остава. */
function wallBlack() {
  if (!show.settings.pp.enabled) return;
  return ppSerial(async () => {
    const it = live.cue < 0 && wallShown && wallShown.it; if (!it) return;       // GO вече е натиснат пак → стената е негова
    const a = it.mediaType === 'video' ? await ppPlaying() : null;
    if (a && a.uuid && !vidSame(it, a)) { logLive(tx('Another video is on the wall – it stays')); return; }
    return ppCommandNow({ type: 'pp', action: 'clearMedia' });
  });
}
/* ---------- видео, което се повтаря ----------
   Цикъла го прави ProPresenter: на самия файл – Inspector → Playback Behavior → Loop. API-то не може нито да го включи, нито да го прочете.
   Затова пултът проверява два пъти (само четене): върви ли видеото малко след пускането и върви ли още, след като файлът е свършил.
   Спряло е → не е на Loop: казва го и, докато сценката върви, го пуска пак. Ако ProPresenter изобщо не показва, че то върви, пултът не прави нищо.
   loopSeen: target → true (повтаря се) / false (спира в края) – помни се до презареждане. */
const loopSeen = {}, LOOP_FIRST = 1.5, LOOP_LATE = 1.2;      // секунди: първата проверка; закъснение след края (дължината е в цели секунди)
let loopTok = 0;
async function ppPlaying() {                                  // { is_playing… } – какво върви в ProPresenter; null – не се знае
  try { const r = await pp('v1/transport/presentation/current'); return r && typeof r.is_playing === 'boolean' ? r : null; } catch { return null; }
}
function loopWatch(it) {
  const tok = ++loopTok;                                      // нова картина на стената – старото следене спира
  if (!ppLoops(it) || ownOut()) return;                       // собственият екран го повтаря сам
  const on = () => tok === loopTok && show.settings.pp.enabled;
  setTimeout(async () => {
    const a = on() && await ppPlaying();
    const len = a && a.is_playing ? +it.len || +a.duration || 0 : 0;
    if (!len || !on()) return;
    setTimeout(async () => {
      const b = on() && await ppPlaying();
      if (!b || !on() || (b.is_playing && b.uuid !== a.uuid)) return;       // неизвестно / пуснато е друго от ProPresenter
      const was = loopSeen[it.target];
      loopSeen[it.target] = b.is_playing;
      if (!b.is_playing) {
        if (was !== false) toast(tx('“') + it.targetName + tx('” stopped – it is not set to Loop in ProPresenter') + (isRunning() ? tx('. Playing it again.') : '.'), true);
        if (isRunning()) ppCommand(it);
      }
      if (was !== b.is_playing) { renderInspector(); renderLive(); }
    }, Math.max(0.5, len - LOOP_FIRST + LOOP_LATE) * 1000);
  }, LOOP_FIRST * 1000);
}
const loopBad = () => ownOut() ? [] : [...new Map(show.cues.flatMap(c => c.items).filter(i => ppLoops(i) && layerOn(layerOf(i)) && loopSeen[i.target] === false).map(i => [i.target, i])).values()];
function loopHelp() {
  const bad = loopBad();
  openModal(tx('Looping video'), h('div', null,
    h('p', null, tx('Looping is switched on for the file itself in ProPresenter – once for each video:')),
    h('ol', null, h('li', null, tx('Find the video in the media playlist.')), h('li', null, tx('Right-click it → '), h('b', null, 'Inspector'), '.'),
      h('li', null, h('b', null, 'Playback Behavior'), ' → ', h('b', null, 'Loop'), '.')),
    h('p', null, tx('For new videos: ProPresenter → Settings → Import → Video → Loop. Then they arrive ready.')),
    bad.length ? h('div', { class: 'note warn' }, tx('They stop at the end: ') + bad.map(i => tx('“') + i.targetName + tx('”')).join(', ')) : null,
    hintLine(tx('While the play is running, the console restarts a stopped video by itself – with a short gap.'))));
}
/* ---------- суфльорът на сцената (Stage 75"): всяка реплика пуска своя слайд от „Презентация с реплики“ ----------
   Слайдът се намира по ТЕКСТА, не по номер: репликите по реда в сценката ↔ първия неизползван слайд, който съдържа текста
   (първо такъв, който започва с името). Слайдове се пращат САМО докато текущият Look е „Look за сценката“ (в него Slide е
   изключен за стената) – иначе текстът би излязъл на стената. Без слайд → резервата Stage Message (ако е включена). */
const normTxt = s => (s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
function slideMap(slides) {
  const used = new Set(), map = {}, texts = slides.map(normTxt);
  for (const c of show.cues) for (const l of sortItems(c.items).filter(i => i.type === 'line')) {
    const t = normTxt(l.text), who = normTxt(l.who);
    if (!t) continue;
    const fits = i => !used.has(i) && texts[i].includes(t);
    let k = who ? texts.findIndex((s, i) => fits(i) && s.startsWith(who)) : -1;
    if (k < 0) k = texts.findIndex((s, i) => fits(i));
    if (k >= 0) { used.add(k); map[l.id] = k; }
  }
  return map;
}
async function ppSlides() {                    // текстовете на слайдовете по ред (през всички групи) – индексът е за …/trigger
  const r = await ppGet('v1/presentation/' + show.settings.pp.pres);
  return ((r && r.presentation && r.presentation.groups) || []).flatMap(g => (g.slides || []).map(s => s.text || ''));
}
let lookWarned = false;
async function ppLookOk(quiet) {
  const p = show.settings.pp;
  if (!p.look) return false;
  const cur = await pp('v1/look/current'), name = cur && cur.id ? cur.id.name : '';
  const ok = !!name && name === p.lookName;
  if (ok) lookWarned = false;
  else if (!quiet && !lookWarned) { lookWarned = true; toast(tx('Prompter on stage: the Look is “') + (name || '?') + tx('”, not “') + p.lookName + tx('” – slides are not sent, so that they do not appear on the wall.'), true); }
  return ok;
}
async function ppSlide(line) {                 // true – слайдът е пуснат/изчистен; false – не (поема резервата)
  const p = show.settings.pp;
  if (!(await ppLookOk(!line))) return false;
  if (!line) { await pp('v1/clear/layer/slide'); return true; }
  const k = slideMap(await ppSlides())[line.id];
  if (k == null) { logLive(tx('Prompter on stage: no slide for “') + (line.text || '').slice(0, 40) + tx('”')); return false; }
  await pp('v1/presentation/' + p.pres + '/' + k + '/trigger');
  return true;
}
function ppStage(line) {
  const p = show.settings.pp;
  if (line && !layerOn(layerOf(line))) line = null;            // скрит текстов слой
  if (!p.enabled || ownOut() || (!p.stage && !p.pres)) return;
  return ppSerial(async () => {
    let done = false;
    if (p.pres) { try { done = await ppSlide(line); } catch (e) { toast(tx('Prompter on stage: ') + e.message, true); } }
    if (!p.stage) return;
    try {
      if (!line || done) await pp('v1/stage/message', { method: 'DELETE' });
      else await pp('v1/stage/message', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify((line.who ? line.who.toUpperCase() + ': ' : '') + (line.text || '')) });
    } catch (e) { toast(tx('Stage message: ') + e.message, true); }
  });
}
/* ---------- екраните за сценката и „както беше“ ----------
   При първото GO (и „Продължи от стъпка N“) пултът включва Look за сценката и слага изгледа за сценката на сценичния екран (Stage 75").
   Преди това помни какво е било (scenka.was – на компютъра, не в сценария: преживява затваряне на пулта). Когато сценката се върне в
   началото, връща само това, което САМ е сменил и още стои така; сменено междувременно на ръка не се пипа.
   was = { look: { uuid, name, set }, layout: { screen, uuid, name, set } }, set – какво е сложил пултът. */
const LOOK_WAS = 'was', wasKey = () => 'scenka.was' + (TEST ? '.test' : '');
function readWas() { try { return JSON.parse(localStorage.getItem(wasKey()) || '{}') || {}; } catch { return {}; } }
function saveWas(k, v) {
  const w = readWas();
  if (v) w[k] = v; else delete w[k];
  try { if (w.look || w.layout) localStorage.setItem(wasKey(), JSON.stringify(w)); else localStorage.removeItem(wasKey()); } catch {}
}
const ppList = async path => { const r = await pp(path); return Array.isArray(r) ? r : []; };
const curLook = async () => ((await pp('v1/look/current')) || {}).id || {};                 // uuid-ът на текущия е друг, не от списъка – сравнява се по име
const curLayout = async screen => ((await ppList('v1/stage/layout_map')).find(x => x.screen && x.screen.uuid === screen) || {}).layout || {};
const setLayout = (screen, layout) => pp('v1/stage/screen/' + screen + '/layout/' + layout);
async function lookRemember(p) {
  const cur = await curLook();
  if (!cur.name || cur.name === p.lookName) return;                       // вече е за сценката – важи запомненото отпреди (ако има)
  const x = (await ppList('v1/looks')).find(l => l.id && l.id.name === cur.name);
  saveWas('look', x ? { uuid: x.id.uuid, name: x.id.name, set: p.lookName } : null);
}
async function lookBack() {
  const w = readWas().look; if (!w) return;
  if ((await curLook()).name === w.set) { await pp('v1/look/' + w.uuid + '/trigger'); logLive(tx('ProPresenter: the Look is again “') + w.name + tx('”')); }
  saveWas('look', null);
}
/* Look за сценката – при първото GO; Look в края (избран или „както беше“) – когато сценката се върне в началото */
function ppLook(which) {
  const p = show.settings.pp, end = which === 'end', id = end ? p.lookEnd : p.look, name = end ? p.lookEndName : p.lookName;
  if (!p.enabled || ownOut() || !id) return;
  if (!end) { lookWarned = false; delete ppCache['v1/presentation/' + p.pres]; }   // свежи слайдове за тази сценка
  return ppSerial(async () => {
    try {
      if (end && id === LOOK_WAS) return await lookBack();
      if (!end && p.lookEnd === LOOK_WAS) await lookRemember(p).catch(() => {});     // не се прочете – сценката пак тръгва
      await pp('v1/look/' + id + '/trigger'); logLive(tx('ProPresenter: Look “') + name + tx('”'));
    } catch (e) { toast(tx('Look “') + name + tx('”: ') + e.message, true); }
  });
}
/* Изгледът на сценичния екран. Отделна опашка – картината на стената не го чака. */
let layoutQueue = Promise.resolve();
function ppLayout(which) {
  const p = show.settings.pp, screen = p.stageScreen, layout = p.stageLayout;
  if (!p.enabled || ownOut()) return;
  return (layoutQueue = layoutQueue.then(async () => {
    try {
      if (which === 'end') {
        const w = readWas().layout; if (!w) return;
        if ((await curLayout(w.screen)).uuid === w.set) { await setLayout(w.screen, w.uuid); logLive(tx('ProPresenter: the layout is again “') + w.name + tx('”')); }
        return saveWas('layout', null);
      }
      if (!screen || !layout) return;
      const cur = await curLayout(screen);
      if (cur.uuid === layout) return;                                    // вече е за сценката
      saveWas('layout', cur.uuid ? { screen, uuid: cur.uuid, name: cur.name, set: layout } : null);
      await setLayout(screen, layout); logLive('ProPresenter: ' + p.stageScreenName + tx(' – layout “') + p.stageLayoutName + tx('”'));
    } catch (e) { toast((p.stageScreenName || tx('Stage screen')) + tx(' – the layout: ') + e.message, true); }
  }));
}
/* Пултът е бил затворен, без сценката да се върне в началото → екраните още са за нея. „Преди началото“ го казва и дава „Върни“. */
let wasLeft = { at: 0, txt: '' };
async function ppWasCheck() {
  wasLeft.at = Date.now();
  await null; await Promise.all([ppQueue, layoutQueue]);                  // rewindShow чертае преди да прати връщането – чака се и то
  const w = readWas(), left = [];
  try {
    if (w.look && show.settings.pp.lookEnd === LOOK_WAS && (await curLook()).name === w.look.set) left.push('Look');
    if (w.layout && (await curLayout(w.layout.screen)).uuid === w.layout.set) left.push(tx('the stage layout'));
  } catch { return; }
  const txt = left.length ? left.join(tx(' and ')) + (left.length > 1 ? tx(' were left on') : tx(' was left on')) + tx(' for the play') : '';
  if (txt === wasLeft.txt) return;
  wasLeft.txt = txt;
  if (live.cue < 0) renderLive();
}
function ppWasRow() {                          // като ppPromptRow
  const w = readWas();
  if (!show.settings.pp.enabled || ownOut() || (!w.look && !w.layout)) { wasLeft = { at: 0, txt: '' }; return null; }
  if (Date.now() - wasLeft.at > 5000) ppWasCheck();
  return wasLeft.txt ? ['warn', wasLeft.txt, tx('Restore'), ppBack] : null;
}
async function ppBack() {                      // първо репликата, после Look – иначе текстът би излязъл на стената
  ppStage(null); await Promise.all([ppLook('end'), ppLayout('end')]);
  wasLeft.at = 0; if (live.cue < 0) renderLive();
}
/* Проверка за „Преди началото“ и Настройки: има ли я презентацията, колко реплики имат слайд, има ли го Look-а */
let ppPromptInfo = null, ppPromptBusy = false;
const promptKey = () => { const p = show.settings.pp; return [p.pres, p.look, p.stageScreen, p.stageLayout].join('|'); };
async function ppPromptCheck() {
  const p = show.settings.pp;
  if (!p.enabled || !p.pres || ppPromptBusy) return ppPromptInfo;
  ppPromptBusy = true;
  const info = { at: Date.now(), key: promptKey() };
  try {
    delete ppCache['v1/presentation/' + p.pres];
    const slides = await ppSlides(), map = slideMap(slides);
    const lines = show.cues.flatMap((c, i) => c.items.filter(it => it.type === 'line' && normTxt(it.text)).map(it => ({ it, i })));
    Object.assign(info, { slides: slides.length, lines: lines.length, missing: lines.filter(x => map[x.it.id] == null).map(x => cueNum(x.i)) });
    if (p.look) info.look = ((await pp('v1/looks')) || []).some(x => x.id && x.id.uuid === p.look);
    if (p.stageScreen && p.stageLayout) info.layout = (await ppList('v1/stage/layouts')).some(x => x.id && x.id.uuid === p.stageLayout) && !!(await curLayout(p.stageScreen)).uuid;
  } catch (e) { info.error = e.message; }
  ppPromptBusy = false; ppPromptInfo = info;
  if (live.cue < 0) renderLive();
  return info;
}
function ppPromptRow() {                       // [състояние, текст, бутон, действие] или null
  const p = show.settings.pp;
  if (!p.enabled || ownOut()) return null;
  if (!p.pres) return p.stage ? ['info', tx('the line – as a stage message (Stage Message)'), null, null] : null;
  const I = ppPromptInfo;
  if (!I || I.key !== promptKey() || Date.now() - I.at > 15000) ppPromptCheck();
  if (!I || I.key !== promptKey()) return ['warn', tx('checking…'), null, null];
  if (I.error) return ['bad', tx('“') + p.presName + tx('” – ') + I.error, tx('Settings'), () => openSettings('project')];
  if (!p.look) return ['warn', tx('choose “Look for the play” – without it the slides are not sent'), tx('Settings'), () => openSettings('project')];
  if (I.look === false) return ['bad', tx('Look “') + p.lookName + tx('” is not in ProPresenter'), tx('Settings'), () => openSettings('project')];
  if (I.layout === false) return ['bad', p.stageScreenName + tx(' with layout “') + p.stageLayoutName + tx('” is not in ProPresenter'), tx('Settings'), () => openSettings('project')];
  if (I.missing.length) return ['warn', I.missing.length + tx(' of ') + I.lines + tx(' lines have no slide: cue ') + [...new Set(I.missing)].join(', '), tx('Check'), ppPromptCheck];
  return ['ok', tx('all ') + I.lines + tx(' lines have a slide · on GO – Look “') + p.lookName + tx('”') + (I.layout ? ', ' + p.stageScreenName + tx(' – “') + p.stageLayoutName + tx('”') : ''), null, null];
}
/* Настройки: избор на презентацията и Look-овете (списъците идват от ProPresenter) */
async function ppPromptFields(box) {
  const p = show.settings.pp;
  box.append(h('div', { class: 'dim' }, tx('Loading from ProPresenter…')));
  const pres = [], looks = [], screens = [], layouts = [];
  try {
    for (const l of (await pp('v1/libraries')) || []) for (const it of ((await pp('v1/library/' + l.uuid)) || {}).items || []) pres.push({ uuid: it.uuid, name: it.name, lib: l.name });
    for (const x of (await pp('v1/looks')) || []) looks.push({ uuid: x.id.uuid, name: x.id.name });
    for (const x of await ppList('v1/stage/screens')) screens.push({ uuid: x.uuid, name: x.name });
    for (const x of await ppList('v1/stage/layouts')) layouts.push({ uuid: x.id.uuid, name: x.id.name });
    for (const x of layouts) { const same = layouts.filter(y => y.name === x.name); if (same.length > 1) x.lib = '№ ' + (same.indexOf(x) + 1); }     // еднакви имена
  } catch (e) {
    box.innerHTML = '';
    box.append(hintLine(tx('No connection to ProPresenter') + (p.presName ? tx(' – chosen: “') + p.presName + tx('”') + (p.lookName ? tx(', Look “') + p.lookName + tx('”') : '') + (p.stageLayoutName ? ', ' + p.stageScreenName + tx(' – “') + p.stageLayoutName + tx('”') : '') : '') + '.'));
    return;
  }
  box.innerHTML = '';
  const pick = (list, key, nameKey, none) => {
    const s = h('select', { 'data-k': key }, h('option', { value: '' }, none), ...list.map(x => h('option', { value: x.uuid }, x.lib ? x.name + ' · ' + x.lib : x.name)));
    if (p[key] && !list.some(x => x.uuid === p[key])) s.append(h('option', { value: p[key] }, (p[nameKey] || '?') + tx(' (missing)')));
    s.value = p[key] || '';
    s.addEventListener('change', () => { const x = list.find(x => x.uuid === s.value); p[key] = s.value; p[nameKey] = x ? x.name : ''; ppPromptInfo = null; scheduleSave(); renderLive(); });
    return s;
  };
  box.append(F(tx('Presentation with the lines'), pick(pres, 'pres', 'presName', tx('— no slides')), tx('Each line shows its own slide on stage – found by its text')),
    F(tx('Look for the play'), pick(looks, 'look', 'lookName', '—'), tx('Switched on at the first GO; slides are sent only while it is on')),
    F(tx('Look at the end'), pick([{ uuid: LOOK_WAS, name: tx('as it was') }, ...looks], 'lookEnd', 'lookEndName', tx('— do not change')), tx('When the play goes back to the start. “As it was” – the one used before the first GO')),
    F(tx('Stage screen'), pick(screens, 'stageScreen', 'stageScreenName', tx('— do not change','look')), tx('The screen with the play’s text (Stage 75")')),
    F(tx('Layout for the play'), pick(layouts, 'stageLayout', 'stageLayoutName', tx('— do not change')), tx('Set at the first GO; back at the start, the earlier one returns')));
}
function setPP(ok) {
  const ch = ppOnline !== ok, back = ppOnline === false && ok === true;
  if (ch && ok === false) ppEpoch++;
  ppOnline = ok; renderTop(); if (ch && live.cue < 0) renderLive(); renderAlarm();
  if (back) wallResync();
}
/* Стената се върна (ProPresenter отговаря пак след прекъсване) → пултът сам показва картината, която трябва да е там.
   ppEpoch расте при всяко прекъсване; wallShown – последната картина/изчистване, което стената прие (и в коя „епоха“). */
let ppEpoch = 0, wallShown = null;
const wallKey = it => it.id || it.action;
const wallHas = it => !!(wallShown && wallShown.epoch === ppEpoch && wallShown.key === wallKey(it));     // вече е там – стената го е приела
/* Какво трябва да е на стената в стъпка n: последният изигран блок „картина / видео / изчисти“ там (done), иначе от предишните стъпки
   (слой, който не продължава или „се изчиства при GO“ по пътя, вече е изчистен). Скритите слоеве не се броят.
   null – до тук стената не е ползвана: не я пипаме. */
function wallAt(n, done = i => live.fired.has(i.id)) {
  const own = wallItems(show.cues[n]).filter(done);
  if (own.length) return own[own.length - 1];
  const stops = new Set(show.cues[n]?.stopLayers || []);
  for (let k = n - 1; k >= 0; k--) {
    const l = wallItems(show.cues[k]);
    if (!l.length) { (show.cues[k].stopLayers || []).forEach(id => stops.add(id)); continue; }
    const e = l[l.length - 1];
    return e.action === 'media' && (!isCarry(layerOf(e)) || stops.has(e.layer)) ? { type: 'pp', action: 'clearMedia' } : e;
  }
  return null;
}
/* Оченцето на екранен слой, докато сценката е започнала: скрит – на негово място идва това, което показва друг слой (или нищо);
   показан – неговата картина, ако трябва да е там. Решава се на опашката – след командите, които вече пътуват. */
function wallSync(L, on) {
  if (!show.settings.pp.enabled || live.cue < 0) return;
  return ppSerial(() => {
    if (!on && !(wallShown && wallShown.layer === L.id)) return;      // на стената не е негово
    const it = wallAt(live.cue) || (on ? null : { type: 'pp', action: 'clearMedia' });
    if (!it || wallHas(it)) return;
    if (isRunning() && !live.pausedAt) wallSound(it);          // видеото почва отначало – и звукът му
    return ppCommandNow(it);
  });
}
function wallResync() {
  if (!show || !show.settings.pp.enabled || live.cue < 0) return;
  ppStage(live.activeLine);
  const it = wallAt(live.cue);
  if (!it || wallHas(it)) return;   // нищо за показване / току-що прието
  const v = isRunning() && vidStart(live.cue);
  if (v && v.it === it) { ppVideoAt(it, () => live.stoppedAt == null && show.cues[live.cue]?.vidOn ? vidWant(live.cue) : null); if (live.pausedAt) vidHold(); return; }     // знае се на коя секунда трябва да е
  if (it.mediaType === 'video' && !ppLoops(it)) { logLive(tx('The wall is back – the video is not started from the beginning')); return; }
  toast(tx('The wall is back – ') + (it.action === 'media' ? tx('showing again “') + ppLabel(it) + tx('”') : tx('clearing it, as it should be')), false);
  ppCommand(it);
}
/* Кой отговаря на адреса: ProPresenter или друга програма със същото API (Screens) – името ѝ се пише там, където се гледа дали има връзка */
let ppApp = 'ProPresenter';
const ppShort = () => ppApp === 'ProPresenter' ? 'ProPres' : ppApp.split(' - ').pop();
function ppWho(v) { ppApp = v && v.name && v.host_description && !/^ProPresenter/i.test(v.host_description) ? v.name : 'ProPresenter'; }
async function ppPoll() {
  if (ownOut()) return ownPoll();
  if (TEST) return;
  try { ppWho(await pp('version')); setPP(true); } catch { setPP(false); }
}

/* ---------- избирачи в панела „Свойства“ ---------- */
const ppCache = {};
async function ppGet(path) { if (!ppCache[path]) ppCache[path] = pp(path).catch(e => { delete ppCache[path]; throw e; }); return ppCache[path]; }
function flattenPlaylists(arr, prefix = '') {
  const out = [];
  for (const p of arr || []) {
    const name = prefix + p.id.name;
    if (p.field_type === 'group' || p.type === 'group') out.push(...flattenPlaylists(p.children, name + ' / '));
    else out.push({ uuid: p.id.uuid, name });
  }
  return out;
}
/* „Звук“ в Свойства на видео: от ProPresenter (без плъзгач – той не дава силата му) или от пулта (отделен файл, извлечен от видеото) */
function vidSndSec(it) {
  if (ownOut()) return ownSndSec(it);
  const on = sndPult(it), s = h('select', { 'data-k': 'snd-src', onchange: () => setVidSnd(it, s.value) }, h('option', { value: 'pp' }, tx('from ProPresenter')), h('option', { value: 'pult' }, tx('from the console')), h('option', { value: 'none' }, tx('no sound')));
  s.value = on ? 'pult' : sndNone(it) ? 'none' : 'pp';
  const sec = SEC(tx('Video sound'), F(tx('Plays','video'), s, tx('From the console – with a fader and mute, like the other sounds.\nRemembered for this video in this cue.')));
  if (!on) {
    const has = vidHasSnd(it.targetName);
    if (has === false) return SEC(tx('Video sound'), hintLine(tx('This video has no sound – nothing to switch off.')));
    if (sndNone(it)) { sec.append(h('div', { class: 'note' }, tx('Turn its sound off in ProPresenter, once – the console cannot. It applies to this video in every cue. '), h('button', { class: 'sm', 'data-k': 'snd-help', onclick: vidSndHelp }, tx('How?')))); return sec; }
    sec.append(h('div', { class: 'note' }, (has ? tx('This video has sound and it is heard from ProPresenter. ') : tx('If the video has sound, it is heard from ProPresenter. ')) + tx('Don’t want it, or want a fader? '), h('button', { class: 'sm', 'data-k': 'snd-help', onclick: vidSndHelp }, tx('How?'))));
    return sec;
  }
  sec.append(F(tx('File'), fileSelect(it, 'snd', VID_SND_DIR), tx('Extracted from the video – in “Аудио/Видеа” of the project')), F(tx('Level'), levelRow(it), tx('The level is for this sound in this cue')));
  if (!it.snd) sec.append(h('button', { class: 'sm', onclick: () => pullVidSnd(it) }, tx('Extract from the video')));
  sec.append(h('div', { class: 'note' }, tx('Turn this video’s sound off in ProPresenter – otherwise it is heard twice: right-click → Inspector → Audio.')));
  return sec;
}
/* Собственият екран е без звук: или го пуска пултът, или го няма */
function ownSndSec(it) {
  const on = sndPult(it), s = h('select', { 'data-k': 'snd-src', onchange: () => setVidSnd(it, s.value) }, h('option', { value: 'none' }, tx('no sound')), h('option', { value: 'pult' }, tx('from the console')));
  s.value = on ? 'pult' : 'none';
  if (!on && vidHasSnd(it.targetName) === false) return SEC(tx('Video sound'), hintLine(tx('This video has no sound – nothing to switch off.')));
  const sec = SEC(tx('Video sound'), F(tx('Plays','video'), s, tx('From the console – with a fader and mute, like the other sounds.\nRemembered for this video in this cue.')));
  if (on) sec.append(F(tx('File'), fileSelect(it, 'snd', VID_SND_DIR), tx('Extracted from the video – in “Аудио/Видеа” of the project')), F(tx('Level'), levelRow(it), tx('The level is for this sound in this cue')));
  if (on && !it.snd) sec.append(h('button', { class: 'sm', onclick: () => pullVidSnd(it) }, tx('Extract from the video')));
  return sec;
}
/* Има ли звук във видеото (сървърът гледа файла): true / false; null – не се знае (още пита, няма файл или старият сървър не може). Пита се веднъж. */
const vidSnd = {};
function vidHasSnd(name) {
  if (!name || (TEST && !window.__srvMock && !(name in vidSnd))) return null;
  if (!(name in vidSnd)) {
    vidSnd[name] = null;
    const f = ownOut() ? ownFile({ targetName: name }) : null;
    srv(f ? withP('/api/video-sound?name=' + encodeURIComponent(name) + '&file=' + encodeURIComponent(f.path)) : '/api/video-sound?name=' + encodeURIComponent(name), null, 'GET').then(r => { if (typeof r.sound !== 'boolean') return; vidSnd[name] = r.sound; renderInspector(); renderLive(); }).catch(() => {});
  }
  return vidSnd[name];
}
/* Видеата със звук в сценката (без скритите слоеве) – за „Преди началото“ */
const vidWithSnd = () => [...new Map(show.cues.flatMap(c => c.items).filter(i => i.type === 'pp' && i.action === 'media' && i.mediaType === 'video' && layerOn(layerOf(i)) && (sndPult(i) || (sndNone(i) && !ownOut()) || vidHasSnd(i.targetName))).map(i => [i.target, i])).values()];
/* Звучи от ProPresenter: видео със звук, което не е „от пулта“ или „без звук“ – ред без плъзгач в „Звучи сега“ */
const vidLoud = it => isVid(it) && !sndPult(it) && !sndNone(it) && layerOn(layerOf(it)) && vidHasSnd(it.targetName) === true;
function vidSndHelp() {
  openModal(tx('The video’s sound'), h('div', null,
    h('p', null, tx('The video plays from ProPresenter and its sound is heard from there. The console cannot turn it off or down – this is done once for each video:')),
    h('ol', null, h('li', null, tx('In ProPresenter: right-click the video → '), h('b', null, 'Inspector'), '.'), h('li', null, tx('Section '), h('b', null, 'Audio'), tx(' → turn the sound down or off.'))),
    h('p', null, h('b', null, tx('You don’t want the sound: ')), tx('choose “no sound” – “Before the start” will remind you that it must be off there.')),
    h('p', null, h('b', null, tx('You want a fader and mute: ')), tx('choose “from the console” in “Video sound” and also turn the sound off in ProPresenter – otherwise it is heard twice.')),
    hintLine(tx('Try the video once before the play – the console cannot see whether its sound is off there.'))));
}
const VID_SND_DIR = 'Видеа';
/* Избрано е видео със звук – казва го веднага (файлът се гледа за миг) */
function vidSndTell(it) {
  const id = it.id, target = it.target, name = it.targetName; if (it.mediaType !== 'video' || !name) return;
  const say = () => { const x = findItem(id); if (ownOut()) { if (vidSnd[name] === true && x && x.target === target && !sndPult(x)) toast(tx('“') + name + tx('” has sound. To hear it, choose “from the console” in “Video sound” in Properties.'), false); return; } if (vidSnd[name] === true && x && x.target === target && vidLoud(x)) toast(tx('“') + name + tx('” has sound – heard from ProPresenter. See “Video sound” in Properties.'), false); };
  if (vidHasSnd(name) != null) say(); else setTimeout(say, 1500);
}
function setVidSnd(it, how) {
  const on = how === 'pult';
  edit(() => {
    if (!on && !ownOut()) { const S = show.settings.pp, rest = (S.silent || []).filter(t => t !== it.target); S.silent = how === 'none' ? [...rest, it.target] : rest; }
    if (on) { if (it.sndOf !== it.target) delete it.snd; it.sndOn = true; it.sndOf = it.target; } else delete it.sndOn;
  });
  if (on && !it.snd) return pullVidSnd(it);
  if (on && !ownOut()) toast(tx('Turn off the sound of “') + (it.targetName || tx('the video')) + tx('” in ProPresenter – otherwise it is heard twice.'), false);
}
/* Сървърът намира видеото в папката на ProPresenter и прави от звука му файл в „Аудио/Видеа“ (видеото само се чете) */
async function pullVidSnd(it) {
  const id = it.id, target = it.target;
  toast(tx('Extracting the sound of “') + (it.targetName || tx('the video')) + tx('”…'), false);
  try {
    const f = ownOut() && ownFile(it), j = await srv(withP('/api/video-sound'), { name: it.targetName || '', ...(f ? { file: f.path } : {}) });
    await loadMedia();
    const x = findItem(id); if (!x || x.target !== target || !x.sndOn) return;
    edit(() => { x.snd = j.path; }); toast(ownOut() ? tx('The video’s sound comes from the console.') : tx('The video’s sound now comes from the console. Turn it off in ProPresenter.'), false);
  } catch (e) {
    const x = findItem(id); if (x && !x.snd) edit(() => { delete x.sndOn; });
    toast(serverInfo && serverInfo.old || /404/.test(e.message) ? tx('The server is old – open the console again from its icon and retry.') : (ownOut() ? tx('No sound: ') : tx('The sound stays in ProPresenter: ')) + e.message, true);
  }
}
function renderPPInspector(box, it) {
  const act = h('select', null, Object.entries(PP_ACTIONS).map(([k, v]) => h('option', { value: k, disabled: ownOut() && !OWN_ACTIONS.includes(k) }, k === 'media' && ownOut() ? tx('Picture / video') : v)));
  act.value = it.action || 'media';
  const video = it.action === 'media' && it.mediaType === 'video';
  const sec = SEC(video ? tx('Video') : tx('Picture'));
  if (!show.settings.pp.enabled) sec.append(h('div', { class: 'note warn' }, tx('The wall is off – commands are skipped.')));
  sec.append(F(tx('Action'), bind(act, it, 'action', 'text', () => renderInspector())));
  box.append(sec);
  const pick = h('div', { class: 'media-pick' }); sec.append(pick);
  if (it.action === 'media') ownOut() ? ownPicker(pick, it) : mediaPicker(pick, it);
  if (ownOut() && !OWN_ACTIONS.includes(it.action)) sec.append(h('div', { class: 'note warn' }, tx('Only with ProPresenter – the console’s own window skips it.')));
  else if (it.action === 'slide') slidePicker(pick, it);
  if (video) {
    const lp = h('input', { type: 'checkbox', 'data-k': 'loop', checked: ppLoops(it) });
    lp.addEventListener('change', () => edit(() => setLoop(it, lp.checked)));
    sec.append(h('label', { class: 'chk' }, lp, tx('Loops','video')),
      hintLine(ppLoops(it) ? tx('Like a picture – carries through the cues until something replaces it.') : tx('Once – the cue waits for it to finish.')));
    if (ppLoops(it) && loopSeen[it.target] === false) sec.append(h('div', { class: 'note warn' }, tx('Stops at the end – not set to Loop in ProPresenter. '), h('button', { class: 'sm', onclick: loopHelp }, tx('How?'))));
  }
  if (it.action === 'media') sec.append(video && !ppLoops(it)
    ? F(tx('Length'), secs(it, 'duration', 0, 1), ownOut() ? tx('How long the video is') : tx('The video plays from ProPresenter.'))
    : h('div', null, F(tx('Stays on screen','time'), secs(it, 'duration', 0, 1), tx('With a time, the cue “finishes” when it runs out – like a video that plays once.')), hintLine(tx('0 = until something replaces it.'))));
  if (video) box.append(vidSndSec(it));
  if (it.action === 'media' || it.action === 'slide') sec.append(F(tx('Description'), bind(h('input', { type: 'text', value: it.hint || '', placeholder: tx('e.g. House in Nazareth') }), it, 'hint'), tx('For you – shown while no picture is chosen')));
}
async function ppMediaLists() { return flattenPlaylists(await ppGet('v1/media/playlists')); }
async function ppMediaItems(uuid) {
  const items = [];
  for (let start = 0; start < 2000; start += 100) {      // ProPresenter връща по 100 наведнъж
    const part = ((await ppGet('v1/media/playlist/' + uuid + (start ? '?start=' + start : ''))) || {}).items || [];
    if (start && part[0] && part[0].id.uuid === items[0].id.uuid) break;      // Screens дава целия списък всеки път
    items.push(...part);
    if (part.length !== 100) break;
  }
  return items;
}
const mediaOpt = m => (m.type === 'video' ? '▶ ' : '▭ ') + (m.label || m.id.name) + (m.duration ? '  (' + fmtClock(m.duration) + ')' : '');
async function mediaPicker(box, it) {
  box.append(h('div', { class: 'dim' }, tx('Loading from ProPresenter…')));
  try {
    const pls = await ppMediaLists();
    box.innerHTML = '';
    const ps = h('select', null, h('option', { value: '' }, tx('— media playlist —')), pls.map(p => h('option', { value: p.uuid }, p.name)));
    ps.value = it.playlist || '';
    ps.addEventListener('change', () => edit(() => { it.playlist = ps.value; it.playlistName = pls.find(p => p.uuid === ps.value)?.name || ''; it.target = ''; it.targetName = ''; }));
    box.append(F(tx('Playlist'), ps));
    if (!it.playlist) return;
    const items = await ppMediaItems(it.playlist);
    const is = h('select', { size: Math.min(10, items.length + 1), 'data-k': 'target' }, items.map(m => h('option', { value: m.id.uuid }, mediaOpt(m))));
    is.value = it.target || '';
    is.addEventListener('change', () => {
      const m = items.find(x => x.id.uuid === is.value);
      edit(() => setMedia(it, m)); vidSndTell(it);
    });
    box.append(FS(tx('Picture or video'), is), h('div', { class: 'btns' }, h('button', { class: 'sm' + (it.target ? '' : ' primary'), title: tx('A picture or video from anywhere on the computer'), onclick: () => ppNewMedia(it) }, tx('New file…')), h('button', { class: 'sm', title: tx('The same picture in every cue → another picture or video'), onclick: openReplace }, tx('Replace everywhere…'))));
  } catch (e) { box.innerHTML = ''; box.append(h('div', { class: 'note warn' }, tx('No connection to ProPresenter: ') + e.message), it.targetName ? h('div', { class: 'note' }, tx('Saved: ') + (it.playlistName || '') + ' → ' + it.targetName) : null); }
}
/* Нов файл за стената: ProPresenter не приема файлове по мрежата, затова се пуска в плейлиста му на ръка. Прозорецът гледа плейлиста
   (само четене) и предлага новото за блока. Пултът не копира файла. */
async function ppNewMedia(it) {
  const list = it.playlist, path = 'v1/media/playlist/' + list, found = h('div', { class: 'btns', 'data-k': 'new-media' }), wait = h('div', { class: 'note' }, tx('Reading the playlist…'));
  const read = () => { Object.keys(ppCache).filter(k => k.startsWith(path)).forEach(k => delete ppCache[k]); return ppMediaItems(list); };
  let open = true, had;
  openModal(tx('New picture or video'), h('div', { class: 'ask' },
    h('p', null, tx('The wall takes its files from ProPresenter, so the file goes there:')),
    h('ol', null, h('li', null, tx('In ProPresenter open the media playlist “') + (it.playlistName || '') + tx('”.')), h('li', null, tx('Drag the file from Finder into the playlist.')), h('li', null, tx('Come back here – the new file will appear below.'))),
    h('div', { class: 'note' }, tx('The console makes no copy. Do not move the file later – ProPresenter may use it from its place.')), wait, found));
  modalGone = () => { open = false; };
  while (open) {
    try {
      const items = await read(); had ||= new Set(items.map(m => m.id.uuid));
      const fresh = items.filter(m => !had.has(m.id.uuid));
      wait.textContent = fresh.length ? tx('Arrived in the playlist:') : tx('Waiting for the new file…'); wait.classList.remove('warn');
      if (found.childElementCount !== fresh.length) { found.innerHTML = ''; found.append(...fresh.map(m => h('button', { class: 'primary', onclick: () => { closeModal(); edit(() => setMedia(it, m)); renderAll(); vidSndTell(it); } }, tx('Use “') + m.id.name + tx('”')))); }
    } catch (e) { wait.textContent = tx('No connection to ProPresenter: ') + e.message; wait.classList.add('warn'); }
    await new Promise(r => setTimeout(r, 1500));
  }
}
async function slidePicker(box, it) {
  box.append(h('div', { class: 'dim' }, tx('Loading from ProPresenter…')));
  try {
    const pls = flattenPlaylists(await ppGet('v1/playlists'));
    box.innerHTML = '';
    const ps = h('select', null, h('option', { value: '' }, tx('— playlist —')), pls.map(p => h('option', { value: p.uuid }, p.name)));
    ps.value = it.playlist || '';
    ps.addEventListener('change', () => edit(() => { it.playlist = ps.value; it.pres = ''; it.presName = ''; it.index = 0; }));
    box.append(F(tx('Playlist'), ps));
    if (!it.playlist) return;
    const pl = await ppGet('v1/playlist/' + it.playlist);
    const pres = (pl.items || []).filter(x => x.type === 'presentation');
    const prs = h('select', null, h('option', { value: '' }, tx('— presentation —')), pres.map(p => h('option', { value: p.presentation_info.presentation_uuid }, p.id.name)));
    prs.value = it.pres || '';
    prs.addEventListener('change', () => edit(() => { it.pres = prs.value; it.presName = pres.find(p => p.presentation_info.presentation_uuid === prs.value)?.id.name || ''; it.index = 0; }));
    box.append(F(tx('Presentation (song / text)'), prs));
    if (!it.pres) return;
    const pr = (await ppGet('v1/presentation/' + it.pres)).presentation;
    const slides = []; for (const g of pr.groups || []) for (const s of g.slides || []) slides.push({ g: g.name, t: (s.text || s.label || '').replace(/\s+/g, ' ').trim() });
    const ss = h('select', { size: Math.min(10, slides.length) }, slides.map((s, i) => h('option', { value: i }, (i + 1) + '. ' + (s.g ? '[' + s.g + '] ' : '') + (s.t || tx('(empty)')).slice(0, 60))));
    ss.value = String(it.index || 0);
    ss.addEventListener('change', () => edit(() => { it.index = +ss.value; }));
    box.append(F(tx('Slide'), ss));
  } catch (e) { box.innerHTML = ''; box.append(h('div', { class: 'note warn' }, tx('No connection to ProPresenter: ') + e.message), it.presName ? h('div', { class: 'note' }, tx('Saved: ') + it.presName + tx(', slide ') + ((it.index || 0) + 1)) : null); }
}
