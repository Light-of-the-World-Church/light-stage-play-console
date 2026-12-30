# Contributing

The program runs live plays. A change is good when the next show is as safe as the last one.

## How a change gets in

`main` in this repository is the program. Only the church that makes it can write there; everybody else proposes, and we read, try and decide.

1. **Say what you want to do** in [Issues](https://github.com/Light-of-the-World-Church/light-stage-play-console/issues), if it is more than a small repair. Somebody may be doing it already, or it may not fit a live show.
2. **Fork**: the button at the top of the page makes your own copy. Do there whatever you like.
3. **Make the change** in a new branch of your copy, following [Every change](#every-change).
4. **Open a pull request** from your copy to `main` here. GitHub runs the tests.
5. **We read it**, may ask for something, try it, and merge it into `main`, or say why not.

If we say no, your copy is still yours: the [licence](LICENSE) lets you keep it and pass it on. What you send here is under the same licence.

Bulgarian is as welcome as English.

## Before you start

- Read [How it works](docs/how-it-works.md): it is the promise to the operator.
- Read the [Code map](docs/code-map.md): it says which file to open.
- **Never try things on a console that is in use**, and never on a real wall or sound system without the agreement of the person who runs it. Use `http://127.0.0.1:8765/?test`, or a second server:

  ```bash
  SCENKA_PORT=8799 SCENKA_PP=off SCENKA_DATA="$(mktemp -d)" python3 server.py
  ```

No packages, no build step: the page is plain JavaScript and the server is Python's standard library. Please keep it so; it is why the program still opens after two years in a drawer.

## Every change

1. **Code.**
2. **A test** for every new behaviour and every repaired bug: `tests/app_tests.js` for the console, `tests/test_*.py` for the server and the data.
3. **A mutation**: a small deliberate breakage in `tests/мутации/<set>.json` (`file`, `old`, `new`, `why`) that your test must catch:

   ```bash
   python3 -I tools/mutate.py "tests/мутации/<set>.json"
   ```

   A test that stays green while the code is broken is worth nothing.
4. **All tests** are green (about 15 seconds, silent, nothing is sent anywhere; GitHub runs them again):

   ```bash
   tools/run_tests.sh
   ```

5. **The code map**, if a file, a function or a field in the script is new or moved.
6. **For people**, if it can be seen: the help window (`openHelp`), *What's new* (`TOURS.news`; raise `TOUR_VER.news`), [How it works](docs/how-it-works.md), and the operator's guide if the operator needs it.
7. **A look at it**: `tools/screens.sh <folder> show edit …` makes pictures of the screens (names in `SHOTS`, `app/js/main.js`).

Some tests need macOS sound tools (`afconvert`, `afinfo`). Test names and code comments are in Bulgarian, the language of the first users; new ones may be in English.

## From here to the hall

Change the code only in the repository. The console that a church uses is another folder, updated in one step while no play is running:

```bash
python3 -I tools/install.py "<folder of the console>" --check
```

This only says what would change. Without `--check` it first keeps the version that is there (`tools/rollback.py` brings it back) and deletes nothing. Programs that show the running console, such as the *Plays* mode of our presentation app, have the change as soon as the console is opened again.

## Text on the screen

- Write English in the code, always through `tx('…')`. Add the Bulgarian to `app/lang/bg.js`. If you do not speak Bulgarian, say so in the pull request and somebody will add it; until then the test that looks for missing translations is red.
- The same English with two meanings gets a note: `tx('Close', 'window')`, key `Close|window`.
- Values go in with `txf('repeats {n} times', { n })`, never glued from pieces of sentences.
- The server's messages go through `L("…")` and use the same dictionary.
- Labels: 3 words at most, no brackets. Tooltips: one line, at most 110 characters, at most 4 lines. Tour stops: title 4 words, text 200 characters. The tests check it.
- One word for one thing: **cue**, **scene**, **layer**, **block**, **NOW**, **NEXT**, **the wall**, **prompter**, **backup recording**.

**A new language:** copy `app/lang/bg.js` to `app/lang/<code>.js`, change `.bg = {` to `.<code> = {`, translate the right-hand side, add the code to `LANGS` in `app/js/lang.js` and in `server.py`, and load the file in `app/index.html` and `app/prompter.html`.

## Design

- **Show** is for someone who may see the console for the first time. If a new thing is for preparing the play, it belongs to Edit only (`edit-only`).
- Nothing starts by itself unless the cue is set to.
- A dangerous action in Show needs a second press (`armedTwice`).
- Bright colour means state; layers are muted; no large light areas in a dark hall.
- In Settings everything is visible. What is locked stays in its place and says why.

## Pull requests

One subject per pull request, against `main`. Say what the operator will notice, how you tried it, and what you could not try (a real wall, real sound). Do not add recordings, scripts of plays, pictures of children, names or phone numbers.
