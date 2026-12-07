// Small, quiet notification sounds made with the Web Audio API (no audio
// files). Support plays a "whoosh" when a new conversation arrives and a mild
// "ting" when the customer writes in the conversation that is open.
//
// Browsers refuse to play audio until the person has interacted with the
// page. The context is created (or resumed) on the first click or key press;
// until then, and wherever Web Audio is missing, the sounds are skipped
// silently.

let ctx = null;
let unlockInstalled = false;

function audioContext() {
  if (ctx) return ctx;
  const Ctor = typeof window !== 'undefined' ? (window.AudioContext || window.webkitAudioContext) : null;
  if (!Ctor) return null;
  try {
    ctx = new Ctor();
  } catch {
    ctx = null;
  }
  return ctx;
}

function unlock() {
  const context = audioContext();
  if (context && context.state === 'suspended') context.resume().catch(() => {});
}

// Call once from a page that may play sounds: the first interaction unlocks audio.
export function prepareNotifySounds() {
  if (unlockInstalled || typeof document === 'undefined') return;
  unlockInstalled = true;
  const once = () => {
    unlock();
    document.removeEventListener('pointerdown', once, true);
    document.removeEventListener('keydown', once, true);
  };
  document.addEventListener('pointerdown', once, true);
  document.addEventListener('keydown', once, true);
}

// A ready context, or null when the browser has not allowed audio yet.
function ready() {
  const context = ctx;
  if (!context || context.state !== 'running') return null;
  return context;
}

// A soft rush of air: filtered noise swept upwards, about a third of a second.
export function playWhoosh() {
  try {
    const context = ready();
    if (!context) return;
    const now = context.currentTime;
    const duration = 0.38;
    const frames = Math.floor(context.sampleRate * duration);
    const buffer = context.createBuffer(1, frames, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frames; i += 1) data[i] = Math.random() * 2 - 1;

    const noise = context.createBufferSource();
    noise.buffer = buffer;
    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.2;
    filter.frequency.setValueAtTime(350, now);
    filter.frequency.exponentialRampToValueAtTime(2600, now + duration);
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.09, now + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    noise.connect(filter).connect(gain).connect(context.destination);
    noise.start(now);
    noise.stop(now + duration);
  } catch {
    // A sound is a nicety; never let it break the page.
  }
}

// A light bell: a short sine note with a faint overtone, fading out.
export function playTing() {
  try {
    const context = ready();
    if (!context) return;
    const now = context.currentTime;
    const duration = 0.45;
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.06, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    gain.connect(context.destination);

    [[1318.5, 1], [2637, 0.25]].forEach(([frequency, level]) => {
      const osc = context.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = frequency;
      const partial = context.createGain();
      partial.gain.value = level;
      osc.connect(partial).connect(gain);
      osc.start(now);
      osc.stop(now + duration);
    });
  } catch {
    // A sound is a nicety; never let it break the page.
  }
}
