# Working on this project with Claude

- Answer in the language the person writes in.
- Read `docs/code-map.md` first and open only the files it names. The full map, function by function, is in Bulgarian: `docs/bg/КАРТА НА КОДА.md`. `docs/how-it-works.md` is the behaviour the program promises.
- Follow `CONTRIBUTING.md` for every change: a test, a mutation that the test catches, `tools/run_tests.sh` green, the maps up to date, the help and the guides if people can see the change.
- Text on the screen is written in English through `tx()`, with its Bulgarian in `app/lang/bg.js`.
- If `CLAUDE.local.md` exists, read it too: it has the rules of this computer.

## Safety: this program runs live plays

- Never mute, close, reload or test in the console window a person is using. Use another tab with `?test`, or a second server on port 8799 with `SCENKA_PP=off` and `SCENKA_DATA=<temporary folder>`.
- No sound to the hall and no commands to ProPresenter without explicit permission for that one try.
- Real plays are in `~/Documents/Stage Play Console/Проекти/` (or `~/Documents/Пулт за сценки/Проекти/`, the name until 29 December 2026). Do not change them. If you are asked to edit a script by hand, first copy it to the project's `Резервни копия/`.
- Stop only processes that you started. The server is stopped by port: `lsof -tiTCP:8765 -sTCP:LISTEN`.
