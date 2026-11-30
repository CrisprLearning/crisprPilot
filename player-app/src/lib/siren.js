// Alert siren, synthesised with the Web Audio API (no audio file to load or
// cache). Browsers may refuse audio until someone has interacted with the
// page; every failure here is swallowed so a TV never shows an audio error.

let ctx = null;
let active = null;   // { stop() }

function getContext() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!ctx) ctx = new AC();
  return ctx;
}

// Per severity: a wailing sweep (critical), a two-tone horn (warning), a soft
// repeating chime (info).
function build(ac, severity) {
  const master = ac.createGain();
  master.gain.value = 0;
  master.connect(ac.destination);
  const nodes = [];
  const t0 = ac.currentTime;

  const osc = ac.createOscillator();
  const lfo = ac.createOscillator();
  const lfoGain = ac.createGain();
  nodes.push(osc, lfo);

  if (severity === 'critical') {
    osc.type = 'sawtooth';
    osc.frequency.value = 900;
    lfo.type = 'triangle';
    lfo.frequency.value = 0.55;          // one up-down wail every ~1.8 s
    lfoGain.gain.value = 320;
    lfo.connect(lfoGain).connect(osc.frequency);
    const filter = ac.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 2400;
    osc.connect(filter).connect(master);
    master.gain.linearRampToValueAtTime(0.22, t0 + 0.3);
  } else if (severity === 'warning') {
    osc.type = 'square';
    osc.frequency.value = 620;
    lfo.type = 'square';
    lfo.frequency.value = 1;             // hi-lo, half a second each
    lfoGain.gain.value = 110;
    lfo.connect(lfoGain).connect(osc.frequency);
    const filter = ac.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1800;
    osc.connect(filter).connect(master);
    master.gain.linearRampToValueAtTime(0.14, t0 + 0.3);
  } else {
    osc.type = 'sine';
    osc.frequency.value = 784;           // G5 chime, pulsed by the LFO
    lfo.type = 'sine';
    lfo.frequency.value = 0.4;
    const pulse = ac.createGain();
    pulse.gain.value = 0;
    lfoGain.gain.value = 0.16;
    lfo.connect(lfoGain).connect(pulse.gain);
    osc.connect(pulse).connect(master);
    master.gain.linearRampToValueAtTime(1, t0 + 0.3);
  }
  osc.start();
  lfo.start();

  return {
    stop() {
      try {
        const t = ac.currentTime;
        master.gain.cancelScheduledValues(t);
        master.gain.setValueAtTime(master.gain.value, t);
        master.gain.linearRampToValueAtTime(0, t + 0.25);
        for (const n of nodes) n.stop(t + 0.3);
        setTimeout(() => { try { master.disconnect(); } catch { /* ignore */ } }, 500);
      } catch { /* ignore */ }
    },
  };
}

export function startSiren(severity) {
  stopSiren();
  try {
    const ac = getContext();
    if (!ac) return;
    if (ac.state === 'suspended') ac.resume().catch(() => {});
    active = build(ac, severity);
  } catch {
    active = null;
  }
}

export function stopSiren() {
  if (active) { active.stop(); active = null; }
}

// Called on any user interaction: lets a siren that the browser had blocked
// start as soon as it is allowed to.
export function unlockAudio() {
  try {
    if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
  } catch { /* ignore */ }
}

export function sirenState() {
  return { playing: Boolean(active), context: ctx ? ctx.state : 'none' };
}
