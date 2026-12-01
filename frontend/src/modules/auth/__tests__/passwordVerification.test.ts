import { describe, it, expect } from 'vitest';
import bcrypt from 'bcryptjs';
import { verifyClientFallbackPassword } from '../domain/passwordVerification';
import { verifyLoginPassword } from '../../../../api/auth/_security.js';

describe('Verificação de senha com suporte seguro a contas antigas (123456)', () => {
  const legacyCreatedAt = '2026-11-10T10:00:00Z';
  const modernCreatedAt = '2026-11-25T10:00:00Z';

  it('1. aceita conta antiga que já possui hash bcrypt("123456")', async () => {
    const hash = bcrypt.hashSync('123456', 10);

    const clientRes = verifyClientFallbackPassword({
      storedHash: hash,
      matricula: 'PNT-1001',
      createdAt: legacyCreatedAt,
      inputPassword: '123456',
    });
    expect(clientRes.valid).toBe(true);
    expect(clientRes.shouldRehashToBcrypt).toBe(false);

    const serverRes = await verifyLoginPassword({
      storedHash: hash,
      matricula: 'PNT-1001',
      createdAt: legacyCreatedAt,
      inputPassword: '123456',
    });
    expect(serverRes.valid).toBe(true);
    expect(serverRes.shouldRehashToBcrypt).toBe(false);
  });

  it('2. aceita conta antiga com "123456" em texto plano e sinaliza migração para bcrypt', async () => {
    const clientRes = verifyClientFallbackPassword({
      storedHash: '123456',
      matricula: 'PNT-1002',
      createdAt: legacyCreatedAt,
      inputPassword: '123456',
    });
    expect(clientRes.valid).toBe(true);
    expect(clientRes.shouldRehashToBcrypt).toBe(true);
    expect(clientRes.passwordToHash).toBe('123456');

    const serverRes = await verifyLoginPassword({
      storedHash: '123456',
      matricula: 'PNT-1002',
      createdAt: legacyCreatedAt,
      inputPassword: '123456',
    });
    expect(serverRes.valid).toBe(true);
    expect(serverRes.shouldRehashToBcrypt).toBe(true);
    expect(serverRes.passwordToHash).toBe('123456');
  });

  it('3. aceita "123456" em conta antiga (< 2026-11-18) com Des_Senha_Hash NULL ou vazio', async () => {
    for (const storedHash of [null, '']) {
      const clientRes = verifyClientFallbackPassword({
        storedHash,
        matricula: 'PNT-1003',
        createdAt: legacyCreatedAt,
        inputPassword: '123456',
      });
      expect(clientRes.valid).toBe(true);
      expect(clientRes.migratedLegacyDefault).toBe(true);
      expect(clientRes.shouldRehashToBcrypt).toBe(true);
      expect(clientRes.passwordToHash).toBe('123456');

      const serverRes = await verifyLoginPassword({
        storedHash,
        matricula: 'PNT-1003',
        createdAt: legacyCreatedAt,
        inputPassword: '123456',
      });
      expect(serverRes.valid).toBe(true);
      expect(serverRes.migratedLegacyDefault).toBe(true);
      expect(serverRes.shouldRehashToBcrypt).toBe(true);
      expect(serverRes.passwordToHash).toBe('123456');
    }
  });

  it('4. aceita "123456" em conta antiga com placeholder google_oauth_authenticated (texto ou bcrypt)', async () => {
    const googleBcrypt = bcrypt.hashSync('google_oauth_authenticated', 10);

    for (const storedHash of ['google_oauth_authenticated', googleBcrypt]) {
      const clientRes = verifyClientFallbackPassword({
        storedHash,
        matricula: 'PNT-1004',
        createdAt: legacyCreatedAt,
        inputPassword: '123456',
      });
      expect(clientRes.valid).toBe(true);
      expect(clientRes.migratedLegacyDefault).toBe(true);
      expect(clientRes.shouldRehashToBcrypt).toBe(true);
      expect(clientRes.passwordToHash).toBe('123456');

      const serverRes = await verifyLoginPassword({
        storedHash,
        matricula: 'PNT-1004',
        createdAt: legacyCreatedAt,
        inputPassword: '123456',
      });
      expect(serverRes.valid).toBe(true);
      expect(serverRes.migratedLegacyDefault).toBe(true);
      expect(serverRes.shouldRehashToBcrypt).toBe(true);
      expect(serverRes.passwordToHash).toBe('123456');
    }
  });

  it('5. aceita "123456" e matrícula em caixa distinta para conta antiga com senha provisória da matrícula', async () => {
    const matBcrypt = bcrypt.hashSync('PNT-3862', 10);

    for (const storedHash of ['PNT-3862', matBcrypt]) {
      const with123Client = verifyClientFallbackPassword({
        storedHash,
        matricula: 'PNT-3862',
        createdAt: legacyCreatedAt,
        inputPassword: '123456',
      });
      expect(with123Client.valid).toBe(true);
      expect(with123Client.migratedLegacyDefault).toBe(true);
      expect(with123Client.shouldRehashToBcrypt).toBe(true);

      const with123Server = await verifyLoginPassword({
        storedHash,
        matricula: 'PNT-3862',
        createdAt: legacyCreatedAt,
        inputPassword: '123456',
      });
      expect(with123Server.valid).toBe(true);
      expect(with123Server.migratedLegacyDefault).toBe(true);
      expect(with123Server.shouldRehashToBcrypt).toBe(true);

      const withLowerMatClient = verifyClientFallbackPassword({
        storedHash,
        matricula: 'PNT-3862',
        createdAt: legacyCreatedAt,
        inputPassword: 'pnt-3862',
      });
      expect(withLowerMatClient.valid).toBe(true);

      const withLowerMatServer = await verifyLoginPassword({
        storedHash,
        matricula: 'PNT-3862',
        createdAt: legacyCreatedAt,
        inputPassword: 'pnt-3862',
      });
      expect(withLowerMatServer.valid).toBe(true);
    }
  });

  it('6. rejeita "123456" e matrícula se conta antiga já definiu senha própria personalizada', async () => {
    const customHash = bcrypt.hashSync('MinhaSenha@2026', 10);

    expect(
      verifyClientFallbackPassword({
        storedHash: customHash,
        matricula: 'PNT-3862',
        createdAt: legacyCreatedAt,
        inputPassword: '123456',
        explicitPasswordChangedLocally: true,
      }).valid
    ).toBe(false);

    expect(
      (
        await verifyLoginPassword({
          storedHash: customHash,
          matricula: 'PNT-3862',
          createdAt: legacyCreatedAt,
          inputPassword: '123456',
        })
      ).valid
    ).toBe(false);

    const blockedMat = verifyClientFallbackPassword({
      storedHash: customHash,
      matricula: 'PNT-3862',
      createdAt: legacyCreatedAt,
      inputPassword: 'PNT-3862',
      explicitPasswordChangedLocally: true,
    });
    expect(blockedMat.valid).toBe(false);
    expect(blockedMat.blockedMatriculaAfterChange).toBe(true);

    expect(
      (
        await verifyLoginPassword({
          storedHash: customHash,
          matricula: 'PNT-3862',
          createdAt: legacyCreatedAt,
          inputPassword: 'PNT-3862',
        })
      ).valid
    ).toBe(false);

    expect(
      verifyClientFallbackPassword({
        storedHash: customHash,
        matricula: 'PNT-3862',
        createdAt: legacyCreatedAt,
        inputPassword: 'MinhaSenha@2026',
        explicitPasswordChangedLocally: true,
      }).valid
    ).toBe(true);

    expect(
      (
        await verifyLoginPassword({
          storedHash: customHash,
          matricula: 'PNT-3862',
          createdAt: legacyCreatedAt,
          inputPassword: 'MinhaSenha@2026',
        })
      ).valid
    ).toBe(true);
  });

  it('7. rejeita "123456" em contas novas (>= 2026-11-18) com matrícula provisória ou hash vazio', async () => {
    const modernMatHash = bcrypt.hashSync('PNT-9999', 10);

    for (const storedHash of [modernMatHash, null]) {
      expect(
        verifyClientFallbackPassword({
          storedHash,
          matricula: 'PNT-9999',
          createdAt: modernCreatedAt,
          inputPassword: '123456',
        }).valid
      ).toBe(false);

      expect(
        (
          await verifyLoginPassword({
            storedHash,
            matricula: 'PNT-9999',
            createdAt: modernCreatedAt,
            inputPassword: '123456',
          })
        ).valid
      ).toBe(false);
    }

    expect(
      verifyClientFallbackPassword({
        storedHash: modernMatHash,
        matricula: 'PNT-9999',
        createdAt: modernCreatedAt,
        inputPassword: 'PNT-9999',
      }).valid
    ).toBe(true);

    expect(
      (
        await verifyLoginPassword({
          storedHash: modernMatHash,
          matricula: 'PNT-9999',
          createdAt: modernCreatedAt,
          inputPassword: 'PNT-9999',
        })
      ).valid
    ).toBe(true);
  });

  it('8. mantém "123456" funcional para conta antiga mesmo quando Dta_Atualizacao mudou após migração SQL', async () => {
    // Mesmo que explicitPasswordChangedLocally=true por Dta_Atualizacao > Dta_Cadastro após script SQL 05/09,
    // o hash no banco continua sendo o da matrícula (nunca houve senha personalizada).
    const matBcrypt = bcrypt.hashSync('PNT-3862', 10);

    const clientRes = verifyClientFallbackPassword({
      storedHash: matBcrypt,
      matricula: 'PNT-3862',
      createdAt: legacyCreatedAt,
      inputPassword: '123456',
      explicitPasswordChangedLocally: true,
    });
    expect(clientRes.valid).toBe(true);
    expect(clientRes.migratedLegacyDefault).toBe(true);

    const serverRes = await verifyLoginPassword({
      storedHash: matBcrypt,
      matricula: 'PNT-3862',
      createdAt: legacyCreatedAt,
      inputPassword: '123456',
    });
    expect(serverRes.valid).toBe(true);
    expect(serverRes.migratedLegacyDefault).toBe(true);
  });
});
