const MONTHS_SHORT = [
  'янв',
  'фев',
  'мар',
  'апр',
  'мая',
  'июн',
  'июл',
  'авг',
  'сен',
  'окт',
  'ноя',
  'дек',
];

const WEEKDAYS = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];

const pad = (n: number): string => (n < 10 ? `0${n}` : String(n));

export function formatTime(unixSeconds: number): string {
  const d = new Date(unixSeconds * 1000);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatDialogTime(unixSeconds: number): string {
  if (!unixSeconds) return '';
  const now = new Date();
  const d = new Date(unixSeconds * 1000);
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startDate = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startToday - startDate) / 86400000);

  if (diffDays <= 0) return formatTime(unixSeconds);
  if (diffDays === 1) return 'вчера';
  if (diffDays < 7) return WEEKDAYS[d.getDay()] ?? '';
  if (d.getFullYear() === now.getFullYear()) {
    return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()] ?? ''}`;
  }
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${String(d.getFullYear()).slice(2)}`;
}

export function formatDay(unixSeconds: number): string {
  const d = new Date(unixSeconds * 1000);
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startDate = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startToday - startDate) / 86400000);
  if (diffDays === 0) return 'Сегодня';
  if (diffDays === 1) return 'Вчера';
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()] ?? ''}${d.getFullYear() !== now.getFullYear() ? ` ${d.getFullYear()}` : ''}`;
}

export function formatDuration(seconds: number | undefined): string {
  if (!seconds || seconds < 0) return '0:00';
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${pad(m)}:${pad(s)}`;
  return `${m}:${pad(s)}`;
}

export function formatBytes(bytes: number | undefined): string {
  if (!bytes || bytes <= 0) return '0 Б';
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} КБ`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} ГБ`;
}

export function initials(title: string): string {
  const clean = title.replace(/[^\p{L}\p{N} ]/gu, ' ').trim();
  if (!clean) return '?';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    const word = parts[0] ?? '';
    return word.slice(0, 2).toUpperCase();
  }
  return `${(parts[0] ?? '').slice(0, 1)}${(parts[1] ?? '').slice(0, 1)}`.toUpperCase();
}

export function avatarColor(seed: string): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  return hash % 8;
}

export function truncate(text: string, max: number): string {
  const oneLine = text.replace(/\s+/g, ' ').trim();
  return oneLine.length > max ? `${oneLine.slice(0, max - 1)}…` : oneLine;
}

const URL_RE = /(https?:\/\/[^\s]+|t\.me\/[^\s]+|@[a-zA-Z0-9_]{4,})/g;

/** Builds safe rich text: URLs and @mentions get accent color, text is escaped. */
export function renderRichText(text: string): DocumentFragment {
  const fragment = document.createDocumentFragment();
  const lines = text.split('\n');
  lines.forEach((line, lineIndex) => {
    if (lineIndex > 0) fragment.appendChild(document.createTextNode('\n'));
    let last = 0;
    for (const match of line.matchAll(URL_RE)) {
      const index = match.index ?? 0;
      if (index > last) fragment.appendChild(document.createTextNode(line.slice(last, index)));
      const span = document.createElement('span');
      span.className = 'txt-link';
      span.textContent = match[0];
      fragment.appendChild(span);
      last = index + match[0].length;
    }
    if (last < line.length) fragment.appendChild(document.createTextNode(line.slice(last)));
  });
  return fragment;
}

export function friendlyError(error: unknown): string {
  const anyErr = error as { errorMessage?: string; message?: string } | null;
  const code = anyErr?.errorMessage ?? '';
  const map: Record<string, string> = {
    PHONE_CODE_INVALID: 'Неверный код подтверждения',
    PHONE_CODE_EXPIRED: 'Код устарел — запросите новый',
    PHONE_CODE_EMPTY: 'Введите код из Telegram',
    PHONE_NUMBER_INVALID: 'Неверный номер телефона',
    PHONE_NUMBER_UNOCCUPIED: 'Этот номер ещё не зарегистрирован в Telegram',
    PHONE_PASSWORD_FLOOD: 'Слишком много попыток. Подождите немного',
    PASSWORD_HASH_INVALID: 'Неверный пароль',
    FLOOD_WAIT: 'Telegram просит подождать',
    FLOOD_PREMIUM_WAIT: 'Telegram просит подождать',
    AUTH_KEY_UNREGISTERED: 'Сессия устарела — войдите заново',
    SESSION_PASSWORD_NEEDED: 'Требуется пароль двухфакторной аутентификации',
    CONNECTION_NOT_INITED: 'Нет соединения с Telegram',
    NETWORK_MIGRATE_X: 'Telegram просит переподключиться',
  };
  if (code && map[code]) return map[code];
  if (code.startsWith('FLOOD_WAIT_')) {
    const seconds = code.replace('FLOOD_WAIT_', '');
    return `Слишком много запросов. Подождите ${seconds} с`;
  }
  if (anyErr?.message && anyErr.message !== 'AUTH_USER_CANCEL') {
    if (anyErr.message.includes('TIMEOUT') || anyErr.message.includes('timeout')) {
      return 'Превышено время ожидания. Проверьте интернет на телевизоре';
    }
    if (anyErr.message.includes('WebSocket') || anyErr.message.includes('network')) {
      return 'Нет соединения с Telegram. Проверьте интернет';
    }
    return anyErr.message;
  }
  if (code) return code.replace(/_/g, ' ').toLowerCase();
  return 'Неизвестная ошибка';
}
