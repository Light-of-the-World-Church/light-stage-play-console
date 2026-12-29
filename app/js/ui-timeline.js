'use strict';
/* =====================================================================
   ui-timeline.js – тайм-лайнът на избраната стъпка: линийка (залепена горе; двоен клик – скок),
   редове = слоеве (заглавка: клик – Свойства на слоя, десен клик – меню), блокове (влачене във времето,
   в друг слой от същия вид, в друга стъпка; дължина), пускане на аудио файлове от Finder, качване.
   ===================================================================== */

/* ------------------------------------------------------------------ мащаб
   Автоматично: цялата стъпка до края на последния елемент + 20% празно място (за добавяне нататък);
   музиката в цикъл се брои до 20 сек (cueLength).
   Колелцето върху линийката (или щипване / ⌘+колелце навсякъде) увеличава и намалява около мишката –
   отдалечава се до цялата музика (целият файл) + 20%. Плъзгачът „Мащаб“: вляво докрай = автоматично. */
const LABEL_W = 136;
const TL_EXTRA = 1.2, PPS_MAX = 120, ZOOM_MAX = 1200;   // ZOOM_MAX: до 1200 px/сек – за наместване до стотни
/* Залепване по мрежата според мащаба: колкото по-близо, толкова по-фино (≈8 px на деление), до 0,01 сек.
   С Alt – без залепване (през 0,01 сек). Важи за местене, дължина, нов елемент, ← →. */
const SNAPS = [0.01, 0.02, 0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5];
const snapStep = () => SNAPS.find(s => s * pps >= 8) || 5;
const snapT = (t, free) => { const q = free ? 0.01 : snapStep(); return Math.max(0, Math.round(Math.round(t / q) * q * 100) / 100); };
const tlSpan = cue => Math.max(10, Math.max(cueLength(cue), endMarkAt(cue) + 0.5) * TL_EXTRA);   // маркерът „край“ винаги се вижда
const tlAvail = () => Math.max(200, $('#tlScroll').clientWidth - LABEL_W - 4);
const fitPps = cue => clamp(tlAvail() / tlSpan(cue), 1, PPS_MAX);
function fullLength(c) {           // докъде стигат елементите с пълната си дължина (музиката – целият файл)
  let m = 0;
  for (const it of c.items) m = Math.max(m, (it.start || 0) + (itemDur(it) || (it.type === 'pp' ? 4 : 10)));
  return m;
}
const tlFull = cue => Math.max(tlSpan(cue), fullLength(cue) * TL_EXTRA);
const minPps = cue => Math.max(0.05, Math.min(fitPps(cue), tlAvail() / tlFull(cue)));
const maxPps = cue => Math.max(ZOOM_MAX, fitPps(cue) * 4);
function syncZoom(cue) {           // плъзгачът показва мащаба: 0 = автоматично
  const z = $('#zoom'); if (!z || !cue) return;
  const fit = fitPps(cue), mx = maxPps(cue);
  z.value = zoomManual && pps > fit ? Math.round(100 * Math.log(pps / fit) / Math.log(mx / fit)) : 0;
}
function setZoom(cue, np, anchorX) {   // anchorX – пиксела от левия край на #tlScroll, който остава на място
  const scroll = $('#tlScroll'), fit = fitPps(cue);
  const ax = anchorX ?? (scroll.clientWidth - LABEL_W) / 2 + LABEL_W;
  const t = Math.max(0, (scroll.scrollLeft + ax - LABEL_W) / pps);
  np = clamp(np, minPps(cue), maxPps(cue));
  zoomManual = Math.abs(np / fit - 1) > 0.01;
  pps = zoomManual ? np : fit;
  renderTimeline();
  scroll.scrollLeft = Math.max(0, LABEL_W + t * pps - ax);
}
function zoomSlider(v) {
  const cue = curCue(); if (!cue) return;
  const fit = fitPps(cue);
  setZoom(cue, v > 0 ? fit * Math.pow(maxPps(cue) / fit, v / 100) : fit);
}
function onTlWheel(e) {
  const cue = curCue(); if (!cue) return;
  const onRuler = e.target.closest && e.target.closest('.ruler');
  if (!onRuler && !e.ctrlKey && !e.metaKey) return;              // иначе колелцето превърта както винаги
  if (!e.ctrlKey && !e.metaKey && Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;   // хоризонтално плъзгане – превърта
  e.preventDefault();
  const dy = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1);
  setZoom(cue, pps * Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.002)), e.clientX - $('#tlScroll').getBoundingClientRect().left);
}

/* ------------------------------------------------------------------ render: timeline */
function renderTimeline() {
  const tl = $('#timeline'); const scroll = $('#tlScroll');
  const cue = curCue();
  tl.innerHTML = '';
  const tag = $('#tlTag'), sb = standbyIdx();
  if (cue) cueHead($('#tlTitle'), sel.cue); else $('#tlTitle').textContent = tx('Timeline');
  if (cue && sel.cue === live.cue && live.stoppedAt == null) { tag.textContent = tx('NOW'); tag.className = 'state-tag run'; }
  else if (cue && sel.cue === sb) { tag.textContent = tx('NEXT'); tag.className = 'state-tag sb'; }
  else { tag.textContent = tx('SELECTED'); tag.className = 'state-tag'; }
  if (!cue) return;
  const len = tlSpan(cue), avail = tlAvail();
  if (!zoomManual) pps = fitPps(cue);
  syncZoom(cue);
  const W = Math.max(avail, (zoomManual ? tlFull(cue) : len) * pps);   // ръчен мащаб – може да се превърти до края на всичко
  // линийка (залепена горе): на пауза – клик мести линията там и чака интервал; докато върви – двоен клик скача и продължава
  const ruler = h('div', { class: 'ruler' }, h('div', { class: 'lane-label', title: tx('Paused: click – moves the position; Space plays from there.\nWhile playing: drag the moving line or double-click – jump') }, tx('⇥ jump')));
  const rt = h('div', { class: 'track', style: `width:${W}px`, title: tx('Paused: click – goes there and waits for Space.\nWhile playing: drag the moving line or double-click') });
  const step = [0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120].find(s => s * pps >= 46) || 120;
  for (let k = 0; k * step * pps < W; k++) { const s = k * step; rt.append(h('div', { class: 'tick', style: `left:${s * pps}px` }, step < 1 ? fmtT(s) : fmtClock(s))); }
  const onRuler = e => { if ((e.type === 'dblclick' && e.target.id === 'phHandle') || e.target.closest('#endFlag')) return; const r = rt.getBoundingClientRect(); seekTo(sel.cue, (e.clientX - r.left) / pps); };
  rt.addEventListener('dblclick', onRuler);
  rt.addEventListener('click', e => { if (ctx && (live.pausedAt || (editing() && !isRunning()))) onRuler(e); });      // в Шоу, преди да е тръгнало – само двоен клик
  const handle = h('div', { id: 'phHandle', title: tx('Grab and drag, even while playing – it goes on from where you drop it') });      // хваща я onTlDown
  rt.append(handle);
  // маркер „край“: тук стъпката прави избраното „В края на стъпката“ (Редакция: влачи – ръчен край; двоен клик – пак по блоковете)
  const em = endMarkInfo(cue, sel.cue);
  const flag = h('div', { id: 'endFlag', class: em.cls, style: `left:${em.t * pps}px`, title: em.title }, em.label);
  flag.addEventListener('dblclick', e => { e.stopPropagation(); if (editing() && manualEnd(cue)) setCueEnd(cue, null); });
  if (editing()) flag.addEventListener('pointerdown', e => dragEndMark(e, cue));
  rt.append(flag);
  ruler.append(rt); tl.append(ruler);
  // редове = слоевете на проекта
  for (const L of show.layers) {
    if (L.kind === 'action') continue;                  // действията са в СЕГА, между репликите – не във времето
    const track = h('div', { class: 'track', style: `width:${W}px`, 'data-layer': L.id });
    const label = h('div', { class: 'lane-label', 'data-layer': L.id,
      title: L.name + ' – ' + LAYER_KINDS[L.kind].long + (L.carry ? tx(' · continues') : '') + (editing() ? tx('\nClick – properties · double-click – name · right-click – menu') : '') },
      h('span', { class: 'g' }, layerGlyph(L)), h('span', { class: 'ln' }, L.name), L.carry ? h('span', { class: 'carry', title: tx('Continues in the next cues') }, '→') : null, layerSwitch(L));
    const empty = !cue.items.some(i => i.layer === L.id);
    const row = h('div', { class: 'lane' + (sel.layer === L.id && !sel.item ? ' sel' : '') + (empty ? ' empty' : '') + (layerOn(L) ? '' : ' off'), style: '--c:' + layerColor(L), 'data-layer': L.id }, label, track);
    label.addEventListener('click', () => { if (editing()) selectLayer(L.id); });
    label.addEventListener('dblclick', () => { if (editing()) renameLayer(L); });
    label.addEventListener('contextmenu', e => { e.preventDefault(); if (editing()) layerMenu(e, L); });
    for (let k = 0; k * step * pps < W; k++) track.append(h('div', { class: 'tick minor', style: `left:${k * step * pps}px` }));
    for (const it of cue.items.filter(i => i.layer === L.id)) track.append(makeBlock(it, cue, len));
    track.addEventListener('dblclick', e => {
      if (!editing()) return;
      if (e.target !== track && !e.target.classList.contains('tick')) return;
      const t = Math.max(0, (e.clientX - track.getBoundingClientRect().left) / pps);
      const it = newItem(LAYER_KINDS[L.kind].types[0], snapT(t), L.id);
      edit(() => cue.items.push(it), { render: false }); sel.item = it.id; renderAll();
    });
    const takesFiles = e => editing() && [...e.dataTransfer.types].includes('Files') && (L.kind === 'audio' || (L.kind === 'screen' && ownOut()) || (e.target.closest && e.target.closest('.blk.line')));
    track.addEventListener('dragover', e => { if (takesFiles(e)) { e.preventDefault(); track.classList.add('dragover'); } });
    track.addEventListener('dragleave', () => track.classList.remove('dragover'));
    track.addEventListener('drop', e => {
      track.classList.remove('dragover');
      if (!takesFiles(e)) return; e.preventDefault();
      const rect = track.getBoundingClientRect();
      dropFiles(e.dataTransfer.files, L, cue, Math.max(0, (e.clientX - rect.left) / pps), e.target.closest('.blk'));
    });
    tl.append(row);
  }
  if (!show.layers.length) tl.append(h('div', { class: 'empty' }, tx('No layers. “+ Layer” at the top right.')));
  if (em.pause > 0.01) tl.append(h('div', { id: 'endPause', style: `left:${LABEL_W + (em.t - em.pause) * pps}px;width:${em.pause * pps}px` }));
  tl.append(h('div', { id: 'endMark', class: em.cls, style: `left:${LABEL_W + em.t * pps}px` }));
  tl.append(h('div', { id: 'playhead' }));
  $('#tlHint').textContent = lineRuns() ? tx('Grab the line and move it – it goes on from where you drop it')
    : !editing() ? tx('Paused: click the ruler – goes there · while playing: drag the line')
    : sel.item ? tx('← → move (Shift – 0.01 s) · Alt while dragging – no snapping · Delete – delete')
    : tx('Double-click in a layer – new block · file from Finder – into the layer · the “end” above can be dragged');
  tickPlayhead();
}
/* Маркерът „край“: къде е, какво пише на флагчето („→ 6“, „↻ ×2“, „чака GO“), подсказка */
function endMarkInfo(c, i) {
  const man = manualEnd(c), kind = END_KINDS.includes(c.end) ? c.end : 'wait', a = autoEnd(c);
  const t = endMarkAt(c), on = kind !== 'wait' && hasEnd(c);
  const k = kind === 'goto' ? show.cues.findIndex(x => x.id === c.endTarget) : -1;
  const label = !on ? tx('waits for GO') : kind === 'next' ? (i + 1 < show.cues.length ? '→ ' + (i + 2) : tx('end'))
    : kind === 'goto' ? '→ ' + (k >= 0 ? k + 1 : '?') : '↻' + (+c.endTimes > 0 ? ' ×' + Math.round(+c.endTimes) : '');
  const title = tx('End of the cue: ') + fmt(t) + (man ? tx(' (by hand)') : tx(' (by the blocks') + (a.unknown ? tx('; a length is unknown') : '') + ')')
    + ' · ' + (on ? endText(i) : tx('waits for GO'))
    + (editing() ? tx('\nDrag – end by hand: later – silence, earlier – stops earlier') + (man ? tx('\nDouble-click – by the blocks again') : '') : '');
  return { t, pause: man ? 0 : t - a.t, label: label + (!man && a.unknown ? ' ?' : ''), title, cls: (man ? 'manual' : 'auto') + (on ? '' : ' wait') };
}
/* Влачене в тайм-лайна. Слуша целия прозорец, не самия блок: пауза, GO или край на стъпката прерисуват тайм-лайна и хванатото
   изчезва – преди пускането се губеше и маркерът оставаше скрит до презареждане (23.12.2026). Затова и move търси елементите наново.
   move(ev) – при местене; done(ok) – точно веднъж: ok – пуснато; false – отказ. Връща спирачката (отказ).
   Пуснато е и когато краят дойде „накъсано“: истинската мишка може да се мръдне с вече отпуснат бутон, преди да дойде pointerup, или системата
   да прекъсне влаченето – важи мястото, където се вижда хванатото (24.12: това беше отказ и линията се връщаше). Загуба на фокус не прекъсва.
   Отказ: смяна на стъпката и изтървано пускане – мишката се появява без бутон далеч от последното място. */
const DROP_NEAR = 60;                                                // точки
let dragEnd = '';                                                    // как свърши последното влачене – праща се в /api/status
function dragPointer(e, move, done, el = e.currentTarget) {
  const id = e.pointerId; let over = false, last = e;
  try { el.setPointerCapture(id); } catch {}
  const end = (ok, why) => {
    if (over) return; over = true; dragEnd = why + (ok ? '' : tx(' – cancelled'));
    window.removeEventListener('pointermove', mv, true); window.removeEventListener('pointerup', up, true); window.removeEventListener('pointercancel', no, true);
    done(ok);
  };
  const mv = ev => {
    if (ev.pointerId !== id) return;
    if (ev.pointerType !== 'mouse' || (ev.buttons & 1)) { last = ev; return move(ev); }
    const near = Math.hypot(ev.clientX - last.clientX, ev.clientY - last.clientY) < DROP_NEAR;
    if (near) move(ev);
    end(near, tx('no button'));
  };
  const up = ev => { if (ev.pointerId === id) end(true, tx('released')); }, no = ev => { if (ev.pointerId === id) end(ev.pointerType === 'mouse', tx('interrupted by the system')); };
  window.addEventListener('pointermove', mv, true); window.addEventListener('pointerup', up, true); window.addEventListener('pointercancel', no, true);
  return () => end(false, tx('cue changed'));
}
const tlTime = ev => (ev.clientX - $('#timeline .ruler .track').getBoundingClientRect().left) / pps;      // секундата под мишката
/* Влачене на маркера „край“ (Редакция): пускаш – ръчен край там (залепва по мрежата; Alt – без) */
function dragEndMark(e, cue) {
  if (e.button !== 0 || !editing()) return;
  e.preventDefault(); e.stopPropagation();
  const x0 = e.clientX; let t = null;
  const stop = dragPointer(e, ev => {
    if (curCue() !== cue) return stop();                             // стъпката се смени
    if (t == null && Math.abs(ev.clientX - x0) < 3) return;          // клик / двоен клик не мести
    document.body.classList.add('scrubbing');
    t = Math.max(END_MIN, snapT(tlTime(ev), ev.altKey));
    const fl = $('#endFlag'), line = $('#endMark');
    fl.style.left = t * pps + 'px'; fl.textContent = fmtT(t);
    line.style.left = (LABEL_W + t * pps) + 'px'; line.className = 'manual';
  }, ok => {
    document.body.classList.remove('scrubbing');
    if (t == null) return;
    if (ok && curCue() === cue) setCueEnd(cue, t); else renderTimeline();
  });
}
/* Зелената линия се хваща и докато върви (24.12.2026, поискано): стои при мишката, сценката тече; пускаш – продължава оттам
   (на пауза или спряно – чака интервал). Хваща се на линийката и през слоевете; в Редакция – от всяко място на линийката.
   Тя бяга надясно, а ръката закъснява – затова зоната е по-широка отляво (nearLine). Клик без местене не скача. */
let scrub = null;                                                    // хваната линия: { cue, t, moved, stop } – tickPlayhead я рисува при мишката
const lineRuns = () => isRunning() && !live.pausedAt && sel.cue === live.cue;
function nearLine(e, pad) {
  const hd = $('#phHandle'); if (!hd || hd.style.display !== 'block') return false;
  const dx = tlTime(e) * pps - parseFloat(hd.style.left);
  return dx <= pad && dx >= -pad - (lineRuns() ? Math.min(28, pps * 0.25) : 0);
}
/* какво хваща мишката: 'line' – самата линия; 'ruler' – друго място на линийката (Редакция); null – нищо */
function lineHit(e) {
  const el = e.target;
  if (!el.closest || !el.closest('.track') || (editing() && el.closest('#endFlag'))) return null;
  if (el.closest('.ruler')) return nearLine(e, 12) ? 'line' : editing() ? 'ruler' : null;
  return lineRuns() && nearLine(e, 6) ? 'line' : null;               // през слоевете – само докато върви; иначе блоковете са отгоре
}
function onTlDown(e) {
  const hit = e.button === 0 && curCue() ? lineHit(e) : null; if (!hit) return;
  e.preventDefault(); e.stopPropagation();
  if (scrub) scrub.stop();
  const x0 = e.clientX, blk = e.target.closest('.blk'), s = scrub = { cue: curCue(), t: null, moved: false };
  const hold = ev => { s.t = Math.max(0, tlTime(ev)); document.body.classList.add('scrubbing'); tickPlayhead(); };
  s.stop = dragPointer(e, ev => { if (!s.moved && Math.abs(ev.clientX - x0) < 3) return; s.moved = true; hold(ev); }, ok => {
    scrub = null; document.body.classList.remove('scrubbing');
    if (ok && s.moved) seekTo(sel.cue, s.t);
    else if (ok && blk && editing()) pickBlock(blk.dataset.id);      // клик на блока под линията – избира го
    tickPlayhead();
  }, e.target);
  if (hit === 'line') hold(e);                                       // веднага спира при мишката
}
const onTlHover = e => $('#timeline').classList.toggle('near-line', !e.buttons && lineHit(e) === 'line');
function pickBlock(id) {
  sel.item = id; $$('.blk.sel').forEach(x => x.classList.remove('sel'));
  const b = $('#timeline .blk[data-id="' + id + '"]'); if (b) b.classList.add('sel');
  renderInspector();
}
function makeBlock(it, cue, len) {
  const d = itemDur(it), L = layerOf(it), loops = it.type === 'audio' && it.loop !== false;
  let w;
  if (it.type === 'pp' && !d) w = 130;
  else if (loops) w = Math.max((d || 10), len - it.start) * pps;
  else w = (d ?? 10) * pps;
  w = Math.max(w, 26);
  const file = itemFile(it);
  const missing = (it.type === 'audio' && (!it.file || !media.some(m => m.path === it.file))) || (it.type === 'line' && it.backup && !media.some(m => m.path === it.backup));
  const cls = ['blk', it.type];
  if (it.id === sel.item) cls.push('sel');
  if (sel.cue === live.cue && live.fired.has(it.id)) cls.push('fired');
  if ([...playing].some(p => p.item && p.item.id === it.id && !p.stopping)) cls.push('on');
  if (loops) cls.push('loop');
  if (it.type === 'pp' && !d) cls.push('instant');
  if (missing) cls.push('missing');
  if (isDemo(file)) cls.push('demo');
  const afterEnd = manualEnd(cue) && cue.end && cue.end !== 'wait' && it.start >= cue.endAt - 0.005;   // след края – няма да тръгне
  if (afterEnd) cls.push('after-end');
  let sub = fmtT(it.start) + (d ? ' → ' + fmtT(it.start + d) : '');
  if (it.type === 'line') sub = fmtT(it.start) + (it.backup ? tx(' · recording ✓') : tx(' · no recording'));
  if (missing && it.type !== 'line') sub = tx('⚠ missing file');
  const resizable = it.type === 'fade' || (it.type === 'audio' && it.loop === false);
  const b = h('div', { class: cls.join(' '), 'data-id': it.id, style: `left:${it.start * pps}px;width:${w}px;--c:${layerColor(L)}`, title: itemTitle(it) + '\n' + (L ? L.name : '—') + tx(' · from ') + fmt(it.start) + (file ? ' · ' + baseName(file) : '') + (editing() ? tx('\nDrag – move') + (resizable ? tx(' · the right edge – length') : '') + tx(' · double-click – jump here · right-click – menu') : tx('\nDouble-click – jump here')) },
    h('div', { class: 'bt' }, itemGlyph(it) + ' ' + itemTitle(it)), h('div', { class: 'bs' }, sub),
    file && (it.mute || dbOf(itemLvl(it)) !== 0) ? h('div', { class: 'lvl-b' + (it.mute ? ' muted' : ''), title: it.mute ? tx('Muted in this cue') : tx('Level of this sound') }, it.mute ? tx('muted') : fmtDb(itemLvl(it))) : null,
    resizable && editing() ? h('div', { class: 'rz' }) : null);
  if (afterEnd) b.title += tx('\nAfter the end of the cue – it will not start');
  b.addEventListener('contextmenu', e => { e.preventDefault(); if (!editing()) return; sel.item = it.id; renderInspector(); blockMenu(e, it, cue); });
  b.addEventListener('dblclick', e => { if (e.target.classList.contains('rz')) return; seekTo(sel.cue, it.start); });
  b.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    if (!editing()) return;
    e.preventDefault();
    const resize = e.target.classList.contains('rz');
    const x0 = e.clientX, s0 = it.start, d0 = itemDur(it) || 1; let moved = false; const snap = JSON.stringify(show);
    pickBlock(it.id);
    let overCue = null, overLane = null;
    const stop = dragPointer(e, ev => {
      const dx = ev.clientX - x0, b = $('#timeline .blk[data-id="' + it.id + '"]');
      if (!b || findItem(it.id) !== it) return stop();               // показана е друга стъпка или блокът е отменен
      if (!moved && Math.abs(dx) < 3 && Math.abs(ev.clientY - e.clientY) < 3) return; moved = true;
      const q = v => snapT(v, ev.altKey);
      if (resize) {
        const nd = Math.max(0.1, q(d0 + dx / pps));
        if (it.type === 'fade') it.fade = nd;
        else { const full = durations[it.file]; let to = (it.from || 0) + nd; if (full && to >= full - 0.05) to = 0; it.to = to; }
        b.style.width = Math.max(26, (itemDur(it) || nd) * pps) + 'px';
        b.querySelector('.bs').textContent = fmtT(it.start) + ' → ' + fmtT(it.start + (itemDur(it) || nd));
        return;
      }
      let s = Math.max(0, q(s0 + dx / pps));
      it.start = s; b.style.left = s * pps + 'px';
      b.querySelector('.bs').textContent = fmtT(s);
      // пускане върху стъпка в списъка вляво → премества елемента там
      const el = document.elementFromPoint(ev.clientX, ev.clientY);
      const row = el && el.closest && el.closest('#cues .cue');
      if (overCue && overCue !== row) overCue.classList.remove('droptarget');
      overCue = row && show.cues[+row.dataset.i] !== cue ? row : null;
      if (overCue) overCue.classList.add('droptarget');
      // в друг слой от същия вид (напр. от „Гласове“ в „Музика“)
      const lane = !overCue && el && el.closest && el.closest('#timeline .lane[data-layer]');
      const L2 = lane && lane.dataset.layer !== it.layer ? layerById(lane.dataset.layer) : null;
      const next = L2 && fitsLayer(it, L2) ? lane : null;
      if (overLane && overLane !== next) overLane.classList.remove('droplane');
      overLane = next; if (overLane) overLane.classList.add('droplane');
    }, ok => {
      if (overLane) overLane.classList.remove('droplane');
      if (overCue) overCue.classList.remove('droptarget');
      if (findItem(it.id) !== it) return;
      if (!ok) overCue = overLane = null;                            // прекъснато – остава в своята стъпка и слой
      if (overCue) {
        const j = +overCue.dataset.i;
        it.start = s0; pushUndo(snap); cue.items = cue.items.filter(x => x !== it); show.cues[j].items.push(it);
        scheduleSave(); toast(tx('“') + itemTitle(it).slice(0, 40) + tx('” was moved to cue ') + (j + 1), false); renderAll(); return;
      }
      if (overLane) {
        const L2 = layerById(overLane.dataset.layer);
        it.layer = L2.id;
        toast(tx('“') + itemTitle(it).slice(0, 40) + tx('” is in layer “') + L2.name + tx('”'), false);
      }
      if (moved) { pushUndo(snap); scheduleSave(); renderAll(); }
    });
  });
  b.addEventListener('dragover', e => { if (editing() && ['line', 'audio', ...(ownOut() ? ['pp'] : [])].includes(it.type) && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
  return b;
}
function tickPlayhead() {
  const ph = $('#playhead'), hd = $('#phHandle'); if (!ph) return;
  if (scrub && curCue() !== scrub.cue) return scrub.stop();          // стъпката се смени, докато се влачи – няма скок в другата
  const held = !!scrub && scrub.t != null;
  ph.classList.toggle('scrub', held);
  if (held) {
    ph.style.display = hd.style.display = 'block'; ph.style.left = (LABEL_W + scrub.t * pps) + 'px'; hd.style.left = scrub.t * pps + 'px'; hd.dataset.t = fmt(scrub.t);
    return;
  }
  const q = cuedAt(sel.cue);
  if (q != null || (live.cue >= 0 && sel.cue === live.cue)) {
    const t = q ?? cueElapsed(), still = q != null || live.stoppedAt != null;
    ph.style.display = 'block'; ph.style.left = (LABEL_W + t * pps) + 'px';
    ph.classList.toggle('stopped', still);
    if (hd) { hd.style.display = 'block'; hd.style.left = t * pps + 'px'; hd.classList.toggle('stopped', still); }
  } else {
    // показана е друга стъпка: линия няма; в Редакция главичката чака на 0:00 (сива) – влачи я за скок
    ph.style.display = 'none';
    if (hd) { hd.style.display = editing() ? 'block' : 'none'; hd.style.left = '0px'; hd.classList.add('stopped'); }
  }
}

/* Аудио файлове от Finder върху ред: качват се в проекта (Аудио/Музика за слой, който продължава, иначе Аудио/Гласове).
   Върху блок – сменят файла му; върху реплика – стават неин запис за резерва. */
async function dropFiles(files, L, cue, t, blkEl) {
  if (L.kind === 'screen' && ownOut()) return dropScreen(files, L, cue, t, blkEl ? cue.items.find(i => i.id === blkEl.dataset.id) : null);
  const audio = [...files].filter(f => /\.(mp3|wav|m4a|aac|aif|aiff|ogg|flac|caf)$/i.test(f.name));
  if (!audio.length) return toast(tx('Drop an audio file (mp3, wav, m4a…)'), true);
  const target = blkEl ? cue.items.find(i => i.id === blkEl.dataset.id) : null;
  const folder = target && target.type === 'line' ? 'Деца (бекъп)' : L.carry ? 'Музика' : 'Гласове';
  const paths = await copyIn(audio, folder);
  if (!paths.length || !show.cues.includes(cue)) return;
  if (target && target.type === 'line') { edit(() => { target.backup = paths[0]; }); sel.item = target.id; renderAll(); return toast(tx('The backup recording was added to “') + (target.who || tx('line')) + tx('”'), false); }
  if (target && target.type === 'audio') { edit(() => { target.file = paths[0]; }); sel.item = target.id; renderAll(); return toast(tx('The file was changed: ') + baseName(paths[0]), false); }
  if (L.kind !== 'audio') return;
  let at = snapT(t);
  edit(() => {
    for (const p of paths) {
      const it = newItem('audio', at, L.id); it.file = p;
      cue.items.push(it); sel.item = it.id;
      at += Math.ceil(durations[p] || 5);
    }
  });
}
async function upload(file, folder, url = '/api/upload/' + encodeURIComponent(folder) + '/') {
  try {
    const r = await fetch(withP(url + encodeURIComponent(file.name)), { method: 'PUT', body: file });
    const j = await r.json(); if (!j.ok) throw new Error(j.error);
    toast(j.how === 'same' ? tx('Already in the project – not duplicated: ') + j.path : j.how === 'renamed' ? tx('Another file has this name – the copy is “') + baseName(j.path) + tx('”') : tx('Copied to the project: ') + j.path, false);
    return j.path;
  } catch (e) { toast(tx('The upload failed: ') + file.name + ' – ' + e.message, true); return null; }
}
