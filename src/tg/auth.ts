import { Api, type TelegramClient } from 'telegram';
import { Buffer } from 'buffer';
import { friendlyError } from '../core/format';

export class AuthCancelled extends Error {
  constructor(message = 'Вход отменён') {
    super(message);
    this.name = 'AuthCancelled';
  }
}

export interface QrAuthHandlers {
  onQr: (url: string, expires: number) => void;
  onStatus: (text: string) => void;
  askPassword: (hint: string, error?: string) => Promise<string>;
  isAborted: () => boolean;
}

export interface PhoneAuthHandlers {
  askPassword: (hint: string, error?: string) => Promise<string>;
}

function errorCode(error: unknown): string {
  return (error as { errorMessage?: string } | null)?.errorMessage ?? '';
}

function tokenToUrl(token: Buffer | Uint8Array): string {
  const base64 = Buffer.from(token).toString('base64');
  const base64url = base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `tg://login?token=${base64url}`;
}

/**
 * QR login implemented directly on top of auth.exportLoginToken.
 * Unlike GramJS' helper this one is cancellable and reports token refreshes,
 * which is what a TV screen needs (the code is re-rendered each 30 s).
 */
export async function loginWithQrCode(
  client: TelegramClient,
  apiId: number,
  apiHash: string,
  handlers: QrAuthHandlers,
): Promise<Api.User> {
  if (!client.connected) await client.connect();
  handlers.onStatus('Готовим QR-код…');

  for (let attempt = 0; attempt < 40; attempt++) {
    if (handlers.isAborted()) throw new AuthCancelled();

    let result: Api.auth.TypeLoginToken;
    try {
      result = await client.invoke(
        new Api.auth.ExportLoginToken({ apiId, apiHash, exceptIds: [] }),
      );
    } catch (error) {
      if (errorCode(error) === 'SESSION_PASSWORD_NEEDED') {
        handlers.onStatus('Аккаунт защищён паролем');
        return finishPassword(client, apiId, apiHash, handlers);
      }
      throw error;
    }

    if (result instanceof Api.auth.LoginTokenSuccess) {
      const authorization = result.authorization;
      if (authorization instanceof Api.auth.Authorization) {
        return authorization.user as Api.User;
      }
      throw new Error('Telegram вернул неожиданный ответ авторизации');
    }

    if (result instanceof Api.auth.LoginTokenMigrateTo) {
      await (client as unknown as { _switchDC: (dc: number) => Promise<void> })._switchDC(
        Number(result.dcId),
      );
      const imported = await client.invoke(
        new Api.auth.ImportLoginToken({ token: result.token }),
      );
      if (
        imported instanceof Api.auth.LoginTokenSuccess &&
        imported.authorization instanceof Api.auth.Authorization
      ) {
        return imported.authorization.user as Api.User;
      }
      throw new Error('Не удалось перенести авторизацию на другой сервер Telegram');
    }

    if (!(result instanceof Api.auth.LoginToken)) {
      throw new Error('Telegram вернул неизвестный токен входа');
    }

    handlers.onQr(tokenToUrl(result.token), result.expires);
    handlers.onStatus('Отсканируйте QR-код в Telegram');

    const ttl = Math.max(1000, Math.min(30000, result.expires * 1000 - Date.now() + 1000));
    const refreshed = await waitForLoginUpdate(client, ttl, handlers.isAborted);
    if (!refreshed) {
      handlers.onStatus('Обновляем QR-код…');
    } else {
      handlers.onStatus('Вход подтверждён, проверяем…');
    }
  }

  throw new Error('Не удалось войти по QR-коду. Попробуйте ещё раз');
}

function waitForLoginUpdate(
  client: TelegramClient,
  timeoutMs: number,
  isAborted: () => boolean,
): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    let settled = false;
    let poll = 0;
    const finish = (value: boolean): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearInterval(poll);
      try {
        client.removeEventHandler(handler as never, undefined as never);
      } catch {
        /* ignore */
      }
      resolve(value);
    };
    const handler = (update: unknown): void => {
      if (update instanceof Api.UpdateLoginToken) finish(true);
    };
    try {
      client.addEventHandler(handler as never);
    } catch {
      /* ignore */
    }
    const timer = setTimeout(() => finish(false), timeoutMs);
    poll = window.setInterval(() => {
      if (isAborted()) finish(false);
    }, 500);
  });
}

/**
 * Completes a login that needs the 2FA password. GramJS re-invokes the
 * password callback after a wrong password, so the modal can be shown again.
 */
export async function finishPassword(
  client: TelegramClient,
  apiId: number,
  apiHash: string,
  handlers: Pick<QrAuthHandlers, 'askPassword'>,
): Promise<Api.User> {
  let lastError = '';
  let fatal: unknown = null;

  try {
    const user = await client.signInWithPassword(
      { apiId, apiHash },
      {
        password: async (hint?: string) => {
          try {
            return await handlers.askPassword(hint ?? '', lastError);
          } catch (error) {
            throw error instanceof AuthCancelled ? error : new AuthCancelled();
          }
        },
        onError: async (error: Error) => {
          if (error instanceof AuthCancelled) {
            fatal = error;
            return true;
          }
          const code = errorCode(error);
          if (code === 'PASSWORD_HASH_INVALID') {
            lastError = 'Неверный пароль. Попробуйте снова';
            return false;
          }
          if (code.startsWith('FLOOD_WAIT')) {
            lastError = friendlyError(error);
            return false;
          }
          fatal = error;
          return true;
        },
      },
    );
    return user as Api.User;
  } catch (error) {
    if (fatal instanceof AuthCancelled) throw fatal;
    if (error instanceof AuthCancelled) throw error;
    if (fatal) throw fatal;
    if ((error as Error).message === 'AUTH_USER_CANCEL') throw new AuthCancelled();
    throw error;
  }
}

export async function requestLoginCode(
  client: TelegramClient,
  apiId: number,
  apiHash: string,
  phone: string,
): Promise<{ phoneCodeHash: string; viaApp: boolean }> {
  if (!client.connected) await client.connect();
  const result = await client.sendCode({ apiId, apiHash }, phone);
  return { phoneCodeHash: result.phoneCodeHash, viaApp: result.isCodeViaApp };
}

export async function submitLoginCode(
  client: TelegramClient,
  apiId: number,
  apiHash: string,
  phone: string,
  phoneCodeHash: string,
  code: string,
  handlers: PhoneAuthHandlers,
): Promise<Api.User> {
  try {
    const result = await client.invoke(
      new Api.auth.SignIn({
        phoneNumber: phone,
        phoneCodeHash,
        phoneCode: code,
      }),
    );
    if (result instanceof Api.auth.Authorization) {
      return result.user as Api.User;
    }
    throw new Error('Не удалось войти: Telegram не вернул авторизацию');
  } catch (error) {
    if (errorCode(error) === 'SESSION_PASSWORD_NEEDED') {
      return finishPassword(client, apiId, apiHash, handlers);
    }
    throw error;
  }
}
