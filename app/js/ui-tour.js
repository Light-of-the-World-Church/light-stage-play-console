/* =====================================================================
   ui-tour.js – обиколки на програмата:
     „Запознаване“ – за човек, който вижда пулта за пръв път;
     „Какво ново“  – какво се промени (за собственика).
   Пускат се САМО с бутон: „Обиколка“ горе, в Помощ и на екрана „Започни“ – никога сами.
   Докато обиколката е отворена, пултът не реагира на GO/СТОП/интервал: ← → Enter са за обиколката, Esc я затваря.
   Всяка спирка сочи елемент (sel); тестът проверява, че всички спирки намират видим елемент – обиколката не остарява тихо.
   ===================================================================== */
const TOUR_VER = { intro: 1, news: 20261230 };          // „news“ се вдига при нови неща → точката на бутона светва пак
const TOUR_NAMES = { intro: tx('Getting started'), news: tx('What’s new') };
let tour = null;                                        // { name, steps, i, prevMode }
const tourOpen = () => !!tour;
const tourKey = n => 'scenka.tour.' + n;
const tourSeen = n => +localStorage.getItem(tourKey(n)) >= TOUR_VER[n];
const visibleEl = el => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 2 && r.height > 2 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth; };
const tourTarget = s => s.sel ? [...document.querySelectorAll(s.sel)].find(visibleEl) || null : null;

function startTour(name) {
  const steps = TOURS[name]; if (!steps || !steps.length) return;
  if (isRunning()) return toast(tx('The tour runs when the play is not running (STOP first).'), true);
  closeModal(); closeCtx();
  tour = { name, steps, i: 0, prevMode: mode };
  document.body.classList.add('touring'); applySides();          // свитите ленти се отварят за обиколката
  showTourStep();
}
function endTour() {
  if (!tour) return;
  localStorage.setItem(tourKey(tour.name), TOUR_VER[tour.name]);
  const back = tour.prevMode; tour = null;
  const el = $('#tour'); if (el) el.remove();
  document.body.classList.remove('touring');
  if (back !== mode && !isRunning()) setMode(back); else applySides();
  renderTourBtn();
}
function tourStep(d) {
  if (!tour) return;
  const i = tour.i + d;
  if (i < 0) return;
  if (i >= tour.steps.length) return endTour();
  tour.i = i; showTourStep();
}
function showTourStep() {
  const s = tour.steps[tour.i];
  if (s.mode && s.mode !== mode && !isRunning()) setMode(s.mode);   // докато върви, режимът не се сменя
  if (s.before) try { s.before(); } catch (e) { console.warn(e); }
  placeTour();
}
function placeTour() {
  if (!tour) return;
  const s = tour.steps[tour.i], n = tour.steps.length, last = tour.i === n - 1;
  const old = $('#tour'); if (old) old.remove();
  const tgt = tourTarget(s);
  const spot = h('div', { class: 'tour-spot' + (tgt ? '' : ' none') });
  const card = h('div', { class: 'tour-card', role: 'dialog', 'aria-label': TOUR_NAMES[tour.name] },
    h('div', { class: 'tour-top' }, h('span', { class: 'tour-kind' }, TOUR_NAMES[tour.name]), h('span', { class: 'tour-n' }, (tour.i + 1) + ' / ' + n),
      h('button', { class: 'ghost xs tour-x', title: tx('Close (Esc)'), onclick: endTour }, '✕')),
    h('h3', null, s.title),
    h('p', null, s.text),
    s.keys ? h('div', { class: 'tour-keys' }, s.keys.map(k => h('kbd', null, k))) : null,
    h('div', { class: 'tour-dots' }, tour.steps.map((_, k) => h('i', { class: k === tour.i ? 'on' : '' }))),
    h('div', { class: 'tour-foot' },
      h('button', { class: 'sm', disabled: tour.i === 0, onclick: () => tourStep(-1) }, tx('← Back')),
      h('span', { class: 'spacer' }),
      h('button', { class: 'sm primary tour-next', onclick: () => tourStep(1) }, last ? tx('Done') : tx('Next →'))));
  const root = h('div', { id: 'tour', class: tgt ? '' : 'dim' }, spot, card);
  document.body.append(root);
  const pad = 6, W = innerWidth, H = innerHeight;
  const cr = card.getBoundingClientRect(), cw = cr.width, ch = cr.height;
  let x = (W - cw) / 2, y = (H - ch) / 2;
  if (tgt) {
    const r = tgt.getBoundingClientRect();
    const t = Math.max(4, r.top - pad), l = Math.max(4, r.left - pad);
    const b = Math.min(H - 4, r.bottom + pad), rr = Math.min(W - 4, r.right + pad);
    Object.assign(spot.style, { top: t + 'px', left: l + 'px', width: (rr - l) + 'px', height: (b - t) + 'px' });
    // карта: под, над, вдясно, вляво – където има място; иначе в средата
    if (H - b > ch + 14) { y = b + 12; x = r.left + r.width / 2 - cw / 2; }
    else if (t > ch + 14) { y = t - ch - 12; x = r.left + r.width / 2 - cw / 2; }
    else if (W - rr > cw + 14) { x = rr + 12; y = r.top + r.height / 2 - ch / 2; }
    else if (l > cw + 14) { x = l - cw - 12; y = r.top + r.height / 2 - ch / 2; }
  }
  card.style.left = Math.round(clamp(x, 10, W - cw - 10)) + 'px';
  card.style.top = Math.round(clamp(y, 10, H - ch - 10)) + 'px';
  const nx = card.querySelector('.tour-next'); if (nx) nx.focus({ preventScroll: true });
}
/* клавиши докато е отворена: пултът НЕ получава нищо (без GO по погрешка) */
function tourKeyDown(e) {
  if (e.key === 'Escape') { e.preventDefault(); endTour(); return; }
  if (e.key === 'ArrowRight' || e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tourStep(1); return; }
  if (e.key === 'ArrowLeft') { e.preventDefault(); tourStep(-1); return; }
  e.preventDefault();
}
/* бутонът „Обиколка“ горе: точка, докато „Какво ново“ не е разгледано */
function renderTourBtn() {
  const b = $('#btnTour'); if (!b) return;
  b.disabled = isRunning();
  b.classList.toggle('new', !tourSeen('news'));
}
function tourMenu(e) {
  const r = e.currentTarget.getBoundingClientRect();
  openCtx(r.left, r.bottom + 4, [
    { label: tx('Getting started – for a new operator'), act: () => startTour('intro') },
    { label: tx('What’s new') + (tourSeen('news') ? '' : '  •'), act: () => startTour('news') },
  ]);
}
window.addEventListener('resize', () => { if (tour) placeTour(); });

/* ---------- спирките ---------- */
/* Правила за текста: заглавие ≤ 3 думи, текст ≤ 2 изречения (≤ 200 знака) – тестът го пази. */
const TOURS = {
  intro: [
    { title: tx('Welcome'), text: tx('This is the console for the play. The play is divided into cues: you press GO, and the console starts the music, the voices and the pictures on the wall.') },
    { sel: '#modeSeg', mode: 'show', title: tx('Show and Edit'), text: tx('For the performance stay in “Show” – nothing can be changed there by mistake. “Edit” is for preparing.'), keys: ['⌘E'] },
    { sel: '#cues', mode: 'show', title: tx('The cues'), text: tx('The whole script, by scenes. The marks NOW and NEXT say which one runs and which one GO will start. A click only shows the cue.') },
    { sel: '#nextBox', mode: 'show', title: tx('NEXT'), text: tx('This starts on GO. If you skipped a cue or have to go back, change it with the arrows.'), keys: ['↑', '↓'] },
    { sel: '#btnGo', mode: 'show', title: 'GO', text: tx('Starts NEXT. Press it only when the child has said the whole line; when it is time, GO lights up.'), keys: ['Enter'] },
    { sel: '#now', mode: 'show', title: tx('NOW'), text: tx('Who is speaking and what is playing. The yellow row “GO when you hear: …” tells you after which words to press GO.') },
    { sel: '#btnStop', mode: 'show', title: tx('STOP'), text: tx('If something goes wrong: everything fades out smoothly, once more – at once. Pause (Space) stops in place, but it is rarely needed.'), keys: ['Esc'] },
    { sel: '#mixer', mode: 'show', title: tx('Sound level'), text: tx('Master and by layers – Music, Voices. It works at once, while playing.') },
    { sel: '#top .chips', mode: 'show', title: tx('All green?'), text: tx('Sound, Wall (ProPresenter) and Preparation. Before the first GO, Show also has a “Before the start” check – go through it.') },
    { sel: '#btnHelp', title: tx('Help'), text: tx('All the keys are here. This tour can be started again from “Tour”.'), keys: ['?'] },
  ],
  news: [
    { title: tx('What’s new'), text: tx('The console was rearranged after a review as a designer, a live operator and a text editor. Here are the main things in a minute.') },
    { sel: '#btnSettings', mode: 'edit', title: tx('Two languages'), text: tx('The console speaks English and Bulgarian: Settings → Program → Language. Your own words and the files on the disk stay as they are.') },
    { sel: '#btnSettings', mode: 'edit', title: tx('Pictures without ProPresenter'), text: tx('The console can show the pictures itself, in its own window: Settings → Project → Wall → “Shown by”. The files are in the play’s own folder. ProPresenter and Screens work as before.') },
    { sel: '#btnGo', mode: 'show', title: tx('Red or green GO'), text: tx('As on video switchers: GO and what is running are red, STOP is green. Settings → Program → Colors. If you do not choose it, nothing changes.') },
    { sel: '#btnSettings', mode: 'edit', title: tx('The screens come back'), text: tx('The first GO sets the Look and the layout on Stage 75" for the play. At the end, STOP to the start restores what was there. Choose them in Settings.') },
    { sel: '#screens', mode: 'show', title: tx('Screens'), text: tx('What is on the wall, on Live Stream and on the children’s screen now, without opening ProPresenter. It only shows. Drag a picture to move it; drag the edge or corner to resize.') },
    { sel: '#insp .filepick', mode: 'edit', before: () => { const i = show.cues.findIndex(c => c.items.some(x => x.type === 'audio')); if (i >= 0) { selectCue(i); sel.item = show.cues[i].items.find(x => x.type === 'audio').id; renderAll(); } }, title: tx('File from anywhere'), text: tx('“From the computer…” takes sound from anywhere. It copies it into the project and first says how much space it takes. The same file is not duplicated.') },
    { sel: '#timeline .ruler', mode: 'edit', before: () => { if (!show.cues[sel.cue]) selectCue(0); }, title: tx('Drag while playing'), text: tx('Grab the moving line without stopping: on the ruler above or across the layers. The play runs while you hold it and goes on from where you drop it.') },
    { sel: '#cues', mode: 'show', title: tx('Double-click – NEXT'), text: tx('While the play is running, one click only shows the cue (blue). A double-click makes it NEXT – GO starts it. The right-click stays.') },
    { sel: '#splitL', mode: 'edit', title: tx('Side panels'), text: tx('Drag the edge – the cues and Properties get wider or narrower. The arrow folds and opens them. Double-click the edge – as it was.') },
    { sel: '#insp', mode: 'edit', before: () => { if (!show.cues[sel.cue]) selectCue(0); }, title: tx('Video sound'), text: tx('The console tells you whether the video has sound. You choose: from ProPresenter, from the console or no sound. “How?” shows where to turn it off in ProPresenter.') },
    { sel: '#timeline', mode: 'edit', before: () => { if (!show.cues[sel.cue]) selectCue(0); }, title: tx('One Screen layer'), text: tx('Pictures and videos for the wall are in one layer. For each video you choose: it loops until something replaces it, or it plays once.') },
    { sel: '#mixer', mode: 'edit', title: tx('Mute or hide layers'), text: tx('The eye hides pictures or lines, the speaker mutes sound. In Show – with a second press. “Before the start” reminds you what is off.') },
    { sel: '#insp', mode: 'edit', before: () => { if (!show.cues[sel.cue]) selectCue(0); }, title: tx('From mid-video'), text: tx('A cue in which a video continues can start from a chosen second: Properties → “On GO” → “Starts from second”. It is off until you turn it on. STOP and PAUSE stop the video too.') },
    { sel: '#livePlaying', mode: 'edit', before: () => { if (!show.cues[sel.cue]) selectCue(0); }, title: tx('Fader for each sound'), text: tx('Each sound in a cue has a fader and a speaker – remembered in it. Drag or scroll with the mouse. For video: Properties → “Video sound” → “from the console”.') },
    { sel: '#timeline .ruler', mode: 'edit', before: () => { if (!show.cues[sel.cue]) selectCue(0); }, title: tx('Move without starting'), text: tx('Paused, a click on the ruler moves the line and it waits. Space plays from there. While playing – drag it or double-click.') },
    { sel: '#btnMedia', mode: 'edit', title: tx('Replace pictures'), text: tx('In “Files”: replaces pictures with videos in every cue at once. The old ones stay in a hidden layer “Reserve”.') },
    { sel: '#modeSeg', mode: 'show', title: tx('Show for the performance'), text: tx('Larger GO and NOW, a large line, less noise.') },
    { sel: '#btnTlFold', mode: 'show', title: tx('Timeline in Show'), text: tx('It is hidden in Show – the place is for NOW and the line. “▴ Timeline” opens it and the console remembers the choice.') },
    { sel: '#liveLines', mode: 'show', title: tx('Before the start'), text: tx('Until the play starts, Show has a check here: address, sound, wall, prompter, what is missing, which cue is NEXT.') },
    { sel: '#now', mode: 'show', title: tx('GO when you hear…'), text: tx('Under the line you see its last words – that is when to press GO. While the child is speaking, “waits for GO” is not shown.') },
    { title: tx('New buttons in NOW'), text: tx('“Hold” – a cue that goes on by itself will wait for GO. “▶ Again” – plays a finished voice once more.') },
    { sel: '#btnStop', mode: 'show', title: tx('A safer STOP'), text: tx('Very fast tapping and a held Esc only stop – they do not go back. At the start the wall turns black. Under the button you see what the next press will do.') },
    { sel: '#liveLines', mode: 'edit', before: () => { if (!show.cues[sel.cue]) selectCue(0); }, title: tx('Actions between lines'), text: tx('“+ ◇” on a line – an action after it. Write right here, ↑ ↓ move it. It is not on the timeline; in Show it stays until the change.') },
    { sel: '#endFlag', mode: 'edit', before: () => { if (!show.cues[sel.cue]) selectCue(0); }, title: tx('The “end” marker'), text: tx('Here the cue does what is chosen for its end. Drag it: later – silence, earlier – it stops. Double-click – by the blocks.') },
    { sel: '#nowBox', mode: 'show', title: tx('NOW is on top'), text: tx('Top left is the running cue – with its clock and strip. NEXT is a quiet row below, in soft yellow.') },
    { sel: '#nextBox', mode: 'show', title: tx('Arrows change NEXT'), text: tx('↑ ↓ ← → – in the console too. The NEXT row is under NOW.'), keys: ['←', '→'] },
    { sel: '#cues', mode: 'show', title: tx('The list follows'), text: tx('On GO the list of cues scrolls by itself – there are always next ones below. At the end the marker goes down to the last one.') },
    { sel: '#btnSettings', mode: 'edit', title: tx('Prompter on stage'), text: tx('Each line shows its own slide on Stage 75" in ProPresenter. Choose the presentation and the Look in Settings; the “Stage” row in “Before the start” says whether all is well.') },
    { sel: '#btnSettings', mode: 'edit', title: tx('Settings in tabs'), text: tx('Three tabs: “Project” – only for this project; “Program” – the output, Master, ProPresenter and the folder, for all projects; “Versions” – copies of the script.') },
    { title: tx('Icon updates server'), text: tx('After an update the icon on the desktop restarts the server by itself if nothing is playing. Otherwise “Start” tells you what to do and shows the folder.') },
    { sel: '#btnPrompter', mode: 'show', title: tx('Keys from the prompter'), text: tx('If you click in the prompter window, Enter, Space, Esc and the arrows still control the console. The arrows change NEXT, and the prompter shows the line from there.'), keys: ['Enter', '←', '→'] },
    { sel: '#ppPill', mode: 'show', title: tx('The wall comes back'), text: tx('If ProPresenter disappears during the play, the console shows the right picture as soon as it is back. A video that plays once does not start again.') },
    { sel: '#ppPill', mode: 'show', title: tx('Safeguards in Show'), text: tx('Turning the wall off and Home need a second press. A warning shows if the sound or the wall is lost, or if the keys go to another window.') },
    { sel: '#insp', mode: 'edit', before: () => { if (!show.cues[sel.cue]) selectCue(0); }, title: tx('Properties on the right'), text: tx('Full height, and laid out the same way for a cue, a layer and a block. Rare things are under “More”.') },
    { title: tx('After a reload'), text: tx('If the window closes during the play, “Start” offers “Continue from cue N” – no sound, only NEXT.') },
    { sel: '#btnTour', title: tx('Getting started'), text: tx('There is a separate tour for the new operator – run it before the rehearsal.') },
  ],
};
