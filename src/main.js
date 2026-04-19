import * as Tone from 'tone';

/* ================================================================
   VIRTUAL PIANO — 61 KEYS · SALAMANDER GRAND · RECORDING
   ================================================================ */

// ========== NOTE DEFINITIONS (C2 → C7 = 61 keys) ==========
const SEMITONES = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];

function buildNotes() {
  const notes = [];
  for (let oct = 2; oct <= 6; oct++) {
    for (const s of SEMITONES) notes.push(`${s}${oct}`);
  }
  notes.push('C7');
  return notes;
}
const ALL_NOTES = buildNotes(); // 61 items
const isBlack = (n) => n.includes('#');

// ========== KEYBOARD → NOTE MAPPING ==========
// lower row = natural, upper row = sharps  (relative to currentBaseOctave)
const KB_MAP = {
  'a':0, 'w':1, 's':2, 'e':3, 'd':4,
  'f':5, 't':6, 'g':7, 'y':8, 'h':9,
  'u':10, 'j':11, 'k':12
};
const HINT_LABELS = {
  0:'a', 1:'w', 2:'s', 3:'e', 4:'d',
  5:'f', 6:'t', 7:'g', 8:'y', 9:'h',
  10:'u', 11:'j', 12:'k'
};

// ========== STATE ==========
let currentBaseOctave = 4;
let sustainOn = false;
const sustainedNotes = new Set();
let showHints = true;
let isRecording = false;
let mediaRecorder = null;
let recordedChunks = [];
let recStartTime = 0;
let recTimerInterval = null;
let reverbEnabled = false;

// Recordings saved in memory (persisted to localStorage)
let recordings = loadRecordings();

// Active notes for polyphony display
const activeNotes = new Set();
const heldKbKeys = new Set();

// ========== DOM REFS ==========
const $ = (sel) => document.querySelector(sel);
const pianoEl          = $('#piano');
const loadingOverlay   = $('#loading-overlay');
const loaderBarFill    = $('#loader-bar-fill');
const volumeSlider     = $('#volume-slider');
const volumeValue      = $('#volume-value');
const octaveDisplay    = $('#octave-display');
const octaveDown       = $('#octave-down');
const octaveUp         = $('#octave-up');
const sustainToggle    = $('#sustain-toggle');
const reverbToggle     = $('#reverb-toggle');
const recordBtn        = $('#record-btn');
const stopBtn          = $('#stop-btn');
const recTimerEl       = $('#rec-timer');
const hintsToggle      = $('#hints-toggle');
const polyBadge        = $('#polyphony-badge');
const recordingsList   = $('#recordings-list');
const emptyState       = $('#empty-state');
const recCount         = $('#rec-count');

// ========== TONE.JS — AUDIO ENGINE ==========
const SAMPLE_BASE = 'https://tonejs.github.io/audio/salamander/';

// Reverb node
const reverb = new Tone.Reverb({ decay: 2.5, wet: 0.3 }).toDestination();

// Sampler — Salamander Grand Piano (high-quality multi-sampled)
let samplerReady = false;
const sampler = new Tone.Sampler({
  urls: {
    'A0':'A0.mp3','C1':'C1.mp3','D#1':'Ds1.mp3','F#1':'Fs1.mp3',
    'A1':'A1.mp3','C2':'C2.mp3','D#2':'Ds2.mp3','F#2':'Fs2.mp3',
    'A2':'A2.mp3','C3':'C3.mp3','D#3':'Ds3.mp3','F#3':'Fs3.mp3',
    'A3':'A3.mp3','C4':'C4.mp3','D#4':'Ds4.mp3','F#4':'Fs4.mp3',
    'A4':'A4.mp3','C5':'C5.mp3','D#5':'Ds5.mp3','F#5':'Fs5.mp3',
    'A5':'A5.mp3','C6':'C6.mp3','D#6':'Ds6.mp3','F#6':'Fs6.mp3',
    'A6':'A6.mp3','C7':'C7.mp3',
  },
  release: 1.4,
  baseUrl: SAMPLE_BASE,
  onload: () => {
    samplerReady = true;
    loaderBarFill.style.width = '100%';
    setTimeout(() => loadingOverlay.classList.add('hidden'), 400);
  }
}).toDestination();

// Fake loader progress while samples download
let fakeProgress = 0;
const fakeLoader = setInterval(() => {
  if (samplerReady) { clearInterval(fakeLoader); return; }
  fakeProgress = Math.min(fakeProgress + Math.random() * 8, 92);
  loaderBarFill.style.width = `${fakeProgress}%`;
}, 300);

// Volume
function setVolume(val) {
  Tone.getDestination().volume.value = val === 0 ? -Infinity : Tone.gainToDb(val / 100);
}
setVolume(80);

// Reverb routing
function toggleReverb(on) {
  reverbEnabled = on;
  sampler.disconnect();
  if (on) {
    sampler.connect(reverb);
  } else {
    sampler.toDestination();
  }
}

// ========== RENDER PIANO KEYS ==========
function renderPiano() {
  pianoEl.innerHTML = '';
  const WK_W = 37; // white key width + gap

  let whiteIdx = 0;
  ALL_NOTES.forEach((note) => {
    const el = document.createElement('button');
    el.className = `key ${isBlack(note) ? 'black' : 'white'}`;
    el.dataset.note = note;
    el.setAttribute('aria-label', `Piano key ${note}`);
    el.id = `key-${note.replace('#','s')}`;

    const lbl = document.createElement('span');
    lbl.className = 'key-label';
    lbl.textContent = note;
    el.appendChild(lbl);

    if (isBlack(note)) {
      el.style.left = `${(whiteIdx * WK_W) - 11 + 10}px`; // +10 for piano padding
    } else {
      whiteIdx++;
    }
    pianoEl.appendChild(el);
  });

  if (showHints) pianoEl.classList.add('show-hints');
  else pianoEl.classList.remove('show-hints');
  updateHints();
}

// ========== KEYBOARD HINTS ==========
function updateHints() {
  document.querySelectorAll('.key-hint').forEach(h => h.remove());
  const baseIdx = ALL_NOTES.indexOf(`C${currentBaseOctave}`);
  if (baseIdx === -1) return;

  for (const [off, letter] of Object.entries(HINT_LABELS)) {
    const idx = baseIdx + parseInt(off);
    if (idx >= ALL_NOTES.length) break;
    const note = ALL_NOTES[idx];
    const keyEl = document.getElementById(`key-${note.replace('#','s')}`);
    if (!keyEl) continue;
    const h = document.createElement('span');
    h.className = 'key-hint';
    h.textContent = letter;
    keyEl.appendChild(h);
  }
  octaveDisplay.textContent = `C${currentBaseOctave}`;
}

// ========== PLAY / RELEASE ==========
function updatePoly() {
  polyBadge.textContent = `Polyphony: ${activeNotes.size}`;
}

function playNote(note) {
  if (activeNotes.has(note)) return;
  activeNotes.add(note);
  if (Tone.context.state !== 'running') Tone.start();
  sampler.triggerAttack(note, Tone.now());
  const el = document.getElementById(`key-${note.replace('#','s')}`);
  if (el) el.classList.add('active');
  updatePoly();
}

function releaseNote(note) {
  if (!activeNotes.has(note)) return;
  activeNotes.delete(note);
  if (sustainOn) {
    sustainedNotes.add(note);
  } else {
    sampler.triggerRelease(note, Tone.now());
  }
  const el = document.getElementById(`key-${note.replace('#','s')}`);
  if (el) el.classList.remove('active');
  updatePoly();
}

function releaseSustained() {
  sustainedNotes.forEach(n => {
    if (!activeNotes.has(n)) sampler.triggerRelease(n, Tone.now());
  });
  sustainedNotes.clear();
}

// ========== MOUSE / TOUCH EVENTS ==========
function setupPointerEvents() {
  let mouseDown = false;

  pianoEl.addEventListener('mousedown', (e) => {
    const k = e.target.closest('.key');
    if (!k) return;
    mouseDown = true;
    playNote(k.dataset.note);
  });
  pianoEl.addEventListener('mouseup', (e) => {
    const k = e.target.closest('.key');
    if (k) releaseNote(k.dataset.note);
    mouseDown = false;
  });
  pianoEl.addEventListener('mouseleave', () => {
    if (mouseDown) { activeNotes.forEach(n => releaseNote(n)); mouseDown = false; }
  });
  pianoEl.addEventListener('mouseover', (e) => {
    if (!mouseDown) return;
    const k = e.target.closest('.key');
    if (k) playNote(k.dataset.note);
  });
  pianoEl.addEventListener('mouseout', (e) => {
    if (!mouseDown) return;
    const k = e.target.closest('.key');
    if (k) releaseNote(k.dataset.note);
  });

  // Multi-touch
  pianoEl.addEventListener('touchstart', (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) {
      const el = document.elementFromPoint(t.clientX, t.clientY)?.closest('.key');
      if (el) playNote(el.dataset.note);
    }
  }, { passive: false });
  pianoEl.addEventListener('touchend', (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) {
      const el = document.elementFromPoint(t.clientX, t.clientY)?.closest('.key');
      if (el) releaseNote(el.dataset.note);
    }
  }, { passive: false });
  pianoEl.addEventListener('touchcancel', (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) {
      const el = document.elementFromPoint(t.clientX, t.clientY)?.closest('.key');
      if (el) releaseNote(el.dataset.note);
    }
  }, { passive: false });
}

// ========== KEYBOARD EVENTS ==========
function kbNote(key) {
  const k = key.toLowerCase();
  if (!(k in KB_MAP)) return null;
  const baseIdx = ALL_NOTES.indexOf(`C${currentBaseOctave}`);
  if (baseIdx === -1) return null;
  const idx = baseIdx + KB_MAP[k];
  return idx < ALL_NOTES.length ? ALL_NOTES[idx] : null;
}

function setupKeyboard() {
  document.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (e.target.tagName === 'INPUT') return; // don't hijack rename input

    if (e.key === ' ') {
      e.preventDefault();
      sustainOn = true;
      sustainToggle.classList.add('active');
      sustainToggle.textContent = 'ON';
      return;
    }
    if (e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (currentBaseOctave > 2) { currentBaseOctave--; updateHints(); }
      return;
    }
    if (e.key.toLowerCase() === 'x') {
      e.preventDefault();
      if (currentBaseOctave < 6) { currentBaseOctave++; updateHints(); }
      return;
    }

    const note = kbNote(e.key);
    if (note && !heldKbKeys.has(e.key.toLowerCase())) {
      e.preventDefault();
      heldKbKeys.add(e.key.toLowerCase());
      playNote(note);
    }
  });

  document.addEventListener('keyup', (e) => {
    if (e.key === ' ') {
      sustainOn = false;
      sustainToggle.classList.remove('active');
      sustainToggle.textContent = 'OFF';
      releaseSustained();
      return;
    }
    const note = kbNote(e.key);
    if (note) {
      heldKbKeys.delete(e.key.toLowerCase());
      releaseNote(note);
    }
  });
}

// ========== CONTROLS ==========
function setupControls() {
  // Volume
  volumeSlider.addEventListener('input', () => {
    const v = parseInt(volumeSlider.value);
    volumeValue.textContent = `${v}%`;
    setVolume(v);
  });

  // Octave
  octaveDown.addEventListener('click', () => { if (currentBaseOctave > 2) { currentBaseOctave--; updateHints(); } });
  octaveUp.addEventListener('click', () => { if (currentBaseOctave < 6) { currentBaseOctave++; updateHints(); } });

  // Sustain (click toggle)
  sustainToggle.addEventListener('click', () => {
    sustainOn = !sustainOn;
    sustainToggle.classList.toggle('active', sustainOn);
    sustainToggle.textContent = sustainOn ? 'ON' : 'OFF';
    if (!sustainOn) releaseSustained();
  });

  // Reverb
  reverbToggle.addEventListener('click', () => {
    const on = !reverbEnabled;
    toggleReverb(on);
    reverbToggle.classList.toggle('active', on);
    reverbToggle.textContent = on ? 'ON' : 'OFF';
  });

  // Hints toggle
  hintsToggle.addEventListener('click', () => {
    showHints = !showHints;
    pianoEl.classList.toggle('show-hints', showHints);
    hintsToggle.classList.toggle('active', showHints);
  });
  hintsToggle.classList.add('active');

  // Record
  recordBtn.addEventListener('click', () => { if (!isRecording) startRecording(); });
  stopBtn.addEventListener('click', () => { if (isRecording) stopRecording(); });
}

// ========== RECORDING ==========
let recDest = null;

async function startRecording() {
  if (Tone.context.state !== 'running') await Tone.start();

  recDest = Tone.context.createMediaStreamDestination();
  Tone.getDestination().connect(recDest);

  recordedChunks = [];
  const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
    ? 'audio/webm;codecs=opus' : 'audio/webm';

  mediaRecorder = new MediaRecorder(recDest.stream, { mimeType: mime });
  mediaRecorder.ondataavailable = (e) => { if (e.data.size > 0) recordedChunks.push(e.data); };
  mediaRecorder.onstop = () => {
    const blob = new Blob(recordedChunks, { type: mime });
    const duration = Math.floor((Date.now() - recStartTime) / 1000);
    saveRecording(blob, duration);
    try { Tone.getDestination().disconnect(recDest); } catch(_) {}
    recDest = null;
  };

  mediaRecorder.start(100);
  isRecording = true;
  recStartTime = Date.now();

  recordBtn.classList.add('recording');
  stopBtn.disabled = false;
  recTimerEl.classList.add('active');

  recTimerInterval = setInterval(() => {
    const s = Math.floor((Date.now() - recStartTime) / 1000);
    recTimerEl.textContent = `${String(Math.floor(s/60)).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`;
  }, 250);
}

function stopRecording() {
  if (!mediaRecorder || mediaRecorder.state === 'inactive') return;
  mediaRecorder.stop();
  isRecording = false;

  recordBtn.classList.remove('recording');
  stopBtn.disabled = true;
  recTimerEl.classList.remove('active');
  recTimerEl.textContent = '00:00';
  clearInterval(recTimerInterval);
}

// ========== RECORDINGS MANAGEMENT ==========
function saveRecording(blob, durationSecs) {
  const reader = new FileReader();
  reader.onload = () => {
    const id = `rec_${Date.now()}`;
    const rec = {
      id,
      name: `Recording ${recordings.length + 1}`,
      dataUrl: reader.result,
      duration: durationSecs,
      date: new Date().toLocaleString(),
    };
    recordings.push(rec);
    persistRecordings();
    renderRecordings();
  };
  reader.readAsDataURL(blob);
}

function persistRecordings() {
  try { localStorage.setItem('piano_recordings', JSON.stringify(recordings)); } catch(_) {}
}

function loadRecordings() {
  try {
    const data = localStorage.getItem('piano_recordings');
    return data ? JSON.parse(data) : [];
  } catch(_) { return []; }
}

function deleteRecording(id) {
  recordings = recordings.filter(r => r.id !== id);
  persistRecordings();
  renderRecordings();
}

function renameRecording(id, newName) {
  const rec = recordings.find(r => r.id === id);
  if (rec) { rec.name = newName; persistRecordings(); }
}

function downloadRecording(rec) {
  // Convert data URL back to blob
  const byteString = atob(rec.dataUrl.split(',')[1]);
  const mimeString = rec.dataUrl.split(',')[0].split(':')[1].split(';')[0];
  const ab = new ArrayBuffer(byteString.length);
  const ia = new Uint8Array(ab);
  for (let i = 0; i < byteString.length; i++) ia[i] = byteString.charCodeAt(i);
  const blob = new Blob([ab], { type: mimeString });

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${rec.name.replace(/[^a-zA-Z0-9 _-]/g,'')}.webm`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

let currentlyPlaying = null; // audio element

function playRecording(rec, btnEl) {
  // Stop any currently playing
  if (currentlyPlaying) { currentlyPlaying.pause(); currentlyPlaying = null; }
  document.querySelectorAll('.rec-item.playing').forEach(el => el.classList.remove('playing'));

  const audio = new Audio(rec.dataUrl);
  currentlyPlaying = audio;
  btnEl.closest('.rec-item').classList.add('playing');

  audio.addEventListener('ended', () => {
    currentlyPlaying = null;
    btnEl.closest('.rec-item')?.classList.remove('playing');
  });
  audio.play();
}

// SVG icon helpers
const icons = {
  play: `<svg viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg>`,
  delete: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>`,
  rename: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>`,
  download: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`,
};

function fmtDuration(s) {
  return `${String(Math.floor(s/60)).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`;
}

function renderRecordings() {
  recCount.textContent = recordings.length;

  if (recordings.length === 0) {
    recordingsList.innerHTML = '';
    recordingsList.appendChild(emptyState);
    emptyState.style.display = 'flex';
    return;
  }
  emptyState.style.display = 'none';
  recordingsList.innerHTML = '';

  recordings.slice().reverse().forEach((rec) => {
    const item = document.createElement('div');
    item.className = 'rec-item';
    item.dataset.id = rec.id;

    item.innerHTML = `
      <div class="rec-item-info">
        <div class="rec-item-name">${escHtml(rec.name)}</div>
        <div class="rec-item-meta">${fmtDuration(rec.duration)} · ${rec.date}</div>
      </div>
      <div class="rec-item-actions">
        <button class="rec-action-btn play-btn" title="Play">${icons.play}</button>
        <button class="rec-action-btn rename-btn" title="Rename">${icons.rename}</button>
        <button class="rec-action-btn download-btn" title="Download">${icons.download}</button>
        <button class="rec-action-btn delete-btn" title="Delete">${icons.delete}</button>
      </div>
    `;

    // Play
    item.querySelector('.play-btn').addEventListener('click', function() {
      playRecording(rec, this);
    });

    // Rename
    item.querySelector('.rename-btn').addEventListener('click', () => {
      const nameEl = item.querySelector('.rec-item-name');
      const input = document.createElement('input');
      input.type = 'text';
      input.value = rec.name;
      nameEl.innerHTML = '';
      nameEl.appendChild(input);
      input.focus();
      input.select();

      const finish = () => {
        const newName = input.value.trim() || rec.name;
        renameRecording(rec.id, newName);
        nameEl.textContent = newName;
      };
      input.addEventListener('blur', finish);
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
    });

    // Download
    item.querySelector('.download-btn').addEventListener('click', () => downloadRecording(rec));

    // Delete
    item.querySelector('.delete-btn').addEventListener('click', () => {
      if (confirm(`Delete "${rec.name}"?`)) deleteRecording(rec.id);
    });

    recordingsList.appendChild(item);
  });
}

function escHtml(s) {
  const d = document.createElement('div');
  d.textContent = s;
  return d.innerHTML;
}

// ========== INIT ==========
function init() {
  renderPiano();
  setupPointerEvents();
  setupKeyboard();
  setupControls();
  renderRecordings();
}

init();
