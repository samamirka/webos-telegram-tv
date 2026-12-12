import { Api } from 'telegram';
import type { Dialog } from 'telegram/tl/custom/dialog';
import { truncate } from '../core/format';

export type TvEntity = Api.User | Api.Chat | Api.Channel;

export type MediaKind =
  | 'photo'
  | 'video'
  | 'gif'
  | 'voice'
  | 'audio'
  | 'sticker'
  | 'document'
  | 'other';

export interface TvMedia {
  kind: MediaKind;
  duration?: number;
  size?: number;
  mime?: string;
  name?: string;
  width?: number;
  height?: number;
}

export interface TvDialog {
  key: string;
  entity: TvEntity;
  inputEntity: Api.TypeInputPeer;
  raw: Dialog;
  title: string;
  unread: number;
  preview: string;
  date: number;
  isUser: boolean;
  isGroup: boolean;
  isChannel: boolean;
  isForum: boolean;
  isSaved: boolean;
  pinned: boolean;
  participants?: number;
}

export interface TvFolder {
  id: number;
  title: string;
  emoticon?: string;
  includeKeys: string[];
  excludeKeys: string[];
  contacts?: boolean;
  nonContacts?: boolean;
  groups?: boolean;
  broadcasts?: boolean;
  bots?: boolean;
  excludeMuted?: boolean;
  excludeRead?: boolean;
  excludeArchived?: boolean;
}

export interface TvForumTopic {
  id: number;
  title: string;
  topMessage: number;
  unread: number;
  closed: boolean;
}

export interface TvMessage {
  id: number;
  date: number;
  text: string;
  out: boolean;
  senderName?: string;
  replyToId?: number;
  replyToTopId?: number;
  replyQuote?: string;
  reactions: TvReaction[];
  media: TvMedia | null;
  raw: Api.Message;
  mediaLoaded?: boolean;
}

export interface TvReaction {
  emoji: string;
  count: number;
  chosen: boolean;
}

export function peerKeyFromEntity(entity: TvEntity): string {
  if (entity instanceof Api.User) return `u${String(entity.id)}`;
  if (entity instanceof Api.Channel) return `c${String(entity.id)}`;
  if (entity instanceof Api.Chat) return `g${String(entity.id)}`;
  return 'x0';
}

export function peerKeyFromPeer(peer: Api.TypePeer | undefined): string | null {
  if (!peer) return null;
  if (peer instanceof Api.PeerUser) return `u${String(peer.userId)}`;
  if (peer instanceof Api.PeerChannel) return `c${String(peer.channelId)}`;
  if (peer instanceof Api.PeerChat) return `g${String(peer.chatId)}`;
  return null;
}

export function entityTitle(entity: TvEntity): string {
  if (entity instanceof Api.User) {
    if (entity.self) return 'Избранное';
    const name = [entity.firstName, entity.lastName].filter(Boolean).join(' ').trim();
    return name || (entity.username ? `@${entity.username}` : `Пользователь ${String(entity.id)}`);
  }
  if (entity instanceof Api.Chat) return entity.title || 'Группа';
  return entity.title || 'Канал';
}

export function mediaOf(message: Api.Message): TvMedia | null {
  // GramJS file metadata getters (notably duration/width) may throw for some
  // media attributes. A bad preview must never prevent the dialog list loading.
  try {
    const file = message.file;
    const size = file?.size !== undefined ? Number(file.size) : undefined;
    const duration = file?.duration !== undefined ? Number(file.duration) : undefined;
    const mime = file?.mimeType;
    const width = file?.width !== undefined ? Number(file.width) : undefined;
    const height = file?.height !== undefined ? Number(file.height) : undefined;
    const name = file?.name;

    if (message.photo) {
      return { kind: 'photo', size, mime: mime || 'image/jpeg', width, height };
    }
    if (message.video) {
      return { kind: 'video', duration, size, mime: mime || 'video/mp4', width, height };
    }
    if (message.videoNote) {
      return { kind: 'video', duration, size, mime: mime || 'video/mp4', width, height };
    }
    if (message.gif) {
      return { kind: 'gif', duration, size, mime: mime || 'video/mp4', width, height };
    }
    if (message.voice) {
      return { kind: 'voice', duration, size, mime: mime || 'audio/ogg' };
    }
    if (message.audio) {
      return { kind: 'audio', duration, size, mime, name };
    }
    if (message.sticker) {
      return { kind: 'sticker', size, mime, width, height };
    }
    if (message.document) {
      return { kind: 'document', size, mime, name };
    }
    if (message.media && !(message.media instanceof Api.MessageMediaEmpty)) {
      return { kind: 'other' };
    }
    return null;
  } catch {
    if (message.photo) return { kind: 'photo', mime: 'image/jpeg' };
    if (message.video || message.videoNote) return { kind: 'video', mime: 'video/mp4' };
    if (message.gif) return { kind: 'gif', mime: 'video/mp4' };
    if (message.voice) return { kind: 'voice', mime: 'audio/ogg' };
    if (message.audio) return { kind: 'audio' };
    if (message.sticker) return { kind: 'sticker' };
    if (message.document || message.media) return { kind: 'document' };
    return null;
  }
}

export function mediaLabel(media: TvMedia | null): string {
  if (!media) return '';
  switch (media.kind) {
    case 'photo':
      return 'Фото';
    case 'video':
      return media.duration ? `Видео · ${Math.floor(media.duration / 60)}:${String(Math.floor(media.duration % 60)).padStart(2, '0')}` : 'Видео';
    case 'gif':
      return 'GIF';
    case 'voice':
      return 'Голосовое сообщение';
    case 'audio':
      return 'Аудио';
    case 'sticker':
      return 'Стикер';
    case 'document':
      return media.name ? `Файл · ${media.name}` : 'Файл';
    default:
      return 'Медиа';
  }
}

export function isPlayable(media: TvMedia | null): boolean {
  return !!media && (media.kind === 'video' || media.kind === 'gif');
}

export function messagePreview(message: Api.Message | undefined): string {
  if (!message) return 'Нет сообщений';
  const text = (message.message ?? '').replace(/\s+/g, ' ').trim();
  if (text) return truncate(text, 110);
  const media = mediaOf(message);
  if (media) return mediaLabel(media);
  return 'Сообщение';
}

export function toTvMessage(message: Api.Message): TvMessage {
  const sender = message.sender;
  let senderName = message.postAuthor || undefined;
  if (sender instanceof Api.User) {
    senderName = sender.username ? `@${sender.username}` : entityTitle(sender);
  } else if (sender instanceof Api.Channel) {
    senderName = sender.username ? `@${sender.username}` : entityTitle(sender);
  }
  const recentReactions = message.reactions?.recentReactions ?? [];
  const reactions = (message.reactions?.results ?? [])
    .map((item) => {
      const reaction = item.reaction;
      const emoji = reaction instanceof Api.ReactionEmoji ? reaction.emoticon : '';
      if (!emoji) return null;
      const chosen =
        (item.chosenOrder !== undefined && item.chosenOrder !== null) ||
        recentReactions.some(
          (recent) => recent instanceof Api.MessagePeerReaction && recent.my &&
            recent.reaction instanceof Api.ReactionEmoji && recent.reaction.emoticon === emoji,
        );
      return { emoji, count: Number(item.count), chosen };
    })
    .filter((item): item is TvReaction => item !== null);
  return {
    id: message.id,
    date: message.date,
    text: message.message ?? '',
    out: !!message.out,
    senderName,
    replyToId: Number(message.replyTo?.replyToMsgId ?? 0) || undefined,
    replyToTopId: Number(message.replyTo?.replyToTopId ?? 0) || undefined,
    replyQuote: message.replyTo?.quoteText,
    reactions,
    media: mediaOf(message),
    raw: message,
  };
}

export function dialogSubtitle(dialog: TvDialog | null): string {
  if (!dialog) return '';
  if (dialog.isSaved) return 'ваши заметки';
  if (dialog.isUser) return dialog.entity instanceof Api.User && dialog.entity.bot ? 'бот' : 'личный чат';
  if (dialog.isGroup) {
    return dialog.participants ? `группа · ${dialog.participants} участников` : 'группа';
  }
  return dialog.participants ? `канал · ${dialog.participants} подписчиков` : 'канал';
}
