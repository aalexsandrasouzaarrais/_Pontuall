import { describe, it, expect, vi } from 'vitest';

vi.mock('@/shared/services/supabase', () => ({
  supabase: {
    from: vi.fn(),
  },
}));

import {
  getScopedChatChannel,
  getScopedDirectChannel,
  getDisplayChatChannel,
  getChatLastReadStorageKey,
  isSystemControlMessage,
  isMessageRelevantForUser,
} from '@/shared/utils/chatUtils';

describe('Fase C — Chat Multi-Tenant Isolation & Helpers', () => {
  it('escapa corretamente canais de grupo por empresa e extrai o nome de exibição', () => {
    const scoped = getScopedChatChannel('11111111-1111-1111-1111-111111111111', 'grupo_123');
    expect(scoped).toBe('cmp_11111111-1111-1111-1111-111111111111__grupo_123');
    expect(getDisplayChatChannel(scoped)).toBe('grupo_123');

    // Não duplica prefixo se já estiver escopado
    expect(getScopedChatChannel('11111111-1111-1111-1111-111111111111', scoped)).toBe(scoped);
  });

  it('isola canais diretos 1-a-1 por empresa e ordena os participantes de forma simétrica', () => {
    const c1 = getScopedDirectChannel('comp-A', 'user-2', 'user-1');
    const c2 = getScopedDirectChannel('comp-A', 'user-1', 'user-2');
    const cOtherTenant = getScopedDirectChannel('comp-B', 'user-1', 'user-2');

    expect(c1).toBe('cmp_comp-A__direct_user-1_user-2');
    expect(c2).toBe(c1);
    expect(cOtherTenant).toBe('cmp_comp-B__direct_user-1_user-2');
    expect(cOtherTenant).not.toBe(c1);
    expect(getScopedDirectChannel(undefined, 'user-1', 'user-2')).toBe('direct_user-1_user-2');
  });

  it('bloqueia mensagens de outro tenant mesmo quando recipient_id ou direct_ referenciam o usuário', () => {
    const userId = 'user-1';
    const companyA = 'comp-A';

    expect(
      isMessageRelevantForUser(
        {
          channel: 'cmp_comp-B__direct_user-1_user-9',
          sender_id: 'user-9',
          recipient_id: userId,
          text: 'Mensagem de outro tenant',
        },
        userId,
        companyA
      )
    ).toBe(false);

    expect(
      isMessageRelevantForUser(
        {
          channel: 'cmp_comp-B__grupo_999',
          sender_id: 'user-9',
          recipient_id: undefined,
          text: 'Grupo de outro tenant',
        },
        userId,
        companyA
      )
    ).toBe(false);
  });

  it('filtra mensagens próprias e mensagens técnicas de controle de grupo', () => {
    const userId = 'user-1';
    const companyA = 'comp-A';

    expect(
      isMessageRelevantForUser(
        {
          channel: 'cmp_comp-A__grupo_1',
          sender_id: userId,
          text: 'Minha mensagem',
        },
        userId,
        companyA
      )
    ).toBe(false);

    const ctrlMsg = {
      channel: 'cmp_comp-A__system_meta',
      sender_id: 'system_meta',
      recipient_id: 'group_meta_id:grupo_1',
      text: '__group_meta__',
    };
    expect(isSystemControlMessage(ctrlMsg)).toBe(true);
    expect(isMessageRelevantForUser(ctrlMsg, userId, companyA)).toBe(false);

    expect(
      isMessageRelevantForUser(
        {
          channel: 'cmp_comp-A__direct_user-1_user-2',
          sender_id: 'user-2',
          recipient_id: userId,
          text: 'Bom dia!',
        },
        userId,
        companyA
      )
    ).toBe(true);
  });

  it('mantém padrão unificado da chave de última leitura no localStorage', () => {
    expect(getChatLastReadStorageKey('comp-A', 'user-1')).toBe('pontuall_chat_last_read_comp-A_user-1');
  });
});
