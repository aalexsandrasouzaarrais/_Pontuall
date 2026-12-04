import { supabase } from '@/shared/services/supabase';
import { safeStorage } from '@/shared/utils/safeStorage';
import { toLocalDateString } from '@/shared/utils/dateUtils';
import { sanitizeSafeUrl } from '@/shared/utils/security';
import { createShiftSupabase, deleteShiftSupabase } from '@/modules/shifts/services/shiftService';
import { Employee, Shift } from '@/types';
import {
  AttendanceOrigin,
  AttendanceReconciliationItem,
  AttendanceReconciliationResult,
  EnrollmentStatus,
  ManualAttendanceDecisionItem,
  Training,
  TrainingCreateInput,
  TrainingEnrollment,
  TrainingPenalty,
  TrainingUpdateInput,
} from '../types/training';
import {
  canEnrollInTraining,
  computeDefaultEnrollmentWindow,
  computeRemainingSeats,
  deriveTrainingStatus,
  detectTrainingVideoProvider,
  extractOnlineRoomCode,
  isRoleMandatoryForTraining,
  isSupportedTrainingVideoUrl,
  validateLeaderDecision,
  VISIBLE_PARTICIPANT_STATUSES,
} from '../domain/enrollmentRules';
import {
  evaluateMeetAttendance,
  parseGoogleMeetAttendanceCsv,
  reconcileMeetCsvWithEnrollments,
} from '../domain/meetAttendanceRules';
import {
  buildNoShowPenaltyRecord,
  getActiveSuspensionSummary,
  validateEarlyCancellation,
} from '../domain/noShowPolicy';

export interface TrainingWorkspaceData {
  trainings: Training[];
  enrollments: TrainingEnrollment[];
  penalties: TrainingPenalty[];
  usingLocalFallback: boolean;
  tablesMissing: boolean;
}

export interface ShiftTrainingDetailInfo {
  trainingId: string;
  program: Training['program'];
  modality: Training['modality'];
  maxSeats: number;
  occupiedSeats: number;
  remainingSeats: number;
  isMandatory: boolean;
  participants: {
    id: string;
    name: string;
    role?: string;
    avatar?: string;
    status: EnrollmentStatus;
  }[];
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(val?: string | null): val is string {
  return typeof val === 'string' && UUID_RE.test(val.trim());
}

function generateLocalId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function isMissingDatabaseObjectError(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    code === 'PGRST202' ||
    msg.includes('does not exist') ||
    msg.includes('schema cache') ||
    msg.includes('could not find the table') ||
    msg.includes('could not find the function')
  );
}

function getStorageKey(companyId?: string | null): string {
  const safeCompany = (companyId || 'default').replace(/[^a-zA-Z0-9_-]/g, '');
  return `pontual_training_workspace_${safeCompany}`;
}

interface LocalStoreSnapshot {
  trainings: Training[];
  enrollments: TrainingEnrollment[];
  penalties: TrainingPenalty[];
}

function readLocalStore(companyId?: string | null): LocalStoreSnapshot {
  try {
    const raw = safeStorage.getItem(getStorageKey(companyId));
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        trainings: Array.isArray(parsed?.trainings) ? parsed.trainings : [],
        enrollments: Array.isArray(parsed?.enrollments) ? parsed.enrollments : [],
        penalties: Array.isArray(parsed?.penalties) ? parsed.penalties : [],
      };
    }
  } catch {}
  return { trainings: [], enrollments: [], penalties: [] };
}

function writeLocalStore(companyId: string | undefined | null, data: LocalStoreSnapshot): void {
  try {
    safeStorage.setItem(getStorageKey(companyId), JSON.stringify(data));
  } catch {}
}

function extractTimeHHMM(isoString: string, fallback = '09:00'): string {
  const dt = new Date(isoString);
  if (isNaN(dt.getTime())) return fallback;
  return `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
}

function sanitizeTrainingMeetUrl(url?: string | null): string | undefined {
  if (!url) return undefined;
  const safe = sanitizeSafeUrl(url, { fallback: '' });
  if (!safe || safe === '#') return undefined;
  return safe;
}

function mapRowToTraining(row: any): Training {
  const mandatoryRoles = Array.isArray(row.Des_Cargos_Obrigatorios_Json)
    ? row.Des_Cargos_Obrigatorios_Json.map((r: any) => String(r))
    : [];

  return {
    id: row.Idf_Treinamento,
    companyId: row.Idf_Empresa,
    createdById: row.Idf_Criado_Por || null,
    title: row.Nme_Titulo || 'Treinamento',
    description: row.Des_Descricao || '',
    program: row.Tpo_Programa || 'MoveOn',
    modality: row.Tpo_Modalidade || 'meet_ao_vivo',
    meetUrl: row.Url_Meet || undefined,
    meetRoomCode: extractOnlineRoomCode(row.Url_Meet).roomCode || row.Cod_Meet_Room || null,
    location: row.Des_Local || undefined,
    startAt: row.Dta_Inicio,
    endAt: row.Dta_Fim,
    enrollmentStartAt: row.Dta_Inicio_Inscricao,
    enrollmentEndAt: row.Dta_Fim_Inscricao,
    maxSeats: Number(row.Num_Max_Vagas) || 1,
    minAttendancePercent: Number(row.Num_Percentual_Minimo_Presenca) || 80,
    isMandatory: Boolean(row.Flg_Obrigatorio),
    mandatoryRoles,
    status: row.Tpo_Status || 'aberto',
    active: row.Flg_Ativo !== false,
    createdAt: row.Dta_Cadastro,
    updatedAt: row.Dta_Atualizacao,
  };
}

function mapRowToEnrollment(row: any, employeeMap: Map<string, Employee>): TrainingEnrollment {
  const emp = employeeMap.get(row.Idf_Colaborador);
  const colabJoin = row.TAB_Colaborador;
  return {
    id: row.Idf_Inscricao,
    companyId: row.Idf_Empresa,
    trainingId: row.Idf_Treinamento,
    employeeId: row.Idf_Colaborador,
    employeeName: colabJoin?.Nme_Colaborador || emp?.name || 'Colaborador',
    employeeRole: colabJoin?.Tpo_Cargo || emp?.role || '',
    employeeDepartment: colabJoin?.Des_Departamento || emp?.department || '',
    employeeEmail: colabJoin?.Eml_Corporativo || emp?.email || '',
    employeeAvatar: colabJoin?.Des_Avatar_Url || emp?.avatar || '',
    linkedShiftId: row.Idf_Turno_Vinculado || null,
    enrolledById: row.Idf_Inscrito_Por || null,
    leaderApproverId: row.Idf_Lider_Aprovador || null,
    status: row.Tpo_Status || 'pendente_lider',
    watchedMinutes: Number(row.Num_Minutos_Assistidos) || 0,
    watchedPercent: Number(row.Num_Percentual_Assistido) || 0,
    attendanceOrigin: row.Tpo_Origem_Presenca || null,
    leaderJustification: row.Des_Justificativa_Lider || '',
    absenceJustification: row.Des_Justificativa_Ausencia || '',
    employeeAcknowledged: Boolean(row.Flg_Ciente_Colaborador),
    enrolledAt: row.Dta_Inscricao || new Date().toISOString(),
    decidedAt: row.Dta_Decisao || null,
    attendanceEvaluatedAt: row.Dta_Presenca_Apurada || null,
  };
}

function mapRowToPenalty(row: any): TrainingPenalty {
  return {
    id: row.Idf_Penalidade,
    companyId: row.Idf_Empresa,
    employeeId: row.Idf_Colaborador,
    originEnrollmentId: row.Idf_Inscricao_Origem || null,
    accumulatedNoShows: Number(row.Num_Faltas_Acumuladas) || 1,
    remainingBlockedTrainings: Number(row.Num_Treinamentos_Suspensos_Restantes) || 0,
    reason: row.Des_Motivo || '',
    recordedAt: row.Dta_Registro || new Date().toISOString(),
  };
}

function hydrateEnrollmentEmployeeFields(
  enrollments: TrainingEnrollment[],
  employees: Employee[]
): TrainingEnrollment[] {
  const empMap = new Map(employees.map((e) => [e.id, e]));
  return enrollments.map((e) => {
    const emp = empMap.get(e.employeeId);
    if (!emp) return e;
    return {
      ...e,
      employeeName: e.employeeName || emp.name,
      employeeRole: e.employeeRole || emp.role,
      employeeDepartment: e.employeeDepartment || emp.department,
      employeeEmail: e.employeeEmail || emp.email,
      employeeAvatar: e.employeeAvatar || emp.avatar,
    };
  });
}

async function createLinkedCalendarShiftForEnrollment(params: {
  training: Training;
  employee: Pick<Employee, 'id' | 'name'>;
  onShiftCreated?: (shift: Shift) => void;
}): Promise<Shift | null> {
  const startDt = new Date(params.training.startAt);
  const shiftDate = !isNaN(startDt.getTime()) ? toLocalDateString(startDt) : toLocalDateString(new Date());
  const startTime = extractTimeHHMM(params.training.startAt, '09:00');
  const endTime = extractTimeHHMM(params.training.endAt, '11:00');
  const safeMeet = sanitizeTrainingMeetUrl(params.training.meetUrl);
  const videoProvider = detectTrainingVideoProvider(params.training.meetUrl, params.training.meetRoomCode);
  const onlineWorkplaceLabel =
    videoProvider === 'daily'
      ? 'Online — Daily.co'
      : videoProvider === 'google_meet'
      ? 'Online — Google Meet'
      : 'Online — Ao Vivo';
  const onlineNoteLabel =
    videoProvider === 'daily'
      ? 'Ao vivo via Daily.co'
      : videoProvider === 'google_meet'
      ? 'Ao vivo via Google Meet'
      : 'Ao vivo online';

  const candidate: Partial<Shift> = {
    employeeId: params.employee.id,
    date: shiftDate,
    startTime,
    endTime,
    breakMinutes: 0,
    status: 'published',
    attendanceStatus: 'pending',
    type: 'training',
    title: `[Treinamento] ${params.training.title}`,
    meetingLink: params.training.modality === 'meet_ao_vivo' ? safeMeet : undefined,
    workplace:
      params.training.modality === 'presencial'
        ? params.training.location || 'Presencial'
        : onlineWorkplaceLabel,
    projectTag: params.training.program,
    notes: `${params.training.program} • ${
      params.training.modality === 'meet_ao_vivo' ? onlineNoteLabel : 'Presencial'
    }${params.training.isMandatory ? ' • Obrigatório' : ''}`,
    color: {
      label: 'Azul Oceano',
      bg: '#18324a',
      border: '#284e72',
      text: '#ffffff',
      category: 'Treinamento / Onboarding',
    },
  };

  let created: Shift | null = null;
  if (isUuid(params.employee.id)) {
    created = await createShiftSupabase(candidate);
  }

  if (!created) {
    created = {
      id: generateLocalId('shift-trn'),
      employeeId: params.employee.id,
      date: shiftDate,
      startTime,
      endTime,
      breakMinutes: 0,
      status: 'published',
      attendanceStatus: 'pending',
      type: 'training',
      title: candidate.title,
      meetingLink: candidate.meetingLink,
      workplace: candidate.workplace,
      projectTag: candidate.projectTag,
      notes: candidate.notes,
      color: candidate.color,
    };
  }

  params.onShiftCreated?.(created);
  return created;
}

export async function fetchTrainingWorkspace(
  companyId: string | undefined | null,
  employees: Employee[] = []
): Promise<TrainingWorkspaceData> {
  const empMap = new Map(employees.map((e) => [e.id, e]));

  if (!isUuid(companyId)) {
    const local = readLocalStore(companyId);
    return {
      trainings: local.trainings,
      enrollments: hydrateEnrollmentEmployeeFields(local.enrollments, employees),
      penalties: local.penalties,
      usingLocalFallback: true,
      tablesMissing: false,
    };
  }

  try {
    const [trRes, enRes, penRes] = await Promise.all([
      supabase
        .from('TAB_Treinamento')
        .select('*')
        .eq('Idf_Empresa', companyId)
        .eq('Flg_Ativo', true)
        .order('Dta_Inicio', { ascending: true }),
      supabase
        .from('TAB_Treinamento_Inscricao')
        .select('*')
        .eq('Idf_Empresa', companyId)
        .order('Dta_Inscricao', { ascending: false }),
      supabase
        .from('TAB_Treinamento_Penalidade')
        .select('*')
        .eq('Idf_Empresa', companyId)
        .order('Dta_Registro', { ascending: false }),
    ]);

    const firstError = trRes.error || enRes.error || penRes.error;
    if (firstError) {
      if (isMissingDatabaseObjectError(firstError)) {
        const local = readLocalStore(companyId);
        return {
          trainings: local.trainings,
          enrollments: hydrateEnrollmentEmployeeFields(local.enrollments, employees),
          penalties: local.penalties,
          usingLocalFallback: true,
          tablesMissing: true,
        };
      }
      throw firstError;
    }

    const enrollments = (enRes.data || []).map((row) => mapRowToEnrollment(row, empMap));
    const trainings = (trRes.data || []).map((row) => {
      const mapped = mapRowToTraining(row);
      const tEnrollments = enrollments.filter((e) => e.trainingId === mapped.id);
      return {
        ...mapped,
        status: deriveTrainingStatus(mapped, tEnrollments),
      };
    });
    const penalties = (penRes.data || []).map(mapRowToPenalty);

    return {
      trainings,
      enrollments,
      penalties,
      usingLocalFallback: false,
      tablesMissing: false,
    };
  } catch (err: any) {
    console.warn('[trainingService] Contingência local ativada ao carregar treinamentos:', err?.message);
    const local = readLocalStore(companyId);
    return {
      trainings: local.trainings,
      enrollments: hydrateEnrollmentEmployeeFields(local.enrollments, employees),
      penalties: local.penalties,
      usingLocalFallback: true,
      tablesMissing: isMissingDatabaseObjectError(err),
    };
  }
}

interface ServerEndpointResult<T = any> {
  ok: boolean;
  fromServer: boolean;
  status: number;
  data?: T;
  error?: string;
}

async function postTrainingServerEndpoint<T = any>(
  actionPath: string,
  payload: Record<string, unknown>,
  timeoutMs = 12000
): Promise<ServerEndpointResult<T>> {
  if (typeof fetch === 'undefined') {
    return { ok: false, fromServer: false, status: 0, error: 'Fetch indisponível neste ambiente.' };
  }

  const backendBase = (import.meta.env.VITE_BACKEND_URL || import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');
  const endpoints = [
    ...(backendBase ? [`${backendBase}/api/training/${actionPath}`] : []),
    `/api/training/${actionPath}`,
    ...(import.meta.env.DEV ? [`http://localhost:5000/api/training/${actionPath}`] : []),
  ];

  let authToken = safeStorage.getItem('pontual_auth_token');
  if (!authToken) {
    try {
      const { data } = await supabase.auth.getSession();
      authToken = data?.session?.access_token || null;
    } catch {}
  }

  let lastServerError: { status: number; error: string } | null = null;

  for (const endpoint of endpoints) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const response = await fetch(endpoint, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      clearTimeout(timer);

      const json = await response.json().catch(() => null);
      if (response.ok && json?.ok) {
        return { ok: true, fromServer: true, status: response.status, data: json as T };
      }

      if (json && typeof json === 'object' && typeof json.error === 'string' && json.error.trim()) {
        const errorMessage =
          response.status === 401 && !authToken
            ? 'Autenticação obrigatória no servidor. Clique em Sair (Logout) e faça login novamente com o backend rodando.'
            : json.error;
        lastServerError = { status: response.status, error: errorMessage };
        if (
          response.status === 400 ||
          response.status === 401 ||
          response.status === 403 ||
          response.status === 404
        ) {
          return {
            ok: false,
            fromServer: true,
            status: response.status,
            error: errorMessage,
          };
        }
      }
    } catch {
      // Endpoint indisponivel; segue para proximo
    }
  }

  if (lastServerError) {
    return {
      ok: false,
      fromServer: true,
      status: lastServerError.status,
      error: lastServerError.error,
    };
  }

  return { ok: false, fromServer: false, status: 0 };
}

export async function createGoogleMeetTrainingRoom(params: {
  trainingId?: string;
} = {}): Promise<{ ok: boolean; meetingCode?: string; meetingUri?: string; error?: string }> {
  const res = await postTrainingServerEndpoint<{
    ok: boolean;
    meetingCode?: string;
    meetingUri?: string;
    error?: string;
  }>('meet-room', params);

  if (!res.ok || !res.data?.meetingUri || !res.data?.meetingCode) {
    return {
      ok: false,
      error:
        res.error ||
        'Não foi possível criar a sala automática no Google Meet. Verifique se o backend (localhost:5000) ou API serverless está rodando com GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET e GOOGLE_REFRESH_TOKEN configurados.',
    };
  }

  return {
    ok: true,
    meetingCode: res.data.meetingCode,
    meetingUri: res.data.meetingUri,
  };
}

export async function createDailyTrainingRoom(params: {
  title?: string;
  startAt: string;
  endAt: string;
  maxSeats: number;
  trainingId?: string;
}): Promise<{ ok: boolean; roomName?: string; roomUrl?: string; expiresAt?: string; error?: string }> {
  const res = await postTrainingServerEndpoint<{
    ok: boolean;
    roomName?: string;
    roomUrl?: string;
    expiresAt?: string;
    error?: string;
  }>('daily-room', params);

  if (!res.ok || !res.data?.roomUrl || !res.data?.roomName) {
    return {
      ok: false,
      error:
        res.error ||
        'Não foi possível criar a sala automática no Daily.co. Verifique se o backend (localhost:5000) ou API serverless está rodando com DAILY_API_KEY configurada.',
    };
  }

  return {
    ok: true,
    roomName: res.data.roomName,
    roomUrl: res.data.roomUrl,
    expiresAt: res.data.expiresAt,
  };
}

export async function getDailyJoinSession(trainingId: string): Promise<{
  ok: boolean;
  joinUrl?: string;
  roomUrl?: string;
  roomName?: string;
  token?: string;
  isOwner?: boolean;
  error?: string;
}> {
  if (!isUuid(trainingId)) {
    return { ok: false, error: 'Treinamento em modo local não possui sessão autenticada no servidor.' };
  }

  const res = await postTrainingServerEndpoint<{
    ok: boolean;
    joinUrl?: string;
    roomUrl?: string;
    roomName?: string;
    token?: string;
    isOwner?: boolean;
  }>('daily-token', { trainingId });

  if (!res.ok || !res.data?.joinUrl) {
    return {
      ok: false,
      error: res.error || 'Não foi possível gerar o acesso identificado para a sala Daily.co.',
    };
  }

  return {
    ok: true,
    joinUrl: res.data.joinUrl,
    roomUrl: res.data.roomUrl,
    roomName: res.data.roomName,
    token: res.data.token,
    isOwner: Boolean(res.data.isOwner),
  };
}

export async function createTraining(
  input: TrainingCreateInput
): Promise<{ ok: boolean; training?: Training; usingLocalFallback?: boolean; error?: string }> {
  const startMs = new Date(input.startAt).getTime();
  const endMs = new Date(input.endAt).getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return { ok: false, error: 'A data/hora de término deve ser posterior ao início.' };
  }

  let cleanMeetUrl = input.modality === 'meet_ao_vivo' ? sanitizeTrainingMeetUrl(input.meetUrl) : undefined;
  let meetCode = cleanMeetUrl ? extractOnlineRoomCode(cleanMeetUrl).roomCode : null;

  if (input.modality === 'meet_ao_vivo' && input.meetUrl?.trim() && !isSupportedTrainingVideoUrl(cleanMeetUrl)) {
    return {
      ok: false,
      error:
        'Informe um link oficial válido do Daily.co (https://seu-dominio.daily.co/sala) ou Google Meet (https://meet.google.com/abc-defg-hij).',
    };
  }

  const defaultWin = computeDefaultEnrollmentWindow(input.startAt, input.enrollmentWindowDays ?? 15);
  const enrollmentStartAt = input.enrollmentStartAt || defaultWin.enrollmentStartIso;
  const enrollmentEndAt = input.enrollmentEndAt || defaultWin.enrollmentEndIso;
  const maxSeats = Math.max(1, Math.floor(Number(input.maxSeats) || 1));
  const minAttendancePercent = Math.min(100, Math.max(1, Math.floor(Number(input.minAttendancePercent) || 80)));

  if (input.modality === 'meet_ao_vivo' && !cleanMeetUrl && input.autoCreateMeetRoom) {
    const meetRes = await createGoogleMeetTrainingRoom();
    if (!meetRes.ok || !meetRes.meetingUri || !meetRes.meetingCode) {
      return {
        ok: false,
        error:
          meetRes.error ||
          'Não foi possível criar a sala automática no Google Meet. Verifique GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET e GOOGLE_REFRESH_TOKEN no servidor.',
      };
    }
    cleanMeetUrl = sanitizeTrainingMeetUrl(meetRes.meetingUri);
    meetCode = meetRes.meetingCode;
  }

  if (input.modality === 'meet_ao_vivo' && !cleanMeetUrl && input.autoCreateDailyRoom) {
    const roomRes = await createDailyTrainingRoom({
      title: input.title,
      startAt: new Date(startMs).toISOString(),
      endAt: new Date(endMs).toISOString(),
      maxSeats,
    });
    if (!roomRes.ok || !roomRes.roomUrl || !roomRes.roomName) {
      return {
        ok: false,
        error:
          roomRes.error ||
          'Não foi possível criar a sala automática no Daily.co. Verifique se o backend/API está ativo com DAILY_API_KEY.',
      };
    }
    cleanMeetUrl = sanitizeTrainingMeetUrl(roomRes.roomUrl);
    meetCode = roomRes.roomName;
  }

  const buildLocalTraining = (): Training => ({
    id: generateLocalId('trn'),
    companyId: input.companyId,
    createdById: input.createdById || null,
    title: input.title.trim(),
    description: input.description?.trim() || '',
    program: input.program,
    modality: input.modality,
    meetUrl: cleanMeetUrl,
    meetRoomCode: meetCode,
    location: input.modality === 'presencial' ? input.location?.trim().slice(0, 200) || undefined : undefined,
    startAt: new Date(startMs).toISOString(),
    endAt: new Date(endMs).toISOString(),
    enrollmentStartAt,
    enrollmentEndAt,
    maxSeats,
    minAttendancePercent,
    isMandatory: Boolean(input.isMandatory),
    mandatoryRoles: Array.isArray(input.mandatoryRoles) ? input.mandatoryRoles.filter(Boolean) : [],
    status: 'aberto',
    active: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  if (!isUuid(input.companyId)) {
    const local = readLocalStore(input.companyId);
    const created = buildLocalTraining();
    writeLocalStore(input.companyId, {
      ...local,
      trainings: [created, ...local.trainings],
    });
    return { ok: true, training: created, usingLocalFallback: true };
  }

  try {
    const payload = {
      Idf_Empresa: input.companyId,
      Idf_Criado_Por: isUuid(input.createdById) ? input.createdById : null,
      Nme_Titulo: input.title.trim().slice(0, 160),
      Des_Descricao: input.description?.trim() || null,
      Tpo_Programa: input.program,
      Tpo_Modalidade: input.modality,
      Url_Meet: cleanMeetUrl || null,
      Cod_Meet_Room: meetCode ? meetCode.slice(0, 32) : null,
      Des_Local: input.modality === 'presencial' ? input.location?.trim().slice(0, 200) || null : null,
      Dta_Inicio: new Date(startMs).toISOString(),
      Dta_Fim: new Date(endMs).toISOString(),
      Dta_Inicio_Inscricao: enrollmentStartAt,
      Dta_Fim_Inscricao: enrollmentEndAt,
      Num_Max_Vagas: maxSeats,
      Num_Percentual_Minimo_Presenca: minAttendancePercent,
      Flg_Obrigatorio: Boolean(input.isMandatory),
      Des_Cargos_Obrigatorios_Json: Array.isArray(input.mandatoryRoles) ? input.mandatoryRoles.filter(Boolean) : [],
      Tpo_Status: 'aberto',
      Flg_Ativo: true,
    };

    const { data, error } = await supabase.from('TAB_Treinamento').insert(payload).select().single();
    if (error) {
      if (isMissingDatabaseObjectError(error)) {
        const local = readLocalStore(input.companyId);
        const created = buildLocalTraining();
        writeLocalStore(input.companyId, {
          ...local,
          trainings: [created, ...local.trainings],
        });
        return { ok: true, training: created, usingLocalFallback: true };
      }
      return { ok: false, error: error.message || 'Não foi possível criar o treinamento.' };
    }

    return { ok: true, training: mapRowToTraining(data), usingLocalFallback: false };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Erro ao salvar treinamento.' };
  }
}

export async function updateTraining(
  trainingId: string,
  companyId: string,
  patch: TrainingUpdateInput
): Promise<{ ok: boolean; error?: string }> {
  const cleanMeet = patch.meetUrl !== undefined ? sanitizeTrainingMeetUrl(patch.meetUrl) : undefined;
  const meetCode = patch.meetUrl !== undefined ? extractOnlineRoomCode(cleanMeet).roomCode : undefined;

  if (!isUuid(trainingId) || !isUuid(companyId)) {
    const local = readLocalStore(companyId);
    const updated = local.trainings.map((t) =>
      t.id === trainingId
        ? {
            ...t,
            ...patch,
            meetUrl: patch.meetUrl !== undefined ? cleanMeet : t.meetUrl,
            meetRoomCode: patch.meetUrl !== undefined ? meetCode : t.meetRoomCode,
            updatedAt: new Date().toISOString(),
          }
        : t
    );
    writeLocalStore(companyId, { ...local, trainings: updated });
    return { ok: true };
  }

  try {
    const dbPatch: Record<string, any> = { Dta_Atualizacao: new Date().toISOString() };
    if (patch.title !== undefined) dbPatch.Nme_Titulo = patch.title.trim().slice(0, 160);
    if (patch.description !== undefined) dbPatch.Des_Descricao = patch.description.trim() || null;
    if (patch.program !== undefined) dbPatch.Tpo_Programa = patch.program;
    if (patch.modality !== undefined) dbPatch.Tpo_Modalidade = patch.modality;
    if (patch.meetUrl !== undefined) {
      dbPatch.Url_Meet = cleanMeet || null;
      dbPatch.Cod_Meet_Room = meetCode ? meetCode.slice(0, 32) : null;
    }
    if (patch.location !== undefined) dbPatch.Des_Local = patch.location.trim().slice(0, 200) || null;
    if (patch.startAt !== undefined) dbPatch.Dta_Inicio = patch.startAt;
    if (patch.endAt !== undefined) dbPatch.Dta_Fim = patch.endAt;
    if (patch.enrollmentStartAt !== undefined) dbPatch.Dta_Inicio_Inscricao = patch.enrollmentStartAt;
    if (patch.enrollmentEndAt !== undefined) dbPatch.Dta_Fim_Inscricao = patch.enrollmentEndAt;
    if (patch.maxSeats !== undefined) dbPatch.Num_Max_Vagas = Math.max(1, Math.floor(patch.maxSeats));
    if (patch.minAttendancePercent !== undefined) {
      dbPatch.Num_Percentual_Minimo_Presenca = Math.min(100, Math.max(1, Math.floor(patch.minAttendancePercent)));
    }
    if (patch.isMandatory !== undefined) dbPatch.Flg_Obrigatorio = patch.isMandatory;
    if (patch.mandatoryRoles !== undefined) dbPatch.Des_Cargos_Obrigatorios_Json = patch.mandatoryRoles;
    if (patch.status !== undefined) dbPatch.Tpo_Status = patch.status;

    const { error } = await supabase
      .from('TAB_Treinamento')
      .update(dbPatch)
      .eq('Idf_Treinamento', trainingId)
      .eq('Idf_Empresa', companyId);

    if (error) {
      if (isMissingDatabaseObjectError(error)) {
        const local = readLocalStore(companyId);
        writeLocalStore(companyId, {
          ...local,
          trainings: local.trainings.map((t) => (t.id === trainingId ? { ...t, ...patch } : t)),
        });
        return { ok: true };
      }
      return { ok: false, error: error.message };
    }
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Erro ao atualizar treinamento.' };
  }
}

async function persistEnrollmentDirectSupabase(params: {
  training: Training;
  employee: Employee;
  enrolledById?: string | null;
  isManagerDirect: boolean;
  leaderJustification?: string;
  targetStatus: EnrollmentStatus;
  linkedShift: Shift | null;
}): Promise<{ ok: boolean; inscricaoId?: string; tableMissing?: boolean; error?: string }> {
  const nowIso = new Date().toISOString();

  const { data: trRow, error: trErr } = await supabase
    .from('TAB_Treinamento')
    .select('Idf_Treinamento, Idf_Empresa, Num_Max_Vagas, Tpo_Status')
    .eq('Idf_Treinamento', params.training.id)
    .eq('Idf_Empresa', params.training.companyId)
    .eq('Flg_Ativo', true)
    .maybeSingle();

  if (trErr) {
    if (isMissingDatabaseObjectError(trErr)) {
      return { ok: false, tableMissing: true };
    }
    return { ok: false, error: trErr.message || 'Erro ao consultar treinamento.' };
  }

  if (!trRow) {
    return { ok: false, error: 'Treinamento não encontrado ou inativo.' };
  }

  if (trRow.Tpo_Status === 'cancelado' || trRow.Tpo_Status === 'encerrado') {
    return { ok: false, error: 'Este treinamento não está mais recebendo inscrições.' };
  }

  const { data: existingRows, error: enrErr } = await supabase
    .from('TAB_Treinamento_Inscricao')
    .select('Idf_Inscricao, Idf_Colaborador, Tpo_Status')
    .eq('Idf_Treinamento', params.training.id)
    .eq('Idf_Empresa', params.training.companyId);

  if (enrErr) {
    if (isMissingDatabaseObjectError(enrErr)) {
      return { ok: false, tableMissing: true };
    }
    return { ok: false, error: enrErr.message || 'Erro ao consultar vagas ocupadas.' };
  }

  const rows = existingRows || [];
  const occupyingStatuses = new Set(['pendente_lider', 'confirmado', 'presente', 'noshow']);
  const existingMine = rows.find((r) => r.Idf_Colaborador === params.employee.id);
  if (existingMine && occupyingStatuses.has(String(existingMine.Tpo_Status || ''))) {
    return { ok: false, error: 'Colaborador já possui inscrição registrada neste treinamento.' };
  }

  const occupiedCount = rows.filter((r) => occupyingStatuses.has(String(r.Tpo_Status || ''))).length;
  const maxSeats = Math.max(1, Number(trRow.Num_Max_Vagas || params.training.maxSeats || 1));
  if (occupiedCount >= maxSeats) {
    await supabase
      .from('TAB_Treinamento')
      .update({ Tpo_Status: 'lotado', Dta_Atualizacao: nowIso })
      .eq('Idf_Treinamento', params.training.id)
      .eq('Tpo_Status', 'aberto');
    return { ok: false, error: 'Vagas esgotadas para esta turma (sem lista de espera).' };
  }

  const turnoId = params.linkedShift && isUuid(params.linkedShift.id) ? params.linkedShift.id : null;
  const actorUuid = isUuid(params.enrolledById) ? params.enrolledById : params.employee.id;
  let inscricaoId: string | null = null;

  if (existingMine?.Idf_Inscricao) {
    const { data: updatedRow, error: updErr } = await supabase
      .from('TAB_Treinamento_Inscricao')
      .update({
        Tpo_Status: params.targetStatus,
        Idf_Inscrito_Por: actorUuid,
        Idf_Lider_Aprovador: params.isManagerDirect ? actorUuid : null,
        Idf_Turno_Vinculado: turnoId,
        Des_Justificativa_Lider: params.isManagerDirect ? params.leaderJustification || null : null,
        Des_Justificativa_Ausencia: null,
        Flg_Ciente_Colaborador: params.isManagerDirect,
        Dta_Inscricao: nowIso,
        Dta_Decisao: params.isManagerDirect ? nowIso : null,
      })
      .eq('Idf_Inscricao', existingMine.Idf_Inscricao)
      .select('Idf_Inscricao')
      .single();

    if (updErr || !updatedRow?.Idf_Inscricao) {
      return { ok: false, error: updErr?.message || 'Não foi possível atualizar a inscrição.' };
    }
    inscricaoId = updatedRow.Idf_Inscricao;
  } else {
    const { data: insertedRow, error: insErr } = await supabase
      .from('TAB_Treinamento_Inscricao')
      .insert({
        Idf_Empresa: params.training.companyId,
        Idf_Treinamento: params.training.id,
        Idf_Colaborador: params.employee.id,
        Idf_Inscrito_Por: actorUuid,
        Idf_Lider_Aprovador: params.isManagerDirect ? actorUuid : null,
        Idf_Turno_Vinculado: turnoId,
        Tpo_Status: params.targetStatus,
        Des_Justificativa_Lider: params.isManagerDirect ? params.leaderJustification || null : null,
        Flg_Ciente_Colaborador: params.isManagerDirect,
        Dta_Inscricao: nowIso,
        Dta_Decisao: params.isManagerDirect ? nowIso : null,
      })
      .select('Idf_Inscricao')
      .single();

    if (insErr) {
      if (isMissingDatabaseObjectError(insErr)) {
        return { ok: false, tableMissing: true };
      }
      return { ok: false, error: insErr.message || 'Não foi possível gravar a inscrição no banco.' };
    }
    inscricaoId = insertedRow?.Idf_Inscricao || null;
  }

  if (!inscricaoId) {
    return { ok: false, error: 'Falha ao obter identificador da inscrição gravada.' };
  }

  if (occupiedCount + 1 >= maxSeats) {
    await supabase
      .from('TAB_Treinamento')
      .update({ Tpo_Status: 'lotado', Dta_Atualizacao: nowIso })
      .eq('Idf_Treinamento', params.training.id);
  }

  return { ok: true, inscricaoId };
}

export async function enrollEmployeeInTraining(params: {
  training: Training;
  employee: Employee;
  enrolledById?: string | null;
  enrollments: TrainingEnrollment[];
  penalties: TrainingPenalty[];
  isManagerDirect?: boolean;
  leaderJustification?: string;
  onShiftCreated?: (shift: Shift) => void;
}): Promise<{ ok: boolean; enrollment?: TrainingEnrollment; error?: string }> {
  const suspension = getActiveSuspensionSummary(params.employee.id, params.penalties);
  const eligibility = canEnrollInTraining({
    training: params.training,
    employeeId: params.employee.id,
    employeeRole: params.employee.role,
    enrollments: params.enrollments.filter((e) => e.trainingId === params.training.id),
    activeSuspensionCount: suspension.remainingBlockedTrainings,
    isManagerDirectEnroll: Boolean(params.isManagerDirect),
  });

  if (!eligibility.allowed) {
    return { ok: false, error: eligibility.message || 'Inscrição não permitida.' };
  }

  const targetStatus: EnrollmentStatus = params.isManagerDirect ? 'confirmado' : 'pendente_lider';
  let linkedShift: Shift | null = null;
  if (targetStatus === 'confirmado') {
    linkedShift = await createLinkedCalendarShiftForEnrollment({
      training: params.training,
      employee: params.employee,
      onShiftCreated: params.onShiftCreated,
    });
  }

  const saveLocalEnrollment = (id?: string): TrainingEnrollment => {
    const local = readLocalStore(params.training.companyId);
    const existingIdx = local.enrollments.findIndex(
      (e) => e.trainingId === params.training.id && e.employeeId === params.employee.id
    );
    const nowIso = new Date().toISOString();
    const record: TrainingEnrollment = {
      id: id || (existingIdx >= 0 ? local.enrollments[existingIdx].id : generateLocalId('ins')),
      companyId: params.training.companyId,
      trainingId: params.training.id,
      employeeId: params.employee.id,
      employeeName: params.employee.name,
      employeeRole: params.employee.role,
      employeeDepartment: params.employee.department,
      employeeEmail: params.employee.email,
      employeeAvatar: params.employee.avatar,
      linkedShiftId: linkedShift && isUuid(linkedShift.id) ? linkedShift.id : linkedShift?.id || null,
      enrolledById: params.enrolledById || params.employee.id,
      leaderApproverId: params.isManagerDirect ? params.enrolledById || null : null,
      status: targetStatus,
      watchedMinutes: 0,
      watchedPercent: 0,
      leaderJustification: params.isManagerDirect ? params.leaderJustification || 'Inscrição direta do gestor.' : '',
      absenceJustification: '',
      employeeAcknowledged: Boolean(params.isManagerDirect),
      enrolledAt: nowIso,
      decidedAt: params.isManagerDirect ? nowIso : null,
    };

    const nextEnrollments =
      existingIdx >= 0
        ? local.enrollments.map((item, idx) => (idx === existingIdx ? record : item))
        : [record, ...local.enrollments];

    writeLocalStore(params.training.companyId, {
      ...local,
      enrollments: nextEnrollments,
    });
    return record;
  };

  if (!isUuid(params.training.id) || !isUuid(params.employee.id)) {
    const rec = saveLocalEnrollment();
    return { ok: true, enrollment: rec };
  }

  try {
    const { data: rpcRes, error: rpcErr } = await supabase.rpc('fn_reservar_vaga_treinamento', {
      p_treinamento_id: params.training.id,
      p_colaborador_id: params.employee.id,
      p_inscrito_por: isUuid(params.enrolledById) ? params.enrolledById : params.employee.id,
      p_inscricao_direta_gestor: Boolean(params.isManagerDirect),
      p_justificativa_lider: params.leaderJustification || null,
    });

    let inscricaoId: string | null = null;

    if (rpcErr) {
      if (!isMissingDatabaseObjectError(rpcErr)) {
        if (linkedShift && isUuid(linkedShift.id)) {
          await deleteShiftSupabase(linkedShift.id);
        }
        return { ok: false, error: rpcErr.message || 'Erro ao reservar vaga.' };
      }
    } else if (!rpcRes?.ok) {
      if (linkedShift && isUuid(linkedShift.id)) {
        await deleteShiftSupabase(linkedShift.id);
      }
      return { ok: false, error: rpcRes?.error || 'Não foi possível reservar vaga no treinamento.' };
    } else if (isUuid(rpcRes.inscricao_id)) {
      inscricaoId = rpcRes.inscricao_id as string;
      if (linkedShift && isUuid(linkedShift.id)) {
        await supabase
          .from('TAB_Treinamento_Inscricao')
          .update({ Idf_Turno_Vinculado: linkedShift.id })
          .eq('Idf_Inscricao', inscricaoId);
      }
    }

    // Protecao contra o bug antigo da RPC (retornava ok=true com inscricao_id=null) ou RPC ausente:
    // grava diretamente em TAB_Treinamento_Inscricao antes de considerar fallback local.
    if (!inscricaoId) {
      const directRes = await persistEnrollmentDirectSupabase({
        training: params.training,
        employee: params.employee,
        enrolledById: params.enrolledById,
        isManagerDirect: Boolean(params.isManagerDirect),
        leaderJustification: params.leaderJustification,
        targetStatus,
        linkedShift,
      });

      if (directRes.ok && directRes.inscricaoId) {
        inscricaoId = directRes.inscricaoId;
      } else if (directRes.tableMissing) {
        const rec = saveLocalEnrollment();
        return { ok: true, enrollment: rec };
      } else {
        if (linkedShift && isUuid(linkedShift.id)) {
          await deleteShiftSupabase(linkedShift.id);
        }
        return { ok: false, error: directRes.error || 'Não foi possível registrar a inscrição no banco.' };
      }
    }

    return {
      ok: true,
      enrollment: {
        id: inscricaoId,
        companyId: params.training.companyId,
        trainingId: params.training.id,
        employeeId: params.employee.id,
        employeeName: params.employee.name,
        employeeRole: params.employee.role,
        employeeDepartment: params.employee.department,
        employeeEmail: params.employee.email,
        employeeAvatar: params.employee.avatar,
        linkedShiftId: linkedShift?.id || null,
        enrolledById: params.enrolledById || params.employee.id,
        leaderApproverId: params.isManagerDirect ? params.enrolledById || null : null,
        status: targetStatus,
        watchedMinutes: 0,
        watchedPercent: 0,
        leaderJustification: params.isManagerDirect ? params.leaderJustification || '' : '',
        absenceJustification: '',
        employeeAcknowledged: Boolean(params.isManagerDirect),
        enrolledAt: new Date().toISOString(),
        decidedAt: params.isManagerDirect ? new Date().toISOString() : null,
      },
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Erro ao efetuar inscrição.' };
  }
}

export async function enrollMandatoryRolesBatch(params: {
  training: Training;
  employees: Employee[];
  existingEnrollments: TrainingEnrollment[];
  penalties: TrainingPenalty[];
  actorId?: string | null;
  onShiftCreated?: (shift: Shift) => void;
}): Promise<{ enrolledCount: number; skippedCount: number; errors: string[] }> {
  const candidates = params.employees.filter((emp) => isRoleMandatoryForTraining(emp.role, params.training));
  let enrolledCount = 0;
  let skippedCount = 0;
  const errors: string[] = [];
  const workingEnrollments = [...params.existingEnrollments];

  for (const emp of candidates) {
    const res = await enrollEmployeeInTraining({
      training: params.training,
      employee: emp,
      enrolledById: params.actorId || null,
      enrollments: workingEnrollments,
      penalties: params.penalties,
      isManagerDirect: true,
      leaderJustification: 'Convocação automática para cargo obrigatório.',
      onShiftCreated: params.onShiftCreated,
    });

    if (res.ok && res.enrollment) {
      enrolledCount++;
      workingEnrollments.push(res.enrollment);
    } else {
      skippedCount++;
      if (res.error) errors.push(`${emp.name}: ${res.error}`);
    }
  }

  return { enrolledCount, skippedCount, errors };
}

export async function decideEnrollment(params: {
  enrollment: TrainingEnrollment;
  training: Training;
  decision: 'confirmado' | 'reprovado';
  justification?: string;
  leaderId?: string | null;
  employee?: Employee;
  onShiftCreated?: (shift: Shift) => void;
}): Promise<{ ok: boolean; linkedShiftId?: string | null; error?: string }> {
  const validation = validateLeaderDecision(params.decision, params.justification);
  if (!validation.valid) {
    return { ok: false, error: validation.message };
  }

  const nowIso = new Date().toISOString();
  let linkedShiftId = params.enrollment.linkedShiftId || null;

  if (params.decision === 'confirmado' && !linkedShiftId) {
    const targetEmp = params.employee || {
      id: params.enrollment.employeeId,
      name: params.enrollment.employeeName || 'Colaborador',
    };
    const shift = await createLinkedCalendarShiftForEnrollment({
      training: params.training,
      employee: targetEmp,
      onShiftCreated: params.onShiftCreated,
    });
    linkedShiftId = shift?.id || null;
  }

  if (!isUuid(params.enrollment.id) || !isUuid(params.training.id)) {
    const local = readLocalStore(params.training.companyId);
    const updatedEnrollments = local.enrollments.map((e) =>
      e.id === params.enrollment.id
        ? {
            ...e,
            status: params.decision,
            leaderApproverId: params.leaderId || null,
            leaderJustification: params.justification?.trim() || '',
            linkedShiftId,
            decidedAt: nowIso,
          }
        : e
    );
    const updatedTrainings = local.trainings.map((t) =>
      t.id === params.training.id
        ? {
            ...t,
            status: deriveTrainingStatus(
              t,
              updatedEnrollments.filter((e) => e.trainingId === t.id)
            ),
          }
        : t
    );
    writeLocalStore(params.training.companyId, {
      ...local,
      trainings: updatedTrainings,
      enrollments: updatedEnrollments,
    });
    return { ok: true, linkedShiftId };
  }

  try {
    const { error } = await supabase
      .from('TAB_Treinamento_Inscricao')
      .update({
        Tpo_Status: params.decision,
        Idf_Lider_Aprovador: isUuid(params.leaderId) ? params.leaderId : null,
        Des_Justificativa_Lider: params.justification?.trim() || null,
        Idf_Turno_Vinculado: isUuid(linkedShiftId) ? linkedShiftId : null,
        Dta_Decisao: nowIso,
      })
      .eq('Idf_Inscricao', params.enrollment.id)
      .eq('Idf_Empresa', params.training.companyId);

    if (error) {
      return { ok: false, error: error.message };
    }

    if (params.decision === 'reprovado' && params.training.status === 'lotado') {
      await supabase
        .from('TAB_Treinamento')
        .update({ Tpo_Status: 'aberto', Dta_Atualizacao: nowIso })
        .eq('Idf_Treinamento', params.training.id)
        .eq('Idf_Empresa', params.training.companyId);
    }

    return { ok: true, linkedShiftId };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Erro ao registrar decisão do líder.' };
  }
}

export async function cancelEnrollmentWithJustification(params: {
  enrollment: TrainingEnrollment;
  training: Training;
  justification: string;
  now?: Date;
}): Promise<{ ok: boolean; error?: string }> {
  const check = validateEarlyCancellation(params.training.startAt, params.justification, params.now);
  if (!check.valid) {
    return { ok: false, error: check.message };
  }

  const cleanJust = params.justification.trim();
  const nowIso = (params.now || new Date()).toISOString();

  if (params.enrollment.linkedShiftId && isUuid(params.enrollment.linkedShiftId)) {
    await deleteShiftSupabase(params.enrollment.linkedShiftId);
  }

  if (!isUuid(params.enrollment.id) || !isUuid(params.training.id)) {
    const local = readLocalStore(params.training.companyId);
    const updatedEnrollments = local.enrollments.map((e) =>
      e.id === params.enrollment.id
        ? {
            ...e,
            status: 'cancelado_antecipado' as EnrollmentStatus,
            absenceJustification: cleanJust,
            linkedShiftId: null,
            decidedAt: nowIso,
          }
        : e
    );
    const updatedTrainings = local.trainings.map((t) =>
      t.id === params.training.id
        ? {
            ...t,
            status: deriveTrainingStatus(
              { ...t, status: t.status === 'lotado' ? 'aberto' : t.status },
              updatedEnrollments.filter((e) => e.trainingId === t.id)
            ),
          }
        : t
    );
    writeLocalStore(params.training.companyId, {
      ...local,
      trainings: updatedTrainings,
      enrollments: updatedEnrollments,
    });
    return { ok: true };
  }

  try {
    const { error } = await supabase
      .from('TAB_Treinamento_Inscricao')
      .update({
        Tpo_Status: 'cancelado_antecipado',
        Des_Justificativa_Ausencia: cleanJust,
        Idf_Turno_Vinculado: null,
        Dta_Decisao: nowIso,
      })
      .eq('Idf_Inscricao', params.enrollment.id)
      .eq('Idf_Empresa', params.training.companyId);

    if (error) {
      return { ok: false, error: error.message };
    }

    if (params.training.status === 'lotado') {
      await supabase
        .from('TAB_Treinamento')
        .update({ Tpo_Status: 'aberto', Dta_Atualizacao: nowIso })
        .eq('Idf_Treinamento', params.training.id)
        .eq('Idf_Empresa', params.training.companyId);
    }

    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Erro ao cancelar inscrição.' };
  }
}

export async function reconcileTrainingAttendance(params: {
  training: Training;
  enrollments: TrainingEnrollment[];
  penalties: TrainingPenalty[];
  mode: AttendanceOrigin;
  csvContent?: string;
  googleAccessToken?: string;
  manualItems?: ManualAttendanceDecisionItem[];
}): Promise<AttendanceReconciliationResult> {
  // 1. Tenta sincronizar no servidor autenticado (obrigatorio para daily_api/meet_api; preferencial para csv/manual no Supabase)
  if (isUuid(params.training.id)) {
    const serverRes = await postTrainingServerEndpoint<any>('sync-meet-attendance', {
      trainingId: params.training.id,
      mode: params.mode,
      csvContent: params.csvContent,
      googleAccessToken: params.googleAccessToken,
      items: params.manualItems,
    });

    if (serverRes.ok && serverRes.data?.ok) {
      return {
        ok: true,
        fromServer: true,
        mode: (serverRes.data.mode as AttendanceOrigin) || params.mode,
        processedCount: Number(serverRes.data.processedCount) || 0,
        presentCount: Number(serverRes.data.presentCount) || 0,
        noShowCount: Number(serverRes.data.noShowCount) || 0,
        items: Array.isArray(serverRes.data.items) ? serverRes.data.items : [],
      };
    }

    if (serverRes.fromServer) {
      return {
        ok: false,
        fromServer: true,
        mode: params.mode,
        processedCount: 0,
        presentCount: 0,
        noShowCount: 0,
        items: [],
        error: serverRes.error || 'Não foi possível concluir a sincronização no servidor.',
      };
    }
  }

  if (params.mode === 'daily_api') {
    return {
      ok: false,
      fromServer: false,
      mode: 'daily_api',
      processedCount: 0,
      presentCount: 0,
      noShowCount: 0,
      items: [],
      error:
        'A apuração automática via Daily.co exige o servidor backend (localhost:5000) ou API serverless ativa com DAILY_API_KEY configurada. Se precisar apurar offline, utilize "Chamada Manual".',
    };
  }

  if (params.mode === 'meet_api') {
    return {
      ok: false,
      fromServer: false,
      mode: 'meet_api',
      processedCount: 0,
      presentCount: 0,
      noShowCount: 0,
      items: [],
      error:
        'A apuração automática via Google Meet API v2 exige o servidor backend (localhost:5000) ou API serverless ativa com Google Meet OAuth configurado. Para apurar imediatamente sem servidor, utilize a aba "CSV do Google Meet" ou "Chamada Manual".',
    };
  }

  // 2. Contingencia deterministica para CSV do Meet e Chamada Manual (usando o mesmo dominio puro)
  const targetEnrollments = params.enrollments.filter(
    (e) =>
      e.trainingId === params.training.id &&
      (e.status === 'confirmado' || e.status === 'presente' || e.status === 'noshow')
  );

  let evaluatedItems: AttendanceReconciliationItem[] = [];

  if (params.mode === 'meet_csv') {
    const csvRows = parseGoogleMeetAttendanceCsv(params.csvContent || '');
    if (csvRows.length === 0) {
      return {
        ok: false,
        fromServer: false,
        mode: 'meet_csv',
        processedCount: 0,
        presentCount: 0,
        noShowCount: 0,
        items: [],
        error: 'Não foi possível localizar participantes válidos no CSV do Google Meet informado.',
      };
    }
    evaluatedItems = reconcileMeetCsvWithEnrollments({
      training: params.training,
      enrollments: targetEnrollments,
      csvRows,
    });
  } else {
    const startMs = new Date(params.training.startAt).getTime();
    const endMs = new Date(params.training.endAt).getTime();
    const scheduledMins =
      Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs
        ? Math.max(1, Math.round((endMs - startMs) / 60000))
        : 60;

    const itemById = new Map((params.manualItems || []).map((i) => [i.enrollmentId, i]));
    evaluatedItems = targetEnrollments.map((enrollment) => {
      const manual = itemById.get(enrollment.id);
      const status = manual?.status || 'noshow';
      const watchedMinutes =
        status === 'presente' ? Math.max(0, Math.round(manual?.watchedMinutes ?? scheduledMins)) : 0;
      const evalRes = evaluateMeetAttendance({
        sessions:
          status === 'presente'
            ? [
                {
                  startTime: params.training.startAt,
                  endTime: new Date(
                    new Date(params.training.startAt).getTime() + watchedMinutes * 60000
                  ).toISOString(),
                },
              ]
            : [],
        trainingStartIso: params.training.startAt,
        trainingEndIso: params.training.endAt,
        minAttendancePercent: params.training.minAttendancePercent,
      });

      return {
        enrollmentId: enrollment.id,
        employeeId: enrollment.employeeId,
        employeeName: enrollment.employeeName,
        status,
        watchedMinutes: status === 'presente' ? watchedMinutes : 0,
        watchedPercent: status === 'presente' ? evalRes.watchedPercent : 0,
        origin: 'manual',
        absenceJustification: manual?.absenceJustification,
      };
    });
  }

  const nowIso = new Date().toISOString();
  const workingPenalties = [...params.penalties];
  const newPenaltiesToPersist: TrainingPenalty[] = [];

  for (const item of evaluatedItems) {
    if (item.status === 'noshow' && !item.absenceJustification) {
      const alreadyPenalized = workingPenalties.some((p) => p.originEnrollmentId === item.enrollmentId);
      if (!alreadyPenalized) {
        const penalty = buildNoShowPenaltyRecord({
          id: generateLocalId('pen'),
          companyId: params.training.companyId,
          employeeId: item.employeeId,
          originEnrollmentId: item.enrollmentId,
          existingPenalties: workingPenalties,
          reason: `No-Show em "${params.training.title}" sem justificativa antecipada.`,
        });
        workingPenalties.push(penalty);
        newPenaltiesToPersist.push(penalty);
        item.penaltyApplied = penalty;
      }
    }
  }

  // Persiste diretamente no Supabase se tabelas existirem; caso contrario no armazenamento local da empresa
  let savedToSupabase = false;
  if (isUuid(params.training.id)) {
    try {
      for (const item of evaluatedItems) {
        if (!isUuid(item.enrollmentId)) continue;
        const { error } = await supabase
          .from('TAB_Treinamento_Inscricao')
          .update({
            Tpo_Status: item.status,
            Num_Minutos_Assistidos: item.watchedMinutes,
            Num_Percentual_Assistido: item.watchedPercent,
            Tpo_Origem_Presenca: item.origin,
            Des_Justificativa_Ausencia: item.absenceJustification || null,
            Dta_Presenca_Apurada: nowIso,
          })
          .eq('Idf_Inscricao', item.enrollmentId);
        if (error) throw error;
      }

      for (const pen of newPenaltiesToPersist) {
        await supabase.from('TAB_Treinamento_Penalidade').insert({
          Idf_Empresa: pen.companyId,
          Idf_Colaborador: pen.employeeId,
          Idf_Inscricao_Origem: isUuid(pen.originEnrollmentId) ? pen.originEnrollmentId : null,
          Num_Faltas_Acumuladas: pen.accumulatedNoShows,
          Num_Treinamentos_Suspensos_Restantes: pen.remainingBlockedTrainings,
          Des_Motivo: pen.reason || null,
          Dta_Registro: pen.recordedAt,
        });
      }

      await supabase
        .from('TAB_Treinamento')
        .update({ Tpo_Status: 'encerrado', Dta_Atualizacao: nowIso })
        .eq('Idf_Treinamento', params.training.id);

      savedToSupabase = true;
    } catch {
      savedToSupabase = false;
    }
  }

  if (!savedToSupabase) {
    const local = readLocalStore(params.training.companyId);
    const byId = new Map(evaluatedItems.map((i) => [i.enrollmentId, i]));
    writeLocalStore(params.training.companyId, {
      trainings: local.trainings.map((t) =>
        t.id === params.training.id ? { ...t, status: 'encerrado', updatedAt: nowIso } : t
      ),
      enrollments: local.enrollments.map((e) => {
        const hit = byId.get(e.id);
        return hit
          ? {
              ...e,
              status: hit.status,
              watchedMinutes: hit.watchedMinutes,
              watchedPercent: hit.watchedPercent,
              attendanceOrigin: hit.origin,
              absenceJustification: hit.absenceJustification ?? e.absenceJustification,
              attendanceEvaluatedAt: nowIso,
            }
          : e;
      }),
      penalties: [...newPenaltiesToPersist, ...local.penalties],
    });
  }

  return {
    ok: true,
    fromServer: false,
    mode: params.mode,
    processedCount: evaluatedItems.length,
    presentCount: evaluatedItems.filter((i) => i.status === 'presente').length,
    noShowCount: evaluatedItems.filter((i) => i.status === 'noshow').length,
    items: evaluatedItems,
  };
}

/**
 * Busca informacoes da turma e lista de colegas inscritos para exibir no ShiftDetailModal
 * quando o colaborador clicar em um turno do tipo "training" no calendario.
 */
export async function fetchTrainingInfoForShift(
  shift: Partial<Shift> | null,
  companyId: string | undefined | null,
  employees: Employee[] = []
): Promise<ShiftTrainingDetailInfo | null> {
  if (!shift || shift.type !== 'training') return null;

  const workspace = await fetchTrainingWorkspace(companyId, employees);
  if (workspace.trainings.length === 0) return null;

  const linkedEnrollment = shift.id
    ? workspace.enrollments.find((e) => e.linkedShiftId === shift.id)
    : undefined;

  let training: Training | undefined = linkedEnrollment
    ? workspace.trainings.find((t) => t.id === linkedEnrollment.trainingId)
    : undefined;

  if (!training && shift.meetingLink) {
    const shiftRoomCode = extractOnlineRoomCode(shift.meetingLink).roomCode;
    training = workspace.trainings.find(
      (t) =>
        (shiftRoomCode && t.meetRoomCode === shiftRoomCode) ||
        (t.meetUrl && t.meetUrl.trim() === shift.meetingLink?.trim())
    );
  }

  if (!training && shift.title) {
    const cleanShiftTitle = shift.title.replace(/^\[Treinamento\]\s*/i, '').trim().toLowerCase();
    training = workspace.trainings.find((t) => t.title.trim().toLowerCase() === cleanShiftTitle);
  }

  if (!training) return null;

  const trainingEnrollments = workspace.enrollments.filter((e) => e.trainingId === training!.id);
  const seats = computeRemainingSeats(training, trainingEnrollments);
  const participants = trainingEnrollments
    .filter((e) => VISIBLE_PARTICIPANT_STATUSES.has(e.status))
    .map((e) => ({
      id: e.employeeId,
      name: e.employeeName || 'Colaborador',
      role: e.employeeRole,
      avatar: e.employeeAvatar,
      status: e.status,
    }));

  return {
    trainingId: training.id,
    program: training.program,
    modality: training.modality,
    maxSeats: seats.maxSeats,
    occupiedSeats: seats.occupiedSeats,
    remainingSeats: seats.remainingSeats,
    isMandatory: training.isMandatory,
    participants,
  };
}
