'use strict';
/* =====================================================================
   prompter-sync.js – връзката с екрана-суфльор (prompter.html) през BroadcastChannel.
   Пултът → суфльора: текущата реплика и следващата (от СЛЕДВА нататък).
   Суфльорът → пулта: „hello“ (отворен е), фокус (клавишите са в неговия прозорец)
   и клавишите Enter, интервал, Esc, стрелки, B – действат като в пулта.
   В тестов режим каналът е друг, за да не пречи на истинския.
   ===================================================================== */

const bc = new BroadcastChannel(TEST ? 'scenka-test' : 'scenka');
const INST = Math.random().toString(36).slice(2, 10);    // този прозорец на пулта – суфльорът праща клавишите само на един
bc.onmessage = e => onPrompterMsg(e.data);
let prompterFocus = false;                                // клавишите са в прозореца на суфльора
function onPrompterMsg(d) {
  if (!d) return;
  if (d.type === 'hello') {
    const first = Date.now() - prompterSeenAt > 12000; prompterSeenAt = Date.now();
    setPrompterFocus(!!d.focus); sendPrompter(true);
    if (first && live.cue < 0) renderLive();
  }
  if (d.type === 'focus') setPrompterFocus(!!d.on);
  if (d.type === 'key' && d.to === INST) prompterKey(d);
}
/* Клавиш от суфльора: само тези, които управляват представлението; ← → са като ↑ ↓ (СЛЕДВА) */
const PROMPTER_KEYS = new Set(['Enter', 'NumpadEnter', 'Space', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyB']);
function prompterKey(d) {
  if (!show || tourOpen() || !PROMPTER_KEYS.has(d.code)) return;
  const arrow = { ArrowLeft: 'ArrowUp', ArrowRight: 'ArrowDown' }[d.code];
  onKey({ key: arrow || d.key, code: arrow || d.code, repeat: !!d.repeat, shiftKey: false, metaKey: false, ctrlKey: false, altKey: false,
    target: document.body, preventDefault() {}, fromPrompter: true });
}
function setPrompterFocus(on) {
  if (prompterFocus === on) return;
  prompterFocus = on;
  document.body.classList.toggle('pfocus', on);
  const w = $('#focusWarn');
  if (!w) return;
  w.textContent = on ? tx('The keys come from the prompter – they work') : tx('The keys do not reach the console – click here');
  w.title = on ? tx('The prompter passes Enter, Space, Esc and the arrows to the console. Click – the keys go back to the console.') : tx('The keys go to another window (e.g. ProPresenter). Click here to bring them back to the console.');
}

let lastPrompter = null;      // последното изпратено (за тестовете)
let lastPrompterJson = '';
function sendPrompter(force) {
  if (!show) return;
  const cue = show.cues[live.cue];
  const cur = live.activeLine && layerOn(layerOf(live.activeLine)) ? live.activeLine : null;    // скрит текстов слой – не излиза на суфльора
  const nx = nextLine();
  lastPrompter = {
    type: 'state', from: INST, run: !!ctx, scene: cue?.scene || '', cue: cue?.name || '',
    who: cur?.who || '', text: cur?.text || '',
    backup: !!(cur && [...playing].some(p => p.kind === 'backup' && p.item.id === cur.id && !p.stopping)),
    next: nx ? { who: nx.who || '', text: nx.text || '' } : null,
  };
  const j = JSON.stringify(lastPrompter);
  if (!force && j === lastPrompterJson) return;        // нищо ново – не праща (вика се и от renderAll)
  lastPrompterJson = j;
  bc.postMessage(lastPrompter);
}
