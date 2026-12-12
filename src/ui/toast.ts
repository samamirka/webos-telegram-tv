import { h } from '../core/dom';

export type ToastKind = 'info' | 'error' | 'success';

export class Toaster {
  private readonly container: HTMLElement;
  private readonly active: HTMLElement[] = [];

  constructor(parent: HTMLElement) {
    this.container = h('div', { class: 'toasts', attrs: { 'aria-live': 'polite' } });
    parent.appendChild(this.container);
  }

  show(message: string, kind: ToastKind = 'info'): void {
    const toast = h('div', { class: `toast ${kind}`, text: message });
    this.container.appendChild(toast);
    this.active.push(toast);
    while (this.active.length > 3) {
      const old = this.active.shift();
      old?.remove();
    }
    requestAnimationFrame(() => toast.classList.add('visible'));
    setTimeout(() => {
      toast.classList.remove('visible');
      setTimeout(() => {
        toast.remove();
        const index = this.active.indexOf(toast);
        if (index >= 0) this.active.splice(index, 1);
      }, 220);
    }, kind === 'error' ? 4600 : 3000);
  }
}
