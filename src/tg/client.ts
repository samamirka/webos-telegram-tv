import { TelegramClient } from 'telegram';
import { StringSession } from 'telegram/sessions';
import { APP_VERSION } from '../config';

export function createTelegramClient(apiId: number, apiHash: string, session = ''): TelegramClient {
  const stringSession = new StringSession(session);

  return new TelegramClient(stringSession, apiId, apiHash, {
    connectionRetries: 5,
    reconnectRetries: 20,
    retryDelay: 1000,
    autoReconnect: true,
    useWSS: true,
    deviceModel: 'LG webOS TV',
    systemVersion: 'webOS 6.x / 7.x',
    appVersion: APP_VERSION,
    langCode: 'ru',
    systemLangCode: 'ru',
    floodSleepThreshold: 120,
  });
}

export function sessionString(client: TelegramClient): string {
  try {
    return client.session.save() as unknown as string;
  } catch {
    return '';
  }
}

export function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}
