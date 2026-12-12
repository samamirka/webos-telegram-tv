export type Child = Node | string | number | null | undefined | false;

export interface ElProps {
  class?: string;
  text?: string;
  /** Trusted inline SVG / markup only. */
  html?: string;
  title?: string;
  role?: string;
  type?: string;
  value?: string;
  placeholder?: string;
  maxLength?: number;
  attrs?: Record<string, string | number | boolean | undefined>;
  dataset?: Record<string, string>;
  style?: Partial<CSSStyleDeclaration>;
  on?: Partial<Record<keyof HTMLElementEventMap, (event: Event) => void>>;
}

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: ElProps = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props.class) el.className = props.class;
  if (props.text !== undefined) el.textContent = props.text;
  if (props.html !== undefined) el.innerHTML = props.html;
  if (props.title) el.title = props.title;
  if (props.role) el.setAttribute('role', props.role);
  if (props.type) el.setAttribute('type', props.type);
  if (props.value !== undefined) (el as HTMLInputElement).value = props.value;
  if (props.placeholder) (el as HTMLInputElement).placeholder = props.placeholder;
  if (props.maxLength) (el as HTMLInputElement).maxLength = props.maxLength;

  if (props.attrs) {
    for (const [key, value] of Object.entries(props.attrs)) {
      if (value === undefined || value === false) continue;
      el.setAttribute(key, value === true ? '' : String(value));
    }
  }
  if (props.dataset) {
    for (const [key, value] of Object.entries(props.dataset)) el.dataset[key] = value;
  }
  if (props.style) Object.assign(el.style, props.style);
  if (props.on) {
    for (const [name, handler] of Object.entries(props.on)) {
      if (handler) el.addEventListener(name, handler);
    }
  }

  append(el, ...children);
  return el;
}

export function append(parent: Node, ...children: Child[]): void {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    parent.appendChild(
      typeof child === 'string' || typeof child === 'number'
        ? document.createTextNode(String(child))
        : child,
    );
  }
}

export function clear(el: Element): void {
  while (el.firstChild) el.removeChild(el.firstChild);
}

/** Marks an element for spatial navigation and DOM focus. */
export function focusable<T extends HTMLElement>(el: T, autoFocus = false): T {
  el.dataset.focusable = 'true';
  el.tabIndex = 0;
  if (autoFocus) el.dataset.autofocus = 'true';
  return el;
}

export function button(
  label: string,
  opts: { class?: string; icon?: string; onClick?: () => void; autofocus?: boolean } = {},
): HTMLButtonElement {
  const el = h(
    'button',
    {
      class: ['btn', opts.class].filter(Boolean).join(' '),
      type: 'button',
      on: opts.onClick ? { click: () => opts.onClick!() } : undefined,
    },
    opts.icon ? h('span', { class: 'icon', html: opts.icon }) : null,
    label ? h('span', { class: 'btn-label', text: label }) : null,
  );
  return focusable(el, opts.autofocus);
}

export function iconButton(
  icon: string,
  label: string,
  onClick: () => void,
  extraClass = '',
): HTMLButtonElement {
  const el = h(
    'button',
    {
      class: `icon-btn ${extraClass}`.trim(),
      type: 'button',
      title: label,
      attrs: { 'aria-label': label },
      on: { click: onClick },
    },
    h('span', { class: 'icon', html: icon }),
  );
  return focusable(el);
}

export function spinner(label = ''): HTMLElement {
  return h(
    'div',
    { class: 'spinner-wrap' },
    h('div', { class: 'spinner' }),
    label ? h('div', { class: 'spinner-label', text: label }) : null,
  );
}

export function formatNumber(n: number): string {
  return n > 99 ? '99+' : String(n);
}
