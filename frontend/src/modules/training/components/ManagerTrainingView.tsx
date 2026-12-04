import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  ExternalLink,
  GraduationCap,
  MapPin,
  Plus,
  ShieldAlert,
  Sparkles,
  UserPlus,
  Users,
  Video,
  X,
  XCircle,
} from 'lucide-react';
import { Employee, Shift } from '@/types';
import { sanitizeSafeUrl } from '@/shared/utils/security';
import { getTodayDateString } from '@/shared/utils/dateUtils';
import {
  Training,
  TrainingEnrollment,
  TrainingModality,
  TrainingPenalty,
} from '../types/training';
import {
  composeTrainingLocation,
  computeDefaultEnrollmentWindow,
  computeRemainingSeats,
  detectTrainingVideoProvider,
  extractOnlineRoomCode,
  isRoleMandatoryForTraining,
  OCCUPIED_SEAT_STATUSES,
} from '../domain/enrollmentRules';
import {
  createGoogleMeetTrainingRoom,
  createTraining,
  decideEnrollment,
  enrollEmployeeInTraining,
  enrollMandatoryRolesBatch,
  fetchTrainingWorkspace,
  getDailyJoinSession,
  updateTraining,
} from '../services/trainingService';
import {
  notifyDirectEnrollment,
  notifyEnrollmentDecision,
} from '../services/trainingDispatchService';
import { AttendanceReconciliationModal } from './AttendanceReconciliationModal';
import { DailyVideoRoomModal } from './DailyVideoRoomModal';

export interface ManagerTrainingAnalyticsContext {
  trainings: Training[];
  enrollments: TrainingEnrollment[];
  penalties: TrainingPenalty[];
}

interface ManagerTrainingViewProps {
  employees: Employee[];
  activeEmployee?: Employee;
  isDark: boolean;
  isRh?: boolean;
  onShiftCreated?: (shift: Shift) => void;
  onNavigateToCalendar?: () => void;
  /** Slot reservado para a Parte 2 (Disparo Chat + E-mail + Reenviar) */
  renderDispatchActions?: (training: Training, remainingSeats: number) => React.ReactNode;
  /** Slot reservado para a Parte 2 (People Analytics Diretoria) */
  renderAnalyticsTab?: (ctx: ManagerTrainingAnalyticsContext) => React.ReactNode;
}

type ManagerSubTab = 'courses' | 'approvals' | 'penalties' | 'analytics';

function formatDateTimeBR(iso: string): string {
  const dt = new Date(iso);
  if (isNaN(dt.getTime())) return '—';
  const dd = String(dt.getDate()).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const yyyy = dt.getFullYear();
  const hh = String(dt.getHours()).padStart(2, '0');
  const min = String(dt.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
}

export const ManagerTrainingView: React.FC<ManagerTrainingViewProps> = ({
  employees,
  activeEmployee,
  isDark,
  onShiftCreated,
  renderDispatchActions,
  renderAnalyticsTab,
}) => {
  const companyId = activeEmployee?.companyId || employees[0]?.companyId || 'default';

  const [trainings, setTrainings] = useState<Training[]>([]);
  const [enrollments, setEnrollments] = useState<TrainingEnrollment[]>([]);
  const [penalties, setPenalties] = useState<TrainingPenalty[]>([]);
  const [loading, setLoading] = useState(true);
  const [tablesMissing, setTablesMissing] = useState(false);

  const [subTab, setSubTab] = useState<ManagerSubTab>('courses');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Modal de criação de turma
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [modality, setModality] = useState<TrainingModality>('meet_ao_vivo');
  const [autoCreateMeetRoom, setAutoCreateMeetRoom] = useState(true);
  const [meetUrl, setMeetUrl] = useState('');
  const [locationPlace, setLocationPlace] = useState('');
  const [locationAddress, setLocationAddress] = useState('');
  const [classDate, setClassDate] = useState(getTodayDateString());
  const [startTime, setStartTime] = useState('14:00');
  const [endTime, setEndTime] = useState('16:00');
  const [windowDays, setWindowDays] = useState(15);
  const [maxSeats, setMaxSeats] = useState(20);
  const [minPercent, setMinPercent] = useState(80);

  // Sala Daily.co embutida / geração sob demanda
  const [openingDailyId, setOpeningDailyId] = useState<string | null>(null);
  const [generatingRoomId, setGeneratingRoomId] = useState<string | null>(null);
  const [activeDailyRoom, setActiveDailyRoom] = useState<{
    title: string;
    joinUrl: string;
    isOwner: boolean;
  } | null>(null);

  // Modal de reprovação justificada
  const [rejectTarget, setRejectTarget] = useState<{
    enrollment: TrainingEnrollment;
    training: Training;
  } | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [decidingId, setDecidingId] = useState<string | null>(null);

  // Modal de inscrição direta por colaborador
  const [directEnrollTraining, setDirectEnrollTraining] = useState<Training | null>(null);
  const [directEmployeeId, setDirectEmployeeId] = useState('');
  const [directSubmitting, setDirectSubmitting] = useState(false);

  // Modal de apuração pós-aula
  const [reconcileTraining, setReconcileTraining] = useState<Training | null>(null);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    try {
      const ws = await fetchTrainingWorkspace(companyId, employees);
      setTrainings(ws.trainings);
      setEnrollments(ws.enrollments);
      setPenalties(ws.penalties);
      setTablesMissing(ws.tablesMissing);
    } finally {
      setLoading(false);
    }
  }, [companyId, employees]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const pendingApprovals = useMemo(
    () => enrollments.filter((e) => e.status === 'pendente_lider'),
    [enrollments]
  );

  const latestPenaltyByEmployee = useMemo(() => {
    const map = new Map<string, TrainingPenalty>();
    const sorted = [...penalties].sort(
      (a, b) => new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime()
    );
    for (const pen of sorted) {
      if (!map.has(pen.employeeId)) {
        map.set(pen.employeeId, pen);
      }
    }
    return Array.from(map.values());
  }, [penalties]);

  const activeSuspensionsCount = useMemo(
    () => latestPenaltyByEmployee.filter((p) => p.remainingBlockedTrainings > 0).length,
    [latestPenaltyByEmployee]
  );

  const extractedPreviewRoom = useMemo(() => extractOnlineRoomCode(meetUrl), [meetUrl]);

  const handleOpenDailyRoom = async (training: Training) => {
    const fallbackUrl = sanitizeSafeUrl(training.meetUrl, { fallback: '' });
    setOpeningDailyId(training.id);
    setFeedback(null);
    try {
      const res = await getDailyJoinSession(training.id);
      if (res.ok && res.joinUrl) {
        setActiveDailyRoom({
          title: training.title,
          joinUrl: res.joinUrl,
          isOwner: Boolean(res.isOwner),
        });
        return;
      }

      if (fallbackUrl && fallbackUrl !== '#') {
        window.open(fallbackUrl, '_blank', 'noopener,noreferrer');
        setFeedback({
          type: 'success',
          text: `Sala aberta em nova aba (${res.error || 'acesso direto sem token'}).`,
        });
      } else {
        setFeedback({
          type: 'error',
          text: res.error || 'Não foi possível abrir a sala Daily.co.',
        });
      }
    } finally {
      setOpeningDailyId(null);
    }
  };

  const handleGenerateMeetRoomForTraining = async (training: Training) => {
    setGeneratingRoomId(training.id);
    setFeedback(null);
    try {
      const res = await createGoogleMeetTrainingRoom({
        trainingId: training.id,
      });
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: res.error || 'Não foi possível gerar a sala no Google Meet.',
        });
        return;
      }
      setFeedback({
        type: 'success',
        text: `Sala do Google Meet gerada para "${training.title}": ${res.meetingUri}`,
      });
      await loadWorkspace();
    } finally {
      setGeneratingRoomId(null);
    }
  };

  const handleCreateTrainingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setFeedback(null);
    try {
      const startIso = new Date(`${classDate}T${startTime}:00`).toISOString();
      const endIso = new Date(`${classDate}T${endTime}:00`).toISOString();
      const win = computeDefaultEnrollmentWindow(startIso, windowDays);
      const composedLocation =
        modality === 'presencial' ? composeTrainingLocation(locationPlace, locationAddress) : undefined;

      const res = await createTraining({
        companyId,
        createdById: activeEmployee?.id || null,
        title,
        description,
        program: 'MoveOn',
        modality,
        meetUrl: modality === 'meet_ao_vivo' && !autoCreateMeetRoom ? meetUrl : undefined,
        autoCreateMeetRoom: modality === 'meet_ao_vivo' ? autoCreateMeetRoom : false,
        location: composedLocation,
        startAt: startIso,
        endAt: endIso,
        enrollmentStartAt: win.enrollmentStartIso,
        enrollmentEndAt: win.enrollmentEndIso,
        enrollmentWindowDays: windowDays,
        maxSeats,
        minAttendancePercent: minPercent,
        isMandatory: false,
        mandatoryRoles: [],
      });

      if (!res.ok) {
        setFeedback({ type: 'error', text: res.error || 'Não foi possível criar o treinamento.' });
        return;
      }

      setFeedback({
        type: 'success',
        text: `Turma "${res.training?.title}" publicada com ${maxSeats} vaga(s) (sem lista de espera).`,
      });
      setIsCreateOpen(false);
      setTitle('');
      setDescription('');
      setAutoCreateMeetRoom(true);
      setMeetUrl('');
      setLocationPlace('');
      setLocationAddress('');
      await loadWorkspace();
    } finally {
      setCreating(false);
    }
  };

  const handleApproveEnrollment = async (enrollment: TrainingEnrollment, training: Training) => {
    setDecidingId(enrollment.id);
    setFeedback(null);
    try {
      const emp = employees.find((e) => e.id === enrollment.employeeId);
      const res = await decideEnrollment({
        enrollment,
        training,
        decision: 'confirmado',
        leaderId: activeEmployee?.id || null,
        employee: emp,
        onShiftCreated,
      });

      if (!res.ok) {
        setFeedback({ type: 'error', text: res.error || 'Falha ao aprovar inscrição.' });
      } else {
        const notifRes = await notifyEnrollmentDecision({
          training,
          employeeId: enrollment.employeeId,
          decision: 'approved',
        });
        const emailNote =
          notifRes?.emailStats && notifRes.emailStats.sent === 0 && notifRes.emailStats.reason
            ? ` (Aviso de e-mail: ${notifRes.emailStats.reason})`
            : '';
        setFeedback({
          type: 'success',
          text: `Inscrição de ${enrollment.employeeName} confirmada e lançada no Calendário de Escalas.${emailNote}`,
        });
        await loadWorkspace();
      }
    } finally {
      setDecidingId(null);
    }
  };

  const handleRejectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    setDecidingId(rejectTarget.enrollment.id);
    setFeedback(null);
    try {
      const res = await decideEnrollment({
        enrollment: rejectTarget.enrollment,
        training: rejectTarget.training,
        decision: 'reprovado',
        justification: rejectReason,
        leaderId: activeEmployee?.id || null,
      });
      if (!res.ok) {
        setFeedback({ type: 'error', text: res.error || 'Informe uma justificativa válida.' });
      } else {
        const notifRes = await notifyEnrollmentDecision({
          training: rejectTarget.training,
          employeeId: rejectTarget.enrollment.employeeId,
          decision: 'rejected',
          justification: rejectReason,
        });
        const emailNote =
          notifRes?.emailStats && notifRes.emailStats.sent === 0 && notifRes.emailStats.reason
            ? ` (Aviso de e-mail: ${notifRes.emailStats.reason})`
            : '';
        setFeedback({
          type: 'success',
          text: `Inscrição de ${rejectTarget.enrollment.employeeName} reprovada com justificativa registrada e vaga liberada.${emailNote}`,
        });
        setRejectTarget(null);
        setRejectReason('');
        await loadWorkspace();
      }
    } finally {
      setDecidingId(null);
    }
  };

  const handleBatchMandatoryEnroll = async (training: Training) => {
    setFeedback(null);
    const pendingBatchCandidates = employees.filter(
      (emp) =>
        isRoleMandatoryForTraining(emp.role, training) &&
        !enrollments.some(
          (e) =>
            e.trainingId === training.id &&
            e.employeeId === emp.id &&
            OCCUPIED_SEAT_STATUSES.has(e.status)
        )
    );

    const res = await enrollMandatoryRolesBatch({
      training,
      employees,
      existingEnrollments: enrollments,
      penalties,
      actorId: activeEmployee?.id || null,
      onShiftCreated,
    });

    if (res.enrolledCount > 0 && pendingBatchCandidates.length > 0) {
      await notifyDirectEnrollment({
        training,
        targetEmployees: pendingBatchCandidates.slice(0, res.enrolledCount),
        actor: activeEmployee || null,
        resetAcknowledgment: true,
      });
    }

    setFeedback({
      type: res.enrolledCount > 0 ? 'success' : 'error',
      text:
        res.enrolledCount > 0
          ? `${res.enrolledCount} colaborador(es) obrigatório(s) inscrito(s) e escalado(s) no calendário.`
          : `Nenhum colaborador elegível inscrito (${res.skippedCount} ignorado(s) ou já inscritos).`,
    });
    await loadWorkspace();
  };

  const handleDirectEnrollSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!directEnrollTraining || !directEmployeeId) return;
    const emp = employees.find((item) => item.id === directEmployeeId);
    if (!emp) return;

    setDirectSubmitting(true);
    setFeedback(null);
    try {
      const res = await enrollEmployeeInTraining({
        training: directEnrollTraining,
        employee: emp,
        enrolledById: activeEmployee?.id || null,
        enrollments,
        penalties,
        isManagerDirect: true,
        leaderJustification: 'Inscrito diretamente pela gestão.',
        onShiftCreated,
      });
      if (!res.ok) {
        setFeedback({ type: 'error', text: res.error || 'Erro ao inscrever colaborador.' });
      } else {
        const notifRes = await notifyDirectEnrollment({
          training: directEnrollTraining,
          targetEmployees: [emp],
          actor: activeEmployee || null,
          enrollmentId: res.enrollment?.id,
          resetAcknowledgment: true,
        });
        const emailNote =
          notifRes?.emailStats && notifRes.emailStats.sent === 0 && notifRes.emailStats.reason
            ? ` (Aviso de e-mail: ${notifRes.emailStats.reason})`
            : '';
        setFeedback({
          type: 'success',
          text: `${emp.name} inscrito(a) e adicionado(a) à escala em "${directEnrollTraining.title}".${emailNote}`,
        });
        setDirectEnrollTraining(null);
        setDirectEmployeeId('');
        await loadWorkspace();
      }
    } finally {
      setDirectSubmitting(false);
    }
  };

  const handleCancelTraining = async (training: Training) => {
    const res = await updateTraining(training.id, training.companyId, { status: 'cancelado' });
    if (res.ok) {
      setFeedback({ type: 'success', text: `Turma "${training.title}" marcada como cancelada.` });
      await loadWorkspace();
    } else {
      setFeedback({ type: 'error', text: res.error || 'Erro ao cancelar turma.' });
    }
  };

  const cardBg = isDark
    ? 'bg-[#12131a] border-white/10 text-slate-100'
    : 'bg-white border-slate-200 text-slate-800 shadow-sm';

  return (
    <div className={`w-full space-y-5 animate-in fade-in duration-200 relative ${isDark ? 'text-white' : 'text-slate-900'}`}>
      {/* Glow Ambiente */}
      <div
        className="absolute -top-12 right-0 w-[480px] h-[320px] pointer-events-none rounded-full"
        style={{
          background:
            'radial-gradient(circle, rgba(159, 36, 60, 0.14) 0%, rgba(100, 12, 30, 0.08) 45%, transparent 75%)',
          filter: 'blur(90px)',
          zIndex: 0,
        }}
      />

      {/* Hero Header (Modelo Dashboard Gerencial) */}
      <div
        className={`rounded-3xl p-6 sm:p-8 border shadow-2xl relative overflow-hidden ${
          isDark ? 'border-white/10' : 'border-slate-200'
        }`}
        style={{
          backgroundColor: isDark ? '#111216' : '#ffffff',
          boxShadow: isDark
            ? '0 20px 50px rgba(0,0,0,0.6)'
            : '0 10px 30px rgba(0,0,0,0.06)',
        }}
      >
        <div
          className="absolute -top-1/2 -right-10 w-[55%] h-[200%] pointer-events-none"
          style={{
            background: isDark
              ? 'radial-gradient(circle at 60% 50%, rgba(159, 36, 60, 0.22) 0%, rgba(100, 12, 30, 0.16) 45%, transparent 75%)'
              : 'radial-gradient(circle at 60% 50%, rgba(159, 36, 60, 0.10) 0%, rgba(100, 12, 30, 0.06) 45%, transparent 75%)',
            filter: 'blur(60px)',
          }}
        />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="max-w-2xl space-y-2">
            <div
              className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                isDark
                  ? 'text-slate-300 border-white/10 bg-white/5'
                  : 'text-slate-600 border-slate-200 bg-slate-100'
              }`}
            >
              <span className="w-3.5 h-0.5 rounded-full bg-[#9F243C]" />
              <span>GESTÃO DE TREINAMENTOS · GOOGLE MEET & PRESENCIAL</span>
            </div>

            <h1
              className={`text-2xl sm:text-3xl font-black tracking-tight leading-tight ${
                isDark ? 'text-white' : 'text-slate-900'
              }`}
            >
              Central{' '}
              <span
                className="inline-block"
                style={{
                  backgroundImage: isDark
                    ? 'linear-gradient(90deg, #F9DE97 0%, #F59242 52%, #9F243C 100%)'
                    : 'linear-gradient(90deg, #640C1E 0%, #9F243C 52%, #F59242 100%)',
                  WebkitBackgroundClip: 'text',
                  backgroundClip: 'text',
                  WebkitTextFillColor: 'transparent',
                  color: 'transparent',
                }}
              >
                MoveOn & Conecta
              </span>
            </h1>

            <p className={`text-xs sm:text-sm leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Crie turmas com Google Meet automático, limite fixo de vagas, aprove inscrições com justificativa, sincronize com a Grade de Escalas e apure presenças com 1 clique.
            </p>
          </div>

          <div
            className={`flex flex-wrap items-center gap-1.5 p-1.5 rounded-2xl border self-start lg:self-center ${
              isDark ? 'bg-[#0e0f12] border-[#282a33]' : 'bg-slate-100 border-slate-200'
            }`}
          >
            <button
              type="button"
              onClick={() => setIsCreateOpen(true)}
              className="px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer bg-[#9F243C] hover:bg-[#881d32] text-white shadow-md shadow-[#9F243C]/25"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Novo Treinamento</span>
            </button>
          </div>
        </div>
      </div>

      {tablesMissing && (
        <div
          className={`rounded-2xl border p-3.5 text-xs flex items-center gap-2.5 ${
            isDark ? 'bg-amber-950/30 border-amber-500/30 text-amber-200' : 'bg-amber-50 border-amber-200 text-amber-800'
          }`}
        >
          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-500" />
          <span>
            As tabelas <code>TAB_Treinamento*</code> ainda não foram aplicadas neste banco Supabase. Execute{' '}
            <code>backend/scripts/13_treinamentos_meet.sql</code> no SQL Editor para persistência em nuvem; por enquanto o módulo opera em cache local por empresa.
          </span>
        </div>
      )}

      {feedback && (
        <div
          className={`rounded-2xl border p-3.5 text-xs sm:text-sm flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? isDark
                ? 'bg-emerald-950/35 border-emerald-500/40 text-emerald-200'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : isDark
              ? 'bg-rose-950/35 border-rose-500/40 text-rose-200'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <span className="font-medium">{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="text-xs font-bold opacity-75 cursor-pointer">
            Fechar
          </button>
        </div>
      )}

      {/* Sub-Tabs */}
      <div
        className={`relative z-10 inline-flex flex-wrap items-center gap-1.5 p-1.5 rounded-2xl border ${
          isDark ? 'bg-[#0e0f12] border-[#282a33]' : 'bg-slate-100 border-slate-200'
        }`}
      >
        <button
          type="button"
          onClick={() => setSubTab('courses')}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
            subTab === 'courses'
              ? 'bg-[#9F243C] text-white shadow-md shadow-[#9F243C]/25'
              : isDark
              ? 'text-slate-400 hover:text-white'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <GraduationCap className="w-3.5 h-3.5" />
          <span>Turmas & Vagas ({trainings.filter((t) => t.status !== 'cancelado').length})</span>
        </button>

        <button
          type="button"
          onClick={() => setSubTab('approvals')}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
            subTab === 'approvals'
              ? 'bg-[#9F243C] text-white shadow-md shadow-[#9F243C]/25'
              : isDark
              ? 'text-slate-400 hover:text-white'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <ClipboardCheck className="w-3.5 h-3.5" />
          <span>Aprovações do Líder</span>
          {pendingApprovals.length > 0 && (
            <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-amber-500 text-black font-black">
              {pendingApprovals.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setSubTab('penalties')}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
            subTab === 'penalties'
              ? 'bg-[#9F243C] text-white shadow-md shadow-[#9F243C]/25'
              : isDark
              ? 'text-slate-400 hover:text-white'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <ShieldAlert className="w-3.5 h-3.5" />
          <span>Penalidades / No-Show</span>
          {activeSuspensionsCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-rose-500 text-white font-black">
              {activeSuspensionsCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setSubTab('analytics')}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
            subTab === 'analytics'
              ? 'bg-[#9F243C] text-white shadow-md shadow-[#9F243C]/25'
              : isDark
              ? 'text-slate-400 hover:text-white'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <BarChart3 className="w-3.5 h-3.5" />
          <span>People Analytics</span>
        </button>
      </div>

      {/* Tab Content */}
      {loading ? (
        <div className={`rounded-2xl border p-10 text-center text-sm ${cardBg}`}>Carregando dados de treinamento...</div>
      ) : subTab === 'courses' ? (
        trainings.length === 0 ? (
          <div className={`rounded-2xl border p-10 text-center space-y-2 ${cardBg}`}>
            <GraduationCap className="w-10 h-10 mx-auto opacity-40" />
            <p className="font-bold text-sm">Nenhum treinamento cadastrado ainda.</p>
            <p className="text-xs opacity-70">
              Clique em <strong>Novo Treinamento Ao Vivo</strong> ou crie diretamente uma escala do tipo{' '}
              <strong>Treinamento</strong> na Grade de Escalas.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {trainings.map((training) => {
              const trEnrollments = enrollments.filter((e) => e.trainingId === training.id);
              const activeEnrollments = trEnrollments.filter((e) => OCCUPIED_SEAT_STATUSES.has(e.status));
              const seats = computeRemainingSeats(training, trEnrollments);
              const safeMeet = sanitizeSafeUrl(training.meetUrl, { fallback: '' });
              const videoProvider = detectTrainingVideoProvider(training.meetUrl, training.meetRoomCode);
              const onlineBadgeLabel =
                videoProvider === 'daily'
                  ? 'Daily.co Ao Vivo'
                  : videoProvider === 'google_meet'
                  ? 'Google Meet'
                  : 'Sala Ao Vivo';
              const eligibleMandatoryCount = training.isMandatory
                ? employees.filter(
                    (emp) =>
                      isRoleMandatoryForTraining(emp.role, training) &&
                      !activeEnrollments.some((e) => e.employeeId === emp.id)
                  ).length
                : 0;

              return (
                <div key={training.id} className={`rounded-2xl border p-5 space-y-4 flex flex-col justify-between ${cardBg}`}>
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                            training.modality === 'meet_ao_vivo'
                              ? 'bg-sky-500/15 text-sky-400 border-sky-500/30'
                              : 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                          }`}
                        >
                          {training.modality === 'meet_ao_vivo' ? <Video className="w-3 h-3" /> : <MapPin className="w-3 h-3" />}
                          <span>{training.modality === 'meet_ao_vivo' ? onlineBadgeLabel : 'Presencial'}</span>
                        </span>
                        {training.isMandatory && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/20 text-amber-400 border border-amber-500/35">
                            <Sparkles className="w-3 h-3" />
                            <span>Obrigatório ({training.mandatoryRoles.join(', ') || 'Geral'})</span>
                          </span>
                        )}
                      </div>

                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold uppercase ${
                          training.status === 'aberto'
                            ? 'bg-emerald-500/20 text-emerald-400'
                            : training.status === 'lotado'
                            ? 'bg-amber-500/20 text-amber-400'
                            : 'bg-slate-500/20 text-slate-400'
                        }`}
                      >
                        {training.status}
                      </span>
                    </div>

                    <div>
                      <h2 className="text-base font-extrabold">{training.title}</h2>
                      {training.description && <p className="text-xs opacity-75 mt-1">{training.description}</p>}
                    </div>

                    <div className={`grid grid-cols-2 gap-2 text-xs p-3 rounded-xl border ${
                      isDark ? 'bg-white/[0.03] border-white/10' : 'bg-slate-50 border-slate-200'
                    }`}>
                      <div className="flex items-center gap-2">
                        <Clock className="w-4 h-4 text-[#F89847] shrink-0" />
                        <span>{formatDateTimeBR(training.startAt)}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <Users className="w-4 h-4 text-sky-400 shrink-0" />
                        <span>
                          <strong>{seats.occupiedSeats}/{seats.maxSeats}</strong> vagas ({seats.remainingSeats} livre(s))
                        </span>
                      </div>
                      {training.modality === 'presencial' && training.location && (
                        <div
                          className={`flex items-start gap-2 col-span-2 pt-2 border-t ${
                            isDark ? 'border-white/10' : 'border-slate-200'
                          }`}
                        >
                          <MapPin className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                          <div>
                            <span className="block text-[10px] uppercase opacity-60">Endereço / Local</span>
                            <span className="font-semibold">{training.location}</span>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Lista de Inscritos */}
                    <div className={`rounded-xl border p-3 space-y-1.5 ${
                      isDark ? 'bg-white/[0.02] border-white/10' : 'bg-slate-50/70 border-slate-200'
                    }`}>
                      <p className="text-[11px] font-bold uppercase opacity-70">
                        Inscritos na Turma ({activeEnrollments.length})
                      </p>
                      {activeEnrollments.length === 0 ? (
                        <p className="text-xs opacity-60">Nenhum colaborador inscrito ainda.</p>
                      ) : (
                        <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                          {activeEnrollments.map((enr) => (
                            <span
                              key={enr.id}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[11px] font-medium ${
                                isDark ? 'bg-white/5 border-white/10' : 'bg-white border-slate-200'
                              }`}
                            >
                              <span>{enr.employeeName}</span>
                              <span className="opacity-60">({enr.status})</span>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Ações da Turma */}
                  <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-white/10">
                    {training.modality === 'meet_ao_vivo' && videoProvider === 'daily' && safeMeet && safeMeet !== '#' ? (
                      <button
                        type="button"
                        disabled={openingDailyId === training.id}
                        onClick={() => handleOpenDailyRoom(training)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-600/90 hover:bg-emerald-500 disabled:opacity-50 text-white cursor-pointer"
                      >
                        <Video className="w-3.5 h-3.5" />
                        <span>{openingDailyId === training.id ? 'Abrindo...' : 'Entrar na Sala'}</span>
                      </button>
                    ) : training.modality === 'meet_ao_vivo' && !safeMeet ? (
                      <button
                        type="button"
                        disabled={generatingRoomId === training.id || training.status === 'cancelado' || training.status === 'encerrado'}
                        onClick={() => handleGenerateMeetRoomForTraining(training)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold bg-sky-600 hover:bg-sky-500 disabled:opacity-45 text-white cursor-pointer"
                      >
                        <Video className="w-3.5 h-3.5" />
                        <span>{generatingRoomId === training.id ? 'Gerando...' : 'Gerar Sala Meet'}</span>
                      </button>
                    ) : safeMeet && safeMeet !== '#' ? (
                      <a
                        href={safeMeet}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-600/90 hover:bg-emerald-500 text-white"
                      >
                        <Video className="w-3.5 h-3.5" />
                        <span>Abrir Meet</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    ) : null}

                    <button
                      type="button"
                      disabled={seats.isFull || training.status === 'cancelado' || training.status === 'encerrado'}
                      onClick={() => {
                        setDirectEnrollTraining(training);
                        setDirectEmployeeId(employees[0]?.id || '');
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold bg-sky-600 hover:bg-sky-500 disabled:opacity-45 text-white cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>Inscrever</span>
                    </button>

                    {eligibleMandatoryCount > 0 && (
                      <button
                        type="button"
                        onClick={() => handleBatchMandatoryEnroll(training)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold bg-amber-600 hover:bg-amber-500 text-white cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Convocar Obrigatórios ({eligibleMandatoryCount})</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setReconcileTraining(training)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold bg-[#96183C] hover:bg-[#7d1331] text-white cursor-pointer"
                    >
                      <ClipboardCheck className="w-3.5 h-3.5" />
                      <span>Apurar Presença</span>
                    </button>

                    {renderDispatchActions?.(training, seats.remainingSeats)}

                    {training.status !== 'cancelado' && training.status !== 'encerrado' && (
                      <button
                        type="button"
                        onClick={() => handleCancelTraining(training)}
                        className="ml-auto px-2.5 py-1.5 rounded-xl text-[11px] font-bold text-rose-400 hover:bg-rose-500/15 cursor-pointer"
                      >
                        Cancelar Turma
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : subTab === 'approvals' ? (
        pendingApprovals.length === 0 ? (
          <div className={`rounded-2xl border p-10 text-center space-y-2 ${cardBg}`}>
            <CheckCircle2 className="w-10 h-10 mx-auto text-emerald-500 opacity-60" />
            <p className="font-bold text-sm">Nenhuma solicitação aguardando aprovação do líder.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {pendingApprovals.map((enr) => {
              const training = trainings.find((t) => t.id === enr.trainingId);
              if (!training) return null;
              const seats = computeRemainingSeats(
                training,
                enrollments.filter((e) => e.trainingId === training.id)
              );

              return (
                <div
                  key={enr.id}
                  className={`rounded-2xl border p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 ${cardBg}`}
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-extrabold text-sm">{enr.employeeName}</span>
                      <span className="text-xs opacity-70">
                        {enr.employeeRole || 'Colaborador'} · {enr.employeeDepartment || 'Geral'}
                      </span>
                    </div>
                    <p className="text-xs">
                      Solicitou vaga em <strong>{training.title}</strong>
                      {training.modality === 'presencial' && training.location ? ` · Local: ${training.location}` : ''} ·{' '}
                      {formatDateTimeBR(training.startAt)} ·{' '}
                      <span className="text-[#F89847] font-semibold">
                        {seats.occupiedSeats}/{seats.maxSeats} vagas ocupadas
                      </span>
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={decidingId === enr.id}
                      onClick={() => handleApproveEnrollment(enr, training)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Aprovar & Escalar</span>
                    </button>
                    <button
                      type="button"
                      disabled={decidingId === enr.id}
                      onClick={() => {
                        setRejectTarget({ enrollment: enr, training });
                        setRejectReason('');
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-500 text-white cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Reprovar</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : subTab === 'penalties' ? (
        latestPenaltyByEmployee.length === 0 ? (
          <div className={`rounded-2xl border p-10 text-center space-y-2 ${cardBg}`}>
            <ShieldAlert className="w-10 h-10 mx-auto opacity-40" />
            <p className="font-bold text-sm">Nenhum registro de No-Show na empresa até o momento.</p>
          </div>
        ) : (
          <div className={`rounded-2xl border overflow-hidden ${cardBg}`}>
            <table className="w-full text-left text-xs">
              <thead className={isDark ? 'bg-white/5 text-slate-300' : 'bg-slate-50 text-slate-600'}>
                <tr>
                  <th className="px-4 py-3 font-bold">Colaborador</th>
                  <th className="px-4 py-3 font-bold">Faltas Acumuladas</th>
                  <th className="px-4 py-3 font-bold">Treinamentos Suspensos</th>
                  <th className="px-4 py-3 font-bold">Último Motivo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {latestPenaltyByEmployee.map((pen) => {
                  const emp = employees.find((e) => e.id === pen.employeeId);
                  return (
                    <tr key={pen.id}>
                      <td className="px-4 py-3 font-bold">{emp?.name || pen.employeeId}</td>
                      <td className="px-4 py-3 font-semibold">{pen.accumulatedNoShows}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`px-2 py-0.5 rounded-full font-bold ${
                            pen.remainingBlockedTrainings > 0
                              ? 'bg-rose-500/20 text-rose-400'
                              : 'bg-emerald-500/20 text-emerald-400'
                          }`}
                        >
                          {pen.remainingBlockedTrainings} restante(s)
                        </span>
                      </td>
                      <td className="px-4 py-3 opacity-80">{pen.reason || '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      ) : renderAnalyticsTab ? (
        <>{renderAnalyticsTab({ trainings, enrollments, penalties })}</>
      ) : (
        <div className={`rounded-2xl border p-8 text-center space-y-2 ${cardBg}`}>
          <BarChart3 className="w-10 h-10 mx-auto text-[#F89847] opacity-80" />
          <h3 className="font-extrabold text-base">People Analytics · Espaço Reservado (Parte 2)</h3>
          <p className="text-xs opacity-75 max-w-xl mx-auto">
            Os dados consolidados de turmas ({trainings.length}), inscrições ({enrollments.length}) e penalidades ({penalties.length}) estão prontos para serem consumidos pelo painel executivo de People Analytics da Parte 2.
          </p>
        </div>
      )}

      {/* Modal Criar Treinamento */}
      {isCreateOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsCreateOpen(false);
          }}
        >
          <form
            onSubmit={handleCreateTrainingSubmit}
            className={`w-full max-w-xl rounded-3xl border shadow-2xl overflow-hidden flex flex-col max-h-[92vh] ${cardBg}`}
          >
            <div className="h-1.5 w-full bg-gradient-to-r from-[#96183C] via-[#F89847] to-[#FCEABB]" />
            <div className="px-6 py-4 flex items-center justify-between border-b border-white/10">
              <h3 className="text-base font-extrabold">Novo Treinamento Ao Vivo / Presencial</h3>
              <button type="button" onClick={() => setIsCreateOpen(false)} className="cursor-pointer opacity-70 hover:opacity-100">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4 text-xs">
              <div>
                <label className="block font-bold mb-1">Título do Treinamento *</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ex.: Gestão de Alta Performance — Turma 1"
                  className={`w-full rounded-xl border px-3 py-2.5 outline-none ${
                    isDark ? 'bg-white/5 border-white/15 text-white' : 'bg-slate-50 border-slate-200 text-slate-900'
                  }`}
                />
              </div>

              <div>
                <label className="block font-bold mb-1.5">Modalidade *</label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setModality('meet_ao_vivo')}
                    className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 font-bold transition-all cursor-pointer ${
                      modality === 'meet_ao_vivo'
                        ? isDark
                          ? 'border-[#96183C] bg-[#96183C]/15 text-white'
                          : 'border-[#96183C] bg-rose-50 text-[#96183C]'
                        : isDark
                        ? 'bg-white/5 border-white/15 text-slate-300 hover:bg-white/10'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <Video className="w-4 h-4 shrink-0" />
                    <span>Google Meet (Ao Vivo)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setModality('presencial')}
                    className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 font-bold transition-all cursor-pointer ${
                      modality === 'presencial'
                        ? isDark
                          ? 'border-[#96183C] bg-[#96183C]/15 text-white'
                          : 'border-[#96183C] bg-rose-50 text-[#96183C]'
                        : isDark
                        ? 'bg-white/5 border-white/15 text-slate-300 hover:bg-white/10'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <MapPin className="w-4 h-4 shrink-0" />
                    <span>Presencial</span>
                  </button>
                </div>
              </div>

              {modality === 'meet_ao_vivo' ? (
                <div className="space-y-3">
                  <label
                    className={`flex items-start gap-2.5 rounded-xl border p-3 cursor-pointer ${
                      isDark ? 'bg-white/[0.03] border-white/10' : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={autoCreateMeetRoom}
                      onChange={(e) => setAutoCreateMeetRoom(e.target.checked)}
                      className="mt-0.5 accent-[#96183C]"
                    />
                    <div>
                      <span className="block font-bold">
                        Criar sala do Google Meet automaticamente (recomendado — presença automática)
                      </span>
                      <span className="block text-[11px] opacity-75 mt-0.5">
                        Gera o link oficial do Google Meet automaticamente pela conta corporativa e permite apurar a presença com 1 clique, sem colar token.
                      </span>
                    </div>
                  </label>

                  {!autoCreateMeetRoom && (
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="font-bold">Link do Google Meet (opcional)</label>
                        {extractedPreviewRoom.roomCode && (
                          <span className="font-mono text-[11px] text-emerald-400 font-bold">
                            {extractedPreviewRoom.provider === 'daily' ? 'Sala Daily' : 'Sala Meet'}: {extractedPreviewRoom.roomCode}
                          </span>
                        )}
                      </div>
                      <input
                        type="url"
                        value={meetUrl}
                        onChange={(e) => setMeetUrl(e.target.value)}
                        placeholder="https://meet.google.com/abc-defg-hij"
                        className={`w-full rounded-xl border px-3 py-2.5 outline-none ${
                          isDark ? 'bg-white/5 border-white/15 text-white' : 'bg-slate-50 border-slate-200 text-slate-900'
                        }`}
                      />
                    </div>
                  )}
                </div>
              ) : (
                <div
                  className={`rounded-2xl border p-3.5 space-y-3 ${
                    isDark ? 'bg-white/[0.03] border-white/10' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="flex items-center gap-2 font-bold">
                    <MapPin className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>Endereço / Local do Curso (opcional)</span>
                  </div>
                  <div className="space-y-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold opacity-80 mb-1">
                        Local / Sala (opcional)
                      </label>
                      <input
                        type="text"
                        maxLength={80}
                        value={locationPlace}
                        onChange={(e) => setLocationPlace(e.target.value)}
                        placeholder="Ex.: Auditório Matriz — 3º andar, Sala 2"
                        className={`w-full rounded-xl border px-3 py-2.5 outline-none ${
                          isDark ? 'bg-white/5 border-white/15 text-white' : 'bg-white border-slate-200 text-slate-900'
                        }`}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold opacity-80 mb-1">
                        Endereço (opcional)
                      </label>
                      <input
                        type="text"
                        maxLength={115}
                        value={locationAddress}
                        onChange={(e) => setLocationAddress(e.target.value)}
                        placeholder="Ex.: Rua Exemplo, 123 — Centro, Curitiba/PR"
                        className={`w-full rounded-xl border px-3 py-2.5 outline-none ${
                          isDark ? 'bg-white/5 border-white/15 text-white' : 'bg-white border-slate-200 text-slate-900'
                        }`}
                      />
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold mb-1">Data da Turma *</label>
                  <input
                    type="date"
                    required
                    value={classDate}
                    onChange={(e) => setClassDate(e.target.value)}
                    className={`w-full rounded-xl border px-3 py-2.5 outline-none ${
                      isDark ? 'bg-white/5 border-white/15 text-white' : 'bg-slate-50 border-slate-200 text-slate-900'
                    }`}
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">Início *</label>
                  <input
                    type="time"
                    required
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    className={`w-full rounded-xl border px-3 py-2.5 outline-none ${
                      isDark ? 'bg-white/5 border-white/15 text-white' : 'bg-slate-50 border-slate-200 text-slate-900'
                    }`}
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">Término *</label>
                  <input
                    type="time"
                    required
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    className={`w-full rounded-xl border px-3 py-2.5 outline-none ${
                      isDark ? 'bg-white/5 border-white/15 text-white' : 'bg-slate-50 border-slate-200 text-slate-900'
                    }`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold mb-1">Vagas (sem lista de espera) *</label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    required
                    value={maxSeats}
                    onChange={(e) => setMaxSeats(Number(e.target.value) || 1)}
                    className={`w-full rounded-xl border px-3 py-2.5 outline-none ${
                      isDark ? 'bg-white/5 border-white/15 text-white' : 'bg-slate-50 border-slate-200 text-slate-900'
                    }`}
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">Janela Inscrição (dias)</label>
                  <input
                    type="number"
                    min={1}
                    max={90}
                    required
                    value={windowDays}
                    onChange={(e) => setWindowDays(Number(e.target.value) || 15)}
                    className={`w-full rounded-xl border px-3 py-2.5 outline-none ${
                      isDark ? 'bg-white/5 border-white/15 text-white' : 'bg-slate-50 border-slate-200 text-slate-900'
                    }`}
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">
                    {modality === 'meet_ao_vivo' ? '% Mín. Presença Online' : '% Mín. Presença'}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    required
                    value={minPercent}
                    onChange={(e) => setMinPercent(Number(e.target.value) || 80)}
                    className={`w-full rounded-xl border px-3 py-2.5 outline-none ${
                      isDark ? 'bg-white/5 border-white/15 text-white' : 'bg-slate-50 border-slate-200 text-slate-900'
                    }`}
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold mb-1">Descrição / Ementa</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Objetivo do encontro, pré-requisitos ou orientações..."
                  className={`w-full rounded-xl border p-3 outline-none ${
                    isDark ? 'bg-white/5 border-white/15 text-white' : 'bg-slate-50 border-slate-200 text-slate-900'
                  }`}
                />
              </div>
            </div>

            <div className="px-6 py-4 border-t border-white/10 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsCreateOpen(false)}
                className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                  isDark ? 'bg-white/5 text-slate-300' : 'bg-slate-100 text-slate-700'
                }`}
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={creating}
                className="px-5 py-2 rounded-xl text-xs font-bold bg-gradient-to-r from-[#96183C] to-[#F89847] text-white cursor-pointer"
              >
                {creating ? 'Publicando...' : 'Publicar Turma'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Reprovação Justificada */}
      {rejectTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget) setRejectTarget(null);
          }}
        >
          <form onSubmit={handleRejectSubmit} className={`w-full max-w-md rounded-2xl border p-5 space-y-4 shadow-2xl ${cardBg}`}>
            <div>
              <h3 className="text-base font-extrabold">Reprovar Inscrição com Justificativa</h3>
              <p className="text-xs opacity-75 mt-1">
                Colaborador: <strong>{rejectTarget.enrollment.employeeName}</strong> · Turma:{' '}
                <strong>{rejectTarget.training.title}</strong>. A vaga será liberada imediatamente.
              </p>
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">Justificativa do líder *</label>
              <textarea
                rows={3}
                required
                minLength={5}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Ex.: Cobertura crítica de escala na loja neste horário; será direcionado para a próxima turma."
                className={`w-full rounded-xl border p-3 text-xs outline-none ${
                  isDark ? 'bg-white/5 border-white/15 text-white' : 'bg-slate-50 border-slate-200 text-slate-900'
                }`}
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                  isDark ? 'bg-white/5 text-slate-300' : 'bg-slate-100 text-slate-700'
                }`}
              >
                Voltar
              </button>
              <button
                type="submit"
                disabled={Boolean(decidingId) || rejectReason.trim().length < 5}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-500 text-white cursor-pointer"
              >
                Confirmar Reprovação
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Inscrição Direta pela Gestão */}
      {directEnrollTraining && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDirectEnrollTraining(null);
          }}
        >
          <form
            onSubmit={handleDirectEnrollSubmit}
            className={`w-full max-w-md rounded-2xl border p-5 space-y-4 shadow-2xl ${cardBg}`}
          >
            <div>
              <h3 className="text-base font-extrabold">Inscrever Colaborador Diretamente</h3>
              <p className="text-xs opacity-75 mt-1">
                O colaborador será confirmado na turma <strong>{directEnrollTraining.title}</strong> e o evento irá automaticamente para o Calendário de Escalas.
              </p>
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">Selecione o colaborador *</label>
              <select
                required
                value={directEmployeeId}
                onChange={(e) => setDirectEmployeeId(e.target.value)}
                className={`w-full rounded-xl border px-3 py-2.5 text-xs outline-none ${
                  isDark ? 'bg-[#1b1d28] border-white/15 text-white' : 'bg-slate-50 border-slate-200 text-slate-900'
                }`}
              >
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name} ({emp.role || emp.department})
                  </option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDirectEnrollTraining(null)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                  isDark ? 'bg-white/5 text-slate-300' : 'bg-slate-100 text-slate-700'
                }`}
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={directSubmitting || !directEmployeeId}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-sky-600 hover:bg-sky-500 text-white cursor-pointer"
              >
                {directSubmitting ? 'Inscrevendo...' : 'Confirmar Inscrição'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Apuração de Presença Pós-Aula */}
      <AttendanceReconciliationModal
        isOpen={Boolean(reconcileTraining)}
        training={reconcileTraining}
        enrollments={enrollments}
        penalties={penalties}
        isDark={isDark}
        onClose={() => setReconcileTraining(null)}
        onReconciled={async (msg) => {
          setFeedback({ type: 'success', text: msg });
          await loadWorkspace();
        }}
      />

      {/* Modal Sala Daily.co Embutida */}
      <DailyVideoRoomModal
        isOpen={Boolean(activeDailyRoom)}
        trainingTitle={activeDailyRoom?.title || ''}
        joinUrl={activeDailyRoom?.joinUrl || ''}
        isOwner={Boolean(activeDailyRoom?.isOwner)}
        isDark={isDark}
        onClose={() => setActiveDailyRoom(null)}
      />
    </div>
  );
};
