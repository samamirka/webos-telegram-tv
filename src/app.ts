import { Api, type TelegramClient } from 'telegram';
import { button, h, spinner } from './core/dom';
import { friendlyError } from './core/format';
import {
  directionOf,
  isBackKey,
  isBackspace,
  isEnter,
  isTextInput,
} from './core/keys';
import { FocusManager } from './core/spatial';
import {
  clearCredentials,
  clearSession,
  loadCredentials,
  loadSession,
  saveSession,
  type ApiCredentials,
} from './core/storage';
import { createTelegramClient, sessionString, withTimeout } from './tg/client';
import { MainScreen } from './ui/chats';
import { icons } from './ui/icons';
import { LoginScreen } from './ui/login';
import { Modal, confirmDialog } from './ui/modal';
import { SetupScreen } from './ui/setup';
import { Toaster, type ToastKind } from './ui/toast';
import type { Overlay, Screen } from './ui/types';
import { VirtualKeyboard } from './ui/vkeyboard';

const CONNECT_TIMEOUT = 25000;
const ME_TIMEOUT = 15000;

function errorCode(error: unknown): string {
  const anyErr = error as { errorMessage?: string; message?: string } | null;
  return anyErr?.errorMessage ?? anyErr?.message ?? '';
}

function isDeadSession(error: unknown): boolean {
  const code = errorCode(error).toUpperCase();
  return (
    code.includes('AUTH_KEY_UNREGISTERED') ||
    code.includes('AUTH_KEY_INVALID') ||
    code.includes('AUTH_KEY_PERM_EMPTY') ||
    code.includes('SESSION_REVOKED') ||
    code.includes('SESSION_EXPIRED') ||
    code.includes('USER_DEACTIVATED')
  );
}

/**
 * Inline "connecting" screen shown while the MTProto client handshakes.
 * It also doubles as the network-error screen with a retry action, so a TV
 * without internet never lands on a blank page.
 */
class ConnectingScreen implements Screen {
  readonly el: HTMLElement;

  constructor(
    private readonly app: App,
    state: { busy: boolean; title: string; text?: string },
    actions: Array<{ label: string; primary?: boolean; danger?: boolean; onClick: () => void }>,
  ) {
    this.el = h(
      'section',
      { class: 'screen connect-screen' },
      h(
        'div',
        { class: 'connect-card' },
        h('div', { class: 'brand-mark big', html: icons.plane }),
        h('h1', { class: 'connect-title', text: state.title }),
        state.busy ? spinner() : null,
        state.text ? h('div', { class: 'connect-text', text: state.text }) : null,
        h(
          'div',
          { class: 'connect-actions' },
          ...actions.map((action, index) =>
            button(action.label, {
              class: `${action.primary ? 'primary' : ''} ${action.danger ? 'danger' : ''}`.trim(),
              onClick: action.onClick,
              autofocus: index === 0,
            }),
          ),
        ),
        h('div', {
          class: 'connect-hint',
          text: 'Проверьте подключение телевизора к интернету и нажмите «Повторить».',
        }),
      ),
    );
  }

  onBack(): boolean {
    this.app.confirmExit();
    return true;
  }

  destroy(): void {
    /* no timers */
  }
}

export class App {
  readonly focus = new FocusManager();
  readonly toast: Toaster;

  private readonly root: HTMLElement;
  private screen: Screen | null = null;
  private readonly overlays: Overlay[] = [];
  private client: TelegramClient | null = null;
  private credentials: ApiCredentials | null = null;
  private runToken = 0;
  private readonly onKeyDownBound = (event: KeyboardEvent): void => this.onKeyDown(event);
  private readonly onPointerMoveBound = (event: PointerEvent): void => {
    const target = event.target as HTMLElement | null;
    const focusable = target?.closest<HTMLElement>('[data-focusable="true"]');
    if (focusable && this.focus.scope?.contains(focusable)) this.focus.focus(focusable);
  };
  private swipeStart: { x: number; y: number; target: EventTarget | null } | null = null;
  private wheelSwipe = 0;
  private wheelSwipeTimer = 0;
  private lastWheelSwipeAt = 0;
  private readonly onPointerDownBound = (event: PointerEvent): void => {
    if (event.pointerType !== 'touch' || !event.isPrimary || event.button !== 0) return;
    this.swipeStart = { x: event.clientX, y: event.clientY, target: event.target };
  };
  private readonly onPointerUpBound = (event: PointerEvent): void => {
    const start = this.swipeStart;
    this.swipeStart = null;
    if (!start || event.pointerType !== 'touch') return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) < 85 || Math.abs(dx) < Math.abs(dy) * 1.35) return;
    const target = start.target instanceof Element ? start.target : null;
    if (target?.closest('input, textarea, button, [contenteditable="true"], video')) return;
    this.dispatchSwipe(dx > 0 ? 'right' : 'left');
  };
  private readonly onWheelBound = (event: WheelEvent): void => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target?.closest('.chat-pane') || Math.abs(event.deltaX) < Math.abs(event.deltaY) * 1.25) return;
    if (Date.now() - this.lastWheelSwipeAt < 550) return;
    this.wheelSwipe += event.deltaX;
    window.clearTimeout(this.wheelSwipeTimer);
    this.wheelSwipeTimer = window.setTimeout(() => { this.wheelSwipe = 0; }, 180);
    if (Math.abs(this.wheelSwipe) < 70) return;
    const direction = this.wheelSwipe < 0 ? 'right' : 'left';
    this.wheelSwipe = 0;
    if (this.dispatchSwipe(direction)) {
      this.lastWheelSwipeAt = Date.now();
      event.preventDefault();
    }
  };

  constructor(root: HTMLElement) {
    this.root = root;
    this.root.classList.add('app-root');
    this.toast = new Toaster(this.root);
    window.addEventListener('keydown', this.onKeyDownBound, true);
    this.root.addEventListener('pointermove', this.onPointerMoveBound);
    this.root.addEventListener('pointerdown', this.onPointerDownBound);
    this.root.addEventListener('pointerup', this.onPointerUpBound);
    this.root.addEventListener('pointercancel', () => { this.swipeStart = null; });
    this.root.addEventListener('wheel', this.onWheelBound, { passive: false });
  }

  /** Boots the app: setup -> connect -> login/main. */
  async start(): Promise<void> {
    const credentials = loadCredentials();
    if (!credentials) {
      this.showSetup();
      return;
    }
    await this.begin(credentials);
  }

  // ---------------------------------------------------------------- screens

  private setScreen(screen: Screen): void {
    this.closeOverlays();
    if (this.screen) {
      this.screen.destroy();
      this.screen.el.remove();
    }
    this.screen = screen;
    this.root.appendChild(screen.el);
    this.focus.reset(screen.el);
    requestAnimationFrame(() => this.focus.focusFirst());
  }

  private disposeClient(): void {
    const client = this.client;
    this.client = null;
    if (!client) return;
    void client.disconnect().catch(() => undefined);
  }

  private async begin(credentials: ApiCredentials): Promise<void> {
    this.credentials = credentials;
    const token = ++this.runToken;
    this.showConnecting();

    const stored = loadSession();
    this.disposeClient();

    let client: TelegramClient;
    try {
      client = createTelegramClient(credentials.apiId, credentials.apiHash, stored);
    } catch {
      // A corrupt StringSession must not brick the app.
      clearSession();
      client = createTelegramClient(credentials.apiId, credentials.apiHash);
    }
    this.client = client;

    try {
      await withTimeout(client.connect(), CONNECT_TIMEOUT, 'Нет ответа от Telegram');
    } catch (error) {
      if (token !== this.runToken) return;
      this.showConnectError(error);
      return;
    }
    if (token !== this.runToken) return;

    if (stored) {
      try {
        const me = await withTimeout(client.getMe(), ME_TIMEOUT, 'Нет ответа от Telegram');
        if (token !== this.runToken) return;
        if (me) {
          this.showMain();
          return;
        }
        clearSession();
      } catch (error) {
        if (token !== this.runToken) return;
        if (isDeadSession(error)) {
          clearSession();
        } else {
          this.showConnectError(error);
          return;
        }
      }
    }

    if (token !== this.runToken) return;
    this.showLogin();
  }

  private showSetup(): void {
    this.setScreen(
      new SetupScreen(this, (apiId, apiHash) => {
        void this.begin({ apiId, apiHash });
      }),
    );
  }

  private showConnecting(): void {
    this.setScreen(
      new ConnectingScreen(
        this,
        { busy: true, title: 'Подключение к Telegram' },
        [
          {
            label: 'Отмена',
            onClick: () => {
              this.runToken++;
              this.disposeClient();
              this.showSetup();
            },
          },
        ],
      ),
    );
  }

  private showConnectError(error: unknown): void {
    this.setScreen(
      new ConnectingScreen(
        this,
        {
          busy: false,
          title: 'Не удалось подключиться',
          text: friendlyError(error),
        },
        [
          {
            label: 'Повторить',
            primary: true,
            onClick: () => {
              if (this.credentials) void this.begin(this.credentials);
            },
          },
          {
            label: 'Настройки API',
            onClick: () => {
              confirmDialog(
                this,
                'Сменить API ID и хеш?',
                'Сохранённая сессия будет удалена. После ввода новых данных потребуется войти заново.',
                'Сменить',
                () => {
                  this.runToken++;
                  this.disposeClient();
                  clearSession();
                  clearCredentials();
                  this.showSetup();
                },
                true,
              );
            },
          },
        ],
      ),
    );
  }

  private showLogin(): void {
    if (!this.client || !this.credentials) {
      this.showSetup();
      return;
    }
    const client = this.client;
    const credentials = this.credentials;
    this.setScreen(
      new LoginScreen(this, client, credentials.apiId, credentials.apiHash, () => {
        const session = sessionString(client);
        if (session) saveSession(session);
        this.showMain();
      }),
    );
  }

  private showMain(): void {
    if (!this.client) return;
    this.setScreen(new MainScreen(this, this.client));
  }

  /** Called by the account dialog in the main screen. */
  logout(): void {
    confirmDialog(
      this,
      'Выйти из аккаунта?',
      'Сессия будет завершена на этом телевизоре. Чтобы вернуться, понадобится снова войти в Telegram.',
      'Выйти',
      () => {
        void this.doLogout();
      },
      true,
    );
  }

  private async doLogout(): Promise<void> {
    this.runToken++;
    this.closeOverlays();
    const client = this.client;
    this.client = null;
    clearSession();

    if (client) {
      this.showConnecting();
      try {
        await withTimeout(client.invoke(new Api.auth.LogOut()), 8000, 'Telegram не ответил');
      } catch {
        /* still drop the local session */
      }
      try {
        await client.disconnect();
      } catch {
        /* ignore */
      }
    }

    const credentials = this.credentials;
    if (credentials) await this.begin(credentials);
    else this.showSetup();
  }

  confirmExit(): void {
    confirmDialog(
      this,
      'Выйти из приложения?',
      'Клиент Telegram будет закрыт. При следующем запуске вход сохранится.',
      'Выйти',
      () => {
        try {
          window.close();
        } catch {
          /* webOS exposes window.close() */
        }
      },
    );
  }

  // --------------------------------------------------------------- overlays

  pushOverlay(overlay: Overlay): void {
    this.overlays.push(overlay);
    this.root.appendChild(overlay.el);
    this.focus.push(overlay.el);
    requestAnimationFrame(() => this.focus.focusFirst());
  }

  popOverlay(overlay: Overlay): void {
    const index = this.overlays.indexOf(overlay);
    if (index < 0) return;
    const wasTop = index === this.overlays.length - 1;
    this.overlays.splice(index, 1);
    overlay.el.remove();
    if (wasTop) this.focus.pop();
    else this.focus.refresh();
  }

  private closeOverlays(): void {
    for (const overlay of this.overlays.splice(0).reverse()) overlay.el.remove();
  }

  openVirtualKeyboard(
    target: HTMLInputElement,
    options: {
      layout?: 'text' | 'phone' | 'hex';
      startLayout?: 'ru' | 'en';
      title?: string;
      onDone?: () => void;
      onSend?: () => void;
    } = {},
  ): void {
    new VirtualKeyboard(this).open(target, options);
  }

  // ------------------------------------------------------------------ input

  private onKeyDown(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.isComposing) return;

    const target = (event.target as HTMLElement | null) ?? null;
    const inText = isTextInput(target);
    const back = isBackKey(event) || (!inText && isBackspace(event));
    const overlay = this.overlays[this.overlays.length - 1] ?? null;

    if (event.repeat && (back || isEnter(event))) {
      event.preventDefault();
      return;
    }

    if (back) {
      event.preventDefault();
      event.stopPropagation();
      if (overlay) {
        overlay.onBack();
        return;
      }
      if (inText) {
        // First Back dismisses the system TV keyboard without leaving the chat.
        target?.blur();
        return;
      }
      this.screen?.onBack();
      return;
    }

    if (overlay) {
      if (overlay.onKey?.(event)) {
        event.preventDefault();
        return;
      }
      if (inText) {
        this.handleTextInputKey(event, target);
        return;
      }
      const dir = directionOf(event);
      if (dir) {
        event.preventDefault();
        this.focus.move(dir);
        return;
      }
      if (isEnter(event)) {
        event.preventDefault();
        this.focus.activate();
      }
      return;
    }

    if (inText) {
      this.handleTextInputKey(event, target);
      return;
    }

    const dir = directionOf(event);
    if (dir) {
      event.preventDefault();
      this.focus.move(dir);
      return;
    }
    if (isEnter(event)) {
      event.preventDefault();
      this.focus.activate();
    }
  }

  /**
   * Left/Right stay inside a text field (cursor movement), Up/Down move the
   * spatial focus, Enter is left to the field's own handler (send/submit).
   */
  private handleTextInputKey(event: KeyboardEvent, target: HTMLElement | null): void {
    const dir = directionOf(event);
    if (dir === 'up' || dir === 'down') {
      event.preventDefault();
      target?.blur();
      this.focus.move(dir);
      return;
    }
    if (dir === 'left' || dir === 'right') return;
    if (isEnter(event)) return;
  }

  private dispatchSwipe(direction: 'left' | 'right'): boolean {
    const overlay = this.overlays[this.overlays.length - 1];
    if (overlay) {
      if (direction !== 'right') return false;
      overlay.onBack();
      return true;
    }
    return this.screen?.onSwipe?.(direction) ?? false;
  }

  showToast(message: string, kind: ToastKind = 'info'): void {
    this.toast.show(message, kind);
  }

  /** Kept for future use by sub-screens (e.g. an "about" dialog). */
  showAbout(): void {
    new Modal(this, {
      title: 'Telegram TV для webOS',
      text: 'Автономный клиент Telegram, работающий напрямую по MTProto. Версия 1.0.4.',
      buttons: [{ label: 'Закрыть', primary: true }],
      dismissible: true,
    }).open();
  }
}
