'use strict';
/* =====================================================================
   ui-list.js – горната лента (заглавие, режим, индикатори, нива) и списъкът
   със стъпки вляво: избор (= СЛЕДВА), пренареждане с влачене, контекстни менюта.
   ===================================================================== */

/* ------------------------------------------------------------------ render: top bar */
function chip(el, state, text, title) {
  el.className = 'chip ' + state; el.innerHTML = '';
  el.append(h('i', { class: 'led' }), h('span', null, text));
  if (title) el.title = title;
}
function renderTop() {
  if (!show) return;
  $('#showTitle').textContent = PROJECT || show.title;
  document.title = pageTitle(PROJECT || show.title);
  const en = show.settings.pp.enabled;
  $('#btnWall').classList.toggle('hidden', !ownOut());
  if (ownOut()) chip($('#ppPill'), !en ? 'off' : ppOnline === false ? 'bad' : ppOnline ? 'ok' : 'warn', tx('Pictures ') + (!en ? tx('OFF') : ppOnline === false ? tx('– window closed') : tx('ON')),
    tx('The pictures are in the console’s own window. Click – ') + (en && ppOnline === false ? tx('open it') : (en ? tx('turn off') : tx('turn on'))) + '.');
  else if (TEST) chip($('#ppPill'), en ? 'warn' : 'off', 'ProPres ' + (en ? tx('ON · test – nothing is sent') : tx('OFF')),
    tx('Test address: nothing goes to ProPresenter · the real console is without “?test”'));
  else chip($('#ppPill'), en ? (ppOnline === false ? 'bad' : 'ok') : 'off', ppShort() + ' ' + (en ? (ppOnline === false ? tx('– no connection') : tx('ON')) : tx('OFF')),
    (ppOnline ? tx('Connected to ') + ppApp + '. ' : ppOnline === false ? tx('No connection to ') + ppApp + '. ' : '') + tx('Click – ') + (en ? tx('turn off') : tx('turn on')) + tx(' the commands to the screen.'));
  if (document.activeElement !== $('#lvMaster')) $('#lvMaster').value = prefs.master;
  $$('#modeSeg button').forEach(b => b.classList.toggle('on', b.dataset.mode === mode));
  document.body.classList.toggle('show-mode', mode === 'show');
  document.body.classList.toggle('edit-mode', mode === 'edit');
}
function renderOut() {
  const b = $('#outPill'); if (!b || !show) return;
  const name = ctx ? outState.name : (prefs.sinkName || tx('System output'));
  chip(b, !ctx ? 'off' : outState.test ? 'warn' : outState.ok ? 'ok' : 'bad', name, (ctx && outState.hint ? outState.hint + '\n' : '') + tx('Audio output. Click – settings.'));
  if (live.cue < 0 && !editing() && $('#preflight')) renderLive();          // „Преди началото“ следи изхода
  renderAlarm();
}

/* ------------------------------------------------------------------ render: cue list */
let lastListKey = '', lastListCue = -1;
/* Списъкът следва сценката: нова текуща стъпка под ~2/3 от височината → превърта се, за да има отдолу следващи
   (операторът да не помисли, че сме свършили). Накрая не може повече – маркерът си слиза до последната. */
const FOLLOW_AT = 0.67, FOLLOW_TO = 0.35;
let followId = 0;
function followScroll(box, top) {
  top = Math.max(0, Math.min(top, box.scrollHeight - box.clientHeight));
  const id = ++followId;
  if (TEST || matchMedia('(prefers-reduced-motion: reduce)').matches) { box.scrollTop = top; return; }
  if (!box.dataset.follow) { box.dataset.follow = '1'; box.addEventListener('wheel', () => followId++, { passive: true }); }   // колелцето спира плавното превъртане
  const from = box.scrollTop, t0 = performance.now();
  const step = () => {
    if (id !== followId) return;
    const k = Math.min(1, (performance.now() - t0) / 350);
    box.scrollTop = from + (top - from) * (1 - Math.pow(1 - k, 3));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
/* „Релси“ вляво от номера: по една за всеки слой, който продължава (Музика, LED Стена…), в цвета на слоя.
   Точка – започва или се сменя тук, линия – продължава, кръгче – спира в тази стъпка. */
const RAIL_STEP = 9;
function cueRails(R, i) {
  const s = R.steps[i];
  return h('div', { class: 'rails' }, R.layers.map((L, k) => {
    const a = s.a[L.id], b = s.b[L.id], changes = !!s.ch[L.id];
    let cls = 'rail';
    if (a && b && a === b && !changes) cls += ' thru';
    else if (a && b) cls += ' thru dot';
    else if (!a && b) cls += ' start';
    else if (a && !b) cls += ' end';
    const nm = it => it ? tx('“') + (it.label || it.targetName || it.who || baseName(it.file || '')) + tx('”') : '';
    const title = b ? L.name + ' ' + nm(b) + (b !== a || changes ? tx(' starts here') : tx(' continues')) : a ? L.name + ' ' + nm(a) + tx(' stops in this cue') : '';
    return h('div', { class: cls, 'data-layer': L.id, title, style: '--c:' + layerColor(L) + ';left:' + (6 + k * RAIL_STEP) + 'px' });
  }));
}
function renderCueList() {
  const box = $('#cues'); const st = box.scrollTop; box.innerHTML = '';
  const sb = standbyIdx(), R = layerRails();
  box.style.setProperty('--gutter', Math.max(26, 10 + R.layers.length * RAIL_STEP) + 'px');
  let lastScene = null;
  show.cues.forEach((c, i) => {
    if ((c.scene || '') !== lastScene) { lastScene = c.scene || ''; if (lastScene) box.append(h('div', { class: 'scene-h' }, lastScene)); }
    const isLive = i === live.cue, running = isLive && live.stoppedAt == null;
    const cls = ['cue'];
    if (isLive) cls.push(running ? 'running' : 'stopped');
    if (i === sb) cls.push('standby'); else if (i === sel.cue) cls.push('sel');
    if (live.cue >= 0 && i < live.cue) cls.push('past');
    const tag = i === sb ? h('span', { class: 'tag sb' + (manualNext() ? ' manual' : ''), title: manualNext() ? tx('Chosen by hand – the play comes here after the current cue') : null }, tx('NEXT')) : isLive ? h('span', { class: 'tag ' + (running ? (live.pausedAt ? 'pause' : 'run') : 'stop') }, running ? (live.pausedAt ? tx('PAUSED') : tx('NOW')) : tx('STOPPED')) : null;
    const row = h('div', { class: cls.join(' '), 'data-i': i, title: tx('Click – show · double-click – NEXT') + (editing() ? tx(' · drag – move') : '') },
      cueRails(R, i),
      h('div', { class: 'num', title: sceneNo(i) ? tx('Cue ') + (i + 1) + tx(' · scene ') + sceneNo(i).replace('.', tx(', cue ')) : '' }, h('b', null, i + 1), sceneNo(i) ? h('small', null, sceneNo(i)) : null),
      h('div', { class: 'body' }, h('div', { class: 'name' }, c.name), h('div', { class: 'meta' }, cueSummary(c))),
      h('div', { class: 'side' }, tag, h('span', { class: 'len' }, fmtClock(stepLen(c))), endIcon(i)),
      isLive ? h('div', { class: 'prog' }, h('i')) : null);
    row.addEventListener('pointerdown', e => cuePointerDown(e, i, row));
    row.addEventListener('contextmenu', e => {
      e.preventDefault();
      if (editing()) cueMenu(e, i); else openCtx(e.clientX, e.clientY, [{ label: tx('Make it NEXT (GO will start it)'), act: () => selectCue(i, { standby: true }) }]);
    });
    box.append(row);
  });
  if (!show.cues.length) box.append(h('div', { class: 'empty', style: 'padding:14px' }, tx('No cues. Press “+ Cue”.')));
  box.scrollTop = st;
  const key = live.cue + ':' + sb;
  if (key !== lastListKey) {
    const moved = live.cue !== lastListCue; lastListKey = key; lastListCue = live.cue;
    const b = box.getBoundingClientRect(), lr = box.querySelector('.cue.running, .cue.stopped');
    if (moved && lr) {
      const a = lr.getBoundingClientRect();
      if (a.bottom > b.top + b.height * FOLLOW_AT || a.top < b.top) { followScroll(box, box.scrollTop + a.top - b.top - b.height * FOLLOW_TO); return; }
    }
    for (const r of [lr, box.querySelector('.cue.standby')]) {
      if (!r) continue;
      const a = r.getBoundingClientRect();
      if (a.top < b.top || a.bottom > b.bottom) r.scrollIntoView({ block: 'nearest' });
    }
  }
}
/* ---- В края на стъпката: иконка под времето. Клик (в Редакция) – сменя по кръг; мишката отгоре – обяснение ---- */
const END_SVG = {
  wait: '<path d="M5.5 2.5h13M5.5 21.5h13"/><path d="M7.5 2.5v3.6c0 .7.3 1.3.8 1.8L12 12l3.7-4.1c.5-.5.8-1.1.8-1.8V2.5"/><path d="M7.5 21.5v-3.6c0-.7.3-1.3.8-1.8L12 12l3.7 4.1c.5.5.8 1.1.8 1.8v3.6"/>',   // пясъчен часовник – чака
  next: '<path d="m6.5 5.5 5.5 5.5 5.5-5.5"/><path d="m6.5 12.5 5.5 5.5 5.5-5.5"/>',                 // надолу – към следващата
  goto: '<path d="M5 4v7a4 4 0 0 0 4 4h11"/><path d="m15.5 10.5 4.5 4.5-4.5 4.5"/>',                  // завой – към друга стъпка
  loop: '<path d="M20.5 12a8.5 8.5 0 1 1-8.5-8.5c2.4 0 4.6.95 6.3 2.6L20.5 8"/><path d="M20.5 3v5h-5"/>', // кръг – отначало
};
const END_NAME = { wait: tx('waits for GO'), next: tx('by itself to the next one'), goto: tx('to cue…'), loop: tx('from the start again') };
function endIcon(i, interactive = true) {
  const c = show.cues[i]; if (!c) return null;
  const kind = END_KINDS.includes(c.end) ? c.end : 'wait';
  const no = kind !== 'wait' && !hasEnd(c);
  const k = kind === 'goto' ? show.cues.findIndex(x => x.id === c.endTarget) : -1;
  const extra = kind === 'goto' ? (k >= 0 ? String(k + 1) : '?') : kind === 'loop' && +c.endTimes > 0 ? '×' + Math.round(+c.endTimes) : '';
  const what = kind === 'wait' ? tx('waits for GO (music and picture stay)')
    : endText(i) + (kind === 'goto' && k >= 0 ? tx(' – “') + show.cues[k].name + tx('”') : '') + (manualEnd(c) ? tx(', at ') + fmt(c.endAt) + tx(' (end set by hand)') : +c.endDelay > 0 ? tx(', after ') + (+c.endDelay) + tx(' s') : '');
  let title = tx('At the end of the cue: ') + what;
  if (no) title += tx('\nBut nothing in the cue finishes by itself (voice, song, video, timed picture) – it will wait for GO.');
  if (interactive) title += editing()
    ? tx('\n\nClick – change: waits for GO → by itself to the next one → to cue… → from the start again.\nDetails (after how many seconds, which cue, how many times) – in the cue’s Properties.')
    : tx('\n\nChange it in Edit (⌘E).');
  const el = h(interactive ? 'button' : 'span', { class: 'endi e-' + kind + (no ? ' off' : ''), title, 'data-end': kind, 'aria-label': tx('At the end: ') + END_NAME[kind] });
  el.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + END_SVG[kind] + '</svg>';
  if (extra) el.append(h('span', null, extra));
  if (interactive) {
    el.addEventListener('pointerdown', e => e.stopPropagation());       // да не избира / влачи реда
    el.addEventListener('click', e => { e.stopPropagation(); cycleEnd(i); });
  }
  return el;
}
function cycleEnd(i) {
  const c = show.cues[i]; if (!c) return;
  if (!editing()) return toast(tx('“Show” is locked – change it in Edit (⌘E)'), true);
  const nx = END_KINDS[(END_KINDS.indexOf(c.end || 'wait') + 1) % END_KINDS.length];
  edit(() => {
    c.end = nx;
    if (nx === 'goto' && !show.cues.some(x => x.id === c.endTarget && x !== c)) {
      const t = show.cues[i + 2] || show.cues[0];                       // по подразбиране прескача една стъпка; сменя се в Свойства
      c.endTarget = t && t !== c ? t.id : '';
    }
  });
}

/* клик = избор; влачене (само в „Редакция“) = пренареждане */
let dropAt = null;
/* Един клик показва стъпката (синьо), двоен клик я прави СЛЕДВА. Списъкът се рисува наново при всеки клик, затова двойният се познава тук, не с „dblclick“. */
const DBL_MS = 450;
let lastCueClick = null;                  // { id, t } – последният клик върху стъпка
function cueClick(i) {
  const id = show.cues[i] && show.cues[i].id, now = performance.now(), dbl = !!lastCueClick && lastCueClick.id === id && now - lastCueClick.t < DBL_MS;
  lastCueClick = dbl ? null : { id, t: now };
  selectCue(i, dbl ? { standby: true } : {});
}
function cuePointerDown(e, i, row) {
  if (e.button !== 0) return;
  const y0 = e.clientY; let dragging = false;
  const box = $('#cues');
  const mv = ev => {
    if (!editing()) return;
    if (!dragging && Math.abs(ev.clientY - y0) < 6) return;
    dragging = true; row.classList.add('dragging'); document.body.classList.add('dragging-cue');
    const b = box.getBoundingClientRect();
    if (ev.clientY < b.top + 30) box.scrollTop -= 12; else if (ev.clientY > b.bottom - 30) box.scrollTop += 12;
    showDropLine(ev.clientY);
  };
  const up = () => {
    document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up);
    row.classList.remove('dragging'); document.body.classList.remove('dragging-cue');
    const target = dropAt; hideDropLine();
    if (dragging) { lastCueClick = null; if (target != null) moveCueTo(i, target); }
    else cueClick(i);
  };
  document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up);
}
function showDropLine(y) {
  const box = $('#cues'), rows = $$('#cues .cue');
  let idx = rows.length, top = null;
  for (const r of rows) { const a = r.getBoundingClientRect(); if (y < a.top + a.height / 2) { idx = +r.dataset.i; top = r.offsetTop - 2; break; } }
  if (top == null && rows.length) { const last = rows[rows.length - 1]; top = last.offsetTop + last.offsetHeight + 1; }
  dropAt = idx;
  let ln = $('#dropLine'); if (!ln) { ln = h('div', { id: 'dropLine' }); box.append(ln); }
  ln.style.top = (top ?? 0) + 'px';
}
function hideDropLine() { dropAt = null; const ln = $('#dropLine'); if (ln) ln.remove(); }

/* ------------------------------------------------------------------ context menus */
function openCtx(x, y, items) {
  closeCtx();
  const m = h('div', { id: 'ctx', class: 'menu' }, items.filter(Boolean).map(it => it === '-' ? h('hr') : it.node ? it.node :
    h('button', { class: it.danger ? 'danger' : '', disabled: it.disabled, title: it.title || '', onclick: () => { closeCtx(); it.act(); } }, it.label)));
  document.body.append(m);
  const r = m.getBoundingClientRect();
  m.style.left = Math.min(x, innerWidth - r.width - 8) + 'px';
  m.style.top = Math.min(y, innerHeight - r.height - 8) + 'px';
}
function closeCtx() { const m = $('#ctx'); if (m) m.remove(); }
function cueMenu(e, i) {
  const c = show.cues[i];
  openCtx(e.clientX, e.clientY, [
    { label: tx('Make it NEXT (GO will start it)'), act: () => selectCue(i, { standby: true }) },
    '-',
    { label: tx('New cue after it'), act: () => { sel.cue = i; addCue(); } },
    { label: tx('Duplicate'), act: () => { sel.cue = i; duplicateCue(); } },
    { label: tx('Move up'), disabled: i === 0, act: () => moveCueTo(i, i - 1) },
    { label: tx('Move down'), disabled: i === show.cues.length - 1, act: () => moveCueTo(i, i + 2) },
    '-',
    { label: tx('Delete “') + c.name.slice(0, 30) + tx('”'), danger: true, act: () => deleteCue(i) },
  ]);
}
function blockMenu(e, it, cue) {
  openCtx(e.clientX, e.clientY, [
    { label: (isRunning() && !live.pausedAt ? tx('Jump here – from ') : tx('Stand here – ')) + fmt(it.start), disabled: !ctx, act: () => seekTo(sel.cue, it.start) },
    { label: tx('Try only this one now (it plays in the hall!)'), disabled: !ctx, act: () => testItem(it) },
    { label: tx('Duplicate'), act: () => duplicateItem(cue, it) },
    { label: tx('Move to the start of the cue'), act: () => edit(() => { it.start = 0; }) },
    '-',
    { label: tx('Delete'), danger: true, act: () => deleteItem(cue, it) },
  ]);
}
/* Меню на слой (десен клик на заглавката му в тайм-лайна; само в Редакция) */
function layerMenu(e, L) {
  const i = show.layers.indexOf(L);
  const uses = show.cues.filter(c => c.items.some(x => x.layer === L.id)).length;
  const sw = h('div', { class: 'ctx-sw' }, h('span', { class: 'dim' }, tx('Color')), colorSwatches(L, () => { closeCtx(); renderAll(); }));
  openCtx(e.clientX, e.clientY, [
    { label: tx('Layer properties'), act: () => selectLayer(L.id) },
    { label: tx('Rename'), act: () => renameLayer(L) },
    { label: LAYER_SW[L.kind][layerOn(L) ? 'hide' : 'show'], act: () => toggleLayer(L) },
    { node: sw },
    { label: tx('Duplicate the layer (without the blocks)'), act: () => duplicateLayer(L) },
    '-',
    ...KIND_ORDER.map(k => ({ label: tx('New layer: ') + LAYER_KINDS[k].name, act: () => addLayer(k, L) })),
    '-',
    { label: tx('Move up'), disabled: i === 0, act: () => moveLayer(L, -1) },
    { label: tx('Move down'), disabled: i === show.layers.length - 1, act: () => moveLayer(L, 1) },
    '-',
    { label: uses ? tx('Delete the layer (it has blocks in ') + uses + (uses === 1 ? tx(' cue)') : tx(' cues)')) : tx('Delete the layer'), danger: true, disabled: !!uses, act: () => deleteLayer(L) },
  ]);
}
