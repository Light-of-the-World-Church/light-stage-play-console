'use strict';
/* =====================================================================
   ui-live.js – средният панел: СЛЕДВА + СТОП + GO, какво върви СЕГА,
   мини тайм-лайн на текущата стъпка, реплики (с бутон за запис), какво звучи.
   ===================================================================== */

/* ------------------------------------------------------------------ render: live panel */
/* Скрол върху плъзгач: нагоре – повече, надолу – по-малко. Само ако скролът е започнал върху него – превъртане на колоната, което минава отгоре, не го пипа.
   Посоката е на пръстите/колелцето: на Mac с „естествено“ превъртане deltaY е обърнато. */
const WHEEL_GAP = 250, WHEEL_PX = 20, WHEEL_NAT = /Mac/.test(navigator.platform);
let wheelAt = -Infinity, wheelEl = null;
window.addEventListener('wheel', e => { const t = performance.now(); if (t - wheelAt > WHEEL_GAP) wheelEl = e.target; wheelAt = t; }, { capture: true, passive: true });
function wheelRange(inp, step) {
  let acc = 0, T = 0;
  inp.addEventListener('wheel', e => {
    if (wheelEl !== inp || inp.disabled || !e.deltaY || e.ctrlKey) return;
    e.preventDefault();
    const fresh = !T, d = e.deltaY * (e.deltaMode ? WHEEL_PX : 1) * ((e.webkitDirectionInvertedFromDevice ?? WHEEL_NAT) ? 1 : -1);
    acc += d; let n = Math.trunc(acc / WHEEL_PX); if (n) acc -= n * WHEEL_PX; else if (fresh) { n = Math.sign(d); acc = 0; }      // и най-малкият скрол – една стъпка
    lvlDrag = true;                                          // редът не се прерисува под мишката
    if (n) { inp.value = +inp.value + n * step; inp.dispatchEvent(new Event('input')); }
    clearTimeout(T); T = setTimeout(() => { T = 0; acc = 0; lvlDrag = false; inp.dispatchEvent(new Event('change')); }, 400);
  }, { passive: false });
}
/* Горе в „Звучи сега“: Общо + плъзгач за всеки аудио слой и изключване на всеки слой (управление на живо, без отмяна) */
function renderMixer() {
  const mx = $('#mixer'); if (!mx || lvlDrag) return;
  const key = show.layers.filter(l => l.kind !== 'action').map(l => l.id + l.name + l.color + layerOn(l)).join('|');
  if (mx.dataset.key === key) {
    for (const l of show.layers) if (l.kind === 'audio') { const e = mx.querySelector('input[data-lv="' + l.id + '"]'); if (e && document.activeElement !== e) e.value = layerVol(l); }
    return;
  }
  mx.dataset.key = key;
  mx.querySelectorAll('.lmix').forEach(e => e.remove());
  const meter = $('#meter');
  for (const l of show.layers) if (l.kind === 'audio') {
    const inp = h('input', { type: 'range', min: 0, max: 1.5, step: 0.01, value: layerVol(l), 'data-lv': l.id });
    inp.addEventListener('input', () => { show.settings.layerVol[l.id] = +inp.value; applyLevels(); });
    inp.addEventListener('change', () => scheduleSave());
    wheelRange(inp, 0.02);
    mx.insertBefore(h('div', { class: 'lmix' + (layerOn(l) ? '' : ' off') }, layerSwitch(l), h('label', { title: tx('Level of layer “') + l.name + tx('” (works at once)') }, h('span', { class: 'ln' }, l.name), inp)), meter);
  }
  for (const l of show.layers) if (l.kind === 'screen' || l.kind === 'text') mx.insertBefore(h('div', { class: 'lmix' + (layerOn(l) ? '' : ' off') }, layerSwitch(l), h('span', { class: 'ln' }, l.name)), meter);
}
/* „GO, когато чуеш: …“ – последните думи на последната реплика в стъпката (ако стъпката чака GO) */
const GOCUE_WORDS = 4;
function goCue(n) {
  const c = show.cues[n]; if (!c || cueAutoEnds(n)) return '';
  const ls = sortItems(c.items).filter(i => i.type === 'line' && (i.text || '').trim());
  if (!ls.length) return '';
  const w = ls[ls.length - 1].text.trim().split(/\s+/);
  return (w.length > GOCUE_WORDS ? '…' : '') + w.slice(-GOCUE_WORDS).join(' ');
}
/* Бележката към стъпката: в Шоу – само първото изречение (+ „още“) */
function firstSentence(s) {
  const m = String(s || '').trim().match(/^[\s\S]*?[.!?…](?=\s|$)/);
  return m ? m[0] : String(s || '').trim();
}
let notesOpen = null;            // id на стъпката, чиято бележка е отворена изцяло (в Шоу)
function renderNotes(cue) {
  const nt = $('#liveNotes'); nt.innerHTML = '';
  const full = (cue?.notes || '').trim();
  nt.style.display = full ? '' : 'none';
  if (!full) return;
  const short = firstSentence(full);
  if (editing() || short.length >= full.length || notesOpen === cue.id) { nt.textContent = full; return; }
  nt.append(short + ' ', h('button', { class: 'xs ghost more', onclick: () => { notesOpen = cue.id; renderNotes(cue); } }, tx('more')));
}
/* „Преди началото“ – проверка в Шоу, докато сценката не е започнала (вместо празната колона с репликите).
   Само от renderLive (не всеки кадър). Всеки ред: точка (ok / warn / bad / info), какво, едно действие. */
let prompterSeenAt = 0;                       // суфльорът казва „hello“ на всеки 5 сек (prompter.html)
function preflightRows() {
  const R = [], row = (st, what, txt, btn, act) => R.push({ st, what, txt, btn, act });
  if (TEST) row('bad', tx('Address'), tx('Test – no sound and no wall'), tx('To the real one'), () => { location.href = normalUrl(); });
  row(!ctx ? 'warn' : outState.test ? 'warn' : outState.ok ? 'ok' : 'bad', tx('Sound'), !ctx ? tx('press “Start”') : outState.name, ctx ? tx('Test tone') : null, ctx ? testSound : null);
  const pe = show.settings.pp.enabled;
  const or = pe && ownOut() && ownRow();
  if (or) row(or[0], tx('Wall'), or[1], or[2], or[3]);
  else row(!pe ? 'warn' : TEST ? 'warn' : ppOnline === false ? 'bad' : ppOnline ? 'ok' : 'warn', tx('Wall'),
    !pe ? tx('off – the pictures do not change') : TEST ? tx('test – nothing is sent') : ppOnline === false ? ppApp + tx(' is not answering') : ppOnline ? ppApp + tx(' – connected') : tx('checking…'),
    !pe ? tx('Turn on') : ppOnline === false ? tx('Check') : null, !pe ? togglePP : ppOnline === false ? ppPoll : null);
  // изключен слой (оченце / звук) – забравен от репетиция? „Резерва“ е скрита нарочно; включена заедно с екрана – двете се сменят едно друго
  const off = show.layers.filter(l => l.kind !== 'action' && !l.spare && !layerOn(l));
  if (off.length) row('warn', tx('Layers'), off.map(l => tx('“') + l.name + tx('” – ') + LAYER_SW[l.kind].off.toLowerCase()).join(', '), tx('Turn on'), () => off.forEach(l => setLayerOn(l, true)));
  const spare = layersOf('screen').filter(l => l.spare && layerOn(l));
  if (spare.length && layersOf('screen').some(l => !l.spare && layerOn(l))) row('warn', tx('Layers'), tx('“') + spare[0].name + tx('” is shown together with the screen'), tx('Hide'), () => spare.forEach(l => setLayerOn(l, false)));
  const nl = loopBad(); if (nl.length) row('warn', tx('Videos'), nl.length + (nl.length === 1 ? tx(' stops') : tx(' stop')) + tx(' at the end – ') + (nl.length === 1 ? tx('is') : tx('are')) + tx(' not on Loop'), tx('How?'), loopHelp);
  const vs = vidWithSnd(); if (vs.length) row('info', tx('Video sound','check'), vs.map(i => tx('“') + i.targetName + tx('” – ') + (ownOut() ? (sndPult(i) ? tx('from the console') : tx('it has sound, but it is not heard')) : sndPult(i) ? tx('from the console; must be off in ProPresenter') : sndNone(i) ? tx('no sound; must be off in ProPresenter') : tx('heard from ProPresenter'))).join(', '), ownOut() ? null : tx('How?'), vidSndHelp);
  if (serverInfo && serverInfo.old) row('warn', tx('Server'), tx('old version – open the console again from its icon'), tx('How?'), () => openModal(tx('The server is old'), serverHelp()));
  const sp = ppPromptRow(); if (sp) row(sp[0], tx('Stage'), sp[1], sp[2], sp[3]);   // суфльорът на Stage 75" (слайдове)
  const wr = ppWasRow(); if (wr) row(wr[0], tx('Screens'), wr[1], wr[2], wr[3]);      // останали за сценката от миналия път
  const seen = Date.now() - prompterSeenAt < 12000;
  row(seen ? 'ok' : 'info', tx('Prompter'), seen ? tx('open') : tx('the window is not open (optional)'), seen ? null : tx('Open'), seen ? null : openPrompter);
  const miss = readiness();
  row(miss.length ? 'warn' : 'ok', tx('Preparation'), miss.length ? tx('missing: ') + miss.length : tx('everything is ready'), miss.length ? tx('View') : null, miss.length ? openReady : null);
  const lines = show.cues.flatMap(c => c.items.filter(i => i.type === 'line')), bk = lines.filter(l => l.backup).length;
  if (lines.length) row('info', tx('Lines'), bk ? bk + tx(' of ') + lines.length + tx(' have a backup recording (B)') : tx('no backup recordings – the children speak live'));
  const sb = standbyIdx();
  row(sb === 0 ? 'ok' : 'warn', tx('Start','check'), sb === 0 ? tx('NEXT is cue 1') : tx('NEXT is cue ') + cueNum(sb) + tx(', not 1'), sb === 0 ? null : tx('To cue 1'), () => selectCue(0, { standby: true }));
  return R;
}
function renderPreflight(box) {
  const R = preflightRows(), bad = R.filter(r => r.st === 'bad' || r.st === 'warn').length;
  box.append(h('div', { id: 'preflight' },
    R.map(r => h('div', { class: 'pf-row ' + r.st },
      h('i', { class: 'led' }), h('b', null, r.what), h('span', { class: 'pf-txt' }, r.txt),
      r.btn ? h('button', { class: 'xs', onclick: r.act }, r.btn) : h('span'))),
    h('div', { class: 'pf-sum ' + (bad ? 'warn' : 'ok') }, bad ? bad + (bad === 1 ? tx(' thing needs') : tx(' things need')) + tx(' attention') : tx('Everything is fine – GO (Enter) when the hall is ready.'))));
}
/* Тревога: сценката е започнала, а звукът или стената изчезнаха. Преди първото GO това го казва „Преди началото“. */
function alarmText() {
  if (!show || live.cue < 0) return '';
  const out = [];
  if (ctx && !outState.ok && !outState.test) out.push(tx('NO SOUND – ') + outState.name);
  if (show.settings.pp.enabled && ppOnline === false) out.push(ownOut() ? tx('THE PICTURE WINDOW IS CLOSED – the sound goes on') : tx('THE WALL IS NOT ANSWERING – ProPresenter; the sound goes on'));
  return out.join(' · ');
}
function renderAlarm() {
  const a = $('#alarm'); if (!a) return;
  const t = alarmText(); a.textContent = t; a.classList.toggle('hidden', !t);
}
/* Редовете в „Звучи сега“: най-горе музиката, която идва от по-рано; после всеки звук на стъпката по реда му – стои, докато е стъпката
   (чака · звучи · мина), за да може силата му да се пипа по всяко време; накрая друго, което звучи (запис за резерва, проба, затихващо от предишната).
   Редакция, когато нищо не върви: звуците на избраната стъпка. */
function soundRows(cue, st) {
  const pre = editing() && st !== 'running' && st !== 'fading', sc = (pre && curCue()) || cue;
  const snd = i => (i.type === 'audio' || i.type === 'pp') && !!itemFile(i) || vidLoud(i), its = sc ? sortItems(sc.items).filter(snd) : [], all = [...playing];
  const own = its.map(it => { const ps = all.filter(p => (p.kind === 'audio' || p.kind === 'video') && p.item && p.item.id === it.id); return { it, p: ps.find(p => !p.stopping) || ps[0] || null, done: sc === cue && live.fired.has(it.id) }; });
  const rest = all.filter(p => !own.some(r => r.p === p)), top = rest.filter(p => (pbCarry(p) || p.kind === 'video') && !p.stopping);
  if (pre && sc && !all.length) {                                   // Редакция: и това, което ще продължи дотук от по-рано
    const k = show.cues.indexOf(sc), g = showContext()[k].go, from = [...Object.values(g.audio), { it: g.screen, from: g.screenFrom }].filter(x => x.it && snd(x.it) && !(x.it.type === 'pp' ? wallItems(sc) : sc.items.filter(i => i.layer === x.it.layer && i.type !== 'line')).some(i => i.start < 0.05));      // сменено още в началото – не се показва
    return [...from.map(x => ({ it: x.it, from: x.from })), ...own];
  }
  const k = show.cues.indexOf(sc), g = k >= 0 && !(live.stoppedAt != null && sc === cue) ? showContext()[k].go : null, held = g && vidLoud(g.screen) && !wallItems(sc).some(i => i.start < 0.05) ? [{ it: g.screen, from: g.screenFrom }] : [];   // видео от по-рано, със звук от ProPresenter
  return [...top.map(p => ({ p })), ...held, ...own, ...rest.filter(p => !top.includes(p)).map(p => ({ p }))];
}
function soundRow({ p, it, done, from }) {
  if (p) {
    const L = layerById(p.layer), carry = pbCarry(p), x = p.item && (findItem(p.item.id) || (itemFile(p.item) ? p.item : null));
    return h('div', { class: 'prow k-' + p.kind + (p.stopping ? ' stopping' : '') + (x && x.mute ? ' muted' : ''), 'data-pb': p.id, 'data-it': it ? it.id : null, style: '--c:' + (p.kind === 'backup' ? 'var(--c-line)' : layerColor(L)) },
      h('span', { class: 'g' }, p.kind === 'backup' ? '●' : L ? layerGlyph(L) : '♪'),
      h('div', { class: 'pname' }, h('b', null, (p.kind === 'backup' ? tx('Recording') : L ? L.name : tx('Try-out')) + '  '), p.kind === 'video' ? itemTitle(p.item) : p.item && p.item.label && p.kind !== 'backup' ? p.item.label : baseName(p.file), p.loop ? '  ↻' : '', p.stopping ? tx('  · fading out') : p.paused ? tx('  · paused') : ''),
      x ? muteBtn(x) : null, x ? levelFader(x, true) : h('span'),
      h('div', { class: 'bar' }, h('i')),
      h('div', { class: 't' }, ''),
      h('button', { class: 'sm', onclick: () => fadeStop(p, carry ? show.settings.crossfade : 1) }, tx('Stop')));
  }
  const L = layerOf(it);
  if (vidLoud(it)) return h('div', { class: 'prow idle', 'data-it': it.id, style: '--c:' + layerColor(L) },
    h('span', { class: 'g' }, layerGlyph(L)), h('div', { class: 'pname' }, h('b', null, L.name + '  '), itemTitle(it)), h('div', { class: 'vsnd' }, tx('sound from ProPresenter – no fader')),
    h('div', { class: 't' }, from != null ? tx('from ') + (from + 1) : tx('at ') + fmtClock(it.start)),
    editing() ? h('button', { class: 'sm', 'data-k': 'snd-take', title: tx('The sound moves to the console – with a fader and mute'), onclick: () => setVidSnd(it, 'pult') }, tx('From the console')) : h('button', { class: 'sm', onclick: vidSndHelp }, tx('How?')));
  return h('div', { class: 'prow idle' + (done ? ' done' : '') + (it.mute ? ' muted' : ''), 'data-it': it.id, style: '--c:' + layerColor(L) },
    h('span', { class: 'g' }, layerGlyph(L)),
    h('div', { class: 'pname' }, h('b', null, L.name + '  '), it.type === 'pp' ? itemTitle(it) : it.label || baseName(it.file), it.loop ? '  ↻' : ''),
    muteBtn(it), levelFader(it, true), h('div', { class: 'bar' }),
    h('div', { class: 't' }, from != null ? tx('from ') + (from + 1) : done ? tx('over') : tx('at ') + fmtClock(it.start)),
    h('button', { class: 'sm', disabled: true, style: 'visibility:hidden' }, tx('Stop')));      // държи мястото – редът не подскача, като тръгне
}
function renderLive() {
  if (!show) return;
  const cue = show.cues[live.cue], st = transportState();
  const tag = $('#nowState');
  const paused = !!live.pausedAt;
  tag.textContent = !cue ? tx('BEFORE THE START') : st === 'running' ? (paused ? tx('PAUSED') : tx('NOW')) : tx('STOPPED');
  tag.className = 'state-tag ' + (!cue ? '' : st === 'running' ? (paused ? 'pause' : 'run') : 'stop');
  $('#nowBox').className = 'now-box' + (!cue ? '' : st === 'running' ? (paused ? ' pause' : ' run') : ' stop');   // горе вляво – СЕГА
  $('#liveScene').textContent = cue?.scene || '';
  if (cue) cueHead($('#liveCue'), live.cue);
  else $('#liveCue').textContent = ctx ? tx('Press GO for cue ') + cueNum(Math.min(standbyIdx(), show.cues.length - 1)) : tx('Press “Start”');
  $('#cueLen').textContent = cue ? ' / ' + fmtClock(cueLength(cue)) : '';
  if (!cue) { $('#cueClock').textContent = '0:00'; if (!live.showT0) $('#showClock').textContent = '0:00'; }
  renderNotes(cue);
  renderStrip(cue);
  // „Задръж“ – само докато стъпката би продължила сама
  const hb = $('#btnHold'), canHold = cue && st === 'running' && !paused && cueAutoEnds(live.cue) && (live.holdAuto || endTargetIdx(live.cue) != null || manualNext());
  hb.classList.toggle('hidden', !canHold); hb.classList.toggle('on', !!live.holdAuto);
  hb.textContent = live.holdAuto ? tx('Held – waits for GO  ×') : tx('Hold (wait for GO)');
  hb.title = live.holdAuto ? tx('Remove the hold – the cue goes on by itself') : tx('The cue will not go on by itself – it will wait for GO');
  hb.onclick = () => holdStep(!live.holdAuto);
  $('#btnStop small').textContent = stopNextText();
  renderAlarm();
  renderScript(cue, st);
  // какво звучи
  const pbx = $('#livePlaying');
  const list = lvlDrag ? [] : soundRows(cue, st);        // докато се плъзга фейдър, редовете не се прерисуват
  if (!lvlDrag) pbx.innerHTML = '';
  if (!lvlDrag && !list.length) pbx.append(h('div', { class: 'empty' }, tx('Silence')));
  for (const r of list) pbx.append(soundRow(r));
  renderMixer();
  // СЛЕДВА
  const si = standbyIdx(), nx = show.cues[si];
  if (nx) cueHead($('#nextCue'), si); else $('#nextCue').textContent = tx('End of the play');
  const nf = $('#nextFrom'); nf.innerHTML = '';
  if (nx && si === live.cue) nf.append(tx('again from the start'));
  const man = manualNext();
  $('#nextBox .lbl').textContent = man ? tx('NEXT · chosen by hand') : tx('NEXT');
  $('#nextBox').classList.toggle('manual', man);
  if (man) nf.append(h('button', { class: 'xs', title: tx('Remove the choice – the play goes on in its running order (“at the end of the cue”)'), onclick: clearManualNext }, tx('× running order')));
  const ni = $('#nextIcons'); ni.innerHTML = ''; if (nx) ni.append(...cueSummary(nx), endIcon(si, false));
  $('#nextNote').textContent = nx && nx.notes ? firstSentence(nx.notes) : '';
  $('#nextBox').classList.toggle('end', !nx);
  $('#btnGo').disabled = !ctx || !nx;
  $('#btnStop').disabled = !ctx;
  const bp = $('#btnPause');
  const cued = !!live.cued && (paused || !isRunning());
  bp.disabled = !ctx || (st !== 'running' && !cued); bp.classList.toggle('on', paused || cued);
  bp.querySelector('.lbl').textContent = paused ? tx('RESUME') : cued ? tx('PLAY') : tx('PAUSE');
  bp.title = cued ? tx('Play from ') + fmt(live.cued.t) + tx(' (Space)') : paused ? tx('Resume from where it stopped (Space)') : tx('Pause (Space) – sound and clock stop · the wall stays');
  tickLive();
}
/* ---------- текст в СЕГА: записи, реплики и действия на сцената – по реда на сценария ----------
   Редакция: без пусната стъпка тук е избраната – там се пишат действията направо в списъка:
   „+ ◇“ на ред – действие след него; ↑ ↓ – място; ✕ – трие. В Шоу само се четат (празните не се виждат). */
function renderScript(cue, st) {
  const lb = $('#liveLines'), ae = document.activeElement;
  const ed = editing(), pre = !cue && !ed;
  const sc = (ed && st !== 'running' && st !== 'fading' && curCue()) || cue;
  const typing = ed && sc && ae && ae.matches && ae.matches('textarea.act-edit') && lb.contains(ae) && sc.items.some(i => i.id === ae.dataset.id);
  if (typing) return;                                    // пише се действие от тази стъпка – не прерисувай под курсора
  lb.innerHTML = '';
  const isLive = !!cue && sc === cue;
  const seq = sc ? scriptSeq(sc) : [];
  const AL = layersOf('action')[0]; lb.style.setProperty('--c-act', AL ? layerColor(AL) : LAYER_KINDS.action.color);
  const shown = seq.filter(x => x.type !== 'action' || ed || (x.text || '').trim());
  $('#linesH').textContent = pre ? tx('Before the start') : sc && !isLive ? tx('Cue ') + cueNum(show.cues.indexOf(sc)) + tx(' · script')
    : shown.some(x => x.type === 'action') ? tx('Lines and actions') : tx('Lines and voices');
  if (pre) { renderPreflight(lb); return; }
  if (!shown.length) lb.append(h('div', { class: 'empty' }, sc ? tx('No text in this cue') : '—'));
  const lines = seq.filter(x => x.type === 'line'), lastLine = lines[lines.length - 1];
  const gc = isLive && st === 'running' ? goCue(live.cue) : '';
  const sounding = id => [...playing].some(p => p.kind === 'audio' && p.item && p.item.id === id && !p.stopping);
  const rowOver = r => isLive && live.fired.has(r.id) && !(r.type === 'audio' && sounding(r.id));   // репликата е тръгнала / записът е свършил
  const addBtn = after => ed && sc ? h('button', { class: 'xs add-act', title: tx('New action after this one'), onclick: e => { e.stopPropagation(); addAction(sc, after); } }, '+ ◇') : null;
  const voiceRow = v => {
    const on = sounding(v.id), done = isLive && live.fired.has(v.id) && !on;
    const state = on ? tx('▶ playing') : done ? tx('played') : isLive ? tx('in ') + fmt(v.start - cueElapsed()) : fmtT(v.start);
    const again = done && ctx && st === 'running' && v.file ? h('button', { class: 'xs again', title: tx('Play this recording once more'), onclick: () => { startLayerItem(v, live.cue); renderLive(); } }, tx('▶ Again')) : null;
    return h('div', { class: 'lrow rec' + (on ? ' active' : '') + (done ? ' done' : '') + (again ? ' has-again' : ''), 'data-id': v.id, style: '--c:' + layerColor(layerOf(v)) },
      h('div', { class: 'lmain' }, h('div', { class: 'lhead' }, h('span', { class: 'who' }, (layerOf(v)?.name || tx('Recording')) + ' · ' + (v.label || baseName(v.file) || tx('sound'))), h('span', { class: 'state' }, state), addBtn(v.id)), h('div', { class: 'txt' }, v.text || baseName(v.file))),
      again || h('span'));
  };
  const lineRow = l => {
    const isActive = isLive && live.activeLine?.id === l.id, fired = isLive && live.fired.has(l.id);
    const bpl = [...playing].some(p => p.kind === 'backup' && p.item.id === l.id && !p.stopping);
    const used = live.backupUsed && live.backupUsed.has(l.id);
    const state = bpl ? tx('▶ the recording starts') : isActive ? tx('● speaking live') : fired ? (used ? tx('recording played') : tx('played','line')) : isLive ? tx('in ') + fmt(l.start - cueElapsed()) : fmtT(l.start);
    return h('div', { class: 'lrow kid' + (isActive ? ' active' : '') + (fired && !isActive ? ' done' : ''), 'data-id': l.id, style: '--c:' + layerColor(layerOf(l)) },
      h('div', { class: 'lmain' }, h('div', { class: 'lhead' }, h('span', { class: 'who' }, l.who || tx('Child')), h('span', { class: 'state' }, state), addBtn(l.id)), h('div', { class: 'txt' }, l.text || ''),
        isActive && !bpl && gc && l === lastLine ? h('div', { class: 'gocue' }, tx('GO when you hear: '), h('b', null, tx('“') + gc + tx('”'))) : null),
      l.backup ? h('button', { class: 'btn-backup' + (bpl ? ' playing' : '') + (isActive && !bpl ? ' hot' : ''), disabled: !ctx, title: tx('Play the recorded line (key B for the active one)'), onclick: () => playBackup(l) },
        bpl ? tx('■ Stop the recording') : tx('Play the recording') + (isActive ? '  B' : '')) : h('span'));
  };
  const actEditor = a => {
    const ta = h('textarea', { class: 'act-edit', rows: 1, 'data-id': a.id, placeholder: tx('What happens on stage… e.g. wait until Joseph wakes up') });
    ta.value = a.text || '';
    const fit = () => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; };
    bind(ta, a, 'text');
    ta.addEventListener('input', fit); requestAnimationFrame(fit);
    ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ta.blur(); } });   // Enter – готово; Shift+Enter – нов ред
    return ta;
  };
  const actRow = (a, k) => {
    let prev = null, next = null;
    for (let j = k - 1; j >= 0 && !prev; j--) if (seq[j].type !== 'action') prev = seq[j];
    for (let j = k + 1; j < seq.length && !next; j++) if (seq[j].type !== 'action') next = seq[j];
    const reached = isLive && (prev ? rowOver(prev) : true);
    const done = reached && !!next && live.fired.has(next.id);
    const now = reached && !done && live.stoppedAt == null;
    const btns = ed ? h('div', { class: 'act-btns' },
      h('button', { class: 'xs', title: tx('Up'), disabled: k === 0, onclick: () => edit(() => moveAction(sc, a, -1)) }, '↑'),
      h('button', { class: 'xs', title: tx('Down'), disabled: k === seq.length - 1, onclick: () => edit(() => moveAction(sc, a, 1)) }, '↓'),
      h('button', { class: 'xs danger', title: tx('Delete the action'), onclick: () => edit(() => { sc.items = sc.items.filter(i => i !== a); }) }, '✕')) : h('span');
    return h('div', { class: 'lrow act' + (now ? ' now' : '') + (done ? ' done' : ''), 'data-id': a.id, style: '--c:' + layerColor(layerOf(a)) },
      h('div', { class: 'lmain' }, h('div', { class: 'lhead' }, h('span', { class: 'who' }, tx('◇ Action')), h('span', { class: 'state' }, now ? tx('● now') : done ? tx('done') : '')),
        ed ? actEditor(a) : h('div', { class: 'txt' }, (a.text || '').trim())), btns);
  };
  seq.forEach((x, k) => {
    if (x.type === 'action') { if (ed || (x.text || '').trim()) lb.append(actRow(x, k)); }
    else lb.append(x.type === 'line' ? lineRow(x) : voiceRow(x));
  });
  if (ed && sc) {
    const last = seq.filter(x => x.type !== 'action').pop();
    lb.append(h('button', { class: 'sm add-act-end', title: tx('New action at the end of the cue – then ↑ ↓ move it'), onclick: () => addAction(sc, last ? last.id : '', true) }, tx('+ Action')));
  }
}
/* Ново действие след ред (after = id; '' – в началото): идва точно под реда; курсорът е в него */
function addAction(c, after = '', atEnd = false) {        // atEnd – бутонът „+ Действие“: след всички действия, които вече са там
  let a;
  edit(() => {
    a = newItem('action'); a.after = after;
    const k = c.items.findIndex(i => i.type === 'action' && i.after === after);
    if (k < 0 || atEnd) c.items.push(a); else c.items.splice(k, 0, a);
  });
  const ta = $('#liveLines textarea.act-edit[data-id="' + a.id + '"]'); if (ta) ta.focus();
  return a;
}
/* мини тайм-лайн на текущата стъпка (какво предстои и докъде сме) */
function renderStrip(cue) {
  const s = $('#strip'); s.innerHTML = '';
  s.classList.toggle('hidden', !cue);
  if (!cue) return;
  const len = Math.max(5, cueSpan(cue));
  for (const it of sortItems(cue.items).filter(i => i.type !== 'action')) {
    const d = itemDur(it) || 0, loops = it.type === 'audio' && it.loop !== false;
    const w = loops ? len - it.start : Math.max(d, 0.6);
    s.append(h('i', { class: 'sbk ' + it.type + (loops ? ' loop' : '') + (live.fired.has(it.id) ? ' done' : ''), title: fmt(it.start) + ' · ' + itemTitle(it),
      style: `left:${(100 * it.start / len).toFixed(2)}%;width:${(100 * Math.min(w, len - it.start) / len).toFixed(2)}%;--c:${layerColor(layerOf(it))}` }));
  }
  s.append(h('b', { class: 'endm' + (manualEnd(cue) ? ' manual' : ''), title: tx('End of the cue – ') + fmt(endMarkAt(cue)), style: `left:${(100 * Math.min(endMarkAt(cue), len) / len).toFixed(2)}%` }));
  s.append(h('b', { class: 'ph' }));
}
function tickLive() {
  for (const row of $$('#livePlaying .prow')) {
    const p = [...playing].find(x => x.id === row.dataset.pb); if (!p) continue;
    const d = p.endAt(), t = p.el.currentTime;
    if (isFinite(d) && d > 0) {
      row.querySelector('.bar i').style.width = (100 * t / d).toFixed(1) + '%';
      row.querySelector('.t').textContent = p.loop ? fmtClock(t) + ' ↻' : '-' + fmtClock(d - t);
    }
  }
  const cue = show && show.cues[live.cue];
  if (cue) {
    const t = cuedAt(live.cue) ?? cueElapsed(), len = Math.max(5, cueSpan(cue)), pct = Math.min(100, 100 * t / len).toFixed(2) + '%';
    $('#cueClock').textContent = fmtClock(t);
    const done = cueDone(), cl = $('#cueLen'), auto = autoTargetIdx(live.cue), willGo = cueAutoEnds(live.cue) && auto != null;
    const toTxt = k => (k === live.cue ? tx('from the start again') : tx('cue ') + (k + 1)) + (manualNext() ? tx(' (by hand)') : '');
    const talking = !!live.activeLine && cue.items.some(i => i.id === live.activeLine.id);    // детето може още да говори
    cl.textContent = live.pausedAt ? tx('  · paused') : live.autoAt ? tx('  · by itself → ') + toTxt(auto ?? live.autoTo) + tx(' after ') + Math.max(0, Math.ceil((live.autoAt - performance.now()) / 1000)) + tx(' s','short')
      : live.holdAuto && live.stoppedAt == null ? tx('  · held – waits for GO')
      : done ? (talking && live.stoppedAt == null ? tx('  · live line – GO when it is finished') : tx('  · waits for GO'))
      : ' / ' + fmtClock(stepLen(cue)) + (willGo && live.stoppedAt == null ? tx('  · then by itself → ') + toTxt(auto) : '');
    cl.classList.toggle('waiting', !!live.pausedAt || (done && !live.autoAt) || (!!live.holdAuto && live.stoppedAt == null));
    cl.classList.toggle('auto', !!live.autoAt);
    $('#btnGo').classList.toggle('ready', done && !talking && !live.autoAt && !live.pausedAt && live.stoppedAt == null && standbyIdx() < show.cues.length);
    $('#showClock').textContent = fmtClock((nowOrStop() - live.showT0) / 1000);
    const ph = $('#strip .ph'); if (ph) { ph.style.left = pct; ph.classList.toggle('stopped', live.stoppedAt != null); }
    const pr = $('#cues .prog i'); if (pr) pr.style.width = pct;
  }
}
