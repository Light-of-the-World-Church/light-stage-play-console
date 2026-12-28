'use strict';
/* =====================================================================
   core.js – общи помощници и описание на типовете елементи.
   Всички файлове в app/js/ са обикновени <script>-ове с общ глобален обхват,
   зареждат се в реда от index.html. Картата на кода е в docs/code-map.md и docs/bg/КАРТА НА КОДА.md.

   Стъпки (cues) → всяка има собствен тайм-лайн с елементи:
     music  – фонова музика (продължава в следващите стъпки, докато не се смени)
     fade   – спиране на музиката с плавно затихване
     voice  – записан глас (пуска се върху музиката, музиката се приглушава)
     line   – реплика на дете на живо (текст за суфльора + резервен запис)
     song   – песен (запис), спира фоновата музика
     pp     – команда към ProPresenter (картина/видео, слайд, изчистване …)
   ===================================================================== */

/* Тестов режим (?test=1): без звук, без запис на сценария, без ProPresenter,
   отделен канал към суфльора. Използва се от tests/app_tests.js. */
const TEST = new URLSearchParams(location.search).has('test');
/* Пробният адрес (?test) трябва да личи от пръв поглед: заглавие „ПРОБА – …“, жълт знак горе вляво,
   ProPres показва „проба“. Истинският пулт е същият адрес без ?test (normalUrl). */
const pageTitle = s => (TEST ? tx('TEST – ') : '') + s + tx(' – console');
function normalUrl() { const u = new URL(location.href); u.searchParams.delete('test'); u.searchParams.delete('lang'); return u.pathname + u.search; }

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'html') e.innerHTML = v;
    else if (k === 'value') e.value = v;
    else if (k === 'checked') e.checked = !!v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) e.append(c.nodeType ? c : String(c));
  return e;
}
const uid = () => Math.random().toString(36).slice(2, 10);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const fmt = s => {
  if (s == null || !isFinite(s)) return '–';
  s = Math.max(0, s); const m = Math.floor(s / 60), r = s - m * 60;
  return m + ':' + (r < 10 ? '0' : '') + (Math.floor(r * 10) / 10).toFixed(r % 1 ? 1 : 0);
};
/* Време на елемент: до стотни, без излишни нули („0:20.37“, „0:20.5“, „0:20“) */
const fmtT = s => {
  if (s == null || !isFinite(s)) return '–';
  s = Math.max(0, Math.round(s * 100) / 100); const m = Math.floor(s / 60), r = Math.round((s - m * 60) * 100) / 100;
  return m + ':' + (r < 10 ? '0' : '') + r;
};
const fmtClock = s => { s = Math.max(0, Math.floor(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
/* Проектът, с който работи този прозорец. Идва от сървъра при зареждане (state.js → load);
   може да се зададе и в адреса: /?p=<име>. Всяка заявка към сървъра го носи (withP),
   така че прозорец на един проект никога не пише в друг. */
let PROJECT = new URLSearchParams(location.search).get('p') || '';
const withP = url => PROJECT ? url + (url.includes('?') ? '&' : '?') + 'p=' + encodeURIComponent(PROJECT) : url;
/* Сила на звука: на всеки звук в стъпката – it.lvl (1 = 0 dB), it.mute – заглушен; показва се в dB. Вляво докрай (DB_MIN) = без звук.
   Без своя сила – тази на файла от стари проекти (show.levels[файл]; до 22.12.2026 силата беше на файла). */
const DB_MIN = -30, DB_MAX = 30;
const dbOf = v => (v > 0 ? Math.max(DB_MIN, Math.min(DB_MAX, Math.round(20 * Math.log10(v) * 2) / 2)) : DB_MIN);
const dbToVol = db => (db <= DB_MIN ? 0 : Math.round(Math.pow(10, db / 20) * 10000) / 10000);
const fmtDb = v => { const d = dbOf(v ?? 1); return d <= DB_MIN ? '−∞' : d === 0 ? '0 dB' : (d > 0 ? '+' : '−') + Math.abs(d).toFixed(1) + ' dB'; };
/* Звукът на видеото от пулта (по избор, it.sndOn): it.snd – файлът; it.sndOf – за кое видео е (смени ли се видеото – пак от ProPresenter) */
const sndPult = it => !!it && it.type === 'pp' && it.action === 'media' && it.mediaType === 'video' && !!it.sndOn && (!it.sndOf || it.sndOf === it.target);
const isVid = it => !!it && it.type === 'pp' && it.action === 'media' && it.mediaType === 'video';
/* „Без звук“ (show.settings.pp.silent – видеата, спрени в ProPresenter): за самото видео, важи за всички стъпки */
const sndNone = it => isVid(it) && !sndPult(it) && (show.settings.pp.silent || []).includes(it.target);
const itemFile = it => (it ? (it.type === 'line' ? it.backup : it.type === 'pp' ? (sndPult(it) ? it.snd : '') : it.file) || '' : '');   // кой файл звучи за елемента
const fileVol = f => (f && show && show.levels && typeof show.levels[f] === 'number' ? show.levels[f] : 1);
const itemLvl = it => (it && typeof it.lvl === 'number' ? it.lvl : fileVol(itemFile(it)));      // силата на плъзгача
const itemVol = it => (it && it.mute ? 0 : itemLvl(it));                                       // както звучи
let lvlDrag = false;                 // плъзга се фейдър в „Звучи сега“ – списъкът не се прерисува под пръста
const mediaUrl = p => withP('/media/' + p.split('/').map(encodeURIComponent).join('/'));
const baseName = p => (p || '').split('/').pop().replace(/\.[^.]+$/, '');
const isDemo = f => !!f && baseName(f).startsWith('ПРИМЕР');

/* Слоеве (редовете в тайм-лайна) – по модела на писти в Studio One / Resolve и изходи в QLab / SCS.
   Четири вида; от всеки – колкото искаш. „Екран“ приема и картини, и видеа (до 22.12.2026 „Видео“ беше отделен вид). Слоят има име, цвят и свои настройки
   (дали продължава в следващите стъпки, приглушаване, сила). Всеки елемент живее в един слой. */
const LAYER_KINDS = {
  audio:  { glyph: '♪', name: tx('Audio'), long: tx('Audio layer – music, voices, effects'), types: ['audio', 'fade'] },
  screen: { glyph: '▭', name: tx('Screen'), long: tx('Screen – pictures and videos on the wall (ProPresenter)'), types: ['pp'] },
  text:   { glyph: 'T', name: tx('Text'), long: tx('Text – lines (prompter)'), types: ['line'] },
  action: { glyph: '◇', name: tx('Actions'), long: tx('Actions on stage – between the lines in NOW'), types: ['action'], color: '#d0825f' },
};
const KIND_ORDER = ['audio', 'screen', 'text'];   // слоеве в тайм-лайна; „Действия“ се прави сам и не е в тайм-лайна (20.12.2026)
const AUDIO_FOLDERS = ['Музика', 'Гласове', 'Песни', 'Деца (бекъп)'];   // подпапките на Аудио/ в проекта (както SUBFOLDERS в server.py)
/* Приглушени цветове за слоевете (ярките са само за състояние: зелено върви, жълто следва, червено стоп) */
const LAYER_COLORS = ['#7b96b8', '#9d8cc0', '#6fa8c7', '#74a89b', '#bba476', '#bb8aa0', '#a3b46e', '#c49a6c', '#b07f7f', '#8b93a0'];
/* Типове елементи (какво има в слоя) */
const TYPES = {
  audio: { glyph: '♪', name: tx('Sound'), long: tx('Audio file') },
  fade:  { glyph: '↘', name: tx('Stop'), long: tx('Stop the sound in the layer') },
  line:  { glyph: 'T', name: tx('Line'), long: tx('Line (text for the prompter)') },
  action: { glyph: '◇', name: tx('Action'), long: tx('Action on stage') },
  pp:    { glyph: '▭', name: tx('Screen'), long: tx('Screen – ProPresenter (picture / video / slide)') },
};
const PP_ACTIONS = {
  media: tx('Picture / video (media playlist)'),
  slide: tx('Slide from a presentation (playlist)'),
  next: tx('Next slide'),
  prev: tx('Previous slide'),
  clearMedia: tx('Clear picture/video'),
  clearSlide: tx('Clear the text (slide)'),
  clearAll: tx('Clear everything'),
};
/* PP действия, които сменят какво стои на екрана (за „какво е на стената в този момент“) */
const PP_STATE = ['media', 'clearMedia', 'clearAll'];
