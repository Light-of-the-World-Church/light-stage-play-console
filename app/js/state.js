'use strict';
/* =====================================================================
   state.js – данните: сценарият (show), файловете, избора, режима,
   записване, отмяна (⌘Z), изчисления върху сценария.
   ===================================================================== */

let show = null;
let media = [];                 // [{path,size,mtime}] – аудио файловете в media/
const durations = {};           // path -> секунди
const probed = {};              // path -> mtime
let sel = { cue: 0, item: null, layer: null };   // показаната стъпка; item = избран елемент; layer = избран слой (Свойства на слоя)
const undoStack = [], redoStack = [];
let zoomManual = false, pps = 20;   // мащаб на тайм-лайна (пиксела в секунда)

/* Живо състояние на представлението */
const live = {
  cue: -1,            // коя стъпка е пусната последно (-1 = не е започнало)
  t0: 0,              // кога е тръгнала стъпката (performance.now)
  showT0: 0,          // кога е тръгнала сценката
  stoppedAt: null,    // кога е натиснат СТОП (времето „замръзва“)
  stopLevel: 0,       // 0 спряно · 1 върнато в началото на стъпката · 2 в началото на сценката
  atEnd: false,       // пусната е последната стъпка – GO няма какво да пусне
  sbId: null,         // СЛЕДВА (по id). Докато сценката върви, кликът само показва стъпка – СЛЕДВА се мени с ↑ ↓ или „Направи я СЛЕДВА“
  engineSb: null,     // СЛЕДВА, както я е сложил двигателят (за да се види дали операторът я е сменил)
  cued: null,         // { id, t } – мястото, избрано в тайм-лайна на пауза или спряно: интервал пуска оттам (transport.js → cueAt)
  pausedAt: 0,        // пауза (интервал): кога е натисната; 0 = няма пауза
  pausedPbs: [],      // кои файлове са спрени на пауза
  timers: [], autoT: null,
  fired: new Set(),   // кои елементи от текущата стъпка вече са изпълнени
  activeLine: null,   // репликата, която се казва в момента
  backupUsed: new Set(),
};
const nowOrStop = () => live.stoppedAt ?? (live.pausedAt || performance.now());   // при СТОП и пауза часовникът замръзва
const cueElapsed = () => (nowOrStop() - live.t0) / 1000;
let ppOnline = null;

/* ---------- режим: Шоу (заключено) / Редакция ---------- */
const MODE_KEY = TEST ? 'scenka-mode-test' : 'scenka-mode';
let mode = localStorage.getItem(MODE_KEY) === 'show' ? 'show' : 'edit';
const editing = () => mode === 'edit';
function setMode(m) {
  mode = m === 'show' ? 'show' : 'edit';
  localStorage.setItem(MODE_KEY, mode);
  if (mode === 'show') { sel.item = null; closeCtx(); }
  if (typeof applySplit === 'function') { applySplit(); applySides(); }
  renderAll();
  requestAnimationFrame(() => renderTimeline());
  scrOpenChanged();
}

/* ------------------------------------------------------------------ load / save */
/* ---------- настройките на програмата (този компютър и залата) – за всички проекти ----------
   Пазят се в ~/Documents/Пулт за сценки/Настройки на програмата.json (сървърът: /api/prefs), не в проекта.
   В проекта (show.settings) – само неговите: приглушаване, преливане, сила на слоевете, стена и суфльор на сцената. */
const PREFS_DEFAULT = () => ({ sinkName: '', master: 1, lang: LANG, colors: '', pp: { host: '127.0.0.1', port: 43567 } });
const PREFS_KEYS = ['sinkName', 'master', 'follow', 'music', 'voice'];   // стари ключове в проекта (вече на програмата или неползвани)
let prefs = PREFS_DEFAULT();
let prefsOk = true;           // false – сървърът е стар (без /api/prefs): докато не се пусне пак, те остават в проекта
async function loadPrefs() {
  try {
    const r = await fetch('/api/prefs');
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    prefs = Object.assign(PREFS_DEFAULT(), j); prefs.pp = Object.assign(PREFS_DEFAULT().pp, j.pp || {});
    prefsOk = true;
  } catch { prefsOk = false; }
  applyColors();
}
/* Цветовете за „върви / GO“ и СТОП: '' – зелено и червено (като в театъра); 'air' – обърнати, като на видеомиксер (червено = в ефир).
   Кой цвят какво значи и кое НЕ се обръща – в началото на style.css. */
const COLORS = { '': tx('GO green · STOP red'), air: tx('GO red · STOP green') };
const airColors = () => prefs.colors === 'air';
function applyColors() { document.documentElement.dataset.colors = airColors() ? 'air' : ''; }
let prefsTimer = null;
function savePrefs(now = false) {
  clearTimeout(prefsTimer);
  if (!prefsOk) {             // стар сървър – по старому, в проекта
    Object.assign(show.settings, { sinkName: prefs.sinkName, master: prefs.master }); Object.assign(show.settings.pp, prefs.pp);
    if (now) return save();
    scheduleSave(); return Promise.resolve();
  }
  if (TEST && !SAVE.test) return Promise.resolve();
  const run = async () => {
    try { const r = await SAVE.put('/api/prefs', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(prefs) }); if (!r.ok) throw 0; }
    catch { toast(tx('The program settings are NOT saved – the server is not answering'), true); }
  };
  if (now) return run();
  prefsTimer = setTimeout(run, 400);
  return Promise.resolve();
}
let showRev = '';   // версията на сценария, която този прозорец е заредил/записал (за защита от презаписване)
async function load() {
  await loadPrefs();
  const r = await fetch(withP('/api/show'));
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || tx('error ') + r.status);
  PROJECT = decodeURIComponent(r.headers.get('X-Project') || '') || PROJECT;
  showRev = r.headers.get('X-Rev') || '';
  show = await r.json();
  normalize();
  document.title = pageTitle(PROJECT || show.title);
  const st = $('#startTitle'); if (st) st.textContent = PROJECT || show.title;
  await loadMedia();
  if (ownOut()) await loadScreenFiles();
  renderAll();
  if (ctx) { applyLevels(); applyOutput(); }      // „Започни“, натиснато преди настройките да са дошли: изходът и „Общо“ пак
}
function normalize() {
  const d = { duck: 0.35, crossfade: 3 };                 // само на проекта; изходът, Общо и адресът – в prefs
  const oldAuto = !!(show.settings && show.settings.autoAdvance);   // стария общ ключ „авто →“ (до 19.12.2026)
  show.title ||= PROJECT || tx('Play');
  show.settings = Object.assign(d, show.settings || {});
  show.settings.pp = Object.assign({ enabled: false, out: '', stage: false, pres: '', presName: '', look: '', lookName: '', lookEnd: '', lookEndName: '', stageScreen: '', stageScreenName: '', stageLayout: '', stageLayoutName: '' }, show.settings.pp || {});
  show.cues ||= [];
  if (!show.levels || typeof show.levels !== 'object' || Array.isArray(show.levels)) show.levels = {};
  const levels = show.levels;
  // песента беше през плъзгача „Гласове“, а сега е в слоя „Музика“: силата на файла ѝ се вдига с разликата,
  // за да звучи както преди (само за файлове, ползвани единствено като такава песен)
  const st0 = show.settings, songGain = typeof st0.voice === 'number' && typeof st0.music === 'number' && st0.music > 0 ? st0.voice / st0.music : 1;
  const songFiles = new Set(), otherFiles = new Set();
  if (songGain !== 1) for (const c of show.cues) for (const it of c.items || []) {
    const f = it.file || it.backup;
    if (f) (it.type === 'song' && it.stopMusic !== false ? songFiles : otherFiles).add(f);
  }
  normalizeLayers();
  for (const c of show.cues) {
    c.id ||= uid(); c.items ||= []; c.name ||= tx('Cue');
    // „музиката спира при GO“ беше общо поле (c.music = 'stop') – вече е за всеки слой, който продължава
    if (!Array.isArray(c.stopLayers)) c.stopLayers = [];
    if (c.music === 'stop') { const L = layerFor('audio', true); if (!c.stopLayers.includes(L.id)) c.stopLayers.push(L.id); }
    delete c.music;
    c.stopLayers = c.stopLayers.filter(id => layerById(id));
    if ('vidAt' in c) c.vidAt = Math.max(0, +c.vidAt || 0);     // секундата на видеото, от която почва стъпката (само ако vidOn)
    for (const it of c.items) {
      it.id ||= uid(); it.start = +it.start || 0;
      migrateItem(it);
      // силата беше на елемента (it.vol) до 19.12.2026 – вече е на файла (show.levels)
      const f = itemFile(it);
      if (typeof it.vol === 'number' && it.vol !== 1 && f && !(f in levels)) levels[f] = it.vol;
      delete it.vol;
      if ('lvl' in it && !(typeof it.lvl === 'number' && isFinite(it.lvl))) delete it.lvl; else if ('lvl' in it) it.lvl = Math.min(dbToVol(DB_MAX), Math.max(0, it.lvl));
      if (it.mute !== true) delete it.mute;
    }
    // в края на стъпката: старото autoNext важеше само при включен общ ключ
    if (!END_KINDS.includes(c.end)) c.end = c.autoNext && oldAuto ? 'next' : 'wait';
    if (c.endDelay == null && c.autoDelay != null) c.endDelay = +c.autoDelay || 0;
    if ('endAt' in c && !(typeof c.endAt === 'number' && isFinite(c.endAt) && c.endAt >= 0)) delete c.endAt;   // ръчен край (маркерът „край“)
    // действия: до 20.12.2026 бяха по време (start) – вече стоят след реплика/запис (after)
    const acts = c.items.filter(i => i.type === 'action');
    if (acts.length) {
      const rows = scriptRows(c), old = acts.filter(a => typeof a.after !== 'string').sort((x, y) => x.start - y.start);
      for (const a of old) { const p = rows.filter(r => r.start < a.start); a.after = p.length ? p[p.length - 1].id : ''; }
      if (old.length) c.items = c.items.filter(i => i.type !== 'action').concat([...acts].sort((x, y) => (old.includes(x) && old.includes(y) ? x.start - y.start : 0)));
      for (const a of acts) { delete a.start; delete a.dur; }
    }
    delete c.autoNext; delete c.autoDelay;
  }
  for (const f of songFiles) if (!otherFiles.has(f)) levels[f] = Math.min(dbToVol(DB_MAX), (levels[f] ?? 1) * songGain);
  delete show.settings.autoAdvance;
  const st = show.settings;
  if (!prefsOk) {             // стар сървър: настройките на програмата още са в проекта – взимат се оттам и остават там
    prefs = PREFS_DEFAULT();
    if (typeof st.sinkName === 'string') prefs.sinkName = st.sinkName;
    if (typeof st.master === 'number') prefs.master = st.master;
    if (st.pp.host) prefs.pp.host = st.pp.host;
    if (st.pp.port) prefs.pp.port = st.pp.port;
    return;
  }
  for (const k of PREFS_KEYS) delete st[k];                // вече са на програмата (сървърът ги пренесе веднъж)
  delete st.pp.host; delete st.pp.port;
}
/* ------------------------------------------------------------------ слоеве
   show.layers = [{ id, kind: audio|screen|text|action, name, color, carry (продължава в следващите стъпки),
                    duck (аудио: приглушава се под глас/реплика), ducks (аудио: приглушава другите),
                    spare (екран: резервно копие на картините, нарочно скрит – „Замени картини“) }]
   Управление на живо (без ⌘Z): силата на аудио слой – show.settings.layerVol[id] (1 = 100%);
   изключен слой – show.settings.layerOff[id] = true (аудио – заглушен, екран – скрит от стената, текст – от суфльора). */
const DEFAULT_LAYERS = () => [
  { id: 'L-music', kind: 'audio', name: tx('Music'), color: '#7b96b8', carry: true, duck: true, ducks: false },
  { id: 'L-voice', kind: 'audio', name: tx('Voices'), color: '#9d8cc0', carry: false, duck: false, ducks: true },
  { id: 'L-screen', kind: 'screen', name: tx('Screen'), color: '#74a89b', carry: true },
  { id: 'L-text', kind: 'text', name: tx('Text'), color: '#bba476', carry: false },
];
const layerById = id => (show && show.layers.find(l => l.id === id)) || null;
const layerOf = it => (it && layerById(it.layer)) || null;
const layersOf = kind => show.layers.filter(l => l.kind === kind);
const isCarry = l => !!(l && l.carry);
const carryAudio = () => show.layers.filter(l => l.kind === 'audio' && l.carry);
const primaryMusic = () => carryAudio()[0] || null;       // релсата в списъка със стъпки
const fitsLayer = (it, l) => !!l && LAYER_KINDS[l.kind].types.includes(it.type);
const kindFor = it => it.type === 'action' ? 'action' : it.type === 'line' ? 'text' : it.type === 'pp' ? 'screen' : 'audio';
const layerColor = l => (l && l.color) || '#8b93a0';
const layerVol = l => { const v = show.settings.layerVol[l.id]; return typeof v === 'number' ? v : 1; };
const layerOn = l => !l || !show.settings.layerOff[l.id];                      // включен ли е слоят (оченцето / звукът)
const ppLoops = it => it.type === 'pp' && it.action === 'media' && it.mediaType === 'video' && it.loop === true;   // видео, което се повтаря – държи се като картина
/* Какво сменя стената: картина / видео / „изчисти“ във включен слой. Скритият слой не стига до нея. */
const isWall = i => i.type === 'pp' && PP_STATE.includes(i.action) && layerOn(layerOf(i));
const wallItems = c => sortItems((c && c.items) || []).filter(isWall);
function itemGlyph(it) {
  const l = layerOf(it);
  if (it.type === 'audio') return isCarry(l) ? '♪' : '❝';
  if (it.type === 'pp') return it.action === 'media' && it.mediaType === 'video' ? '▶' : '▭';
  return (TYPES[it.type] || {}).glyph || '?';
}
const layerGlyph = l => l.kind === 'audio' ? (l.carry ? '♪' : '❝') : LAYER_KINDS[l.kind].glyph;
function nextColor() {
  const used = new Set(show.layers.map(l => l.color));
  return LAYER_COLORS.find(c => !used.has(c)) || LAYER_COLORS[show.layers.length % LAYER_COLORS.length];
}
function uniqueLayerName(base) {
  const names = new Set(show.layers.map(l => l.name));
  if (!names.has(base)) return base;
  for (let k = 2; ; k++) if (!names.has(base + ' ' + k)) return base + ' ' + k;
}
/* Нов слой (не го добавя). Аудио, който продължава, се приглушава под гласовете; еднократният ги приглушава. */
function makeLayer(kind, opts = {}) {
  const carry = opts.carry ?? kind === 'screen';
  const kc = LAYER_KINDS[kind].color, kcFree = kc && !show.layers.some(x => x.color === kc);   // действия – свой цвят (коралов)
  const l = { id: uid(), kind, name: opts.name || uniqueLayerName(LAYER_KINDS[kind].name), color: opts.color || (kcFree ? kc : nextColor()), carry };
  if (kind === 'audio') Object.assign(l, { duck: opts.duck ?? carry, ducks: opts.ducks ?? !carry });
  return l;
}
/* Първият слой от вида (и с това „продължава“, ако е дадено); ако няма – прави го */
function layerFor(kind, carry) {
  let l = show.layers.find(x => x.kind === kind && (carry == null || x.carry === carry)) || show.layers.find(x => x.kind === kind);
  if (!l) { l = makeLayer(kind, carry == null ? {} : { carry }); show.layers.push(l); }
  return l;
}
/* До 22.12.2026 „Видео“ беше отделен слой. Стената показва едно нещо наведнъж → картините и видеата са в един слой „Екран“:
   блоковете от видео слоя минават в първия екранен (със същото „продължава“), празният изчезва; няма ли такъв – самият той става „Екран“. */
function mergeVideoLayers() {
  for (const V of show.layers.filter(l => l.kind === 'video')) {
    const mine = show.cues.flatMap(c => (c.items || []).filter(i => i.layer === V.id)), screens = show.layers.filter(l => l.kind === 'screen');
    const S = mine.length ? screens.find(l => !!l.carry === !!V.carry) : screens[0];
    if (!S) { V.kind = 'screen'; continue; }
    for (const it of mine) it.layer = S.id;
    for (const c of show.cues) if (Array.isArray(c.stopLayers)) c.stopLayers = [...new Set(c.stopLayers.map(id => id === V.id ? S.id : id))];
    show.layers = show.layers.filter(l => l !== V);
  }
}
function normalizeLayers() {
  if (!Array.isArray(show.layers) || !show.layers.length) show.layers = DEFAULT_LAYERS();
  const seen = new Set();
  show.layers = show.layers.filter(l => l && typeof l === 'object');
  mergeVideoLayers();
  for (const l of show.layers) {
    if (!l.id || seen.has(l.id)) l.id = uid(); seen.add(l.id);
    if (!LAYER_KINDS[l.kind]) l.kind = 'audio';
    l.name = String(l.name || LAYER_KINDS[l.kind].name);
    l.color ||= nextColor();
    l.carry = !!l.carry;
    if (l.kind === 'audio') { l.duck = !!l.duck; l.ducks = !!l.ducks; } else { delete l.duck; delete l.ducks; }
    if (l.kind !== 'screen' || !l.spare) delete l.spare;
  }
  const st = show.settings;
  if (!st.layerVol || typeof st.layerVol !== 'object' || Array.isArray(st.layerVol)) st.layerVol = {};
  // старите общи плъзгачи „Музика“ и „Гласове“ (до 20.12.2026) → силата на слоевете
  if (typeof st.music === 'number') { const L = layerFor('audio', true); if (!(L.id in st.layerVol)) st.layerVol[L.id] = st.music; }
  if (typeof st.voice === 'number') { const L = layerFor('audio', false); if (!(L.id in st.layerVol)) st.layerVol[L.id] = st.voice; }
  delete st.music; delete st.voice;
  for (const k of Object.keys(st.layerVol)) if (!layerById(k)) delete st.layerVol[k];
  if (!st.layerOff || typeof st.layerOff !== 'object' || Array.isArray(st.layerOff)) st.layerOff = {};
  for (const k of Object.keys(st.layerOff)) if (!layerById(k) || !st.layerOff[k]) delete st.layerOff[k];
}
/* Старите типове (до 20.12.2026): music, voice, song → audio в съответния слой; fade, line, pp – само слоя */
function migrateItem(it) {
  if (it.type === 'music') { it.type = 'audio'; it.loop = it.loop !== false; it.layer ||= layerFor('audio', true).id; }
  else if (it.type === 'voice') { it.type = 'audio'; it.loop = false; it.layer ||= layerFor('audio', false).id; }
  else if (it.type === 'song') { it.type = 'audio'; it.loop = false; if (it.fadeIn == null) it.fadeIn = 0; it.layer ||= layerFor('audio', it.stopMusic !== false).id; delete it.stopMusic; }
  if (!TYPES[it.type]) return;
  if (!fitsLayer(it, layerById(it.layer))) it.layer = layerFor(kindFor(it), it.type === 'fade' ? true : undefined).id;
  if (it.type === 'audio' && typeof it.loop !== 'boolean') it.loop = isCarry(layerById(it.layer));
}
async function loadMedia() {
  try { media = await (await fetch(withP('/api/media'))).json(); if (!Array.isArray(media)) media = []; } catch { media = []; }
  await Promise.all(media.map(probe));
}
function probe(m) {
  if (probed[m.path] === m.mtime) return;
  return new Promise(res => {
    const a = new Audio(); a.preload = 'metadata';
    let done = false;
    const fin = () => { if (done) return; done = true; if (isFinite(a.duration)) durations[m.path] = a.duration; probed[m.path] = m.mtime; a.removeAttribute('src'); res(); };
    a.onloadedmetadata = fin; a.onerror = fin; setTimeout(fin, 5000);
    a.src = mediaUrl(m.path);
  });
}
let saveTimer = null;
function scheduleSave() {
  clearTimeout(saveTimer);
  $('#saveState').textContent = tx('saving…');
  if (show) renderReady();
  saveTimer = setTimeout(save, 500);
}
/* Записът върви един по един (иначе вторият носи стара версия и сам си прави „конфликт“).
   Сървърът отказва (409), ако сценарият е променен другаде – тогава питаме какво да правим. */
let saveBusy = null, saveQueued = false;
const SAVE = { put: (url, init) => fetch(url, init) };   // точка за подмяна в тестовете
async function save(force = false) {
  if (TEST && !SAVE.test) { $('#saveState').textContent = tx('TEST – nothing is saved'); return; }
  if (saveBusy) { saveQueued = true; return saveBusy; }
  saveBusy = saveNow(force);
  try { await saveBusy; } finally { saveBusy = null; }
  if (saveQueued) { saveQueued = false; await save(); }
}
async function saveNow(force) {
  const st = $('#saveState');
  try {
    const headers = { 'Content-Type': 'application/json', 'X-Rev': showRev };
    if (force) headers['X-Force'] = '1';
    const r = await SAVE.put(withP('/api/show'), { method: 'PUT', headers, body: JSON.stringify(show) });
    const j = await r.json().catch(() => ({}));
    if (r.status === 409) return saveConflict();
    if (j.ok && j.rev) showRev = j.rev;
    st.textContent = j.ok ? tx('✓ saved ') + j.saved : tx('⚠ NOT SAVED – ') + (j.error || tx('error ') + r.status);
    st.classList.toggle('bad', !j.ok);
  } catch { st.textContent = tx('⚠ NOT SAVED – the server is not answering'); st.classList.add('bad'); }
}
function saveConflict() {
  const st = $('#saveState');
  st.textContent = tx('⚠ NOT SAVED – the script was changed elsewhere'); st.classList.add('bad');
  if (modalOpen() && $('#modalTitle').textContent === CONFLICT_TITLE) return;
  const busy = playing.size > 0;
  openModal(CONFLICT_TITLE, h('div', null,
    h('p', null, tx('The script of “') + (PROJECT || show.title) + tx('” was changed in another window (or by hand) after it was loaded here. '),
      tx('Your last change here '), h('b', null, tx('is not saved')), tx(', so that it does not erase the other one.')),
    h('div', { class: 'note' }, tx('If you are not sure, choose “Load the other version”. Nothing is lost: both versions stay in the backups.')),
    busy ? h('div', { class: 'note warn' }, tx('Something is playing right now. Reloading will stop it – better press STOP first.')) : null,
    h('div', { class: 'btns' },
      h('button', { onclick: () => { location.reload(); } }, tx('Load the other version')),
      h('button', { class: 'ghost', onclick: async () => { closeModal(); await save(true); toast(tx('The version from this window is saved'), false); } }, tx('Save my version over it')))));
}
const CONFLICT_TITLE = tx('The script was changed elsewhere');
function pushUndo(snap) {
  undoStack.push(snap || JSON.stringify(show));
  if (undoStack.length > 150) undoStack.shift();
  redoStack.length = 0;
  renderUndo();
}
/* Управление на живо – НЕ влиза в отмяната (⌘Z не бива да пипа звука или стената):
   нивата, аудио изходът и дали командите към ProPresenter са включени. */
const LIVE_SETTINGS = ['layerVol', 'layerOff'];          // изходът и Общо са на програмата (prefs) – отмяната не ги пипа
/* Всяка промяна по сценария минава оттук: пази за ⌘Z, записва, прерисува */
function edit(fn, opts = {}) {
  pushUndo();
  fn();
  scheduleSave();
  if (opts.render !== false) renderAll();
}
function restoreSnapshot(json) {
  const liveId = show.cues[live.cue]?.id, selId = show.cues[sel.cue]?.id;
  const keep = Object.fromEntries(LIVE_SETTINGS.map(k => [k, show.settings[k]])), ppOn = show.settings.pp.enabled;
  show = JSON.parse(json); normalize();
  Object.assign(show.settings, keep); show.settings.pp.enabled = ppOn;
  syncLevels();
  if (live.activeLine) live.activeLine = findItem(live.activeLine.id) || live.activeLine;   // същата реплика в новите данни
  if (live.cue >= 0) live.cue = show.cues.findIndex(c => c.id === liveId);
  const si = show.cues.findIndex(c => c.id === selId);
  if (si >= 0) sel.cue = si;
  fixSel(); scheduleSave(); renderAll();
}
function undo() {
  if (!editing()) return toast(tx('Undo works in “Edit” mode'), true);
  if (!undoStack.length) return toast(tx('Nothing to undo'), true);
  redoStack.push(JSON.stringify(show)); restoreSnapshot(undoStack.pop()); renderUndo();
}
function redo() {
  if (!editing()) return toast(tx('Redo works in “Edit” mode'), true);
  if (!redoStack.length) return toast(tx('Nothing to redo'), true);
  undoStack.push(JSON.stringify(show)); restoreSnapshot(redoStack.pop()); renderUndo();
}
function renderUndo() {
  const u = $('#btnUndo'), r = $('#btnRedo'); if (!u) return;
  u.disabled = !undoStack.length; r.disabled = !redoStack.length;
  u.title = tx('Undo (⌘Z)') + (undoStack.length ? ' – ' + undoStack.length + tx(' steps back') : '');
  r.title = tx('Redo (⇧⌘Z)') + (redoStack.length ? ' – ' + redoStack.length : '');
}
function fixSel() {
  sel.cue = clamp(sel.cue, 0, Math.max(0, show.cues.length - 1));
  const c = show.cues[sel.cue];
  if (!c || !c.items.some(i => i.id === sel.item)) sel.item = null;
  if (!layerById(sel.layer)) sel.layer = null;
}

/* ------------------------------------------------------------------ помощници върху сценария */
const curCue = () => show.cues[sel.cue];
const findItem = id => { for (const c of show.cues) for (const i of c.items) if (i.id === id) return i; return null; };
const sortItems = items => [...items].sort((a, b) => (a.start || 0) - (b.start || 0));
function itemDur(it) {
  const fd = f => durations[f];
  switch (it.type) {
    case 'audio': {
      let d = fd(it.file); if (it.to > 0) d = d ? Math.min(d, it.to) : it.to;
      return d ? Math.max(0.5, d - (it.from || 0)) : null;
    }
    case 'line': return fd(it.backup) || Math.max(3, (it.text || '').trim().split(/\s+/).length / 2.2);
    case 'action': return 0;                         // действието не е във времето – стои между редовете
    case 'fade': return it.fade ?? 3;
    case 'pp': return it.action === 'media' && +it.duration > 0 ? +it.duration : 0;   // видео веднъж (дължината) или картина / видео в цикъл с време
  }
  return 0;
}
function cueLength(c) {
  let m = 0;
  for (const it of c.items) {
    if (it.type === 'action') continue;
    const d = it.type === 'audio' && it.loop ? Math.min(itemDur(it) || 10, 20) : (itemDur(it) ?? 10);   // в цикъл – до 20 сек
    m = Math.max(m, (it.start || 0) + d);
  }
  return m;
}
function itemTitle(it) {
  switch (it.type) {
    case 'audio': return it.label || (it.file ? baseName(it.file) : (isCarry(layerOf(it)) ? tx('music') : tx('sound')) + tx(' – choose a file'));
    case 'fade': return tx('Stop ') + (layerOf(it) ? tx('“') + layerOf(it).name + tx('”') : tx('the sound')) + ' (' + (it.fade ?? 3) + tx(' s)');
    case 'line': return (it.who || tx('Child')) + ': ' + (it.text || '…');
    case 'action': return (it.text || '').trim().split('\n')[0] || tx('Action…');
    case 'pp': return ppLabel(it);
  }
  return it.type;
}
/* ---------- действия на сцената (от 20.12.2026 не са по време) ----------
   Стоят между редовете на СЕГА: it.after = id на реплика или запис, след който са ('' – в началото).
   С еднакво after – по реда в c.items. Тръгне ли репликата, действието е „сега“ (след запис – когато свърши). */
const isScriptRow = i => i.type === 'line' || (i.type === 'audio' && !isCarry(layerOf(i)));
const scriptRows = c => sortItems(c.items).filter(isScriptRow);
function scriptSeq(c) {
  const rows = scriptRows(c), acts = c.items.filter(i => i.type === 'action'), ids = new Set(rows.map(r => r.id));
  const at = a => ids.has(a.after) ? a.after : '';
  const out = acts.filter(a => at(a) === '');
  for (const r of rows) out.push(r, ...acts.filter(a => at(a) === r.id));
  return out;
}
function applySeq(c, seq) {                              // всяко действие стои след реда преди него
  let after = ''; const acts = [];
  for (const x of seq) if (x.type === 'action') { x.after = after; acts.push(x); } else after = x.id;
  c.items = c.items.filter(i => i.type !== 'action').concat(acts);
}
function moveAction(c, a, d) {                           // ↑ ↓ – едно място в списъка (покрай ред или друго действие)
  const seq = scriptSeq(c), i = seq.indexOf(a), j = i + d;
  if (i < 0 || j < 0 || j >= seq.length) return false;
  seq.splice(i, 1); seq.splice(j, 0, a); applySeq(c, seq); return true;
}
function ppLabel(it) {
  switch (it.action) {
    case 'media': return (it.mediaType === 'video' ? tx('Video: ') : '') + (it.targetName || (it.hint ? it.hint + tx(' – choose') : tx('choose a picture/video'))) + (ppLoops(it) ? ' ↻' : '');
    case 'slide': return (it.presName || tx('choose a slide')) + (it.presName ? tx(' · slide ') + ((it.index ?? 0) + 1) : '');
    default: return PP_ACTIONS[it.action] || 'ProPresenter';
  }
}
/* Нов елемент в слой (layerId; без него – първия подходящ слой) */
function newItem(type, start = 0, layerId) {
  let L = layerById(layerId);
  if (!L || !LAYER_KINDS[L.kind].types.includes(type)) L = show.layers.find(l => LAYER_KINDS[l.kind].types.includes(type)) || layerFor(type === 'action' ? 'action' : type === 'line' ? 'text' : type === 'pp' ? 'screen' : 'audio');
  const it = { id: uid(), type, layer: L.id, start: Math.round(start * 10) / 10 };
  if (type === 'audio') Object.assign(it, L.carry ? { file: '', label: '', fadeIn: 3, fadeOut: 3, loop: true } : { file: '', label: '', loop: false });
  if (type === 'fade') Object.assign(it, { fade: 3 });
  if (type === 'line') Object.assign(it, { who: '', text: '', backup: '', duck: true });
  if (type === 'action') { delete it.start; Object.assign(it, { text: '', after: '' }); }   // без време: стои след ред (after)
  if (type === 'pp') Object.assign(it, { action: 'media' });
  return it;
}
/* Видео: безкрайно (като картина – минава през стъпките, докато не се смени) или веднъж (стъпката го чака да свърши).
   it.duration: в цикъл и при картина – „Стои на екрана“ (0 – докато не се смени); веднъж – дължината на файла. it.len – дължината на файла. */
function setLoop(it, on) {
  if (ppLoops(it) === !!on) { it.loop = !!on; return; }
  if (on) { it.len = +it.len || +it.duration || 0; it.duration = 0; } else it.duration = +it.len || 0;
  it.loop = !!on;
}
/* Избрана картина / видео (m – от медийния плейлист на ProPresenter). Ново видео се повтаря; „Стои на екрана“ се пази. */
function setMedia(it, m, loop) {
  const hold = it.mediaType === 'video' && !ppLoops(it) ? 0 : +it.duration || 0;
  if (loop == null) loop = it.mediaType === 'video' ? it.loop === true : true;
  Object.assign(it, { target: m.id.uuid, targetName: m.id.name, mediaType: m.type });
  if (m.type === 'video') { it.loop = !!loop; it.len = m.duration || 0; it.duration = it.loop ? hold : it.len; }
  else { delete it.loop; delete it.len; it.duration = hold; }
}
/* Кратко описание на стъпка (знаци вместо цветове); изключените слоеве не се броят */
/* името на слоя в изречение: „Музика“ → „музика“, но „LED Стена“ остава (съкращение) */
const lowName = n => /^\p{Lu}\p{Ll}/u.test(n) ? n[0].toLowerCase() + n.slice(1) : n;
function cueSummary(c) {
  const out = [];
  const ic = (l, g, text) => h('span', { class: 'ic', title: l.name }, h('b', { style: 'color:' + layerColor(l) }, g), ' ' + text);
  for (const l of show.layers) {
    if (!layerOn(l)) continue;
    const its = c.items.filter(i => i.layer === l.id), n = its.filter(i => i.type !== 'fade').length;
    if (n) out.push(ic(l, layerGlyph(l), (n > 1 ? n + ' ' : '') + lowName(l.name)));
    if (its.length > n) out.push(ic(l, '↘', tx('stop ') + lowName(l.name)));
  }
  for (const id of c.stopLayers || []) { const l = layerById(id); if (l && layerOn(l)) out.push(ic(l, '↘', tx('without ') + lowName(l.name))); }
  return out;
}

/* Какво звучи и какво е на екрана във всяка стъпка:
   prev – наследено от предишната стъпка, go – веднага след GO, end – в края на стъпката.
   music/screen = елементът; musicFrom/screenFrom = в коя стъпка е започнал. */
function showContext() {
  const out = [], cur = {};             // слой (който продължава) → { it, from }
  let screen = null, screenFrom = -1;
  const carry = new Set(carryAudio().map(l => l.id)), main = primaryMusic();
  const snap = () => {
    const audio = Object.assign({}, cur), m = main && cur[main.id];
    return { audio, music: m ? m.it : null, musicFrom: m ? m.from : -1, screen, screenFrom };
  };
  show.cues.forEach((c, i) => {
    const prev = snap();
    for (const id of c.stopLayers || []) delete cur[id];
    if (screen && (!isCarry(layerOf(screen)) || (c.stopLayers || []).includes(screen.layer))) { screen = null; screenFrom = -1; }   // „При GO“ – изчиства се
    const go = snap();
    for (const it of sortItems(c.items)) {
      if (carry.has(it.layer)) { if (it.type === 'audio') cur[it.layer] = { it, from: i }; else if (it.type === 'fade') delete cur[it.layer]; }
      if (isWall(it)) {
        if (it.action === 'media') { screen = it; screenFrom = i; } else { screen = null; screenFrom = -1; }
      }
    }
    out.push({ prev, go, end: snap() });
  });
  return out;
}

/* ------------------------------------------------------------------ релсите в списъка
   По една за всеки слой, който продължава и има нещо в сценария. За всяка стъпка: a – какво върви в слоя,
   когато стъпката започне (преди „При GO“), b – какво върви в края ѝ, ch – дали стъпката го сменя/спира.
   Изключен слой няма релса. Аудио: звук слага, „Спри“ маха. Екран: картина/видео слага (ProPresenter показва едно нещо наведнъж –
   маха го от другите такива слоеве), „Изчисти“ маха от всички. Текст: реплика слага. „При GO“ маха. */
function railLayers() {
  return show.layers.filter(l => isCarry(l) && layerOn(l) && show.cues.some(c => c.items.some(i => i.layer === l.id)));
}
function layerRails() {
  const Ls = railLayers(), cur = {}, out = [];
  const ppIds = Ls.filter(l => l.kind === 'screen').map(l => l.id);
  for (const c of show.cues) {
    const a = Object.assign({}, cur), ch = {};
    for (const id of c.stopLayers || []) if (id in cur) { delete cur[id]; ch[id] = true; }
    for (const it of sortItems(c.items)) {
      const L = layerOf(it); if (!L || !Ls.includes(L)) continue;
      if (it.type === 'audio' || it.type === 'line') { cur[L.id] = it; ch[L.id] = true; }
      else if (it.type === 'fade') { delete cur[L.id]; ch[L.id] = true; }
      else if (it.type === 'pp' && PP_STATE.includes(it.action)) {
        for (const id of ppIds) if (id in cur) { delete cur[id]; ch[id] = true; }
        if (it.action === 'media') cur[L.id] = it;
        ch[L.id] = true;
      }
    }
    out.push({ a, b: Object.assign({}, cur), ch });
  }
  return { layers: Ls, steps: out };
}

/* ------------------------------------------------------------------ номера на стъпките
   Два номера едновременно: общ (19) и сцена.стъпка (5.3). Сцена = поредна група стъпки с едно и също име на сцена
   (като заглавията в списъка); стъпка без сцена има само общ номер и не прекъсва сцената. */
function sceneNo(i) {
  const c = show.cues[i]; if (!c || !c.scene) return '';
  let sc = 0, step = 0, last = null;
  for (let k = 0; k <= i; k++) {
    const s = show.cues[k].scene || '';
    if (!s) continue;                                   // стъпка без сцена не прекъсва и не се брои
    if (s !== last) { last = s; sc++; step = 0; }
    step++;
  }
  return sc + '.' + step;
}
const cueNum = i => (i + 1) + (sceneNo(i) ? ' (' + sceneNo(i) + ')' : '');            // „19 (5.3)“ – за текст: дневник, списъци
/* Заглавие на стъпка за полетата СЛЕДВА / СЕГА / тайм-лайн: „19.“ + значка „5.3“ + име */
function cueHead(el, i) {
  const c = show.cues[i]; el.innerHTML = '';
  if (!c) return;
  const sn = sceneNo(i);
  el.append((i + 1) + '. ', sn ? h('span', { class: 'sno', title: tx('Scene ') + sn.split('.')[0] + tx(', cue ') + sn.split('.')[1] }, sn) : '', c.name);
  el.title = (i + 1) + '. ' + (sn ? '(' + sn + ') ' : '') + c.name;
}

/* ------------------------------------------------------------------ готовност (какво още липсва) */
function readiness() {
  const out = [];
  show.cues.forEach((c, ci) => {
    for (const it of sortItems(c.items)) {
      const where = cueNum(ci) + '. ' + c.name;
      const add = (kind, what) => out.push({ ci, id: it.id, kind, what, where });
      if (it.type === 'audio') {
        const nm = layerOf(it) ? layerOf(it).name : tx('sound');
        if (!it.file || !media.some(m => m.path === it.file)) add('rec', tx('Missing file (“') + nm + tx('”): ') + itemTitle(it));
        else if (isDemo(it.file)) add('rec', tx('Sample recording (“') + nm + tx('”): ') + itemTitle(it));
      }
      if (it.type === 'line') {
        // децата говорят на живо (микрофони) – запис за резерва не е задължителен; предупреждава само за ПРИМЕР
        if (it.backup && isDemo(it.backup)) add('backup', tx('Sample backup recording: ') + (it.who || tx('child')));
      }
      if (sndPult(it) && !media.some(m => m.path === it.snd)) add('rec', tx('The video’s sound is missing: ') + itemTitle(it));
      if (it.type === 'pp' && layerOn(layerOf(it)) && ((it.action === 'media' && !it.target) || (it.action === 'slide' && !it.pres))) add('pp', tx('No picture chosen: ') + (it.hint || ppLabel(it)));
      else if (it.type === 'pp' && it.action === 'media' && layerOn(layerOf(it))) {
        if (ownOut()) { const f = ownFile(it); if (screenFiles && !f) add('pp', tx('Missing from the project: ') + ppLabel(it)); else if (badFilm(f)) add('pp', tx('Cannot be shown: ') + ppLabel(it)); }
        else if (it.playlist === OWN) add('pp', tx('Not from ProPresenter – choose it again: ') + ppLabel(it));
      }
    }
    const where = cueNum(ci) + '. ' + c.name;
    if (c.end === 'goto' && !show.cues.some(x => x.id === c.endTarget)) out.push({ ci, id: null, kind: 'end', what: tx('At the end “to cue…”, but no cue is chosen'), where });
    else if (c.end && c.end !== 'wait' && !hasEnd(c)) out.push({ ci, id: null, kind: 'end', what: tx('At the end “') + endText(ci) + tx('”, but nothing here can finish (voice, song, video, timed picture) – it will wait for GO'), where });
  });
  // на стената винаги трябва да има нещо (скрит ли е целият екран – казва го „Преди началото“, не всяка стъпка)
  const scr = layersOf('screen');
  if (!scr.length || scr.some(layerOn)) showContext().forEach((x, ci) => {
    if (!x.end.screen) out.push({ ci, id: null, kind: 'pp', what: tx('No picture on the wall after this cue'), where: cueNum(ci) + '. ' + show.cues[ci].name });
  });
  return out;
}
