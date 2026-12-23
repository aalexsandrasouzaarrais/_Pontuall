import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/shared/services/supabase';
import { Employee } from '@/types';
import {
  canUserAccessGroupChannel,
  extractGroupMetaFromMessage,
  getChatLastReadTimestamp,
  getDisplayChatChannel,
  setChatLastReadTimestamp,
  isMessageRelevantForUser,
  normalizeChannelMembers,
} from '@/shared/utils/chatUtils';
import { quotePostgrestValue } from '@/shared/utils/security';

interface UseUnreadChatCountOptions {
  activeEmployee?: Employee | null;
  isChatOpen?: boolean;
}

export function useUnreadChatCount({ activeEmployee, isChatOpen = false }: UseUnreadChatCountOptions) {
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const isChatOpenRef = useRef(isChatOpen);
  isChatOpenRef.current = isChatOpen;
  const allowedGroupIdsRef = useRef<Set<string> | null>(null);

  const resetUnreadCount = useCallback(() => {
    if (!activeEmployee?.id) return;
    const now = new Date().toISOString();
    setChatLastReadTimestamp(activeEmployee.companyId, activeEmployee.id, now);
    setUnreadCount(0);
  }, [activeEmployee?.companyId, activeEmployee?.id]);

  // Se o chat foi aberto, zera imediatamente o contador
  useEffect(() => {
    if (isChatOpen) {
      resetUnreadCount();
    }
  }, [isChatOpen, resetUnreadCount]);

  // Busca e sincronização do contador de mensagens não lidas
  useEffect(() => {
    if (!activeEmployee?.id) {
      allowedGroupIdsRef.current = null;
      setUnreadCount(0);
      return;
    }

    const companyId = activeEmployee.companyId;
    const userId = activeEmployee.id;
    const cleanCompany = (companyId || 'demo').replace(/[^a-zA-Z0-9_-]/g, '_');
    const prefix = `cmp_${cleanCompany}__`;
    allowedGroupIdsRef.current = null;

    // Se ainda não abriu o chat nesta máquina, busca mensagens recentes das últimas 48h
    const currentLastRead = getChatLastReadTimestamp(companyId, userId) || new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();

    const syncAllowedGroups = async (): Promise<Set<string>> => {
      const deletedIds = new Set<string>();
      const channelMap = new Map<string, { id: string; members?: string[] }>();

      try {
        const deletedStr = localStorage.getItem(`pontuall_deleted_channels_${cleanCompany}`);
        if (deletedStr) {
          const parsedDel = JSON.parse(deletedStr);
          if (Array.isArray(parsedDel)) {
            parsedDel.forEach((id) => {
              if (typeof id === 'string' && id.trim()) {
                deletedIds.add(getDisplayChatChannel(id));
              }
            });
          }
        }
      } catch {}

      try {
        const savedStr = localStorage.getItem(`pontuall_team_channels_${cleanCompany}`);
        if (savedStr) {
          const parsedSaved = JSON.parse(savedStr);
          if (Array.isArray(parsedSaved)) {
            parsedSaved.forEach((c: any) => {
              if (!c?.id) return;
              const rawId = getDisplayChatChannel(String(c.id));
              if (!deletedIds.has(rawId)) {
                channelMap.set(rawId, {
                  id: rawId,
                  members: normalizeChannelMembers(c.members),
                });
              }
            });
          }
        }
      } catch {}

      try {
        const { data: delMsgs } = await supabase
          .from('messages')
          .select('recipient_id')
          .like('channel', `${prefix}%`)
          .like('recipient_id', 'group_deleted:%');

        if (delMsgs) {
          delMsgs.forEach((d: any) => {
            if (typeof d?.recipient_id === 'string') {
              const delId = getDisplayChatChannel(d.recipient_id.replace('group_deleted:', ''));
              deletedIds.add(delId);
              channelMap.delete(delId);
            }
          });
        }
      } catch {}

      try {
        const { data: dbChannels } = await supabase
          .from('chat_channels')
          .select('id, members')
          .like('id', `${prefix}%`);

        if (dbChannels) {
          dbChannels.forEach((ch: any) => {
            if (!ch?.id) return;
            const rawId = getDisplayChatChannel(String(ch.id));
            if (deletedIds.has(rawId)) return;
            channelMap.set(rawId, {
              id: rawId,
              members: normalizeChannelMembers(ch.members),
            });
          });
        }
      } catch {}

      try {
        const { data: metaRows } = await supabase
          .from('messages')
          .select('channel, recipient_id, attachment, text')
          .eq('channel', `${prefix}system_meta`)
          .order('created_at', { ascending: true });

        if (metaRows) {
          metaRows.forEach((row: any) => {
            const meta = extractGroupMetaFromMessage(row);
            if (!meta?.id) return;
            const rawId = getDisplayChatChannel(meta.id);
            if (deletedIds.has(rawId)) return;
            const existing = channelMap.get(rawId);
            const normalizedMetaMembers = normalizeChannelMembers(meta.members);
            channelMap.set(rawId, {
              id: rawId,
              members:
                normalizedMetaMembers !== undefined ? normalizedMetaMembers : existing?.members,
            });
          });
        }
      } catch {}

      const allowed = new Set<string>();
      channelMap.forEach((chan) => {
        if (deletedIds.has(chan.id)) return;
        if (canUserAccessGroupChannel(chan, userId)) {
          allowed.add(chan.id);
          allowed.add(`${prefix}${chan.id}`);
        }
      });

      // Mantém canal público legado `grupo_treinamentos` acessível mesmo antes da primeira sincronização do banco
      if (!deletedIds.has('grupo_treinamentos') && !channelMap.has('grupo_treinamentos')) {
        if (canUserAccessGroupChannel({ id: 'grupo_treinamentos' }, userId)) {
          allowed.add('grupo_treinamentos');
          allowed.add(`${prefix}grupo_treinamentos`);
        }
      }

      allowedGroupIdsRef.current = allowed;
      return allowed;
    };

    const fetchUnread = async () => {
      // Se o chat estiver com o foco ativo neste instante, mantém em 0
      if (isChatOpenRef.current) {
        setUnreadCount(0);
        return;
      }

      const lastReadTs = getChatLastReadTimestamp(companyId, userId) || currentLastRead;

      try {
        const allowedGroups = await syncAllowedGroups();
        const qPrefix = quotePostgrestValue(`${prefix}%`);
        const qDirectLike = quotePostgrestValue(`%direct_%${userId}%`);
        const qUserId = quotePostgrestValue(userId);
        const { data, error } = await supabase
          .from('messages')
          .select('id, channel, sender_id, recipient_id, text, created_at')
          .neq('sender_id', userId)
          .gt('created_at', lastReadTs)
          .or(`channel.like.${qPrefix},channel.like.${qDirectLike},recipient_id.eq.${qUserId}`);

        if (!error && data) {
          const relevant = data.filter((msg) =>
            isMessageRelevantForUser(msg, userId, companyId, allowedGroups)
          );
          setUnreadCount(relevant.length);
        }
      } catch (err) {
        console.error('Erro ao verificar mensagens não lidas:', err);
      }
    };

    fetchUnread();

    // Sincronização em tempo real via Supabase Realtime
    const channelName = `realtime_unread_${userId}_${Date.now()}`;
    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages' },
        (payload) => {
          const newMsg = payload.new as any;
          const recId = typeof newMsg?.recipient_id === 'string' ? newMsg.recipient_id : '';
          if (
            recId.startsWith('group_meta_id:') ||
            recId.startsWith('group_meta:') ||
            recId.startsWith('group_deleted:')
          ) {
            void syncAllowedGroups();
            return;
          }
          if (isMessageRelevantForUser(newMsg, userId, companyId, allowedGroupIdsRef.current)) {
            if (isChatOpenRef.current) {
              // Usuário já está com o chat aberto lendo
              resetUnreadCount();
            } else {
              setUnreadCount((prev) => prev + 1);
            }
          }
        }
      )
      .subscribe();

    // Polling de backup a cada 10s e ao focar a janela
    const interval = setInterval(fetchUnread, 10000);
    const handleFocus = () => fetchUnread();
    window.addEventListener('focus', handleFocus);

    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', handleFocus);
      supabase.removeChannel(channel);
    };
  }, [activeEmployee?.id, activeEmployee?.companyId, resetUnreadCount]);

  return {
    unreadCount,
    resetUnreadCount,
  };
}
