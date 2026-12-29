# Stage Play Console

**A show console for plays, made for a church.** One person presses **GO**, and the console starts the music, the voices and the songs, changes the pictures on the LED wall through ProPresenter, and shows the children their lines on a prompter.

It was written for a children's Christmas play in 2026. It works the way theatre programs such as QLab do: a list of cues, **NEXT**, and **GO**.

![The console during a play](docs/pictures/show.png)

*(Български: [docs/bg/ПРОЧЕТИ МЕ.md](docs/bg/ПРОЧЕТИ%20МЕ.md). The program speaks English and Bulgarian: Settings → Program → Language.)*

## What it does

- **Free timing.** Children do not act to a clock. Music loops and the picture stays until the operator presses GO. A cue can also go on by itself.
- **Layers.** Music, voices, the wall, the lines: each layer decides whether it continues into the next cues, fades out, or crossfades.
- **ProPresenter.** Pictures, videos and slides over its network API. If ProPresenter disappears and comes back, the right picture returns by itself. The stage screen and the Look are changed for the play and put back after it.
- **A prompter.** A window for the children's screen, and/or slides on a ProPresenter stage screen.
- **Show and Edit.** In *Show* nothing can be changed by mistake. *Edit* has a timeline, properties, undo and versions.
- **Checks before the start.** Sound, wall, stage, prompter, missing files: green, yellow or red, with a button that solves it.
- **Every project is a folder.** Script, sound, pictures and backups are together and can be zipped, copied and moved to another computer.

![Editing a cue](docs/pictures/edit.png)

## What you need

- a Mac (it is written and used on macOS 15; other systems are not tested);
- Google Chrome;
- Python 3 (the one from Apple's Command Line Tools is enough; nothing else is installed);
- ProPresenter with its network API on (used here with version 21.4), only if you want the pictures. Without it the console still plays the sound.

## Try it

1. Download the folder and put it where it will stay.
2. In Terminal, make a small demo play, "The Lost Sheep", with music and voices computed on your Mac:

   ```bash
   python3 -I tools/make_demo.py
   ```

3. Double-click **Start.command**. macOS may refuse a downloaded file the first time: open System Settings → Privacy & Security and choose *Open Anyway*.
4. Press **Start** in the window, then **Enter** for GO, **Space** for pause, **Esc** for STOP.
5. **Tour → Getting started** (top right) shows the rest in two minutes.

`Stop.command` stops the small server that runs in the background. Your plays are in `Documents/Stage Play Console`. The folders inside it have Bulgarian names in both languages, so that a project opens everywhere. (Until 29 December 2026 the folder was `Documents/Пулт за сценки`; where that one exists, it is still used.)

> **Test without the hall:** the address `http://127.0.0.1:8765/?test` is a console without sound, without ProPresenter and without saving. A yellow **TEST** sign shows it.

## Documents

| | |
|---|---|
| [Operator's guide](docs/operators-guide.md) | one page for the person at the console: before, during and after the play, and what to do when something goes wrong |
| [How it works](docs/how-it-works.md) | everything the program does and the behaviour to expect; read it before changing anything |
| [Code map](docs/code-map.md) | how the code is arranged, the script format, the server's addresses |
| [Contributing](CONTRIBUTING.md) | how a change gets in, tests, mutations, languages, rules for texts and design |
| [docs/bg](docs/bg) | the same in Bulgarian, in more detail |

## Is it safe to use live?

Most of the code is there because something can go wrong in a hall. There are about 300 automatic tests of the console, 50 of the server, and a set of deliberate breakages ("mutations") that the tests must catch. Still: rehearse with your own computer, sound card and wall first.

The server listens only on `127.0.0.1`: nobody on the network can reach it. Nothing is sent anywhere except to the ProPresenter address in Settings.

## Who makes it, and what you may do with it

Developed by **Light of the World Church, Plovdiv, Bulgaria**.

It is free, under the [MIT licence](LICENSE): use it, change it, build on it, pass it on, in a church or anywhere else. The one condition is that the copyright line stays in the copies. There is no guarantee.

**Would you like to take part?** Tell us about a problem or an idea in [Issues](https://github.com/Light-of-the-World-Church/stage-play-console/issues), or send a change as a pull request: [how that works](CONTRIBUTING.md#how-a-change-gets-in). Good changes go into `main` here, so that everybody has them.
