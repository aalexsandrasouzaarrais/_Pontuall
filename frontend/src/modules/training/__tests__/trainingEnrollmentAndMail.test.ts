import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Employee } from '@/types';
import type { Training } from '../types/training';

const { rpcMock, fromMock, insertedPayloads } = vi.hoisted(() => ({
  rpcMock: vi.fn(),
  fromMock: vi.fn(),
  insertedPayloads: [] as any[],
}));

vi.mock('@/shared/services/supabase', () => ({
  supabase: {
    rpc: rpcMock,
    from: fromMock,
    auth: {
      getSession: vi.fn(async () => ({ data: { session: null } })),
    },
  },
}));

vi.mock('@/modules/shifts/services/shiftService', () => ({
  createShiftSupabase: vi.fn(async () => null),
  deleteShiftSupabase: vi.fn(async () => true),
}));

import { enrollEmployeeInTraining } from '../services/trainingService';
import {
  describeSmtpFailure,
  resolveCollaboratorEmail,
} from '../../../../api/training/_trainingMail.js';
import {
  cleanSmtpEnv,
  isRetryableSmtpError,
  resolveSmtpConfig,
} from '../../../../api/auth/_security.js';

const TRAINING_UUID = '11111111-1111-4111-8111-111111111111';
const COMPANY_UUID = '22222222-2222-4222-8222-222222222222';
const EMPLOYEE_UUID = '33333333-3333-4333-8333-333333333333';
const GENERATED_INSCRICAO_UUID = '44444444-4444-4444-8444-444444444444';

function makeTraining(overrides: Partial<Training> = {}): Training {
  const start = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
  const end = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000 + 3600 * 1000).toISOString();
  const enrollStart = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
  return {
    id: TRAINING_UUID,
    companyId: COMPANY_UUID,
    title: 'Treinamento Teste RPC',
    program: 'MoveOn',
    modality: 'meet_ao_vivo',
    meetUrl: 'https://meet.google.com/abc-defg-hij',
    meetRoomCode: 'abc-defg-hij',
    startAt: start,
    endAt: end,
    enrollmentStartAt: enrollStart,
    enrollmentEndAt: start,
    maxSeats: 10,
    minAttendancePercent: 80,
    isMandatory: false,
    mandatoryRoles: [],
    status: 'aberto',
    active: true,
    ...overrides,
  };
}

function makeEmployee(overrides: Partial<Employee> = {}): Employee {
  return {
    id: EMPLOYEE_UUID,
    name: 'Colaborador Teste',
    role: 'Analista',
    department: 'Operações',
    avatar: '',
    email: 'colaborador@empresa.com',
    phone: '',
    standardHoursPerWeek: 44,
    companyId: COMPANY_UUID,
    ...overrides,
  };
}

function setupSupabaseTableMock(existingEnrollments: any[] = [], maxSeats = 10) {
  fromMock.mockImplementation((table: string) => {
    if (table === 'TAB_Treinamento') {
      return {
        select: () => ({
          eq: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    Idf_Treinamento: TRAINING_UUID,
                    Idf_Empresa: COMPANY_UUID,
                    Num_Max_Vagas: maxSeats,
                    Tpo_Status: 'aberto',
                  },
                  error: null,
                }),
              }),
            }),
          }),
        }),
        update: () => ({
          eq: () => ({
            eq: async () => ({ data: null, error: null }),
          }),
        }),
      };
    }

    if (table === 'TAB_Treinamento_Inscricao') {
      return {
        select: () => ({
          eq: () => ({
            eq: async () => ({
              data: existingEnrollments,
              error: null,
            }),
          }),
        }),
        insert: (payload: any) => {
          insertedPayloads.push(payload);
          return {
            select: () => ({
              single: async () => ({
                data: { Idf_Inscricao: GENERATED_INSCRICAO_UUID },
                error: null,
              }),
            }),
          };
        },
      };
    }

    return {};
  });
}

describe('Correção de inscrição na RPC e resolução de e-mail', () => {
  beforeEach(() => {
    rpcMock.mockReset();
    fromMock.mockReset();
    insertedPayloads.length = 0;
  });

  it('aciona inserção direta em TAB_Treinamento_Inscricao quando RPC retorna ok=true mas inscricao_id=null (bug FOUND)', async () => {
    rpcMock.mockResolvedValueOnce({
      data: {
        ok: true,
        inscricao_id: null,
        status: 'pendente_lider',
        vagas_restantes: 9,
      },
      error: null,
    });
    setupSupabaseTableMock([], 10);

    const res = await enrollEmployeeInTraining({
      training: makeTraining(),
      employee: makeEmployee(),
      enrolledById: EMPLOYEE_UUID,
      enrollments: [],
      penalties: [],
      isManagerDirect: false,
    });

    expect(res.ok).toBe(true);
    expect(res.enrollment?.id).toBe(GENERATED_INSCRICAO_UUID);
    expect(res.enrollment?.status).toBe('pendente_lider');
    expect(insertedPayloads).toHaveLength(1);
    expect(insertedPayloads[0]).toMatchObject({
      Idf_Treinamento: TRAINING_UUID,
      Idf_Colaborador: EMPLOYEE_UUID,
      Tpo_Status: 'pendente_lider',
    });
  });

  it('grava diretamente em TAB_Treinamento_Inscricao quando a RPC retorna PGRST202', async () => {
    rpcMock.mockResolvedValueOnce({
      data: null,
      error: { code: 'PGRST202', message: 'Could not find the function public.fn_reservar_vaga_treinamento' },
    });
    setupSupabaseTableMock([], 10);

    const res = await enrollEmployeeInTraining({
      training: makeTraining(),
      employee: makeEmployee(),
      enrolledById: EMPLOYEE_UUID,
      enrollments: [],
      penalties: [],
      isManagerDirect: false,
    });

    expect(res.ok).toBe(true);
    expect(res.enrollment?.id).toBe(GENERATED_INSCRICAO_UUID);
    expect(insertedPayloads).toHaveLength(1);
  });

  it('recusa inserção direta se a turma já estiver lotada no banco (sem lista de espera)', async () => {
    rpcMock.mockResolvedValueOnce({
      data: { ok: true, inscricao_id: null },
      error: null,
    });
    setupSupabaseTableMock(
      [
        {
          Idf_Inscricao: '55555555-5555-4555-8555-555555555555',
          Idf_Colaborador: '66666666-6666-4666-8666-666666666666',
          Tpo_Status: 'confirmado',
        },
      ],
      1
    );

    const res = await enrollEmployeeInTraining({
      training: makeTraining({ maxSeats: 1 }),
      employee: makeEmployee(),
      enrolledById: EMPLOYEE_UUID,
      enrollments: [],
      penalties: [],
      isManagerDirect: false,
    });

    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/esgotadas/i);
    expect(insertedPayloads).toHaveLength(0);
  });

  it('resolve Eml_Corporativo com fallback para Eml_Secundario', () => {
    expect(
      resolveCollaboratorEmail({
        Eml_Corporativo: 'gestor@empresa.com',
        Eml_Secundario: 'pessoal@gmail.com',
      })
    ).toBe('gestor@empresa.com');

    expect(
      resolveCollaboratorEmail({
        Eml_Corporativo: '',
        Eml_Secundario: 'pessoal@gmail.com',
      })
    ).toBe('pessoal@gmail.com');

    expect(
      resolveCollaboratorEmail({
        Eml_Corporativo: 'invalido',
        Eml_Secundario: 'tambem-invalido',
      })
    ).toBeNull();
  });
});

describe('Diagnóstico e resiliência SMTP de treinamentos', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('traduz erro Gmail EENVELOPE 550 5.4.5 para mensagem clara de limite diário', () => {
    const diag = describeSmtpFailure({
      code: 'EENVELOPE',
      responseCode: 550,
      response:
        '550-5.4.5 Daily user sending limit exceeded. For more information on Gmail sending limits go to https://support.google.com/a/answer/166852',
    });

    expect(diag.errorCode).toBe('550 5.4.5');
    expect(diag.errorMessage).toContain('550 5.4.5');
    expect(diag.errorMessage).toMatch(/limite diário/i);
  });

  it('traduz falha EAUTH / 535 para aviso de credenciais e Senha de App', () => {
    const diag = describeSmtpFailure({
      code: 'EAUTH',
      responseCode: 535,
      response: '535-5.7.8 Username and Password not accepted',
    });

    expect(diag.errorCode).toBe('EAUTH');
    expect(diag.errorMessage).toContain('535/EAUTH');
    expect(diag.errorMessage).toMatch(/Senha de App/i);
  });

  it('oculta endereços de e-mail crus ao formatar falha de envelope SMTP', () => {
    const diag = describeSmtpFailure({
      code: 'EENVELOPE',
      responseCode: 553,
      response: '553 5.1.2 Recipient destino@empresa.com rejected by server',
    });

    expect(diag.errorMessage).not.toContain('destino@empresa.com');
    expect(diag.errorMessage).toContain('[e-mail]');
    expect(diag.errorMessage).toContain('EENVELOPE 553');
  });

  it('identifica erros de rede/TLS retentáveis vs erros permanentes de envelope/auth', () => {
    expect(isRetryableSmtpError({ code: 'ETIMEDOUT' })).toBe(true);
    expect(isRetryableSmtpError({ code: 'ECONNECTION' })).toBe(true);
    expect(isRetryableSmtpError({ code: 'EENVELOPE' })).toBe(false);
    expect(isRetryableSmtpError({ code: 'EAUTH' })).toBe(false);
  });

  it('limpa aspas em variáveis SMTP, remove espaços da Senha de App Gmail e infere secure=false na porta 587', () => {
    expect(cleanSmtpEnv('"pontual@gmail.com"')).toBe('pontual@gmail.com');
    expect(cleanSmtpEnv("'pontual@gmail.com'")).toBe('pontual@gmail.com');

    process.env.EMAIL_USER = '"pontual.escalas@gmail.com"';
    process.env.EMAIL_PASS = '"abcd efgh ijkl mnop"';
    process.env.SMTP_HOST = '"smtp.gmail.com"';
    process.env.SMTP_PORT = '587';
    delete process.env.SMTP_SECURE;

    const cfg = resolveSmtpConfig();
    expect(cfg).toEqual({
      user: 'pontual.escalas@gmail.com',
      pass: 'abcdefghijklmnop',
      host: 'smtp.gmail.com',
      port: 587,
      secure: false,
      hasExplicitPort: true,
    });
  });
});
