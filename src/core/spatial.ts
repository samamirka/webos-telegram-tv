import { isTextInput, type Direction } from './keys';

function isVisible(el: HTMLElement): boolean {
  if (el.hasAttribute('disabled') || el.dataset.disabled === 'true') return false;
  if (el.closest('[aria-hidden="true"]')) return false;
  if (el.getClientRects().length === 0) return false;
  const style = getComputedStyle(el);
  return style.visibility !== 'hidden' && style.display !== 'none' && style.opacity !== '0';
}

function center(rect: DOMRect): { x: number; y: number } {
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

/**
 * Geometry-based spatial navigation for the TV remote.
 * Scopes are stacked (screen -> overlay -> nested modal) and each scope
 * remembers its last focused element.
 */
export class FocusManager {
  private stack: HTMLElement[] = [];
  private current: HTMLElement | null = null;
  private memory = new WeakMap<HTMLElement, HTMLElement>();

  constructor() {
    document.addEventListener(
      'focusin',
      (event) => {
        const target = event.target as HTMLElement | null;
        const el = target?.closest?.<HTMLElement>('[data-focusable="true"]');
        if (!el || !this.scope?.contains(el)) return;
        this.setCurrent(el);
      },
      true,
    );
  }

  get scope(): HTMLElement | null {
    return this.stack[this.stack.length - 1] ?? null;
  }

  get focused(): HTMLElement | null {
    return this.current;
  }

  /** Replaces the whole stack (new screen). */
  reset(scope: HTMLElement): void {
    this.current?.classList.remove('focused');
    this.current = null;
    this.stack = [scope];
    this.activateScope(scope, true, false);
  }

  push(scope: HTMLElement): void {
    if (this.current && this.scope) this.memory.set(this.scope, this.current);
    this.stack.push(scope);
    this.activateScope(scope, true, false);
  }

  pop(): void {
    if (this.stack.length <= 1) return;
    const removed = this.stack.pop();
    if (removed && this.current) this.memory.set(removed, this.current);
    this.current?.classList.remove('focused');
    this.current = null;
    const top = this.scope;
    if (!top) return;
    this.activateScope(top, false, true);
  }

  private activateScope(scope: HTMLElement, autoFocus: boolean, restore: boolean): void {
    this.current?.classList.remove('focused');
    this.current = null;

    if (restore) {
      const remembered = this.memory.get(scope);
      if (remembered && remembered.isConnected && scope.contains(remembered) && isVisible(remembered)) {
        this.focus(remembered);
        return;
      }
    }
    if (autoFocus) this.focusFirst();
  }

  refresh(): void {
    const scope = this.scope;
    if (!scope) return;
    if (!this.current || !this.current.isConnected || !scope.contains(this.current) || !isVisible(this.current)) {
      this.focusFirst();
    }
  }

  getFocusables(): HTMLElement[] {
    const scope = this.scope;
    if (!scope) return [];
    return Array.from(scope.querySelectorAll<HTMLElement>('[data-focusable="true"]')).filter(
      (el) => el.tabIndex >= 0 && isVisible(el),
    );
  }

  focusFirst(): void {
    const scope = this.scope;
    if (!scope) return;
    const auto = scope.querySelector<HTMLElement>('[data-focusable="true"][data-autofocus="true"]');
    if (auto && isVisible(auto)) {
      this.focus(auto);
      return;
    }
    const first = this.getFocusables()[0];
    if (first) this.focus(first);
  }

  focus(el: HTMLElement | null): void {
    if (!el || !el.isConnected) return;
    try {
      el.focus({ preventScroll: true });
    } catch {
      el.focus();
    }
    this.setCurrent(el);
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  private setCurrent(el: HTMLElement): void {
    if (this.current !== el) this.current?.classList.remove('focused');
    this.current = el;
    el.classList.add('focused');
  }

  /** Moves focus geometrically in the given direction. */
  move(direction: Direction): boolean {
    const current = this.current;
    if (!current) {
      this.focusFirst();
      return true;
    }
    const elements = this.getFocusables().filter((el) => el !== current);
    if (!elements.length) return false;

    const cr = current.getBoundingClientRect();
    const cc = center(cr);
    const horizontal = direction === 'left' || direction === 'right';
    const positive = direction === 'right' || direction === 'down';

    let best: HTMLElement | null = null;
    let bestScore = Number.POSITIVE_INFINITY;

    for (const candidate of elements) {
      const r = candidate.getBoundingClientRect();
      const c = center(r);

      const delta = horizontal ? c.x - cc.x : c.y - cc.y;
      // Right/Down must be ahead on the positive axis; Left/Up on the negative.
      if (positive ? delta <= 2 : delta >= -2) continue;

      // Primary distance: gap between edges in the movement axis.
      let primary: number;
      if (horizontal) {
        primary = positive ? r.left - cr.right : cr.left - r.right;
      } else {
        primary = positive ? r.top - cr.bottom : cr.top - r.bottom;
      }
      primary = Math.max(0, primary);

      // Secondary: misalignment on the perpendicular axis.
      const perpGap = horizontal
        ? Math.max(0, r.top - cr.bottom, cr.top - r.bottom)
        : Math.max(0, r.left - cr.right, cr.left - r.right);
      const perpCenter = horizontal ? Math.abs(c.y - cc.y) : Math.abs(c.x - cc.x);

      // Very large elements (chat pane) should not steal navigation from nearby controls.
      const areaPenalty = Math.min(1, (r.width * r.height) / 900000) * 30;

      const score = primary * 1.0 + perpGap * 2.4 + perpCenter * 0.35 + areaPenalty;
      if (score < bestScore) {
        bestScore = score;
        best = candidate;
      }
    }

    if (!best) return false;
    this.focus(best);
    return true;
  }

  /** Enter on the focused element. */
  activate(): boolean {
    const el = this.current;
    if (!el) return false;
    if (isTextInput(el)) {
      el.focus();
      return true;
    }
    el.click();
    return true;
  }
}
