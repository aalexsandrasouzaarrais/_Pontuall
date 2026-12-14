import bcrypt from 'bcryptjs';
import {
  SESSION_DEFAULT_TTL_SECONDS,
  SESSION_REMEMBER_TTL_SECONDS,
  applyCorsHeaders,
  checkRateLimit,
  escapeLikePattern,
  getSupabaseAdmin,
  isValidEmail,
  quotePostgrestValue,
  safeParseJsonBody,
  setSessionCookie,
  signHs256Jwt,
  verifyLoginPassword,
} from './_security.js';

export default async function handler(req, res) {
  applyCorsHeaders(req, res);

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido.' });
  }

  if (!checkRateLimit(req, res, 'login', 10)) {
    return res.status(429).json({ error: 'Muitas tentativas de login. Aguarde 15 minutos.' });
  }

  const supabaseAdmin = getSupabaseAdmin();
  if (!supabaseAdmin) {
    return res.status(503).json({ error: 'Serviço de autenticação não configurado no servidor.' });
  }

  try {
    const parsedBody = safeParseJsonBody(req);
    if (!parsedBody.ok) {
      return res.status(400).json({ error: parsedBody.error });
    }
    const { identificador, email, senha, perfil, rememberMe, manterConectado } = parsedBody.data;
    const rawIdent = String(identificador ?? email ?? '').trim();
    const keepConnected = rememberMe === true || manterConectado === true;
    const ttlSeconds = keepConnected ? SESSION_REMEMBER_TTL_SECONDS : SESSION_DEFAULT_TTL_SECONDS;

    if (!rawIdent || !senha || typeof senha !== 'string' || !senha.trim()) {
      return res.status(400).json({ error: 'E-mail/matrícula e senha são obrigatórios.' });
    }

    let usuario = null;

    if (rawIdent.includes('@')) {
      if (!isValidEmail(rawIdent)) {
        return res.status(400).json({ error: 'Informe um e-mail corporativo válido.' });
      }

      const cleanEmail = rawIdent.toLowerCase();
      const quotedEmail = quotePostgrestValue(escapeLikePattern(cleanEmail));

      const { data: emailRows, error } = await supabaseAdmin
        .from('TAB_Colaborador')
        .select('Idf_Colaborador, Cod_Matricula, Nme_Colaborador, Eml_Corporativo, Eml_Secundario, Tpo_Perfil, Tpo_Cargo, Des_Departamento, Des_Avatar_Url, Num_Horas_Semanais, Idf_Empresa, Flg_Gestor_Master, Des_Senha_Hash, Flg_Ativo, Dta_Cadastro, Dta_Atualizacao')
        .or(`Eml_Corporativo.ilike.${quotedEmail},Eml_Secundario.ilike.${quotedEmail}`)
        .eq('Flg_Ativo', true)
        .limit(5);

      if (error) {
        return res.status(500).json({ error: 'Erro interno ao processar autenticação.' });
      }
      usuario =
        (emailRows || []).find(
          (r) =>
            String(r.Eml_Corporativo || '').trim().toLowerCase() === cleanEmail ||
            String(r.Eml_Secundario || '').trim().toLowerCase() === cleanEmail
        ) || null;
    } else {
      if (rawIdent.length > 60) {
        return res.status(400).json({ error: 'Matrícula inválida.' });
      }

      const candidates = [rawIdent];
      if (!rawIdent.includes('-') && /^[a-z0-9]{3,}$/i.test(rawIdent)) {
        for (const prefix of ['PNT-', 'GST-', 'COL-', 'PJ-', 'MAT-']) {
          candidates.push(`${prefix}${rawIdent}`);
        }
      }
      const orFilter = candidates
        .map((c) => `Cod_Matricula.ilike.${quotePostgrestValue(escapeLikePattern(c))}`)
        .join(',');

      const { data: rows, error } = await supabaseAdmin
        .from('TAB_Colaborador')
        .select('Idf_Colaborador, Cod_Matricula, Nme_Colaborador, Eml_Corporativo, Eml_Secundario, Tpo_Perfil, Tpo_Cargo, Des_Departamento, Des_Avatar_Url, Num_Horas_Semanais, Idf_Empresa, Flg_Gestor_Master, Des_Senha_Hash, Flg_Ativo, Dta_Cadastro, Dta_Atualizacao')
        .or(orFilter)
        .eq('Flg_Ativo', true)
        .limit(10);

      if (error) {
        return res.status(500).json({ error: 'Erro interno ao processar autenticação.' });
      }

      if (rows && rows.length > 0) {
        const candidateSet = new Set(candidates.map((c) => c.toLowerCase()));
        const normIdent = rawIdent.toLowerCase();
        const exactPool = rows.filter((r) =>
          candidateSet.has(String(r.Cod_Matricula || '').trim().toLowerCase())
        );
        usuario =
          exactPool.find((r) => String(r.Cod_Matricula || '').trim().toLowerCase() === normIdent) ||
          exactPool[0] ||
          null;
      }
    }

    if (!usuario) {
      return res.status(401).json({ error: 'E-mail, matrícula ou senha inválidos.' });
    }

    const passCheck = await verifyLoginPassword({
      storedHash: usuario.Des_Senha_Hash,
      matricula: usuario.Cod_Matricula,
      createdAt: usuario.Dta_Cadastro,
      inputPassword: senha,
    });
    const senhaValida = passCheck.valid;
    if (senhaValida && passCheck.shouldRehashToBcrypt && passCheck.passwordToHash) {
      try {
        const novoHash = await bcrypt.hash(passCheck.passwordToHash, 12);
        await supabaseAdmin
          .from('TAB_Colaborador')
          .update({ Des_Senha_Hash: novoHash })
          .eq('Idf_Colaborador', usuario.Idf_Colaborador);
      } catch {
        // Não bloqueia login caso a atualização oportunista do hash falhe
      }
    }

    if (!senhaValida) {
      return res.status(401).json({ error: 'E-mail, matrícula ou senha inválidos.' });
    }

    if (perfil && usuario.Tpo_Perfil !== perfil) {
      return res.status(403).json({
        error: 'Esta conta pertence a outro perfil de acesso. Selecione a aba correspondente.',
      });
    }

    let companyCnpj = undefined;
    if (usuario.Idf_Empresa) {
      const { data: emp } = await supabaseAdmin
        .from('TAB_Empresa')
        .select('Num_CNPJ')
        .eq('Idf_Empresa', usuario.Idf_Empresa)
        .maybeSingle();
      companyCnpj = emp?.Num_CNPJ;
    }

    let gestorIds = [];
    if (usuario.Tpo_Perfil === 'colaborador') {
      const { data: vinculos } = await supabaseAdmin
        .from('TAB_Gestor_Colaborador')
        .select('Idf_Gestor')
        .eq('Idf_Colaborador', usuario.Idf_Colaborador);
      if (vinculos) {
        gestorIds = vinculos.map((v) => v.Idf_Gestor);
      }
    }

    const token = signHs256Jwt(
      {
        sub: usuario.Idf_Colaborador,
        email: usuario.Eml_Corporativo,
        perfil: usuario.Tpo_Perfil,
        isMasterManager: Boolean(usuario.Flg_Gestor_Master),
        companyId: usuario.Idf_Empresa || null,
        rememberMe: keepConnected,
      },
      ttlSeconds
    );

    if (!token) {
      return res.status(503).json({ error: 'Serviço de autenticação temporariamente indisponível.' });
    }

    setSessionCookie(req, res, token, ttlSeconds, { persistent: keepConnected });

    return res.status(200).json({
      success: true,
      token,
      rememberMe: keepConnected,
      expiresInSeconds: ttlSeconds,
      colaborador: {
        id: usuario.Idf_Colaborador,
        matricula: usuario.Cod_Matricula,
        nome: usuario.Nme_Colaborador,
        email: usuario.Eml_Corporativo,
        perfil: usuario.Tpo_Perfil,
        cargo: usuario.Tpo_Cargo,
        departamento: usuario.Des_Departamento,
        avatar: usuario.Des_Avatar_Url,
        horasSemanais: usuario.Num_Horas_Semanais,
        companyId: usuario.Idf_Empresa,
        companyCnpj,
        isMasterManager: usuario.Flg_Gestor_Master || false,
        managerIds: gestorIds,
      },
    });
  } catch {
    return res.status(500).json({ error: 'Erro interno no servidor.' });
  }
}
