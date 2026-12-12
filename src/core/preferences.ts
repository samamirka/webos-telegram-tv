const STORAGE_KEY = 'wtg.preferences';

export type FontScale = 'small' | 'normal' | 'large';

export interface AppPreferences {
  winterTheme: boolean;
  fontScale: FontScale;
  compactChats: boolean;
  quickBar: boolean;
}

const DEFAULTS: AppPreferences = {
  winterTheme: false,
  fontScale: 'normal',
  compactChats: false,
  quickBar: false,
};

export function loadPreferences(): AppPreferences {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULTS };
    const value = JSON.parse(raw) as Partial<AppPreferences>;
    return {
      winterTheme: value.winterTheme === true,
      fontScale:
        value.fontScale === 'small' || value.fontScale === 'large'
          ? value.fontScale
          : 'normal',
      compactChats: value.compactChats === true,
      quickBar: value.quickBar === true,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

export function savePreferences(preferences: AppPreferences): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
  } catch {
    /* Preferences remain active until the app closes if storage is unavailable. */
  }
}

export function applyPreferences(preferences: AppPreferences): void {
  document.documentElement.dataset.fontScale = preferences.fontScale;
  document.body.classList.toggle('winter-theme', preferences.winterTheme);
  document.body.classList.toggle('compact-chats', preferences.compactChats);
}
