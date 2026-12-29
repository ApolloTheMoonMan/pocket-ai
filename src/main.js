import { chats, settings, saveSettings, resetSettings } from './store.js';
import { markdown } from './markdown.js';
import { BRAINS, sizeOf } from './models.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const gb = (b) => b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.round(b / 1e6)} MB`;

// ---------- AI worker ----------
let worker, jobNo = 0, onToken = null, onProgress = null;
const waiting = new Map();
function startWorker() {
  worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => {
    if (data.type === 'token') return onToken?.(data.text);
    if (data.type === 'progress') return onProgress?.(data);
    const w = waiting.get(data.job);
    waiting.delete(data.job);
    data.type === 'done' ? w?.resolve(data.result) : w?.reject(new Error(data.error));
  };
  worker.onerror = (e) => {
    for (const w of waiting.values()) w.reject(new Error(e.message || 'The AI stopped unexpectedly'));
    waiting.clear();
    worker.terminate();
    startWorker();
  };
  ask('init', { base: new URL('./', document.baseURI).href }).catch(() => {});
}
function ask(type, data = {}, transfer = []) {
  return new Promise((resolve, reject) => {
    waiting.set(++jobNo, { resolve, reject });
    worker.postMessage({ type, job: jobNo, ...data }, transfer);
  });
}
startWorker();

// ---------- State ----------
let chat = null, busy = false, photo = null, recorder = null, wakeLock = null;
const fresh = () => ({ id: crypto.randomUUID(), title: '', updated: Date.now(), messages: [] });
const installed = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
const isPhone = /iPhone|iPad/.test(navigator.userAgent);
// Left behind only if the app was closed while the AI was loading, usually by iOS to free memory.
let crashed = localStorage.getItem('loading');
localStorage.removeItem('loading');
const ready = () => !!settings.brainReady[settings.size] && crashed !== settings.size;
async function loadBrain() {
  const { size } = settings;
  localStorage.setItem('loading', size);
  try { await ask('loadBrain', { size }); } finally { localStorage.removeItem('loading'); }
  crashed = null;
  saveSettings({ brainReady: { ...settings.brainReady, [size]: true } });
}

function status(text = '', error = false) {
  $('status').textContent = text;
  $('status').hidden = !text;
  $('status').classList.toggle('error', error);
}
function friendly(e) {
  const m = e.message || String(e);
  if (m === 'no-gpu') return 'This device or browser cannot run the AI. It needs iOS 26 or later.';
  if (/fetch|network|load failed|locate file/i.test(m)) return 'The download failed. Check your connection and try again.';
  if (/memory|alloc|buffer|device.*lost/i.test(m)) return 'Your phone ran out of memory. Close other apps, or pick the Light model in Settings.';
  if (/quota/i.test(m)) return 'There is not enough free storage on your phone.';
  return `Something went wrong: ${m}`;
}
async function keepAwake(on) {
  try { on ? wakeLock ??= await navigator.wakeLock?.request('screen') : (await wakeLock?.release(), wakeLock = null); } catch {}
}
function setBusy(on) {
  busy = on;
  $('send').setAttribute('aria-label', on ? 'Stop' : 'Send');
  $('send').querySelector('path').setAttribute('d', on ? 'M8 8h8v8H8z' : 'M12 19V5M6 11l6-6 6 6');
}

// ---------- Screens ----------
const TOOLS = [
  ['Summarize text', 'Paste something long and get the key points', () => start('Summarize the key points of this:\n\n')],
  ['Rewrite text', 'Make a draft clearer', () => start('Rewrite this so it is clear and natural. Keep my meaning:\n\n')],
  ['Ask about a photo', 'Take or choose a picture', () => $('photo').click()],
  ['Record a voice note', 'Turn speech into text you can edit', () => toggleRecording()],
];
function start(text) { $('input').value = text; grow(); $('input').focus(); }

function render() {
  $('title').textContent = settings.name;
  document.title = settings.name;
  $('composer').hidden = !ready();
  const log = $('log');
  log.replaceChildren();
  if (!ready()) return log.append(setup());
  if (!chat.messages.length) {
    const list = el('div', { className: 'tools' });
    for (const [t, d, go] of TOOLS) list.append(el('button', { onclick: go }, t, el('small', { textContent: d })));
    return log.append(el('section', { className: 'start' }, el('h2', { textContent: 'What do you need?' }), list));
  }
  chat.messages.forEach((m, i) => log.append(bubble(m, i)));
  log.scrollTop = log.scrollHeight;
}

function setup() {
  const box = el('section', { className: 'start' });
  if (isPhone && !installed) {
    box.append(el('h2', { textContent: 'Add this to your Home Screen first' }),
      el('p', { textContent: 'Tap Share in Safari, then Add to Home Screen. Open Pocket AI from its new icon to finish setting up. The Home Screen app keeps its own storage, so download the AI there.' }));
    return box;
  }
  const btn = el('button', { className: 'primary', textContent: crashed ? 'Try again' : `Download the AI (${gb(sizeOf(BRAINS[settings.size]))})` });
  const bar = el('progress', { max: 100, value: 0, hidden: true });
  const note = el('p', { textContent: 'Use Wi-Fi and keep this screen open. You only do this once per model.' });
  btn.onclick = async () => {
    btn.hidden = true; bar.hidden = false;
    onProgress = (p) => {
      bar.value = p.progress;
      note.textContent = p.progress >= 100 ? 'Starting the AI. This can take a minute.' : `${gb(p.loaded)} of ${gb(p.total)}`;
    };
    try {
      await download('brain');
      render();
    } catch (e) {
      note.textContent = friendly(e);
      btn.textContent = 'Try again'; btn.hidden = false; bar.hidden = true;
    } finally { onProgress = null; }
  };
  if (crashed) {
    const light = el('button', { className: 'primary', textContent: 'Use the Light model', onclick: () => { crashed = null; saveSettings({ size: 'light' }); render(); if (ready()) loadBrain().catch((e) => status(friendly(e), true)); } });
    box.append(el('h2', { textContent: 'The AI did not finish loading' }),
      el('p', { textContent: `The ${BRAINS[crashed].label} model probably needed more memory than your phone allows. Close other apps and try again${crashed === 'light' ? '.' : `, or use the Light model (${gb(sizeOf(BRAINS.light))}).`}` }));
    if (crashed !== 'light') box.append(light, el('p'));
    box.append(btn, bar, note);
    return box;
  }
  box.append(el('h2', { textContent: 'Your AI, on your phone' }),
    el('p', { textContent: 'It chats, writes, looks at photos and listens. After one download it works offline, and what you type, say or show it stays on this phone.' }), btn, bar, note);
  return box;
}

async function download(what) {
  await navigator.storage?.persist?.().catch(() => {});
  await keepAwake(true);
  try {
    if (what === 'brain') {
      await loadBrain();
    } else { await ask('loadEars'); saveSettings({ earsReady: true }); }
  } finally { keepAwake(false); }
}

function bubble(m, i) {
  if (m.role === 'user') {
    const b = el('div', { className: 'msg user' });
    if (m.image) b.append(el('img', { src: m.image, alt: 'Your photo' }));
    b.append(m.text);
    return b;
  }
  const b = el('div', { className: 'msg bot' }, el('div', { innerHTML: markdown(m.text) }));
  const act = (label, onclick) => el('button', { textContent: label, onclick });
  const copy = act('Copy', async () => { await navigator.clipboard.writeText(m.text); copy.textContent = 'Copied'; setTimeout(() => copy.textContent = 'Copy', 1500); });
  const row = el('div', { className: 'actions' }, copy, act('Read aloud', () => speechSynthesis.speaking ? speechSynthesis.cancel() : speak(m.text)));
  if (i === chat.messages.length - 1) row.append(act('Try again', () => { if (!busy) { chat.messages.pop(); reply(); } }));
  b.append(row);
  return b;
}

function speak(text) {
  speechSynthesis.cancel();
  speechSynthesis.speak(new SpeechSynthesisUtterance(text.replace(/```[\s\S]*?```/g, ' ').replace(/[*#`_]/g, '')));
}

// ---------- Chat ----------
function systemPrompt() {
  const style = { short: 'Answer in one to three sentences.', balanced: 'Be concise, and add detail only where it helps.', detailed: 'Give thorough, well organized answers.' }[settings.style];
  return [`You are ${settings.name}, a personal assistant running offline on the user's phone. You cannot browse the web or open other apps. If you are not sure of a fact, say so.`, style,
    settings.about && `About the user: ${settings.about}`,
    settings.instructions && `Follow these instructions from the user: ${settings.instructions}`].filter(Boolean).join('\n');
}
// Keeps recent messages only, and just the newest photo, so memory use stays bounded.
function context() {
  const all = chat.messages, picked = [];
  let chars = 0;
  for (let i = all.length - 1; i >= 0; i--) {
    chars += all[i].text.length;
    if (picked.length && chars > 8000) break;
    picked.unshift(all[i]);
  }
  while (picked[0]?.role === 'assistant') picked.shift();
  const withPhoto = picked.findLast((m) => m.image);
  const messages = [{ role: 'system', content: systemPrompt() }, ...picked.map((m) => ({
    role: m.role,
    content: m === withPhoto ? [{ type: 'image' }, { type: 'text', text: m.text }] : m.text,
  }))];
  return { messages, image: withPhoto?.image };
}
const toBlob = (dataUrl) => {
  const [head, body] = dataUrl.split(',');
  return new Blob([Uint8Array.from(atob(body), (c) => c.charCodeAt(0))], { type: head.slice(5).split(';')[0] });
};

async function submit() {
  if (busy) return worker.postMessage({ type: 'stop' });
  const text = $('input').value.trim();
  if (!text && !photo) return;
  if (settings.speak) speechSynthesis.speak(new SpeechSynthesisUtterance('')); // iOS allows speech only after a tap
  chat.messages.push({ role: 'user', text: text || 'What is in this photo?', ...(photo && { image: photo }) });
  chat.title ||= (text || 'Photo').slice(0, 60);
  $('input').value = ''; grow(); setPhoto(null);
  await reply();
}

async function reply() {
  const here = chat, answer = { role: 'assistant', text: '' };
  setBusy(true); status(); render();
  const body = el('div', { className: 'waiting', textContent: 'Thinking…' });
  const log = $('log');
  log.append(el('div', { className: 'msg bot' }, body));
  log.scrollTop = log.scrollHeight;
  let frame = 0;
  onToken = (t) => {
    answer.text += t;
    frame ||= requestAnimationFrame(() => {
      frame = 0;
      const pinned = log.scrollHeight - log.scrollTop - log.clientHeight < 90;
      body.className = ''; body.innerHTML = markdown(answer.text);
      if (pinned) log.scrollTop = log.scrollHeight;
    });
  };
  let failure = null;
  try {
    here.updated = Date.now();
    await chats.save(here);
    const { messages, image } = context();
    await ask('chat', { messages, image: image && toBlob(image), size: settings.size, maxTokens: settings.maxTokens, temperature: settings.temperature });
  } catch (e) { failure = e; }
  cancelAnimationFrame(frame);
  onToken = null;
  answer.text = answer.text.trim();
  if (answer.text) here.messages.push(answer);
  await chats.save(here).catch(() => status('This chat could not be saved. Your phone may be out of storage.', true));
  setBusy(false);
  render();
  if (failure) status(friendly(failure), true);
  else if (settings.speak && answer.text) speak(answer.text);
}

// ---------- Photos ----------
function setPhoto(url) {
  photo = url;
  $('attached').hidden = !url;
  if (url) $('preview').src = url; else $('preview').removeAttribute('src');
}
$('photo').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const img = await createImageBitmap(file);
    const k = Math.min(1, 512 / Math.max(img.width, img.height));
    const c = el('canvas', { width: Math.max(32, Math.round(img.width * k)), height: Math.max(32, Math.round(img.height * k)) });
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    setPhoto(c.toDataURL('image/jpeg', 0.85));
    $('input').focus();
  } catch { status('That photo could not be opened. Try a different one.', true); }
};
$('unattach').onclick = () => setPhoto(null);

// ---------- Voice ----------
async function toggleRecording() {
  if (recorder) return recorder.stop();
  if (busy) return;
  try {
    if (!settings.earsReady) {
      setBusy(true);
      status('Downloading voice recognition…');
      onProgress = (p) => status(`Downloading voice recognition: ${gb(p.loaded)} of ${gb(p.total)}`);
      try { await download('ears'); } finally { onProgress = null; setBusy(false); }
      return status('Voice is ready. Tap the microphone to record.');
    }
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const parts = [], began = Date.now();
    recorder = new MediaRecorder(stream);
    recorder.ondataavailable = (e) => parts.push(e.data);
    const tick = () => { const s = Math.floor((Date.now() - began) / 1000); status(`Recording ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}. Tap the microphone to stop.`); };
    tick();
    const timer = setInterval(tick, 500);
    $('mic').classList.add('recording');
    $('mic').setAttribute('aria-label', 'Stop recording');
    keepAwake(true);
    recorder.onstop = async () => {
      clearInterval(timer);
      stream.getTracks().forEach((t) => t.stop());
      $('mic').classList.remove('recording');
      $('mic').setAttribute('aria-label', 'Record voice');
      recorder = null;
      setBusy(true);
      status('Turning speech into text…');
      try {
        const ctx = new AudioContext({ sampleRate: 16000 });
        const sound = await ctx.decodeAudioData(await new Blob(parts).arrayBuffer());
        ctx.close();
        const audio = sound.getChannelData(0).slice();
        const text = await ask('transcribe', { audio }, [audio.buffer]);
        $('input').value = [$('input').value.trim(), text].filter(Boolean).join(' ');
        grow();
        status(text ? '' : 'No speech was heard. Try again closer to the microphone.', !text);
      } catch (e) { status(friendly(e), true); }
      finally { setBusy(false); keepAwake(false); }
    };
    recorder.start();
  } catch (e) {
    recorder = null;
    status(e.name === 'NotAllowedError' ? 'Microphone access is off. Allow it in your iPhone settings, then try again.' : friendly(e), true);
  }
}
$('mic').onclick = toggleRecording;

// ---------- Composer ----------
function grow() { const t = $('input'); t.style.height = 'auto'; t.style.height = `${t.scrollHeight + 2}px`; }
$('input').oninput = grow;
$('input').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && matchMedia('(pointer: fine)').matches) { e.preventDefault(); if (!busy) submit(); } };
$('send').onclick = submit;

// ---------- Chats ----------
$('newChat').onclick = () => { if (!busy) { chat = fresh(); status(); render(); } };
async function listChats() {
  const all = await chats.all();
  $('chatList').replaceChildren(...all.map((c) => el('li', {},
    el('button', { className: 'open', textContent: c.title || 'Untitled', onclick: () => { if (busy) return; chat = c; render(); $('chatsSheet').close(); } }),
    el('button', { className: 'del', textContent: 'Delete', ariaLabel: `Delete ${c.title}`, onclick: async () => {
      if (busy || !confirm(`Delete "${c.title}"?`)) return;
      await chats.remove(c.id);
      if (chat.id === c.id) { chat = fresh(); render(); }
      listChats();
    } }))));
  if (!all.length) $('chatList').append(el('li', { className: 'muted', textContent: 'No chats yet.' }));
}
$('openChats').onclick = () => { listChats(); $('chatsSheet').showModal(); };

// ---------- Settings ----------
const form = $('settings');
$('sizes').append(...Object.entries(BRAINS).map(([value, b]) => el('option', { value, textContent: `${b.label}: ${b.note}` })));
async function fillSettings() {
  for (const f of form.elements) if (f.name) f.type === 'checkbox' ? f.checked = settings[f.name] : f.value = String(settings[f.name]);
  const rows = [];
  if (!ready()) rows.push(el('p', { className: 'muted', textContent: 'This model is not downloaded yet. Close Settings to download it.' }));
  rows.push(el('p', { className: 'muted', textContent: settings.earsReady ? 'Voice recognition is downloaded.' : 'Voice recognition downloads the first time you tap the microphone.' }));
  $('models').replaceChildren(...rows);
  const { usage } = await navigator.storage?.estimate?.() ?? {};
  $('space').textContent = usage ? `Using about ${gb(usage)} on this phone.` : '';
}
form.onchange = ({ target: f }) => {
  if (!f.name) return;
  const v = f.type === 'checkbox' ? f.checked : ['temperature', 'maxTokens'].includes(f.name) ? Number(f.value) : f.value.trim();
  saveSettings({ [f.name]: f.name === 'name' ? v || 'Pocket' : v });
  fillSettings();
  if (!busy) render();
};
$('openSettings').onclick = () => { fillSettings(); $('settingsSheet').showModal(); };
$('export').onclick = async () => {
  const file = new File([JSON.stringify(await chats.all(), null, 2)], 'pocket-ai-chats.json', { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file] }).catch(() => {});
  const url = URL.createObjectURL(file);
  el('a', { href: url, download: file.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
};
$('freeUp').onclick = async () => {
  if (busy || !confirm('Delete the downloaded AI models? You will need the internet to download them again.')) return;
  worker.terminate();
  await caches.delete('transformers-cache');
  await (await navigator.storage.getDirectory()).removeEntry('models', { recursive: true }).catch(() => {});
  saveSettings({ brainReady: {}, earsReady: false });
  location.reload();
};
$('wipe').onclick = async () => {
  if (busy || !confirm('Erase every chat and all settings? This cannot be undone.')) return;
  const { brainReady, earsReady, size } = settings;
  await chats.clear();
  resetSettings();
  saveSettings({ brainReady, earsReady, size });
  chat = fresh(); fillSettings(); render();
};
for (const b of document.querySelectorAll('[data-close]')) b.onclick = () => b.closest('dialog').close();
for (const d of document.querySelectorAll('dialog')) d.onclick = (e) => { if (e.target === d) d.close(); };

// ---------- Start ----------
// The first version saved weights in a way that used too much memory. Remove those copies.
caches.open('transformers-cache').then(async (c) => { for (const k of await c.keys()) if (k.url.endsWith('.onnx_data')) await c.delete(k); }).catch(() => {});
if (import.meta.env.PROD) navigator.serviceWorker?.register('./sw.js');
chat = fresh();
render();
// Load the AI as soon as the app opens, so it is warm by the time the first question is typed.
if (ready()) loadBrain().catch((e) => status(friendly(e), true));
