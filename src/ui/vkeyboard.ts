import { clear, focusable, h } from '../core/dom';
import { icons } from './icons';
import type { App } from '../app';
import type { Overlay } from './types';

type LayoutName = 'ru' | 'en' | 'phone' | 'hex';

interface KeySpec {
  label: string;
  value?: string;
  action?: 'shift' | 'lang' | 'space' | 'back' | 'done' | 'send';
  wide?: boolean;
  primary?: boolean;
}

const LATIN: string[][] = [
  ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
  ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
  ['z', 'x', 'c', 'v', 'b', 'n', 'm'],
];

const CYRILLIC: string[][] = [
  ['й', 'ц', 'у', 'к', 'е', 'н', 'г', 'ш', 'щ', 'з', 'х'],
  ['ф', 'ы', 'в', 'а', 'п', 'р', 'о', 'л', 'д', 'ж', 'э'],
  ['я', 'ч', 'с', 'м', 'и', 'т', 'ь', 'б', 'ю', 'ё'],
];

const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];

function layoutRows(layout: LayoutName, shift: boolean): KeySpec[][] {
  if (layout === 'phone') {
    return [
      ['1', '2', '3', '4', '5'].map((v) => ({ label: v, value: v })),
      ['6', '7', '8', '9', '0'].map((v) => ({ label: v, value: v })),
      [
        { label: '+', value: '+', wide: true },
        { label: '⌫', action: 'back' },
        { label: 'Готово', action: 'done', primary: true },
      ],
    ];
  }

  if (layout === 'hex') {
    return [
      ['1', '2', '3', '4', '5', '6', '7', '8'].map((v) => ({ label: v, value: v })),
      ['9', '0', 'a', 'b', 'c', 'd', 'e', 'f'].map((v) => ({ label: v, value: v })),
      [
        { label: '⌫', action: 'back', wide: true },
        { label: 'Готово', action: 'done', primary: true },
      ],
    ];
  }

  const letters = layout === 'ru' ? CYRILLIC : LATIN;
  const rows: KeySpec[][] = [DIGITS.map((v) => ({ label: v, value: v }))];
  for (const row of letters) {
    rows.push(
      row.map((letter) => ({
        label: shift ? letter.toUpperCase() : letter,
        value: shift ? letter.toUpperCase() : letter,
      })),
    );
  }
  rows.push([
    { label: '⇧', action: 'shift', wide: true },
    { label: layout === 'ru' ? 'EN' : 'РУ', action: 'lang', wide: true },
    { label: 'Пробел', action: 'space', wide: true },
    { label: '.', value: '.' },
    { label: ',', value: ',' },
    { label: '!', value: '!' },
    { label: '?', value: '?' },
    { label: '⌫', action: 'back', wide: true },
  ]);
  return rows;
}

/**
 * Built-in TV keyboard. The webOS system IME still works for inputs that are
 * focused directly; this overlay is for comfortable D-pad typing.
 */
export class VirtualKeyboard implements Overlay {
  readonly el: HTMLElement;
  private readonly panel: HTMLElement;
  private readonly preview: HTMLElement;
  private target: HTMLInputElement | null = null;
  private layout: LayoutName = 'ru';
  private shift = false;
  private onDone: (() => void) | null = null;
  private onSend: (() => void) | null = null;
  private closed = false;

  constructor(private readonly app: App) {
    this.preview = h('div', { class: 'vkb-preview' });
    this.panel = h(
      'div',
      { class: 'vkb-panel', role: 'dialog' },
      h(
        'div',
        { class: 'vkb-head' },
        h('div', { class: 'vkb-title', text: 'Экранная клавиатура' }),
        this.preview,
        h(
          'button',
          {
            class: 'icon-btn vkb-close',
            type: 'button',
            title: 'Закрыть клавиатуру',
            on: { click: () => this.close() },
          },
          h('span', { class: 'icon', html: icons.close }),
        ),
      ),
      h('div', { class: 'vkb-keys' }),
    );
    focusable(this.panel.querySelector('.vkb-close') as HTMLElement);
    this.el = h('div', { class: 'overlay vkb-overlay' }, this.panel);
  }

  open(
    target: HTMLInputElement,
    options: {
      layout?: 'text' | 'phone' | 'hex';
      startLayout?: 'ru' | 'en';
      title?: string;
      onDone?: () => void;
      onSend?: () => void;
    } = {},
  ): void {
    this.target = target;
    this.onDone = options.onDone ?? null;
    this.onSend = options.onSend ?? null;
    if (options.layout === 'phone' || options.layout === 'hex') {
      this.layout = options.layout;
    } else {
      this.layout = options.startLayout ?? 'ru';
    }
    this.shift = false;

    const title = this.panel.querySelector('.vkb-title');
    if (title) title.textContent = options.title ?? 'Экранная клавиатура';
    target.blur();
    this.render();
    this.app.pushOverlay(this);
    this.app.focus.focusFirst();
  }

  private render(): void {
    const keys = this.panel.querySelector('.vkb-keys');
    if (!keys) return;
    clear(keys);
    this.updatePreview();

    let first = true;
    for (const row of layoutRows(this.layout, this.shift)) {
      const rowEl = h('div', { class: 'vkb-row' });
      for (const spec of row) {
        const label = spec.action === 'space' ? 'Пробел' : spec.label;
        const key = h(
          'button',
          {
            class: `vkey${spec.wide ? ' wide' : ''}${spec.primary ? ' primary' : ''}${spec.action === 'shift' && this.shift ? ' active' : ''}`,
            type: 'button',
            attrs: { 'aria-label': label },
            on: {
              click: (event) => {
                event.preventDefault();
                this.handleKey(spec);
              },
            },
          },
          spec.action === 'back' ? h('span', { class: 'icon', html: icons.back }) : label,
        );
        focusable(key, first);
        first = false;
        rowEl.appendChild(key);
      }
      keys.appendChild(rowEl);
    }

    if (this.layout === 'ru' || this.layout === 'en') {
      const bottom = h(
        'div',
        { class: 'vkb-row bottom' },
        this.bottomButton('Готово', () => this.done(), false),
        this.onSend ? this.bottomButton('Отправить', () => this.send(), true) : null,
      );
      keys.appendChild(bottom);
    }
  }

  private bottomButton(label: string, action: () => void, primary: boolean): HTMLButtonElement {
    const el = h(
      'button',
      {
        class: `vkey wide${primary ? ' primary' : ''}`,
        type: 'button',
        on: { click: action },
      },
      label,
    );
    return focusable(el);
  }

  private handleKey(spec: KeySpec): void {
    switch (spec.action) {
      case 'shift':
        this.shift = !this.shift;
        this.renderKeepFocus();
        return;
      case 'lang':
        this.layout = this.layout === 'ru' ? 'en' : 'ru';
        this.shift = false;
        this.renderKeepFocus();
        return;
      case 'space':
        this.insert(' ');
        return;
      case 'back':
        this.backspace();
        return;
      case 'done':
        this.done();
        return;
      case 'send':
        this.send();
        return;
      default:
        if (spec.value) this.insert(spec.value);
    }
  }

  private renderKeepFocus(): void {
    this.render();
    this.app.focus.focusFirst();
  }

  private insert(text: string): void {
    const target = this.target;
    if (!target) return;
    const start = target.selectionStart ?? target.value.length;
    const end = target.selectionEnd ?? start;
    target.value = `${target.value.slice(0, start)}${text}${target.value.slice(end)}`;
    const position = start + text.length;
    try {
      target.setSelectionRange(position, position);
    } catch {
      /* input type may not support selection */
    }
    target.dispatchEvent(new Event('input', { bubbles: true }));
    this.updatePreview();
  }

  private backspace(): void {
    const target = this.target;
    if (!target) return;
    const start = target.selectionStart ?? target.value.length;
    const end = target.selectionEnd ?? start;
    if (start !== end) {
      target.value = target.value.slice(0, start) + target.value.slice(end);
      target.setSelectionRange(start, start);
    } else if (start > 0) {
      target.value = target.value.slice(0, start - 1) + target.value.slice(start);
      target.setSelectionRange(start - 1, start - 1);
    }
    target.dispatchEvent(new Event('input', { bubbles: true }));
    this.updatePreview();
  }

  private updatePreview(): void {
    const value = this.target?.value ?? '';
    this.preview.textContent = value ? value.slice(-70) : 'Начните вводить текст…';
  }

  private done(): void {
    const callback = this.onDone;
    this.close();
    callback?.();
  }

  private send(): void {
    const callback = this.onSend;
    this.close();
    callback?.();
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.app.popOverlay(this);
    this.el.remove();
  }

  onBack(): void {
    this.close();
  }
}
