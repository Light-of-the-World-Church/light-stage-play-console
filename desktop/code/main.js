'use strict';
/* =====================================================================
   Пулт за пиеси – отделен ап (без Chrome).
   Прозорец със собствен двигател (Electron) около същия пулт: сървърът и екраните са в папката
   на програмата (config.json → root), тук е само прозорецът.
   1. пуска сървъра със същия tools/start.sh (SCENKA_NO_BROWSER=1), 2. отваря http://127.0.0.1:8765/.
   Проби: SCENKA_PORT, SCENKA_APP_DATA (папка за настройки на прозореца), SCENKA_APP_HIDDEN=1 (без видим прозорец).
   ===================================================================== */
const { app, BrowserWindow, Menu, dialog, powerSaveBlocker, session, screen } = require('electron');
const fs = require('fs'), path = require('path'), http = require('http');
const { execFile } = require('child_process');

/* Името до 29.12.2026: папките с него (проектите, настройките на прозореца) остават на място; на нов компютър са с английското име. */
const OLD = 'Пулт за сценки', NAME = 'Stage Play Console';
const folderIn = base => { try { fs.statSync(path.join(base, OLD)); } catch (e) { if (e.code === 'ENOENT') return path.join(base, NAME); } return path.join(base, OLD); };
const ROOT = process.env.SCENKA_ROOT || JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8')).root;
const PORT = +(process.env.SCENKA_PORT || 8765);
/* Езикът – от настройките на програмата, както го решава сървърът (server.py: with_lang): има ли файл без „lang“ – български, няма ли файл – английски. */
const LANG = (() => {
  if (['en', 'bg'].includes(process.env.SCENKA_LANG)) return process.env.SCENKA_LANG;
  try {
    const l = JSON.parse(fs.readFileSync(path.join(process.env.SCENKA_DATA || folderIn(app.getPath('documents')), 'Настройки на програмата.json'), 'utf8')).lang;
    return ['en', 'bg'].includes(l) ? l : 'bg';
  } catch { return 'en'; }
})();
const WORDS = (() => {
  if (LANG === 'en') return {};
  try { const t = fs.readFileSync(path.join(ROOT, 'app/lang', LANG + '.js'), 'utf8'), k = ').' + LANG + ' = '; return JSON.parse(t.slice(t.indexOf(k) + k.length, t.lastIndexOf('}') + 1)); } catch { return {}; }
})();
const tx = (s, note) => (note && WORDS[s + '|' + note]) || WORDS[s] || s;
const TITLE = tx('Stage Play Console');            // което се вижда
const ORIGIN = 'http://127.0.0.1:' + PORT, URL_MAIN = ORIGIN + '/';
const HIDDEN = process.env.SCENKA_APP_HIDDEN === '1';

app.setName(OLD);                                  // вътрешното име; с него macOS помни разрешенията на прозореца
app.setAboutPanelOptions({ applicationName: TITLE });
app.setPath('userData', process.env.SCENKA_APP_DATA || folderIn(app.getPath('appData')));
/* таймерите не заспиват, когато прозорецът е отзад или закрит (както досега в Chrome) */
for (const s of ['disable-background-timer-throttling', 'disable-renderer-backgrounding', 'disable-backgrounding-occluded-windows']) app.commandLine.appendSwitch(s);
/* клавишите ▶︎❙❙ на клавиатурата не спират звука на сценката */
app.commandLine.appendSwitch('disable-features', 'HardwareMediaKeyHandling');

let win = null, leave = null;                 // leave – какво е поискано последно: затваряне, презареждане, друг проект
let allowLeave = false, asking = false, quitting = false, crashes = [];

const file = n => path.join(app.getPath('userData'), n);
function log(m) {
  try {
    const f = file('ап.log');
    if (fs.existsSync(f) && fs.statSync(f).size > 500000) fs.writeFileSync(f, '');
    fs.appendFileSync(f, new Date().toLocaleString('sv') + ' ' + m + '\n');
  } catch {}
}
/* неочаквана грешка тук никога не вади прозорец на Electron върху екрана: записва се в ап.log, пултът продължава */
process.on('uncaughtException', e => log('грешка: ' + (e && e.stack || e)));
process.on('unhandledRejection', e => log('грешка: ' + (e && e.stack || e)));
const say = o => dialog.showMessageBox(...(win && !win.isDestroyed() ? [win, o] : [o]));

/* ---------- сървърът ---------- */
function get(p, ms = 1500) {
  return new Promise((ok, no) => {
    const r = http.get(ORIGIN + p, { timeout: ms }, s => { let b = ''; s.setEncoding('utf8'); s.on('data', d => b += d); s.on('end', () => s.statusCode === 200 ? ok(b) : no(new Error('HTTP ' + s.statusCode))); });
    r.on('timeout', () => r.destroy(new Error('няма отговор'))); r.on('error', no);
  });
}
function startServer() {
  const env = { ...process.env, SCENKA_NO_BROWSER: '1', SCENKA_PORT: String(PORT),
    PATH: ['/Library/Frameworks/Python.framework/Versions/3.13/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin'].join(':') };
  return new Promise((ok, no) => execFile('/bin/bash', [path.join(ROOT, 'tools/start.sh')], { env, timeout: 40000 }, async (e, out, err) => {
    if (!e) return ok();
    try { await get('/api/projects'); ok(); } catch { no(new Error((err || e.message).trim().slice(0, 300))); }
  }));
}
/* Отворен ли е пултът и другаде (напр. старата икона в Chrome)? Прозорците се обаждат на сървъра на 2 сек. */
async function openElsewhere() {
  try {
    const st = JSON.parse(await get('/api/status'));
    return Object.values(st).filter(s => s && typeof s === 'object' && Date.now() / 1000 - (s._seen || 0) < 6);
  } catch { return []; }
}

/* ---------- прозорецът ---------- */
function savedBounds() {
  try {
    const b = JSON.parse(fs.readFileSync(file('прозорец.json'), 'utf8'));
    const on = screen.getAllDisplays().some(d => b.x + b.width / 2 > d.workArea.x && b.x + b.width / 2 < d.workArea.x + d.workArea.width && b.y >= d.workArea.y - 5 && b.y < d.workArea.y + d.workArea.height - 60);
    if (on && b.width >= 700 && b.height >= 450) return b;           // само ако този екран още го има
  } catch {}
  const a = screen.getPrimaryDisplay().workArea;                      // първи път – на главния екран, никога на стената
  return { x: a.x, y: a.y, width: a.width, height: a.height };
}
function saveBounds() { try { if (win && !win.isDestroyed() && !win.isFullScreen() && !win.isMinimized()) fs.writeFileSync(file('прозорец.json'), JSON.stringify(win.getNormalBounds())); } catch {} }
const WEB = { nodeIntegration: false, contextIsolation: true, sandbox: true, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required', spellcheck: false };
const own = u => { try { return new URL(u).origin === ORIGIN; } catch { return false; } };

function createWindow() {
  win = new BrowserWindow({ ...savedBounds(), minWidth: 700, minHeight: 450, title: TITLE, backgroundColor: '#15171b', show: false, webPreferences: WEB });
  win.once('ready-to-show', () => { if (!HIDDEN) win.show(); });
  for (const e of ['resized', 'moved']) win.on(e, saveBounds);
  win.on('close', () => { saveBounds(); leave = () => quitting ? app.quit() : win.close(); });
  win.on('closed', () => { win = null; app.quit(); });                 // с пулта се затваря и суфльорът
  const wc = win.webContents;
  wc.on('will-navigate', e => { if (!own(e.url)) e.preventDefault(); else { const u = e.url; leave = () => wc.loadURL(u); } });
  wc.on('will-prevent-unload', onBlockedLeave);
  wc.on('did-finish-load', () => { allowLeave = false; leave = null; });
  wc.on('render-process-gone', (e, d) => onCrash(d));
  wc.on('did-fail-load', (e, code, text, url, main) => { if (main && code !== -3) onNoPage(text); });
  return win.loadURL(URL_MAIN).catch(() => {});
}
/* Пултът казва „сценката върви“ → питай, без да спираш нищо, докато човекът решава */
async function onBlockedLeave(e) {
  if (allowLeave) { e.preventDefault(); return; }                      // вече е потвърдено – пусни
  quitting = false;
  const again = leave || (() => win.webContents.reload()); leave = null;
  if (asking) return; asking = true;
  const r = await say({ type: 'warning', message: tx('The play is running'), detail: tx('If you go on, the sound stops. The last picture stays on the wall.\nAdvice: first press STOP until you are back at the start.'),
    buttons: [tx('Stay in the console'), tx('Close anyway')], defaultId: 0, cancelId: 0 });
  asking = false; app.emit('scenka-asked', r);
  if (r.response === 1) setTimeout(() => { if (win) { allowLeave = true; again(); } }, 60);   // чак след като двигателят е приключил с отказаното излизане
}
/* Прозорецът се е сринал → отвори го пак веднага; пултът сам предлага „Продължи от стъпка N“ */
function onCrash(d) {
  log('прозорецът се срина: ' + d.reason + ' (' + d.exitCode + ')');
  if (d.reason === 'clean-exit' || !win) return;
  const now = Date.now(); crashes = crashes.filter(t => now - t < 60000); crashes.push(now);
  if (crashes.length <= 3) return void setTimeout(() => win && win.webContents.reload(), 300);
  say({ type: 'error', message: tx('The console keeps closing by itself'), detail: tx('It was tried three times. Open it from the old icon (Chrome).'), buttons: [tx('Try again'), tx('Close','window')], defaultId: 0, cancelId: 1 })
    .then(r => { crashes = []; r.response === 0 ? win && win.webContents.reload() : app.quit(); });
}
async function onNoPage(text) {
  log('страницата не се отвори: ' + text);
  const r = await say({ type: 'warning', message: tx('The console is not answering'), detail: tx('The program’s server is not running (') + text + ').', buttons: [tx('Try again'), tx('Close','window')], defaultId: 0, cancelId: 1 });
  if (r.response !== 0) return app.quit();
  await open_();
}
/* Прозорци от пулта: екранът-суфльор и собственият екран за картините. Всичко друго не се отваря. */
const WINDOWS = { '/prompter.html': () => tx('Prompter'), '/wall.html': () => tx('Pictures') };
app.on('web-contents-created', (e, wc) => {
  wc.setWindowOpenHandler(({ url }) => own(url) && WINDOWS[new URL(url).pathname]
    ? { action: 'allow', overrideBrowserWindowOptions: { title: WINDOWS[new URL(url).pathname](), backgroundColor: '#000000', show: !HIDDEN, webPreferences: WEB } } : { action: 'deny' });
  wc.on('context-menu', (ev, p) => {
    if (!p.isEditable && !p.selectionText) return;
    Menu.buildFromTemplate([...(p.isEditable ? [{ role: 'cut', label: tx('Cut') }] : []), { role: 'copy', label: tx('Copy') }, ...(p.isEditable ? [{ role: 'paste', label: tx('Paste') }] : [])]).popup();
  });
});

/* ---------- менюто ---------- */
function reload() {
  const w = BrowserWindow.getFocusedWindow() || win; if (!w) return;
  if (w === win) leave = () => win.webContents.reload();
  w.webContents.reload();
}
function buildMenu() {
  const m = Menu.buildFromTemplate([
    { label: TITLE, submenu: [{ role: 'about', label: tx('About') }, { type: 'separator' }, { role: 'hide', label: tx('Hide the console') }, { role: 'hideOthers', label: tx('Hide others') }, { role: 'unhide', label: tx('Show all') }, { type: 'separator' }, { role: 'quit', label: tx('Quit the console') }] },
    { label: tx('Edit','window'), submenu: [{ role: 'undo', label: tx('Undo') }, { role: 'redo', label: tx('Redo','window') }, { type: 'separator' }, { role: 'cut', label: tx('Cut') }, { role: 'copy', label: tx('Copy') }, { role: 'paste', label: tx('Paste') }, { role: 'selectAll', label: tx('Select all') }] },
    { label: tx('View','window'), submenu: [{ id: 'reload', label: tx('Reload'), accelerator: 'Cmd+R', click: reload }, { type: 'separator' }, { role: 'zoomIn', label: tx('Zoom in') }, { role: 'zoomOut', label: tx('Zoom out') }, { role: 'resetZoom', label: tx('Actual size') }, { type: 'separator' }, { role: 'togglefullscreen', label: tx('Full screen') }] },
    { label: tx('Window'), submenu: [{ role: 'minimize', label: tx('Minimize') }, { role: 'close', label: tx('Close window') }] },
  ]);
  Menu.setApplicationMenu(m); return m;
}

/* ---------- пускане ---------- */
async function open_() {
  try { await startServer(); } catch (e) {
    log('сървърът не тръгна: ' + e.message);
    const denied = /not permitted/i.test(e.message);
    await say({ type: 'error', message: tx('The console did not start'), buttons: [tx('OK')], detail: denied
      ? tx('macOS does not allow access to the Documents folder. Turn it on: System Settings → Privacy & Security → Files and Folders → ') + TITLE + '.'
      : tx('The program’s folder: ') + ROOT + '\n' + e.message });
    return app.quit();
  }
  if (!win && (await openElsewhere()).length) {
    const r = await say({ type: 'warning', message: tx('The console is already open'), detail: tx('It is also open in another window (for example in Chrome). Two consoles get in each other’s way. Close the other one and open this one again.'), buttons: [tx('OK'), tx('Open this one too')], defaultId: 0, cancelId: 0 });
    if (r.response !== 1) return app.quit();
  }
  return win ? win.loadURL(URL_MAIN).catch(() => {}) : createWindow();
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  const front = () => { if (win && !HIDDEN) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } };
  app.on('second-instance', front); app.on('activate', front);
  app.on('before-quit', () => { quitting = true; });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(async () => {
    if (HIDDEN && app.dock) app.dock.hide();
    /* имената на звуковите изходи, цял екран, екранът да не заспива – само за пулта; всичко друго се отказва */
    const OK = ['media', 'speaker-selection', 'fullscreen', 'screen-wake-lock', 'clipboard-sanitized-write', 'clipboard-read'];
    session.defaultSession.setPermissionCheckHandler((wc, perm, origin) => OK.includes(perm) && own(origin));
    session.defaultSession.setPermissionRequestHandler((wc, perm, cb, d) => cb(OK.includes(perm) && own(d.requestingUrl || wc.getURL())));
    powerSaveBlocker.start('prevent-app-suspension');
    buildMenu();
    log('пускане, версия ' + app.getVersion() + ', двигател ' + process.versions.chrome);
    await open_();
    app.emit('scenka-open');
  });
}
module.exports = { win: () => win, reload, buildMenu, savedBounds };
