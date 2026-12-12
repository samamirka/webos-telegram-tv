import { button, clear, focusable, h } from '../core/dom';
import { icons } from './icons';
import type { App } from '../app';
import type { Overlay } from './types';
import { AuthCancelled } from '../tg/auth';

export interface ModalButton {
  label: string;
  primary?: boolean;
  danger?: boolean;
  /** Do not auto-close before onClick (useful for validation). */
  keepOpen?: boolean;
  onClick?: () => void;
}

export interface ModalOptions {
  title: string;
  className?: string;
  text?: string;
  content?: Node;
  buttons?: ModalButton[];
  dismissible?: boolean;
  wide?: boolean;
  onClose?: () => void;
}

export class Modal implements Overlay {
  readonly el: HTMLElement;
  private closed = false;
  private readonly options: ModalOptions;

  constructor(
    private readonly app: App,
    options: ModalOptions,
  ) {
    this.options = options;
    const buttons = options.buttons ?? [{ label: 'Закрыть', primary: true }];

    const card = h(
      'div',
      { class: `modal-card${options.wide ? ' wide' : ''}${options.className ? ` ${options.className}` : ''}`, role: 'dialog' },
      h('div', { class: 'modal-title', text: options.title }),
      options.text ? h('div', { class: 'modal-text', text: options.text }) : null,
      options.content ?? null,
      h(
        'div',
        { class: 'modal-actions' },
        ...buttons.map((item) => {
          const btn = button(item.label, {
            class: `modal-btn${item.primary ? ' primary' : ''}${item.danger ? ' danger' : ''}`,
            onClick: () => {
              if (!item.keepOpen) this.close();
              item.onClick?.();
            },
          });
          return btn;
        }),
      ),
    );

    this.el = h('div', { class: 'overlay modal-overlay' }, card);
    this.el.addEventListener('click', (event) => {
      if (event.target === this.el && this.options.dismissible !== false) this.close();
    });
  }

  open(): this {
    this.app.pushOverlay(this);
    return this;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.app.popOverlay(this);
    this.el.remove();
    this.options.onClose?.();
  }

  onBack(): void {
    if (this.options.dismissible !== false) this.close();
  }
}

export function askPassword(app: App, hint: string, error = ''): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    let settled = false;
    let modal!: Modal;

    const input = h('input', {
      class: 'text-input modal-input',
      type: 'password',
      placeholder: 'Пароль',
      attrs: {
        'data-focusable': 'true',
        'data-autofocus': 'true',
        autocomplete: 'current-password',
        spellcheck: 'false',
        autocapitalize: 'off',
      },
    });
    focusable(input, true);

    const errorLine = h('div', {
      class: 'field-error',
      text: error,
      style: { display: error ? 'block' : 'none' },
    });

    const content = h(
      'div',
      { class: 'modal-form' },
      hint ? h('div', { class: 'modal-hint', text: hint }) : null,
      input,
      errorLine,
      h('div', {
        class: 'modal-hint subtle',
        text: 'Введите пароль с экранной клавиатуры телевизора и нажмите OK.',
      }),
    );

    const submit = (): void => {
      const value = input.value;
      if (!value) {
        errorLine.textContent = 'Введите пароль';
        errorLine.style.display = 'block';
        input.classList.remove('shake');
        void input.offsetWidth;
        input.classList.add('shake');
        return;
      }
      settled = true;
      resolve(value);
      modal.close();
    };

    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        submit();
      }
    });

    modal = new Modal(app, {
      title: 'Двухфакторная аутентификация',
      text: 'Аккаунт защищён облачным паролем Telegram.',
      content,
      dismissible: true,
      buttons: [
        { label: 'Войти', primary: true, keepOpen: true, onClick: submit },
        {
          label: 'Отмена',
          onClick: () => {
            settled = true;
            reject(new AuthCancelled());
          },
        },
      ],
      onClose: () => {
        if (!settled) {
          settled = true;
          reject(new AuthCancelled());
        }
      },
    });

    modal.open();
    setTimeout(() => input.focus(), 50);
  });
}

export function showInfoModal(app: App, title: string, text: string): void {
  new Modal(app, {
    title,
    text,
    buttons: [{ label: 'Понятно', primary: true }],
    dismissible: true,
  }).open();
}

export function confirmDialog(
  app: App,
  title: string,
  text: string,
  confirmLabel: string,
  onConfirm: () => void,
  danger = false,
): void {
  new Modal(app, {
    title,
    text,
    buttons: [
      { label: confirmLabel, primary: !danger, danger, onClick: onConfirm },
      { label: 'Отмена' },
    ],
    dismissible: true,
  }).open();
}

export function clearModalContainer(el: Element): void {
  clear(el);
  void icons;
}
