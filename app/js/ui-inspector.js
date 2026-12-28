'use strict';
/* =====================================================================
   ui-inspector.js – панелът „Свойства“ (само в режим „Редакция“):
   свойства на стъпка / елемент / слой, връзки (докъде звучи всеки слой, кога се сменя екранът),
   операции върху стъпки (нова, дублирай, премести, изтрий) и слоеве (нов, дублирай, преименувай, цвят, премести, изтрий).
   ===================================================================== */

/* ---------- полета, вързани директно към сценария (с ⌘Z) ---------- */
function bind(el, obj, key, type = 'text', after) {
  let snap = null;
  el.addEventListener('focus', () => { snap = JSON.stringify(show); });
  const apply = () => {
    let v = type === 'num' ? parseFloat(el.value) : type === 'bool' ? el.checked : el.value;
    if (type === 'num' && !isFinite(v)) return;
    if (obj[key] === v) return;
    if (!snap) snap = JSON.stringify(show);
    obj[key] = v;
    scheduleSave(); renderTimeline(); renderCueList(); renderLive(); renderTop();
    if (after) after(v);
  };
  el.addEventListener(type === 'bool' || el.tagName === 'SELECT' || el.type === 'range' ? 'change' : 'input', apply);
  if (el.type === 'range') el.addEventListener('input', () => { const s = el.parentElement.querySelector('span'); if (s) s.textContent = Math.round(el.value * 100) + '%'; });
  el.addEventListener('change', () => { if (snap && snap !== JSON.stringify(show)) pushUndo(snap); snap = null; });
  return el;
}
/* Полета в „Свойства“ – един модел за стъпка, слой и блок (docs/ПРАВИЛА – дизайн и текст.md):
   етикет (≤ 2 думи) вляво, поле вдясно; обяснението – в подсказка на етикета (title), не в текст под полето. */
const F = (label, el, tip, cls) => h('div', { class: 'f' + (cls ? ' ' + cls : '') }, h('label', { title: tip || null }, label), el);
const FS = (label, el, tip) => F(label, el, tip, 'stack');                       // етикет отгоре (текст, списък)
const hintLine = t => t ? h('div', { class: 'hint-line' }, t) : null;          // едно кратко изречение – последствие от избора
/* „Още“ – рядко ползваното; помни се отворено ли е (за всеки вид) */
function MORE(key, ...kids) {
  const d = h('details', { class: 'more' }, h('summary', null, tx('More')), ...kids);
  d.open = localStorage.getItem('scenka.more.' + key) === '1';
  d.addEventListener('toggle', () => localStorage.setItem('scenka.more.' + key, d.open ? '1' : ''));
  return d;
}
const row2 = (...pairs) => h('div', { class: 'f row' }, pairs.map(([l, e]) => h('div', null, h('label', null, l), e)));
const num = (obj, key, def, step = 0.5, min = 0) => bind(h('input', { type: 'number', step, min, value: obj[key] ?? def }), obj, key, 'num');
const secs = (obj, key, def, step = 0.5) => h('span', { class: 'num-u' }, num(obj, key, def, step), h('span', null, tx('s')));
const chk = (obj, key, label, def = false, after) => h('label', { class: 'chk' }, bind(h('input', { type: 'checkbox', checked: obj[key] ?? def, 'data-k': key }), obj, key, 'bool', after), label);
const vol = (obj, key = 'vol') => h('div', { class: 'rangeval' }, bind(h('input', { type: 'range', min: 0, max: 1.5, step: 0.01, value: obj[key] ?? 1 }), obj, key, 'num'), h('span', null, Math.round((obj[key] ?? 1) * 100) + '%'));
function fileSelect(obj, key, folderHint) {
  const s = h('select');
  s.append(h('option', { value: '' }, tx('— choose a file —')));
  const groups = {};
  for (const m of media) { const g = m.path.includes('/') ? m.path.split('/')[0] : tx('Other'); (groups[g] ||= []).push(m); }
  const order = Object.keys(groups).sort((a, b) => (b === folderHint) - (a === folderHint) || a.localeCompare(b));
  for (const g of order) {
    const og = h('optgroup', { label: folderName(g) });
    for (const m of groups[g]) og.append(h('option', { value: m.path }, baseName(m.path) + (durations[m.path] ? '  (' + fmtClock(durations[m.path]) + ')' : '')));
    s.append(og);
  }
  if (obj[key] && !media.some(m => m.path === obj[key])) s.append(h('option', { value: obj[key] }, tx('⚠ missing: ') + obj[key]));
  s.value = obj[key] || '';
  return h('div', { class: 'filepick' }, bind(s, obj, key, 'text', () => renderInspector()),
    h('button', { class: 'sm' + (obj[key] ? '' : ' primary'), title: tx('A file from anywhere on the computer.\nIt is copied into the project – you are asked first.'), onclick: async () => {
      const [path] = await copyIn(await pickFiles(), folderHint);
      if (path) { edit(() => { obj[key] = path; }); renderAll(); }
    } }, tx('From the computer…')));
}
const SEC = (title, ...kids) => h('div', { class: 'sec' }, h('div', { class: 'sec-h' }, title), ...kids);
const cueLink = (k, text) => h('a', { class: 'link', href: '#', onclick: e => { e.preventDefault(); selectCue(k); } }, text || (k + 1) + '. ' + show.cues[k].name);
const nameOf = it => it ? tx('“') + (it.type === 'pp' ? (it.targetName || it.hint || tx('picture')) : (it.label || baseName(it.file) || tx('music'))) + tx('”') : '';
/* Докъде действа елемент, който „остава“ (звук в слой, който продължава / картина на екрана) */
function spanOf(it, key) {
  const ctxList = showContext();
  const ci = show.cues.findIndex(c => c.items.includes(it));
  const at = (k, x) => key === 'screen' ? ctxList[k][x].screen : (ctxList[k][x].audio[it.layer] || {}).it;
  let k = ci;
  while (k < show.cues.length && at(k, 'end') === it) k++;
  return { from: ci, last: k - 1, stopCue: k < show.cues.length ? k : null };
}
function stopReason(k, key, layerId) {
  const c = show.cues[k];
  if (key === 'screen' && !isCarry(layerById(layerId))) return tx('the layer does not continue');
  if (key === 'screen' && (c.stopLayers || []).includes(layerId)) return tx('cleared on GO');
  if (key !== 'screen') {
    if ((c.stopLayers || []).includes(layerId)) return tx('the layer stops there (silence)');
    const e = sortItems(c.items).find(i => i.layer === layerId && (i.type === 'audio' || i.type === 'fade'));
    if (!e) return '';
    return e.type === 'audio' ? tx('replaced by ') + nameOf(e) : tx('there is a “Stop” there');
  }
  const e = wallItems(c)[0];
  return e ? (e.action === 'media' ? tx('replaced by ') + nameOf(e) : tx('the screen is cleared')) : '';
}
/* „Спира“: докато не се смени (както винаги) или при GO на избрана стъпка – записва се в нея (cue.stopLayers).
   Дава само стъпките, до които този звук / тази картина стига. */
function stopPicker(it) {
  const scr = it.type === 'pp', ci = show.cues.findIndex(c => c.items.includes(it));
  const own = c => scr ? wallItems(c) : sortItems(c.items).filter(i => i.layer === it.layer && (i.type === 'audio' || i.type === 'fade'));
  if (own(show.cues[ci]).pop() !== it || !isCarry(layerOf(it))) return null;
  let end = ci + 1; while (end < show.cues.length && !own(show.cues[end]).length) end++;
  if (end < show.cues.length && own(show.cues[end])[0].start >= 0.05) end++;      // там се сменя по-късно – може да спре още при GO
  const ks = []; for (let k = ci + 1; k < end; k++) ks.push(k);
  if (!ks.length) return null;
  const s = h('select', { 'data-k': 'stopAt' }, h('option', { value: '' }, tx('when it is replaced')), ks.map(k => h('option', { value: k }, tx('on GO of ') + (k + 1) + '. ' + show.cues[k].name)));
  const at = ks.find(k => (show.cues[k].stopLayers || []).includes(it.layer));
  s.value = at == null ? '' : String(at);
  s.addEventListener('change', () => edit(() => {
    for (const k of ks) show.cues[k].stopLayers = (show.cues[k].stopLayers || []).filter(x => x !== it.layer);
    if (s.value !== '') show.cues[+s.value].stopLayers.push(it.layer);
  }));
  return F(tx('Stops'), s, tx('Carries through the cues until then'));
}
function linksView(it) {
  const key = it.type === 'pp' ? 'screen' : 'audio';
  if (!layerOn(layerOf(it))) return hintLine(key === 'screen' ? tx('The layer is hidden – it does not reach the wall.') : tx('The layer is muted.'));
  if (key === 'audio' && !isCarry(layerOf(it))) return hintLine(tx('Fades out on GO.'));
  const sp = spanOf(it, key);
  if (sp.last < sp.from) return hintLine(tx('Stops within the same cue.'));
  const what = key === 'audio' ? tx('Plays') : tx('Stays on screen');
  return h('div', { class: 'links' },
    h('div', null, what + tx(' in cues '), cueLink(sp.from, String(sp.from + 1)), sp.last > sp.from ? ['–', cueLink(sp.last, String(sp.last + 1))] : null, '.'),
    sp.stopCue != null ? h('div', null, tx('Stops in '), cueLink(sp.stopCue), ' – ' + stopReason(sp.stopCue, key, it.layer) + '.') : h('div', { class: 'dim' }, tx('Stays until the end of the play.')));
}
function renderInspector() {
  const box = $('#insp'); box.innerHTML = '';
  const cue = curCue();
  if (!cue) { box.append(h('div', { class: 'empty' }, tx('Add a cue on the left.'))); return; }
  const it = cue.items.find(i => i.id === sel.item);
  if (!it) {
    const L = layerById(sel.layer);
    return L ? renderLayerInspector(box, L) : renderCueInspector(box, cue);
  }
  const T = TYPES[it.type], L = layerOf(it), carry = isCarry(L);
  const sub = (L ? layerGlyph(L) + ' ' + L.name : '') + (it.type === 'audio' ? (carry ? tx(' · continues') : tx(' · fades out on GO')) : '');
  box.append(h('div', { class: 'insp-head' },
    h('button', { class: 'xs', onclick: () => { sel.item = null; sel.layer = null; renderAll(); } }, tx('‹ Cue ') + (sel.cue + 1)),
    h('div', { class: 'insp-t' },
      h('h3', null, h('span', { class: 'g', style: 'color:' + layerColor(L) }, itemGlyph(it)), it.type === 'audio' ? (carry ? tx('Sound that continues') : tx('Sound')) : T.long),
      h('div', { class: 'insp-sub' }, sub))));
  const start = () => F(tx('Start','check'), secs(it, 'start', 0, 0.01), tx('Seconds after the cue’s GO'));
  const name = ph => F(tx('Name'), bind(h('input', { type: 'text', value: it.label || '', placeholder: ph }), it, 'label'), tx('Optional – otherwise the file’s name is shown'));
  const lvl = () => F(tx('Level'), levelRow(it), tx('The level is for this sound in this cue'));
  const cut = () => [F(tx('From'), secs(it, 'from', 0, 1), tx('Plays the file from this second')), F(tx('To'), secs(it, 'to', 0, 1), tx('Stops at this second; 0 – to the end'))];
  switch (it.type) {
    case 'audio':
      if (carry) box.append(
        SEC(tx('Sound'), F(tx('File'), fileSelect(it, 'file', 'Музика')), name(tx('e.g. Music 2 – gentle')), lvl(),
          chk(it, 'loop', tx('Loops'), true, () => renderInspector()),
          hintLine(it.loop === false ? tx('Once – the cue waits for it to finish; then it does not start again.') : tx('Looping – it plays until something replaces it.'))),
        SEC(tx('Time'), start(), F(tx('Fade in'), secs(it, 'fadeIn', show.settings.crossfade), tx('Crossfade from the previous sound in the layer')), F(tx('Fade out'), secs(it, 'fadeOut', 3), tx('When something stops or replaces it'))),
        SEC(tx('Continues'), linksView(it), stopPicker(it), L.duck ? hintLine(tx('Gets quieter under a voice or a line.')) : null),
        MORE('audio', ...cut(), F(tx('Layer'), layerSelect(it))));
      else box.append(
        SEC(tx('Sound'), F(tx('File'), fileSelect(it, 'file', 'Гласове')), name(tx('e.g. Narrator – opening')),
          FS(tx('Text'), bind(h('textarea', { rows: 2, value: it.text || '' }), it, 'text'), tx('What is heard – shown in NOW')), lvl()),
        SEC(tx('Time'), start(), F(tx('Fade in'), secs(it, 'fadeIn', 0), tx('Smooth start')), F(tx('Fade out'), secs(it, 'fadeOut', 0), tx('Fade-out at the end of the file')), linksView(it)),
        MORE('voice', ...cut(), F(tx('Layer'), layerSelect(it))));
      break;
    case 'fade':
      box.append(SEC(tx('Stopping'), F(tx('Layer'), layerSelect(it), tx('The sound playing in this layer stops')), F(tx('Fade out'), secs(it, 'fade', 3)), start(),
        hintLine(tx('The length can also be changed by dragging the right edge.'))));
      break;
    case 'line':
      box.append(
        SEC(tx('Line'), F(tx('Who'), bind(h('input', { type: 'text', value: it.who || '', placeholder: tx('e.g. Mary') }), it, 'who')),
          FS(tx('Text'), bind(h('textarea', { rows: 3, value: it.text || '' }), it, 'text'), tx('Shown on the prompter')),
          chk(it, 'duck', tx('Makes the music quieter'), true)),
        SEC(tx('Time'), start()),
        SEC(tx('Backup recording'), F(tx('File'), fileSelect(it, 'backup', 'Деца (бекъп)'), tx('Optional – the children speak into a microphone')), it.backup ? lvl() : null,
          hintLine(tx('Plays only with “Play the recording” or B.'))),
        MORE('line', F(tx('Layer'), layerSelect(it))));
      break;
    case 'action':
      box.append(
        SEC(tx('Action'), FS(tx('What happens'), bind(h('textarea', { rows: 6, value: it.text || '', placeholder: tx('e.g. wait until Joseph wakes up – then GO') }), it, 'text'),
          tx('Write freely – it stays in NOW between the lines until the change')), hintLine(tx('Starts nothing. Place: ↑ ↓ in NOW (Edit).'))),
        MORE('action', F(tx('Layer'), layerSelect(it))));
      break;
    case 'pp':
      renderPPInspector(box, it);
      box.append(SEC(tx('Time'), start()));
      if (PP_STATE.includes(it.action)) box.append(SEC(tx('Stays'), linksView(it), it.action === 'media' ? stopPicker(it) : null));
      box.append(MORE('pp', F(tx('Layer'), layerSelect(it))));
      break;
  }
  box.append(h('div', { class: 'btns' },
    it.type === 'action' ? null : h('button', { class: 'sm', disabled: !ctx, title: tx('Play only this block now – it is heard in the hall'), onclick: () => testItem(it) }, tx('▶ Try it')),   // действието не пуска нищо
    h('button', { class: 'sm', onclick: () => duplicateItem(cue, it) }, tx('Duplicate')),
    h('span', { class: 'spacer' }),
    h('button', { class: 'sm danger', onclick: () => deleteItem(cue, it) }, tx('Delete'))));
}
const nBlocks = c => c.items.filter(i => i.type !== 'action').length;
function duplicateItem(cue, it) {
  const c = JSON.parse(JSON.stringify(it)); c.id = uid(); if (it.type !== 'action') c.start = +(it.start + 1).toFixed(1);
  edit(() => cue.items.push(c), { render: false }); sel.item = c.id; renderAll();
}
function deleteItem(cue, it) {
  edit(() => {
    if (isScriptRow(it)) {                         // действията след изтрития ред остават на мястото си – след реда преди него
      const rows = scriptRows(cue), k = rows.indexOf(it), prev = k > 0 ? rows[k - 1].id : '';
      for (const a of cue.items) if (a.type === 'action' && a.after === it.id) a.after = prev;
    }
    cue.items = cue.items.filter(i => i !== it);
  }, { render: false }); sel.item = null; renderAll();
}
/* Сила на звук в стъпката: −∞ … +30 dB, пази се в самия блок (it.lvl); другаде същият файл има своя сила.
   Същият фейдър е в Свойства и в „Звучи сега“ (в Шоу и в Редакция – управление на живо, като пулт):
   звучи ли, се мени веднага; промяната се записва в проекта и ⌘Z я връща. Двоен клик – 0 dB. */
function levelFader(it, compact) {
  const f = itemFile(it);
  if (!f) return h('div', { class: 'hint-line flat' }, tx('choose a file first'));
  const id = it.id, q = CSS.escape(id), cur = () => findItem(id) || it;
  const inp = h('input', { type: 'range', min: DB_MIN, max: DB_MAX, step: 0.5, value: dbOf(itemLvl(it)), 'data-lvl': id, 'data-f': f,
    title: tx('Level of “') + baseName(f) + tx('” – only here, in this cue.\nFar left – no sound. Double-click – 0 dB.') });
  const lab = h('span', { class: 'lvl-v', 'data-lvlv': id, 'data-fv': f }, fmtDb(itemLvl(it)));
  let snap = null;
  const begin = () => { if (!snap) snap = JSON.stringify(show); };
  const set = db => {
    const v = dbToVol(db), x = cur();
    if (v === fileVol(f)) delete x.lvl; else x.lvl = v;
    syncLevels();
    for (const e of document.querySelectorAll('input[data-lvl="' + q + '"]')) if (e !== inp) e.value = dbOf(v);
    for (const e of document.querySelectorAll('[data-lvlv="' + q + '"]')) e.textContent = fmtDb(v);
  };
  const commit = () => {
    lvlDrag = false;
    if (snap && snap !== JSON.stringify(show)) { pushUndo(snap); scheduleSave(); }
    snap = null;
    renderTimeline(); renderLive();
  };
  inp.addEventListener('pointerdown', () => { begin(); lvlDrag = true; window.addEventListener('pointerup', () => setTimeout(() => { if (lvlDrag) commit(); }, 0), { once: true }); });
  inp.addEventListener('focus', begin);
  inp.addEventListener('input', () => { begin(); set(+inp.value); });
  inp.addEventListener('change', commit);
  wheelRange(inp, 0.5);
  inp.addEventListener('dblclick', () => { begin(); inp.value = 0; set(0); commit(); });
  return h('div', { class: 'rangeval lvl' + (compact ? ' compact' : '') }, inp, lab);
}
/* Говорителчето на един звук: заглушава само него, в тази стъпка; звукът върви – времето не се мени. Докато сценката върви, иска второ натискане. */
function muteBtn(it) {
  const off = !!it.mute;
  return h('button', { class: 'lsw' + (off ? ' off' : ''), 'data-mute': it.id, 'aria-pressed': String(!off), style: '--c:' + layerColor(layerOf(it)),
    title: off ? tx('Muted in this cue\nClick – unmute') : tx('Click – mute only this sound'), onclick: e => { e.stopPropagation(); e.preventDefault(); toggleMute(it.id); } },
    h('span', { html: '<svg viewBox="0 0 24 24" aria-hidden="true">' + SW_SVG[off ? 'soundOff' : 'sound'] + '</svg>' }));
}
function toggleMute(id) {
  const it = findItem(id); if (!it) return;
  if (!it.mute && isRunning() && !armedTwice('mute-' + id, tx('Press again: mute “') + itemTitle(it) + tx('”.'))) return;
  const snap = JSON.stringify(show);
  if (it.mute) delete it.mute; else it.mute = true;
  pushUndo(snap); scheduleSave(); syncLevels();
  logLive((it.mute ? tx('Muted: ') : tx('Playing again: ')) + itemTitle(it));
  renderTimeline(); renderLive(); renderInspector();
}
const levelRow = it => h('div', { class: 'lvlrow' }, itemFile(it) ? muteBtn(it) : null, levelFader(it));
function testItem(it) {
  if (!ctx) return;
  if (it.type === 'line') return it.backup ? playBackup(it) : toast(tx('No backup recording'), true);
  if (it.type === 'pp') return ppCommand(it);
  if (it.type === 'fade') return stopLayer(it.layer, it.fade ?? 3);
  if (it.type === 'audio') return startLayerItem(it, isCarry(layerOf(it)) ? live.cue : -2);
}
/* Избор на слой за елемент (само слоеве от същия вид) */
function layerSelect(it) {
  const s = h('select', null, show.layers.filter(l => fitsLayer(it, l)).map(l => h('option', { value: l.id }, layerGlyph(l) + ' ' + l.name)));
  s.value = it.layer;
  return bind(s, it, 'layer', 'text', () => { if (it.type === 'audio' && typeof it.loop !== 'boolean') it.loop = isCarry(layerOf(it)); renderInspector(); });
}
/* „В края на стъпката“ – по модела на QLab (auto-follow, GoTo) и Prime (Flow / Trigger, повторение на секция) */
function endSection(cue, i) {
  const rerender = () => renderInspector();
  const es = h('select', null,
    h('option', { value: 'wait' }, tx('Waits for GO')),
    h('option', { value: 'next' }, tx('To the next one')),
    h('option', { value: 'goto' }, tx('To cue…')),
    h('option', { value: 'loop' }, tx('From the start')));
  es.value = cue.end || 'wait';
  const ae = autoEnd(cue), man = manualEnd(cue);
  const ein = h('input', { type: 'number', step: 0.5, min: END_MIN, value: man ? cue.endAt : '', placeholder: fmtT(ae.t) + (ae.unknown ? ' ?' : '') });
  ein.addEventListener('change', () => { const v = ein.value.trim(); setCueEnd(cue, v === '' || !isFinite(+v) ? null : +v); });
  const parts = [F(tx('End'), h('span', { class: 'num-u' }, ein, h('span', null, tx('s'))),
    tx('The “end” marker on the timeline. Empty – by the blocks.\nLater – silence; earlier – stops before the blocks finish.')),
    man ? h('div', { class: 'hint-line' }, tx('End set by hand. '), h('button', { class: 'sm', onclick: () => setCueEnd(cue, null) }, tx('By the blocks'))) : null,
    F(tx('Then'), bind(es, cue, 'end', 'text', rerender),
    tx('What happens at the “end” marker. By itself: when voices, a song, recordings or a video finish.\nLooping music and the picture stay. GO skips ahead at any time.'))];
  if (!cue.end || cue.end === 'wait') parts.push(hintLine(tx('Music and picture stay until GO.')));
  if (cue.end === 'goto') {
    const ts = h('select', null, h('option', { value: '' }, tx('– choose a cue –')),
      show.cues.map((c, k) => h('option', { value: c.id }, cueNum(k) + '. ' + c.name + (k === i ? tx(' (this one)') : ''))));
    ts.value = cue.endTarget || '';
    parts.push(F(tx('To cue'), bind(ts, cue, 'endTarget', 'text', rerender)));
  }
  if (cue.end === 'loop') parts.push(F(tx('Times in all'), num(cue, 'endTimes', 0, 1), tx('0 – until you press GO. The music does not break off; GO leaves the repeat.')),
    hintLine(tx('0 = until you press GO.')));
  if (cue.end && cue.end !== 'wait') {
    if (!man) parts.push(F(tx('Wait'), secs(cue, 'endDelay', 0), tx('Seconds of silence before going on (with an end set by hand – drag the marker)')));
    if (!hasEnd(cue)) parts.push(h('div', { class: 'note warn' }, tx('Nothing here finishes by itself – it will wait for GO.')));
  }
  return SEC(tx('At the end of the cue'), ...parts);
}
/* „Почва от секунда“ – само ако тук продължава видео от предишна стъпка, което върви веднъж */
function vidStartRow(n) {
  const v = vidFrom(n), cue = show.cues[n]; if (!v) return null;
  const on = !!cue.vidOn, from = tx('cue ') + (v.from + 1), linked = v.from === n - 1 && show.cues[n - 1].end === 'next';
  const cb = h('input', { type: 'checkbox', checked: on, 'data-k': 'vid-on', onchange: () => setVidStart(n, cb.checked) });
  const num = h('input', { type: 'number', min: 0, step: 0.5, value: on ? cue.vidAt : '', disabled: !on, 'data-k': 'vid-at', onchange: () => { if (num.value.trim() !== '' && isFinite(+num.value)) setVidStart(n, true, +num.value); else renderInspector(); } });
  return h('div', { class: 'vidrow' },
    h('div', { class: 'f-row' }, h('label', { class: 'chk', title: tx('Started directly, the cue moves the video to this second.\nReached from the previous cue, the video simply goes on.') }, cb, tx(' Starts from second')), num, h('span', { class: 'dim' }, tx('of the video'))),
    hintLine(!on ? tx('Started directly, the cue plays the video from the beginning.') : linked ? tx('The “end” of ') + from + tx(' is at this second too.') : tx('The video is from ') + from + '.'));
}
function renderCueInspector(box, cue) {
  const i = sel.cue, cx = showContext()[i];
  box.append(h('div', { class: 'insp-head' }, h('div', { class: 'insp-t' }, h('h3', null, tx('Cue ') + cueNum(i)),
    h('div', { class: 'insp-sub' }, (cue.scene ? cue.scene + ' · ' : '') + nBlocks(cue) + (nBlocks(cue) === 1 ? tx(' block') : tx(' blocks')) + ' · ' + fmtClock(stepLen(cue))))));
  box.append(SEC(tx('Cue'),
    F(tx('Name'), bind(h('input', { type: 'text', value: cue.name }), cue, 'name')),
    F(tx('Scene'), bind(h('input', { type: 'text', value: cue.scene || '', placeholder: tx('e.g. Scene 2 – Bethlehem'), list: 'sceneList' }), cue, 'scene'), tx('Cues with the same scene form one group')),
    h('datalist', { id: 'sceneList' }, [...new Set(show.cues.map(c => c.scene).filter(Boolean))].map(s => h('option', { value: s }))),
    FS(tx('Note'), bind(h('textarea', { rows: 3, value: cue.notes || '' }), cue, 'notes'), tx('For the operator')),
    hintLine(tx('The first sentence is shown large in Show.'))));
  // всеки слой, който продължава: какво идва от предишните стъпки и дали тук спира
  const rows = carryAudio().map(L => {
    const fromPrev = cx.prev.audio[L.id], stops = (cue.stopLayers || []).includes(L.id);
    const ms = h('select', { 'data-stop': L.id }, h('option', { value: '' }, tx('continues')), h('option', { value: 'stop' }, tx('stops on GO (silence)')));
    ms.value = stops ? 'stop' : '';
    ms.addEventListener('change', () => edit(() => {
      cue.stopLayers = (cue.stopLayers || []).filter(x => x !== L.id);
      if (ms.value === 'stop') cue.stopLayers.push(L.id);
    }));
    return h('div', { class: 'gorow' }, h('span', { class: 'g', style: 'color:' + layerColor(L) }, layerGlyph(L)), h('b', null, L.name + ': '),
      fromPrev ? h('span', null, nameOf(fromPrev.it), tx(' – from '), cueLink(fromPrev.from, tx('cue ') + (fromPrev.from + 1))) : h('span', { class: 'dim' }, tx('silence')),
      fromPrev || stops ? ms : null);
  });
  // стената: какво идва от преди и остава ли при GO (изчистването се пише в cue.stopLayers, както при звука)
  const sIn = cx.prev.screen, sL = layerOf(sIn);
  const ws = sIn && isCarry(sL) ? h('select', { 'data-stop': sL.id }, h('option', { value: '' }, tx('stays')), h('option', { value: 'stop' }, tx('cleared on GO'))) : null;
  if (ws) {
    ws.value = (cue.stopLayers || []).includes(sL.id) ? 'stop' : '';
    ws.addEventListener('change', () => edit(() => {
      cue.stopLayers = (cue.stopLayers || []).filter(x => x !== sL.id);
      if (ws.value === 'stop') cue.stopLayers.push(sL.id);
    }));
  }
  box.append(SEC(tx('On GO'),
    h('div', { class: 'links' }, ...rows,
      h('div', { class: 'gorow' }, h('span', { class: 'g', style: sL ? 'color:' + layerColor(sL) : null }, sIn ? itemGlyph(sIn) : '▭'), h('b', null, tx('Wall: ')),
        sIn ? h('span', null, nameOf(sIn), tx(' – from '), cueLink(cx.prev.screenFrom, tx('cue ') + (cx.prev.screenFrom + 1))) : h('span', { class: 'dim' }, tx('nothing')), ws)),
    vidStartRow(i)));
  box.append(endSection(cue, i));
  const blocks = cue.items.filter(i => i.type !== 'action');   // действията са в СЕГА, не във времето
  box.append(SEC(tx('Blocks (') + blocks.length + ')',
    ...sortItems(blocks).map(it => h('div', { class: 'irow', onclick: () => { sel.item = it.id; renderAll(); } },
      h('span', { class: 'g', style: 'color:' + layerColor(layerOf(it)) }, itemGlyph(it)), h('span', { class: 'dim t' }, fmt(it.start)), h('span', { class: 'n' }, itemTitle(it)))),
    blocks.length ? null : hintLine(tx('Empty – double-click the timeline or use the buttons above it.'))));
  box.append(h('div', { class: 'btns' },
    h('button', { class: 'sm', onclick: () => duplicateCue() }, tx('Duplicate')),
    h('button', { class: 'sm', onclick: () => moveCueTo(i, i - 1), disabled: i === 0 }, '↑'),
    h('button', { class: 'sm', onclick: () => moveCueTo(i, i + 2), disabled: i === show.cues.length - 1 }, '↓'),
    h('span', { class: 'spacer' }),
    h('button', { class: 'sm danger', onclick: () => deleteCue(i) }, tx('Delete the cue'))));
}
/* премества стъпка from на позиция to (индекс „преди коя стъпка“, 0..дължина) */
function moveCueTo(from, to) {
  if (to < 0 || to > show.cues.length || to === from || to === from + 1) return;
  const liveId = show.cues[live.cue]?.id, moved = show.cues[from];
  edit(() => {
    show.cues.splice(from, 1);
    const k = to > from ? to - 1 : to;
    show.cues.splice(k, 0, moved);
    // ако е пусната в друга сцена – взима нейното име
    const above = show.cues[k - 1], below = show.cues[k + 1];
    if ((!above || above.scene !== moved.scene) && (!below || below.scene !== moved.scene)) moved.scene = (above || below)?.scene || moved.scene;
  }, { render: false });
  live.cue = liveId ? show.cues.findIndex(c => c.id === liveId) : -1;
  sel.cue = show.cues.indexOf(moved); sel.item = null; syncStandby();
  renderAll();
}
function deleteCue(i) {
  const c = show.cues[i];
  if (!confirm(tx('Delete cue “') + c.name + tx('”? (⌘Z brings it back)'))) return;
  const liveId = show.cues[live.cue]?.id;
  edit(() => show.cues.splice(i, 1), { render: false });
  live.cue = liveId && liveId !== c.id ? show.cues.findIndex(x => x.id === liveId) : -1;
  fixSel(); syncStandby(); renderAll();
}
function duplicateCue() {
  const c = JSON.parse(JSON.stringify(curCue())); c.id = uid(); c.name += tx(' (copy)'); const ids = {}; c.items.forEach(i => { ids[i.id] = i.id = uid(); }); c.items.forEach(i => { if (i.type === 'action' && i.after) i.after = ids[i.after] || ''; });   // действията – след своите редове в копието
  const liveId = show.cues[live.cue]?.id;
  edit(() => show.cues.splice(sel.cue + 1, 0, c), { render: false });
  if (liveId) live.cue = show.cues.findIndex(x => x.id === liveId);
  sel.cue++; sel.item = null; syncStandby(); renderAll();
}
function addCue() {
  const prev = curCue();
  const c = { id: uid(), name: tx('New cue'), scene: prev?.scene || '', items: [] };
  const at = show.cues.length ? sel.cue + 1 : 0;
  const liveId = show.cues[live.cue]?.id;
  edit(() => show.cues.splice(at, 0, c), { render: false });
  if (liveId) live.cue = show.cues.findIndex(x => x.id === liveId);
  sel.cue = at; sel.item = null; syncStandby(); renderAll();
  setTimeout(() => { const i = $('#insp input'); if (i) { i.focus(); i.select(); } }, 30);
}

/* ------------------------------------------------------------------ слоеве: Свойства и действия
   Всичко по слоевете минава през edit() (⌘Z). Силата на аудио слой е управление на живо (show.settings.layerVol). */
/* Само маркира реда и показва Свойства – без да прерисува тайм-лайна (иначе двойният клик за преименуване не стига до реда) */
function selectLayer(id) {
  sel.layer = id; sel.item = null;
  $$('#timeline .lane[data-layer]').forEach(r => r.classList.toggle('sel', r.dataset.layer === id));
  $$('#timeline .blk.sel').forEach(b => b.classList.remove('sel'));
  renderInspector();
}
function renderLayerInspector(box, L) {
  const K = LAYER_KINDS[L.kind], i = show.layers.indexOf(L);
  const uses = show.cues.reduce((n, c) => n + c.items.filter(x => x.layer === L.id).length, 0);
  box.append(h('div', { class: 'insp-head' },
    h('button', { class: 'xs', onclick: () => { sel.layer = null; renderAll(); } }, tx('‹ Cue ') + (sel.cue + 1)),
    h('div', { class: 'insp-t' },
      h('h3', null, h('span', { class: 'g', style: 'color:' + layerColor(L) }, layerGlyph(L)), tx('Layer: ') + L.name),
      h('div', { class: 'insp-sub' }, K.glyph + ' ' + K.long + ' · ' + (uses ? uses + (uses === 1 ? tx(' block') : tx(' blocks')) : tx('empty'))))));
  const nm = bind(h('input', { type: 'text', value: L.name }), L, 'name');
  box.append(SEC(tx('Layer'), F(tx('Name'), nm), F(tx('Color'), colorSwatches(L)), L.kind === 'action' ? null : F(tx('On'), layerSwitch(L, true), tx('Live – works at once; ⌘Z does not change it'))));
  const carryOn = { audio: tx('plays until another sound or a “Stop” comes.'), screen: tx('the picture or video stays until something replaces it.'), text: tx('the line stays on the prompter until the next one.') };
  const carryOff = { audio: tx('fades out on GO.'), screen: tx('cleared at the next cue.'), text: tx('disappears at the next cue.') };
  const parts = [chk(L, 'carry', tx('Continues in the next cues'), false, () => renderInspector()), hintLine((L.carry ? tx('Yes – ') + carryOn[L.kind] : tx('No – ') + carryOff[L.kind]))];
  if (L.kind === 'audio') parts.push(
    F(tx('Level'), layerFader(L), tx('Level of the whole layer – live, also in “Playing now”')),
    chk(L, 'duck', tx('Gets quieter under a voice or a line'), false),
    chk(L, 'ducks', tx('Makes the others quieter'), false), hintLine(tx('The others are the layers with the tick above.')));
  box.append(SEC(tx('Behavior'), ...parts));
  box.append(h('div', { class: 'btns' },
    h('button', { class: 'sm', onclick: () => duplicateLayer(L) }, tx('Duplicate')),
    h('button', { class: 'sm', onclick: () => moveLayer(L, -1), disabled: i === 0 }, '↑'),
    h('button', { class: 'sm', onclick: () => moveLayer(L, 1), disabled: i === show.layers.length - 1 }, '↓'),
    h('span', { class: 'spacer' }),
    h('button', { class: 'sm danger', onclick: () => deleteLayer(L), disabled: !!uses, title: uses ? tx('First move or delete its blocks') : '' }, tx('Delete the layer'))));
}
/* Цветове: избор от приглушените (или „сам“ – първия свободен) */
function colorSwatches(L, after) {
  const set = c => edit(() => { L.color = ''; L.color = c || nextColor(); }, { render: false });   // '' – „сам“: първия свободен
  return h('div', { class: 'swatches' },
    LAYER_COLORS.map(c => h('button', { class: 'sw' + (L.color === c ? ' on' : ''), style: 'background:' + c, title: c, 'data-c': c, onclick: () => { set(c); after ? after() : renderAll(); } })),
    h('button', { class: 'xs sw-auto', title: tx('Automatic – the first free colour'), onclick: () => { set(''); after ? after() : renderAll(); } }, tx('automatic','color')));
}
/* ---------- изключване на слой (на живо) ----------
   Аудио – говорителче: заглушава се, но върви (времето не се мени). Екран – оченце: скрива се от стената. Текст – оченце: скрива се от суфльора.
   Един и същ бутон: в заглавката на слоя, в „Звучи сега“ и в Свойства. В Шоу (и докато върви) изключването иска второ натискане. */
const LAYER_SW = {
  audio: { on: tx('Plays'), off: tx('Muted'), hide: tx('Mute the layer'), show: tx('Unmute'), ic: ['sound', 'soundOff'] },
  screen: { on: tx('Shown'), off: tx('Hidden from the wall'), hide: tx('Hide from the wall'), show: tx('Show on the wall'), ic: ['eye', 'eyeOff'] },
  text: { on: tx('Shown'), off: tx('Hidden from the prompter'), hide: tx('Hide from the prompter'), show: tx('Show on the prompter'), ic: ['eye', 'eyeOff'] },
};
const SW_SVG = {
  eye: '<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M4 4l16 16M9.6 5.8A10 10 0 0 1 12 5.5C18.4 5.5 22 12 22 12a17 17 0 0 1-3 3.7M6.2 7.4C3.5 9.2 2 12 2 12s3.6 6.5 10 6.5a10 10 0 0 0 4.3-1"/>',
  sound: '<path d="M4 9.5v5h3.5l4.5 4v-13l-4.5 4zM15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/>',
  soundOff: '<path d="M4 9.5v5h3.5l4.5 4v-13l-4.5 4zM16 9.5l5 5M21 9.5l-5 5"/>',
};
function layerSwitch(L, words) {
  const W = LAYER_SW[L.kind], on = layerOn(L);
  return h('button', { class: 'lsw' + (on ? '' : ' off') + (L.spare ? ' spare' : '') + (words ? ' words' : ''), 'data-sw': L.id, 'aria-pressed': String(on), style: '--c:' + layerColor(L),
    title: tx('“') + L.name + tx('”: ') + (on ? W.on : W.off).toLowerCase() + tx('\nClick – ') + (on ? W.hide : W.show).toLowerCase(),
    onclick: e => { e.stopPropagation(); e.preventDefault(); toggleLayer(L); }, ondblclick: e => e.stopPropagation() },
    h('span', { html: '<svg viewBox="0 0 24 24" aria-hidden="true">' + SW_SVG[W.ic[on ? 0 : 1]] + '</svg>' }), words ? (on ? W.on : W.off) : null);
}
function toggleLayer(L) {
  L = layerById(L.id); if (!L) return;
  const on = layerOn(L);
  if (on && (!editing() || isRunning()) && !armedTwice('layer-' + L.id, tx('Press again: ') + LAYER_SW[L.kind].hide.toLowerCase() + tx(' – “') + L.name + tx('”.'))) return;
  setLayerOn(L, !on);
}
function setLayerOn(L, on) {
  if (layerOn(L) === on) return;
  if (on) delete show.settings.layerOff[L.id]; else show.settings.layerOff[L.id] = true;      // на живо – без ⌘Z
  if (L.kind !== 'text') { applyLevels(); updateDuck(); }          // екран: и звукът на видеото му от пулта
  if (L.kind === 'screen') wallSync(L, on);
  if (L.kind === 'text' && live.activeLine && layerOf(live.activeLine) === L) ppStage(live.activeLine);
  logLive(tx('Layer “') + L.name + tx('”: ') + (on ? LAYER_SW[L.kind].on : LAYER_SW[L.kind].off).toLowerCase());
  scheduleSave(); renderAll();
}
/* Сила на аудио слой: 0 … 150 % (като общия плъзгач); на живо, без отмяна */
function layerFader(L, compact) {
  const v = layerVol(L);
  const inp = h('input', { type: 'range', min: 0, max: 1.5, step: 0.01, value: v, 'data-lv': L.id, title: tx('Level of layer “') + L.name + tx('”') });
  const lab = h('span', { 'data-lvv': L.id }, Math.round(v * 100) + '%');
  inp.addEventListener('input', () => {
    show.settings.layerVol[L.id] = +inp.value; applyLevels();
    for (const e of document.querySelectorAll('input[data-lv="' + L.id + '"]')) if (e !== inp) e.value = inp.value;
    for (const e of document.querySelectorAll('[data-lvv="' + L.id + '"]')) e.textContent = Math.round(inp.value * 100) + '%';
  });
  inp.addEventListener('change', () => scheduleSave());
  wheelRange(inp, 0.02);                                   // колелцето – като плъзгачите в „Звучи сега“
  return h('div', { class: 'rangeval' + (compact ? ' compact' : '') }, inp, lab);
}
function addLayer(kind, after) {
  const L = makeLayer(kind);
  const at = after ? show.layers.indexOf(after) + 1 : show.layers.length;
  edit(() => show.layers.splice(at, 0, L), { render: false });
  sel.layer = L.id; sel.item = null; renderAll();
  return L;
}
function duplicateLayer(L) {
  const c = Object.assign({}, L, { id: uid(), name: uniqueLayerName(L.name + tx(' (copy)')), color: nextColor() }); delete c.spare;
  edit(() => {
    show.layers.splice(show.layers.indexOf(L) + 1, 0, c);
    if (L.kind === 'audio' && L.id in show.settings.layerVol) show.settings.layerVol[c.id] = show.settings.layerVol[L.id];
  }, { render: false });
  sel.layer = c.id; sel.item = null; renderAll();
  return c;
}
function moveLayer(L, d) {
  const i = show.layers.indexOf(L), j = i + d;
  if (i < 0 || j < 0 || j >= show.layers.length) return;
  edit(() => { show.layers.splice(i, 1); show.layers.splice(j, 0, L); });
}
function deleteLayer(L) {
  const n = show.cues.filter(c => c.items.some(x => x.layer === L.id)).length;
  if (n) return toast(tx('Layer “','the') + L.name + tx('” has blocks in ') + n + (n === 1 ? tx(' cue') : tx(' cues')) + tx(' – first move them to another layer or delete them.'), true);
  edit(() => {
    show.layers = show.layers.filter(x => x !== L);
    for (const c of show.cues) c.stopLayers = (c.stopLayers || []).filter(x => x !== L.id);
    delete show.settings.layerVol[L.id]; delete show.settings.layerOff[L.id];
  }, { render: false });
  if (sel.layer === L.id) sel.layer = null;
  renderAll();
}
/* Преименуване направо в заглавката на реда (Enter – готово, Esc – отказ) */
function renameLayer(L) {
  const lab = document.querySelector('#timeline .lane-label[data-layer="' + CSS.escape(L.id) + '"]');
  if (!lab) { selectLayer(L.id); const i = $('#insp input'); if (i) { i.focus(); i.select(); } return; }
  const inp = h('input', { type: 'text', class: 'lane-name', value: L.name });
  const ln = lab.querySelector('.ln'); ln.replaceWith(inp);
  let done = false;
  const finish = ok => {
    if (done) return; done = true;
    const v = inp.value.trim();
    if (ok && v && v !== L.name) edit(() => { L.name = v; }); else renderTimeline();
  };
  inp.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') finish(true); if (e.key === 'Escape') finish(false); });
  inp.addEventListener('blur', () => finish(true));
  inp.addEventListener('pointerdown', e => e.stopPropagation());
  inp.focus(); inp.select();
}
