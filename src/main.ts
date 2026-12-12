import './polyfills';
import './styles.css';
import { App } from './app';

function hideBoot(): void {
  const boot = document.getElementById('boot');
  if (!boot) return;
  boot.classList.add('gone');
  window.setTimeout(() => boot.remove(), 400);
}

function showFatal(error: unknown): void {
  const message =
    error instanceof Error ? error.message : String(error ?? 'неизвестная ошибка');
  const stack = error instanceof Error && error.stack ? error.stack : '';

  const box = document.createElement('div');
  box.className = 'fatal-overlay';
  const title = document.createElement('div');
  title.className = 'fatal-title';
  title.textContent = 'Приложение не смогло запуститься';
  const text = document.createElement('pre');
  text.className = 'fatal-text';
  text.textContent = stack || message;
  const hint = document.createElement('div');
  hint.className = 'fatal-hint';
  hint.textContent =
    'Перезапустите приложение с пульта. Если ошибка повторяется — переустановите пакет.';
  box.append(title, text, hint);
  document.body.appendChild(box);
}

function boot(): void {
  const root = document.getElementById('app');
  if (!root) {
    showFatal(new Error('Не найден корневой контейнер #app'));
    return;
  }

  const app = new App(root);
  const started = app.start();
  // The first screen is rendered synchronously by start(); the splash can go.
  requestAnimationFrame(hideBoot);
  started.catch((error: unknown) => {
    // A failed boot still leaves the user with an actionable error screen.
    // eslint-disable-next-line no-console
    console.error('[telegram-tv] boot failed', error);
    showFatal(error);
  });
}

boot();
