# How it works, and what to expect

This is the reference for behaviour. If the program does something else, it is a bug: please report it with the sentence from here that it breaks. Nearly every rule below has an automatic test (see [CONTRIBUTING](../CONTRIBUTING.md)).

1. [Words](#1-words) · 2. [GO, NEXT and STOP](#2-go-next-and-stop) · 3. [The end of a cue](#3-the-end-of-a-cue) · 4. [Layers](#4-layers) · 5. [Sound](#5-sound) · 6. [The wall and ProPresenter](#6-the-wall-and-propresenter) · 7. [Prompter and stage screen](#7-prompter-and-stage-screen) · 8. [Show and Edit](#8-show-and-edit) · 9. [Projects, saving, versions](#9-projects-saving-versions) · 10. [When something breaks](#10-when-something-breaks) · 11. [Languages](#11-languages) · 12. [What it does not do](#12-what-it-does-not-do)

## 1. Words

| Word | Meaning |
|---|---|
| **cue** | one press of GO. It has two numbers: the cue in the whole play (19) and scene.cue (5.3) |
| **scene** | a heading over one or more cues |
| **block** | one thing in a cue: a sound, a picture, a line, "stop", an action on stage |
| **layer** | a row in the timeline that holds blocks of one kind |
| **NOW** | the cue that is running (green) |
| **NEXT** | the cue that GO will start (soft yellow) |
| **the wall** | the LED wall, driven by ProPresenter |

Bright colours always show a **state**: green runs, yellow is next or a warning, red is STOP or a problem, blue is selected. Layers have muted colours.

## 2. GO, NEXT and STOP

- **GO** (Enter) starts NEXT, and NEXT moves to the following cue. For half a second after GO another press is ignored; so is a key that is held down.
- **A click on a cue never plays anything.** Before the start and after STOP it makes that cue NEXT. While the play runs it only shows the cue; NEXT does not change.
- NEXT is changed on purpose: arrow keys, a double-click on a cue, or right-click → *Make it NEXT*.
- **A NEXT chosen by hand is stronger than the script.** The running cue ends as it is set to end, but goes to the chosen cue. *× running order* removes the choice. It is used once.
- **Space** is GO when nothing runs, and pause while the play runs. Everything stands still in a pause: sound, clock, countdown, and a video that plays once. It goes on from the same place.

**STOP** (Esc) does more with each press, and the button says what the next press will do:

| Press | Result |
|---|---|
| 1 | everything fades out in 1.5 s, the clock stops |
| again while it fades | silence at once |
| 2 | NEXT is the cue that was stopped; GO plays it from its start |
| 3 | the start of the play; the wall goes black until GO |

Very fast tapping (less than a quarter of a second between presses) and holding Esc only stop. They never go back.

**Moving inside a cue.** While it plays: drag the green line, or double-click the ruler; it goes on from there. Paused or stopped: a click on the ruler moves the line, and **nothing plays until Space**.

## 3. The end of a cue

| Setting | What happens |
|---|---|
| **Waits for GO** (default) | music and picture stay for as long as the actors need |
| **Goes on to the next** | when the cue ends, the next one starts, after an optional pause |
| **Goes to cue…** | the same, to a chosen cue |
| **Starts again** | the cue repeats N times, or until GO (0). Its music is not interrupted |

- A cue ends when everything in it has started and its voices, songs, recordings and once-only videos have finished. Looping music does not count. A picture counts only if it has a time ("Stays on screen").
- The **end** flag in the timeline can be dragged. Later than the blocks: silence until there. Earlier: the cue goes on there, and later blocks do not start.
- A cue in which nothing ends by itself waits for GO, whatever is chosen, and says so.
- **Hold (wait for GO)** stops one automatic step. GO always goes on at once. STOP cancels anything automatic.

## 4. Layers

| Kind | Holds | "Continues in the next cues" |
|---|---|---|
| ♪ audio | music, voices, songs, effects | the sound plays on until another sound comes in the layer (crossfade), a "Stop" block, or a cue that stops it. Without the tick it fades out on GO |
| ▭ screen | pictures and videos on the wall | the picture stays until it is replaced. Without the tick it is cleared by the next cue |
| T text | the actors' lines | the line stays on the prompter. Without the tick it goes on GO |
| ◇ actions | what happens on stage, in free text | not in the timeline: they stand between the lines in NOW. They start nothing and never delay a cue |

There can be any number of layers of each kind, each with its name, colour and settings. In *Cue properties → On GO* every continuing layer says what comes from before and whether it **continues** or **stops** here.

**Muting a layer** keeps its time running: unmute it and it is where it should be. Hiding a screen layer clears the wall if the wall shows something from it; showing it brings back the right picture. In Show, turning a layer off needs a second press.

## 5. Sound

- Sound goes to the output chosen by name in **Settings → Program**. If the device is unplugged, the badge turns red and the sound goes to the system output. When it is plugged in again the console returns to it by itself.
- Level of a sound = its own fader (in this cue only, −∞ to +30 dB) × the layer × Master. Fades are separate and do not fight with the faders.
- A sound can be muted alone. It goes on silently, so the timing of the cue stays the same.
- **Ducking:** a layer can get quieter under a voice or a backup recording.
- Levels are live control. ⌘Z does not touch Master, the layers' levels, the output or the ProPresenter switch.

## 6. The wall and ProPresenter

- Nothing is sent while the **ProPres** badge is OFF. Turn it on before the rehearsal.
- A new project starts with it off.
- A picture or a video can **loop** (it stays like a picture) or **play once** (the cue waits for its end). Looping must also be set in ProPresenter (Inspector → Playback Behavior → Loop): its API cannot do it. If a looping video stops at its end, the console warns and starts it again.
- STOP and pause also hold a video that plays once. Looping videos go on.
- A jump to any cue shows the picture that belongs there.
- **The black wall at the start** clears only what the console itself put there. Another video that somebody started in ProPresenter stays.
- Opening or reloading the console sends nothing to the wall.
- **The sound of a video** comes from ProPresenter, which has no volume in its API. It can be marked *no sound*, or taken *from the console*: then the sound is extracted from the file and gets a fader like any other. It must be silenced in ProPresenter by hand, or it is heard twice.
- **Screens** (top right) shows what is on each ProPresenter screen now, also when somebody else changed it. It only reads.

## 7. Prompter and stage screen

![The prompter over the console](pictures/prompter.png)

- **Prompter** opens a window for the actors' screen: the current line, and under it the next line from NEXT onwards. **F** is full screen, **+ −** change the size. Enter, Space, Esc, B and the arrows work in it as in the console.
- **Lines as slides in ProPresenter:** choose a presentation in *Settings → Project*. Each line finds its slide **by its text**, not by its number.
- Slides are sent **only while the Look for the play is on**. In any other Look they would appear on the wall, so the console stops them and says why once.
- At the first GO the console sets the Look and the stage layout for the play. Back at the start it returns the earlier ones: only what it changed itself, and only if nobody changed it since.

## 8. Show and Edit

- **Show** is for the performance: large GO, NOW and line; no properties, no dragging, no deleting, no undo.
- Dangerous things in Show ask for a second press within 2.5 seconds: Home, turning the wall off, turning a layer off.
- An open window never eats a GO: during the play, Enter closes it and starts NEXT.
- If the keyboard goes to another window, a red strip appears over GO.
- **Before the start** replaces the lines until the first GO, and checks address, sound, wall, stage, prompter, videos, layers and preparation.
- The Mac's screen does not sleep while the console is open.
- **Edit** (⌘E) changes everything: timeline, properties, files, projects. ⌘Z undoes any change to the script, up to 150 steps.

![Settings of a project](pictures/settings.png)

## 9. Projects, saving, versions

- A play is a folder in `Documents/Stage Play Console/Проекти/<name>/` with the script, the sound, the pictures, documents and backups. Files you add are **copied** into it; the originals are not touched.
- Every change is saved by itself. The previous script goes to the backups (the last 200). **Save a version** keeps a copy with a name, which is never deleted.
- The program **never deletes a project**. An old one is deleted by hand in Finder.
- If the script was changed from another window or by hand, the console does not overwrite it. It asks which one to keep.
- A project can be zipped and brought in on another computer.
- *Settings → Project* belongs to the play. *Settings → Program* (output, Master, ProPresenter's address, language) belongs to this computer.

## 10. When something breaks

| What | What the console does |
|---|---|
| the window crashes or is reloaded | offers **Continue from cue N** for 3 hours. Nothing starts by itself |
| the sound card disappears | red row in NOW, system output, and back when it returns |
| ProPresenter disappears | red row in NOW; the play goes on with sound; when it returns, the right picture is shown again. A once-only video does not start over |
| the prompter's window is closed | the play goes on; "Before the start" shows it |
| the server is older than the program | the icon restarts it if nothing plays; during a play it is left alone and you are told |
| a sound file is missing | it is in the list **Missing**, and the cue goes on without it |

## 11. Languages

- **English is the language of the program; Bulgarian is a translation.** Settings → Program → Language changes it. The window loads again at once, or, if something is playing, the next time it is opened.
- A new computer starts in English. A computer that used the program before it had languages stays in Bulgarian.
- `?lang=en` or `?lang=bg` in the address changes one window only.
- The names of folders and files on the disk do not change with the language, so that a project opens on every computer. The program shows the known ones translated (`Музика` is "Music").
- Your own words (cues, layers, lines) are never translated.

## 12. What it does not do

- It does not follow the actors. A person presses GO.
- It does not control lights.
- It cannot change volume or looping inside ProPresenter: the API has neither.
- Two consoles at once disturb each other. Use one, and `?test` for trying things.
- It is not tested on Windows or Linux, nor in browsers other than Chrome.
