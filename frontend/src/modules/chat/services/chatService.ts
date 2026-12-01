import { supabase } from '@/shared/services/supabase';
import { quotePostgrestValue } from '@/shared/utils/security';
import { getScopedChatChannel, getScopedDirectChannel } from '@/shared/utils/chatUtils';

/**
 * Busca mensagens diretas recentes recebidas pelo colaborador para contagem de não lidas.
 */
export async function fetchRecentDirectMessagesSupabase(params: {
  companyKey: string;
  userId: string;
  sinceIso: string;
}): Promise<any[]> {
  try {
    const qSelf = quotePostgrestValue(params.userId);
    const qScopedDirectLike = quotePostgrestValue(`cmp_${params.companyKey}__direct_%${params.userId}%`);
    const qLegacyDirectLike = quotePostgrestValue(`direct_%${params.userId}%`);
    const { data } = await supabase
      .from('messages')
      .select('channel, sender_id, recipient_id, text, created_at')
      .or(`recipient_id.eq.${qSelf},channel.like.${qScopedDirectLike},channel.like.${qLegacyDirectLike}`)
      .neq('sender_id', params.userId)
      .gt('created_at', params.sinceIso);
    return data || [];
  } catch {
    return [];
  }
}

/**
 * Busca avisos de exclusão de grupos desta empresa para sincronizar canais entre sessões.
 */
export async function fetchDeletedGroupNoticesSupabase(companyKey: string): Promise<any[]> {
  try {
    const companyChannelsLike = `cmp_${companyKey}__%`;
    const { data } = await supabase
      .from('messages')
      .select('channel, recipient_id, text')
      .like('channel', companyChannelsLike)
      .or('recipient_id.like.group_deleted:%,text.like.🗑️ O grupo #%');
    return data || [];
  } catch {
    return [];
  }
}

/**
 * Lista os canais corporativos registrados na tabela chat_channels para a empresa.
 */
export async function fetchCompanyChatChannelsSupabase(
  companyKey: string
): Promise<{ data: any[] | null; error: any }> {
  try {
    const companyChannelsLike = `cmp_${companyKey}__%`;
    const { data, error } = await supabase
      .from('chat_channels')
      .select('*')
      .like('id', companyChannelsLike);
    return { data: data || null, error };
  } catch (error) {
    return { data: null, error };
  }
}

/**
 * Lista mensagens de metadados e avatares de grupos da empresa.
 */
export async function fetchGroupMetaMessagesSupabase(params: {
  companyId?: string | null;
  companyKey: string;
}): Promise<any[]> {
  try {
    const companyPrefix = `cmp_${params.companyKey}__`;
    const systemMetaScoped = getScopedChatChannel(params.companyId || undefined, 'system_meta');
    const groupPrefix = `${companyPrefix}grupo_%`;
    const { data } = await supabase
      .from('messages')
      .select('channel, recipient_id, attachment, text')
      .or(
        `channel.eq.${quotePostgrestValue(systemMetaScoped)},and(channel.like.${quotePostgrestValue(groupPrefix)},recipient_id.like.group_meta%)`
      )
      .order('created_at', { ascending: true });
    return data || [];
  } catch {
    return [];
  }
}

/**
 * Busca mensagens da conversa ativa (canal/grupo ou conversa direta entre dois usuários).
 */
export async function fetchConversationMessagesSupabase(params: {
  mode: 'direct' | 'group';
  companyId?: string | null;
  currentUserId?: string;
  targetEmployeeId?: string;
  channel: string;
}): Promise<{ data: any[] | null; error: any }> {
  try {
    let query = supabase.from('messages').select('*');

    if (params.mode === 'direct' && params.currentUserId && params.targetEmployeeId) {
      const pair = [params.currentUserId, params.targetEmployeeId].sort().join('_');
      const scopedDirect = getScopedDirectChannel(
        params.companyId || undefined,
        params.currentUserId,
        params.targetEmployeeId
      );
      const legacyDirect = `direct_${pair}`;
      const qScopedDirect = quotePostgrestValue(scopedDirect);
      const qLegacyDirect = quotePostgrestValue(legacyDirect);
      const qSelf = quotePostgrestValue(params.currentUserId);
      const qOther = quotePostgrestValue(params.targetEmployeeId);
      query = query.or(
        `channel.eq.${qScopedDirect},channel.eq.${qLegacyDirect},and(sender_id.eq.${qSelf},recipient_id.eq.${qOther}),and(sender_id.eq.${qOther},recipient_id.eq.${qSelf})`
      );
    } else {
      query = query.eq('channel', params.channel);
    }

    const { data, error } = await query.order('created_at', { ascending: true });
    return { data: data || null, error };
  } catch (error) {
    return { data: null, error };
  }
}

/**
 * Registra assinatura Realtime na tabela messages e retorna função de limpeza segura.
 */
export function subscribeChatMessagesRealtime(
  subscriptionId: string,
  onPayload: (payload: any) => void
): () => void {
  const channel = supabase
    .channel(subscriptionId)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'messages' },
      onPayload
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}

/**
 * Exclui um grupo corporativo do chat e registra aviso auditável para sincronização.
 */
export async function deleteChatGroupSupabase(params: {
  companyId?: string | null;
  groupId: string;
  groupName: string;
  actorId: string;
  actorName: string;
  actorRole: string;
  actorAvatar?: string;
}): Promise<void> {
  const scopedGroupId = getScopedChatChannel(params.companyId || undefined, params.groupId);
  const systemMetaScoped = getScopedChatChannel(params.companyId || undefined, 'system_meta');

  try {
    await supabase.from('messages').delete().eq('channel', scopedGroupId);
    await supabase
      .from('messages')
      .delete()
      .eq('channel', systemMetaScoped)
      .eq('recipient_id', `group_meta_id:${params.groupId}`);
  } catch {}

  try {
    await supabase.from('chat_channels').delete().eq('id', scopedGroupId);
  } catch {}

  try {
    await supabase.from('messages').insert([
      {
        channel: getScopedChatChannel(params.companyId || undefined, 'geral'),
        text: `🗑️ O grupo #${params.groupName} foi excluído por ${params.actorName}.`,
        recipient_id: `group_deleted:${params.groupId}`,
        sender_id: params.actorId,
        sender_name: params.actorName,
        sender_role: params.actorRole,
        sender_avatar: params.actorAvatar || '',
      },
    ]);
  } catch {}
}
