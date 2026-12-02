import { beforeEach, describe, expect, it, vi } from 'vitest';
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
import { resolveCollaboratorEmail } from '../../../../api/training/_trainingMail.js';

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
