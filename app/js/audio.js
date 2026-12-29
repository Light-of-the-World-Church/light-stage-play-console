'use strict';
/* =====================================================================
   audio.js – звукът: Web Audio верига, избор на изход (Studio 24c),
   пускане/спиране/преливане на файлове, приглушаване на музиката.

   Верига:  файл (HTMLAudio) → g (влизане/затихване) → trim (сила на файла) → шина на слоя → master → изход
            Слой, който се приглушава (duck), минава през duckNode. Записите за резерва – през първия еднократен аудио слой (backupBus), пробите – през voiceBus.
   ===================================================================== */

let ctx = null, master, duckNode, voiceBus, analyser, duckTarget = 1;
const layerBuses = new Map();   // слой → { node, duck } (шината на аудио слоя; силата – show.settings.layerVol)
const playing = new Set();    // всичко, което звучи в момента (pb обекти)

/* Точки за подмяна при тестовете (tests/app_tests.js слага „фалшиви“ файлове без звук) */
/* грешка от play() – на човешки език (браузърът дава английски текст с връзка) */
function playErr(e) {
  const n = e && e.name;
  if (n === 'NotAllowedError') return tx('the browser blocked the sound – click once in the console and play again');
  if (n === 'NotSupportedError') return tx('the file is missing or is not audio');
  if (n === 'AbortError') return tx('interrupted');
  return (e && e.message || tx('error')).split(/https?:/)[0].trim();
}
const AUDIO = {
  createEl: () => new Audio(),
  source: el => ctx.createMediaElementSource(el),
  preload: f => { const a = new Audio(); a.preload = 'auto'; a.src = mediaUrl(f); },
};

function initAudio() {
  ctx = new AudioContext();
  master = ctx.createGain();
  analyser = ctx.createAnalyser(); analyser.fftSize = 1024;
  master.connect(analyser);
  if (!TEST) master.connect(ctx.destination);     // в тестов режим нищо не излиза навън
  duckNode = ctx.createGain(); duckNode.connect(master);
  voiceBus = ctx.createGain(); voiceBus.connect(master);
  applyLevels();
  applyOutput();
}

/* ---------- аудио изход (избира се по име, напр. „Studio 24c“) ---------- */
let outState = { name: tx('System output'), ok: true };
const cleanLabel = l => (l || '').replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/i, '').trim();
let micAsked = false;   // разрешението се иска само веднъж (иначе браузърът пак и пак пише „няма достъп до микрофона“)
async function listOutputs() {
  let outs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audiooutput');
  if (outs.length && outs.every(d => !d.label) && !micAsked) {   // имената се виждат само след разрешение
    micAsked = true;
    try { (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach(t => t.stop()); } catch {}
    outs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audiooutput');
  }
  return outs.filter(d => d.deviceId !== 'default' && d.deviceId !== 'communications');
}
/* Кой изход да се ползва и какво да пише (чиста функция – тества се в app_tests.js).
   want – търсеното име („Studio 24c“); outs – изходите, които браузърът вижда {deviceId,label};
   mac – /api/audio: {ok, outputs: [имена], defaultOutput: системният изход на macOS} или null. */
function outDecision(want, outs, mac) {
  const w = want.toLowerCase(), has = s => (s || '').toLowerCase().includes(w);
  const d = outs.find(o => has(cleanLabel(o.label)));
  if (d) return { deviceId: d.deviceId, name: cleanLabel(d.label), ok: true };
  const hidden = !outs.some(o => o.label);          // браузърът не дава имената (няма разрешение)
  const sys = (mac && mac.defaultOutput) || '';
  if (has(sys)) return { deviceId: '', name: sys + (hidden ? tx(' (system)') : ''), ok: true };
  const to = sys ? tx('“') + sys + tx('”') : tx('the Mac’s system output');
  if (mac && mac.ok !== false && !(mac.outputs || []).some(has))
    return { deviceId: '', ok: false, name: want + tx(' IS NOT CONNECTED – sound goes to ') + (sys || tx('the system output')),
      hint: tx('The Mac cannot see “') + want + tx('”. Check the USB cable and the power. Until then the sound goes to ') + to + '.' };
  if (hidden)
    return { deviceId: '', ok: false, name: tx('Sound goes to ') + (sys || tx('the system output')) + tx(', not to ') + want,
      hint: tx('“') + want + tx('” is connected, but the browser does not let us choose an output here, so the sound goes to the system output: ') + to + '. ' +
        tx('Change the Mac’s output to “') + want + tx('” (System Settings → Sound → Output) or open the console from its icon on the desktop – there the output is chosen by itself.') };
  return { deviceId: '', ok: false, name: want + tx(' WAS NOT FOUND – sound goes to ') + (sys || tx('the system output')),
    hint: tx('The audio output “') + want + tx('” was not found. The sound goes to ') + to + tx('. Check the cable.') };
}
let outBusy = Promise.resolve();
function applyOutput() { return (outBusy = outBusy.then(applyOutputNow, applyOutputNow)); }
async function applyOutputNow() {
  if (!ctx) return;
  if (TEST) { outState = { name: tx('TEST – no sound'), ok: true, test: true }; return renderOut(); }
  const want = (prefs.sinkName || '').trim();
  try {
    if (!want) {
      if (ctx.setSinkId && ctx.sinkId) await ctx.setSinkId('');
      outState = { name: tx('System output'), ok: true };
    } else if (!ctx.setSinkId) {
      outState = { name: want + tx(' – the browser cannot choose an output'), ok: false };
    } else {
      const outs = await listOutputs();
      let mac = null; try { mac = await (await fetch('/api/audio')).json(); } catch {}
      const r = outDecision(want, outs, mac);
      if (r.deviceId ? ctx.sinkId !== r.deviceId : ctx.sinkId) await ctx.setSinkId(r.deviceId);
      if (!r.ok && (outState.ok !== false || outState.want !== want || outState.name !== r.name)) toast(r.hint, true);
      if (r.ok && outState.ok === false && outState.want === want) toast(tx('“') + r.name + tx('” – the sound goes to it again.'), false);
      outState = { name: r.name, ok: r.ok, want, hint: r.hint };
    }
  } catch (e) { outState = { name: (want || tx('output')) + tx(' – error: ') + e.message, ok: false, want }; }
  renderOut();
}
if (navigator.mediaDevices && !TEST) navigator.mediaDevices.addEventListener('devicechange', () => applyOutput());
function testSound() {
  if (!ctx) return toast(tx('Press “Start” first'), true);
  const t0 = ctx.currentTime + 0.05;
  [523.25, 659.25, 783.99].forEach((f, i) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.value = f; o.connect(g); g.connect(master);
    const t = t0 + i * 0.45;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
    o.start(t); o.stop(t + 1);
  });
  logLive(tx('Test tone → ') + outState.name);
}

function applyLevels() {
  if (!ctx) return;
  const t = ctx.currentTime;
  master.gain.setTargetAtTime(prefs.master, t, 0.05);     // Общо – на програмата
  for (const l of show.layers) if (l.kind === 'audio') busOf(l.id);      // и пренасочва, ако „приглушава се“ е сменено
  for (const [id, b] of layerBuses) { const l = layerById(id); b.node.gain.setTargetAtTime(busVol(l), t, 0.05); }
}
const busVol = l => !l ? 1 : layerOn(l) ? layerVol(l) : 0;      // заглушен слой: звукът върви тихо – времето и краят на стъпката не се менят
/* Шината на аудио слой (прави я при нужда). Слой с duck минава през приглушаването. */
function busOf(id) {
  const l = layerById(id);
  let b = layerBuses.get(id);
  if (!b) { b = { node: ctx.createGain(), duck: null }; b.node.gain.value = busVol(l); layerBuses.set(id, b); }
  const duck = !!(l && l.duck);
  if (b.duck !== duck) { try { b.node.disconnect(); } catch {} b.node.connect(duck ? duckNode : master); b.duck = duck; }
  return b.node;
}

/* Пуска файл. kind: music | voice | song | backup. Връща pb обект (или null). */
function startPlayback({ item, kind, cue, file, fadeIn = 0, fadeOut = 0, from = 0, loop = false, bus, layer = '' }) {
  const vol = item ? itemVol(item) : fileVol(file);             // силата на този звук в стъпката
  if (!file) { toast(tx('No file chosen for “') + itemTitle(item) + tx('”'), true); return null; }
  const el = AUDIO.createEl();
  el.preload = 'auto'; el.loop = !!loop; el.src = mediaUrl(file);
  const src = AUDIO.source(el);
  const g = ctx.createGain(), trim = ctx.createGain();   // g – влизане/затихване (0…1), trim – силата на звука (мени се на живо)
  src.connect(g); g.connect(trim);
  if (kind === 'video') { const lag = ctx.createDelay(1); lag.delayTime.value = vidLag(); trim.connect(lag); lag.connect(bus); } else trim.connect(bus);
  const now = ctx.currentTime;
  trim.gain.setValueAtTime(vol, now);
  g.gain.setValueAtTime(fadeIn > 0 ? 0.0001 : 1, now);
  if (fadeIn > 0) g.gain.linearRampToValueAtTime(1, now + fadeIn);
  const pb = { id: uid(), item, kind, cue, file, el, g, trim, vol, fadeOut, loop, layer, bus, stopping: false };
  const to = +(item && item.to) || 0;   // „Спри на“ – край вътре във файла (напр. тишина накрая)
  pb.endAt = () => (to > 0 && !loop && isFinite(el.duration) ? Math.min(to, el.duration) : el.duration);
  const begin = () => {
    if (from > 0) { try { el.currentTime = from; } catch {} }
    el.play().catch(e => { toast(tx('Cannot play “') + baseName(file) + tx('”: ') + playErr(e), true); endPlayback(pb); });
  };
  if (from > 0 && el.readyState < 1) el.addEventListener('loadedmetadata', begin, { once: true }); else begin();
  el.addEventListener('ended', () => endPlayback(pb));
  el.addEventListener('error', () => { toast(tx('Missing or damaged file: ') + file, true); endPlayback(pb); });
  el.addEventListener('timeupdate', () => {
    const end = pb.endAt(), fo = to > 0 ? Math.max(fadeOut, 0.3) : fadeOut;
    if (!pb.stopping && !loop && fo > 0 && isFinite(end) && end - el.currentTime <= fo)
      fadeStop(pb, Math.max(0.1, end - el.currentTime));
  });
  playing.add(pb);
  updateDuck(); renderLive();
  return pb;
}
/* Силата и заглушаването на звук се менят на живо: веднага и плавно (без пукане). Заглушеният върви – времето и краят на стъпката не се менят. */
function syncLevels() {
  for (const p of playing) {
    const it = p.item && (findItem(p.item.id) || p.item), vol = it ? itemVol(it) : p.vol;
    if (vol === p.vol) continue;
    p.vol = vol;
    if (p.paused) continue;                // на пауза – ще тръгне с новата сила
    const t = ctx.currentTime; p.trim.gain.cancelScheduledValues(t); p.trim.gain.setTargetAtTime(vol, t, 0.02);
  }
}
/* Пауза на един файл: бързо затихване (без пукане) и спиране на място; после продължава оттам */
function pausePlayback(p) {
  if (p.paused) return;
  p.paused = true;
  const t = ctx.currentTime; p.trim.gain.cancelScheduledValues(t); p.trim.gain.setTargetAtTime(0, t, 0.015);
  clearTimeout(p.pauseT); p.pauseT = setTimeout(() => { if (p.paused) try { p.el.pause(); } catch {} }, 90);
}
function resumePlayback(p) {
  if (!p.paused) return;
  p.paused = false; clearTimeout(p.pauseT);
  p.el.play().catch(() => {});
  const t = ctx.currentTime; p.trim.gain.cancelScheduledValues(t); p.trim.gain.setTargetAtTime(p.vol, t, 0.015);
}
function fadeStop(pb, secs = 1) {
  if (!playing.has(pb)) return;
  if (pb.stopping && performance.now() + secs * 1000 >= pb.stopWall) return;   // вече затихва по-бързо
  pb.stopping = true; pb.stopWall = performance.now() + secs * 1000;
  const g = pb.g.gain, now = ctx.currentTime;
  g.cancelScheduledValues(now); g.setValueAtTime(Math.max(0.0001, g.value), now);
  if (secs <= 0.03) g.setValueAtTime(0, now); else g.linearRampToValueAtTime(0.0001, now + secs);
  clearTimeout(pb.killT);
  pb.killT = setTimeout(() => endPlayback(pb), secs * 1000 + 60);
  updateDuck(); renderLive();
}
function endPlayback(pb) {
  if (!playing.has(pb)) return;
  playing.delete(pb);
  clearTimeout(pb.killT);
  try { pb.el.pause(); } catch {}
  try { pb.g.disconnect(); pb.trim.disconnect(); } catch {}
  updateDuck(); renderLive();
  onPlaybackEnded(pb);
}
/* Слоевете с „приглушава се“ (duck) затихват, докато звучи слой с „приглушава другите“ (ducks), запис за резерва или дете говори */
function updateDuck() {
  if (!ctx) return;
  const voiceOn = [...playing].some(p => !p.stopping && (p.kind === 'backup' || (p.kind === 'audio' && layerById(p.layer)?.ducks && layerOn(layerById(p.layer)))));   // заглушен слой не приглушава другите
  const lineOn = live.activeLine && live.activeLine.duck !== false;
  const target = voiceOn || lineOn ? show.settings.duck : 1;
  if (target === duckTarget) return;
  duckTarget = target;
  const now = ctx.currentTime;
  duckNode.gain.cancelScheduledValues(now);
  duckNode.gain.setTargetAtTime(target, now, target < 1 ? 0.15 : 0.6);
}
/* ---------- звукът на видеото от пулта (it.sndOn) ----------
   ProPresenter не дава силата на звука на видеото. По избор пултът пуска звука му като отделен файл заедно с картината (в ProPresenter той е спрян).
   Държи се като видеото: минава през стъпките и спира, когато на стената дойде друго. СТОП и ПАУЗА го спират като всеки звук.
   VID_LAG – толкова по-късно тръгва картината след командата (измерено на стената, 22.12.2026). */
const VID_LAG = 0.2, VID_LAG_OWN = 0.05;                     // в собствения екран видеото е заредено отрано и тръгва почти веднага
const vidLag = () => ownOut() ? VID_LAG_OWN : VID_LAG;
const wallPb = () => [...playing].find(p => p.kind === 'video' && !p.stopping);
function wallSound(it, sec = 0) {                            // какво идва на стената сега; null – нищо със звук от пулта
  for (const p of playing) if (p.kind === 'video') fadeStop(p, 0.4);
  if (!sndPult(it) || !it.snd) return;
  const d = durations[it.snd], loop = ppLoops(it);
  if (d) { if (loop) sec %= d; else if (sec >= d - 0.3) return; }
  startPlayback({ item: it, kind: 'video', cue: live.cue, file: it.snd, fadeIn: sec > 0 ? 0.2 : 0, from: sec, loop, bus: busOf(it.layer), layer: it.layer });
}
/* При GO: върви ли звукът на видеото нататък, мести ли се или спира – по същите правила като картината (videoGo, chasePP, clearAtGo) */
function wallSoundGo(n, offset, jump, held, plan) {
  const own = wallItems(show.cues[n]);
  if (!own.some(i => i.start < offset) && own.some(i => i.start - offset < 0.05)) return;    // идва друго веднага – то решава
  const it = wallAt(n, i => i.start < offset), cur = wallPb(), same = !!cur && !!it && cur.item.id === it.id;
  if (!sndPult(it)) { if (cur) wallSound(null); return; }
  if (plan && plan.it.id === it.id) { const at = same ? cur.el.currentTime : wallPos(it); if (jump || (held && !same) || Math.abs(at - plan.want()) >= VID_DRIFT) wallSound(it, plan.want()); return; }
  if (jump) { if (!(live.repeat && ppLoops(it) && same)) wallSound(it, 0); }
  else if (held && !same) wallSound(it, wallPos(it) || 0);
}
const pbCarry = p => p.kind === 'audio' && isCarry(layerById(p.layer));
const layerPlaying = id => [...playing].filter(p => p.kind === 'audio' && p.layer === id && !p.stopping);
const musicPlaying = () => [...playing].filter(p => pbCarry(p) && !p.stopping);   // всичко от слоевете, които продължават
function stopLayer(id, fade) {
  const l = layerById(id);
  for (const p of playing) if (p.kind === 'audio' && p.layer === id) fadeStop(p, fade ?? (isCarry(l) ? show.settings.crossfade : 0.6));
}
/* Пуска елемент от аудио слой. В слой, който продължава – сменя това, което звучи в него (преливане),
   и остава в следващите стъпки. into = секунди навътре (при старт от средата на стъпка). */
function startLayerItem(it, cueIdx, into = 0) {
  const l = layerOf(it);
  if (!isCarry(l)) return startPlayback({ item: it, kind: 'audio', cue: cueIdx, file: it.file, fadeIn: into > 0 ? 0.3 : it.fadeIn || 0, fadeOut: it.fadeOut || 0, from: (it.from || 0) + Math.max(0, into), bus: busOf(it.layer), layer: it.layer });
  const xf = it.fadeIn ?? show.settings.crossfade;
  for (const p of playing) if (p.kind === 'audio' && p.layer === it.layer) fadeStop(p, xf > 0 ? Math.max(0.5, xf) : Math.min(2, show.settings.crossfade));
  const from = layerFrom(it, into);
  if (from == null) return null;
  return startPlayback({ item: it, kind: 'audio', cue: cueIdx, file: it.file, fadeIn: into > 0 ? Math.min(xf, 1.5) : xf, fadeOut: it.fadeOut || 0, from, loop: it.loop !== false, bus: busOf(it.layer), layer: it.layer });
}
/* Откъде във файла да тръгне елемент, който е започнал into секунди по-рано (в цикъл – завърта; null = вече е свършил) */
function layerFrom(it, into) {
  const loop = it.loop !== false, f0 = it.from || 0;
  let from = f0 + Math.max(0, into);
  const d = durations[it.file];
  if (into > 0 && d) {
    const end = it.to > 0 ? Math.min(it.to, d) : d, span = end - f0;
    if (from >= end - 0.3) { if (!loop || span < 1) return null; from = f0 + (into % span); }
  }
  return from;
}
/* Последният звук в слоя (който продължава) преди стъпка n – null, ако там е спрян или няма */
function expectedBefore(n, id) {
  if (show.cues[n] && (show.cues[n].stopLayers || []).includes(id)) return null;
  for (let k = n - 1; k >= 0; k--) {
    const c = show.cues[k];
    const ev = sortItems(c.items.filter(i => i.layer === id && (i.type === 'audio' || i.type === 'fade')));
    if (ev.length) { const last = ev[ev.length - 1]; return last.type === 'audio' ? last : null; }
    if ((c.stopLayers || []).includes(id)) return null;
  }
  return null;
}
/* Резервният запис на дете: пуска / спира (второ натискане) */
/* Записите за резерва звучат през първия еднократен аудио слой (обикновено „Гласове“) – неговият плъзгач ги мени,
   както преди слоевете; ако няма такъв слой – през voiceBus. */
function backupBus() {
  const L = show.layers.find(l => l.kind === 'audio' && !l.carry && layerOn(l));   // заглушен ли е – записът пак се чува
  return L ? busOf(L.id) : voiceBus;
}
function playBackup(line) {
  if (!ctx) return;
  const cur = [...playing].find(p => p.kind === 'backup' && p.item.id === line.id && !p.stopping);
  if (cur) { fadeStop(cur, 0.4); return; }
  if (!line.backup) return toast(tx('No backup recording for ') + (line.who || tx('this line')), true);
  if (live.pausedAt) return toast(tx('It is paused – resume first (Space)'), true);
  for (const p of playing) if (p.kind === 'backup') fadeStop(p, 0.3);
  live.backupUsed.add(line.id);
  startPlayback({ item: line, kind: 'backup', cue: live.cue, file: line.backup, bus: backupBus() });
  logLive(tx('Recording instead of the child: ') + (line.who || ''));
  sendPrompter();
}
