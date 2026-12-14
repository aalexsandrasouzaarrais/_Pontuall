import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import routerHandler, { resolveTrainingAction } from '../../../../api/training/router.js';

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
    expect(resolveTrainingAction({ url: '/api/push/subscribe' })).toBe('push-subscribe');
    expect(resolveTrainingAction({ url: '/api/push/unsubscribe' })).toBe('push-unsubscribe');
    expect(resolveTrainingAction({ url: '/api/push/test' })).toBe('push-test');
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
});
