'use strict';
/* =====================================================================
   lang.js – the language of the console.
   The text in the code is English. Every text on screen goes through tx('…'); the other languages are
   dictionaries: app/lang/<code>.js, English text → translation. A word that needs two translations has a
   note after it: tx('Start', 'check') is looked up as "Start|check".
   The language is a setting of the program (Settings → Program → Language), kept by the server, which gives it
   in /lang.js before anything is drawn. ?lang=en or ?lang=bg in the address wins (tests, pictures).
   A new language: a dictionary, a line in LANGS below and in LANGS in server.py.
   ===================================================================== */
const LANGS = { en: 'English', bg: 'Български' };
// The address, then the server. Neither: a server from before the languages, when the console was only in Bulgarian.
const pickLang = (address, server) => LANGS[address] ? address : LANGS[server] ? server : 'bg';
const LANG = pickLang(new URLSearchParams(location.search).get('lang'), window.PULT_LANG);
const LOCALE = { en: 'en-GB', bg: 'bg-BG' }[LANG];          // dates and hours; 24-hour clock in both
const WORDS = LANG === 'en' ? null : (window.PULT_WORDS || {})[LANG] || {};
const txMissing = new Set();                                // for the tests: texts with no translation
function tx(s, note) {
  if (!WORDS) return s;
  const t = (note && WORDS[s + '|' + note]) ?? WORDS[s];
  if (t == null) { txMissing.add(note ? s + '|' + note : s); return s; }
  return t;
}
/* tx with values: txf('time {n}', { n: 3 }) */
const txf = (s, v, note) => tx(s, note).replace(/\{(\w+)\}/g, (m, k) => (k in v ? v[k] : m));
/* The folders of a project keep their names on the disk in every language (projects move between computers); only what is shown changes. */
const FOLDER_WORDS = { 'Музика': 'Music', 'Гласове': 'Voices', 'Песни': 'Songs', 'Деца (бекъп)': 'Children (backup)', 'Видеа': 'Videos' };
const folderName = f => (LANG !== 'bg' && FOLDER_WORDS[f]) || f;
/* „Гласове/разказвач 1.m4a“ → a name for the screen; the path itself is never changed. */
const pathName = p => { const i = p.indexOf('/'); return i < 0 ? p : folderName(p.slice(0, i)) + p.slice(i); };
/* The text already in the page (index.html, prompter.html): between the tags and in title="…". */
function txPage(root = document.documentElement) {
  document.documentElement.lang = LANG;
  if (!WORDS) return;
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => /^(SCRIPT|STYLE)$/.test(n.parentNode.nodeName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
  while (walk.nextNode()) { const n = walk.currentNode, s = n.data.trim(); if (/\p{L}/u.test(s) && has(s)) n.data = n.data.replace(s, () => tx(s, 'page')); }
  for (const e of root.querySelectorAll('[title]')) if (has(e.title)) e.title = tx(e.title, 'page');
  function has(s) { return WORDS[s + '|page'] != null || WORDS[s] != null; }
}
txPage();
