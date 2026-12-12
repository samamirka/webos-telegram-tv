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
  destroy: () => void;
}
