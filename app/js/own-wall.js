'use strict';
/* =====================================================================
   own-wall.js – собственият екран на пулта: картините и видеата от папката „Екран“ на проекта в отделен прозорец (wall.html),
   без ProPresenter. Избира се за проекта: Настройки → Проект → Стена → „Показва ги“ (show.settings.pp.out = 'own'; '' – ProPresenter или Screens).

   Останалата програма не знае кой показва: propresenter.js праща същите адреси, а ownApi отговаря тук на тези, които ги има
   (картина / видео, черно, пауза, секунда, какво върви). Слайдове, Look и сценични изгледи няма – репликите са на суфльора.
   Прозорецът отговаря на всяка команда (got, после done). Не отговори ли, стената „не отговаря“ – същата тревога като при ProPresenter,
   а щом се отвори пак, пултът сам показва картината, която трябва да е там (wallResync).
   ===================================================================== */
const OWN = 'own', OWN_FOLDER = 'Екран', FADE_DEF = 0.6;
const ownOut = () => !!show && show.settings.pp.out === OWN;
const ownFade = () => clamp(+(show.settings.pp.fade ?? FADE_DEF) || 0, 0, 10);
let screenFiles = null, screenErr = '';               // [{ path, type, size, mtime }] от „Екран“; null – още не са прочетени
const filmInfo = {};                                  // път → { mtime, len, bad } – дължината на видеото; bad – браузърът не може да го покаже
let wallState = null, wallMiss = 0;                   // последният отговор на прозореца; колко проверки подред е мълчал

/* ---------- връзката с прозореца ---------- */
const wallCh = new BroadcastChannel(TEST ? 'scenka-wall-test' : 'scenka-wall');
const wallWait = new Map(), WALL_GOT = 1500, WALL_DONE = 12000;        // мс: до „получих я“; до „показано е“ (големите файлове се зареждат)
function wallSend(cmd, data = {}) {
  return new Promise((res, rej) => {
    const id = uid(), w = { res, rej, t: 0 };
    w.left = ms => { clearTimeout(w.t); w.t = setTimeout(() => { wallWait.delete(id); rej(new Error(tx('the picture window is not answering'))); }, ms); };
    w.left(WALL_GOT); wallWait.set(id, w);
    wallCh.postMessage({ to: 'wall', id, from: INST, cmd, ...data });
  });
}
wallCh.onmessage = e => onWallMsg(e.data);
function onWallMsg(d) {
  if (!d || d.to !== 'console') return;
  const w = d.id && wallWait.get(d.id);
  if (d.type === 'got' && w) return w.left(WALL_DONE);
  if (d.state) { const full = wallState && wallState.full; wallState = d.state; if (show && ownOut() && live.cue < 0 && full !== d.state.full) renderLive(); }
  if (d.type === 'done' && w) {
    clearTimeout(w.t); wallWait.delete(d.id);
    return d.error ? w.rej(Object.assign(new Error(d.error === 'slow' ? tx('the file takes too long to open') : tx('this computer cannot show the file')), { file: true })) : w.res(d.state);
  }
  if (!show || !ownOut()) return;
  if (d.type === 'bye') { wallState = null; setPrompterFocus(false); setPP(false); }          // затворен – казва се веднага
  if (d.type === 'hello') { if (ppOnline !== false) setPP(false); ownPoll(); }                 // отворен или презареден: празен е → wallResync му връща картината
  if (d.type === 'focus') setPrompterFocus(!!d.on);
  if (d.type === 'key' && d.on === INST) prompterKey(d);
}
/* На всеки 2 сек: отворен ли е, и какво следва (зарежда го отрано). Две мълчания подред → няма го. */
async function ownPoll() {
  if (!ownOut()) return;
  try { await wallSend('ask', { next: ownNext() }); wallMiss = 0; if (ownOut()) setPP(true); }
  catch { if (++wallMiss >= 2 || ppOnline === null) { wallState = null; if (ownOut()) setPP(false); } }
}
function ownNext() {
  const at = [live.cue, standbyIdx(), standbyIdx() + 1], out = new Map();
  for (const n of at) for (const it of wallItems(show.cues[n])) { const f = it.action === 'media' && ownFile(it); if (f && !(filmInfo[f.path] || {}).bad) out.set(f.path, { url: ownUrl(f), kind: f.type }); }
  return [...out.values()].slice(0, 5);
}
function openWall() {
  const w = window.open('/wall.html' + prompterQuery(), TEST ? 'scenka-wall-test' : 'scenka-wall', 'width=1280,height=720');
  if (!w) toast(tx('The picture window did not open. In Chrome: allow pop-up windows for this page. In the console’s own app: a newer app is needed.'), true);
  setTimeout(ownPoll, 800);
}

/* ---------- файловете в „Екран“ ---------- */
const ownUrl = f => withP('/screen/' + f.path.split('/').map(encodeURIComponent).join('/') + '?v=' + Math.round(f.mtime));
const fileKey = s => String(s || '').normalize('NFC').trim().toLowerCase();
/* Файлът на блока: по пътя му; иначе по името (сценка, правена с ProPresenter) – ако има няколко с това име, най-новият */
function ownFile(it) {
  if (!screenFiles || !it) return null;
  const f = screenFiles.find(x => x.path === it.target); if (f) return f;
  const n = fileKey(it.targetName); if (!n) return null;
  return screenFiles.filter(x => fileKey(baseName(x.path)) === n || fileKey(x.path.split('/').pop()) === n).sort((a, b) => b.mtime - a.mtime)[0] || null;
}
async function loadScreenFiles() {
  try { const l = await srv(withP('/api/screen-files'), null, 'GET'); if (!Array.isArray(l)) throw new Error(tx('Unexpected answer')); screenFiles = l; screenErr = ''; }
  catch (e) { screenFiles = null; screenErr = /404/.test(e.message) ? tx('The server is old – open the console again from its icon and retry.') : e.message; }
  Object.keys(ppCache).forEach(k => delete ppCache[k]);
  await Promise.all((screenFiles || []).filter(f => f.type === 'video').map(probeFilm));
}
function probeFilm(f) {
  if ((filmInfo[f.path] || {}).mtime === f.mtime) return;
  return new Promise(res => {
    const v = document.createElement('video'); v.preload = 'metadata'; v.muted = true; let end = false;
    const fin = bad => { if (end) return; end = true; clearTimeout(t); filmInfo[f.path] = { mtime: f.mtime, len: isFinite(v.duration) ? Math.round(v.duration * 100) / 100 : 0, bad }; v.removeAttribute('src'); v.load(); res(); };
    const t = setTimeout(() => fin(false), 5000);
    v.onloadedmetadata = () => fin(!v.videoWidth);           // звук без картина = видеото е във вид, който браузърът не отваря (ProRes)
    v.onerror = () => fin(true);
    v.src = ownUrl(f);
  });
}
/* Както ги дава ProPresenter – избирачът, „Замени картини“ и setMedia работят и с двете */
const ownMedia = () => (screenFiles || []).map(f => ({ id: { uuid: f.path, name: baseName(f.path) }, type: f.type, duration: (filmInfo[f.path] || {}).len || 0, label: f.path }));

/* ---------- отговорите на адресите на ProPresenter ---------- */
async function ownApi(path, opts, it) {
  if (path === 'version') { await wallSend('ask'); return { name: tx('this computer'), host_description: tx('Picture window') }; }
  if (path === 'v1/media/playlists') return [{ id: { uuid: OWN, name: OWN_FOLDER } }];
  if (path.startsWith('v1/media/playlist/') && !path.endsWith('/trigger')) { if (!screenFiles) await loadScreenFiles(); if (!screenFiles) throw new Error(screenErr); const at = +(path.split('start=')[1] || 0); return { items: ownMedia().slice(at, at + 100) }; }
  if (path.endsWith('/trigger') && it && it.action === 'media') {
    if (!screenFiles) await loadScreenFiles();
    const f = ownFile(it); if (!f) throw Object.assign(new Error(tx('“') + (it.targetName || it.target) + tx('” is not in the “') + OWN_FOLDER + tx('” folder of the project')), { file: true });
    return wallSend('show', { url: ownUrl(f), kind: f.type, uuid: it.target, name: it.targetName || baseName(f.path), loop: ppLoops(it), fade: ownFade(), fit: show.settings.pp.fit || '' });
  }
  if (path === 'v1/clear/layer/media') return wallSend('clear', { fade: ownFade() });
  if (path === 'v1/transport/presentation/pause') return wallSend('pause');
  if (path === 'v1/transport/presentation/play') return wallSend('play');
  if (path === 'v1/transport/presentation/time') { if (opts && opts.method === 'PUT') return wallSend('seek', { t: +JSON.parse(opts.body) || 0 }); return (await wallSend('ask')).time; }
  if (path === 'v1/transport/presentation/current') { const s = await wallSend('ask'); return s.kind === 'video' ? { is_playing: s.is_playing, uuid: s.uuid, name: s.name, duration: s.duration } : { is_playing: false, uuid: '' }; }
  if (/^v1\/clear\//.test(path)) return {};                    // слоевете, които тук ги няма
  throw Object.assign(new Error(tx('only with ProPresenter')), { file: true });
}
/* Какво може да прави блок на екрана, когато картините са от пулта */
const OWN_ACTIONS = ['media', 'clearMedia', 'clearAll'];

/* ---------- кой показва картините ---------- */
async function setOut(v) {
  const p = show.settings.pp; if ((p.out || '') === v) return;
  if (isRunning()) return toast(tx('The play is running – change it before the start.'), true);
  p.out = v; ppEpoch++; ppOnline = null; wallShown = null; wallMiss = 0; scrData = null; scrErr = ''; ppPromptInfo = null;
  for (const o of [ppCache, vidSnd, loopSeen]) Object.keys(o).forEach(k => delete o[k]);
  scheduleSave();
  if (v === OWN) await loadScreenFiles();
  renderAll(); renderScreens(); v === OWN ? ownPoll() : ppPoll();
}

/* ---------- нови файлове ---------- */
const SCREEN_ACCEPT = '.jpg,.jpeg,.png,.webp,.gif,.avif,.bmp,.mp4,.m4v,.mov,.webm';
const isScreenFile = f => SCREEN_ACCEPT.split(',').some(x => f.name.toLowerCase().endsWith(x));
/* → файловете в „Екран“ като от избирача (празно – отказ или грешка). Копират се след въпрос, с големината и свободното място. */
async function copyScreen(files) {
  const good = [...files].filter(isScreenFile);
  if (!good.length) { if (files.length) toast(tx('Choose a picture or a video (jpg, png, mp4, mov…)'), true); return []; }
  if (TEST && !window.__srvMock) { toast(tx('Test address – nothing is copied'), true); return []; }
  if (!await askCopy(good, OWN_FOLDER)) return [];
  const paths = [];
  for (const f of good) { const p = await upload(f, OWN_FOLDER, '/api/upload-screen/'); if (p) paths.push(p); }
  await loadScreenFiles();
  const all = ownMedia(); return paths.map(p => all.find(m => m.id.uuid === p)).filter(Boolean);
}
function useScreenFile(it, m) { it.playlist = OWN; it.playlistName = OWN_FOLDER; setMedia(it, m); }
const badFilm = f => !!f && !!(filmInfo[f.path] || {}).bad;
const badFilmText = () => tx('This video cannot be shown here – probably ProRes. Export it as .mp4 (H.264).');
/* Избирачът в „Свойства“: направо файловете от папката */
async function ownPicker(box, it) {
  box.append(h('div', { class: 'dim' }, tx('Reading the folder…')));
  if (!screenFiles) await loadScreenFiles();
  box.innerHTML = '';
  if (!screenFiles) return void box.append(h('div', { class: 'note warn' }, screenErr));
  const all = ownMedia(), f = ownFile(it), s = h('select', { size: Math.max(2, Math.min(10, all.length + 1)), 'data-k': 'target' }, all.map(m => h('option', { value: m.id.uuid }, mediaOpt(m))));
  s.value = f ? f.path : '';
  const pick = m => { edit(() => useScreenFile(it, m)); renderAll(); vidSndTell(it); };
  s.addEventListener('change', () => pick(all.find(m => m.id.uuid === s.value)));
  if (all.length) box.append(FS(tx('Picture or video'), s)); else box.append(h('div', { class: 'note' }, tx('No pictures in the project yet.')));
  if (it.targetName && !f) box.append(h('div', { class: 'note warn' }, tx('Missing from the project: ') + it.targetName));
  if (badFilm(f)) box.append(h('div', { class: 'note warn' }, badFilmText()));
  box.append(h('div', { class: 'btns' },
    h('button', { class: 'sm' + (f ? '' : ' primary'), 'data-k': 'own-new', title: tx('A file from anywhere on the computer.\nIt is copied into the project – you are asked first.'), onclick: async () => { const [m] = await copyScreen(await pickFiles(false, SCREEN_ACCEPT)); if (m) pick(m); } }, tx('New file…')),
    h('button', { class: 'sm', title: tx('The same picture in every cue → another picture or video'), onclick: openReplace }, tx('Replace everywhere…')),
    h('button', { class: 'sm', title: tx('Read the folder again'), onclick: async () => { await loadScreenFiles(); renderAll(); } }, '↻')));
}
/* Файлове от Finder върху екранен ред: върху блок – сменят картината му; на празно – нови блокове един след друг */
async function dropScreen(files, L, cue, t, target) {
  const list = await copyScreen(files); if (!list.length || !show.cues.includes(cue)) return;
  if (target && target.type === 'pp') { edit(() => { target.action = 'media'; useScreenFile(target, list[0]); }); sel.item = target.id; renderAll(); return vidSndTell(target); }
  let at = snapT(t);
  edit(() => { for (const m of list) { const it = newItem('pp', at, L.id); useScreenFile(it, m); cue.items.push(it); sel.item = it.id; at += Math.ceil(m.duration || 5); } });
}

/* ---------- какво пише за него ---------- */
const ownRow = () => ppOnline === false ? ['bad', tx('the picture window is closed'), tx('Open'), openWall] : !ppOnline ? ['warn', tx('checking…'), null, null]
  : wallState && !wallState.full ? ['warn', tx('the picture window is not full screen – press F in it'), null, null] : ['ok', tx('the picture window – full screen'), null, null];
/* Панелът „Екрани“: един екран – това, което прозорецът показва сега (снимката идва от него) */
const ownScreens = s => [{ name: tx('Picture window'), audience: true, ratio: s.w && s.h ? s.w / s.h : 16 / 9, pic: s.pic || '', src: s.pic || '', text: '', next: '', note: s.name || '', t: s.time, len: s.duration, paused: s.kind === 'video' && !s.is_playing }];
/* Настройки → Проект → Стена */
function ownFields() {
  const p = show.settings.pp, fit = h('select', { 'data-k': 'fit' }, h('option', { value: '' }, tx('Whole picture')), h('option', { value: 'fill' }, tx('Fill the screen')));
  p.fade ??= FADE_DEF; fit.value = p.fit || '';
  return h('div', { class: 'own-out' },
    F(tx('Pictures'), h('div', { class: 'f-row' }, h('span', { class: 'dim' }, tx('From the “') + OWN_FOLDER + tx('” folder of the project')), h('button', { class: 'sm', 'data-k': 'own-open', onclick: openWall }, tx('Open the window')))),
    F(tx('Blend','pictures'), secs(p, 'fade', FADE_DEF, 0.1), tx('One picture turns into the next one. 0 – at once')),
    F(tx('Size','pictures'), bind(fit, p, 'fit', 'text'), tx('When the picture and the screen have different shapes: black at the sides, or cut edges')),
    h('ol', { class: 'steps' }, h('li', null, tx('Open the window and drag it to the hall’s screen.')), h('li', null, tx('Press F in it – full screen.')), h('li', null, tx('Click in the console again – GO shows the pictures.'))),
    hintLine(tx('Videos are silent there; choose “from the console” for their sound. Slides and Looks are only in ProPresenter – the lines are on the Prompter.')));
}
