import type { Employee } from '@/types';

export type ServerSessionMeResult =
  | {
      status: 'ok';
      colaborador: any;
      token?: string;
      rememberMe: boolean;
    }
  | {
      status: 'unauthorized';
      httpStatus: number;
    }
  | {
      status: 'unavailable';
    };

/**
 * Monta a lista priorizada de endpoints de autenticação (backend configurado, Vercel /api, localhost dev).
 */
export function buildAuthApiEndpoints(path: string): string[] {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const backendBase = (
    import.meta.env.VITE_BACKEND_URL ||
    import.meta.env.VITE_API_URL ||
    ''
  ).replace(/\/+$/, '');

  return [
    ...(backendBase ? [`${backendBase}${normalizedPath}`] : []),
    normalizedPath,
    ...(import.meta.env.DEV ? [`http://localhost:5000${normalizedPath}`] : []),
  ];
}

/**
 * Consulta /api/auth/me enviando cookie HttpOnly (credentials: 'include') e Bearer token opcional.
 */
export async function fetchCurrentSessionFromServer(
  bearerToken?: string | null
): Promise<ServerSessionMeResult> {
  if (typeof fetch === 'undefined') {
    return { status: 'unavailable' };
  }

  const endpoints = buildAuthApiEndpoints('/api/auth/me');
  const cleanToken = bearerToken ? bearerToken.trim() : '';

  for (const endpoint of endpoints) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const controller = new AbortController();
      timer = setTimeout(() => controller.abort(), 3500);
      const headers: Record<string, string> = {};
      if (cleanToken) {
        headers.Authorization = `Bearer ${cleanToken}`;
      }

      const res = await fetch(endpoint, {
        method: 'GET',
        credentials: 'include',
        headers,
        signal: controller.signal,
      });

      if (res.status === 401 || res.status === 403) {
        return { status: 'unauthorized', httpStatus: res.status };
      }

      if (res.ok) {
        const json = await res.json().catch(() => null);
        if (json?.success && json?.colaborador) {
          return {
            status: 'ok',
            colaborador: json.colaborador,
            token: typeof json.token === 'string' ? json.token : undefined,
            rememberMe: json.rememberMe === true,
          };
        }
      }
    } catch {
      // Endpoint indisponível ou timeout; tenta próximo endpoint sem invalidar sessão offline
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  return { status: 'unavailable' };
}

/**
 * Converte o DTO `colaborador` retornado por /api/auth/me ou /api/auth/login
 * para o modelo Employee, papel no sistema e registro persistido em storage.
 */
export function mapServerColaboradorToSession(c: any): {
  employee: Employee;
  systemRole: 'manager' | 'employee';
  storageRecord: Record<string, any>;
} {
  const perfilLower = String(c?.perfil || 'colaborador').toLowerCase();
  const isRhUser = perfilLower === 'rh' || c?.isMasterManager === true;
  const systemRole: 'manager' | 'employee' =
    perfilLower === 'rh' || perfilLower === 'gestor' || perfilLower === 'manager'
      ? 'manager'
      : 'employee';

  const employee: Employee = {
    id: c.id,
    name: c.nome || 'Colaborador',
    role: c.cargo || (systemRole === 'manager' ? 'Gestor Geral' : 'Colaborador'),
    department: c.departamento || 'Geral',
    avatar: c.avatar || '',
    email: c.email || '',
    phone: '',
    standardHoursPerWeek: Number(c.horasSemanais) || 40,
    registrationId: c.matricula || '',
    companyId: c.companyId || undefined,
    companyCnpj: c.companyCnpj,
    isMasterManager: Boolean(c.isMasterManager),
    isRh: isRhUser,
    roleType:
      perfilLower === 'rh'
        ? 'rh'
        : perfilLower === 'gestor'
        ? 'gestor'
        : 'colaborador',
    managerIds: Array.isArray(c.managerIds) ? c.managerIds : [],
  };

  const storageRecord = {
    Idf_Colaborador: employee.id,
    Nme_Colaborador: employee.name,
    Eml_Corporativo: employee.email,
    Cod_Matricula: employee.registrationId,
    Tpo_Perfil: employee.roleType,
    Tpo_Cargo: employee.role,
    Des_Departamento: employee.department,
    Des_Avatar_Url: employee.avatar,
    Idf_Empresa: employee.companyId,
    Flg_Gestor_Master: Boolean(employee.isMasterManager || isRhUser),
    ...employee,
  };

  return { employee, systemRole, storageRecord };
}
