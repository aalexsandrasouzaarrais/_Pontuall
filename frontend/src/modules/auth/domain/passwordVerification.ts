import bcrypt from 'bcryptjs';

export const LEGACY_DEFAULT_PASSWORD_CUTOFF = '2026-11-18';

export interface ClientPasswordVerificationInput {
  storedHash?: string | null;
  matricula?: string | null;
  createdAt?: string | null;
  inputPassword: string;
  explicitPasswordChangedLocally?: boolean;
}

export interface ClientPasswordVerificationResult {
  valid: boolean;
  shouldRehashToBcrypt: boolean;
  passwordToHash: string;
  migratedLegacyDefault: boolean;
  blockedMatriculaAfterChange: boolean;
}

function isBcryptHash(hash: string): boolean {
  return (
    hash.startsWith('$2a$') ||
    hash.startsWith('$2b$') ||
    hash.startsWith('$2y$')
  );
}

/**
 * Regra pura de domínio para verificação de credenciais no fluxo de contingência do Login.
 * Preserva login com '123456' para contas antigas (< 2026-11-18) que ainda não definiram senha própria,
 * sem abrir exceção para contas com senha personalizada ou cadastros novos.
 */
export function verifyClientFallbackPassword(
  input: ClientPasswordVerificationInput
): ClientPasswordVerificationResult {
  const empty: ClientPasswordVerificationResult = {
    valid: false,
    shouldRehashToBcrypt: false,
    passwordToHash: '',
    migratedLegacyDefault: false,
    blockedMatriculaAfterChange: false,
  };

  const rawPass = typeof input.inputPassword === 'string'
    ? input.inputPassword
    : String(input.inputPassword ?? '');
  const pass = rawPass.trim();
  if (!pass || pass === 'google_oauth_authenticated') return empty;

  const hash = typeof input.storedHash === 'string' ? input.storedHash.trim() : '';
  const matTrim = typeof input.matricula === 'string' ? input.matricula.trim() : '';
  const matNorm = matTrim.toLowerCase();
  const matDigits = matNorm.replace(/^pnt-|^gst-|^col-|^mat-/i, '');
  const isPasswordEqualToMatricula = Boolean(
    matNorm && (
      pass.toLowerCase() === matNorm ||
      (matDigits.length >= 3 && pass.toLowerCase() === matDigits)
    )
  );
  const isBcrypt = isBcryptHash(hash);

  const matchesMatriculaHash = (): boolean => {
    if (!matTrim || !hash) return false;
    if (!isBcrypt) {
      return hash.toLowerCase() === matNorm;
    }
    try {
      return (
        bcrypt.compareSync(matTrim, hash) ||
        bcrypt.compareSync(matTrim.toUpperCase(), hash) ||
        bcrypt.compareSync(matTrim.toLowerCase(), hash)
      );
    } catch {
      return false;
    }
  };

  const isGooglePlaceholderHash = (): boolean => {
    if (!hash) return false;
    if (!isBcrypt) return hash === 'google_oauth_authenticated';
    try {
      return bcrypt.compareSync('google_oauth_authenticated', hash);
    } catch {
      return false;
    }
  };

  const hashMatchesMat = matchesMatriculaHash();
  const googlePlaceholder = isGooglePlaceholderHash();
  const hasNoCustomPassword = !hash || googlePlaceholder || hashMatchesMat;

  // Bloqueia login usando a matrícula quando o usuário já alterou a senha provisória
  if (!hasNoCustomPassword && input.explicitPasswordChangedLocally && isPasswordEqualToMatricula) {
    return {
      ...empty,
      blockedMatriculaAfterChange: true,
    };
  }

  // 1. Validação bcrypt padrão
  if (isBcrypt) {
    try {
      let ok = bcrypt.compareSync(pass, hash);
      if (!ok && rawPass !== pass) {
        ok = bcrypt.compareSync(rawPass, hash);
      }
      if (!ok && matNorm && pass.toLowerCase() === matNorm && hashMatchesMat) {
        ok = true;
      }
      if (ok) {
        return {
          valid: true,
          shouldRehashToBcrypt: false,
          passwordToHash: '',
          migratedLegacyDefault: false,
          blockedMatriculaAfterChange: false,
        };
      }
    } catch {
      // prossegue para fallback de legado se aplicável
    }
  } else if (hash.length > 0 && hash !== 'google_oauth_authenticated') {
    // 2. Senha legada em texto plano no banco (migra para bcrypt)
    const ok =
      hash === pass ||
      (rawPass !== pass && hash === rawPass) ||
      (Boolean(matNorm) && hash.toLowerCase() === matNorm && pass.toLowerCase() === matNorm);
    if (ok) {
      return {
        valid: true,
        shouldRehashToBcrypt: true,
        passwordToHash: pass,
        migratedLegacyDefault: false,
        blockedMatriculaAfterChange: false,
      };
    }
  } else if (!hash && !input.explicitPasswordChangedLocally && Boolean(matNorm) && matNorm === pass.toLowerCase()) {
    return {
      valid: true,
      shouldRehashToBcrypt: true,
      passwordToHash: matTrim,
      migratedLegacyDefault: false,
      blockedMatriculaAfterChange: false,
    };
  }

  // 3. Fallback estrito para contas antigas (< 2026-11-18) sem senha personalizada usando '123456'
  if (pass === '123456') {
    const isPreLegacyCutoff =
      !input.createdAt || String(input.createdAt).trim() < LEGACY_DEFAULT_PASSWORD_CUTOFF;
    if (isPreLegacyCutoff && hasNoCustomPassword) {
      return {
        valid: true,
        shouldRehashToBcrypt: true,
        passwordToHash: '123456',
        migratedLegacyDefault: true,
        blockedMatriculaAfterChange: false,
      };
    }
  }

  return empty;
}
