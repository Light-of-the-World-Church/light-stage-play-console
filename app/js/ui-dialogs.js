'use strict';
/* =====================================================================
   ui-dialogs.js – прозорци: Настройки, Аудио файлове, Резервни копия,
   „Какво липсва“, Помощ (клавиши); съобщения (toast) и ред за събития.
   ===================================================================== */

let modalGone = null;                                        // какво да стане, ако прозорецът се затвори или смени без отговор
function openModal(title, body, wide) {
  modalLeft();
  $('#modalTitle').textContent = title;
  const b = $('#modalBody'); b.innerHTML = ''; b.append(body);
  $('#modal .box').classList.toggle('wide', !!wide);
  $('#modal').classList.remove('hidden');
}
function closeModal() { $('#modal').classList.add('hidden'); modalLeft(); }
function modalLeft() { const f = modalGone; modalGone = null; if (f) f(); }
const modalOpen = () => !$('#modal').classList.contains('hidden');

/* ---------- съобщения ---------- */
const errLog = [];
function toast(msg, bad = true) {
  if (bad) errLog.push(new Date().toLocaleTimeString(LOCALE) + ' ' + msg);
  const t = h('div', { class: 'toast' + (bad ? '' : ' ok') }, msg);
  $('#toasts').append(t); setTimeout(() => t.remove(), bad ? 6000 : 3000);
  if (bad) logLive('⚠ ' + msg);
}
function logLive(msg) { const l = $('#liveLog'); if (l) l.textContent = new Date().toLocaleTimeString(LOCALE) + '  ' + msg; }

/* ---------- файл от всякъде в компютъра ----------
   Звукът трябва да е в папката на проекта (иначе проектът не може да се пренесе), затова се копира – след въпрос, с големината
   и свободното място. Същият файл не се удвоява, друг файл със същото име не се презаписва (receive_audio в server.py). */
const AUDIO_ACCEPT = '.mp3,.wav,.m4a,.aac,.aif,.aiff,.ogg,.flac,.caf';
const DISK_KEEP = 2e9;                                       // толкова свободно място остава винаги
const sizeText = n => n >= 1e9 ? (n / 1e9).toFixed(1).replace('.', ',') + tx(' GB') : n >= 1e6 ? Math.round(n / 1e6) + tx(' MB') : Math.max(1, Math.round(n / 1e3)) + tx(' KB');
function pickFiles(multiple, accept = AUDIO_ACCEPT) {
  return new Promise(res => {
    const inp = h('input', { type: 'file', accept, multiple: !!multiple, style: 'display:none', 'data-k': 'from-disk' });
    const end = v => { inp.remove(); res(v); };
    inp.addEventListener('change', () => end([...inp.files])); inp.addEventListener('cancel', () => end([]));
    document.body.append(inp); inp.click();
  });
}
async function askCopy(files, where) {                          // where – папката в проекта: „Аудио/Музика“, „Екран“
  const total = files.reduce((a, f) => a + f.size, 0); let free = null;
  try { free = (await srv('/api/disk', null, 'GET')).free; } catch {}
  const no = free != null && free - total < DISK_KEEP;
  return new Promise(res => {
    const end = v => { modalGone = null; closeModal(); res(v); };
    openModal(tx('Copying into the project'), h('div', { class: 'ask' },
      h('p', null, h('b', null, files.length === 1 ? files[0].name : files.length + tx(' files')), ' · ' + sizeText(total)),
      h('p', null, tx('A copy will be made in “') + where + tx('” of the project. The original stays where it is – the file will be on the disk twice.')),
      free == null ? null : h('div', { class: 'note' + (no ? ' warn' : '') }, (no ? tx('Not enough space: free are ') : tx('Free on the disk: ')) + sizeText(free)),
      h('div', { class: 'btns' }, h('button', { class: 'primary', 'data-k': 'copy-ok', disabled: no, onclick: () => end(true) }, tx('Copy')), h('button', { class: 'ghost', onclick: () => end(false) }, tx('Cancel')))));
    modalGone = () => res(false);
    setTimeout(() => { const b = $('[data-k="copy-ok"]'); if (b) b.focus(); }, 30);
  });
}
/* → пътищата в проекта (празно – отказ или грешка) */
async function copyIn(files, folder) {
  const good = [...files].filter(f => AUDIO_ACCEPT.split(',').some(x => f.name.toLowerCase().endsWith(x)));
  if (!good.length) { if (files.length) toast(tx('Choose an audio file (mp3, wav, m4a…)'), true); return []; }
  if (TEST && !window.__srvMock) { toast(tx('Test address – nothing is copied'), true); return []; }
  if (!await askCopy(good, 'Аудио/' + folder)) return [];
  const paths = [];
  for (const f of good) { const p = await upload(f, folder); if (p) paths.push(p); }
  await loadMedia();
  return paths;
}

/* ---------- аудио файлове ---------- */
function openMedia() {
  const wrap = h('div');
  const folderSel = h('select', { style: 'width:auto' }, AUDIO_FOLDERS.map(f => h('option', { value: f }, folderName(f))));
  const addAll = async files => { const dir = folderSel.value; if (files.length) { await copyIn(files, dir); openMedia(); renderAll(); } };
  const drop = h('div', { class: 'drop' }, tx('Drop audio files here (mp3, wav, m4a…), '), h('button', { class: 'sm primary', title: tx('A file from anywhere – it is copied into the project'), onclick: async () => addAll(await pickFiles(true)) }, tx('From the computer…')), tx(' or '), h('button', { class: 'sm', onclick: () => fetch(withP('/api/reveal'), { method: 'POST' }) }, tx('open the project’s audio folder')), h('div', { style: 'margin-top:8px' }, tx('Upload to folder: '), folderSel));
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', async e => {
    e.preventDefault(); drop.classList.remove('over');
    addAll([...e.dataTransfer.files]);
  });
  const used = new Set(); for (const c of show.cues) for (const i of c.items) { if (i.file) used.add(i.file); if (i.backup) used.add(i.backup); if (i.snd) used.add(i.snd); }
  const tbl = h('table', { class: 'mtable' }, h('tr', null, h('th', null, tx('File')), h('th', null, tx('Length')), h('th', null, tx('Used in')), h('th')),
    media.map(m => h('tr', null, h('td', null, pathName(m.path)), h('td', null, fmtClock(durations[m.path] || 0)), h('td', null, used.has(m.path) ? '✓' : ''),
      h('td', null, h('button', { class: 'sm', disabled: !ctx || isRunning(), title: tx('It plays in the hall!'), onclick: () => startPlayback({ item: { type: 'audio', label: pathName(m.path) }, kind: 'audio', cue: -2, file: m.path, bus: voiceBus }) }, '▶')))));
  wrap.append(drop, h('div', { class: 'btns', style: 'margin:0 0 10px' }, h('button', { class: 'sm', onclick: async () => { await loadMedia(); openMedia(); renderAll(); } }, tx('↻ Refresh the list')),
    h('button', { class: 'sm', disabled: !editing(), title: editing() ? tx('One picture → another picture or a video, in every cue') : tx('Only in Edit (⌘E)'), onclick: openReplace }, tx('Replace pictures…'))), tbl);
  if (!media.length) wrap.append(h('div', { class: 'empty' }, tx('No files.')));
  openModal(tx('Audio files'), wrap, true);
}

/* ---------- „Замени картини“ ----------
   Една картина (или видео) се ползва в няколко стъпки – тук се сменя навсякъде наведнъж (⌘Z я връща).
   „Стои на екрана“ се пази. Първия път може да остави копие на целия екран в скрит слой „Резерва“. */
const mediaKey = it => it.target ? it.target : tx('description|') + (it.hint || '');
function usedMedia() {
  const M = new Map();
  show.cues.forEach((c, ci) => {
    for (const it of sortItems(c.items)) if (it.type === 'pp' && it.action === 'media' && !(layerOf(it) || {}).spare) {
      const k = mediaKey(it), e = M.get(k) || { key: k, it, cues: [] };
      if (!e.cues.includes(ci)) e.cues.push(ci);
      M.set(k, e);
    }
  });
  return [...M.values()];
}
/* map: ключ → { playlist, playlistName, m, loop } – повтаря ли се, се избира за всяко видео поотделно (не по вида на файла) */
function replaceMedia(map, { spare = false } = {}) {
  let n = 0;
  if (spare && !show.layers.some(l => l.spare)) addSpare();
  for (const c of show.cues) for (const it of c.items) {
    if (it.type !== 'pp' || it.action !== 'media' || (layerOf(it) || {}).spare) continue;
    const r = map[mediaKey(it)]; if (!r) continue;
    it.playlist = r.playlist; it.playlistName = r.playlistName || '';
    setMedia(it, r.m, r.loop !== false); n++;
  }
  return n;
}
/* Копие на всичко от екранните слоеве в нов скрит слой „Резерва“ – ако нещо стане с видеата: скриваш екрана, показваш резервата */
function addSpare() {
  const scr = layersOf('screen'), last = scr[scr.length - 1]; if (!last) return;
  const S = makeLayer('screen', { name: uniqueLayerName(tx('Reserve')), carry: last.carry }); S.spare = true;
  show.layers.splice(show.layers.indexOf(last) + 1, 0, S);
  show.settings.layerOff[S.id] = true;
  for (const c of show.cues) {
    c.items.push(...c.items.filter(i => i.type === 'pp' && PP_STATE.includes(i.action) && scr.includes(layerOf(i))).map(i => Object.assign(JSON.parse(JSON.stringify(i)), { id: uid(), layer: S.id })));
    if (scr.some(l => (c.stopLayers || []).includes(l.id))) c.stopLayers.push(S.id);
  }
}
async function openReplace() {
  const box = h('div', null, h('div', { class: 'dim' }, ownOut() ? tx('Reading the folder…') : tx('Loading from ProPresenter…')));
  openModal(tx('Replace pictures'), box, true);
  const used = usedMedia(), cnt = {};
  for (const u of used) if (u.it.playlist) cnt[u.it.playlist] = (cnt[u.it.playlist] || 0) + 1;
  let pls, pl = ownOut() ? OWN : Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0] || '';
  const picks = {}, items = {};
  const draw = async () => {
    try { pls = await ppMediaLists(); if (!pls.some(p => p.uuid === pl)) pl = ''; if (pl) items[pl] = await ppMediaItems(pl); }
    catch (e) { box.innerHTML = ''; box.append(h('div', { class: 'note warn' }, tx('No connection to ProPresenter: ') + e.message)); return; }
    box.innerHTML = '';
    const ps = h('select', { 'data-k': 'rpl-list' }, h('option', { value: '' }, tx('— media playlist —')), pls.map(p => h('option', { value: p.uuid }, p.name)));
    ps.value = pl; ps.addEventListener('change', () => { pl = ps.value; draw(); });
    const go = h('button', { class: 'primary', onclick: () => {
      let n = 0; edit(() => { n = replaceMedia(picks, { spare: !!sp && sp.checked }); });
      closeModal(); toast(tx('Blocks changed: ') + n + tx(' (⌘Z brings them back)'), false);
    } }, tx('Replace'));
    const upd = () => { const n = Object.keys(picks).length; go.disabled = !n; go.textContent = n ? tx('Replace ') + n : tx('Replace'); };
    const rows = used.map(u => {
      const s = h('select', { 'data-from': u.key }, h('option', { value: '' }, tx('— keep —')), (items[pl] || []).map(m => h('option', { value: m.id.uuid }, mediaOpt(m))));
      if (picks[u.key] && picks[u.key].playlist === pl) s.value = picks[u.key].m.id.uuid;
      else if (picks[u.key]) { s.append(h('option', { value: '*' }, mediaOpt(picks[u.key].m))); s.value = '*'; }
      s.addEventListener('change', () => {
        const m = (items[pl] || []).find(x => x.id.uuid === s.value);
        if (m) picks[u.key] = { playlist: pl, playlistName: (pls.find(p => p.uuid === pl) || {}).name, m, loop: (picks[u.key] || {}).loop !== false }; else if (s.value !== '*') delete picks[u.key];
        lpShow(); upd();
      });
      const lp = h('input', { type: 'checkbox', 'data-loop': u.key }), lpL = h('label', { class: 'chk', title: tx('Loops; without a tick – once') }, lp, '↻');
      const lpShow = () => { const r = picks[u.key]; lpL.style.visibility = r && r.m.type === 'video' ? '' : 'hidden'; lp.checked = !!r && r.loop !== false; };
      lp.addEventListener('change', () => { if (picks[u.key]) picks[u.key].loop = lp.checked; });
      lpShow();
      return h('tr', null, h('td', null, itemGlyph(u.it) + ' ' + (u.it.targetName || u.it.hint || tx('no picture')), u.it.targetName && u.it.hint ? h('div', { class: 'dim' }, u.it.hint) : null),
        h('td', null, u.cues.map(k => k + 1).join(', ')), h('td', null, s), h('td', null, lpL));
    });
    box.append(h('div', { class: 'rpl-top' }, h('label', null, tx('New ones from')), ps, h('button', { class: 'sm', title: ownOut() ? tx('Read the folder again') : tx('Read the playlist again'), onclick: async () => { if (ownOut()) await loadScreenFiles(); for (const k in ppCache) if (k.startsWith('v1/media')) delete ppCache[k]; draw(); } }, tx('↻ Refresh'))),
      h('table', { class: 'mtable rpl' }, h('tr', null, h('th', null, tx('Now')), h('th', null, tx('Cues')), h('th', null, tx('Becomes')), h('th', { title: tx('Loops; without a tick – once') }, tx('Loops'))), rows),
      sp ? h('label', { class: 'chk' }, sp, tx('The old ones stay in a hidden layer “Reserve”')) : null,
      h('div', { class: 'btns' }, go));
    upd();
  };
  const sp = show.layers.some(l => l.spare) ? null : h('input', { type: 'checkbox', checked: true, 'data-k': 'rpl-spare' });
  await draw();
}

/* ---------- настройки ---------- */
/* Настройки на табове: „Проект“ (сценарий.json – само този проект) · „Програма“ (файлът на програмата – всички проекти)
   · „Версии“. Всичко се вижда и в Шоу; каквото е заключено там (връщане на версия), се вижда с обяснение. Етикет вляво, поле вдясно. Последният таб се помни, докато пултът е отворен;
   openSettings('program' | 'project' | 'versions') отваря направо таба (изходът горе → „Програма“, редът „Сцена“ → „Проект“). */
let setTab = 'project';
function tabsBox(tabs) {                    // tabs: [{ k, name, sub, body }] → лента с табове + телата (видимо е само едното)
  if (!tabs.some(t => t.k === setTab)) setTab = tabs[0].k;     // непознат таб → първият
  const bar = h('div', { class: 'set-tabs', role: 'tablist' }, tabs.map(t =>
    h('button', { role: 'tab', 'data-tab': t.k, title: t.sub, onclick: () => pickTab(t.k) }, h('b', null, t.name), h('span', null, t.sub))));
  const panels = tabs.map(t => h('div', { class: 'set-panel', role: 'tabpanel', 'data-tab': t.k }, t.body));
  function pickTab(k) {
    setTab = k;
    for (const b of bar.children) { const on = b.dataset.tab === k; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); }
    for (const p of panels) p.hidden = p.dataset.tab !== k;
  }
  pickTab(setTab);
  return [bar, ...panels];
}
const setNote = t => h('p', { class: 'set-note' }, t);      // един ред под табовете: за какво важи
const afterF = (...kids) => h('div', { class: 'btns f-after' }, ...kids);   // бутони под полето (в колоната на полето)
function prefIn(obj, key, isNum) {          // поле на програмата: записва се веднага, без ⌘Z
  const el = h('input', { type: isNum ? 'number' : 'text', value: obj[key], 'data-k': key });
  el.addEventListener('change', () => {
    const v = isNum ? parseInt(el.value, 10) : el.value.trim();
    if (isNum ? !(v >= 1 && v <= 65535) : !v) { el.value = obj[key]; return; }
    obj[key] = v; savePrefs(); renderTop();
  });
  return el;
}
async function openSettings(tab) {
  if (typeof tab === 'string') setTab = tab;           // от бутон идва събитие – тогава последният таб
  const s = show.settings, p = s.pp, g = prefs;          // g – програмата (всички проекти), s – този проект
  const name = PROJECT || show.title;
  const ppBox = h('div', { class: 'pp-prompt' }); if (!ownOut()) ppPromptFields(ppBox);   // суфльорът на сцената: презентация и Look-ове
  const ppRes = h('span', { class: 'dim' });
  const folderBox = h('div', { class: 'srv-path' }, knownFolder() || '…');   // папката на програмата – от сървъра (или запомнената)
  srv('/api/version', null, 'GET').then(v => { rememberFolder(v.folder); folderBox.textContent = v.folder; })
    .catch(() => { folderBox.textContent = knownFolder() || tx('Unknown – the server is old. Open the console again from its icon on the desktop.'); });
  const outSel = h('select', { 'data-k': 'sinkName' });
  const fillOut = async () => {
    outSel.innerHTML = '';
    outSel.append(h('option', { value: '' }, tx('The system output (whatever is chosen in macOS)')));
    let names = [];
    if (!TEST) try { names = [...new Set((await listOutputs()).map(d => cleanLabel(d.label)).filter(Boolean))]; } catch {}
    if (g.sinkName && !names.some(n => n.toLowerCase().includes(g.sinkName.toLowerCase()))) names.push(g.sinkName);
    for (const n of names) outSel.append(h('option', { value: n }, n));
    outSel.value = g.sinkName ? (names.find(n => n.toLowerCase().includes(g.sinkName.toLowerCase())) || g.sinkName) : '';
  };
  await fillOut();
  outSel.addEventListener('change', async () => {
    g.sinkName = outSel.value; savePrefs();             // програмата – без отмяна
    await applyOutput();
    toast(tx('Audio output: ') + outState.name, !outState.ok);
    outNow.textContent = outState.hint || '';
  });
  const outNow = h('div', { class: 'note warn f-after' }, ctx && !outState.ok ? outState.hint || outState.name : '');
  const project = [
    setNote(tx('Only for “') + name + tx('”. Each project has its own.')),
    SEC(tx('Sound'),
      F(tx('Ducking'), h('div', { class: 'rangeval' }, bind(h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: s.duck }), s, 'duck', 'num'), h('span', null, Math.round(s.duck * 100) + '%')), tx('How quiet the music gets under a voice or a line')),
      F(tx('Crossfade'), secs(s, 'crossfade', 3), tx('Change of music – how many seconds they blend'))),
    SEC(tx('Wall'),
      F(tx('Shown by'), h('select', { 'data-k': 'out', disabled: isRunning(), onchange: async e => { await setOut(e.target.value); openSettings('project'); } }, [['', tx('ProPresenter (or Screens)')], [OWN, tx('This console – its own window')]].map(([k, n]) => h('option', { value: k, selected: k === (p.out || '') }, n))), tx('The own window needs no other program: pictures and videos from the project')),
      F(tx('Wall'), h('label', { class: 'chk' }, h('input', { type: 'checkbox', 'data-k': 'enabled', checked: p.enabled, onchange: e => { if (e.target.checked !== p.enabled) togglePP(); } }), ownOut() ? tx('The cues change the pictures') : tx('The console controls it (pictures, videos, slides)'))),
      ownOut() ? ownFields() : ppBox,
      ownOut() ? null : F(tx('Line without a slide'), chk(p, 'stage', tx('As a stage message (Stage Message)'), false), tx('If the line has no slide of its own, its text goes to Stage 75" as a message'))),
  ];
  const program = [
    setNote(tx('For all projects on this computer.')),
    SEC(tx('Sound'),
      F(tx('Output'), h('div', { class: 'f-row' }, outSel, h('button', { class: 'sm', title: tx('Refresh the list of outputs'), onclick: fillOut }, '↻')), tx('Found by its name. Unplugged – the badge above blinks; plugged in again – the sound returns by itself.')),
      outNow,
      afterF(h('button', { class: 'sm', disabled: !ctx, onclick: testSound, title: tx('Three short tones – heard in the hall') }, tx('Test tone'))),
      h('div', { class: 'hint-line f-after' }, tx('The “Master” fader (in “Playing now”) is also for all projects.'))),
    SEC('ProPresenter',
      F(tx('Address'), prefIn(g.pp, 'host')),
      F(tx('Port'), prefIn(g.pp, 'port', true), tx('ProPresenter → Settings → Network\nScreens → Settings → Automation and Control → Presentation API (50001)')),
      afterF(h('button', { class: 'sm', onclick: async () => { ppRes.textContent = '…'; try { await savePrefs(true); const v = await pp('version'); ppRes.textContent = '✓ ' + v.host_description + tx(' at ') + v.name; setPP(true); } catch (e) { ppRes.textContent = '✕ ' + e.message; setPP(false); } } }, tx('Check the connection')), ppRes)),
    SEC(tx('Program folder'),
      folderBox,
      hintLine(tx('It holds “Start” and “Stop” – to start and stop the server by hand.')),
      h('div', { class: 'btns', style: 'margin-top:0' }, h('button', { class: 'sm', onclick: revealApp }, tx('Show the folder')))),
  ];
  program.push(SEC(tx('Colors'),
    F(tx('GO and STOP'), h('select', { 'data-k': 'colors', disabled: !prefsOk, onchange: e => { prefs.colors = e.target.value; applyColors(); savePrefs(); } }, Object.entries(COLORS).map(([k, n]) => h('option', { value: k, selected: k === (airColors() ? 'air' : '') }, n))),
      tx('Red for what is running – as on video switchers (Blackmagic)')),
    hintLine(tx('Changes at once. With red for GO, problems are orange, so that they are not mixed up.'))));
  program.push(SEC(tx('Language'),
    F(tx('Language'), h('select', { 'data-k': 'lang', disabled: !prefsOk, onchange: e => setLang(e.target.value) }, Object.entries(LANGS).map(([k, n]) => h('option', { value: k, selected: k === LANG }, n))), tx('The language of this console, on this computer')),
    hintLine(tx('Changes at once; the window loads again.'))));
  const lock = projLocked();
  const versions = [
    setNote(tx('Copies of the script of “') + name + tx('”. Made by themselves at every save (the last 200).')),
    lock ? h('div', { class: 'note warn ver-lock' }, tx('Versions can only be viewed and saved now. To restore one – ') + lockWhy() + '.') : null,
    h('div', { class: 'btns' }, h('button', { class: 'sm', onclick: openBackups }, tx('Restore an older one…')), h('button', { class: 'sm', onclick: askSnapshot }, tx('Save a version…'))),
    hintLine(tx('“Save a version…” – a named copy, e.g. “before the dress rehearsal”. It is never deleted by itself.')),
  ];
  openModal(tx('Settings'), h('div', { class: 'settings' }, tabsBox([
    { k: 'project', name: tx('Project'), sub: name, body: project },
    { k: 'program', name: tx('Program'), sub: tx('for all projects'), body: program },
    { k: 'versions', name: tx('Versions'), sub: tx('copies of the script'), body: versions },
  ])));
}
/* The language is read before the page is drawn, so a change loads the window again – never while something plays. */
const LANG_RELOAD = { go: () => { const u = new URL(location.href); u.searchParams.delete('lang'); location.replace(u); } };
async function setLang(code) {
  if (!LANGS[code] || (code === LANG && code === prefs.lang)) return;
  prefs.lang = code;
  await savePrefs(true);
  if (live.state === 'running' || playing.size) return toast(tx('Something is playing – the language changes when you open the console again.'), false);
  LANG_RELOAD.go();
}
async function openBackups() {
  let list = [];
  try { list = await (await fetch(withP('/api/backups'))).json(); } catch {}
  const parse = n => { const m = n.match(/show-(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)(?:-(.+))?\.json$/); return m ? { when: `${m[3]}.${m[2]}.${m[1]} ${m[4]}:${m[5]}:${m[6]}`, hm: `${m[4]}:${m[5]}`, label: m[7] || '' } : { when: n, hm: n, label: '' }; };
  const lock = projLocked();
  const body = h('div', null,
    lock ? h('div', { class: 'note warn ver-lock' }, tx('View only. To restore one – ') + lockWhy() + '.') : null,
    h('div', { class: 'btns', style: 'margin:0 0 10px' },
      h('button', { class: 'sm', onclick: askSnapshot }, tx('Save a version now…')),
      h('button', { class: 'sm ghost', onclick: () => srv('/api/projects/reveal', { name: PROJECT, sub: 'Резервни копия' }).catch(e => toast(e.message, true)) }, tx('Open the folder'))),
    list.length ? null : h('div', { class: 'empty' }, tx('No copies yet.')),
    h('table', { class: 'mtable' }, list.slice(0, 80).map(n => {
      const b = parse(n);
      return h('tr', null, h('td', null, b.when), h('td', null, b.label ? h('b', null, b.label) : h('span', { class: 'dim' }, tx('automatic'))),
        h('td', null, h('button', { class: 'sm', onclick: async () => {
          const lk = projLocked(); if (lk) return toast(lk, true);
          if (!confirm(tx('Restore this version? The current one also stays in the backups.'))) return;
          const old = await (await fetch(withP('/api/backup/' + encodeURIComponent(n)))).json();
          pushUndo(); restoreSnapshot(JSON.stringify(old)); await save(); closeModal(); toast(tx('Restored the version from ') + (b.label || b.hm), false);
        } }, tx('Restore'))));
    })));
  openModal(tx('Versions – ') + (PROJECT || show.title), body, true);
}
function askSnapshot() {
  askName({ title: tx('Save a version'), label: tx('Name of the version'), value: tx('before the rehearsal'), ok: tx('Save'),
    note: tx('A copy of the script as it is now. It is never deleted by itself.'),
    run: async label => { await save(); return srv(withP('/api/backups/snapshot'), { label }); },
    after: () => { toast(tx('The version is saved'), false); openBackups(); }, back: openBackups });
}

/* ---------- проекти (по модела на Studio One / DaVinci Resolve / QLab) ----------
   Всеки проект е самостоятелна папка (сценарий.json + Аудио + Екран + Документи + Резервни копия).
   В „Шоу“ и докато нещо звучи проектите само се разглеждат. Програмата никога не трие проект. */
const PROJ = { nav: url => { location.href = url; } };          // точка за подмяна в тестовете
async function srv(path, body, method = 'POST') {
  if (window.__srvMock) return window.__srvMock(path, body, method);
  if (TEST && method !== 'GET') throw new Error(tx('In test mode nothing is saved'));
  const blob = body instanceof Blob;
  const r = await fetch(path, method === 'GET' ? {} : { method, headers: blob ? {} : { 'Content-Type': 'application/json' }, body: blob ? body : JSON.stringify(body || {}) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok === false) throw new Error(j.error || tx('error ') + r.status);
  return j;
}
const fmtSize = b => b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b >= 1e6 ? Math.round(b / 1e6) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB';
function fmtWhen(t) {
  const d = new Date(t * 1000), now = new Date(), hm = d.toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return tx('today ') + hm;
  if (d.toDateString() === new Date(now - 864e5).toDateString()) return tx('yesterday ') + hm;
  return d.toLocaleDateString(LOCALE, { day: 'numeric', month: 'long', year: d.getFullYear() !== now.getFullYear() ? 'numeric' : undefined }) + ' ' + hm;
}
const prettyPath = p => p.replace(/^\/Users\/[^/]+\/Documents\//, tx('Documents/')).split('/').filter(Boolean).join(' › ');
const lockWhy = () => !editing() ? tx('in “Edit” (⌘E)') : tx('stop first (Esc)');   // кратко: кога може да се върне версия
function projLocked() {
  if (!editing()) return tx('Switch to “Edit” (⌘E). In “Show” the projects are locked.');
  if (playing.size || ['running', 'fading'].includes(transportState())) return tx('Stop first (Esc) – the show is running.');
  return '';
}
function askName({ title, label, value = '', ok, note, run, after, back = openProjects }) {
  const inp = h('input', { type: 'text', value, maxlength: 80 });
  const err = h('div', { class: 'note warn', style: 'display:none' });
  const go = async () => {
    const v = inp.value.trim(); if (!v) { inp.focus(); return; }
    btn.disabled = true;
    try { const j = await run(v); await after(j.name || v); }
    catch (e) { err.textContent = e.message; err.style.display = ''; btn.disabled = false; }
  };
  const btn = h('button', { class: 'primary', onclick: go }, ok);
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
  openModal(title, h('div', { class: 'ask' }, F(label, inp), note ? h('div', { class: 'note' }, note) : null, err,
    h('div', { class: 'btns' }, btn, h('button', { class: 'ghost', onclick: back }, tx('Back')))));
  setTimeout(() => { inp.focus(); inp.select(); }, 30);
}
function projDone(name, msg) {
  openModal(tx('Projects'), h('div', null, h('p', null, msg),
    h('div', { class: 'btns' }, h('button', { class: 'primary', onclick: () => projOpen(name) }, tx('Open “') + name + tx('”')),
      h('button', { class: 'ghost', onclick: openProjects }, tx('To the projects')))));
}
async function projOpen(name) {
  const why = projLocked(); if (why) return toast(why, true);
  try {
    if ($('#saveState').textContent === tx('saving…')) { clearTimeout(saveTimer); await save(); }
    await srv('/api/projects/open', { name });
    PROJ.nav('/');
  } catch (e) { toast(tx('It did not open: ') + e.message, true); }
}
async function projArchive(name, btn) {
  const txt = btn.textContent; btn.disabled = true; btn.textContent = tx('Archiving…');
  try { const j = await srv('/api/projects/archive', { name }); toast(tx('The archive is ready (') + fmtSize(j.size) + '): ' + j.file.split('/').pop(), false); }
  catch (e) { toast(tx('The archive failed: ') + e.message, true); }
  btn.disabled = false; btn.textContent = txt;
}
async function projImport(file) {
  try {
    toast(tx('Importing “') + file.name + tx('”…'), false);
    const j = await srv('/api/projects/import?name=' + encodeURIComponent(file.name), file, 'PUT');
    projDone(j.name, tx('The project “') + j.name + tx('” is imported.'));
  } catch (e) { toast(tx('The import failed: ') + e.message, true); }
}
async function openProjects() {
  let data;
  try { data = await srv('/api/projects', null, 'GET'); } catch (e) { return toast(tx('Cannot read the projects: ') + e.message, true); }
  const why = projLocked(), dis = !!why;
  const row = p => {
    const cur = p.name === PROJECT;
    const info = [p.cues == null ? p.error : p.cues + tx(' cues'), p.audioFiles + tx(' audio (') + fmtSize(p.audioBytes) + ')', tx('changed ') + fmtWhen(p.modified)].join(' · ');
    return h('div', { class: 'proj' + (cur ? ' cur' : ''), 'data-name': p.name },
      h('div', { class: 'proj-main' },
        h('div', { class: 'proj-name' }, p.name, cur ? h('span', { class: 'tag' }, tx('OPEN')) : null),
        h('div', { class: 'proj-info' }, info)),
      h('div', { class: 'proj-btns' },
        cur ? null : h('button', { class: 'sm primary', disabled: dis, onclick: () => projOpen(p.name) }, tx('Open')),
        h('button', { class: 'sm', disabled: dis, title: tx('A full copy – with the sound and the pictures, without the history'), onclick: () => askName({
          title: tx('Copy of “') + p.name + tx('”'), label: tx('Name of the copy'), value: p.name + tx(' – copy'), ok: tx('Make a copy'),
          note: tx('Everything is copied: the cues, the sound, the pictures and the documents. The backups are not.'),
          run: name => srv('/api/projects/new', { name, copyFrom: p.name }), after: name => projDone(name, tx('The copy “') + name + tx('” is ready.')) }) }, tx('Copy…')),
        h('button', { class: 'sm', disabled: dis, onclick: () => askName({
          title: tx('Rename “') + p.name + tx('”'), label: tx('New name'), value: p.name, ok: tx('Rename'),
          note: tx('The folder’s name changes. The sound and the pictures stay inside.'),
          run: to => srv('/api/projects/rename', { name: p.name, to }),
          after: name => { if (cur) { PROJECT = name; PROJ.nav('/'); } else openProjects(); } }) }, tx('Rename…')),
        h('button', { class: 'sm', onclick: () => srv('/api/projects/reveal', { name: p.name }).catch(e => toast(e.message, true)) }, tx('In Finder')),
        h('button', { class: 'sm', title: tx('The whole project in one .zip (to move it or to archive it)'), onclick: e => projArchive(p.name, e.currentTarget) }, tx('Archive .zip'))));
  };
  const fileIn = h('input', { type: 'file', accept: '.zip,application/zip', style: 'display:none' });
  fileIn.addEventListener('change', () => { if (fileIn.files[0]) projImport(fileIn.files[0]); });
  openModal(tx('Projects'), h('div', { class: 'projects' },
    why ? h('div', { class: 'note warn' }, tx('The projects can only be viewed now. ') + why) : null,
    h('div', { class: 'btns', style: 'margin-top:0' },
      h('button', { class: 'primary', disabled: dis, onclick: () => askName({
        title: tx('New project'), label: tx('Name (for example “Easter 2027”)'), ok: tx('Create'),
        note: tx('The new project is empty – only the layers come from “') + (PROJECT || show.title) + tx('”. The output, Master and the ProPresenter address belong to the program – they apply to it too.'),
        run: name => srv('/api/projects/new', { name }), after: name => projDone(name, tx('The project “') + name + tx('” is created.')) }) }, tx('+ New project')),
      h('button', { disabled: dis, onclick: () => fileIn.click(), title: tx('A project from a .zip archive (for example from another computer)') }, tx('Import an archive…')), fileIn,
      h('span', { class: 'spacer' }),
      h('button', { class: 'sm ghost', onclick: () => srv('/api/projects/reveal', {}).catch(e => toast(e.message, true)) }, tx('The projects folder'))),
    h('div', { class: 'proj-list' }, data.projects.map(row)),
    h('div', { class: 'note' }, tx('Each project is a separate folder in '), h('code', null, prettyPath(data.root)), tx(' with '), h('b', null, 'сценарий.json'), tx(' and folders '),
      h('b', null, 'Аудио'), tx(' (music, voices, songs, recordings of the children), '), h('b', null, 'Екран'), tx(' (pictures and videos for ProPresenter), '),
      h('b', null, 'Документи'), tx(' and '), h('b', null, 'Резервни копия'), tx('. Files added in the console are copied into the project, so it is complete: it can be copied, archived and moved. '),
      tx('The program never deletes projects – an old one is deleted by hand in Finder.'))), true);
}

/* ---------- какво още липсва ---------- */
/* „1 файл“, „3 файла“; 0 → '' (не се показва) */
const plural = (n, one, many) => n ? n + ' ' + (n === 1 ? one : many) : '';
function renderReady() {
  const r = readiness();
  const n = k => r.filter(x => x.kind === k).length;
  chip($('#readyPill'), r.length ? 'warn' : 'ok',
    r.length ? tx('Missing: ') + [plural(n('rec'), tx('file'), tx('files')), plural(n('pp'), tx('picture'), tx('pictures')), plural(n('backup'), tx('backup'), tx('backups')), plural(n('end'), tx('end'), tx('ends'))].filter(Boolean).join(' · ') : tx('Everything is ready'),
    tx('Click – what is left to prepare'));
}
function openReady() {
  const r = readiness();
  const groups = [['rec', tx('Audio files')], ['pp', tx('Pictures on the wall')], ['backup', tx('Backup recordings')], ['end', tx('End of the cue')]];
  const body = h('div', null, r.length ? h('div', { class: 'note' }, tx('Click a row – opens the block to fill in.')) : h('div', { class: 'empty' }, tx('Nothing is missing.')),
    groups.map(([k, t]) => { const list = r.filter(x => x.kind === k); return list.length ? [h('h3', null, t + ' – ' + list.length),
      h('table', { class: 'mtable' }, list.map(x => h('tr', { style: 'cursor:pointer', onclick: () => { if (!editing()) setMode('edit'); selectCue(x.ci); sel.item = x.id; closeModal(); renderAll(); } }, h('td', { class: 'dim', style: 'white-space:nowrap' }, x.where), h('td', null, x.what))))] : null; }));
  openModal(tx('What is left to prepare'), body, true);
}

/* ---------- помощ ---------- */
function openHelp() {
  const k = (keys, what) => h('tr', null, h('td', null, h('kbd', null, keys)), h('td', null, what));
  const T = (...rows) => h('table', { class: 'keys' }, ...rows);
  openModal(tx('Help'), h('div', { class: 'help' },
    h('div', { class: 'btns', style: 'margin:0 0 6px' },
      h('button', { class: 'sm', disabled: isRunning(), onclick: () => startTour('intro') }, tx('Getting started (tour)')),
      h('button', { class: 'sm', disabled: isRunning(), onclick: () => startTour('news') }, tx('What’s new'))),
    SEC(tx('Live'), T(
      k('Enter', tx('GO – starts NEXT')),
      k(tx('Space'), tx('Pause / resume (when nothing is running – GO)')),
      k('Esc', tx('STOP – everything fades out, a video that plays once stops too; once more – at once')),
      k(tx('Esc after STOP'), tx('This cue again; then the start, with a black wall (fast tapping only stops)')),
      k('↑ ↓ ← →', tx('Changes NEXT (in Edit ← → move the selected block)')),
      k('B', tx('The backup recording of the current line')),
      k('Home', tx('To the start, when stopped (in Show – twice)')),
      k(tx('the ruler'), tx('Paused: click – goes there and waits for Space. While playing: drag the moving line or double-click')))),
    SEC(tx('Prompter and wall'), T(
      k(tx('in the prompter'), tx('Enter, Space, Esc and B work as they do here; ← → and ↑ ↓ change NEXT')),
      k(tx('“Next”'), tx('On the prompter – the next line from NEXT onwards')),
      k(tx('the wall'), tx('If ProPresenter or the picture window disappears and comes back, the console shows the right picture again by itself')),
      k(tx('Pictures'), tx('The console’s own window, without ProPresenter: Settings → Project → Wall. Drag it to the hall’s screen, F – full screen')),
      k('Stage 75"', tx('Each line shows its own slide – only while the Look for the play is on (Settings)')),
      k(tx('the screens'), tx('The first GO sets the Look and the layout for the play; back at the start, the earlier ones return')),
      k(tx('▴ Timeline'), tx('In Show the timeline is hidden; the button below opens it (remembered)')))),
    SEC(tx('What you see'), T(
      k(tx('NOW'), tx('Top left – the running cue, with its clock and its strip')),
      k(tx('NEXT'), tx('A quiet row under NOW – starts on GO (soft yellow); “by hand” – chosen with ↑ ↓')),
      k(tx('the list'), tx('Follows the play by itself – the current cue stays in the upper 2/3, with more below it')),
      k(tx('◇ Action'), tx('Between the lines in NOW: “now” once the line before it starts; stays until the change')),
      k('19 · 5.3', tx('Cue 19 = scene 5, cue 3')),
      k(tx('the icon'), tx('At the end: waits for GO · by itself to the next one · to cue N · from the start')),
      k(tx('the rails'), tx('A layer that continues: dot – starts, line – continues, circle – stops')),
      k(tx('colors'), airColors() ? tx('Red – runs, GO; green – STOP, ready; orange – a problem; yellow – next; blue – selected; soft – layer')
        : tx('Green – runs, GO, ready; red – STOP, a problem; yellow – next; blue – selected; soft – layer')))),
    SEC(tx('Layers and sound'), T(
      k(tx('layer'), tx('A row on the timeline: sound, screen (pictures and videos) or text')),
      k(tx('eye'), tx('Hides the layer from the wall or the prompter; the speaker mutes it (in Show – twice)')),
      k(tx('video ↻'), tx('Loops like a picture until something replaces it; without ↻ – once')),
      k(tx('double-click'), tx('On a cue in the list – makes it NEXT; a single click only shows it while the play is running')),
      k('◂ ▸', tx('Folds and opens the side panels; drag their edge, double-click – as it was')),
      k(tx('video sound'), tx('Heard from ProPresenter; turned off there: right-click → Inspector → Audio')),
      k('→', tx('Continues in the next cues until replaced; without → it stops on GO')),
      k('dB', tx('Level of this sound in the cue; double-click – 0 dB; the speaker mutes it')),
      k(tx('faders'), tx('Drag or scroll with the mouse over them – they work at once and last as long as the cue')))),
    SEC(tx('Edit (⌘E)'), T(
      k(tx('dragging'), tx('Cue – reorder · block – in time, to another layer or onto a cue')),
      k(tx('double-click'), tx('In an empty place of a layer – new block')),
      k('← →', tx('Moves the selected block (Shift – by 0.01 s); without a block – changes NEXT')),
      k('Delete', tx('Deletes the block')),
      k(tx('“end”'), tx('The little flag above the timeline: drag – end by hand; double-click – by the blocks again')),
      k('+ ◇', tx('In NOW: an action after the line – write right there, ↑ ↓ move it; it is not on the timeline')),
      k(tx('wheel'), tx('Over the ruler – zoom (⌘ + wheel – anywhere)')),
      k('⌘Z / ⇧⌘Z', tx('Undo / redo')),
      k(tx('right-click'), tx('Menu of a cue, block or layer')),
      k(tx('Projects'), tx('New, copy, archive – in Edit, when nothing is playing')),
      k(tx('Settings'), tx('Tabs: “Project” – only for it; “Program” – for all projects; “Versions”')),
      k(tx('Language'), tx('Settings → Program: English or Bulgarian, for this computer')),
      k(tx('From the computer…'), tx('Sound from anywhere: copied into the project, first asks about the disk space')),
      k(tx('New file…'), tx('Picture or video: drop it into the ProPresenter playlist – the console offers it')),
      k(tx('Screens'), tx('What is on the wall and on stage now; top right. Drag a picture – move; edge or corner – size')),
      k(tx('old server'), tx('After an update: open the console again from its icon – the server restarts by itself')))),
    h('div', { class: 'help-layers' }, ...show.layers.map(l => h('b', { style: 'margin-right:10px;font-weight:600;color:' + layerColor(l) }, layerGlyph(l) + ' ' + l.name)))));
}
