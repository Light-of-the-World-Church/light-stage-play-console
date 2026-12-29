# Code map

Where things are, so that nobody has to read everything. The Bulgarian map ([docs/bg/КАРТА НА КОДА.md](bg/КАРТА%20НА%20КОДА.md)) goes function by function; this one is the way in. **A change that moves something changes this file too.**

```
Chrome or the desktop window (app/index.html?p=<project>) ──HTTP──► server.py (127.0.0.1:8765) ──► the project's folder
        │                                                                 └─ /pp/… ──► ProPresenter's API
        ├─ BroadcastChannel('scenka') ◄─► app/prompter.html (sends back: hello, focus, keys)
        └─ BroadcastChannel('scenka-wall') ◄─► app/wall.html (the console's own picture window, when it is chosen)
```

The page is plain JavaScript: no build, no libraries. The files in `app/js/` are ordinary scripts with one shared global scope, loaded in the order of `index.html`. The server is Python's standard library.

## Files

| File | What it does | Look here for |
|---|---|---|
| `server.py` | files, projects, saving with backups, sound with Range, upload, zip, proxy to ProPresenter, settings, language | `configure`, `create_project`, `backup_show`, `file_rev`, `read_prefs` / `write_prefs`, `L`, `proxy_pp`, `Handler` |
| `app/index.html` | the layout and the order of the scripts | the ids: `#cues`, `#nowBox`, `#nextBox`, `#liveLines`, `#timeline`, `#insp`, `#modal` |
| `app/style.css` | dark grey; bright = state, muted = layer | variables `--go` (runs), `--stop`, `--ok` (always green), `--bad` (a problem), `--del`, `--sb-next`, `--sel`; `:root[data-colors="air"]` swaps `--go` and `--stop` (Settings → Program → Colors); a layer's colour comes as `--c` |
| `app/js/lang.js`, `app/lang/bg.js` | languages | `tx`, `txf`, `folderName`, `txPage`, `txMissing` |
| `app/js/core.js` | helpers and the kinds of layers and blocks | `h`, `fmt`, `LAYER_KINDS`, `TYPES`, `itemVol`, `withP` |
| `app/js/state.js` | the script, layers, selection, saving, undo, calculations | `show`, `sel`, `live`, `prefs`, `normalize`, `edit`, `save`, `showContext`, `readiness`, `autoEnd` |
| `app/js/audio.js` | Web Audio, output by name | `startPlayback`, `fadeStop`, `applyLevels`, `applyOutput`, `outDecision` |
| `app/js/transport.js` | GO, STOP, pause, moving, the end of a cue | `go`, `goNext`, `stopPressed`, `pauseShow`, `seekTo`, `checkAuto`, `fire`, `holdStep` |
| `app/js/propresenter.js` | the wall, the stage screen, the sound of videos | `pp`, `ppCommand`, `ppStage`, `ppLook`, `ppLayout`, `wallAt`, `wallResync`, `loopWatch` |
| `app/js/own-wall.js`, `app/wall.html` | the console's own picture window: it answers the same requests as ProPresenter, so the rest of the program does not know who shows the pictures | `ownOut`, `ownApi`, `wallSend` / `onWallMsg`, `ownPoll`, `ownNext` (preloading), `ownFile` (by path, else by name), `setOut`, `ownFields` |
| `app/js/prompter-sync.js` | the prompter's window, both ways | `sendPrompter`, `onPrompterMsg` |
| `app/js/ui-list.js` | top bar and the list of cues | `renderTop`, `renderCueList`, `cueClick`, `cueRails` |
| `app/js/ui-live.js` | the middle: NOW, NEXT, buttons, lines, Playing now | `renderLive`, `renderMixer`, `soundRows`, "Before the start" |
| `app/js/ui-screens.js` | Screens: what is on each ProPresenter screen | `scrPoll`, `scrList` |
| `app/js/ui-timeline.js` | the timeline | `renderTimeline`, `dragPointer`, `endMarkInfo`, `snapT` |
| `app/js/ui-inspector.js` | Properties: one model for a cue, a block and a layer | `renderInspector`, `F`, `secs`, `chk`, `bind` |
| `app/js/ui-dialogs.js` | windows: files, settings, versions, projects, help, messages | `openModal`, `openSettings`, `setLang`, `openHelp`, `toast` |
| `app/js/ui-tour.js` | the two tours | `TOURS`, `TOUR_VER` |
| `app/js/main.js` | puts it together: keys, side panels, second presses, pictures of the screens | `onKey`, `armedTwice`, `keepAwake`, `offerResume`, `SHOTS` |
| `app/prompter.html` | the actors' screen, on its own | – |
| `desktop/` | the console in its own window (Electron) instead of Chrome; it opens the same `app/` | `code/main.js`, `направи ап.sh` (makes the .app from a downloaded Electron.app) |
| `tools/start.sh` | starts the server if needed and opens the window | `Start.command` and the icon call it |
| `tools/` | `run_tests.sh` (stops a stuck browser after `SCENKA_TEST_LIMIT` seconds and tries once more; a failed test is never repeated), `mutate.py`, `screens.sh`, `make_demo.py`, `make_app.sh` (icon), `install.py` (puts this version into the folder where the console is used), `rollback.py` (brings the one before it back), `line_check.py` (plays a whole script silently and compares it with a saved run) | – |

## A project on the disk

```
~/Documents/Stage Play Console/             SCENKA_DATA changes it; ~/Documents/Пулт за сценки where it already exists (server.py: home_folder)
  .пулт.json                                {"current": "<open project>"}
  Настройки на програмата.json              settings of this computer: { sinkName, master, lang, colors ('' or 'air'), pp: { host, port } }
  Проекти/<name>/                           projects
    сценарий.json                           the script (below)
    Аудио/{Музика,Гласове,Песни,Деца (бекъп)}   sound: music, voices, songs, backup recordings
    Екран/                                  pictures and videos (shown from here by the console's own window; ProPresenter keeps its own copies)
    Документи/                              documents
    Резервни копия/                         backups: show-<date>.json (last 200) and show-<date>-<name>.json (versions, kept)
  Архиви/                                   zipped projects
```

## The script: `сценарий.json`

```
{ title,
  settings: { duck, crossfade, layerVol: {<layer>: 0…1.5}, layerOff: {<layer>: true},
              pp: { enabled, stage, pres, look, lookEnd ('was' = as it was), stageScreen, stageLayout, silent: [<video>],
                    out ('' ProPresenter or Screens, 'own' the console's window), fade, fit ('' or 'fill') } },
  layers: [ { id, kind: 'audio'|'screen'|'text'|'action', name, color, carry, duck, ducks, spare } ],
  cues: [ { id, scene, name, notes, stopLayers: [<layer>],
            end: 'wait'|'next'|'goto'|'loop', endTarget, endTimes, endDelay, endAt,
            vidOn, vidAt,
            items: [ … ] } ] }
```

`carry` is "continues in the next cues". Every item has `id`, `type`, `layer` and (except actions) `start`, in seconds from GO:

| type | layer | fields |
|---|---|---|
| `audio` | audio | `file`, `label`, `text`, `fadeIn`, `fadeOut`, `from`, `to`, `loop`, `lvl`, `mute` |
| `fade` | audio | `fade`: stops what plays in the layer |
| `line` | text | `who`, `text`, `backup`, `duck` |
| `action` | action | `text`, `after` (the id of the line it follows; `''` = at the beginning) |
| `pp` | screen | `action` (`media`, `slide`, `next`, `prev`, `clearMedia`, `clearSlide`, `clearAll`), `playlist` (`own` = the project's folder; then `target` is the path of the file), `target`, `targetName`, `mediaType`, `loop`, `len`, `duration`, `sndOn`, `snd` |

Older scripts are brought up to date by `normalize()` when they are opened. A new field goes to `newItem`, `renderInspector`, `normalize` if needed, and this table.

## Live state

- `live.sbId` is **NEXT** (by id). `sel.cue` is the cue that is **shown**. While the play runs a click changes only `sel.cue`.
- `live.cue` is the running cue (−1 = not started); `live.pausedAt` ≠ 0 is a pause; `live.stopLevel` says what the next STOP does.
- `live.cued` is the place chosen on the ruler, waiting for Space.
- Undo keeps the whole script as text and replaces the objects. Code that lives during a cue compares items **by id**, never by object.

## The server's addresses

Every request may carry `?p=<project>`; without it the open project is meant.

| | |
|---|---|
| `GET /api/show`, `PUT /api/show` | the script. `X-Rev` is its version: a save over somebody else's change gets **409** (`X-Force: 1` overrides) |
| `GET/PUT /api/prefs`, `GET /lang.js` | settings of the program; its language, before the page is drawn |
| `GET /api/media`, `/media/<path>`, `PUT /api/upload/<path>` | sound files |
| `GET /api/screen-files`, `/screen/<path>`, `PUT /api/upload-screen/<name>` | the pictures and videos of the project, for the console's own window |
| `GET /api/projects`, `POST /api/projects/<new, open, rename, reveal, archive>`, `PUT /api/projects/import` | projects |
| `GET /api/backups`, `/api/backup/<name>`, `POST /api/backups/snapshot` | backups and versions |
| `GET/PUT /api/status` | what the console is doing, for other programs |
| `GET /api/screens` | what is on ProPresenter's screens; only reads |
| `GET/POST /api/video-sound` | has a video sound; take it out into a file (`file` = a video of the project, else by name in ProPresenter's folder) |
| `GET /api/version`, `POST /api/reveal-app` | is the server older than the program; show the folder |
| `/pp/…` | passed on to ProPresenter as it is; off with `SCENKA_PP=off` |

Environment: `SCENKA_PORT`, `SCENKA_DATA`, `SCENKA_PP=off`, `SCENKA_LANG`, `SCENKA_NO_BROWSER`.

## Tests

| | |
|---|---|
| `tests/app_tests.js` | the console in headless Chrome with a false clock, false sound files and a false ProPresenter. Runs in Bulgarian (everything) and in English (language, lengths, widths) |
| `tests/wall_test.html` | the real picture window with real pictures and a real video (`tests/екран/`), in real time, about 15 seconds; `SCENKA_TEST_ONLY=@екран tools/run_tests.sh` runs only this |
| `tests/test_server.py` | the server, in a temporary folder |
| `tests/test_language.py` | no text without a translation, none left over, and which language a computer gets |
| `tests/test_tools.py`, `tests/test_rollback.py` | the scripts |
| `tests/test_show_data.py` | the project that is open on this computer: unique ids, known types, files that exist |
| `tests/мутации/` | deliberate breakages for `tools/mutate.py` |
