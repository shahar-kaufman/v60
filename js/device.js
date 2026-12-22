// Sound, screen wake lock and clipboard.
let ctx = null;

/** Must be called from a tap: iOS only allows sound after a user gesture. */
export function unlockAudio() {
  // "playback" lets the cues sound even when the ring switch is on silent (iOS 16.4+).
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* not supported */ }
  try {
    ctx ??= new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state !== 'running') ctx.resume();
  } catch { ctx = null; }
}

export const audioReady = () => ctx?.state === 'running';

export function releaseAudio() {
  try { if (navigator.audioSession) navigator.audioSession.type = 'auto'; } catch { /* not supported */ }
  if (ctx?.state === 'running') ctx.suspend();
}

export function beep(kind = 'tick') {
  if (!ctx) return;
  if (ctx.state !== 'running') ctx.resume();
  const notes = { tick: [[660, 0, 0.09]], go: [[880, 0, 0.18], [1320, 0.2, 0.35]], end: [[1046, 0, 0.2], [784, 0.24, 0.2], [1046, 0.48, 0.4]] }[kind];
  for (const [freq, at, len] of notes) {
    const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.6, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g).connect(ctx.destination);
    o.start(t); o.stop(t + len + 0.02);
  }
}

// Before iOS 18.4 the lock is granted in installed apps but does not work.
const iosVersion = /(?:iPhone|iPad).* OS (\d+)_(\d+)/.exec(navigator.userAgent);
const lockWorks = !iosVersion || !navigator.standalone || +iosVersion[1] > 18 || (+iosVersion[1] === 18 && +iosVersion[2] >= 4);

let lock = null, wanted = false, onState = () => {};
async function acquire() {
  if (!wanted || lock || document.visibilityState !== 'visible') return;
  if (!navigator.wakeLock) { onState(false); return; }
  try {
    const l = await navigator.wakeLock.request('screen');
    if (!wanted) { l.release(); return; }
    lock = l;
    l.addEventListener('release', () => { if (lock === l) lock = null; });
    onState(lockWorks);
  } catch { onState(false); }
}
/** Keeps the screen on; iOS drops the lock when the app is hidden, so it is taken again on return. */
export function keepAwake(cb = () => {}) { wanted = true; onState = cb; acquire(); }
export function letSleep() { wanted = false; lock?.release(); lock = null; }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { acquire(); if (wanted) ctx?.resume(); } });

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall through */ }
  const a = document.createElement('textarea');
  a.value = text; a.style.cssText = 'position:fixed;top:0;opacity:0';
  // Nothing behind an open sheet can be selected.
  (document.querySelector('dialog[open]') || document.body).append(a); a.select(); a.setSelectionRange(0, text.length);
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { /* unsupported */ }
  a.remove();
  return ok;
}

/** What was copied last, or '' when it is empty or iOS did not allow reading it. Call it directly from a tap. */
export async function pasteText() {
  try { return await navigator.clipboard.readText(); } catch { return ''; }
}

export async function shareFile(name, text) {
  const file = new File([text], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
  }
  const url = URL.createObjectURL(file), a = document.createElement('a');
  a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return true;
}
