import { Api, type TelegramClient } from 'telegram';
import { NewMessage, type NewMessageEvent } from 'telegram/events';
import { MESSAGE_LIMIT } from '../config';
import { applyPreferences, loadPreferences, savePreferences, type AppPreferences, type FontScale } from '../core/preferences';
import { button, clear, focusable, h, spinner } from '../core/dom';
import {
  avatarColor,
  formatBytes,
  formatDay,
  formatDialogTime,
  formatDuration,
  formatTime,
  friendlyError,
  initials,
  renderRichText,
} from '../core/format';
import { loadDialogs, loadForumTopics, loadMessages, loadMessagesBefore, markDialogRead, sendReaction, sendText, filterDialogs } from '../tg/data';
import { invalidateOwnProfileAvatar, loadAvatar, loadMessageThumb, loadOwnProfileAvatar } from '../tg/media';
import {
  dialogSubtitle,
  entityTitle,
  mediaLabel,
  messagePreview,
  peerKeyFromPeer,
  toTvMessage,
  type TvForumTopic,
  type TvDialog,
  type TvMessage,
} from '../tg/types';
import { icons } from './icons';
import { Modal, showInfoModal } from './modal';
import { PhotoViewer, VideoPlayer } from './player';
import type { App } from '../app';
import type { Screen } from './types';

const QUICK_REPLIES = [
  'Здравствуйте!',
  'Спасибо!',
  'Хорошо, договорились.',
  'Не могу сейчас говорить, напишу позже.',
  'Отправлю, как только смогу.',
  'Смотрю телевизор, отвечу чуть позже.',
];

function messageSubtitle(message: TvMessage): string {
  const parts: string[] = [];
  if (message.text) parts.push(message.text);
  if (message.media) parts.push(mediaLabel(message.media));
  return parts.join(' · ');
}

export class MainScreen implements Screen {
  readonly el: HTMLElement;

  private readonly client: TelegramClient;
  private readonly app: App;

  private readonly list: HTMLElement;
  private readonly searchInput: HTMLInputElement;
  private readonly accountChip: HTMLButtonElement;
  private readonly accountLabel: HTMLElement;
  private readonly quickDock: HTMLElement;
  private readonly chatPane: HTMLElement;
  private chatTitleEl: HTMLElement | null = null;
  private composerEl: HTMLElement | null = null;
  private readonly newMessageEvent = new NewMessage({});

  private dialogs: TvDialog[] = [];
  private rows = new Map<string, HTMLElement>();
  private query = '';
  private current: TvDialog | null = null;
  private currentTopic: TvForumTopic | null = null;
  private forumTopics: TvForumTopic[] = [];
  private messages: TvMessage[] = [];
  private feed: HTMLElement | null = null;
  private composerInput: HTMLInputElement | null = null;
  private replyBanner: HTMLElement | null = null;
  private replyingTo: TvMessage | null = null;
  private replyPreviewCache = new Map<string, Promise<{ sender: string; text: string } | null>>();
  private closeChatBtn: HTMLElement | null = null;
  private lastDay = '';
  private loadingMessages = false;
  private hasMore = false;
  private loadingOlder = false;
  private sending = false;
  private openToken = 0;
  private dialogsToken = 0;
  private me: Api.User | null = null;
  private initialFocusDone = false;
  private lastDialogKey: string | null = null;
  private preferences: AppPreferences = loadPreferences();

  constructor(app: App, client: TelegramClient) {
    this.app = app;
    this.client = client;
    applyPreferences(this.preferences);

    this.accountLabel = h('span', { class: 'account-name', text: 'Аккаунт' });
    this.accountChip = focusable(
      h(
        'button',
        {
          class: 'account-chip',
          type: 'button',
          title: 'Мой аккаунт',
          on: { click: () => void this.openAccount() },
        },
        h('span', { class: 'icon account-icon', html: icons.user }),
        this.accountLabel,
      ),
    );

    this.searchInput = h('input', {
      class: 'text-input search-input',
      type: 'text',
      placeholder: 'Поиск по чатам…',
      attrs: {
        'data-focusable': 'true',
        autocomplete: 'off',
        spellcheck: 'false',
        inputmode: 'search',
      },
    });
    focusable(this.searchInput);

    const searchKeyboard = h(
      'button',
      {
        class: 'icon-btn search-keyboard',
        type: 'button',
        title: 'Экранная клавиатура',
        on: {
          click: () =>
            this.app.openVirtualKeyboard(this.searchInput, {
              layout: 'text',
              title: 'Поиск по чатам',
            }),
        },
      },
      h('span', { class: 'icon', html: icons.keyboard }),
    );
    focusable(searchKeyboard);

    const settingsButton = focusable(
      h(
        'button',
        {
          class: 'icon-btn settings-open',
          type: 'button',
          title: 'Настройки',
          attrs: { 'aria-label': 'Настройки' },
          on: { click: () => this.openSettings() },
        },
        h('span', { class: 'settings-gear', text: '⚙' }),
      ),
    );

    this.searchInput.addEventListener('input', () => {
      this.query = this.searchInput.value;
      this.renderList();
    });
    this.searchInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        this.focusFirstDialog();
      }
    });

    this.list = h('div', { class: 'dialog-list', attrs: { role: 'list' } });
    this.quickDock = this.createQuickDock();

    const sidebar = h(
      'aside',
      { class: 'sidebar' },
      h(
        'div',
        { class: 'sidebar-head' },
        h(
          'div',
          { class: 'brand' },
          h('span', { class: 'brand-logo', html: icons.plane }),
          h(
            'div',
            { class: 'brand-text' },
            h('div', { class: 'brand-name', text: 'Telegram TV' }),
            h('div', { class: 'brand-sub', text: 'webOS' }),
          ),
          h(
            'span',
            { class: 'winter-brand-flakes', attrs: { 'aria-hidden': 'true' } },
            h('span', { class: 'brand-flake flake-one', text: '❄' }),
            h('span', { class: 'brand-flake flake-two', text: '❄' }),
            h('span', { class: 'brand-flake flake-three', text: '❄' }),
          ),
        ),
        h('div', { class: 'sidebar-account-actions' }, this.accountChip, settingsButton),
      ),
      h('div', { class: 'search-row' }, this.searchInput, searchKeyboard),
      this.list,
    );

    this.chatPane = h('main', { class: 'chat-pane' });
    this.el = h('section', { class: `screen main-screen${this.preferences.quickBar ? ' has-quick-dock' : ''}` }, sidebar, this.chatPane, this.quickDock);
    this.quickDock.hidden = !this.preferences.quickBar;

    this.renderWelcome();
    this.renderListLoading();

    this.client.addEventHandler(this.onNewMessage, this.newMessageEvent);
    void this.reloadDialogs();
    void this.loadMe();
  }

  // -------------------------------------------------------------- lifecycle

  destroy(): void {
    this.openToken++;
    this.dialogsToken++;
    try {
      this.client.removeEventHandler(this.onNewMessage, this.newMessageEvent);
    } catch {
      /* the client may already be disconnected */
    }
    this.feed = null;
    this.composerInput = null;
    clear(this.el);
  }

  onBack(): boolean {
    if (this.current) {
      this.closeChat();
      return true;
    }
    this.app.confirmExit();
    return true;
  }

  onSwipe(direction: 'left' | 'right'): boolean {
    if (!this.current) return false;
    if (direction === 'right') {
      this.closeChat();
      return true;
    }
    return this.openAdjacentChat(1);
  }

  // ------------------------------------------------------------------ list

  private createQuickDock(): HTMLElement {
    const dock = h('nav', { class: 'quick-dock', attrs: { 'aria-label': 'Быстрый доступ' } });
    const appButton = focusable(h('button', {
      class: 'dock-item dock-app', type: 'button', title: 'Telegram TV — все чаты',
      attrs: { 'aria-label': 'Telegram TV — все чаты' },
      on: { click: () => this.showAllChats() },
    }, h('span', { class: 'icon', html: icons.plane })));
    dock.append(appButton);
    dock.append(focusable(h('button', {
      class: 'dock-item dock-profile', type: 'button', title: 'Профиль',
      attrs: { 'aria-label': 'Профиль' },
      on: { click: () => void this.openAccount() },
    }, h('span', { class: 'icon', html: icons.user }))));
    dock.append(focusable(h('button', {
      class: 'dock-item dock-settings', type: 'button', title: 'Настройки',
      attrs: { 'aria-label': 'Настройки' },
      on: { click: () => this.openSettings() },
    }, h('span', { class: 'settings-gear', text: '⚙' }))));
    return dock;
  }

  private showAllChats(): void {
    this.searchInput.value = '';
    this.query = '';
    if (this.current) {
      this.currentTopic = null;
      this.closeChat();
    }
    this.renderList();
    this.focusFirstDialog();
  }

  private renderListLoading(): void {
    clear(this.list);
    this.rows.clear();
    this.list.appendChild(spinner('Загружаем чаты…'));
  }

  private renderListError(message: string): void {
    clear(this.list);
    this.rows.clear();
    const retry = button('Повторить', {
      class: 'primary',
      icon: icons.refresh,
      onClick: () => void this.reloadDialogs(),
      autofocus: true,
    });
    this.list.appendChild(
      h(
        'div',
        { class: 'list-error' },
        h('span', { class: 'icon', html: icons.warning }),
        h('div', { class: 'list-error-text', text: message }),
        retry,
      ),
    );
  }

  private async reloadDialogs(): Promise<void> {
    const token = ++this.dialogsToken;
    if (!this.dialogs.length) this.renderListLoading();
    try {
      const dialogs = await loadDialogs(this.client);
      if (token !== this.dialogsToken) return;
      this.dialogs = dialogs;
      this.sortDialogs();
      if (this.current) {
        const fresh = this.dialogs.find((dialog) => dialog.key === this.current?.key);
        if (fresh) {
          this.current = fresh;
        } else {
          this.current = null;
          this.renderWelcome();
        }
      }
      this.renderList();
      this.focusFirstDialogOnce();
    } catch (error) {
      if (token !== this.dialogsToken) return;
      console.error('[Telegram TV] Dialog loading failed:', error);
      this.renderListError(friendlyError(error));
    }
  }

  private focusFirstDialogOnce(): void {
    if (this.initialFocusDone || this.current) return;
    if (this.app.focus.focused === this.searchInput) return;
    const first = this.rows.values().next().value as HTMLElement | undefined;
    if (!first) return;
    this.initialFocusDone = true;
    this.app.focus.focus(first);
  }

  private focusFirstDialog(): void {
    const first = this.rows.values().next().value as HTMLElement | undefined;
    if (first) this.app.focus.focus(first);
  }

  private sortDialogs(): void {
    this.dialogs.sort(
      (a, b) => Number(b.pinned) - Number(a.pinned) || b.date - a.date,
    );
  }

  private renderList(): void {
    const focused = this.app.focus.focused;
    const hadListFocus = !!focused && this.list.contains(focused);
    const focusedKey = focused?.dataset.dialogKey ?? null;

    clear(this.list);
    this.rows.clear();

    const filtered = filterDialogs(this.dialogs, 'all', this.query);
    if (!filtered.length) {
      const text =
        this.query.trim().length > 0
          ? 'Ничего не найдено. Измените запрос.'
          : 'В этой категории пока нет чатов.';
      this.list.appendChild(
        h(
          'div',
          { class: 'list-empty' },
          h('span', { class: 'icon', html: icons.search }),
          h('div', { text }),
        ),
      );
      return;
    }

    for (const dialog of filtered) {
      const row = this.createDialogRow(dialog);
      this.rows.set(dialog.key, row);
      this.list.appendChild(row);
    }

    if (hadListFocus) {
      const target =
        (focusedKey ? this.rows.get(focusedKey) : null) ??
        (this.rows.values().next().value as HTMLElement | undefined);
      if (target) this.app.focus.focus(target);
    }
  }

  private openAdjacentChat(step: -1 | 1): boolean {
    const keys = [...this.rows.keys()];
    const index = this.current ? keys.indexOf(this.current.key) : -1;
    const next = keys[index + step];
    const dialog = next ? this.dialogs.find((item) => item.key === next) : undefined;
    if (!dialog) return false;
    const row = this.rows.get(dialog.key);
    if (row) this.app.focus.focus(row);
    void this.openDialog(dialog);
    return true;
  }

  private createDialogRow(dialog: TvDialog): HTMLElement {
    const color = avatarColor(dialog.key);
    const avatar = h(
      'div',
      { class: `avatar c${color}` },
      dialog.isSaved
        ? h('span', { class: 'icon avatar-icon', html: icons.star })
        : h('span', { class: 'avatar-text', text: initials(dialog.title) }),
    );

    void loadAvatar(this.client, dialog).then((url) => {
      if (!url || !avatar.isConnected) return;
      const img = h('img', { class: 'avatar-img', attrs: { alt: '' } });
      img.onload = () => avatar.classList.add('has-img');
      img.src = url;
      avatar.appendChild(img);
    });

    const unread =
      dialog.unread > 0
        ? h('span', {
            class: 'unread',
            text: dialog.unread > 99 ? '99+' : String(dialog.unread),
          })
        : null;

    const row = focusable(
      h(
        'div',
        {
          class: `dialog-item${this.current?.key === dialog.key ? ' active' : ''}`,
          role: 'listitem',
          dataset: { dialogKey: dialog.key },
          attrs: { 'aria-label': dialog.title },
        },
        avatar,
        h(
          'div',
          { class: 'dialog-body' },
          h(
            'div',
            { class: 'dialog-top' },
            h(
              'span',
              { class: 'dialog-title' },
              dialog.pinned ? h('span', { class: 'pin icon', html: icons.star }) : null,
              h('span', { class: 'dialog-title-text', text: dialog.title }),
            ),
            h('span', { class: 'dialog-time', text: formatDialogTime(dialog.date) }),
          ),
          h(
            'div',
            { class: 'dialog-bottom' },
            h('span', { class: 'dialog-preview', text: dialog.preview }),
            unread,
          ),
        ),
      ),
    );

    row.addEventListener('click', () => {
      this.app.focus.focus(row);
      void this.openDialog(dialog);
    });

    return row;
  }

  private setActiveRow(key: string | null): void {
    for (const [dialogKey, row] of this.rows) {
      row.classList.toggle('active', dialogKey === key);
    }
  }

  private rowByKey(key: string): HTMLElement | undefined {
    return this.rows.get(key);
  }

  // ------------------------------------------------------------------ chat

  private renderWelcome(): void {
    clear(this.chatPane);
    this.feed = null;
    this.composerInput = null;
    this.closeChatBtn = null;
    this.chatTitleEl = null;
  }

  private renderChatShell(dialog: TvDialog): void {
    clear(this.chatPane);

    const color = avatarColor(dialog.key);
    const avatar = h(
      'div',
      { class: `avatar header-avatar c${color}` },
      dialog.isSaved
        ? h('span', { class: 'icon avatar-icon', html: icons.star })
        : h('span', { class: 'avatar-text', text: initials(dialog.title) }),
    );
    void loadAvatar(this.client, dialog).then((url) => {
      if (!url || !avatar.isConnected) return;
      const img = h('img', { class: 'avatar-img', attrs: { alt: '' } });
      img.onload = () => avatar.classList.add('has-img');
      img.src = url;
      avatar.appendChild(img);
    });

    this.closeChatBtn = focusable(
      h(
        'button',
        {
          class: 'icon-btn chat-close',
          type: 'button',
          title: 'К списку чатов',
          on: { click: () => this.closeChat() },
        },
        h('span', { class: 'icon', html: icons.back }),
      ),
    );

    const refreshBtn = focusable(
      h(
        'button',
        {
          class: 'icon-btn',
          type: 'button',
          title: 'Обновить переписку',
          on: { click: () => void this.refreshMessages(false) },
        },
        h('span', { class: 'icon', html: icons.refresh }),
      ),
    );

    this.chatTitleEl = h('div', { class: 'chat-title', text: dialog.title });
    const header = h(
      'header',
      { class: 'chat-header' },
      this.closeChatBtn,
      avatar,
      h(
        'div',
        { class: 'chat-head-info' },
        this.chatTitleEl,
        h('div', { class: 'chat-sub', text: dialogSubtitle(dialog) }),
      ),
      h('div', { class: 'chat-actions' }, refreshBtn),
    );

    this.feed = h('div', { class: 'message-feed', attrs: { role: 'log' } });

    const input = h('input', {
      class: 'text-input composer-input',
      type: 'text',
      placeholder: 'Написать сообщение…',
      attrs: {
        'data-focusable': 'true',
        autocomplete: 'off',
        spellcheck: 'false',
        enterkeyhint: 'send',
      },
    });
    focusable(input);
    this.composerInput = input;

    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        void this.sendCurrent();
      }
    });

    const keyboardBtn = focusable(
      h(
        'button',
        {
          class: 'icon-btn composer-keyboard',
          type: 'button',
          title: 'Экранная клавиатура',
          on: {
            click: () =>
              this.app.openVirtualKeyboard(input, {
                layout: 'text',
                title: 'Сообщение',
                onSend: () => void this.sendCurrent(),
              }),
          },
        },
        h('span', { class: 'icon', html: icons.keyboard }),
      ),
    );

    const templatesBtn = focusable(
      h(
        'button',
        {
          class: 'icon-btn',
          type: 'button',
          title: 'Быстрые ответы',
          on: { click: () => this.openQuickReplies() },
        },
        h('span', { class: 'icon', html: icons.dots }),
      ),
    );

    const sendBtn = focusable(
      h(
        'button',
        {
          class: 'btn primary composer-send',
          type: 'button',
          title: 'Отправить',
          on: { click: () => void this.sendCurrent() },
        },
        h('span', { class: 'icon', html: icons.send }),
        h('span', { class: 'btn-label', text: 'Отправить' }),
      ),
    );

    const composer = h(
      'footer',
      { class: 'composer' },
      keyboardBtn,
      h('div', { class: 'composer-field' }, input),
      templatesBtn,
      sendBtn,
    );
    this.composerEl = composer;
    composer.hidden = dialog.isForum;

    this.replyBanner = h('div', { class: 'reply-compose-bar', attrs: { hidden: true } });
    const cancelReply = button('×', {
      class: 'icon-btn reply-cancel',
      onClick: () => this.clearReplyTarget(),
    });
    cancelReply.title = 'Отменить ответ';
    cancelReply.addEventListener('click', (event) => event.stopPropagation());
    this.replyBanner.append(
      h('div', { class: 'reply-compose-copy' }),
      cancelReply,
    );

    this.chatPane.append(header, this.feed, this.replyBanner, composer);
  }

  private closeChat(): void {
    if (this.current && this.currentTopic) {
      this.currentTopic = null;
      this.messages = [];
      this.hasMore = false;
      this.loadingMessages = false;
      if (this.chatTitleEl) this.chatTitleEl.textContent = this.current.title;
      if (this.composerEl) this.composerEl.hidden = true;
      this.clearReplyTarget();
      this.renderForumTopics();
      this.focusFirstTopic();
      return;
    }
    const previous = this.lastDialogKey;
    this.current = null;
    this.currentTopic = null;
    this.replyingTo = null;
    this.forumTopics = [];
    this.openToken++;
    this.messages = [];
    this.hasMore = false;
    this.setActiveRow(null);
    this.renderWelcome();
    const row = previous ? this.rowByKey(previous) : undefined;
    if (row) this.app.focus.focus(row);
    else this.focusFirstDialog();
  }

  private async openDialog(dialog: TvDialog): Promise<void> {
    this.current = dialog;
    this.currentTopic = null;
    this.forumTopics = [];
    this.lastDialogKey = dialog.key;
    const token = ++this.openToken;
    this.messages = [];
    this.hasMore = false;
    this.loadingMessages = true;
    this.setActiveRow(dialog.key);

    dialog.unread = 0;
    const row = this.rowByKey(dialog.key);
    row?.querySelector('.unread')?.remove();
    void markDialogRead(this.client, dialog);

    this.renderChatShell(dialog);
    if (dialog.isForum) {
      this.loadingMessages = false;
      this.renderForumLoading();
      try {
        this.forumTopics = await loadForumTopics(this.client, dialog);
        if (token !== this.openToken || dialog !== this.current) return;
        this.renderForumTopics();
      } catch (error) {
        if (token !== this.openToken) return;
        this.renderMessages(friendlyError(error));
      }
      return;
    }
    this.renderMessages();
    await this.fetchMessages(dialog, token, true);
  }

  private renderForumLoading(): void {
    if (!this.feed) return;
    clear(this.feed);
    this.feed.appendChild(spinner('Загружаем темы…'));
  }

  private renderForumTopics(): void {
    const feed = this.feed;
    if (!feed) return;
    clear(feed);
    if (!this.forumTopics.length) {
      feed.appendChild(h('div', { class: 'feed-empty', text: 'В этой группе нет тем.' }));
      return;
    }
    const list = h('div', { class: 'forum-topic-list', attrs: { role: 'list' } });
    for (const topic of this.forumTopics) {
      const button = focusable(
        h(
          'button',
          {
            class: 'forum-topic-row',
            type: 'button',
            attrs: { 'aria-label': `${topic.title}${topic.closed ? ', закрыта' : ''}` },
            on: { click: () => void this.openTopic(topic) },
          },
          h('span', { class: 'forum-topic-icon', text: topic.id === 1 ? '#' : '▤' }),
          h('span', { class: 'forum-topic-title', text: topic.title }),
          topic.closed ? h('span', { class: 'forum-topic-state', text: 'Закрыта' }) : null,
          topic.unread
            ? h('span', { class: 'unread', text: topic.unread > 99 ? '99+' : String(topic.unread) })
            : null,
        ),
      );
      list.appendChild(button);
    }
    feed.appendChild(list);
  }

  private focusFirstTopic(): void {
    const first = this.feed?.querySelector<HTMLElement>('.forum-topic-row');
    if (first) this.app.focus.focus(first);
  }

  private async openTopic(topic: TvForumTopic): Promise<void> {
    const dialog = this.current;
    if (!dialog) return;
    this.currentTopic = topic;
    this.messages = [];
    this.hasMore = false;
    this.loadingMessages = true;
    if (this.chatTitleEl) this.chatTitleEl.textContent = `${dialog.title} · ${topic.title}`;
    if (this.composerEl) this.composerEl.hidden = topic.closed;
    const token = ++this.openToken;
    this.renderMessages();
    await this.fetchMessages(dialog, token, true);
  }

  private async refreshMessages(focusFeed: boolean): Promise<void> {
    const dialog = this.current;
    if (!dialog) return;
    const token = ++this.openToken;
    this.loadingMessages = true;
    this.messages = [];
    this.hasMore = false;
    this.renderMessages();
    await this.fetchMessages(dialog, token, focusFeed);
  }

  private async fetchMessages(
    dialog: TvDialog,
    token: number,
    focusFeed: boolean,
  ): Promise<void> {
    try {
      const messages = await loadMessages(this.client, dialog, MESSAGE_LIMIT, this.currentTopic?.id);
      if (token !== this.openToken) return;
      this.messages = messages;
      this.hasMore = messages.length >= MESSAGE_LIMIT;
      this.loadingMessages = false;
      this.renderMessages();
      if (focusFeed) this.focusLastMessage();
    } catch (error) {
      if (token !== this.openToken) return;
      this.loadingMessages = false;
      this.renderMessages(friendlyError(error));
    }
  }

  private renderMessages(errorText?: string): void {
    const feed = this.feed;
    if (!feed) return;
    clear(feed);
    this.lastDay = '';

    if (errorText) {
      const retry = button('Повторить', {
        class: 'primary',
        icon: icons.refresh,
        onClick: () => void this.refreshMessages(true),
        autofocus: true,
      });
      feed.appendChild(
        h(
          'div',
          { class: 'feed-error' },
          h('span', { class: 'icon', html: icons.warning }),
          h('div', { class: 'feed-error-text', text: errorText }),
          retry,
        ),
      );
      return;
    }

    if (this.loadingMessages) {
      feed.appendChild(spinner('Загружаем сообщения…'));
      return;
    }

    if (!this.messages.length) {
      feed.appendChild(
        h('div', {
          class: 'feed-empty',
          text: 'Сообщений пока нет. Напишите первым — пульт и клавиатура помогут.',
        }),
      );
      return;
    }

    if (this.hasMore) {
      feed.appendChild(
        focusable(
          h(
            'button',
            {
              class: 'btn ghost load-older',
              type: 'button',
              on: { click: () => void this.loadOlder() },
            },
            h('span', { class: 'icon', html: icons.download }),
            h('span', { class: 'btn-label', text: 'Показать более ранние' }),
          ),
        ),
      );
    }

    for (const message of this.messages) {
      this.appendMessageElement(message, false);
    }
    feed.scrollTop = feed.scrollHeight;
  }

  private createMessageElement(message: TvMessage): HTMLElement {
    const bubble = h('div', { class: 'bubble' });

    if ((this.current?.isGroup || this.current?.isChannel) && !message.out && message.senderName) {
      bubble.appendChild(h('div', { class: 'msg-sender', text: message.senderName }));
    }

    if (message.replyToId) {
      const quote = focusable(h('button', { class: 'reply-quote', type: 'button' }));
      this.renderReplyQuote(message, quote);
      quote.addEventListener('click', (event) => {
        event.stopPropagation();
        const target = this.feed?.querySelector<HTMLElement>(`.msg-row[data-msg-id="${message.replyToId}"]`);
        if (target) {
          this.app.focus.focus(target);
          target.scrollIntoView({ block: 'center' });
        }
      });
      bubble.appendChild(quote);
    }

    if (message.media) {
      bubble.appendChild(this.createMediaBlock(message));
    }

    if (message.text) {
      const text = h('div', { class: 'msg-text' });
      text.appendChild(renderRichText(message.text));
      bubble.appendChild(text);
    }

    bubble.appendChild(
      h(
        'div',
        { class: 'msg-meta' },
        h('span', { class: 'msg-time', text: formatTime(message.date) }),
        message.out ? h('span', { class: 'icon msg-check', html: icons.check }) : null,
      ),
    );

    if (message.reactions.length) {
      const reactions = h('div', { class: 'msg-reactions' });
      for (const reaction of message.reactions) {
        const chip = button(`${reaction.emoji} ${reaction.count}`, {
          class: `reaction-chip${reaction.chosen ? ' chosen' : ''}`,
          onClick: () => void this.toggleReaction(message, reaction.emoji, reaction.chosen),
        });
        chip.title = 'Изменить реакцию';
        chip.addEventListener('click', (event) => event.stopPropagation());
        reactions.appendChild(chip);
      }
      bubble.appendChild(reactions);
    }

    const actions = h('div', { class: 'msg-actions' });
    const replyBtn = button('↩ Ответить', {
      class: 'msg-action-btn',
      onClick: () => this.setReplyTarget(message),
    });
    const reactionBtn = button('☺ Реакция', {
      class: 'msg-action-btn',
      onClick: () => this.openReactionPicker(message),
    });
    replyBtn.addEventListener('click', (event) => event.stopPropagation());
    reactionBtn.addEventListener('click', (event) => event.stopPropagation());
    actions.append(replyBtn, reactionBtn);
    bubble.appendChild(actions);

    const row = focusable(
      h(
        'div',
        {
          class: `msg-row ${message.out ? 'out' : 'in'}`,
          dataset: { msgId: String(message.id) },
          attrs: {
            'aria-label': messageSubtitle(message) || 'Сообщение',
            title: messageSubtitle(message) || 'Сообщение',
          },
        },
        bubble,
      ),
    );

    row.addEventListener('click', () => {
      this.app.focus.focus(row);
      this.activateMessage(message);
    });

    return row;
  }

  private createMediaBlock(message: TvMessage): HTMLElement {
    const media = message.media!;
    const dialogKey = this.current?.key ?? '';

    if (['photo', 'video', 'gif', 'sticker'].includes(media.kind)) {
      const box = h('div', { class: `msg-media ${media.kind}` });
      const img = h('img', { class: 'thumb-img', attrs: { alt: '' } });
      box.appendChild(img);

      const placeholder = h('div', {
        class: 'thumb-placeholder',
        html: media.kind === 'video' || media.kind === 'gif' ? icons.video : icons.photo,
      });
      box.appendChild(placeholder);

      void loadMessageThumb(this.client, dialogKey, message).then((url) => {
        if (!url || !box.isConnected) return;
        img.onload = () => {
          box.classList.add('loaded');
          placeholder.remove();
        };
        img.src = url;
      });

      if (media.kind === 'video' || media.kind === 'gif') {
        box.appendChild(
          h('div', { class: 'thumb-play' }, h('span', { class: 'icon', html: icons.play })),
        );
        if (media.duration) {
          box.appendChild(
            h('span', {
              class: 'thumb-duration',
              text: formatDuration(media.duration),
            }),
          );
        }
      }

      return box;
    }

    const icon =
      media.kind === 'voice' || media.kind === 'audio' ? icons.play : icons.file;
    const name =
      media.name ??
      (media.kind === 'voice'
        ? 'Голосовое сообщение'
        : media.kind === 'audio'
          ? 'Аудио'
          : 'Файл');
    return h(
      'div',
      { class: 'file-card' },
      h('span', { class: 'file-icon', html: icon }),
      h(
        'div',
        { class: 'file-info' },
        h('div', { class: 'file-name', text: name }),
        h('div', {
          class: 'file-sub',
          text: [mediaLabel(media), formatBytes(media.size)].filter(Boolean).join(' · '),
        }),
      ),
    );
  }

  private appendMessageElement(message: TvMessage, scroll: boolean): void {
    const feed = this.feed;
    if (!feed) return;
    const nearBottom =
      feed.scrollHeight - feed.scrollTop - feed.clientHeight < 260;

    const day = formatDay(message.date);
    if (day !== this.lastDay) {
      feed.appendChild(h('div', { class: 'day-sep', text: day }));
      this.lastDay = day;
    }

    feed.appendChild(this.createMessageElement(message));
    if (scroll && (nearBottom || message.out)) {
      feed.scrollTop = feed.scrollHeight;
    }
  }

  private focusLastMessage(): void {
    const rows = this.feed?.querySelectorAll<HTMLElement>('.msg-row');
    const last = rows && rows.length ? rows[rows.length - 1] : null;
    if (last) {
      this.app.focus.focus(last);
      return;
    }
    if (this.composerInput) this.app.focus.focus(this.composerInput);
    else if (this.closeChatBtn) this.app.focus.focus(this.closeChatBtn);
  }

  private async loadOlder(): Promise<void> {
    const dialog = this.current;
    const oldest = this.messages[0];
    if (!dialog || !oldest || this.loadingOlder) return;
    this.loadingOlder = true;
    const anchorId = oldest.id;
    try {
      const older = await loadMessagesBefore(this.client, dialog, anchorId, MESSAGE_LIMIT, this.currentTopic?.id);
      if (dialog !== this.current) return;
      if (!older.length) {
        this.hasMore = false;
      } else {
        this.messages = [...older, ...this.messages];
        this.hasMore = older.length >= MESSAGE_LIMIT;
      }
      this.renderMessages();
      const anchor = this.feed?.querySelector<HTMLElement>(
        `.msg-row[data-msg-id="${anchorId}"]`,
      );
      if (anchor) {
        this.app.focus.focus(anchor);
        anchor.scrollIntoView({ block: 'center' });
      }
    } catch (error) {
      this.app.showToast(friendlyError(error), 'error');
    } finally {
      this.loadingOlder = false;
    }
  }

  private activateMessage(message: TvMessage): void {
    const media = message.media;
    if (!media) return;

    if (media.kind === 'photo') {
      new PhotoViewer(this.app, this.client, message, this.current?.title ?? 'Фото').open();
      return;
    }
    if ((media.kind === 'video' || media.kind === 'gif') && this.current) {
      new VideoPlayer(
        this.app,
        this.client,
        message,
        `${this.current.title} · ${media.kind === 'gif' ? 'GIF' : 'Видео'}`,
      ).open();
      return;
    }

    const details = [
      mediaLabel(media),
      media.size ? formatBytes(media.size) : '',
      media.duration ? `Длительность ${formatDuration(media.duration)}` : '',
      media.mime ?? '',
    ].filter(Boolean);
    showInfoModal(
      this.app,
      media.name ?? 'Вложение',
      `${details.join('\n')}\n\nЭтот тип файла нельзя открыть на телевизоре.`,
    );
  }

  private async sendCurrent(): Promise<void> {
    const dialog = this.current;
    const input = this.composerInput;
    if (!dialog || !input || this.sending) return;
    const text = input.value.trim();
    if (!text) {
      this.app.showToast('Введите текст сообщения', 'info');
      return;
    }

    this.sending = true;
    try {
      const replyToId = this.replyingTo?.id ?? this.currentTopic?.id;
      const sent = await sendText(this.client, dialog, text, replyToId, this.currentTopic?.id);
      if (dialog !== this.current) return;
      input.value = '';
      this.clearReplyTarget();
      if (sent) {
        if (!this.messages.some((message) => message.id === sent.id)) {
          this.messages.push(sent);
          this.appendMessageElement(sent, true);
        }
        dialog.preview = messagePreview(sent.raw);
        dialog.date = sent.date;
        this.sortDialogs();
        this.renderList();
      }
      this.app.showToast('Сообщение отправлено', 'success');
    } catch (error) {
      this.app.showToast(friendlyError(error), 'error');
    } finally {
      this.sending = false;
    }
  }

  private setReplyTarget(message: TvMessage): void {
    this.replyingTo = message;
    if (!this.replyBanner) return;
    const copy = this.replyBanner.querySelector<HTMLElement>('.reply-compose-copy');
    if (copy) {
      clear(copy);
      copy.append(
        h('div', { class: 'reply-compose-title', text: `Ответ ${message.out ? 'себе' : message.senderName || 'на сообщение'}` }),
        h('div', { class: 'reply-compose-text', text: message.text || mediaLabel(message.media) || 'Сообщение' }),
      );
    }
    this.replyBanner.hidden = false;
    if (this.composerInput) this.app.focus.focus(this.composerInput);
  }

  private clearReplyTarget(): void {
    this.replyingTo = null;
    if (this.replyBanner) this.replyBanner.hidden = true;
  }

  private renderReplyQuote(message: TvMessage, quote: HTMLButtonElement): void {
    const render = (sender: string, text: string): void => {
      clear(quote);
      quote.append(
        h('div', { class: 'reply-quote-sender', text: sender }),
        h('div', { class: 'reply-quote-text', text }),
      );
    };
    const target = this.messages.find((item) => item.id === message.replyToId);
    if (target) {
      render(target.out ? 'Вы' : target.senderName || 'Сообщение', target.text || mediaLabel(target.media) || 'Вложение');
      return;
    }
    if (message.replyQuote) {
      render('Ответ на сообщение', message.replyQuote);
      return;
    }
    const cacheKey = `${this.current?.key ?? ''}:${message.replyToId}`;
    render('Ответ на сообщение', 'Загружаем оригинал…');
    let pending = this.replyPreviewCache.get(cacheKey);
    if (!pending) {
      pending = message.raw.getReplyMessage().then((reply) => {
        if (!reply) return null;
        const sender = reply.sender;
        const name = sender instanceof Api.User
          ? (sender.username ? `@${sender.username}` : entityTitle(sender))
          : sender instanceof Api.Channel
            ? (sender.username ? `@${sender.username}` : entityTitle(sender))
            : 'Сообщение';
        return { sender: name, text: reply.message || messagePreview(reply) };
      }).catch(() => null);
      this.replyPreviewCache.set(cacheKey, pending);
    }
    void pending.then((preview) => {
      if (!quote.isConnected) return;
      if (!preview) render('Ответ на сообщение', 'Исходное сообщение недоступно');
      else render(preview.sender, preview.text);
    });
  }

  private openReactionPicker(message: TvMessage): void {
    const content = h('div', { class: 'reaction-picker' });
    const modal = new Modal(this.app, {
      title: 'Выбрать реакцию',
      content,
      buttons: [{ label: 'Закрыть', primary: true }],
      dismissible: true,
    });
    for (const emoji of ['👍', '❤️', '🔥', '😂', '😮', '😢', '👏', '🎉']) {
      content.appendChild(button(emoji, {
        class: 'reaction-choice',
        onClick: () => {
          modal.close();
          const current = message.reactions.find((item) => item.emoji === emoji);
          void this.toggleReaction(message, emoji, !!current?.chosen);
        },
      }));
    }
    modal.open();
  }

  private async toggleReaction(message: TvMessage, emoji: string, chosen: boolean): Promise<void> {
    const dialog = this.current;
    if (!dialog) return;
    try {
      await sendReaction(this.client, dialog, message.id, chosen ? undefined : emoji);
      await this.refreshMessages(false);
    } catch (error) {
      this.app.showToast(friendlyError(error), 'error');
    }
  }

  private openQuickReplies(): void {
    const content = h('div', { class: 'quick-list' });
    const modal = new Modal(this.app, {
      title: 'Быстрые ответы',
      text: 'Выберите фразу — она появится в поле ввода, её можно отредактировать.',
      content,
      buttons: [{ label: 'Закрыть', primary: true }],
      dismissible: true,
    });

    for (const phrase of QUICK_REPLIES) {
      content.appendChild(
        button(phrase, {
          class: 'quick-item',
          onClick: () => {
            if (this.composerInput) {
              this.composerInput.value = phrase;
              this.composerInput.dispatchEvent(new Event('input', { bubbles: true }));
            }
            modal.close();
            if (this.composerInput) this.app.focus.focus(this.composerInput);
          },
        }),
      );
    }
    modal.open();
  }

  // -------------------------------------------------------------- account

  private async loadMe(): Promise<void> {
    try {
      const me = await this.client.getMe();
      if (me instanceof Api.User) {
        this.me = me;
        this.accountLabel.textContent = entityTitle(me);
        this.accountChip.title = entityTitle(me);
      }
    } catch {
      /* the account chip keeps its neutral label */
    }
  }

  private openSettings(): void {
    const winterToggle = focusable(
      h(
        'button',
        {
          class: `setting-switch${this.preferences.winterTheme ? ' on' : ''}`,
          type: 'button',
          attrs: { 'aria-pressed': String(this.preferences.winterTheme) },
          on: {
            click: () => {
              this.preferences.winterTheme = !this.preferences.winterTheme;
              this.persistPreferences();
              winterToggle.classList.toggle('on', this.preferences.winterTheme);
              winterToggle.setAttribute('aria-pressed', String(this.preferences.winterTheme));
              winterState.textContent = this.preferences.winterTheme ? 'Включено' : 'Выключено';
            },
          },
        },
        h('span', { class: 'setting-switch-knob' }),
      ),
    );
    const winterState = h('span', {
      class: 'setting-value',
      text: this.preferences.winterTheme ? 'Включено' : 'Выключено',
    });

    const compactToggle = focusable(
      h(
        'button',
        {
          class: `setting-switch${this.preferences.compactChats ? ' on' : ''}`,
          type: 'button',
          attrs: { 'aria-pressed': String(this.preferences.compactChats) },
          on: {
            click: () => {
              this.preferences.compactChats = !this.preferences.compactChats;
              this.persistPreferences();
              compactToggle.classList.toggle('on', this.preferences.compactChats);
              compactToggle.setAttribute('aria-pressed', String(this.preferences.compactChats));
              compactState.textContent = this.preferences.compactChats ? 'Включено' : 'Выключено';
            },
          },
        },
        h('span', { class: 'setting-switch-knob' }),
      ),
    );
    const compactState = h('span', {
      class: 'setting-value',
      text: this.preferences.compactChats ? 'Включено' : 'Выключено',
    });

    const quickBarToggle = focusable(
      h(
        'button',
        {
          class: `setting-switch${this.preferences.quickBar ? ' on' : ''}`,
          type: 'button',
          attrs: { 'aria-pressed': String(this.preferences.quickBar) },
          on: {
            click: () => {
              this.preferences.quickBar = !this.preferences.quickBar;
              this.persistPreferences();
              quickBarToggle.classList.toggle('on', this.preferences.quickBar);
              quickBarToggle.setAttribute('aria-pressed', String(this.preferences.quickBar));
              quickBarState.textContent = this.preferences.quickBar ? 'Включено' : 'Выключено';
            },
          },
        },
        h('span', { class: 'setting-switch-knob' }),
      ),
    );
    const quickBarState = h('span', {
      class: 'setting-value',
      text: this.preferences.quickBar ? 'Включено' : 'Выключено',
    });

    const fontButtons = new Map<FontScale, HTMLButtonElement>();
    const fontScale = h(
      'div',
      { class: 'setting-options', attrs: { role: 'group', 'aria-label': 'Размер текста' } },
    );
    const fontScales: Array<{ id: FontScale; label: string }> = [
      { id: 'small', label: 'Мелкий' },
      { id: 'normal', label: 'Обычный' },
      { id: 'large', label: 'Крупный' },
    ];
    for (const option of fontScales) {
      const optionButton = focusable(
        h(
          'button',
          {
            class: `setting-option${this.preferences.fontScale === option.id ? ' selected' : ''}`,
            type: 'button',
            attrs: { 'aria-pressed': String(this.preferences.fontScale === option.id) },
            on: {
              click: () => {
                this.preferences.fontScale = option.id;
                this.persistPreferences();
                for (const [id, item] of fontButtons) {
                  const selected = id === option.id;
                  item.classList.toggle('selected', selected);
                  item.setAttribute('aria-pressed', String(selected));
                }
              },
            },
          },
          h('span', { text: option.label }),
        ),
      );
      fontButtons.set(option.id, optionButton);
      fontScale.appendChild(optionButton);
    }

    const content = h(
      'div',
      { class: 'settings-panel' },
      h(
        'div',
        { class: 'setting-row' },
        h('div', { class: 'setting-copy' },
          h('div', { class: 'setting-title', text: 'Зимнее оформление' }),
          h('div', { class: 'setting-description', text: 'Снежный фон и холодные оттенки интерфейса.' }),
        ),
        h('div', { class: 'setting-control' }, winterState, winterToggle),
      ),
      h(
        'div',
        { class: 'setting-row setting-row-stacked' },
        h('div', { class: 'setting-copy' },
          h('div', { class: 'setting-title', text: 'Размер текста' }),
          h('div', { class: 'setting-description', text: 'Настрой размер интерфейса для просмотра с дивана.' }),
        ),
        fontScale,
      ),
      h(
        'div',
        { class: 'setting-row' },
        h('div', { class: 'setting-copy' },
          h('div', { class: 'setting-title', text: 'Компактный список чатов' }),
          h('div', { class: 'setting-description', text: 'Показывать больше чатов на экране.' }),
        ),
        h('div', { class: 'setting-control' }, compactState, compactToggle),
      ),
      h(
        'div',
        { class: 'setting-row' },
        h('div', { class: 'setting-copy' },
          h('div', { class: 'setting-title', text: 'Панель быстрого доступа' }),
          h('div', { class: 'setting-description', text: 'Иконки разделов и папок вверху слева.' }),
        ),
        h('div', { class: 'setting-control' }, quickBarState, quickBarToggle),
      ),
      h('div', { class: 'settings-note', text: 'Изменения сохраняются на этом устройстве автоматически.' }),
    );

    new Modal(this.app, {
      title: 'Настройки',
      content,
      buttons: [{ label: 'Готово', primary: true }],
      dismissible: true,
    }).open();
  }

  private persistPreferences(): void {
    savePreferences(this.preferences);
    applyPreferences(this.preferences);
    this.quickDock.hidden = !this.preferences.quickBar;
    this.el.classList.toggle('has-quick-dock', this.preferences.quickBar);
  }

  private async openAccount(): Promise<void> {
    if (!this.me) await this.loadMe();
    const me = this.me;
    const title = me ? entityTitle(me) : 'Мой аккаунт';
    let about = '';
    let birthday: Api.TypeBirthday | null = null;
    if (me) {
      try {
        const full = await this.client.invoke(new Api.users.GetFullUser({ id: me }));
        if (full instanceof Api.users.UserFull && full.fullUser instanceof Api.UserFull) {
          about = full.fullUser.about ?? '';
          birthday = full.fullUser.birthday ?? null;
        }
      } catch {
        /* Name, phone, and username remain available if the full profile is private. */
      }
    }
    const birth = birthday instanceof Api.Birthday
      ? `${birthday.day} ${['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'][birthday.month - 1] ?? ''}${birthday.year ? ` ${birthday.year}` : ''}`.trim()
      : '';
    const initialsText = initials(title);
    const avatar = h('div', { class: 'profile-avatar', text: initialsText });
    const status = h('div', {
      class: `profile-status${me?.status instanceof Api.UserStatusOnline ? ' online' : ''}`,
      text: me?.status instanceof Api.UserStatusOnline ? 'в сети' : 'профиль Telegram',
    });
    const photoInput = h('input', {
      type: 'file',
      attrs: { accept: 'image/jpeg,image/png,image/webp', 'aria-label': 'Выбрать фото профиля', hidden: true },
    });
    const photoButton = button('Фото', {
      class: 'profile-action',
      icon: icons.photo,
      onClick: () => photoInput.click(),
    });
    const editButton = button('Изменить', {
      class: 'profile-action',
    });
    const storyButton = button('История', {
      class: 'profile-action profile-action-muted',
    });
    storyButton.disabled = true;
    storyButton.title = 'Создание историй пока не поддерживается';
    storyButton.setAttribute('aria-label', 'Истории: пока недоступно');
    const fields = h(
      'div',
      { class: 'profile-fields' },
      me?.phone ? this.profileField(`+${me.phone}`, 'Мобильный') : null,
      about ? this.profileField(about, 'О себе') : null,
      this.profileField(me?.username ? `@${me.username}` : 'Добавить имя пользователя', 'Имя пользователя'),
      birth ? this.profileField(birth, 'День рождения') : null,
    );
    const stories = h(
      'div',
      { class: 'profile-stories' },
      h('span', { class: 'profile-stories-icon', text: '◌' }),
      h('span', { text: 'Истории появятся здесь' }),
    );
    const content = h(
      'div',
      { class: 'profile-content' },
      h('div', { class: 'profile-hero' }, avatar, h('div', { class: 'profile-name', text: title }), status),
      h('div', { class: 'profile-actions' }, photoButton, storyButton, editButton),
      fields,
      stories,
      photoInput,
    );
    const profileModal = new Modal(this.app, {
      title: '',
      className: 'profile-modal',
      content,
      buttons: [
        { label: 'Выйти из аккаунта', danger: true, onClick: () => this.app.logout() },
        { label: 'Закрыть', primary: true },
      ],
      dismissible: true,
    });
    photoInput.addEventListener('change', () => {
      const file = photoInput.files?.[0];
      if (file) void this.uploadProfilePhoto(file, profileModal);
    });
    editButton.addEventListener('click', () => {
      this.openProfileEditor(me, about, birthday, profileModal);
    });
    profileModal.open();
    if (me) {
      void loadOwnProfileAvatar(this.client, me).then((url) => {
        if (!url || !avatar.isConnected) return;
        avatar.textContent = '';
        const img = h('img', { class: 'profile-avatar-image', attrs: { alt: 'Фото профиля' } });
        img.src = url;
        avatar.appendChild(img);
      });
    }
  }

  private profileField(value: string, label: string): HTMLElement {
    return h(
      'div',
      { class: 'profile-field' },
      h('div', { class: 'profile-field-value', text: value }),
      h('div', { class: 'profile-field-label', text: label }),
    );
  }

  private openProfileEditor(
    me: Api.User | null,
    about: string,
    birthday: Api.TypeBirthday | null,
    profileModal: Modal,
  ): void {
    const birth = birthday instanceof Api.Birthday
      ? `${birthday.year ?? ''}-${String(birthday.month).padStart(2, '0')}-${String(birthday.day).padStart(2, '0')}`
      : '';
    const makeField = (label: string, value: string, placeholder: string, type = 'text', maxLength?: number) => {
      const input = h('input', {
        class: 'text-input profile-edit-input',
        type,
        value,
        placeholder,
        maxLength,
        attrs: { 'data-focusable': 'true', autocomplete: 'off', spellcheck: 'false' },
      });
      const keyboard = button('', {
        class: 'icon-btn profile-keyboard',
        icon: icons.keyboard,
        onClick: () => this.app.openVirtualKeyboard(input, { title: label }),
      });
      return h(
        'label',
        { class: 'profile-edit-field' },
        h('span', { class: 'profile-edit-label', text: label }),
        h('div', { class: 'profile-edit-control' }, input, keyboard),
      );
    };
    const form = h(
      'div',
      { class: 'profile-edit-form' },
      makeField('Имя', me?.firstName ?? '', 'Имя', 'text', 64),
      makeField('Фамилия', me?.lastName ?? '', 'Фамилия', 'text', 64),
      makeField('О себе', about, 'Коротко о себе', 'text', 70),
      makeField('Имя пользователя', me?.username ?? '', 'username без @', 'text', 32),
      makeField('День рождения', birth, 'ГГГГ-ММ-ДД (можно без года)', 'text', 10),
      h('div', { class: 'profile-edit-hint', text: 'Изменения сохранятся в профиле Telegram.' }),
    );
    const inputs = form.querySelectorAll<HTMLInputElement>('input');
    let saving = false;
    const editor = new Modal(this.app, {
      title: 'Изменить профиль',
      content: form,
      buttons: [
        {
          label: 'Сохранить',
          primary: true,
          keepOpen: true,
          onClick: () => {
            if (saving) return;
            saving = true;
            void this.saveProfile(inputs, editor, profileModal).finally(() => { saving = false; });
          },
        },
        { label: 'Отмена' },
      ],
      dismissible: true,
    });
    editor.open();
  }

  private async saveProfile(inputs: NodeListOf<HTMLInputElement>, editor: Modal, profileModal: Modal): Promise<void> {
    const [firstName, lastName, about, usernameInput, birthdayInput] = [...inputs].map((input) => input.value.trim());
    const username = (usernameInput ?? '').replace(/^@/, '');
    const birth = birthdayInput ?? '';
    if (!firstName) {
      this.app.showToast('Имя не может быть пустым.', 'error');
      return;
    }
    if (username && !/^[a-zA-Z][a-zA-Z0-9_]{4,31}$/.test(username)) {
      this.app.showToast('Имя пользователя: 5–32 символа, латиница, цифры и подчёркивание.', 'error');
      return;
    }
    let birthday: Api.TypeBirthday | undefined;
    if (birth) {
      const parts = /^(?:(\d{4})-)?(\d{2})-(\d{2})$/.exec(birth);
      if (!parts) {
        this.app.showToast('Укажите дату в формате ГГГГ-ММ-ДД или ММ-ДД.', 'error');
        return;
      }
      const year = parts[1] ? Number(parts[1]) : undefined;
      const month = Number(parts[2]);
      const day = Number(parts[3]);
      const date = new Date(Date.UTC(year ?? 2000, month - 1, day));
      if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day || (year && (year < 1900 || year > new Date().getFullYear()))) {
        this.app.showToast('Проверьте дату рождения.', 'error');
        return;
      }
      birthday = new Api.Birthday({ day, month, year });
    }
    try {
      const currentUsername = this.me?.username ?? '';
      if (username && username !== currentUsername) {
        const available = await this.client.invoke(new Api.account.CheckUsername({ username }));
        if (!available) {
          this.app.showToast('Это имя пользователя уже занято или недоступно.', 'error');
          return;
        }
      }
      const changed = await this.client.invoke(new Api.account.UpdateProfile({ firstName, lastName: lastName ?? '', about: about ?? '' }));
      if (changed instanceof Api.User) this.me = changed;
      if ((username ?? '') !== (this.me?.username ?? '')) {
        const changedUsername = await this.client.invoke(new Api.account.UpdateUsername({ username: username ?? '' }));
        if (changedUsername instanceof Api.User) this.me = changedUsername;
      }
      await this.client.invoke(new Api.account.UpdateBirthday({ birthday }));
      const profile = this.me;
      editor.close();
      profileModal.close();
      await this.loadMe();
      if (profile) this.accountLabel.textContent = entityTitle(profile);
      void this.reloadDialogs();
      this.app.showToast('Профиль обновлён.', 'success');
      void this.openAccount();
    } catch (error) {
      this.app.showToast(friendlyError(error), 'error');
    }
  }

  private async uploadProfilePhoto(file: File, profileModal: Modal): Promise<void> {
    if (!file.type.startsWith('image/')) {
      this.app.showToast('Выберите изображение.', 'error');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      this.app.showToast('Фото должно быть меньше 10 МБ.', 'error');
      return;
    }
    try {
      const uploaded = await this.client.uploadFile({ file, workers: 1 });
      await this.client.invoke(new Api.photos.UploadProfilePhoto({ file: uploaded }));
      invalidateOwnProfileAvatar();
      profileModal.close();
      this.app.showToast('Фото профиля обновлено.', 'success');
      await this.loadMe();
      void this.openAccount();
    } catch (error) {
      this.app.showToast(friendlyError(error), 'error');
    }
  }

  // --------------------------------------------------------------- realtime

  private readonly onNewMessage = (event: NewMessageEvent): void => {
    const message = event.message;
    if (!(message instanceof Api.Message)) return;
    const key = peerKeyFromPeer(message.peerId);
    if (!key) return;

    const dialog = this.dialogs.find((item) => item.key === key);
    if (!dialog) {
      void this.reloadDialogs();
      return;
    }

    if (key === this.current?.key && this.currentTopic) {
      const replyToTopId = Number(message.replyTo?.replyToTopId ?? 0);
      if (message.id !== this.currentTopic.id && replyToTopId !== this.currentTopic.id) return;
    }

    dialog.preview = messagePreview(message);
    dialog.date = message.date;

    if (key === this.current?.key) {
      dialog.unread = 0;
      const converted = toTvMessage(message);
      if (!this.messages.some((item) => item.id === converted.id)) {
        this.messages.push(converted);
        this.appendMessageElement(converted, true);
      }
      if (!message.out) void markDialogRead(this.client, dialog);
    } else if (!message.out) {
      dialog.unread = Math.max(0, dialog.unread || 0) + 1;
    }

    this.sortDialogs();
    this.renderList();
  };
}
