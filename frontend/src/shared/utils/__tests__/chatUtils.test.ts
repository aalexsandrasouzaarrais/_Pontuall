import { describe, it, expect, vi, beforeEach } from 'vitest';

const { insertMock, fromMock, dispatchWebPushMock } = vi.hoisted(() => {
  const insert = vi.fn().mockResolvedValue({ error: null });
  const from = vi.fn(() => ({ insert }));
  const dispatch = vi.fn().mockResolvedValue(true);
  return { insertMock: insert, fromMock: from, dispatchWebPushMock: dispatch };
});

vi.mock('@/shared/services/supabase', () => ({
  supabase: {
    from: fromMock,
  },
}));

vi.mock('@/shared/services/webPushService', () => ({
  dispatchWebPushNotification: dispatchWebPushMock,
}));

import {
  buildChatPushNotification,
  getScopedChatChannel,
  getScopedDirectChannel,
  getDisplayChatChannel,
  getChatLastReadStorageKey,
  isSystemControlMessage,
  isMessageRelevantForUser,
  parseChatFormattedLines,
  sendChatMessageToSupabase,
} from '@/shared/utils/chatUtils';

const UUID_SENDER = '11111111-1111-4111-8111-111111111111';
const UUID_RECIPIENT = '22222222-2222-4222-8222-222222222222';
const UUID_THIRD = '33333333-3333-4333-8333-333333333333';

describe('Fase C — Chat Multi-Tenant Isolation & Helpers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    insertMock.mockResolvedValue({ error: null });
  });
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

  it('monta payload de push para chat direto 1-a-1 com URL do chat e tag única', () => {
    const payload = buildChatPushNotification({
      sender_id: UUID_SENDER,
      sender_name: 'Ana Silva',
      text: '  Olá, tudo bem?  ',
      channel: 'cmp_comp__direct_1_2',
      recipient_id: UUID_RECIPIENT,
      push: { enabled: true },
    });

    expect(payload).not.toBeNull();
    expect(payload).toMatchObject({
      targetEmployeeIds: [UUID_RECIPIENT],
      broadcastCompany: false,
      title: 'Nova mensagem de Ana Silva',
      body: 'Olá, tudo bem?',
      url: '/?open=chat',
      excludeSelf: true,
    });
    expect(payload?.tag).toMatch(/^pontual-chat-direct_1_2-\d+$/);
  });

  it('monta push para grupo fechado excluindo o remetente e formatando nome do canal', () => {
    const payload = buildChatPushNotification({
      sender_id: UUID_SENDER,
      sender_name: 'Carlos Gestor',
      text: 'Reunião às 14h',
      channel: 'cmp_comp__grupo_99',
      recipient_id: null,
      push: {
        enabled: true,
        groupName: 'plantao-noite',
        recipientIds: [UUID_SENDER, UUID_RECIPIENT, UUID_THIRD, UUID_RECIPIENT],
      },
    });

    expect(payload).toMatchObject({
      targetEmployeeIds: [UUID_RECIPIENT, UUID_THIRD],
      broadcastCompany: false,
      title: 'Carlos Gestor em #plantao-noite',
      body: 'Reunião às 14h',
      url: '/?open=chat',
      excludeSelf: true,
    });
  });

  it('usa broadcastCompany para grupo aberto com remetente UUID e ignora remetente demo não-UUID', () => {
    const openGroup = buildChatPushNotification({
      sender_id: UUID_SENDER,
      sender_name: 'Ana Silva',
      text: 'Bom dia equipe!',
      channel: 'cmp_comp__grupo_geral',
      recipient_id: null,
      push: {
        enabled: true,
        groupName: 'geral',
        broadcastCompany: true,
      },
    });

    expect(openGroup).toMatchObject({
      targetEmployeeIds: [],
      broadcastCompany: true,
      title: 'Ana Silva em #geral',
      body: 'Bom dia equipe!',
    });

    const demoSender = buildChatPushNotification({
      sender_id: 'gestor',
      sender_name: 'Gestor Demo',
      text: 'Teste demo',
      channel: 'cmp_demo__grupo_geral',
      recipient_id: null,
      push: {
        enabled: true,
        groupName: 'geral',
        broadcastCompany: true,
      },
    });
    expect(demoSender).toBeNull();
  });

  it('formata prévia limpa para imagens, anexos e fallback JSON sem vazar base64', () => {
    const imgOnly = buildChatPushNotification({
      sender_id: UUID_SENDER,
      sender_name: 'Ana Silva',
      text: '',
      attachment: {
        type: 'image',
        name: 'escala.jpg',
        url: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
      },
      recipient_id: UUID_RECIPIENT,
    });
    expect(imgOnly?.body).toBe('📷 Enviou uma imagem');

    const fileOnly = buildChatPushNotification({
      sender_id: UUID_SENDER,
      sender_name: 'Ana Silva',
      text: '',
      attachment: {
        type: 'file',
        name: 'escala-dezembro.pdf',
        url: 'https://pontuall.vercel.app/escala.pdf',
      },
      recipient_id: UUID_RECIPIENT,
    });
    expect(fileOnly?.body).toBe('📎 Enviou um anexo: escala-dezembro.pdf');

    const jsonFallback = buildChatPushNotification({
      sender_id: UUID_SENDER,
      sender_name: 'Ana Silva',
      text: JSON.stringify({
        text: 'Segue foto do quadro',
        attachment: {
          type: 'image',
          name: 'quadro.jpg',
          url: 'data:image/jpeg;base64,SECRET_BASE64',
        },
      }),
      recipient_id: UUID_RECIPIENT,
    });
    expect(jsonFallback?.body).toBe('📷 Segue foto do quadro');
    expect(jsonFallback?.body).not.toContain('SECRET_BASE64');
  });

  it('ignora mensagens de controle de sistema ou quando push.enabled é false', () => {
    expect(
      buildChatPushNotification({
        sender_id: 'system_meta',
        sender_name: 'Gestão',
        text: '__group_meta__',
        channel: 'cmp_comp__system_meta',
        recipient_id: 'group_meta_id:grupo_1',
        push: { enabled: true, broadcastCompany: true },
      })
    ).toBeNull();

    expect(
      buildChatPushNotification({
        sender_id: UUID_SENDER,
        sender_name: 'Gestão',
        text: 'Aviso de treinamento',
        channel: 'cmp_comp__direct_1_2',
        recipient_id: UUID_RECIPIENT,
        push: { enabled: false },
      })
    ).toBeNull();
  });

  it('dispara Web Push após gravar mensagem no Supabase e não dispara em erro ou push desabilitado', async () => {
    const directRes = await sendChatMessageToSupabase({
      sender_id: UUID_SENDER,
      sender_name: 'Ana Silva',
      sender_role: 'Colaboradora',
      sender_avatar: '',
      text: 'Oi, cheguei no plantão',
      channel: 'cmp_comp__direct_1_2',
      recipient_id: UUID_RECIPIENT,
      push: { enabled: true },
    });

    expect(directRes.error).toBeNull();
    expect(dispatchWebPushMock).toHaveBeenCalledTimes(1);
    expect(dispatchWebPushMock).toHaveBeenCalledWith(
      expect.objectContaining({
        targetEmployeeId: UUID_RECIPIENT,
        targetEmployeeIds: [UUID_RECIPIENT],
        excludeSelf: true,
        title: 'Nova mensagem de Ana Silva',
        body: 'Oi, cheguei no plantão',
        url: '/?open=chat',
      })
    );

    vi.clearAllMocks();
    const groupRes = await sendChatMessageToSupabase({
      sender_id: UUID_SENDER,
      sender_name: 'Ana Silva',
      sender_role: 'Colaboradora',
      sender_avatar: '',
      text: 'Turno iniciado!',
      channel: 'cmp_comp__grupo_10',
      recipient_id: null,
      push: { enabled: true, groupName: 'equipe-a', broadcastCompany: true },
    });
    expect(groupRes.error).toBeNull();
    expect(dispatchWebPushMock).toHaveBeenCalledTimes(1);
    expect(dispatchWebPushMock).toHaveBeenCalledWith(
      expect.objectContaining({
        broadcastCompany: true,
        excludeSelf: true,
        title: 'Ana Silva em #equipe-a',
        body: 'Turno iniciado!',
        url: '/?open=chat',
      })
    );

    vi.clearAllMocks();
    insertMock.mockResolvedValueOnce({ error: { message: 'Falha no banco' } });
    const errRes = await sendChatMessageToSupabase({
      sender_id: UUID_SENDER,
      sender_name: 'Ana Silva',
      sender_role: 'Colaboradora',
      sender_avatar: '',
      text: 'Não deve notificar',
      channel: 'cmp_comp__direct_1_2',
      recipient_id: UUID_RECIPIENT,
      push: { enabled: true },
    });
    expect(errRes.error).toBeTruthy();
    expect(dispatchWebPushMock).not.toHaveBeenCalled();

    vi.clearAllMocks();
    insertMock.mockResolvedValueOnce({ error: null });
    const optOutRes = await sendChatMessageToSupabase({
      sender_id: UUID_SENDER,
      sender_name: 'Gestor',
      sender_role: 'Gestor',
      sender_avatar: '',
      text: 'Aviso de treinamento',
      channel: 'cmp_comp__direct_1_2',
      recipient_id: UUID_RECIPIENT,
      push: { enabled: false },
    });
    expect(optOutRes.error).toBeNull();
    expect(dispatchWebPushMock).not.toHaveBeenCalled();
  });

  it('parseChatFormattedLines preserva quebras de linha, converte *negrito* e cria links clicáveis seguros', () => {
    const sample = [
      '*Novo Treinamento*',
      '*Segurança Operacional*',
      '',
      '*Data:* 21/12/2026 (16:20 às 16:30)',
      '*Inscreva-se no Pontual:*',
      'https://pontuall.vercel.app',
      'Veja também https://example.com/docs.',
    ].join('\n');

    const parsed = parseChatFormattedLines(sample);
    expect(parsed[0]).toEqual([{ type: 'bold', value: 'Novo Treinamento' }]);
    expect(parsed[1]).toEqual([{ type: 'bold', value: 'Segurança Operacional' }]);
    expect(parsed[2]).toEqual([]);
    expect(parsed[3]).toEqual([
      { type: 'bold', value: 'Data:' },
      { type: 'text', value: ' 21/12/2026 (16:20 às 16:30)' },
    ]);
    expect(parsed[5]).toEqual([
      {
        type: 'link',
        value: 'Acessar plataforma',
        href: 'https://pontuall.vercel.app/',
      },
    ]);
    expect(parsed[6]).toEqual([
      { type: 'text', value: 'Veja também ' },
      {
        type: 'link',
        value: 'https://example.com/docs',
        href: 'https://example.com/docs',
      },
      { type: 'text', value: '.' },
    ]);
  });
});
