'use strict';
/* =====================================================================
   ui-screens.js – „Екрани“: какво има СЕГА на стената, на Live Stream и на екраните на сцената, без да се отваря ProPresenter.

   Чете се от ProPresenter (GET /api/screens на сървъра, веднъж в секунда, само докато панелът е отворен), а не от това, което
   пултът мисли, че е пратил. Само показва: нищо тук не праща команда. Картинката е неподвижен кадър от видеото, не жив образ.
   ===================================================================== */
const SCR_FOLD = 'scenka.screens.edit';                     // '0' – в Редакция е свит само панелът; в Шоу се свива цялата дясна лента (sideFold)
const SCR_H = () => 'scenka.screensH.' + mode;              // колко височина най-много му дава операторът (няма – SCR_PART от лентата)
const SCR_PICK = 'scenka.screensShown';                     // кои екрани се виждат и в какъв ред (имена); няма – всички за публиката + „Stage 75"“
const scrOpen = () => !sideFolded('R') && (!editing() || localStorage.getItem(SCR_FOLD) !== '0');
let scrData = null, scrErr = '', scrBusy = false, scrFails = 0;
const scrPics = new Map();                                  // uuid на медия → адрес на картинката ('' – още идва или няма)

const scrPicked = () => { try { const a = JSON.parse(localStorage.getItem(SCR_PICK)); return Array.isArray(a) ? a : null; } catch { return null; } };
const scrShown = s => { const p = scrPicked(); return p ? p.includes(s.name) : s.audience || /^stage 75/i.test(s.name); };

/* Видимите, в реда на оператора (влаченето и „Избери“ го пазят) */
const scrVisible = all => { const p = scrPicked(), l = all.filter(scrShown); return p ? l.sort((a, b) => p.indexOf(a.name) - p.indexOf(b.name)) : l; };

/* Отговорът на ProPresenter → по един ред за екран: { name, audience, ratio, pic, text, next, note, t, len } */
function scrList(d) {
  if (d.own) return ownScreens(d.own);
  const L = d.layers || {}, looks = (d.look && d.look.screens) || [], cur = (d.slide && d.slide.current && d.slide.current.text) || '';
  const next = (d.slide && d.slide.next && d.slide.next.text) || '', item = d.item && d.item.item, v = d.video || {};
  const media = L.media ? { uuid: (item && item.uuid) || v.uuid || '', name: (item && item.name) || v.name || '' } : null;
  const runs = media && v.uuid === media.uuid && v.duration > 0;
  let a = -1;
  const rank = s => s.ratio > 2.2 && s.audience ? 0 : /^stage 75/i.test(s.name) ? 1 : 2;      // стената, екранът за децата, другите
  return (d.screens || []).map(s => {
    const o = { name: s.id.name, audience: s.screen_type === 'audience', ratio: s.size && s.size.height ? s.size.width / s.size.height : 16 / 9, pic: '', text: '', next: '', note: '', t: 0, len: 0 };
    if (!o.audience) {
      const m = (d.stage || []).find(x => x.screen && x.screen.uuid === s.id.uuid);
      return Object.assign(o, { text: cur, next, note: m && m.layout ? tx('layout “') + m.layout.name + tx('”') : '' });
    }
    const k = looks[++a] || {};                             // Look-ът описва екраните за публиката по ред
    if (d.on === false) return Object.assign(o, { note: tx('off'), off: true });
    if (media && k.media) Object.assign(o, { pic: media.uuid, note: media.name }, runs ? { t: +d.time || 0, len: v.duration, paused: !v.is_playing } : {});
    if (L.slide && k.slide) o.text = cur;
    const more = [['video_input', tx('camera')], ['messages', tx('message')], ['announcements', tx('announcements')], ['props', tx('logo')]].filter(([x]) => L[x] && k[x]).map(x => x[1]);
    if (more.length) o.note = [o.note, ...more].filter(Boolean).join(' + ');
    return o;
  }).sort((x, y) => rank(x) - rank(y));
}
function scrPic(uuid) {
  if (!uuid) return '';
  if (!scrPics.has(uuid)) {
    scrPics.set(uuid, '');
    if (!TEST) fetch('/pp/v1/media/' + uuid + '/thumbnail?quality=480').then(r => { if (!r.ok) throw 0; return r.blob(); })
      .then(b => { scrPics.set(uuid, URL.createObjectURL(b)); renderScreens(); }).catch(() => setTimeout(() => scrPics.delete(uuid), 10000));
  }
  return scrPics.get(uuid);
}
function scrCard(s) {
  const pic = s.src || (ownOut() ? '' : scrPic(s.pic)), empty = s.off ? tx('off') : s.pic ? (pic ? '' : s.note) : s.audience ? tx('black') : tx('no text');
  return h('figure', { class: 'scr', 'data-scr': s.name, title: (s.text ? s.text + '\n' : '') + tx('Drag – moves the screen in the row'), onpointerdown: e => scrGrab(e, s.name) },
    h('div', { class: 'pic', style: pic ? 'background-image:url("' + pic + '")' : '' },
      s.text ? h('span', { style: '--fs:' + (100 * Math.sqrt(s.ratio / (s.text.length + 10))).toFixed(1) + 'cqh' }, s.text) : empty ? h('span', { class: 'none' }, empty) : null,
      s.len ? h('div', { class: 'bar', style: 'width:' + Math.min(100, s.t / s.len * 100).toFixed(1) + '%' }) : null),
    h('figcaption', null, h('b', null, s.name), h('i', { title: s.note }, s.note), s.len && (s.ratio > 2.2 || ownOut()) ? h('span', null, (s.paused ? '❚❚ ' : '') + fmtClock(s.t) + ' / ' + fmtClock(s.len)) : null));
}
let scrKey = '';
function renderScreens() {
  const box = $('#screens'); if (!box || scrDrag) return;     // докато се влачи, картите не се сменят под мишката
  let all = [];
  try { if (scrData) all = scrList(scrData); } catch { scrData = null; scrErr = tx('Unexpected answer from ProPresenter – the screens cannot be shown'); }     // панелът никога не спира пулта
  const open = scrOpen(), list = ownOut() ? all : scrVisible(all);
  const key = JSON.stringify([open, scrErr, list, list.map(s => scrPics.get(s.pic) || ''), all.length]);
  if (key === scrKey && box.firstChild) return scrLayout();  // нищо ново – не се прерисува (веднъж в секунда)
  scrKey = key; scrRatios = scrErr ? [] : list.map(s => s.ratio);
  box.innerHTML = ''; box.classList.toggle('shut', !open);
  box.append(h('div', { class: 'scr-h' }, h('div', { class: 'col-h', title: tx('What is on the screens now – read from ProPresenter.\nIt only shows. The picture is a frame from the video.') }, tx('Screens')),
    open && all.length && !ownOut() ? h('button', { class: 'sm ghost', title: tx('Which screens to see'), onclick: e => scrMenu(e, all) }, tx('Choose')) : null,
    h('button', { class: 'sm ghost', 'data-k': 'scr-fold', title: open ? tx('Hide the screens') + (editing() ? '' : tx(' – the arrow on the right brings them back')) : tx('Show the screens'), onclick: scrToggle }, open ? '▾' : '▸')));
  if (!open) return;
  if (scrErr) box.append(h('div', { class: 'note warn' }, scrErr, ownOut() ? h('button', { class: 'sm', onclick: openWall }, tx('Open')) : null));
  else if (!scrData) box.append(h('div', { class: 'empty' }, ownOut() ? tx('checking…') : TEST ? tx('Test address – nothing is read') : tx('Reading from ProPresenter…')));
  else box.append(h('div', { class: 'scr-list' }, ...list.map(scrCard)));
  if (scrData && !scrErr && !list.length) box.append(h('div', { class: 'empty' }, tx('No screen chosen')));
  scrLayout();
}
/* Подредбата: пробва всички начини да се накъса редът на оператора и взима този, при който и най-малката картинка е възможно най-едра в W × H.
   Екраните в един ред са с еднаква височина и заедно запълват широчината, каквито и да са по размер. → { at: [{x, y, w, h}], height } */
const SCR_GAP = 10, SCR_CAP = 20, SCR_ROW = 6, SCR_PART = .4;
function scrFit(ratios, W, H) {
  const n = ratios.length; let best = null;
  for (let mask = 0; mask < 1 << Math.max(0, n - 1); mask++) {
    const rows = [[]];
    ratios.forEach((r, i) => { rows[rows.length - 1].push(i); if (i < n - 1 && mask >> i & 1) rows.push([]); });
    const sums = rows.map(r => r.reduce((a, i) => a + ratios[i], 0)), full = rows.map((r, k) => (W - SCR_GAP * (r.length - 1)) / sums[k]);
    const f = Math.min(1, (H - rows.length * SCR_CAP - (rows.length - 1) * SCR_ROW) / full.reduce((a, x) => a + x, 0));
    if (f < .2 && mask) continue;                             // толкова редове не се събират
    const hs = full.map(x => x * Math.max(f, .2)), area = Math.min(...rows.flatMap((r, k) => r.map(i => hs[k] * hs[k] * ratios[i]))) + hs.reduce((a, x, k) => a + x * x * sums[k], 0) / 1e3;
    if (!best || area > best.area) best = { area, rows, hs, sums };
  }
  const at = []; let y = 0;
  best.rows.forEach((r, k) => {
    const hh = best.hs[k]; let x = (W - best.sums[k] * hh - SCR_GAP * (r.length - 1)) / 2;
    for (const i of r) { at[i] = { x, y, w: ratios[i] * hh, h: hh }; x += ratios[i] * hh + SCR_GAP; }
    y += hh + SCR_CAP + SCR_ROW;
  });
  return { at, height: y - SCR_ROW };
}
let scrRatios = [], scrSizing = false;                       // scrSizing – влачи се ръбът: панелът е точно до мишката, после прилепва
const scrRoom = () => Math.max(90, $('#side').clientHeight - 215);                     // под екраните остава място за Свойства / „Звучи сега“
function scrLayout() {
  const box = $('#screens .scr-list'); if (!box || !scrRatios.length || !box.clientWidth) return;
  const H = clamp(+localStorage.getItem(SCR_H()) || $('#side').clientHeight * SCR_PART, 90, scrRoom()), fit = scrFit(scrRatios, box.clientWidth, H);
  $$('.scr', box).forEach((c, i) => { const p = fit.at[i]; c.style.cssText = `left:${p.x}px;top:${p.y}px;width:${p.w}px`; c.firstChild.style.height = p.h + 'px'; });
  box.style.height = (scrSizing ? Math.max(H, fit.height) : fit.height) + 'px';
}
/* Влачене на долния ръб (височина) или на ъгъла (и ширина). Ако картинките вече са колкото широчината, надолу расте и тя */
function scrSize(e, both) {
  const box = $('#screens .scr-list'); if (e.button !== 0 || !box) return;
  e.preventDefault();
  const x0 = e.clientX, y0 = e.clientY, h0 = box.clientHeight, w0 = sideW('R'), b0 = box.clientWidth, cls = both ? 'corner-drag' : 'splitting'; let moved = false, wide = both;
  dragPointer(e, ev => {
    if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return;
    moved = scrSizing = true; document.body.classList.add(cls);
    const H = Math.max(90, Math.round(h0 + ev.clientY - y0)), max = sideClamp('R', 1e5); let w = both ? w0 + x0 - ev.clientX : w0;
    if (!both) while (w < max && scrFit(scrRatios, b0 + w - w0, H).height < Math.min(H, scrRoom()) - 4) w += 4;
    localStorage.setItem(SCR_H(), H); wide ||= w > w0;
    if (wide) { localStorage.setItem(sideKey('sideW', 'R'), sideClamp('R', w)); applySides(); } else scrLayout();
  }, () => { scrSizing = false; document.body.classList.remove(cls); if (moved) { scrLayout(); renderTimeline(); } });
}
/* Влачене на екран – мести го в реда. Пуснат далеч от панела → нищо не се мени. */
let scrDrag = '';
function scrDropAt(ev) {                                    // до кой екран и от коя страна
  let best = null;
  for (const c of $$('#screens .scr')) {
    const r = c.getBoundingClientRect(), d = Math.hypot(Math.max(r.left - ev.clientX, 0, ev.clientX - r.right), Math.max(r.top - ev.clientY, 0, ev.clientY - r.bottom));
    if (!best || d < best.d) best = { d, name: c.dataset.scr, after: ev.clientX > r.left + r.width / 2, el: c };
  }
  return best && best.d < DROP_NEAR ? best : null;
}
function scrGrab(e, name) {
  if (e.button !== 0) return;
  e.preventDefault();
  const x0 = e.clientX, y0 = e.clientY, clean = () => $$('#screens .scr').forEach(c => c.classList.remove('drop-l', 'drop-r', 'drag')); let at = null;
  dragPointer(e, ev => {
    if (!scrDrag && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;            // само клик – нищо
    scrDrag = name; at = scrDropAt(ev); clean();
    $$('#screens .scr').forEach(c => c.classList.toggle('drag', c.dataset.scr === name));
    if (at && at.name !== name) at.el.classList.add(at.after ? 'drop-r' : 'drop-l');
  }, ok => {
    const moved = scrDrag; scrDrag = ''; clean();
    if (ok && moved && at && at.name !== name) {
      const l = $$('#screens .scr').map(c => c.dataset.scr).filter(n => n !== name);
      l.splice(l.indexOf(at.name) + (at.after ? 1 : 0), 0, name);
      localStorage.setItem(SCR_PICK, JSON.stringify(l));
    }
    renderScreens();
  });
}
function scrMenu(e, all) {
  const r = e.currentTarget.getBoundingClientRect();
  openCtx(r.left, r.bottom + 4, all.map(s => ({ label: (scrShown(s) ? '✓ ' : '    ') + s.name, act: () => {
    const now = scrVisible(all).map(x => x.name);
    localStorage.setItem(SCR_PICK, JSON.stringify(now.includes(s.name) ? now.filter(x => x !== s.name) : [...now, s.name]));
    renderScreens();
  } })));
}
function scrToggle() { if (editing()) { localStorage.setItem(SCR_FOLD, scrOpen() ? '0' : '1'); scrOpenChanged(); } else { localStorage.setItem(sideKey('sideFold', 'R'), '1'); sidesChanged('R'); } }
function scrOpenChanged() { renderScreens(); scrPoll(); }
async function scrPoll() {
  if (scrBusy || !scrOpen() || document.hidden || (TEST && !window.__srvMock && !ownOut())) return;
  scrBusy = true;
  const own = ownOut();
  try { const d = own ? { own: await wallSend('ask', { next: ownNext(), pic: true }) } : await srv('/api/screens', null, 'GET'); if (own === ownOut()) { scrData = d; scrErr = ''; scrFails = 0; } }
  catch (e) { if (++scrFails >= 2) scrErr = own ? tx('The picture window is closed. ') : ppApp + tx(' is not answering – what is on the screens is unknown'); }   // едно изпуснато четене не мига
  scrBusy = false;
  renderScreens();
}
