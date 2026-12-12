import QRCode from 'qrcode';
import { button, clear, focusable, h, spinner } from '../core/dom';
import { friendlyError } from '../core/format';
import { icons } from './icons';
import { askPassword as askPasswordModal, showInfoModal } from './modal';
import {
  AuthCancelled,
  finishPassword,
  loginWithQrCode,
  requestLoginCode,
  submitLoginCode,
  type PhoneAuthHandlers,
  type QrAuthHandlers,
} from '../tg/auth';
import type { TelegramClient } from 'telegram';
import type { App } from '../app';
import type { Screen } from './types';

export class LoginScreen implements Screen {
  readonly el: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly qrPlaceholder: HTMLElement;
  private readonly qrStatus: HTMLElement;
  private readonly qrTimer: HTMLElement;
  private readonly qrRetry: HTMLButtonElement;
  private readonly phoneInput: HTMLInputElement;
  private readonly codeInput: HTMLInputElement;
  private readonly phoneNumberStep: HTMLElement;
  private readonly phoneCodeStep: HTMLElement;
  private readonly codeHint: HTMLElement;
  private readonly errorLine: HTMLElement;
  private readonly phoneButton: HTMLButtonElement;
  private readonly codeButton: HTMLButtonElement;

  private phone = '';
  private phoneCodeHash = '';
  private qrExpires = 0;
  private timer = 0;
  private aborted = false;
  private finished = false;
  private busy = false;

  constructor(
    private readonly app: App,
    private readonly client: TelegramClient,
    private readonly apiId: number,
    private readonly apiHash: string,
    private readonly onSuccess: () => void,
  ) {
    this.canvas = h('canvas', {
      class: 'qr-canvas',
      attrs: { width: '420', height: '420', 'aria-label': 'QR-код для входа в Telegram' },
    });
    this.qrPlaceholder = h('div', { class: 'qr-placeholder' }, spinner('Получаем QR-код…'));
    this.qrStatus = h('div', { class: 'qr-status', text: 'Подключение к Telegram…' });
    this.qrTimer = h('div', { class: 'qr-timer' });
    this.qrRetry = button('Обновить QR-код', {
      class: 'ghost',
      icon: icons.refresh,
      onClick: () => this.startQr(),
    });
    focusable(this.qrRetry);
    this.qrRetry.style.display = 'none';

    this.phoneInput = h('input', {
      class: 'text-input',
      type: 'tel',
      placeholder: '+7 999 123-45-67',
      attrs: {
        'data-focusable': 'true',
        'data-autofocus': 'true',
        inputmode: 'tel',
        autocomplete: 'tel',
        spellcheck: 'false',
      },
    });
    focusable(this.phoneInput, true);

    const phoneKeyboard = h(
      'button',
      {
        class: 'icon-btn field-keyboard',
        type: 'button',
        title: 'Экранная клавиатура',
        on: {
          click: () =>
            this.app.openVirtualKeyboard(this.phoneInput, {
              layout: 'phone',
              title: 'Номер телефона',
            }),
        },
      },
      h('span', { class: 'icon', html: icons.keyboard }),
    );
    focusable(phoneKeyboard);

    this.codeInput = h('input', {
      class: 'text-input code-input',
      type: 'text',
      placeholder: '•••••',
      attrs: {
        'data-focusable': 'true',
        inputmode: 'numeric',
        autocomplete: 'one-time-code',
        spellcheck: 'false',
      },
    });
    focusable(this.codeInput);
    this.codeInput.maxLength = 8;

    const codeKeyboard = h(
      'button',
      {
        class: 'icon-btn field-keyboard',
        type: 'button',
        title: 'Экранная клавиатура',
        on: {
          click: () =>
            this.app.openVirtualKeyboard(this.codeInput, {
              layout: 'phone',
              title: 'Код подтверждения',
            }),
        },
      },
      h('span', { class: 'icon', html: icons.keyboard }),
    );
    focusable(codeKeyboard);

    this.phoneButton = button('Получить код', {
      class: 'primary',
      icon: icons.chevronRight,
      onClick: () => void this.sendCode(),
    });
    this.codeButton = button('Войти', {
      class: 'primary',
      icon: icons.check,
      onClick: () => void this.signIn(),
    });

    this.phoneNumberStep = h(
      'div',
      { class: 'phone-step' },
      h('div', { class: 'field-label', text: 'Номер телефона' }),
      h('div', { class: 'input-row' }, this.phoneInput, phoneKeyboard),
      h('div', {
        class: 'field-hint',
        text: 'Введите номер в международном формате, начиная с +.',
      }),
      h('div', { class: 'step-actions' }, this.phoneButton),
    );

    this.codeHint = h('div', { class: 'field-hint' });
    this.phoneCodeStep = h(
      'div',
      { class: 'phone-step hidden' },
      h('div', { class: 'field-label', text: 'Код из Telegram' }),
      h('div', { class: 'input-row' }, this.codeInput, codeKeyboard),
      this.codeHint,
      h(
        'div',
        { class: 'step-actions' },
        this.codeButton,
        button('Изменить номер', {
          class: 'ghost',
          onClick: () => this.backToNumber(),
        }),
        button('Отправить код снова', {
          class: 'ghost',
          onClick: () => void this.sendCode(true),
        }),
      ),
    );

    this.errorLine = h('div', { class: 'login-error', role: 'alert' });

    this.el = h(
      'section',
      { class: 'screen login-screen' },
      h(
        'div',
        { class: 'login-head' },
        h('span', { class: 'brand-mark', html: icons.plane }),
        h('div', {},
          h('div', { class: 'login-title', text: 'Вход в Telegram' }),
          h('div', { class: 'login-sub', text: 'Выберите удобный способ — QR-код или номер телефона' }),
        ),
      ),
      h(
        'div',
        { class: 'login-grid' },
        h(
          'div',
          { class: 'login-card qr-card' },
          h('div', { class: 'card-title', text: 'Быстрый вход по QR-коду' }),
          h(
            'div',
            { class: 'qr-frame' },
            this.canvas,
            this.qrPlaceholder,
          ),
          this.qrStatus,
          this.qrTimer,
          this.qrRetry,
          h(
            'div',
            { class: 'login-note' },
            h('div', { text: 'Telegram → Настройки → Устройства → Подключить устройство' }),
            h('div', { class: 'subtle', text: 'QR-код обновляется автоматически каждые 30 секунд.' }),
          ),
        ),
        h(
          'div',
          { class: 'login-card phone-card' },
          h('div', { class: 'card-title', text: 'Вход по номеру телефона' }),
          this.phoneNumberStep,
          this.phoneCodeStep,
          this.errorLine,
          h('div', { class: 'login-help' },
            h('div', { class: 'subtle', text: 'Если на аккаунте включена двухфакторная аутентификация, приложение попросит пароль.' }),
          ),
        ),
      ),
      h('div', {
        class: 'login-footer',
        text: 'Данные для входа сохраняются только на этом телевизоре.',
      }),
    );

    this.phoneInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        void this.sendCode();
      }
    });
    this.codeInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        void this.signIn();
      }
    });

    this.canvas.style.display = 'none';
    this.timer = window.setInterval(() => this.updateQrTimer(), 1000);
    void this.startQr();
  }

  private qrHandlers(): QrAuthHandlers {
    return {
      onQr: (url, expires) => {
        if (this.aborted) return;
        this.qrExpires = expires;
        this.qrPlaceholder.style.display = 'none';
        this.canvas.style.display = 'block';
        this.qrRetry.style.display = 'none';
        void QRCode.toCanvas(this.canvas, url, {
          width: 420,
          margin: 1,
          errorCorrectionLevel: 'M',
          color: { dark: '#07101d', light: '#ffffff' },
        }).catch(() => {
          this.qrStatus.textContent = 'Не удалось нарисовать QR-код';
        });
        this.updateQrTimer();
      },
      onStatus: (text) => {
        if (!this.aborted) this.qrStatus.textContent = text;
      },
      askPassword: (hint, error) => askPasswordModal(this.app, hint, error),
      isAborted: () => this.aborted,
    };
  }

  private async startQr(): Promise<void> {
    if (this.aborted || this.finished) return;
    this.qrRetry.style.display = 'none';
    this.qrPlaceholder.style.display = 'flex';
    this.canvas.style.display = 'none';
    this.qrStatus.textContent = 'Подключение к Telegram…';
    try {
      const user = await loginWithQrCode(
        this.client,
        this.apiId,
        this.apiHash,
        this.qrHandlers(),
      );
      void user;
      this.complete();
    } catch (error) {
      if (this.aborted || this.finished || error instanceof AuthCancelled) return;
      this.qrPlaceholder.style.display = 'none';
      this.qrStatus.textContent = friendlyError(error);
      this.qrTimer.textContent = '';
      this.qrRetry.style.display = 'inline-flex';
      this.app.focus.refresh();
    }
  }

  private async sendCode(resend = false): Promise<void> {
    if (this.busy || this.finished) return;
    const raw = this.phoneInput.value.trim();
    const digits = raw.replace(/\D/g, '');
    if (digits.length < 6) {
      this.showError('Введите номер телефона полностью');
      return;
    }
    this.phone = `${raw.startsWith('+') ? '+' : ''}${digits}`;
    this.busy = true;
    this.phoneButton.classList.add('busy');
    this.clearError();
    try {
      const result = await requestLoginCode(this.client, this.apiId, this.apiHash, this.phone);
      this.phoneCodeHash = result.phoneCodeHash;
      this.codeInput.value = '';
      this.phoneNumberStep.classList.add('hidden');
      this.phoneCodeStep.classList.remove('hidden');
      this.codeHint.textContent = result.viaApp
        ? `Код отправлен в приложение Telegram на номер ${this.phone}.`
        : `Код отправлен по SMS на номер ${this.phone}.`;
      if (resend) this.codeHint.textContent += ' Код отправлен повторно.';
      this.app.focus.focus(this.codeInput);
    } catch (error) {
      this.showError(friendlyError(error));
    } finally {
      this.busy = false;
      this.phoneButton.classList.remove('busy');
    }
  }

  private async signIn(): Promise<void> {
    if (this.busy || this.finished) return;
    const code = this.codeInput.value.trim();
    if (!code) {
      this.showError('Введите код из Telegram');
      return;
    }
    this.busy = true;
    this.codeButton.classList.add('busy');
    this.clearError();
    const handlers: PhoneAuthHandlers = {
      askPassword: (hint, error) => askPasswordModal(this.app, hint, error),
    };
    try {
      await submitLoginCode(
        this.client,
        this.apiId,
        this.apiHash,
        this.phone,
        this.phoneCodeHash,
        code,
        handlers,
      );
      this.complete();
    } catch (error) {
      if (error instanceof AuthCancelled) return;
      const message = friendlyError(error);
      this.showError(message);
      if (message.includes('устарел')) {
        this.backToNumber();
      }
    } finally {
      this.busy = false;
      this.codeButton.classList.remove('busy');
    }
  }

  /** Exposed for App.logout(): a quick 2FA-only path is not needed here. */
  async passwordLogin(hint = ''): Promise<void> {
    try {
      await finishPassword(this.client, this.apiId, this.apiHash, {
        askPassword: (passwordHint, error) => askPasswordModal(this.app, passwordHint || hint, error),
      });
      this.complete();
    } catch (error) {
      if (!(error instanceof AuthCancelled)) this.showError(friendlyError(error));
    }
  }

  private backToNumber(): void {
    this.phoneCodeStep.classList.add('hidden');
    this.phoneNumberStep.classList.remove('hidden');
    this.codeInput.value = '';
    this.clearError();
    this.app.focus.focus(this.phoneInput);
  }

  private updateQrTimer(): void {
    if (this.qrExpires <= 0) return;
    const remaining = Math.max(0, Math.ceil(this.qrExpires - Date.now() / 1000));
    this.qrTimer.textContent = remaining > 0 ? `QR-код обновится через ${remaining} с` : 'Обновляем QR-код…';
  }

  private showError(message: string): void {
    this.errorLine.textContent = message;
    this.errorLine.classList.add('visible');
  }

  private clearError(): void {
    this.errorLine.textContent = '';
    this.errorLine.classList.remove('visible');
  }

  private complete(): void {
    if (this.finished) return;
    this.finished = true;
    this.aborted = true;
    clearInterval(this.timer);
    this.timer = 0;
    this.onSuccess();
  }

  onBack(): boolean {
    if (!this.phoneCodeStep.classList.contains('hidden')) {
      this.backToNumber();
      return true;
    }
    this.app.confirmExit();
    return true;
  }

  destroy(): void {
    this.aborted = true;
    clearInterval(this.timer);
    this.timer = 0;
    clear(this.el);
    void showInfoModal;
  }
}
