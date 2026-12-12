export const KEY = {
  BACK_WEBOS: 461,
  ESCAPE: 27,
  BACKSPACE: 8,
  ENTER: 13,
  SPACE: 32,
  LEFT: 37,
  UP: 38,
  RIGHT: 39,
  DOWN: 40,
  MEDIA_REWIND: 412,
  MEDIA_STOP: 413,
  MEDIA_PLAY_PAUSE: 415,
  MEDIA_FAST_FORWARD: 417,
} as const;

export type Direction = 'up' | 'down' | 'left' | 'right';

export function isBackKey(event: KeyboardEvent): boolean {
  return (
    event.keyCode === KEY.BACK_WEBOS ||
    event.keyCode === KEY.ESCAPE ||
    event.key === 'Escape' ||
    event.key === 'GoBack' ||
    event.key === 'BrowserBack'
  );
}

export function isBackspace(event: KeyboardEvent): boolean {
  return event.keyCode === KEY.BACKSPACE || event.key === 'Backspace';
}

export function isEnter(event: KeyboardEvent): boolean {
  return event.keyCode === KEY.ENTER || event.key === 'Enter';
}

export function isTextInput(el: Element | null): boolean {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement) return true;
  if (el instanceof HTMLInputElement) {
    return !['button', 'checkbox', 'radio', 'submit', 'reset'].includes(el.type);
  }
  return (el as HTMLElement).isContentEditable === true;
}

export function directionOf(event: KeyboardEvent): Direction | null {
  switch (event.keyCode) {
    case KEY.UP:
      return 'up';
    case KEY.DOWN:
      return 'down';
    case KEY.LEFT:
      return 'left';
    case KEY.RIGHT:
      return 'right';
    default:
      break;
  }
  switch (event.key) {
    case 'ArrowUp':
      return 'up';
    case 'ArrowDown':
      return 'down';
    case 'ArrowLeft':
      return 'left';
    case 'ArrowRight':
      return 'right';
    default:
      return null;
  }
}
