// Tiny DOM helpers for the Designer. No framework: build nodes, replace panels.

export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'style') el.style.cssText = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked' || k === 'selected' || k === 'disabled') el[k] = !!v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, kids);
  return el;
}

function append(el, kids) {
  for (const kid of kids) {
    if (kid === null || kid === undefined || kid === false) continue;
    if (Array.isArray(kid)) append(el, kid);
    else el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
}

/** A button that needs a second click within 3 s to fire. No native confirm() dialogs. */
export function confirmButton(label, onConfirm, { cls = 'danger', confirmLabel = 'Click again to confirm' } = {}) {
  let armed = null;
  const btn = h('button', {
    type: 'button', class: cls,
    onclick: () => {
      if (armed) {
        clearTimeout(armed);
        armed = null;
        btn.textContent = label;
        onConfirm();
        return;
      }
      btn.textContent = confirmLabel;
      btn.classList.add('armed');
      armed = setTimeout(() => { armed = null; btn.textContent = label; btn.classList.remove('armed'); }, 3000);
    },
  }, label);
  return btn;
}

let toastBox = null;
export function toast(message, kind = 'info', ms = 2600) {
  if (!toastBox) {
    toastBox = h('div', { class: 'toasts', 'aria-live': 'polite' });
    document.body.append(toastBox);
  }
  const t = h('div', { class: `toast ${kind}` }, message);
  toastBox.append(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, ms);
}

export function debounce(fn, ms) {
  let t = null;
  const d = (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  d.flush = (...args) => { clearTimeout(t); fn(...args); };
  return d;
}

export const isTyping = (el = document.activeElement) => !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
