import { MAX_PHOTO_BYTES, MAX_VIDEO_BYTES } from '../config';
import { clear, focusable, h, spinner } from '../core/dom';
import { formatBytes, formatDuration, friendlyError } from '../core/format';
import { KEY, isEnter } from '../core/keys';
import {
  DownloadCancelledError,
  downloadFullPhoto,
  downloadVideo,
  type VideoDownload,
} from '../tg/media';
import type { TvMessage } from '../tg/types';
import type { TelegramClient } from 'telegram';
import type { App } from '../app';
import type { Overlay } from './types';
import { icons } from './icons';

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

export class VideoPlayer implements Overlay {
  readonly el: HTMLElement;

  private readonly video: HTMLVideoElement;
  private readonly titleEl: HTMLElement;
  private readonly stateEl: HTMLElement;
  private readonly stateText: HTMLElement;
  private readonly osdEl: HTMLElement;
  private readonly controls: HTMLElement;
  private readonly progressFill: HTMLElement;
  private readonly currentTimeEl: HTMLElement;
  private readonly durationEl: HTMLElement;
  private readonly volumeEl: HTMLElement;
  private readonly errorBox: HTMLElement;

  private download: VideoDownload | null = null;
  private objectUrl = '';
  private closed = false;
  private state: 'loading' | 'ready' | 'error' = 'loading';
  private osdTimer = 0;
  private hideTimer = 0;

  constructor(
    private readonly app: App,
    private readonly client: TelegramClient,
    private readonly message: TvMessage,
    title: string,
  ) {
    this.titleEl = h('div', { class: 'player-title', text: title });
    this.stateText = h('div', { class: 'player-state-text', text: 'РЎРєР°С‡РёРІР°РµРј РІРёРґРµРѕвЂ¦' });
    this.stateEl = h(
      'div',
      { class: 'player-state' },
      spinner(),
      this.stateText,
    );
    this.osdEl = h('div', { class: 'player-osd' });
    this.errorBox = h('div', { class: 'player-error', style: { display: 'none' } });

    this.video = h('video', {
      class: 'player-video',
      attrs: { playsinline: true, preload: 'auto' },
    });
    this.video.volume = 1;

    this.progressFill = h('div', { class: 'player-progress-fill' });
    this.currentTimeEl = h('span', { class: 'player-time', text: '0:00' });
    this.durationEl = h('span', { class: 'player-time', text: '0:00' });
    this.volumeEl = h('span', { class: 'player-volume', text: 'Р“СЂРѕРјРєРѕСЃС‚СЊ 100%' });

    this.controls = h(
      'div',
      { class: 'player-controls' },
      h(
        'div',
        { class: 'player-progress' },
        h('div', { class: 'player-progress-track' }, this.progressFill),
      ),
      h(
        'div',
        { class: 'player-meta' },
        h('span', { class: 'player-times' }, this.currentTimeEl, h('span', { text: ' / ' }), this.durationEl),
        this.volumeEl,
        h('span', {
          class: 'player-hints',
          text: 'OK вЂ” РїР°СѓР·Р° В· в†ђ/в†’ вЂ” 10 СЃРµРє В· в†‘/в†“ вЂ” Р·РІСѓРє В· РќР°Р·Р°Рґ вЂ” Р·Р°РєСЂС‹С‚СЊ',
        }),
      ),
    );

    const closeBtn = h(
      'button',
      {
        class: 'icon-btn player-close',
        type: 'button',
        title: 'Р—Р°РєСЂС‹С‚СЊ',
        attrs: { tabindex: '-1' },
        on: { click: () => this.close() },
      },
      h('span', { class: 'icon', html: icons.close }),
    );

    this.el = h(
      'div',
      { class: 'overlay player-overlay' },
      this.video,
      h('div', { class: 'player-top' }, this.titleEl, closeBtn),
      this.stateEl,
      this.osdEl,
      this.errorBox,
      this.controls,
    );

    this.el.addEventListener('mousemove', () => this.showControls());
    this.bindVideo();
  }

  open(): this {
    this.app.pushOverlay(this);
    this.startDownload();
    this.scheduleHide();
    return this;
  }

  onKey(event: KeyboardEvent): boolean {
    if (this.state === 'error') return false;

    if (
      isEnter(event) ||
      event.keyCode === KEY.MEDIA_PLAY_PAUSE ||
      event.keyCode === KEY.SPACE
    ) {
      this.togglePlay();
      this.showControls();
      return true;
    }
    if (event.keyCode === KEY.LEFT || event.keyCode === KEY.MEDIA_REWIND) {
      this.seek(-10);
      this.showControls();
      return true;
    }
    if (event.keyCode === KEY.RIGHT || event.keyCode === KEY.MEDIA_FAST_FORWARD) {
      this.seek(10);
      this.showControls();
      return true;
    }
    if (event.keyCode === KEY.UP) {
      this.changeVolume(0.1);
      this.showControls();
      return true;
    }
    if (event.keyCode === KEY.DOWN) {
      this.changeVolume(-0.1);
      this.showControls();
      return true;
    }
    return false;
  }

  onBack(): void {
    this.close();
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.osdTimer);
    clearTimeout(this.hideTimer);

    this.download?.cancel();
    this.download = null;

    this.video.pause();
    this.video.removeAttribute('src');
    this.video.load();

    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = '';
    }

    this.app.popOverlay(this);
    this.el.remove();
  }

  // ------------------------------------------------------------- internals

  private bindVideo(): void {
    this.video.addEventListener('loadedmetadata', () => {
      if (Number.isFinite(this.video.duration)) {
        this.durationEl.textContent = formatDuration(this.video.duration);
      }
      this.updateProgress();
    });

    this.video.addEventListener('loadeddata', () => {
      if (this.closed) return;
      this.state = 'ready';
      this.stateEl.style.display = 'none';
      void this.video.play().catch(() => {
        this.showOsd('РќР°Р¶РјРёС‚Рµ OK, С‡С‚РѕР±С‹ РІРѕСЃРїСЂРѕРёР·РІРµСЃС‚Рё');
        this.showControls();
      });
      this.updateProgress();
      this.scheduleHide();
    });

    this.video.addEventListener('playing', () => {
      if (this.state !== 'error') this.stateEl.style.display = 'none';
      this.showControls();
    });

    this.video.addEventListener('waiting', () => {
      if (this.state === 'ready' && !this.closed) {
        this.stateEl.style.display = 'flex';
        this.stateText.textContent = 'Р‘СѓС„РµСЂРёР·Р°С†РёСЏвЂ¦';
      }
    });

    this.video.addEventListener('timeupdate', () => this.updateProgress());

    this.video.addEventListener('ended', () => {
      this.video.currentTime = 0;
      this.video.pause();
      this.showOsd('Р’РёРґРµРѕ Р·Р°РІРµСЂС€РµРЅРѕ');
      this.showControls();
      this.updateProgress();
    });

    this.video.addEventListener('error', () => {
      if (this.closed || !this.video.currentSrc) return;
      this.fail('РўРµР»РµРІРёР·РѕСЂ РЅРµ СЃРјРѕРі РІРѕСЃРїСЂРѕРёР·РІРµСЃС‚Рё СЌС‚Рѕ РІРёРґРµРѕ (РєРѕРґРµРє РЅРµ РїРѕРґРґРµСЂР¶РёРІР°РµС‚СЃСЏ).');
    });
  }

  private startDownload(): void {
    this.state = 'loading';
    this.stateEl.style.display = 'flex';
    this.stateText.textContent = 'РЎРєР°С‡РёРІР°РµРј РІРёРґРµРѕвЂ¦';
    this.errorBox.style.display = 'none';
    this.progressFill.style.width = '0%';

    this.download = downloadVideo(
      this.client,
      this.message,
      MAX_VIDEO_BYTES,
      (received, total) => {
        if (this.closed) return;
        const progress = total > 0 ? Math.min(1, received / total) : 0;
        this.progressFill.style.width = `${Math.round(progress * 100)}%`;
        this.stateText.textContent = `РЎРєР°С‡РёРІР°РµРј РІРёРґРµРѕвЂ¦ ${formatBytes(received)}${
          total > 0 ? ` РёР· ${formatBytes(total)}` : ''
        }`;
      },
    );

    this.download.promise
      .then((blob) => {
        if (this.closed) return;
        this.objectUrl = URL.createObjectURL(blob);
        this.stateText.textContent = 'Р“РѕС‚РѕРІРёРј РІРѕСЃРїСЂРѕРёР·РІРµРґРµРЅРёРµвЂ¦';
        this.durationEl.textContent = formatDuration(
          this.message.media?.duration ?? 0,
        );
        this.video.src = this.objectUrl;
        this.video.load();
      })
      .catch((error: unknown) => {
        if (this.closed || error instanceof DownloadCancelledError) return;
        this.fail(friendlyError(error));
      });
  }

  private fail(message: string): void {
    this.state = 'error';
    this.download?.cancel();
    this.download = null;
    this.stateEl.style.display = 'none';
    this.controls.classList.add('dimmed');
    this.video.pause();

    const closeBtn = focusable(
      h(
        'button',
        {
          class: 'btn primary',
          type: 'button',
          on: { click: () => this.close() },
        },
        h('span', { class: 'btn-label', text: 'Р—Р°РєСЂС‹С‚СЊ' }),
      ),
      true,
    );

    clear(this.errorBox);
    this.errorBox.append(
      h('span', { class: 'icon player-error-icon', html: icons.warning }),
      h('div', { class: 'player-error-text', text: message }),
      closeBtn,
    );
    this.errorBox.style.display = 'flex';
    this.app.focus.refresh();
  }

  private togglePlay(): void {
    if (this.state !== 'ready') {
      this.showOsd('Р’РёРґРµРѕ РµС‰С‘ Р·Р°РіСЂСѓР¶Р°РµС‚СЃСЏвЂ¦');
      return;
    }
    if (this.video.paused) {
      const play = this.video.play();
      play?.catch(() => this.showOsd('РќРµ СѓРґР°Р»РѕСЃСЊ Р·Р°РїСѓСЃС‚РёС‚СЊ РІРѕСЃРїСЂРѕРёР·РІРµРґРµРЅРёРµ'));
      this.showOsd('Р’РѕСЃРїСЂРѕРёР·РІРµРґРµРЅРёРµ');
    } else {
      this.video.pause();
      this.showOsd('РџР°СѓР·Р°');
    }
    this.scheduleHide();
  }

  private seek(delta: number): void {
    if (this.state !== 'ready') {
      this.showOsd('Р’РёРґРµРѕ РµС‰С‘ Р·Р°РіСЂСѓР¶Р°РµС‚СЃСЏвЂ¦');
      return;
    }
    const duration = this.video.duration;
    if (!Number.isFinite(duration) || duration <= 0) return;
    this.video.currentTime = clamp(this.video.currentTime + delta, 0, duration - 0.2);
    this.showOsd(delta > 0 ? 'Р’РїРµСЂС‘Рґ 10 СЃРµРє' : 'РќР°Р·Р°Рґ 10 СЃРµРє');
    this.updateProgress();
  }

  private changeVolume(delta: number): void {
    this.video.muted = false;
    const value = clamp(this.video.volume + delta, 0, 1);
    this.video.volume = value;
    const percent = Math.round(value * 100);
    this.volumeEl.textContent = `Р“СЂРѕРјРєРѕСЃС‚СЊ ${percent}%`;
    this.showOsd(value === 0 ? 'Р—РІСѓРє РІС‹РєР»СЋС‡РµРЅ' : `Р“СЂРѕРјРєРѕСЃС‚СЊ ${percent}%`);
  }

  private updateProgress(): void {
    const duration = this.video.duration;
    const time = this.video.currentTime;
    this.currentTimeEl.textContent = formatDuration(time);
    this.durationEl.textContent = Number.isFinite(duration)
      ? formatDuration(duration)
      : formatDuration(this.message.media?.duration ?? 0);
    if (Number.isFinite(duration) && duration > 0) {
      this.progressFill.style.width = `${Math.min(100, (time / duration) * 100)}%`;
    }
  }

  private showOsd(text: string): void {
    this.osdEl.textContent = text;
    this.osdEl.classList.add('visible');
    clearTimeout(this.osdTimer);
    this.osdTimer = window.setTimeout(() => {
      this.osdEl.classList.remove('visible');
    }, 1400);
  }

  private showControls(): void {
    this.controls.classList.remove('dimmed');
    this.el.classList.add('active-ui');
    this.scheduleHide();
  }

  private scheduleHide(): void {
    clearTimeout(this.hideTimer);
    this.hideTimer = window.setTimeout(() => {
      if (this.closed || this.video.paused || this.state === 'error') return;
      this.controls.classList.add('dimmed');
      this.el.classList.remove('active-ui');
    }, 3800);
  }
}

export class PhotoViewer implements Overlay {
  readonly el: HTMLElement;
  private readonly img: HTMLImageElement;
  private readonly loading: HTMLElement;
  private readonly statusText: HTMLElement;
  private objectUrl = '';
  private closed = false;

  constructor(
    private readonly app: App,
    private readonly client: TelegramClient,
    private readonly message: TvMessage,
    title: string,
  ) {
    this.img = h('img', { class: 'photo-img', attrs: { alt: '' } });
    this.statusText = h('div', { class: 'photo-status-text', text: 'Р—Р°РіСЂСѓР¶Р°РµРј С„РѕС‚РѕвЂ¦' });
    this.loading = h(
      'div',
      { class: 'photo-loading' },
      spinner(),
      this.statusText,
    );

    const closeBtn = h(
      'button',
      {
        class: 'icon-btn player-close',
        type: 'button',
        title: 'Р—Р°РєСЂС‹С‚СЊ',
        attrs: { tabindex: '-1' },
        on: { click: () => this.close() },
      },
      h('span', { class: 'icon', html: icons.close }),
    );

    this.el = h(
      'div',
      { class: 'overlay photo-overlay' },
      h(
        'div',
        { class: 'photo-stage' },
        this.img,
        this.loading,
      ),
      h(
        'div',
        { class: 'player-top photo-top' },
        h('div', { class: 'player-title', text: title }),
        closeBtn,
      ),
      h('div', {
        class: 'photo-hint',
        text: 'РќР°Р·Р°Рґ вЂ” РІРµСЂРЅСѓС‚СЊСЃСЏ Рє РїРµСЂРµРїРёСЃРєРµ',
      }),
    );
  }

  open(): this {
    this.app.pushOverlay(this);
    void this.startDownload();
    return this;
  }

  onKey(): boolean {
    return false;
  }

  onBack(): void {
    this.close();
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.img.removeAttribute('src');
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = '';
    }
    this.app.popOverlay(this);
    this.el.remove();
  }

  private async startDownload(): Promise<void> {
    try {
      const url = await downloadFullPhoto(
        this.client,
        this.message,
        MAX_PHOTO_BYTES,
        (received, total) => {
          if (total > 0) {
            this.statusText.textContent = `Р—Р°РіСЂСѓР¶Р°РµРј С„РѕС‚РѕвЂ¦ ${Math.min(
              100,
              Math.round((received / total) * 100),
            )}%`;
          } else {
            this.statusText.textContent = `Р—Р°РіСЂСѓР¶Р°РµРј С„РѕС‚РѕвЂ¦ ${formatBytes(received)}`;
          }
        },
      );
      if (this.closed) {
        URL.revokeObjectURL(url);
        return;
      }
      this.objectUrl = url;
      this.img.onload = () => {
        this.img.classList.add('loaded');
        this.loading.style.display = 'none';
        this.app.focus.refresh();
      };
      this.img.src = url;
    } catch (error) {
      if (this.closed) return;
      this.loading.style.display = 'none';
      this.showError(friendlyError(error));
    }
  }

  private showError(message: string): void {
    const closeBtn = focusable(
      h(
        'button',
        {
          class: 'btn primary',
          type: 'button',
          on: { click: () => this.close() },
        },
        h('span', { class: 'btn-label', text: 'Р—Р°РєСЂС‹С‚СЊ' }),
      ),
      true,
    );
    this.el.appendChild(
      h(
        'div',
        { class: 'photo-error' },
        h('span', { class: 'icon', html: icons.warning }),
        h('div', { class: 'player-error-text', text: message }),
        closeBtn,
      ),
    );
    this.app.focus.refresh();
  }
}

