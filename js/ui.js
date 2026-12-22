// Small view helpers: escaping templates, bottom sheets, toasts, sliders, steppers.
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const render = (v) => (v == null || v === false || v === true ? '' : v instanceof Safe ? v.s : Array.isArray(v) ? v.map(render).join('') : esc(v));

/** Tagged template. Every value is escaped unless it came from html`` itself. */
export const html = (parts, ...vals) => new Safe(parts.reduce((out, p, i) => out + p + (i < vals.length ? render(vals[i]) : ''), ''));
/** Isolates left-to-right pieces such as 3:00–3:30 inside Hebrew text. */
export const ltr = (s) => html`<bdi dir="${/[א-ת]/.test(s) ? 'rtl' : 'ltr'}">${s}</bdi>`;
/** Hebrew text with number ranges kept in reading order. */
export const text = (s) => String(s ?? '').split(/(\d[\d.:]*–\d[\d.:]*)/).map((p, i) => (i % 2 ? ltr(p) : p));

export const $ = (sel, root = document) => root.querySelector(sel);

export function toast(msg) {
  $('.toast')?.remove();
  const el = document.createElement('div');
  el.className = 'toast'; el.setAttribute('role', 'status');
  el.innerHTML = html`<span>${msg}</span>`;
  document.body.append(el);
  setTimeout(() => el.remove(), 3200);
}

// The second tap of a double tap must not press whatever just appeared under the finger.
// After a screen changes or a sheet opens, a clear shield takes taps on the spot of the last press for a
// moment. Tapping on keeps it there. Keyboard and VoiceOver do not go through it.
const SHIELD_MS = 500, TAP_GAP_MS = 350, SHIELD_SIZE = 110;
let press = null;
window.addEventListener('pointerdown', (e) => { press = { x: e.clientX, y: e.clientY, at: performance.now() }; }, true);
export function shield(parent = document.body) {
  if (!press || performance.now() - press.at > 1000) return;
  $(':scope > .shield', parent)?.remove();
  const el = document.createElement('div');
  el.className = 'shield'; el.setAttribute('aria-hidden', 'true');
  el.style.cssText = `left:${press.x - SHIELD_SIZE / 2}px;top:${press.y - SHIELD_SIZE / 2}px;width:${SHIELD_SIZE}px;height:${SHIELD_SIZE}px`;
  let timer, until = 0;
  const hold = (ms) => { until = Math.max(until, performance.now() + ms); clearTimeout(timer); timer = setTimeout(() => el.remove(), until - performance.now()); };
  el.addEventListener('pointerdown', () => hold(TAP_GAP_MS));
  hold(SHIELD_MS);
  parent.append(el);
}

/**
 * Bottom sheet with large buttons. Resolves to the chosen value, or undefined when dismissed.
 * A button with `run(dialog)` keeps the sheet open until it returns something. Messages to the user go in the body.
 */
export function sheet({ title, body = '', extra = '', buttons }) {
  // With a destructive button on the sheet, the keyboard starts on the harmless one.
  const careful = buttons.some((b) => b.style === 'danger');
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = 'sheet';
    d.innerHTML = html`<h2>${title}</h2>${body && html`<p ${buttons.some((b) => b.run) && html`role="status"`}>${body}</p>`}<div class="stack">${extra}${buttons.map((b, i) => html`<button class="btn ${b.style || ''}" data-i="${i}" ${careful && b.style === 'quiet' ? html`autofocus` : ''}>${b.label}</button>`)}</div>`;
    let result;
    d.addEventListener('click', async (e) => {
      const b = e.target.closest('button'), { run, value } = buttons[b?.dataset.i] || {};
      if (run) { result = await run(d); if (result !== undefined) d.close(); } else if (b) { result = value; d.close(); } else if (e.target === d) d.close();
    });
    d.addEventListener('close', () => { d.remove(); shield(); resolve(result); });
    document.body.append(d);
    d.showModal();
    shield(d);
  });
}

/** Slider that reacts to a tap anywhere on the track. In RTL the low end is on the right. */
export function slider({ name, label, value, min, max, step = 1, lowText, highText, zone, describe }) {
  return html`<div class="slider" data-slider="${name}" data-min="${min}" data-max="${max}" data-step="${step}" data-value="${value ?? ''}">
    <div class="slider-head"><span id="l-${name}">${label}</span><output>${describe(value)}</output></div>
    <div class="track" role="slider" tabindex="0" aria-labelledby="l-${name}" aria-valuemin="${min}" aria-valuemax="${max}" ${value != null ? html`aria-valuenow="${value}"` : ''} aria-valuetext="${describe(value)}">
      <div class="rail">${zone && html`<i class="zone" style="inset-inline-start:${pct(zone[0], min, max)}%;width:${pct(zone[1], min, max) - pct(zone[0], min, max)}%"></i>`}
      <i class="thumb" style="inset-inline-start:${value == null ? 50 : pct(value, min, max)}%"></i></div>
    </div>
    <div class="slider-ends"><span>${lowText}</span><span>${highText}</span></div>
  </div>`;
}
const pct = (v, min, max) => ((v - min) / (max - min)) * 100;

export function bindSliders(root, onChange) {
  for (const el of root.querySelectorAll('[data-slider]')) {
    const track = $('.track', el), thumb = $('.thumb', el);
    const min = +el.dataset.min, max = +el.dataset.max, step = +el.dataset.step;
    const apply = (v) => {
      v = Math.min(max, Math.max(min, Math.round(v / step) * step));
      if (String(v) === el.dataset.value) return;
      el.dataset.value = v;
      thumb.style.insetInlineStart = `${pct(v, min, max)}%`;
      const d = onChange(el.dataset.slider, v);
      $('output', el).textContent = d;
      track.setAttribute('aria-valuenow', v); track.setAttribute('aria-valuetext', d);
    };
    const fromEvent = (e) => { const r = track.getBoundingClientRect(), pad = 22; return min + ((r.right - pad - e.clientX) / (r.width - 2 * pad)) * (max - min); };
    let start = null, moved = false;
    track.addEventListener('pointerdown', (e) => { start = { x: e.clientX, v: el.dataset.value }; moved = false; track.setPointerCapture(e.pointerId); });
    track.addEventListener('pointermove', (e) => { if (start && (moved ||= Math.abs(e.clientX - start.x) > 6)) apply(fromEvent(e)); });
    track.addEventListener('pointerup', (e) => { if (start) apply(fromEvent(e)); start = null; });
    // The finger turned out to be scrolling the page: put the value back.
    track.addEventListener('pointercancel', () => { 
      if (start && moved && start.v !== '') apply(+start.v);
      else if (start && moved) {
        el.dataset.value = ''; thumb.style.insetInlineStart = '50%'; track.removeAttribute('aria-valuenow');
        $('output', el).textContent = onChange(el.dataset.slider, null);
      }
      start = null;
    });
    track.addEventListener('keydown', (e) => {
      const cur = el.dataset.value === '' ? (min + max) / 2 : +el.dataset.value;
      const d = { ArrowLeft: step, ArrowUp: step, ArrowRight: -step, ArrowDown: -step }[e.key];
      if (d) { e.preventDefault(); apply(cur + d); }
    });
  }
}

/** Large minus / value / plus control. The buttons carry data-act="step". */
export function stepper({ name, label, value, hint, typed = false }) {
  return html`<div class="stepper" data-stepper="${name}">
    <div class="stepper-label"><span>${label}</span>${hint && html`<small>${text(hint)}</small>`}</div>
    <div class="stepper-ctl">
      <button data-act="step" data-name="${name}" data-dir="1" aria-label="${label}: להוסיף">+</button>
      ${typed ? html`<button class="val" data-act="type" data-name="${name}" aria-label="${label}: ${value}, להקלדה">${ltr(value)}</button>` : html`<span class="val">${ltr(value)}</span>`}
      <button data-act="step" data-name="${name}" data-dir="-1" aria-label="${label}: להפחית">−</button>
    </div></div>`;
}

export const ICON = {
  gear: html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z"/><path d="m19.4 13.5 1.6 1.2-1.9 3.3-1.9-.7a7.6 7.6 0 0 1-2 1.2l-.3 2h-3.8l-.3-2a7.6 7.6 0 0 1-2-1.2l-1.9.7L5 14.7l1.6-1.2a7.7 7.7 0 0 1 0-3L5 9.3 6.9 6l1.9.7a7.6 7.6 0 0 1 2-1.2l.3-2h3.8l.3 2a7.6 7.6 0 0 1 2 1.2l1.9-.7L21 9.3l-1.6 1.2a7.7 7.7 0 0 1 0 3Z"/></svg>`,
  back: html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>`,
  cup: html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16l-6 10h-4L4 4Z"/><path d="M10 14v3h4v-3M7 20h10"/></svg>`,
  list: html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 7v5l3 2"/><circle cx="12" cy="12" r="8.5"/></svg>`,
};
