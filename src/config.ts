/**
 * Optional build-time API credentials.
 *
 * Fill these in before `npm run build` if you don't want to enter them on TV.
 * They can also be entered on first launch (stored in localStorage).
 * Get them at https://my.telegram.org -> API development tools.
 */
export const DEFAULT_API_ID = 0;
export const DEFAULT_API_HASH = '';

export const APP_VERSION = '1.0.0';

/** Hard memory guard for video downloads (a TV has ~1.5-2 GB RAM total). */
export const MAX_VIDEO_BYTES = 260 * 1024 * 1024;
/** Max bytes for a full-size photo opened in the viewer. */
export const MAX_PHOTO_BYTES = 40 * 1024 * 1024;
/** Thumbnail/avatar in-memory cache budget. */
export const MEDIA_CACHE_BYTES = 48 * 1024 * 1024;

export const DIALOG_LIMIT = 100;
export const MESSAGE_LIMIT = 50;

export const STORAGE_KEYS = {
  apiId: 'wtg.apiId',
  apiHash: 'wtg.apiHash',
  session: 'wtg.session',
} as const;
