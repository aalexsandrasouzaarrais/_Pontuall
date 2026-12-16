import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { authenticateRequest, signHs256Jwt } from '../../../../api/auth/_security.js';
import {
  validatePushEndpoint,
  validatePushSubscriptionPayload,
} from '../../../../api/push/_webPush.js';
import pushSendHandler from '../../../../api/push/_send.js';
import routerHandler, { resolveTrainingAction } from '../../../../api/training/router.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_ROOT = path.resolve(__dirname, '../../../..');
const FRONTEND_API_DIR = path.resolve(FRONTEND_ROOT, 'api');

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

function createMockRes() {
  const headers: Record<string, string | string[]> = {};
  let statusCode = 200;
  let jsonBody: unknown = undefined;
  let ended = false;

  const res = {
    setHeader(key: string, val: string | string[]) {
      headers[key] = val;
    },
    getHeader(key: string) {
      return headers[key];
    },
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(payload: unknown) {
      jsonBody = payload;
      ended = true;
      return res;
    },
    end() {
      ended = true;
      return res;
    },
    get _status() {
      return statusCode;
    },
    get _body() {
      return jsonBody;
    },
    get _ended() {
      return ended;
    },
  };

  return res;
}

describe('Vercel Hobby Limit & Router Único (/api/training/*)', () => {
  it('mantém no máximo 12 Serverless Functions em frontend/api/ para respeitar o plano Hobby da Vercel', () => {
    const functions = listExposedServerlessFunctions(FRONTEND_API_DIR);
    expect(functions.length).toBeLessThanOrEqual(12);
    expect(functions.map((f) => f.replace(/\\/g, '/'))).toContain('training/router.js');
  });

  it('resolve corretamente ações via req.query.action, query string e pathname', () => {
    expect(resolveTrainingAction({ query: { action: 'dispatch' } })).toBe('dispatch');
    expect(resolveTrainingAction({ query: { action: ['Notify'] } })).toBe('notify');
    expect(
      resolveTrainingAction({ url: '/api/training/router?action=executive-summary' })
    ).toBe('executive-summary');
    expect(
      resolveTrainingAction({ url: '/api/training/sync-meet-attendance' })
    ).toBe('sync-meet-attendance');
    expect(resolveTrainingAction({ url: '/api/training/acknowledge/' })).toBe('acknowledge');
    expect(resolveTrainingAction({ url: '/api/training/router' })).toBe('');
    expect(resolveTrainingAction({ url: '/api/push/public-key' })).toBe('push-public-key');
    expect(resolveTrainingAction({ url: '/api/push/send' })).toBe('push-send');
    expect(resolveTrainingAction({ url: '/api/push/subscribe' })).toBe('push-subscribe');
    expect(resolveTrainingAction({ url: '/api/push/unsubscribe' })).toBe('push-unsubscribe');
    expect(resolveTrainingAction({ url: '/api/push/test' })).toBe('push-test');
    expect(resolveTrainingAction({ query: { scope: 'push', action: 'public-key' } })).toBe(
      'push-public-key'
    );
    expect(resolveTrainingAction({ query: { scope: 'push', action: 'send' } })).toBe('push-send');
    expect(
      resolveTrainingAction({ url: '/api/training/router?scope=push&action=subscribe' })
    ).toBe('push-subscribe');
    expect(
      resolveTrainingAction({
        query: { scope: 'push', action: 'push-:action' },
        url: '/api/push/public-key',
      })
    ).toBe('push-public-key');
  });

  it('atende GET /api/training/router?scope=push&action=public-key com status 200', async () => {
    const pubRes = createMockRes();
    await routerHandler(
      {
        method: 'GET',
        headers: {},
        query: { scope: 'push', action: 'public-key' },
        url: '/api/training/router?scope=push&action=public-key',
      },
      pubRes
    );
    expect(pubRes._status).toBe(200);
    expect(pubRes._body).toMatchObject({ ok: true });
    expect(typeof (pubRes._body as { configured: unknown }).configured).toBe('boolean');
  });

  it('carrega api/training/router.js, _send.js e api/auth/me.js em Node ESM nativo sem erro de import', () => {
    expect(() =>
      execFileSync(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          "Promise.all([import('./api/training/router.js'), import('./api/push/_send.js'), import('./api/auth/me.js')]).then(([r, s, m]) => { if (typeof r.default !== 'function' || typeof s.default !== 'function' || typeof m.default !== 'function') process.exit(2); })",
        ],
        { cwd: FRONTEND_ROOT, stdio: 'pipe' }
      )
    ).not.toThrow();
  });

  it('retorna 200 para OPTIONS e 404 para ações desconhecidas ou propriedades de prototype', async () => {
    const optRes = createMockRes();
    await routerHandler({ method: 'OPTIONS', headers: {}, url: '/api/training/unknown' }, optRes);
    expect(optRes._status).toBe(200);
    expect(optRes._ended).toBe(true);

    const notFoundRes = createMockRes();
    await routerHandler(
      { method: 'POST', headers: {}, query: { action: 'toString' }, url: '/api/training/toString' },
      notFoundRes
    );
    expect(notFoundRes._status).toBe(404);
    expect(notFoundRes._body).toEqual({
      ok: false,
      error: 'Endpoint de treinamento não encontrado.',
    });

    const missingRes = createMockRes();
    vi.fn();
    await routerHandler({ method: 'POST', headers: {}, url: '/api/training/inexistente' }, missingRes);
    expect(missingRes._status).toBe(404);
  });

  it('usa cookie pontual_session válido como fallback quando Authorization Bearer está inválido ou expirado', async () => {
    const validJwt = signHs256Jwt({
      sub: '11111111-1111-4111-8111-111111111111',
      email: 'colab@empresa.com',
      perfil: 'colaborador',
      isMasterManager: false,
      companyId: '22222222-2222-4222-8222-222222222222',
    });
    expect(validJwt).toBeTruthy();

    const auth = await authenticateRequest({
      headers: {
        authorization: 'Bearer expired.invalid.token',
        cookie: `pontual_session=${encodeURIComponent(validJwt!)}`,
      },
    });

    expect(auth.status).toBe(200);
    expect(auth.user?.sub).toBe('11111111-1111-4111-8111-111111111111');
    expect(auth.user?.authSource).toBe('cookie');
  });

  it('aceita endpoints Web Push públicos (como fcm.googleapis.com) e rejeita hosts locais/IPv6 privados', () => {
    const publicEndpoints = [
      'https://fcm.googleapis.com/fcm/send/sample-token-123',
      'https://updates.push.services.mozilla.com/wpush/v2/sample',
      'https://web.push.apple.com/QBSAMPLE',
      'https://wns2-bl2p.notify.windows.com/w/?token=abc',
      'https://fd-push.example.com/sub',
    ];
    for (const url of publicEndpoints) {
      expect(validatePushEndpoint(url)).toBe(url);
    }

    const blockedEndpoints = [
      'http://fcm.googleapis.com/fcm/send/sample',
      'https://localhost/push',
      'https://127.0.0.1/push',
      'https://192.168.1.10/push',
      'https://10.0.0.1/push',
      'https://[::1]/push',
      'https://[fc00::1]/push',
      'https://[fd12:3456::1]/push',
      'https://[fe80::1]/push',
      'https://[::ffff:127.0.0.1]/push',
    ];
    for (const url of blockedEndpoints) {
      expect(validatePushEndpoint(url)).toBeNull();
    }

    const subPayload = validatePushSubscriptionPayload({
      subscription: {
        endpoint: 'https://fcm.googleapis.com/fcm/send/sample-token-123',
        keys: {
          p256dh: 'B'.repeat(87),
          auth: 'A'.repeat(22),
        },
      },
    });
    expect(subPayload.ok).toBe(true);
  });

  it('mantém o ícone de sino 96x96 válido e transparente para badge de Web Push no Android', () => {
    const badgePath = path.resolve(FRONTEND_ROOT, 'public/icons/push-badge-bell-96.png');
    expect(fs.existsSync(badgePath)).toBe(true);
    const buf = fs.readFileSync(badgePath);
    expect(Array.from(buf.subarray(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(buf.subarray(12, 16).toString('ascii')).toBe('IHDR');
    expect(buf.readUInt32BE(16)).toBe(96);
    expect(buf.readUInt32BE(20)).toBe(96);
    expect(buf[25]).toBe(6);
  });

  it('mantém push-icon-transparent.png 96x96 RGBA em precache e resolveNotificationIcon no sw.js', () => {
    const iconPath = path.resolve(FRONTEND_ROOT, 'public/icons/push-icon-transparent.png');
    expect(fs.existsSync(iconPath)).toBe(true);
    const buf = fs.readFileSync(iconPath);
    expect(Array.from(buf.subarray(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(buf.subarray(12, 16).toString('ascii')).toBe('IHDR');
    expect(buf.readUInt32BE(16)).toBe(96);
    expect(buf.readUInt32BE(20)).toBe(96);
    expect(buf[25]).toBe(6);

    const swSource = fs.readFileSync(path.resolve(FRONTEND_ROOT, 'public/sw.js'), 'utf8');
    expect(swSource).toContain("'/icons/push-icon-transparent.png'");
    expect(swSource).toContain('resolveNotificationIcon');
  });

  it('trata excludeSelf e broadcastCompany com segurança multi-tenant em POST /api/push/send', async () => {
    const callerId = '11111111-1111-4111-8111-111111111111';
    const tokenWithCompany = signHs256Jwt({
      sub: callerId,
      email: 'colab@empresa.com',
      perfil: 'colaborador',
      isMasterManager: false,
      companyId: '22222222-2222-4222-8222-222222222222',
    });

    const selfOnlyRes = createMockRes();
    await pushSendHandler(
      {
        method: 'POST',
        headers: {
          'x-forwarded-for': '127.0.0.10',
          authorization: `Bearer ${tokenWithCompany}`,
        },
        body: {
          targetEmployeeId: callerId,
          excludeSelf: true,
          title: 'Ana em #equipe',
          body: 'Mensagem de teste',
        },
      },
      selfOnlyRes
    );
    expect(selfOnlyRes._status).toBe(200);
    expect(selfOnlyRes._body).toMatchObject({ ok: true, attempted: 0, sent: 0 });

    const tokenWithoutCompany = signHs256Jwt({
      sub: callerId,
      email: 'colab@empresa.com',
      perfil: 'colaborador',
      isMasterManager: false,
    });
    const missingCompanyRes = createMockRes();
    await pushSendHandler(
      {
        method: 'POST',
        headers: {
          'x-forwarded-for': '127.0.0.11',
          authorization: `Bearer ${tokenWithoutCompany}`,
        },
        body: {
          broadcastCompany: true,
          excludeSelf: true,
          title: 'Ana em #equipe',
          body: 'Mensagem sem empresa',
        },
      },
      missingCompanyRes
    );
    expect(missingCompanyRes._status).toBe(403);
    expect(missingCompanyRes._body).toMatchObject({
      ok: false,
      error: 'Empresa não identificada para envio em grupo.',
    });
  });
});
