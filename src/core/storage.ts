import { DEFAULT_API_HASH, DEFAULT_API_ID, STORAGE_KEYS } from '../config';

function safeGet(key: string): string {
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

function safeSet(key: string, value: string): void {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    /* storage may be unavailable / full on TV */
  }
}

function safeRemove(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

export interface ApiCredentials {
  apiId: number;
  apiHash: string;
}

function parseApiId(raw: string): number {
  const id = Number.parseInt(raw, 10);
  return Number.isFinite(id) && id > 0 ? id : 0;
}

export function loadCredentials(): ApiCredentials | null {
  const storedId = parseApiId(safeGet(STORAGE_KEYS.apiId));
  const storedHash = safeGet(STORAGE_KEYS.apiHash);
  if (storedId && /^[a-f0-9]{32}$/i.test(storedHash)) {
    return { apiId: storedId, apiHash: storedHash };
  }
  if (DEFAULT_API_ID > 0 && /^[a-f0-9]{32}$/i.test(DEFAULT_API_HASH)) {
    return { apiId: DEFAULT_API_ID, apiHash: DEFAULT_API_HASH };
  }
  return null;
}

export function saveCredentials(credentials: ApiCredentials): void {
  safeSet(STORAGE_KEYS.apiId, String(credentials.apiId));
  safeSet(STORAGE_KEYS.apiHash, credentials.apiHash.trim().toLowerCase());
}

export function clearCredentials(): void {
  safeRemove(STORAGE_KEYS.apiId);
  safeRemove(STORAGE_KEYS.apiHash);
}

export function loadSession(): string {
  return safeGet(STORAGE_KEYS.session);
}

export function saveSession(session: string): void {
  safeSet(STORAGE_KEYS.session, session);
}

export function clearSession(): void {
  safeRemove(STORAGE_KEYS.session);
}

export function validateCredentials(apiId: string, apiHash: string): string | null {
  if (!/^\d{4,12}$/.test(apiId.trim())) return 'API ID — это число из 4–12 цифр';
  if (!/^[a-f0-9]{32}$/i.test(apiHash.trim())) return 'API Hash — 32 символа (a-f, 0-9)';
  return null;
}
