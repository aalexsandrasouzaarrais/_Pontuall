import {
  SESSION_DEFAULT_TTL_SECONDS,
  SESSION_REMEMBER_TTL_SECONDS,
  SESSION_RENEW_THRESHOLD_SECONDS,
  applyCorsHeaders,
  authenticateRequest,
  getSupabaseAdmin,
  setSessionCookie,
  signHs256Jwt,
} from './_security.js';

export default async function handler(req, res) {
  applyCorsHeaders(req, res, 'GET,OPTIONS');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Método não permitido.' });
  }

  const auth = await authenticateRequest(req);
  if (auth.status !== 200) {
    return res.status(auth.status).json({ success: false, error: auth.error });
  }

  const supabaseAdmin = getSupabaseAdmin();
  if (!supabaseAdmin) {
    return res.status(503).json({ error: 'Serviço indisponível no servidor.' });
  }

  try {
    const { data: usuario, error } = await supabaseAdmin
      .from('TAB_Colaborador')
      .select('Idf_Colaborador, Cod_Matricula, Nme_Colaborador, Eml_Corporativo, Tpo_Perfil, Tpo_Cargo, Des_Departamento, Des_Avatar_Url, Num_Horas_Semanais, Idf_Empresa, Flg_Gestor_Master')
      .eq('Idf_Colaborador', auth.user.sub)
      .eq('Flg_Ativo', true)
      .maybeSingle();

    if (error || !usuario) {
      return res.status(404).json({ error: 'Usuário não encontrado.' });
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

    const rememberMe = Boolean(auth.user.rememberMe);
    let refreshedToken = undefined;

    if (rememberMe) {
      const nowSec = Math.floor(Date.now() / 1000);
      const remainingSec = typeof auth.user.exp === 'number' ? auth.user.exp - nowSec : 0;
      if (remainingSec < SESSION_RENEW_THRESHOLD_SECONDS || auth.user.authSource === 'cookie') {
        refreshedToken = signHs256Jwt(
          {
            sub: usuario.Idf_Colaborador,
            email: usuario.Eml_Corporativo,
            perfil: usuario.Tpo_Perfil,
            isMasterManager: Boolean(usuario.Flg_Gestor_Master),
            companyId: usuario.Idf_Empresa || null,
            rememberMe: true,
          },
          SESSION_REMEMBER_TTL_SECONDS
        );
        if (refreshedToken) {
          setSessionCookie(req, res, refreshedToken, SESSION_REMEMBER_TTL_SECONDS, { persistent: true });
        }
      }
    } else if (auth.user.authSource === 'cookie') {
      const nowSec = Math.floor(Date.now() / 1000);
      const remainingSec =
        typeof auth.user.exp === 'number'
          ? Math.max(60, Math.min(SESSION_DEFAULT_TTL_SECONDS, auth.user.exp - nowSec))
          : SESSION_DEFAULT_TTL_SECONDS;
      refreshedToken =
        signHs256Jwt(
          {
            sub: usuario.Idf_Colaborador,
            email: usuario.Eml_Corporativo,
            perfil: usuario.Tpo_Perfil,
            isMasterManager: Boolean(usuario.Flg_Gestor_Master),
            companyId: usuario.Idf_Empresa || null,
            rememberMe: false,
          },
          remainingSec
        ) || undefined;
    }

    return res.status(200).json({
      success: true,
      rememberMe,
      ...(refreshedToken ? { token: refreshedToken } : {}),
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
        isMasterManager: Boolean(usuario.Flg_Gestor_Master),
        managerIds: gestorIds,
      },
    });
  } catch {
    return res.status(500).json({ error: 'Erro interno no servidor.' });
  }
}
