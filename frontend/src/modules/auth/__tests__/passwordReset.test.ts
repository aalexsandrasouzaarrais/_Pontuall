import { afterEach, describe, expect, it } from 'vitest';
import {
  isValidJsonApiSuccess,
  normalizeTrustedAppUrlCandidate,
  resolvePasswordResetEndpoints,
  resolveResetTargetEmail,
} from '../domain/passwordReset';
import { getTrustedAppUrl, resetMailTransporter } from '../../../../api/auth/_security.js';
import requestPasswordResetHandler from '../../../../api/auth/request-password-reset.js';

const ORIGINAL_ENV = { ...process.env };

const isValidEmail = (email: string) => /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(email);

function createMockReq(options: {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  ip?: string;
}) {
  return {
    method: options.method ?? 'POST',
    body: options.body ?? {},
    headers: {
      'x-forwarded-for': options.ip ?? '198.51.100.10',
      ...(options.headers ?? {}),
    },
    socket: { remoteAddress: options.ip ?? '198.51.100.10' },
  };
}

function createMockRes() {
  const state: {
    statusCode: number;
    body: unknown;
    headers: Record<string, string>;
    ended: boolean;
  } = {
    statusCode: 200,
    body: null,
    headers: {},
    ended: false,
  };

  const res = {
    setHeader(name: string, value: string) {
      state.headers[name.toLowerCase()] = value;
      return res;
    },
    status(code: number) {
      state.statusCode = code;
      return res;
    },
    json(payload: unknown) {
      state.body = payload;
      return res;
    },
    end() {
      state.ended = true;
      return res;
    },
  };

  return { res, state };
}

afterEach(() => {
  for (const key of Object.keys(process.env)) {
    if (!(key in ORIGINAL_ENV)) {
      delete process.env[key];
    }
  }
  Object.assign(process.env, ORIGINAL_ENV);
  resetMailTransporter();
});

describe('passwordReset domain rules', () => {
  it('normaliza APP_URL com barra final, aspas extras ou hostname sem esquema', () => {
    expect(normalizeTrustedAppUrlCandidate('https://pontuall.vercel.app/')).toBe('https://pontuall.vercel.app');
    expect(normalizeTrustedAppUrlCandidate('  "https://pontuall.vercel.app///"  ')).toBe('https://pontuall.vercel.app');
    expect(normalizeTrustedAppUrlCandidate('pontuall.vercel.app')).toBe('https://pontuall.vercel.app');
    expect(normalizeTrustedAppUrlCandidate('localhost:3000')).toBe('http://localhost:3000');
    expect(normalizeTrustedAppUrlCandidate('127.0.0.1:3000/')).toBe('http://127.0.0.1:3000');
  });

  it('rejeita URLs malformadas, com credenciais ou protocolos não-HTTP', () => {
    expect(normalizeTrustedAppUrlCandidate('')).toBeNull();
    expect(normalizeTrustedAppUrlCandidate(null)).toBeNull();
    expect(normalizeTrustedAppUrlCandidate('javascript:alert(1)')).toBeNull();
    expect(normalizeTrustedAppUrlCandidate('ftp://pontuall.vercel.app')).toBeNull();
    expect(normalizeTrustedAppUrlCandidate('https://user:pass@pontuall.vercel.app')).toBeNull();
    expect(normalizeTrustedAppUrlCandidate('//pontuall.vercel.app')).toBeNull();
    expect(normalizeTrustedAppUrlCandidate('nao-e-um-dominio')).toBeNull();
  });

  it('resolve targetEmail priorizando Eml_Secundario quando solicitado por ele', () => {
    expect(
      resolveResetTargetEmail({
        requestedEmail: 'pessoal@gmail.com',
        corporateEmail: 'colab@empresa.com',
        secondaryEmail: 'pessoal@gmail.com',
        isValidEmail,
      })
    ).toBe('pessoal@gmail.com');

    expect(
      resolveResetTargetEmail({
        requestedEmail: 'colab@empresa.com',
        corporateEmail: 'colab@empresa.com',
        secondaryEmail: 'pessoal@gmail.com',
        isValidEmail,
      })
    ).toBe('colab@empresa.com');

    expect(
      resolveResetTargetEmail({
        requestedEmail: 'invalido',
        corporateEmail: 'sem-arroba',
        secondaryEmail: 'sec@gmail.com',
        isValidEmail,
      })
    ).toBe('sec@gmail.com');

    expect(
      resolveResetTargetEmail({
        requestedEmail: 'invalido',
        corporateEmail: 'invalido',
        secondaryEmail: '',
        isValidEmail,
      })
    ).toBeNull();
  });

  it('exige JSON com success === true para evitar falso positivo em fallback HTML 200 OK', () => {
    expect(isValidJsonApiSuccess(true, null)).toBe(false);
    expect(isValidJsonApiSuccess(true, {})).toBe(false);
    expect(isValidJsonApiSuccess(true, { success: false })).toBe(false);
    expect(isValidJsonApiSuccess(false, { success: true })).toBe(false);
    expect(isValidJsonApiSuccess(true, { success: true })).toBe(true);
  });

  it('ordena endpoints tentando backend local 5000 antes do caminho relativo em dev local', () => {
    expect(
      resolvePasswordResetEndpoints({
        path: '/request-password-reset',
        backendBase: '',
        isDev: true,
        isLocalHost: true,
      })
    ).toEqual([
      'http://localhost:5000/api/auth/request-password-reset',
      '/api/auth/request-password-reset',
    ]);

    expect(
      resolvePasswordResetEndpoints({
        path: 'request-password-reset',
        backendBase: 'https://api.pontuall.com/',
        isDev: false,
        isLocalHost: false,
      })
    ).toEqual([
      'https://api.pontuall.com/api/auth/request-password-reset',
      '/api/auth/request-password-reset',
    ]);

    expect(
      resolvePasswordResetEndpoints({
        path: '/request-password-reset',
        backendBase: '',
        isDev: false,
        isLocalHost: false,
      })
    ).toEqual(['/api/auth/request-password-reset']);
  });
});

describe('Vercel serverless password reset helpers & handler', () => {
  it('getTrustedAppUrl normaliza hostname cru e usa VERCEL_PROJECT_PRODUCTION_URL em fallback', () => {
    delete process.env.APP_URL;
    delete process.env.FRONTEND_URL;
    delete process.env.VITE_APP_URL;
    delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
    delete process.env.VERCEL_URL;
    process.env.NODE_ENV = 'production';

    process.env.APP_URL = 'meu-pontual.vercel.app';
    expect(getTrustedAppUrl()).toBe('https://meu-pontual.vercel.app');

    delete process.env.APP_URL;
    process.env.VERCEL_PROJECT_PRODUCTION_URL = 'pontuall-prod.vercel.app';
    expect(getTrustedAppUrl()).toBe('https://pontuall-prod.vercel.app');
  });

  it('retorna 400 para e-mail inválido', async () => {
    const req = createMockReq({ body: { email: 'email-invalido' }, ip: '198.51.100.11' });
    const { res, state } = createMockRes();

    await requestPasswordResetHandler(req, res);

    expect(state.statusCode).toBe(400);
    expect(state.body).toEqual({
      success: false,
      message: 'Informe um e-mail corporativo válido.',
    });
  });

  it('retorna 503 SUPABASE_ADMIN_NOT_CONFIGURED quando credenciais admin do Supabase faltam', async () => {
    delete process.env.SUPABASE_URL;
    delete process.env.VITE_SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    process.env.EMAIL_USER = 'noreply@example.com';
    process.env.EMAIL_PASS = 'app-password';
    process.env.APP_URL = 'https://pontuall.vercel.app';

    const req = createMockReq({ body: { email: 'colab@empresa.com' }, ip: '198.51.100.12' });
    const { res, state } = createMockRes();

    await requestPasswordResetHandler(req, res);

    expect(state.statusCode).toBe(503);
    expect((state.body as { success: boolean; errorCode: string }).success).toBe(false);
    expect((state.body as { success: boolean; errorCode: string }).errorCode).toBe('SUPABASE_ADMIN_NOT_CONFIGURED');
  });

  it('retorna 503 SMTP_NOT_CONFIGURED quando EMAIL_USER / EMAIL_PASS estão ausentes', async () => {
    process.env.SUPABASE_URL = 'https://example.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'dummy-service-role-key';
    delete process.env.EMAIL_USER;
    delete process.env.EMAIL_PASS;
    process.env.APP_URL = 'https://pontuall.vercel.app';

    const req = createMockReq({ body: { email: 'colab@empresa.com' }, ip: '198.51.100.13' });
    const { res, state } = createMockRes();

    await requestPasswordResetHandler(req, res);

    expect(state.statusCode).toBe(503);
    expect((state.body as { success: boolean; errorCode: string }).success).toBe(false);
    expect((state.body as { success: boolean; errorCode: string }).errorCode).toBe('SMTP_NOT_CONFIGURED');
  });

  it('retorna 503 APP_URL_NOT_CONFIGURED em produção quando nenhuma URL confiável está definida', async () => {
    process.env.NODE_ENV = 'production';
    process.env.SUPABASE_URL = 'https://example.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'dummy-service-role-key';
    process.env.EMAIL_USER = 'noreply@example.com';
    process.env.EMAIL_PASS = 'app-password';
    delete process.env.APP_URL;
    delete process.env.FRONTEND_URL;
    delete process.env.VITE_APP_URL;
    delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
    delete process.env.VERCEL_URL;

    const req = createMockReq({ body: { email: 'colab@empresa.com' }, ip: '198.51.100.14' });
    const { res, state } = createMockRes();

    await requestPasswordResetHandler(req, res);

    expect(state.statusCode).toBe(503);
    expect((state.body as { success: boolean; errorCode: string }).success).toBe(false);
    expect((state.body as { success: boolean; errorCode: string }).errorCode).toBe('APP_URL_NOT_CONFIGURED');
  });
});
