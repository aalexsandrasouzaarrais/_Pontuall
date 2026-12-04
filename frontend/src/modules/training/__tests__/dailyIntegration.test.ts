import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Training } from '../types/training';

const { getSessionMock } = vi.hoisted(() => ({
  getSessionMock: vi.fn(async () => ({ data: { session: { access_token: 'session-tok-1' } } })),
}));

vi.mock('@/shared/services/supabase', () => ({
  supabase: {
    rpc: vi.fn(),
    from: vi.fn(),
    auth: {
      getSession: getSessionMock,
    },
  },
}));

vi.mock('@/modules/shifts/services/shiftService', () => ({
  createShiftSupabase: vi.fn(async () => null),
  deleteShiftSupabase: vi.fn(async () => true),
}));

import {
  detectTrainingVideoProvider,
  extractDailyRoomName,
  extractOnlineRoomCode,
  isSupportedTrainingVideoUrl,
} from '../domain/enrollmentRules';
import { reconcileTrainingAttendance } from '../services/trainingService';
import { resolveTrainingAction } from '../../../../api/training/router.js';
import { aggregateDailyParticipantMinutes } from '../../../../api/training/_daily.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_API_DIR = path.resolve(__dirname, '../../../../api');

function listExposedServerlessFunctions(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listExposedServerlessFunctions(full));
    } else if (!entry.name.startsWith('_') && /\.(js|mjs|cjs|ts)$/i.test(entry.name)) {
      out.push(path.relative(FRONTEND_API_DIR, full));
    }
  }
  return out;
}

const TRAINING_UUID = '11111111-1111-4111-8111-111111111111';
const COMPANY_UUID = '22222222-2222-4222-8222-222222222222';
const EMPLOYEE_UUID = '33333333-3333-4333-8333-333333333333';

function makeDailyTraining(overrides: Partial<Training> = {}): Training {
  return {
    id: TRAINING_UUID,
    companyId: COMPANY_UUID,
    title: 'Treinamento Daily.co Ao Vivo',
    program: 'MoveOn',
    modality: 'meet_ao_vivo',
    meetUrl: 'https://pontuall.daily.co/trn-abcdef123456',
    meetRoomCode: 'trn-abcdef123456',
    startAt: '2026-12-20T14:00:00.000Z',
    endAt: '2026-12-20T15:00:00.000Z',
    enrollmentStartAt: '2026-12-05T14:00:00.000Z',
    enrollmentEndAt: '2026-12-20T14:00:00.000Z',
    maxSeats: 20,
    minAttendancePercent: 80,
    isMandatory: false,
    mandatoryRoles: [],
    status: 'aberto',
    active: true,
    ...overrides,
  };
}

describe('Integração Daily.co (Domínio, Router, Agregação e Service)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('valida URLs e detecta corretamente provedores Daily.co vs Google Meet', () => {
    expect(extractDailyRoomName('https://pontuall.daily.co/trn-abc123def456')).toBe('trn-abc123def456');
    expect(extractDailyRoomName('https://minha-empresa.daily.co/sala_onboarding?t=jwt.token')).toBe(
      'sala_onboarding'
    );
    expect(extractDailyRoomName('http://pontuall.daily.co/trn-abc123def456')).toBeNull();
    expect(extractDailyRoomName('https://meet.google.com/abc-defg-hij')).toBeNull();
    expect(extractDailyRoomName('https://youtube.com/watch?v=123')).toBeNull();

    expect(detectTrainingVideoProvider('https://pontuall.daily.co/trn-01')).toBe('daily');
    expect(detectTrainingVideoProvider(null, 'trn-0123456789ab')).toBe('daily');
    expect(detectTrainingVideoProvider('https://meet.google.com/abc-defg-hij')).toBe('google_meet');
    expect(detectTrainingVideoProvider(null, 'abc-defg-hij')).toBe('google_meet');
    expect(detectTrainingVideoProvider('https://evil.com/sala')).toBe('none');

    expect(extractOnlineRoomCode('https://pontuall.daily.co/turma-rh-1?t=abc')).toEqual({
      provider: 'daily',
      roomCode: 'turma-rh-1',
    });
    expect(extractOnlineRoomCode('https://meet.google.com/XYZ-abcd-efg')).toEqual({
      provider: 'google_meet',
      roomCode: 'xyz-abcd-efg',
    });

    expect(isSupportedTrainingVideoUrl('https://pontuall.daily.co/trn-1234')).toBe(true);
    expect(isSupportedTrainingVideoUrl('https://meet.google.com/abc-defg-hij')).toBe(true);
    expect(isSupportedTrainingVideoUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe(false);
    expect(isSupportedTrainingVideoUrl('http://pontuall.daily.co/trn-1234')).toBe(false);
  });

  it('roteia ações daily-room e daily-token no router único e mantém limite <= 12 funções Vercel', () => {
    expect(resolveTrainingAction({ url: '/api/training/daily-room' })).toBe('daily-room');
    expect(resolveTrainingAction({ url: '/api/training/daily-token' })).toBe('daily-token');
    expect(resolveTrainingAction({ query: { action: 'Daily-Room' } })).toBe('daily-room');
    expect(resolveTrainingAction({ url: '/api/training/router?action=daily-token' })).toBe('daily-token');

    const functions = listExposedServerlessFunctions(FRONTEND_API_DIR);
    expect(functions.length).toBeLessThanOrEqual(12);
  });

  it('agrega sessões Daily.co somando reconexões sem duplicar abas sobrepostas e preservando sessões curtas', () => {
    const t0 = Math.floor(new Date('2026-12-20T14:00:00.000Z').getTime() / 1000);

    const agg = aggregateDailyParticipantMinutes([
      // Usuário A: entrou por 20 min (t0..t0+20m), abriu 2ª aba sobreposta (t0+10m..t0+30m),
      // depois reconectou (t0+40m..t0+60m) -> total único: 30m + 20m = 50 min (não 60 min!).
      { user_id: 'col-a', user_name: 'Ana Silva', join_time: t0, duration: 20 * 60 },
      { user_id: 'col-a', user_name: 'Ana Silva', join_time: t0 + 10 * 60, duration: 20 * 60 },
      { user_id: 'col-a', user_name: 'Ana Silva', join_time: t0 + 40 * 60, duration: 20 * 60 },
      // Usuário B: sessão curta de teste de 25 segundos -> conta como 1 min.
      { user_id: 'col-b', user_name: 'Bruno Lima', join_time: t0 + 60, duration: 25 },
      // Usuário C: duração 0 deve ser ignorada.
      { user_id: 'col-c', user_name: 'Carla Zero', join_time: t0 + 120, duration: 0 },
      // Participante sem user_id (entrou por link direto) -> agrega via nome normalizado.
      { user_id: null, user_name: 'João Pereira', join_time: t0, duration: 15 * 60 },
      { user_id: null, user_name: 'Joao Pereira', join_time: t0 + 20 * 60, duration: 10 * 60 },
    ]);

    expect(agg.minutesByUserId.get('col-a')).toBe(50);
    expect(agg.minutesByUserId.get('col-b')).toBe(1);
    expect(agg.minutesByUserId.has('col-c')).toBe(false);
    expect(agg.minutesByNormalizedName.get('joao pereira')).toBe(25);
    expect(agg.matchedSessionsCount).toBe(6);
  });

  it('envia apuração daily_api sem exigir googleAccessToken e interpreta retorno do servidor', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        mode: 'daily_api',
        processedCount: 2,
        presentCount: 1,
        noShowCount: 1,
        items: [
          {
            enrollmentId: 'ins-1',
            employeeId: EMPLOYEE_UUID,
            employeeName: 'Ana Silva',
            status: 'presente',
            watchedMinutes: 55,
            watchedPercent: 91.67,
            origin: 'daily_api',
          },
          {
            enrollmentId: 'ins-2',
            employeeId: '44444444-4444-4444-8444-444444444444',
            employeeName: 'Bruno Lima',
            status: 'noshow',
            watchedMinutes: 10,
            watchedPercent: 16.67,
            origin: 'daily_api',
          },
        ],
      }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    const res = await reconcileTrainingAttendance({
      training: makeDailyTraining(),
      enrollments: [],
      penalties: [],
      mode: 'daily_api',
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const sentBody = JSON.parse(String(init.body));
    expect(sentBody).toMatchObject({
      trainingId: TRAINING_UUID,
      mode: 'daily_api',
    });
    expect(sentBody.googleAccessToken).toBeUndefined();

    expect(res.ok).toBe(true);
    expect(res.fromServer).toBe(true);
    expect(res.mode).toBe('daily_api');
    expect(res.processedCount).toBe(2);
    expect(res.presentCount).toBe(1);
    expect(res.noShowCount).toBe(1);
    expect(res.items).toHaveLength(2);
  });
});
