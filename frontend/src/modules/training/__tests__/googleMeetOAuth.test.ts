import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resolveTrainingAction } from '../../../../api/training/router.js';
import {
  buildEnrollmentFirstLastCounts,
  cleanEnvValue,
  clearGoogleMeetTokenCache,
  getGoogleMeetAccessToken,
  isGoogleMeetOAuthConfigured,
  resolveMatchedParticipantMinutes,
} from '../../../../api/training/_googleMeet.js';

const ORIGINAL_ENV = {
  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
  GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
  GOOGLE_REFRESH_TOKEN: process.env.GOOGLE_REFRESH_TOKEN,
  GOOGLE_MEET_ACCESS_TOKEN: process.env.GOOGLE_MEET_ACCESS_TOKEN,
};

function restoreGoogleEnv() {
  for (const [key, value] of Object.entries(ORIGINAL_ENV)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
}

describe('Google Meet OAuth 2.0 & Router (_googleMeet / router)', () => {
  beforeEach(() => {
    delete process.env.GOOGLE_CLIENT_ID;
    delete process.env.GOOGLE_CLIENT_SECRET;
    delete process.env.GOOGLE_REFRESH_TOKEN;
    delete process.env.GOOGLE_MEET_ACCESS_TOKEN;
    clearGoogleMeetTokenCache();
  });

  afterEach(() => {
    clearGoogleMeetTokenCache();
    restoreGoogleEnv();
  });

  it('resolve corretamente a ação meet-room no router único', () => {
    expect(resolveTrainingAction({ url: '/api/training/meet-room' })).toBe('meet-room');
    expect(resolveTrainingAction({ query: { action: 'Meet-Room' } })).toBe('meet-room');
    expect(resolveTrainingAction({ url: '/api/training/router?action=meet-room' })).toBe('meet-room');
  });

  it('normaliza valores de .env removendo espaços e aspas externas acidentais', () => {
    expect(cleanEnvValue('abc')).toBe('abc');
    expect(cleanEnvValue('  "abc"  ')).toBe('abc');
    expect(cleanEnvValue("  'abc'  ")).toBe('abc');
    expect(cleanEnvValue('  ya29.token-123  ')).toBe('ya29.token-123');
    expect(cleanEnvValue('')).toBe('');
  });

  it('detecta corretamente se as credenciais OAuth do Google Meet estão configuradas', () => {
    expect(isGoogleMeetOAuthConfigured()).toBe(false);

    process.env.GOOGLE_CLIENT_ID = '"client-id-123"';
    process.env.GOOGLE_CLIENT_SECRET = 'secret-456';
    expect(isGoogleMeetOAuthConfigured()).toBe(false);

    process.env.GOOGLE_REFRESH_TOKEN = "'refresh-789'";
    expect(isGoogleMeetOAuthConfigured()).toBe(true);
  });

  it('retorna token explícito imediatamente sem chamadas externas e faz fallback seguro quando não configurado', async () => {
    const explicit = await getGoogleMeetAccessToken('Bearer ya29.explicit');
    expect(explicit).toEqual({
      ok: true,
      accessToken: 'ya29.explicit',
      source: 'explicit',
    });

    const missing = await getGoogleMeetAccessToken();
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.status).toBe(503);
    }
  });

  it('faz matching por nome completo, prefixo de e-mail e primeiro+último nome único', () => {
    const minutesByNormalizedName = new Map<string, number>([
      ['kamile silva', 42],
      ['joaozinho', 30],
    ]);
    const counts = buildEnrollmentFirstLastCounts([
      'Kamile Alves Silva',
      'João Pereira',
    ]);

    expect(
      resolveMatchedParticipantMinutes({
        employeeName: 'Kamile Alves Silva',
        employeeEmail: 'kamile@empresa.com',
        minutesByNormalizedName,
        enrollmentFirstLastCounts: counts,
      })
    ).toBe(42);

    expect(
      resolveMatchedParticipantMinutes({
        employeeName: 'João Pereira',
        employeeEmail: 'joaozinho@empresa.com',
        minutesByNormalizedName,
        enrollmentFirstLastCounts: counts,
      })
    ).toBe(30);
  });
});
