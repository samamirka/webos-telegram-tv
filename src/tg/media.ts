import type { Api, TelegramClient } from 'telegram';
import { MEDIA_CACHE_BYTES } from '../config';
import type { TvDialog, TvMessage } from './types';

type AnyBytes = Uint8Array | ArrayBuffer | ArrayBufferView;

/** TS 5.7's generic typed arrays are not directly assignable to BlobPart. */
function asBlobPart(bytes: Uint8Array): BlobPart {
  return bytes as unknown as BlobPart;
}

function asBytes(value: unknown): Uint8Array | null {
  if (!value) return null;
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  return null;
}

export function sniffImageMime(bytes: Uint8Array, fallback = 'image/jpeg'): string {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return 'image/png';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  if (bytes.length >= 4 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    return 'image/gif';
  }
  return fallback;
}

function sniffMediaMime(bytes: Uint8Array, fallback: string): string {
  if (bytes.length >= 12) {
    const ftyp = String.fromCharCode(bytes[4]!, bytes[5]!, bytes[6]!, bytes[7]!);
    if (ftyp === 'ftyp') return 'video/mp4';
    if (bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) {
      return 'audio/ogg';
    }
    if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
      return 'video/webm';
    }
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg';
  return fallback || 'application/octet-stream';
}

class MediaCache {
  private entries = new Map<string, { url: string; bytes: number }>();
  private total = 0;

  constructor(
    private readonly maxBytes: number,
    private readonly maxEntries = 140,
  ) {}

  get(key: string): string | null {
    const entry = this.entries.get(key);
    if (!entry) return null;
    // LRU: move to the end.
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.url;
  }

  put(key: string, blob: Blob): string {
    const previous = this.entries.get(key);
    if (previous) {
      URL.revokeObjectURL(previous.url);
      this.total -= previous.bytes;
      this.entries.delete(key);
    }
    const url = URL.createObjectURL(blob);
    this.entries.set(key, { url, bytes: blob.size });
    this.total += blob.size;

    while (
      (this.total > this.maxBytes || this.entries.size > this.maxEntries) &&
      this.entries.size > 1
    ) {
      const oldestKey = this.entries.keys().next().value as string | undefined;
      if (oldestKey === undefined) break;
      const oldest = this.entries.get(oldestKey);
      if (oldest) {
        URL.revokeObjectURL(oldest.url);
        this.total -= oldest.bytes;
      }
      this.entries.delete(oldestKey);
    }
    return url;
  }

  delete(key: string): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    URL.revokeObjectURL(entry.url);
    this.total -= entry.bytes;
    this.entries.delete(key);
  }

  clear(): void {
    for (const entry of this.entries.values()) URL.revokeObjectURL(entry.url);
    this.entries.clear();
    this.total = 0;
  }
}

export const mediaCache = new MediaCache(MEDIA_CACHE_BYTES);

export function createLimiter(limit: number): <T>(task: () => Promise<T>) => Promise<T> {
  let active = 0;
  const queue: Array<() => void> = [];

  const next = (): void => {
    if (active >= limit) return;
    const run = queue.shift();
    if (!run) return;
    active++;
    run();
  };

  return <T>(task: () => Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      queue.push(() => {
        task()
          .then(resolve, reject)
          .finally(() => {
            active--;
            next();
          });
      });
      next();
    });
}

/** Thumbnails/avatars: 2 concurrent GramJS downloads are plenty on a TV. */
const thumbnailLimiter = createLimiter(2);

export async function loadAvatar(
  client: TelegramClient,
  dialog: TvDialog,
): Promise<string | null> {
  const key = `avatar:${dialog.key}`;
  const cached = mediaCache.get(key);
  if (cached) return cached;

  return thumbnailLimiter(async () => {
    const again = mediaCache.get(key);
    if (again) return again;
    try {
      const buffer = await client.downloadProfilePhoto(dialog.entity, { isBig: false });
      const bytes = asBytes(buffer);
      if (!bytes || bytes.byteLength < 32) return null;
      return mediaCache.put(key, new Blob([asBlobPart(bytes)], { type: sniffImageMime(bytes) }));
    } catch {
      return null;
    }
  });
}

const ownProfileAvatarKey = 'avatar:own-profile';

/** Cached full-size profile photo for the signed-in account. */
export async function loadOwnProfileAvatar(client: TelegramClient, user: Api.User): Promise<string | null> {
  const cached = mediaCache.get(ownProfileAvatarKey);
  if (cached) return cached;
  return thumbnailLimiter(async () => {
    const again = mediaCache.get(ownProfileAvatarKey);
    if (again) return again;
    try {
      const buffer = await client.downloadProfilePhoto(user, { isBig: true });
      const bytes = asBytes(buffer);
      if (!bytes || bytes.byteLength < 32) return null;
      return mediaCache.put(ownProfileAvatarKey, new Blob([asBlobPart(bytes)], { type: sniffImageMime(bytes) }));
    } catch {
      return null;
    }
  });
}

export function invalidateOwnProfileAvatar(): void {
  mediaCache.delete(ownProfileAvatarKey);
}

export async function loadMessageThumb(
  client: TelegramClient,
  dialogKey: string,
  message: TvMessage,
): Promise<string | null> {
  if (!message.media) return null;
  if (!['photo', 'video', 'gif', 'sticker'].includes(message.media.kind)) return null;

  const key = `thumb:${dialogKey}:${message.id}`;
  const cached = mediaCache.get(key);
  if (cached) return cached;

  return thumbnailLimiter(async () => {
    const again = mediaCache.get(key);
    if (again) return again;
    for (const index of [0, 1, 2]) {
      try {
        const buffer = await client.downloadMedia(message.raw, { thumb: index });
        const bytes = asBytes(buffer);
        if (!bytes || bytes.byteLength < 64) continue;
        return mediaCache.put(key, new Blob([asBlobPart(bytes)], { type: sniffImageMime(bytes) }));
      } catch {
        /* try next thumb size */
      }
    }
    return null;
  });
}

export interface VideoDownload {
  promise: Promise<Blob>;
  cancel: () => void;
}

export class DownloadCancelledError extends Error {
  constructor() {
    super('Р—Р°РіСЂСѓР·РєР° РѕС‚РјРµРЅРµРЅР°');
    this.name = 'DownloadCancelledError';
  }
}

/**
 * Chunked GramJS download into a Blob. We deliberately keep the video in
 * memory only for the duration of playback (bounded by maxBytes) and never
 * cache it; close() in the player frees the Blob and the object URL.
 */
export function downloadVideo(
  client: TelegramClient,
  message: TvMessage,
  maxBytes: number,
  onProgress: (received: number, total: number) => void,
): VideoDownload {
  let cancelled = false;
  let iterator: ReturnType<TelegramClient['iterDownload']> | null = null;

  const promise = (async (): Promise<Blob> => {
    const media = message.raw.media;
    if (!media) throw new Error('Р’ СЃРѕРѕР±С‰РµРЅРёРё РЅРµС‚ РјРµРґРёР°');
    const declaredSize = Number(message.raw.file?.size ?? 0);
    if (declaredSize > 0 && declaredSize > maxBytes) {
      throw new Error(
        `Р’РёРґРµРѕ СЃР»РёС€РєРѕРј Р±РѕР»СЊС€РѕРµ РґР»СЏ РїР°РјСЏС‚Рё С‚РµР»РµРІРёР·РѕСЂР° (${Math.round(declaredSize / 1024 / 1024)} РњР‘). Р›РёРјРёС‚ вЂ” ${Math.round(maxBytes / 1024 / 1024)} РњР‘.`,
      );
    }

    const parts: Uint8Array[] = [];
    let received = 0;

    iterator = client.iterDownload({
      file: media,
      requestSize: 512 * 1024,
      chunkSize: 512 * 1024,
    });

    try {
      for await (const chunk of iterator) {
        if (cancelled) throw new DownloadCancelledError();
        const bytes = asBytes(chunk);
        if (!bytes) continue;
        received += bytes.byteLength;
        if (received > maxBytes) {
          throw new Error(
            `Р’РёРґРµРѕ РїСЂРµРІС‹С€Р°РµС‚ Р»РёРјРёС‚ РїР°РјСЏС‚Рё (${Math.round(maxBytes / 1024 / 1024)} РњР‘) Рё Р±С‹Р»Рѕ РѕСЃС‚Р°РЅРѕРІР»РµРЅРѕ.`,
          );
        }
        parts.push(bytes);
        onProgress(received, declaredSize || received);
      }
    } finally {
      try {
        await iterator.close();
      } catch {
        /* ignore */
      }
    }

    if (cancelled) throw new DownloadCancelledError();
    if (!received) throw new Error('Telegram РІРµСЂРЅСѓР» РїСѓСЃС‚РѕР№ С„Р°Р№Р»');

    const mime = sniffMediaMime(parts[0]!, message.media?.mime ?? 'video/mp4');
    const blob = new Blob(parts.map(asBlobPart), { type: mime });
    parts.length = 0;
    return blob;
  })();

  return {
    promise,
    cancel: () => {
      cancelled = true;
      void iterator?.close().catch(() => undefined);
    },
  };
}

export async function downloadFullPhoto(
  client: TelegramClient,
  message: TvMessage,
  maxBytes: number,
  onProgress?: (received: number, total: number) => void,
): Promise<string> {
  const declaredSize = Number(message.raw.file?.size ?? 0);
  if (declaredSize > maxBytes) {
    throw new Error(
      `Р¤РѕС‚Рѕ СЃР»РёС€РєРѕРј Р±РѕР»СЊС€РѕРµ (${Math.round(declaredSize / 1024 / 1024)} РњР‘).`,
    );
  }

  const buffer = await client.downloadMedia(message.raw, {
    progressCallback: (received: unknown, total: unknown) => {
      if (onProgress) onProgress(Number(received), Number(total));
    },
  });
  const bytes = asBytes(buffer as unknown);
  if (!bytes || !bytes.byteLength) throw new Error('РќРµ СѓРґР°Р»РѕСЃСЊ Р·Р°РіСЂСѓР·РёС‚СЊ С„РѕС‚Рѕ');
  if (bytes.byteLength > maxBytes) throw new Error('Р¤РѕС‚Рѕ РїСЂРµРІС‹С€Р°РµС‚ Р»РёРјРёС‚ РїР°РјСЏС‚Рё');
  const blob = new Blob([asBlobPart(bytes)], { type: sniffImageMime(bytes) });
  return URL.createObjectURL(blob);
}

export function mediaFromBuffer(buffer: unknown, fallbackMime: string): string | null {
  const bytes = asBytes(buffer);
  if (!bytes || !bytes.byteLength) return null;
  return URL.createObjectURL(new Blob([asBlobPart(bytes)], { type: sniffMediaMime(bytes, fallbackMime) }));
}

export type { AnyBytes };
export type { Api };

