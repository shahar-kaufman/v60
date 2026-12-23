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
export function sheet({ title, body = '', extra = '', grid = [], buttons: below }) {
  const buttons = [...grid, ...below], btn = (b, i) => html`<button class="btn ${b.style || ''}" data-i="${i}" ${careful && b.style === 'quiet' ? html`autofocus` : ''}>${b.label}</button>`;
  // With a destructive button on the sheet, the keyboard starts on the harmless one.
  const careful = buttons.some((b) => b.style === 'danger');
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = 'sheet';
    d.innerHTML = html`<h2>${title}</h2>${body && html`<p ${buttons.some((b) => b.run) && html`role="status"`}>${body}</p>`}<div class="stack">${extra}${grid.length ? html`<div class="wishes">${grid.map(btn)}</div>` : ''}${below.map((b, i) => btn(b, grid.length + i))}</div>`;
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

/** Slider that reacts to a tap anywhere on the track. In RTL the low end is on the right. Without a value the thumb waits, grey, at the low end. */
export function slider({ name, label, value, min, max, step = 1, lowText, highText, zone, describe }) {
  return html`<div class="slider" data-slider="${name}" data-min="${min}" data-max="${max}" data-step="${step}" data-value="${value ?? ''}">
    <div class="slider-head"><span id="l-${name}">${label}</span><output>${describe(value)}</output></div>
    <div class="track" role="slider" tabindex="0" aria-labelledby="l-${name}" aria-valuemin="${min}" aria-valuemax="${max}" ${value != null ? html`aria-valuenow="${value}"` : ''} aria-valuetext="${describe(value)}">
      <div class="rail">${zone && html`<i class="zone" style="inset-inline-start:${pct(zone[0], min, max)}%;width:${pct(zone[1], min, max) - pct(zone[0], min, max)}%"></i>`}
      <i class="thumb" style="inset-inline-start:${value == null ? 0 : pct(value, min, max)}%"></i></div>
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
        el.dataset.value = ''; thumb.style.insetInlineStart = '0%'; track.removeAttribute('aria-valuenow');
        $('output', el).textContent = onChange(el.dataset.slider, null);
      }
      start = null;
    });
    track.addEventListener('keydown', (e) => {
      const cur = el.dataset.value === '' ? min - step : +el.dataset.value;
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

/**
 * Flavour profile on four axes: the target as an area, the last cup as a line. Levels 1..5; a cup may pass the outer ring a little.
 * `label` says the same in words.
 */
export function diamond({ axes, target, cup, label }) {
  const W = 284, H = 224, cx = W / 2, cy = H / 2, R = 74, OUT = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // top, right, bottom, left
  const at = (i, v) => [cx + OUT[i][0] * v * (R / 5), cy + OUT[i][1] * v * (R / 5)].map((n) => n.toFixed(1));
  const shape = (vals) => OUT.map((_, i) => at(i, vals[i]).join(',')).join(' '), of = (o) => axes.map(([k]) => o[k]);
  const spot = [[cx, 16], [W - 25, cy + 5], [cx, H - 7], [25, cy + 5]];
  return html`<svg class="profile" viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}">
    ${[1, 2, 3, 4, 5].map((n) => html`<polygon class="ring" points="${shape([n, n, n, n])}"/>`)}
    <polygon class="aim" points="${shape(of(target))}"/>
    ${cup && html`<polygon points="${shape(of(cup))}"/>${of(cup).map((v, i) => html`<circle class="${v === of(target)[i] ? 'ok' : ''}" cx="${at(i, v)[0]}" cy="${at(i, v)[1]}" r="5"/>`)}`}
    ${axes.map(([, name], i) => html`<text x="${spot[i][0]}" y="${spot[i][1]}">${name}</text>`)}
  </svg>`;
}

export const ICON = {
  gear: html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.34 5.10L10.48 2.42L13.52 2.42L13.66 5.10A7.1 7.1 0 0 1 15.71 5.95L17.70 4.15L19.85 6.30L18.05 8.29A7.1 7.1 0 0 1 18.90 10.34L21.58 10.48L21.58 13.52L18.90 13.66A7.1 7.1 0 0 1 18.05 15.71L19.85 17.70L17.70 19.85L15.71 18.05A7.1 7.1 0 0 1 13.66 18.90L13.52 21.58L10.48 21.58L10.34 18.90A7.1 7.1 0 0 1 8.29 18.05L6.30 19.85L4.15 17.70L5.95 15.71A7.1 7.1 0 0 1 5.10 13.66L2.42 13.52L2.42 10.48L5.10 10.34A7.1 7.1 0 0 1 5.95 8.29L4.15 6.30L6.30 4.15L8.29 5.95A7.1 7.1 0 0 1 10.34 5.10Z"/><circle cx="12" cy="12" r="3.1"/></svg>`,
  details: html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M5 12h14M5 17h14"/></svg>`,
  edit: html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 19.5l.9-4.1L16.2 4.6a1.6 1.6 0 0 1 2.3 0l.9.9a1.6 1.6 0 0 1 0 2.3L8.6 18.6zM14 6.8l3.2 3.2"/></svg>`,
  back: html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>`,
  cup: html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16l-6 10h-4L4 4Z"/><path d="M10 14v3h4v-3M7 20h10"/></svg>`,
  list: html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 7v5l3 2"/><circle cx="12" cy="12" r="8.5"/></svg>`,
};
