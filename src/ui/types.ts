export interface Overlay {
  readonly el: HTMLElement;
  /** Return true if the key was consumed. */
  onKey?: (event: KeyboardEvent) => boolean;
  onBack: () => void;
}

export interface Screen {
  readonly el: HTMLElement;
  /** Return true if back was handled inside the screen. */
  onBack: () => boolean;
  /** Optional horizontal gesture handling (swipe right = back, left = next). */
  onSwipe?: (direction: 'left' | 'right') => boolean;
  destroy: () => void;
}
