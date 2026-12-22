import { supabase } from '@/shared/services/supabase';
import { dispatchWebPushNotification } from '@/shared/services/webPushService';
import { sanitizeSafeUrl, validateUploadFile, validateUploadMagicBytes } from '@/shared/utils/security';

export interface ChatAttachment {
  type: 'image' | 'file';
  name: string;
  url: string;
  size?: string;
}

export interface ChatReplyInfo {
  id: string;
  sender_name: string;
  text: string;
}

export interface ParsedChatPayload {
  text: string;
  attachment?: ChatAttachment | null;
  replyTo?: ChatReplyInfo | null;
}

export const CHAT_COMMON_EMOJIS: string[] = [
  '😀', '😂', '😊', '😍', '🤩', '😎', '🤝', '👍', '👏', '🙌',
  '🙏', '💪', '🔥', '✨', '🎉', '❤️', '💯', '✅', '⚠️', '🚀',
  '📅', '⏰', '📌', '💼', '📋', '💬', '👀', '🤔', '😅', '😉',
];

/**
 * Converte e otimiza um arquivo de imagem para Base64 compacto (máx 1200px, JPEG 0.8)
 * garantindo salvamento direto no banco de dados com alta performance.
 */
export async function compressImageFile(file: File, maxWidth = 1200, maxHeight = 1200, quality = 0.82): Promise<ChatAttachment> {
  const validation = validateUploadFile(file, { mode: 'image', maxSizeBytes: 10 * 1024 * 1024 });
  if (!validation.valid) {
    throw new Error(validation.error || 'Apenas imagens seguras (PNG, JPG, WEBP ou GIF) são permitidas.');
  }

  const magicCheck = await validateUploadMagicBytes(file, { mode: 'image' });
  if (!magicCheck.valid) {
    throw new Error(magicCheck.error || 'Arquivo de imagem inválido ou formato adulterado.');
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        let width = img.width;
        let height = img.height;

        if (width > maxWidth || height > maxHeight) {
          if (width > height) {
            height = Math.round((height * maxWidth) / width);
            width = maxWidth;
          } else {
            width = Math.round((width * maxHeight) / height);
            height = maxHeight;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({
            type: 'image',
            name: file.name,
            url: e.target?.result as string,
            size: formatBytes(file.size),
          });
          return;
        }

        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', quality);

        const stringLength = dataUrl.length - 'data:image/jpeg;base64,'.length;
        const sizeInBytes = 4 * Math.ceil(stringLength / 3) * 0.562489633438344;

        resolve({
          type: 'image',
          name: file.name,
          url: dataUrl,
          size: formatBytes(sizeInBytes),
        });
      };
      img.onerror = () => {
        reject(new Error('Arquivo de imagem inválido ou corrompido.'));
      };
      img.src = e.target?.result as string;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

/**
 * Converte mensagem do banco de dados:
 * 1. Prioriza a coluna dedicada 'attachment' caso exista (suporta imagem + metadado replyTo)
 * 2. Faz fallback transparente caso tenha sido gravado no campo 'text'
 */
export function parseChatMessage(rawText: string, rawAttachment?: any | null): ParsedChatPayload {
  // 1. Se veio pela coluna dedicada 'attachment'
  if (rawAttachment) {
    if (typeof rawAttachment === 'object') {
      const hasAttachment = Boolean(rawAttachment.url);
      const replyTo = rawAttachment.replyTo || null;
      if (hasAttachment || replyTo) {
        return {
          text: rawText || '',
          attachment: hasAttachment
            ? {
                type: rawAttachment.type || 'image',
                name: rawAttachment.name || 'anexo',
                url: rawAttachment.url,
                size: rawAttachment.size,
              }
            : (rawAttachment.attachment || null),
          replyTo,
        };
      }
    }
    if (typeof rawAttachment === 'string' && rawAttachment.trim().startsWith('{')) {
      try {
        const parsedAtt = JSON.parse(rawAttachment);
        const hasAttachment = Boolean(parsedAtt.url);
        const replyTo = parsedAtt.replyTo || null;
        return {
          text: rawText || '',
          attachment: hasAttachment
            ? {
                type: parsedAtt.type || 'image',
                name: parsedAtt.name || 'anexo',
                url: parsedAtt.url,
                size: parsedAtt.size,
              }
            : (parsedAtt.attachment || null),
          replyTo,
        };
      } catch {}
    }
  }

  // 2. Se não veio em rawAttachment, verifica se está embutido no rawText
  if (!rawText) return { text: '' };

  const trimmed = rawText.trim();
  if (trimmed.startsWith('{') && (trimmed.includes('"attachment"') || trimmed.includes('"url"') || trimmed.includes('"replyTo"'))) {
    try {
      const parsed = JSON.parse(trimmed);
      return {
        text: parsed.text || '',
        attachment: parsed.attachment || null,
        replyTo: parsed.replyTo || null,
      };
    } catch {}
  }

  return { text: rawText };
}

/**
 * Serializa texto, anexo e resposta para formato de fallback
 */
export function serializeChatMessage(text: string, attachment?: ChatAttachment | null, replyTo?: ChatReplyInfo | null): string {
  if (!attachment && !replyTo) {
    return text.trim();
  }

  return JSON.stringify({
    text: text.trim(),
    ...(attachment
      ? {
          attachment: {
            type: attachment.type,
            name: attachment.name,
            url: attachment.url,
            size: attachment.size,
          },
        }
      : {}),
    ...(replyTo ? { replyTo } : {}),
  });
}

export interface ChatPushOptions {
  enabled?: boolean;
  groupName?: string | null;
  recipientIds?: string[];
  broadcastCompany?: boolean;
}

export interface ChatPushNotificationPayload {
  targetEmployeeIds: string[];
  broadcastCompany: boolean;
  title: string;
  body: string;
  url: string;
  tag: string;
  excludeSelf: true;
}

const CHAT_UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function formatChatPushBody(text: string, attachment?: ChatAttachment | null): string | null {
  const parsed = parseChatMessage(text, attachment);
  const cleanText = String(parsed.text || '').replace(/\s+/g, ' ').trim();
  const truncatedText =
    cleanText.length > 200 ? `${cleanText.slice(0, 199).trimEnd()}…` : cleanText;

  if (truncatedText && parsed.attachment) {
    const prefix = parsed.attachment.type === 'image' ? '📷 ' : '📎 ';
    return `${prefix}${truncatedText}`;
  }
  if (truncatedText) {
    return truncatedText;
  }
  if (parsed.attachment) {
    if (parsed.attachment.type === 'image') {
      return '📷 Enviou uma imagem';
    }
    const cleanName = String(parsed.attachment.name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    return cleanName ? `📎 Enviou um anexo: ${cleanName}` : '📎 Enviou um anexo';
  }
  return null;
}

/**
 * Monta o payload de Web Push externo para uma mensagem de chat (1-a-1 ou grupo),
 * garantindo exclusão do remetente, texto limpo (sem JSON/base64) e tag única.
 */
export function buildChatPushNotification(params: {
  sender_id: string;
  sender_name: string;
  text: string;
  attachment?: ChatAttachment | null;
  channel?: string;
  recipient_id?: string | null;
  push?: ChatPushOptions;
}): ChatPushNotificationPayload | null {
  if (params.push?.enabled === false || isSystemControlMessage(params)) {
    return null;
  }

  let targetEmployeeIds: string[] = [];
  let broadcastCompany = false;

  if (params.recipient_id) {
    if (CHAT_UUID_REGEX.test(params.recipient_id) && params.recipient_id !== params.sender_id) {
      targetEmployeeIds = [params.recipient_id];
    }
  } else if (Array.isArray(params.push?.recipientIds)) {
    targetEmployeeIds = Array.from(
      new Set(
        params.push.recipientIds
          .map((id) => String(id || '').trim())
          .filter((id) => CHAT_UUID_REGEX.test(id) && id !== params.sender_id)
      )
    );
  } else if (params.push?.broadcastCompany === true && CHAT_UUID_REGEX.test(params.sender_id)) {
    broadcastCompany = true;
  }

  if (targetEmployeeIds.length === 0 && !broadcastCompany) {
    return null;
  }

  const body = formatChatPushBody(params.text, params.attachment);
  if (!body) {
    return null;
  }

  const senderName = String(params.sender_name || '').trim() || 'Equipe Pontual';
  const cleanGroupName = String(params.push?.groupName || '').trim().replace(/^#+/, '');
  const title = (
    !params.recipient_id && cleanGroupName
      ? `${senderName} em #${cleanGroupName}`
      : `Nova mensagem de ${senderName}`
  ).slice(0, 140);

  const slug =
    getDisplayChatChannel(params.channel || 'chat')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 28) || 'msg';

  return {
    targetEmployeeIds,
    broadcastCompany,
    title,
    body,
    url: '/?open=chat',
    // Timestamp único evita que o navegador suprima alertas consecutivos (renotify padrão false no SW)
    tag: `pontual-chat-${slug}-${Date.now()}`.slice(0, 80),
    excludeSelf: true,
  };
}

/**
 * Salva a mensagem no Supabase priorizando a coluna dedicada 'attachment'.
 * Se a coluna 'attachment' não existir no banco do usuário ainda, faz o fallback
 * automático e salva no campo 'text' para nunca quebrar a experiência.
 */
export async function sendChatMessageToSupabase(params: {
  sender_id: string;
  sender_name: string;
  sender_role: string;
  sender_avatar: string;
  text: string;
  attachment?: ChatAttachment | null;
  replyTo?: ChatReplyInfo | null;
  channel?: string;
  recipient_id?: string | null;
  push?: ChatPushOptions;
}): Promise<{ error: any }> {
  let result: { error: any };

  // Se tem anexo ou resposta a uma mensagem específica, grava na coluna dedicada 'attachment'
  if (params.attachment || params.replyTo) {
    const combinedMeta = {
      ...(params.attachment ? params.attachment : {}),
      ...(params.replyTo ? { replyTo: params.replyTo } : {}),
    };
    const attachmentJson = JSON.stringify(combinedMeta);
    const firstTry = await supabase.from('messages').insert([
      {
        sender_id: params.sender_id,
        sender_name: params.sender_name,
        sender_role: params.sender_role,
        sender_avatar: params.sender_avatar,
        text: params.text.trim(),
        attachment: attachmentJson,
        channel: params.channel,
        recipient_id: params.recipient_id,
      }
    ]);

    if (!firstTry.error) {
      result = { error: null };
    } else {
      // Fallback: se a coluna attachment ainda não foi criada no banco
      const fallbackText = serializeChatMessage(params.text, params.attachment, params.replyTo);
      result = await supabase.from('messages').insert([
        {
          sender_id: params.sender_id,
          sender_name: params.sender_name,
          sender_role: params.sender_role,
          sender_avatar: params.sender_avatar,
          text: fallbackText,
          channel: params.channel,
          recipient_id: params.recipient_id,
        }
      ]);
    }
  } else {
    // Mensagem simples de texto
    result = await supabase.from('messages').insert([
      {
        sender_id: params.sender_id,
        sender_name: params.sender_name,
        sender_role: params.sender_role,
        sender_avatar: params.sender_avatar,
        text: params.text.trim(),
        channel: params.channel,
        recipient_id: params.recipient_id,
      }
    ]);
  }

  if (!result.error) {
    const pushPayload = buildChatPushNotification(params);
    if (pushPayload) {
      void dispatchWebPushNotification({
        ...(pushPayload.targetEmployeeIds.length === 1
          ? { targetEmployeeId: pushPayload.targetEmployeeIds[0] }
          : {}),
        ...(pushPayload.targetEmployeeIds.length > 0
          ? { targetEmployeeIds: pushPayload.targetEmployeeIds }
          : {}),
        ...(pushPayload.broadcastCompany ? { broadcastCompany: true } : {}),
        excludeSelf: true,
        title: pushPayload.title,
        body: pushPayload.body,
        url: pushPayload.url,
        tag: pushPayload.tag,
      });
    }
  }

  return result;
}

/**
 * Atualiza o texto de uma mensagem própria no Supabase
 */
export async function updateChatMessageInSupabase(messageId: string, newText: string): Promise<{ error: any }> {
  const { error } = await supabase
    .from('messages')
    .update({ text: newText.trim() })
    .eq('id', messageId);
  return { error };
}

/**
 * Exclui uma mensagem própria no Supabase
 */
export async function deleteChatMessageFromSupabase(messageId: string): Promise<{ error: any }> {
  const { error } = await supabase
    .from('messages')
    .delete()
    .eq('id', messageId);
  return { error };
}

export const PUBLIC_CHANNEL_MEMBER_TOKEN = '__PUBLIC__';

const LEGACY_DISCONTINUED_CHANNELS = new Set(['geral', 'escalas', 'gestao']);

/**
 * Normaliza a lista de membros de um canal vinda do Supabase (array JSONB, string JSON ou nulo).
 * Retorna `undefined` quando o valor está ausente/inválido e `string[]` quando era um array válido (mesmo vazio).
 */
export function normalizeChannelMembers(raw: unknown): string[] | undefined {
  if (raw == null) return undefined;
  if (Array.isArray(raw)) {
    const cleaned = Array.from(
      new Set(
        raw
          .map((item) => (typeof item === 'string' ? item.trim() : String(item ?? '').trim()))
          .filter(Boolean)
      )
    );
    return cleaned;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        return normalizeChannelMembers(parsed);
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

/**
 * Indica se o canal é um canal público da empresa (visível para todos os colaboradores + RH).
 * Mantém compatibilidade controlada APENAS para o canal legado `#Treinamentos Ao Vivo` (`grupo_treinamentos`)
 * caso registros antigos ainda não possuam o campo `members`.
 */
export function isPublicCompanyChannel(
  channel?: { id?: string; members?: unknown; visibility?: 'public' | 'private' } | null
): boolean {
  if (!channel) return false;
  if (channel.visibility === 'public') return true;
  const normalized = normalizeChannelMembers(channel.members);
  if (normalized?.includes(PUBLIC_CHANNEL_MEMBER_TOKEN)) return true;
  if (
    channel.id &&
    getDisplayChatChannel(channel.id) === 'grupo_treinamentos' &&
    (!normalized || normalized.length === 0)
  ) {
    return true;
  }
  return false;
}

/**
 * Regra Fail-Closed de acesso a canais/grupos do chat:
 * - Canais legados descontinuados (`geral`, `escalas`, `gestao`): sempre false.
 * - Canal público da empresa (`__PUBLIC__` ou legado `grupo_treinamentos` sem `members`): true.
 * - Qualquer outro grupo (`grupo_*`): true SOMENTE se `userId` estiver explicitamente em `members`.
 */
export function canUserAccessGroupChannel(
  channel: { id?: string; members?: unknown; visibility?: 'public' | 'private' } | null | undefined,
  userId?: string | null
): boolean {
  if (!channel || !channel.id) return false;
  const rawId = getDisplayChatChannel(channel.id);
  if (LEGACY_DISCONTINUED_CHANNELS.has(rawId)) return false;
  if (isPublicCompanyChannel(channel)) return true;
  if (!userId) return false;
  const normalized = normalizeChannelMembers(channel.members);
  return Boolean(normalized && normalized.length > 0 && normalized.includes(userId));
}

/**
 * Salva ou atualiza o canal/grupo e sua imagem no Supabase:
 * 1. Tenta salvar na tabela `chat_channels` (com ou sem a coluna `avatar`).
 * 2. Também persiste os metadados (incluindo a imagem em `attachment`) na tabela `messages`
 *    para garantir que a imagem do grupo sempre fique salva no banco mesmo sem migração extra.
 */
export async function saveChannelMetaToSupabase(params: {
  companyId?: string | null;
  channel: {
    id: string;
    name: string;
    desc: string;
    badge: string;
    members?: string[];
    avatar?: string;
  };
  sender: {
    id: string;
    name: string;
    role?: string;
    avatar?: string;
  };
  isNew?: boolean;
}): Promise<void> {
  const rawId = getDisplayChatChannel(params.channel.id);
  const scopedGroupId = getScopedChatChannel(params.companyId, rawId);
  const systemMetaScoped = getScopedChatChannel(params.companyId, 'system_meta');
  const normalizedMembers = normalizeChannelMembers(params.channel.members);
  const membersToPersist =
    normalizedMembers && normalizedMembers.length > 0 ? normalizedMembers : null;

  // 1. Tenta upsert com coluna avatar na tabela chat_channels
  try {
    const { error } = await supabase.from('chat_channels').upsert([
      {
        id: scopedGroupId,
        name: params.channel.name,
        description: params.channel.desc,
        badge: params.channel.badge,
        created_by: params.sender.name,
        members: membersToPersist,
        avatar: params.channel.avatar || null,
      }
    ]);
    // Se a coluna avatar ainda não existir no banco do cliente, salva sem avatar na tabela chat_channels
    if (error) {
      await supabase.from('chat_channels').upsert([
        {
          id: scopedGroupId,
          name: params.channel.name,
          description: params.channel.desc,
          badge: params.channel.badge,
          created_by: params.sender.name,
          members: membersToPersist,
        }
      ]);
    }
  } catch {}

  // 2. Persiste o metadado completo (com avatar na coluna attachment) na tabela messages para sincronização multi-conta garantida
  try {
    // Remove metadados anteriores do mesmo grupo nesta empresa para não acumular registros antigos
    await supabase
      .from('messages')
      .delete()
      .eq('channel', systemMetaScoped)
      .eq('recipient_id', `group_meta_id:${rawId}`);
  } catch {}

  try {
    const metaPayload = JSON.stringify({
      id: rawId,
      name: params.channel.name,
      desc: params.channel.desc,
      badge: params.channel.badge,
      members: membersToPersist || undefined,
      avatar: params.channel.avatar || undefined,
    });

    await supabase.from('messages').insert([
      {
        channel: systemMetaScoped,
        recipient_id: `group_meta_id:${rawId}`,
        attachment: metaPayload,
        text: '__group_meta__',
        sender_id: 'system_meta',
        sender_name: params.sender.name,
        sender_role: params.sender.role || 'Gestão',
        sender_avatar: params.sender.avatar || '',
      }
    ]);
  } catch {}
}

/**
 * Identifica mensagens internas de controle/metadados de grupos para ocultá-las do feed de conversa
 */
export function isSystemControlMessage(msg: {
  recipient_id?: string | null;
  text?: string | null;
  channel?: string | null;
  sender_id?: string | null;
}): boolean {
  if (!msg) return false;
  const r = msg.recipient_id || '';
  const t = (msg.text || '').trim();
  const c = msg.channel || '';
  return (
    msg.sender_id === 'system_meta' ||
    r.startsWith('group_deleted:') ||
    r.startsWith('group_meta:') ||
    r.startsWith('group_meta_id:') ||
    t.startsWith('🎉 Novo grupo criado') ||
    t.startsWith('🖼️ Configurações do grupo') ||
    t.startsWith('🗑️ O grupo #') ||
    t === '__group_meta__' ||
    c.endsWith('__system_meta')
  );
}

/**
 * Extrai metadados de grupo a partir de uma linha da tabela `messages` (compatível com formato novo `group_meta_id:` + `attachment` e legado `group_meta:`)
 */
export function extractGroupMetaFromMessage(msg: { channel?: string; recipient_id?: string | null; attachment?: string | null; text?: string | null }): {
  id: string;
  name?: string;
  desc?: string;
  badge?: string;
  members?: string[];
  avatar?: string;
} | null {
  if (!msg.recipient_id) return null;

  if (msg.recipient_id.startsWith('group_meta_id:')) {
    const rawId = getDisplayChatChannel(msg.recipient_id.replace('group_meta_id:', ''));
    if (msg.attachment) {
      try {
        const parsed = typeof msg.attachment === 'string' ? JSON.parse(msg.attachment) : msg.attachment;
        return {
          id: getDisplayChatChannel(parsed.id || rawId),
          name: parsed.name,
          desc: parsed.desc,
          badge: parsed.badge,
          members: normalizeChannelMembers(parsed.members),
          avatar: parsed.avatar || undefined,
        };
      } catch {}
    }
    return { id: rawId };
  }

  if (msg.recipient_id.startsWith('group_meta:')) {
    try {
      const parsed = JSON.parse(msg.recipient_id.replace('group_meta:', ''));
      const rawId = getDisplayChatChannel(parsed.id || msg.channel || '');
      if (!rawId) return null;
      return {
        id: rawId,
        name: parsed.name,
        desc: parsed.desc,
        badge: parsed.badge,
        members: normalizeChannelMembers(parsed.members),
        avatar: parsed.avatar || undefined,
      };
    } catch {}
  }

  return null;
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + (sizes[i] || 'MB');
}

/**
 * Retorna o canal do banco isolado por empresa/inquilino (multi-tenant).
 * Evita vazamento de histórico e mensagens entre empresas diferentes ou contas recém-cadastradas.
 */
export function getScopedChatChannel(companyId?: string | null, rawChannel: string = 'geral'): string {
  const cleanCompany = (companyId || 'demo').replace(/[^a-zA-Z0-9_-]/g, '_');
  const cleanChan = (rawChannel || 'geral').trim();
  if (cleanChan.startsWith(`cmp_${cleanCompany}__`)) return cleanChan;
  return `cmp_${cleanCompany}__${cleanChan}`;
}

/**
 * Retorna o canal de mensagem privada 1-a-1 isolado por empresa e pelo par ordenado de participantes.
 * Desta forma ambos os participantes sempre entram no mesmo canal seguro.
 */
export function getScopedDirectChannel(companyId?: string | null, user1Id?: string | null, user2Id?: string | null): string {
  const u1 = (user1Id || 'user_a').trim();
  const u2 = (user2Id || 'user_b').trim();
  const pair = [u1, u2].sort().join('_');
  const cleanCompany = (companyId || '').replace(/[^a-zA-Z0-9_-]/g, '_');
  return cleanCompany ? `cmp_${cleanCompany}__direct_${pair}` : `direct_${pair}`;
}

/**
 * Extrai o nome amigável do canal a partir de um canal isolado (ex: cmp_xxx__geral -> geral).
 */
export function getDisplayChatChannel(scopedChannel: string): string {
  if (!scopedChannel) return 'geral';
  if (scopedChannel.includes('__')) {
    const parts = scopedChannel.split('__');
    return parts.slice(1).join('__');
  }
  return scopedChannel;
}

/**
 * Retorna a chave do localStorage para registrar o último momento em que o usuário leu as mensagens.
 */
export function getChatLastReadStorageKey(companyId?: string | null, userId?: string | null): string {
  const cleanCompany = (companyId || 'demo').replace(/[^a-zA-Z0-9_-]/g, '_');
  const cleanUser = (userId || 'anon').replace(/[^a-zA-Z0-9_-]/g, '_');
  return `pontuall_chat_last_read_${cleanCompany}_${cleanUser}`;
}

/**
 * Lê o timestamp (ISO) da última leitura do chat pelo usuário nesta empresa.
 */
export function getChatLastReadTimestamp(companyId?: string | null, userId?: string | null): string | null {
  try {
    const key = getChatLastReadStorageKey(companyId, userId);
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * Salva o timestamp (ISO) da leitura do chat pelo usuário nesta empresa.
 */
export function setChatLastReadTimestamp(companyId?: string | null, userId?: string | null, timestamp?: string): void {
  try {
    const key = getChatLastReadStorageKey(companyId, userId);
    const ts = timestamp || new Date().toISOString();
    localStorage.setItem(key, ts);
  } catch {}
}

/**
 * Verifica se uma mensagem recebida do Supabase pertence ao escopo desta empresa
 * e deve ser contabilizada como não lida pelo usuário ativo.
 */
export function isMessageRelevantForUser(
  msg: { channel?: string; sender_id?: string; recipient_id?: string; text?: string },
  userId?: string | null,
  companyId?: string | null,
  allowedGroupIds?: ReadonlySet<string> | null
): boolean {
  if (!msg || !userId) return false;

  // Mensagens enviadas pelo próprio usuário logado não contam como não lidas
  if (msg.sender_id === userId) return false;

  // Metadados de exclusão ou criação de grupos não são mensagens de bate-papo
  if (isSystemControlMessage(msg)) {
    return false;
  }

  const channel = (msg.channel || '').trim();
  const cleanCompany = (companyId || 'demo').replace(/[^a-zA-Z0-9_-]/g, '_');
  const expectedPrefix = `cmp_${cleanCompany}__`;

  // Bloqueia mensagens explícitas de outra empresa/tenant, mesmo em direct ou por recipient_id
  if (channel.startsWith('cmp_') && !channel.startsWith(expectedPrefix)) {
    return false;
  }

  // Mensagens direcionadas explicitamente ao usuário (1 a 1)
  if (msg.recipient_id === userId) {
    return true;
  }

  // Se for mensagem direta 1-a-1: direct_id1_id2 ou cmp_xxx__direct_id1_id2
  if (channel.includes('direct_')) {
    const parts = channel.split('direct_')[1] || '';
    const participants = parts.split('_');
    return participants.includes(userId) || msg.recipient_id === userId;
  }

  // Se for canal de grupo criado na empresa:
  const rawChan = getDisplayChatChannel(channel);

  // Canais padrão antigos (#geral, #escalas, #gestao) foram descontinuados
  if (LEGACY_DISCONTINUED_CHANNELS.has(rawChan)) {
    return false;
  }

  if (rawChan.startsWith('grupo_')) {
    try {
      const deletedStr = localStorage.getItem(`pontuall_deleted_channels_${cleanCompany}`);
      if (deletedStr) {
        const deletedList: string[] = JSON.parse(deletedStr);
        if (deletedList.includes(rawChan) || deletedList.includes(channel)) return false;
      }
    } catch {}

    if (allowedGroupIds != null) {
      return allowedGroupIds.has(rawChan) || allowedGroupIds.has(channel);
    }

    try {
      const savedStr = localStorage.getItem(`pontuall_team_channels_${cleanCompany}`);
      if (savedStr) {
        const savedChannels: any[] = JSON.parse(savedStr);
        const found = savedChannels.find(
          (c: any) =>
            c.id === rawChan ||
            c.id === channel ||
            getDisplayChatChannel(String(c.id || '')) === rawChan
        );
        if (found) {
          return canUserAccessGroupChannel(found, userId);
        }
      }
    } catch {}

    // Fail-Closed: grupo desconhecido não gera badge de não lida (apenas canal público legado `grupo_treinamentos`)
    return isPublicCompanyChannel({ id: rawChan });
  }

  if (channel.startsWith(expectedPrefix)) {
    return true;
  }

  return false;
}

export type ChatInlineSegment =
  | { type: 'text'; value: string }
  | { type: 'bold'; value: string }
  | { type: 'link'; value: string; href: string };

const CHAT_INLINE_TOKEN_REGEX = /(https?:\/\/[^\s<>]+|\*([^*\n]+)\*)/g;

/**
 * Converte texto de mensagem do chat em segmentos estruturados seguros (texto, negrito *...* e links http/https)
 * preservando quebras de linha e evitando renderização HTML insegura (XSS).
 */
export function parseChatFormattedLines(rawText: string): ChatInlineSegment[][] {
  if (!rawText) return [];
  const normalized = String(rawText).replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');

  return lines.map((line, lineIndex) => {
    const prevLine = lineIndex > 0 ? lines[lineIndex - 1] : '';
    const isEnrollLinkLine = /inscreva-se no pontuall?:/i.test(prevLine);
    const segments: ChatInlineSegment[] = [];
    let lastIndex = 0;

    CHAT_INLINE_TOKEN_REGEX.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = CHAT_INLINE_TOKEN_REGEX.exec(line)) !== null) {
      if (match.index > lastIndex) {
        segments.push({ type: 'text', value: line.slice(lastIndex, match.index) });
      }

      const fullMatch = match[0];
      const boldContent = match[2];

      if (boldContent !== undefined) {
        segments.push({ type: 'bold', value: boldContent });
      } else {
        let candidateUrl = fullMatch;
        let trailing = '';
        const trailMatch = candidateUrl.match(/([.,);:\]]+)$/);
        if (trailMatch) {
          trailing = trailMatch[1];
          candidateUrl = candidateUrl.slice(0, -trailing.length);
        }

        const safeHref = sanitizeSafeUrl(candidateUrl, { fallback: '' });
        if (safeHref && /^https?:\/\//i.test(safeHref)) {
          const isStandaloneLine = line.trim() === fullMatch;
          const label =
            isEnrollLinkLine && isStandaloneLine ? 'Acessar plataforma' : candidateUrl;
          segments.push({ type: 'link', value: label, href: safeHref });
        } else {
          segments.push({ type: 'text', value: candidateUrl });
        }

        if (trailing) {
          segments.push({ type: 'text', value: trailing });
        }
      }

      lastIndex = match.index + fullMatch.length;
    }

    if (lastIndex < line.length) {
      segments.push({ type: 'text', value: line.slice(lastIndex) });
    }

    return segments;
  });
}
