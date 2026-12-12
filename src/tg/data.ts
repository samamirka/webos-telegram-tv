import { Api, type TelegramClient } from 'telegram';
import { DIALOG_LIMIT, MESSAGE_LIMIT } from '../config';
import {
  entityTitle,
  messagePreview,
  peerKeyFromEntity,
  toTvMessage,
  type TvFolder,
  type TvForumTopic,
  type TvDialog,
  type TvMessage,
} from './types';

export async function loadDialogs(
  client: TelegramClient,
  limit = DIALOG_LIMIT,
): Promise<TvDialog[]> {
  // Let GramJS use its default dialog handling. In the installed version,
  // ignoreMigrated=true can exclude ordinary chats and channels from results.
  const rawDialogs = await client.getDialogs({ limit });
  const dialogs: TvDialog[] = [];
  let missingEntity = 0;
  let missingInputEntity = 0;
  let unsupportedEntity = 0;

  for (const dialog of rawDialogs) {
    const entity = dialog.entity;
    if (!entity) {
      missingEntity++;
      continue;
    }
    if (!dialog.inputEntity) {
      missingInputEntity++;
      continue;
    }
    if (
      !(entity instanceof Api.User) &&
      !(entity instanceof Api.Chat) &&
      !(entity instanceof Api.Channel)
    ) {
      unsupportedEntity++;
      continue;
    }

    const isSaved = entity instanceof Api.User && !!entity.self;
    const participants =
      entity instanceof Api.Channel || entity instanceof Api.Chat
        ? Number(entity.participantsCount ?? 0) || undefined
        : undefined;

    dialogs.push({
      key: peerKeyFromEntity(entity),
      entity,
      inputEntity: dialog.inputEntity,
      raw: dialog,
      title: entityTitle(entity),
      unread: Number(dialog.unreadCount ?? 0),
      preview: messagePreview(dialog.message),
      date: Number(dialog.message?.date ?? dialog.date ?? 0),
      isUser: !!dialog.isUser,
      isGroup: !!dialog.isGroup,
      isChannel: !!dialog.isChannel,
      isForum: entity instanceof Api.Channel && !!entity.forum,
      isSaved,
      pinned: !!dialog.pinned,
      participants,
    });
  }

  // Safe diagnostics: counts only; never log chat titles, messages, or session data.
  console.info('[Telegram TV] Dialog loading:', {
    received: rawDialogs.length,
    accepted: dialogs.length,
    missingEntity,
    missingInputEntity,
    unsupportedEntity,
  });

  return dialogs;
}

export async function loadDialogFolders(client: TelegramClient): Promise<TvFolder[]> {
  const result = await client.invoke(new Api.messages.GetDialogFilters());
  if (!(result instanceof Api.messages.DialogFilters)) return [];
  return result.filters
    .filter((filter): filter is Api.DialogFilter => filter instanceof Api.DialogFilter)
    .map((filter) => ({
      id: Number(filter.id),
      title: filter.title.text || filter.emoticon || `Папка ${filter.id}`,
      emoticon: filter.emoticon,
      includeKeys: filter.includePeers.map(inputPeerKey).filter((key): key is string => !!key),
      excludeKeys: filter.excludePeers.map(inputPeerKey).filter((key): key is string => !!key),
      contacts: !!filter.contacts,
      nonContacts: !!filter.nonContacts,
      groups: !!filter.groups,
      broadcasts: !!filter.broadcasts,
      bots: !!filter.bots,
      excludeMuted: !!filter.excludeMuted,
      excludeRead: !!filter.excludeRead,
      excludeArchived: !!filter.excludeArchived,
    }));
}

function inputPeerKey(peer: Api.TypeInputPeer): string | null {
  if (peer instanceof Api.InputPeerUser) return `u${String(peer.userId)}`;
  if (peer instanceof Api.InputPeerChannel) return `c${String(peer.channelId)}`;
  if (peer instanceof Api.InputPeerChat) return `g${String(peer.chatId)}`;
  if (peer instanceof Api.InputPeerSelf) return 'self';
  return null;
}

export function filterDialogsByFolder(dialogs: TvDialog[], folder: TvFolder): TvDialog[] {
  const hasCategories = !!(
    folder.contacts || folder.nonContacts || folder.groups || folder.broadcasts || folder.bots
  );
  const included = new Set(folder.includeKeys);
  const excluded = new Set(folder.excludeKeys);
  const now = Math.floor(Date.now() / 1000);

  return dialogs.filter((dialog) => {
    const entity = dialog.entity;
    const isUser = entity instanceof Api.User;
    const matchesCategory =
      (folder.contacts && isUser && !!entity.contact) ||
      (folder.nonContacts && isUser && !entity.contact) ||
      (folder.groups && dialog.isGroup) ||
      (folder.broadcasts && dialog.isChannel && !dialog.isGroup) ||
      (folder.bots && isUser && !!entity.bot);
    const explicitlyIncluded = included.has(dialog.key) || (dialog.isSaved && included.has('self'));

    if (excluded.has(dialog.key)) return false;
    if (!explicitlyIncluded && (!hasCategories || !matchesCategory)) return false;
    if (folder.excludeRead && dialog.unread === 0) return false;
    if (folder.excludeArchived && dialog.raw.archived) return false;
    if (folder.excludeMuted && Number(dialog.raw.dialog.notifySettings?.muteUntil ?? 0) > now) return false;
    return true;
  });
}

export async function loadForumTopics(
  client: TelegramClient,
  dialog: TvDialog,
): Promise<TvForumTopic[]> {
  const result = await client.invoke(
    new Api.channels.GetForumTopics({
      channel: dialog.inputEntity,
      offsetDate: 0,
      offsetId: 0,
      offsetTopic: 0,
      limit: 100,
    }),
  );
  if (!(result instanceof Api.messages.ForumTopics)) return [];
  return result.topics
    .filter((topic): topic is Api.ForumTopic => topic instanceof Api.ForumTopic)
    .map((topic) => ({
      id: Number(topic.id),
      title: topic.title,
      topMessage: Number(topic.topMessage),
      unread: Number(topic.unreadCount ?? 0),
      closed: !!topic.closed,
    }));
}

function mapRawMessages(raw: Array<Api.TypeMessage | undefined>): TvMessage[] {
  const messages: TvMessage[] = [];
  // GramJS returns newest first; the TV feed reads oldest -> newest.
  for (let i = raw.length - 1; i >= 0; i--) {
    const message = raw[i];
    if (!message) continue;
    if (!(message instanceof Api.Message)) continue;
    if (!message.id || !message.date) continue;
    messages.push(toTvMessage(message));
  }
  return messages;
}

export async function loadMessages(
  client: TelegramClient,
  dialog: TvDialog,
  limit = MESSAGE_LIMIT,
  replyTo?: number,
): Promise<TvMessage[]> {
  const raw = await client.getMessages(dialog.inputEntity, { limit, replyTo });
  return mapRawMessages(raw);
}

/** Older page for the feed; `offsetId` is the oldest message already shown. */
export async function loadMessagesBefore(
  client: TelegramClient,
  dialog: TvDialog,
  offsetId: number,
  limit = MESSAGE_LIMIT,
  replyTo?: number,
): Promise<TvMessage[]> {
  const raw = await client.getMessages(dialog.inputEntity, { limit, offsetId, replyTo });
  return mapRawMessages(raw);
}

export async function sendText(
  client: TelegramClient,
  dialog: TvDialog,
  text: string,
  replyToId?: number,
  topMsgId?: number,
): Promise<TvMessage | null> {
  const sent = await client.sendMessage(dialog.inputEntity, {
    message: text,
    replyTo: replyToId,
    topMsgId,
  });
  if (sent instanceof Api.Message) return toTvMessage(sent);
  return null;
}

export async function sendReaction(
  client: TelegramClient,
  dialog: TvDialog,
  messageId: number,
  emoji?: string,
): Promise<void> {
  await client.invoke(
    new Api.messages.SendReaction({
      peer: dialog.inputEntity,
      msgId: messageId,
      reaction: emoji ? [new Api.ReactionEmoji({ emoticon: emoji })] : [],
    }),
  );
}

export async function markDialogRead(client: TelegramClient, dialog: TvDialog): Promise<void> {
  try {
    await client.markAsRead(dialog.inputEntity);
  } catch {
    /* read receipts are not critical */
  }
}

export function filterDialogs(
  dialogs: TvDialog[],
  tab: 'all' | 'channels' | 'users' | 'favorites' | `folder-${number}`,
  query: string,
): TvDialog[] {
  const q = query.trim().toLowerCase();

  return dialogs.filter((dialog) => {
    if (tab === 'channels' && !(dialog.isChannel && !dialog.isGroup)) return false;
    if (tab === 'users' && (!dialog.isUser || dialog.isSaved)) return false;
    if (tab === 'favorites' && !dialog.isSaved) return false;
    if (!q) return true;
    return (
      dialog.title.toLowerCase().includes(q) ||
      dialog.preview.toLowerCase().includes(q)
    );
  });
}
