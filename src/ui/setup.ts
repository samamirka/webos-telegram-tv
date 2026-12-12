import { button, focusable, h } from '../core/dom';
import { icons } from './icons';
import { confirmDialog } from './modal';
import {
  clearSession,
  loadCredentials,
  loadSession,
  saveCredentials,
  validateCredentials,
} from '../core/storage';
import type { App } from '../app';
import type { Screen } from './types';

export class SetupScreen implements Screen {
  readonly el: HTMLElement;
  private readonly apiIdInput: HTMLInputElement;
  private readonly apiHashInput: HTMLInputElement;
  private readonly errorLine: HTMLElement;

  constructor(
    private readonly app: App,
    private readonly onReady: (apiId: number, apiHash: string) => void,
  ) {
    const existing = loadCredentials();

    this.apiIdInput = h('input', {
      class: 'text-input',
      type: 'text',
      placeholder: 'например, 12345678',
      value: existing ? String(existing.apiId) : '',
      attrs: {
        'data-focusable': 'true',
        'data-autofocus': 'true',
        inputmode: 'numeric',
        autocomplete: 'off',
        spellcheck: 'false',
      },
    });
    focusable(this.apiIdInput, true);
    this.apiIdInput.maxLength = 12;

    this.apiHashInput = h('input', {
      class: 'text-input mono',
      type: 'text',
      placeholder: '32 символа: a1b2c3…',
      value: existing?.apiHash ?? '',
      attrs: {
        'data-focusable': 'true',
        autocomplete: 'off',
        spellcheck: 'false',
        autocapitalize: 'off',
      },
    });
    focusable(this.apiHashInput);
    this.apiHashInput.maxLength = 32;

    this.errorLine = h('div', { class: 'setup-error', role: 'alert' });

    const idField = this.field(
      'API ID',
      this.apiIdInput,
      'Число из раздела «API development tools» на my.telegram.org.',
      'phone',
    );
    const hashField = this.field(
      'API Hash',
      this.apiHashInput,
      '32 символа. Удобнее всего ввести с системной клавиатуры ТВ.',
      'hex',
    );

    const submit = (): void => {
      const apiId = this.apiIdInput.value.trim();
      const apiHash = this.apiHashInput.value.trim();
      const error = validateCredentials(apiId, apiHash);
      if (error) {
        this.errorLine.textContent = error;
        return;
      }
      saveCredentials({ apiId: Number(apiId), apiHash: apiHash.toLowerCase() });
      this.onReady(Number(apiId), apiHash.toLowerCase());
    };

    this.apiIdInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        this.apiHashInput.focus();
      }
    });
    this.apiHashInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        submit();
      }
    });

    const actions = h(
      'div',
      { class: 'setup-actions' },
      button('Продолжить', {
        class: 'primary big',
        icon: icons.chevronRight,
        onClick: submit,
      }),
      loadSession()
        ? button('Сбросить сохранённую сессию', {
            class: 'ghost',
            onClick: () => {
              confirmDialog(
                this.app,
                'Удалить сохранённую сессию?',
                'Придётся заново войти по QR-коду или номеру телефона. API ID и хеш останутся.',
                'Удалить',
                () => {
                  clearSession();
                  this.app.showToast('Сессия удалена', 'success');
                },
                true,
              );
            },
          })
        : null,
    );

    this.el = h(
      'section',
      { class: 'screen setup-screen' },
      h(
        'div',
        { class: 'setup-wrap' },
        h(
          'div',
          { class: 'setup-brand' },
          h('span', { class: 'brand-mark', html: icons.plane }),
          h('span', { text: 'Telegram TV' }),
        ),
        h('h1', { class: 'setup-title', text: 'Подключение к Telegram' }),
        h('p', {
          class: 'setup-lead',
          text: 'Приложение работает напрямую с Telegram по MTProto. Данные аккаунта не проходят через сторонние серверы.',
        }),
        h('div', { class: 'setup-grid' }, idField, hashField),
        this.errorLine,
        actions,
        h(
          'div',
          { class: 'setup-help' },
          h('div', {
            text: '1. Откройте my.telegram.org и войдите в аккаунт.',
          }),
          h('div', {
            text: '2. Перейдите в «API development tools» и создайте приложение.',
          }),
          h('div', {
            text: '3. Скопируйте api_id и api_hash (или впишите их в src/config.ts до сборки).',
          }),
        ),
      ),
    );
  }

  private field(
    label: string,
    input: HTMLInputElement,
    hint: string,
    layout: 'phone' | 'hex',
  ): HTMLElement {
    const keyboardBtn = h(
      'button',
      {
        class: 'icon-btn field-keyboard',
        type: 'button',
        title: 'Экранная клавиатура',
        on: {
          click: () =>
            this.app.openVirtualKeyboard(input, {
              layout,
              title: label,
            }),
        },
      },
      h('span', { class: 'icon', html: icons.keyboard }),
    );
    focusable(keyboardBtn);

    return h(
      'label',
      { class: 'field' },
      h('span', { class: 'field-label', text: label }),
      h('div', { class: 'input-row' }, input, keyboardBtn),
      h('span', { class: 'field-hint', text: hint }),
    );
  }

  onBack(): boolean {
    this.app.confirmExit();
    return true;
  }

  destroy(): void {
    /* nothing to clean up */
  }
}
