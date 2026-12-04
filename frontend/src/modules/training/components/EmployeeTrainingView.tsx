import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  GraduationCap,
  MapPin,
  Search,
  ShieldAlert,
  Sparkles,
  Users,
  Video,
  XCircle,
} from 'lucide-react';
import { Employee, Shift } from '@/types';
import { sanitizeSafeUrl } from '@/shared/utils/security';
import {
  EnrollmentStatus,
  Training,
  TrainingEnrollment,
  TrainingPenalty,
} from '../types/training';
import {
  canEnrollInTraining,
  computeRemainingSeats,
  detectTrainingVideoProvider,
  isRoleMandatoryForTraining,
  VISIBLE_PARTICIPANT_STATUSES,
} from '../domain/enrollmentRules';
import { canCancelWithoutPenalty, getActiveSuspensionSummary } from '../domain/noShowPolicy';
import {
  cancelEnrollmentWithJustification,
  enrollEmployeeInTraining,
  fetchTrainingWorkspace,
  getDailyJoinSession,
} from '../services/trainingService';
import {
  confirmEnrollmentAcknowledgment,
  notifyEnrollmentRequested,
} from '../services/trainingDispatchService';
import { DailyVideoRoomModal } from './DailyVideoRoomModal';

interface EmployeeTrainingViewProps {
  activeEmployee: Employee;
  employees: Employee[];
  isDark: boolean;
  onShiftCreated?: (shift: Shift) => void;
  onOpenCalendar?: () => void;
}

type FilterMode = 'all' | 'mine' | 'mandatory' | 'meet_ao_vivo' | 'presencial';

const STATUS_BADGE_MAP: Record<EnrollmentStatus, { label: string; dark: string; light: string }> = {
  pendente_lider: {
    label: 'Aguardando líder',
    dark: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    light: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  confirmado: {
    label: 'Confirmado',
    dark: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    light: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  reprovado: {
    label: 'Reprovado pelo líder',
    dark: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    light: 'bg-rose-50 text-rose-700 border-rose-200',
  },
  cancelado_antecipado: {
    label: 'Cancelado com justificativa',
    dark: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
    light: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  presente: {
    label: 'Presente',
    dark: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    light: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  noshow: {
    label: 'No-Show (Falta)',
    dark: 'bg-rose-600/20 text-rose-300 border-rose-500/40',
    light: 'bg-rose-100 text-rose-800 border-rose-300',
  },
};

function formatDateTimeBR(iso: string): string {
  const dt = new Date(iso);
  if (isNaN(dt.getTime())) return '—';
  const dd = String(dt.getDate()).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const yyyy = dt.getFullYear();
  const hh = String(dt.getHours()).padStart(2, '0');
  const min = String(dt.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} às ${hh}:${min}`;
}

function formatShortDateBR(iso: string): string {
  const dt = new Date(iso);
  if (isNaN(dt.getTime())) return '—';
  return `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

export const EmployeeTrainingView: React.FC<EmployeeTrainingViewProps> = ({
  activeEmployee,
  employees,
  isDark,
  onShiftCreated,
  onOpenCalendar,
}) => {
  const [trainings, setTrainings] = useState<Training[]>([]);
  const [enrollments, setEnrollments] = useState<TrainingEnrollment[]>([]);
  const [penalties, setPenalties] = useState<TrainingPenalty[]>([]);
  const [loading, setLoading] = useState(true);
  const [tablesMissing, setTablesMissing] = useState(false);

  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [busyTrainingId, setBusyTrainingId] = useState<string | null>(null);
  const [acknowledgingId, setAcknowledgingId] = useState<string | null>(null);
  const [openingDailyId, setOpeningDailyId] = useState<string | null>(null);
  const [activeDailyRoom, setActiveDailyRoom] = useState<{
    title: string;
    joinUrl: string;
    isOwner: boolean;
  } | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Modal de cancelamento antecipado justificado
  const [cancelTarget, setCancelTarget] = useState<{
    training: Training;
    enrollment: TrainingEnrollment;
  } | null>(null);
  const [cancelJustification, setCancelJustification] = useState('');
  const [cancelSubmitting, setCancelSubmitting] = useState(false);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    try {
      const ws = await fetchTrainingWorkspace(activeEmployee.companyId, employees);
      setTrainings(ws.trainings);
      setEnrollments(ws.enrollments);
      setPenalties(ws.penalties);
      setTablesMissing(ws.tablesMissing);
    } finally {
      setLoading(false);
    }
  }, [activeEmployee.companyId, employees]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const suspension = useMemo(
    () => getActiveSuspensionSummary(activeEmployee.id, penalties),
    [activeEmployee.id, penalties]
  );

  const myEnrollmentByTraining = useMemo(() => {
    const map = new Map<string, TrainingEnrollment>();
    for (const enr of enrollments) {
      if (enr.employeeId === activeEmployee.id) {
        map.set(enr.trainingId, enr);
      }
    }
    return map;
  }, [enrollments, activeEmployee.id]);

  const hasMandatoryTrainings = useMemo(
    () => trainings.some((t) => t.active && t.status !== 'cancelado' && t.isMandatory),
    [trainings]
  );

  const filteredTrainings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return trainings.filter((t) => {
      if (!t.active || t.status === 'cancelado') return false;
      const myEnr = myEnrollmentByTraining.get(t.id);
      const isMandatoryForMe = t.isMandatory || isRoleMandatoryForTraining(activeEmployee.role, t);

      if (filterMode === 'mine' && !myEnr) return false;
      if (filterMode === 'mandatory' && !isMandatoryForMe) return false;
      if (filterMode === 'meet_ao_vivo' && t.modality !== 'meet_ao_vivo') return false;
      if (filterMode === 'presencial' && t.modality !== 'presencial') return false;

      if (q) {
        const hitTitle = t.title.toLowerCase().includes(q);
        const hitDesc = (t.description || '').toLowerCase().includes(q);
        const hitLocation = (t.location || '').toLowerCase().includes(q);
        if (!hitTitle && !hitDesc && !hitLocation) return false;
      }
      return true;
    });
  }, [trainings, myEnrollmentByTraining, filterMode, searchQuery, activeEmployee.role]);

  const handleSelfEnroll = async (training: Training) => {
    setBusyTrainingId(training.id);
    setFeedback(null);
    try {
      const res = await enrollEmployeeInTraining({
        training,
        employee: activeEmployee,
        enrolledById: activeEmployee.id,
        enrollments,
        penalties,
        isManagerDirect: false,
        onShiftCreated,
      });

      if (!res.ok) {
        setFeedback({ type: 'error', text: res.error || 'Não foi possível concluir a solicitação.' });
      } else {
        const notifRes = await notifyEnrollmentRequested({
          training,
          employee: activeEmployee,
        });
        const emailSkippedNote =
          notifRes?.emailStats && notifRes.emailStats.sent === 0 && notifRes.emailStats.reason
            ? ` (Aviso: notificação enviada no sistema, mas o e-mail não disparou — ${notifRes.emailStats.reason})`
            : '';
        setFeedback({
          type: 'success',
          text: `Inscrição solicitada para "${training.title}". Aguardando aprovação do seu líder.${emailSkippedNote}`,
        });
        await loadWorkspace();
      }
    } finally {
      setBusyTrainingId(null);
    }
  };

  const handleConfirmAcknowledgment = async (
    enrollment: TrainingEnrollment,
    training: Training
  ) => {
    setAcknowledgingId(enrollment.id);
    setFeedback(null);
    try {
      const res = await confirmEnrollmentAcknowledgment({
        enrollmentId: enrollment.id,
        employeeId: activeEmployee.id,
        companyId: activeEmployee.companyId,
      });
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: res.error || 'Não foi possível confirmar ciência agora.',
        });
      } else {
        setFeedback({
          type: 'success',
          text: `Ciência confirmada para "${training.title}".`,
        });
        await loadWorkspace();
      }
    } finally {
      setAcknowledgingId(null);
    }
  };

  const handleConfirmEarlyCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget) return;
    setCancelSubmitting(true);
    setFeedback(null);
    try {
      const res = await cancelEnrollmentWithJustification({
        enrollment: cancelTarget.enrollment,
        training: cancelTarget.training,
        justification: cancelJustification,
      });
      if (!res.ok) {
        setFeedback({ type: 'error', text: res.error || 'Não foi possível cancelar a inscrição.' });
      } else {
        setFeedback({
          type: 'success',
          text: `Participação cancelada antecipadamente sem penalidade. A vaga foi liberada para a equipe.`,
        });
        setCancelTarget(null);
        setCancelJustification('');
        await loadWorkspace();
      }
    } finally {
      setCancelSubmitting(false);
    }
  };

  const handleJoinDailyClass = async (training: Training) => {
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
          text: `Aula aberta em nova aba (${res.error || 'modo direto'}).`,
        });
      } else {
        setFeedback({
          type: 'error',
          text: res.error || 'Não foi possível acessar a sala Daily.co.',
        });
      }
    } finally {
      setOpeningDailyId(null);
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
              <span>MOVEON & CONECTA · TREINAMENTOS AO VIVO</span>
            </div>

            <h1
              className={`text-2xl sm:text-3xl font-black tracking-tight leading-tight ${
                isDark ? 'text-white' : 'text-slate-900'
              }`}
            >
              Catálogo de{' '}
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
                Treinamentos
              </span>
            </h1>

            <p className={`text-xs sm:text-sm leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Acompanhe vagas disponíveis, veja colegas já inscritos, solicite participação e acesse o link do Google Meet direto pelo sistema ou pela sua escala.
            </p>
          </div>

          <div
            className={`flex flex-wrap items-center gap-1.5 p-1.5 rounded-2xl border self-start lg:self-center ${
              isDark ? 'bg-[#0e0f12] border-[#282a33]' : 'bg-slate-100 border-slate-200'
            }`}
          >
            <div
              className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
                isDark ? 'text-slate-300' : 'text-slate-700'
              }`}
            >
              <GraduationCap className="w-3.5 h-3.5 text-[#F59242]" />
              <span>Minhas Inscrições: {myEnrollmentByTraining.size}</span>
            </div>
            {onOpenCalendar && activeEmployee.contractType !== 'PJ' && (
              <button
                type="button"
                onClick={onOpenCalendar}
                className="px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer bg-[#9F243C] hover:bg-[#881d32] text-white shadow-md shadow-[#9F243C]/25"
              >
                <Calendar className="w-3.5 h-3.5" />
                <span>Ver Minha Escala</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Aviso se suspensão ativa por No-Show */}
      {suspension.isSuspended && (
        <div
          className={`rounded-2xl border p-4 flex items-start gap-3 ${
            isDark
              ? 'bg-rose-950/35 border-rose-500/40 text-rose-200'
              : 'bg-rose-50 border-rose-300 text-rose-900'
          }`}
        >
          <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5 text-rose-500" />
          <div className="space-y-1 text-xs sm:text-sm">
            <p className="font-bold">
              Suspensão ativa por No-Show: você possui {suspension.remainingBlockedTrainings} treinamento(s) bloqueado(s).
            </p>
            <p className="opacity-85">
              Faltas acumuladas sem justificativa antecipada: <strong>{suspension.totalNoShows}</strong> (regra progressiva: N faltas = N treinamentos suspensos).
              Treinamentos obrigatórios para o seu cargo ou convocações diretas do gestor continuam disponíveis.
            </p>
          </div>
        </div>
      )}

      {tablesMissing && (
        <div
          className={`rounded-2xl border p-3.5 text-xs flex items-center gap-2.5 ${
            isDark
              ? 'bg-amber-950/30 border-amber-500/30 text-amber-200'
              : 'bg-amber-50 border-amber-200 text-amber-800'
          }`}
        >
          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-500" />
          <span>
            Exibindo modo de armazenamento local desta empresa. Para sincronizar em nuvem, peça ao administrador para executar o script{' '}
            <code>backend/scripts/13_treinamentos_meet.sql</code> no Supabase.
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
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-bold opacity-70 hover:opacity-100 cursor-pointer"
          >
            Fechar
          </button>
        </div>
      )}

      {/* Filtros e Busca */}
      <div className={`relative z-10 rounded-2xl border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${cardBg}`}>
        <div
          className={`flex flex-wrap items-center gap-1.5 p-1.5 rounded-2xl border ${
            isDark ? 'bg-[#0e0f12] border-[#282a33]' : 'bg-slate-100 border-slate-200'
          }`}
        >
          {(
            [
              { id: 'all', label: 'Todos' },
              { id: 'mine', label: 'Meus Inscritos' },
              ...(hasMandatoryTrainings ? [{ id: 'mandatory' as FilterMode, label: 'Obrigatórios' }] : []),
              { id: 'meet_ao_vivo', label: 'Ao Vivo' },
              { id: 'presencial', label: 'Presencial' },
            ] as { id: FilterMode; label: string }[]
          ).map((f) => {
            const active = filterMode === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilterMode(f.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  active
                    ? 'bg-[#9F243C] text-white shadow-md shadow-[#9F243C]/25'
                    : isDark
                    ? 'text-slate-400 hover:text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {f.label}
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar curso ou local..."
            className={`w-full pl-9 pr-3 py-2 rounded-xl border text-xs outline-none ${
              isDark
                ? 'bg-white/5 border-white/10 text-white placeholder:text-slate-500'
                : 'bg-slate-50 border-slate-200 text-slate-800 placeholder:text-slate-400'
            }`}
          />
        </div>
      </div>

      {/* Lista de Treinamentos */}
      {loading ? (
        <div className={`rounded-2xl border p-10 text-center text-sm ${cardBg}`}>
          Carregando treinamentos da empresa...
        </div>
      ) : filteredTrainings.length === 0 ? (
        <div className={`rounded-2xl border p-10 text-center space-y-2 ${cardBg}`}>
          <GraduationCap className="w-10 h-10 mx-auto opacity-40" />
          <p className="font-bold text-sm">Nenhum treinamento encontrado para os filtros selecionados.</p>
          <p className="text-xs opacity-70">
            Quando o gestor ou RH publicar uma turma ao vivo no MoveOn/Conecta, ela aparecerá aqui.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredTrainings.map((training) => {
            const trEnrollments = enrollments.filter((e) => e.trainingId === training.id);
            const seats = computeRemainingSeats(training, trEnrollments);
            const visibleParticipants = trEnrollments.filter((e) => VISIBLE_PARTICIPANT_STATUSES.has(e.status));
            const myEnr = myEnrollmentByTraining.get(training.id);
            const safeMeet = sanitizeSafeUrl(training.meetUrl, { fallback: '' });
            const videoProvider = detectTrainingVideoProvider(training.meetUrl, training.meetRoomCode);
            const onlineBadgeLabel =
              videoProvider === 'daily'
                ? 'Daily.co Ao Vivo'
                : videoProvider === 'google_meet'
                ? 'Google Meet Ao Vivo'
                : 'Sala Ao Vivo';
            const isRoleMandatory = isRoleMandatoryForTraining(activeEmployee.role, training);

            const enrollCheck = canEnrollInTraining({
              training,
              employeeId: activeEmployee.id,
              employeeRole: activeEmployee.role,
              enrollments: trEnrollments,
              activeSuspensionCount: suspension.remainingBlockedTrainings,
              isManagerDirectEnroll: false,
            });

            const canCancelEarly =
              myEnr &&
              (myEnr.status === 'pendente_lider' || myEnr.status === 'confirmado') &&
              canCancelWithoutPenalty(training.startAt).allowed;

            const seatPercent =
              seats.maxSeats > 0 ? Math.min(100, Math.round((seats.occupiedSeats / seats.maxSeats) * 100)) : 100;

            return (
              <div key={training.id} className={`rounded-2xl border p-5 flex flex-col justify-between gap-4 ${cardBg}`}>
                <div className="space-y-3">
                  {/* Top Badges */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                          training.modality === 'meet_ao_vivo'
                            ? isDark
                              ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                              : 'bg-sky-50 text-sky-700 border-sky-200'
                            : isDark
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        }`}
                      >
                        {training.modality === 'meet_ao_vivo' ? (
                          <Video className="w-3 h-3" />
                        ) : (
                          <MapPin className="w-3 h-3" />
                        )}
                        <span>{training.modality === 'meet_ao_vivo' ? onlineBadgeLabel : 'Presencial'}</span>
                      </span>
                      {(training.isMandatory || isRoleMandatory) && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/20 text-amber-400 border border-amber-500/40">
                          <Sparkles className="w-3 h-3" />
                          <span>{isRoleMandatory ? 'Obrigatório para seu cargo' : 'Obrigatório'}</span>
                        </span>
                      )}
                    </div>

                    {myEnr && (
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                          isDark ? STATUS_BADGE_MAP[myEnr.status].dark : STATUS_BADGE_MAP[myEnr.status].light
                        }`}
                      >
                        {STATUS_BADGE_MAP[myEnr.status].label}
                      </span>
                    )}
                  </div>

                  {/* Título e Descrição */}
                  <div>
                    <h2 className="text-base sm:text-lg font-extrabold leading-snug">{training.title}</h2>
                    {training.description && (
                      <p className={`text-xs mt-1 line-clamp-2 ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                        {training.description}
                      </p>
                    )}
                  </div>

                  {/* Data, Janela e Local */}
                  <div className={`grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs p-3 rounded-xl border ${
                    isDark ? 'bg-white/[0.03] border-white/10' : 'bg-slate-50 border-slate-200/80'
                  }`}>
                    <div className="flex items-center gap-2">
                      <Clock className="w-4 h-4 text-[#F89847] shrink-0" />
                      <div>
                        <span className="block text-[10px] uppercase opacity-60">Data & Horário</span>
                        <span className="font-bold">{formatDateTimeBR(training.startAt)}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Calendar className="w-4 h-4 text-sky-400 shrink-0" />
                      <div>
                        <span className="block text-[10px] uppercase opacity-60">Janela de Inscrição (15 dias)</span>
                        <span className="font-bold">
                          {formatShortDateBR(training.enrollmentStartAt)} até {formatShortDateBR(training.enrollmentEndAt)}
                        </span>
                      </div>
                    </div>
                    {training.modality === 'presencial' && training.location && (
                      <div
                        className={`flex items-start gap-2 sm:col-span-2 pt-2 border-t ${
                          isDark ? 'border-white/10' : 'border-slate-200/80'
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

                  {/* Barra de Vagas (Sem Lista de Espera) */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-bold">
                      <span className="flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5 text-[#F89847]" />
                        <span>
                          {seats.occupiedSeats} / {seats.maxSeats} vagas preenchidas
                        </span>
                      </span>
                      <span className={seats.isFull ? 'text-rose-400' : 'text-emerald-400'}>
                        {seats.isFull
                          ? 'Vagas esgotadas · Sem lista de espera'
                          : `${seats.remainingSeats} vaga(s) livre(s)`}
                      </span>
                    </div>
                    <div className={`w-full h-2 rounded-full overflow-hidden ${isDark ? 'bg-white/10' : 'bg-slate-200'}`}>
                      <div
                        className={`h-full transition-all ${
                          seats.isFull
                            ? 'bg-rose-500'
                            : 'bg-gradient-to-r from-[#96183C] to-[#F89847]'
                        }`}
                        style={{ width: `${seatPercent}%` }}
                      />
                    </div>
                  </div>

                  {/* Lista Visível de Colegas Inscritos (Dor #1) */}
                  <div className={`rounded-xl border p-3 space-y-2 ${
                    isDark ? 'bg-white/[0.02] border-white/10' : 'bg-slate-50/80 border-slate-200'
                  }`}>
                    <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider opacity-75">
                      <span>Participantes Inscritos ({visibleParticipants.length})</span>
                      <span>Presença mín.: {training.minAttendancePercent}%</span>
                    </div>

                    {visibleParticipants.length === 0 ? (
                      <p className="text-xs opacity-60">Nenhum participante inscrito até o momento.</p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                        {visibleParticipants.map((part) => (
                          <div
                            key={part.id}
                            className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[11px] font-medium ${
                              isDark ? 'bg-white/5 border-white/10' : 'bg-white border-slate-200'
                            }`}
                          >
                            {part.employeeAvatar ? (
                              <img
                                src={part.employeeAvatar}
                                alt={part.employeeName}
                                className="w-4 h-4 rounded-full object-cover"
                              />
                            ) : (
                              <span className="w-4 h-4 rounded-full bg-[#96183C] text-white text-[9px] font-bold flex items-center justify-center">
                                {(part.employeeName || 'C').charAt(0).toUpperCase()}
                              </span>
                            )}
                            <span className="font-semibold truncate max-w-[130px]">{part.employeeName}</span>
                            <span className="opacity-60 text-[10px]">
                              • {part.status === 'pendente_lider' ? 'Pendente' : part.status === 'presente' ? 'Presente' : 'Confirmado'}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Justificativa do Líder em caso de reprovação */}
                  {myEnr?.status === 'reprovado' && (
                    <div
                      className={`rounded-xl border p-3 text-xs space-y-1 ${
                        isDark
                          ? 'bg-rose-950/35 border-rose-500/40 text-rose-200'
                          : 'bg-rose-50 border-rose-200 text-rose-900'
                      }`}
                    >
                      <p className="font-bold flex items-center gap-1.5">
                        <XCircle className="w-4 h-4 text-rose-500" />
                        <span>Justificativa do líder:</span>
                      </p>
                      <p>{myEnr.leaderJustification || 'Reprovado sem observação adicional.'}</p>
                    </div>
                  )}

                  {/* Resultado pós-aula */}
                  {(myEnr?.status === 'presente' || myEnr?.status === 'noshow') && (
                    <div
                      className={`rounded-xl border p-3 text-xs flex items-center justify-between ${
                        myEnr.status === 'presente'
                          ? isDark
                            ? 'bg-sky-950/30 border-sky-500/30 text-sky-200'
                            : 'bg-sky-50 border-sky-200 text-sky-900'
                          : isDark
                          ? 'bg-rose-950/30 border-rose-500/30 text-rose-200'
                          : 'bg-rose-50 border-rose-200 text-rose-900'
                      }`}
                    >
                      <span className="font-bold">
                        {myEnr.status === 'presente'
                          ? `Presença confirmada (${myEnr.watchedMinutes} min · ${myEnr.watchedPercent}%)`
                          : `Falta registrada / No-Show (${myEnr.watchedPercent}%)`}
                      </span>
                    </div>
                  )}
                </div>

                {/* Ações do Rodapé */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
                  <div className="flex flex-wrap items-center gap-2">
                    {safeMeet && safeMeet !== '#' && (myEnr?.status === 'confirmado' || myEnr?.status === 'pendente_lider') && (
                      videoProvider === 'daily' ? (
                        <button
                          type="button"
                          disabled={openingDailyId === training.id}
                          onClick={() => handleJoinDailyClass(training)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-55 text-white transition-all shadow-sm cursor-pointer"
                        >
                          <Video className="w-3.5 h-3.5" />
                          <span>{openingDailyId === training.id ? 'Entrando...' : 'Entrar na Aula'}</span>
                        </button>
                      ) : (
                        <a
                          href={safeMeet}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white transition-all shadow-sm"
                        >
                          <Video className="w-3.5 h-3.5" />
                          <span>Abrir Google Meet</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )
                    )}

                    {myEnr?.status === 'confirmado' && !myEnr.employeeAcknowledged && (
                      <button
                        type="button"
                        disabled={acknowledgingId === myEnr.id}
                        onClick={() => handleConfirmAcknowledgment(myEnr, training)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-extrabold bg-gradient-to-r from-[#96183C] to-[#F89847] text-white shadow-sm hover:opacity-95 cursor-pointer disabled:opacity-60"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>
                          {acknowledgingId === myEnr.id ? 'Confirmando...' : 'Confirmar ciência'}
                        </span>
                      </button>
                    )}

                    {myEnr?.status === 'confirmado' && myEnr.employeeAcknowledged && (
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-bold border ${
                          isDark
                            ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                            : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Ciência confirmada</span>
                      </span>
                    )}

                    {myEnr?.status === 'confirmado' && onOpenCalendar && (
                      <button
                        type="button"
                        onClick={onOpenCalendar}
                        className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                          isDark
                            ? 'bg-white/5 border-white/15 text-slate-200 hover:bg-white/10'
                            : 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                        <span>Na sua escala</span>
                      </button>
                    )}

                    {canCancelEarly && myEnr && (
                      <button
                        type="button"
                        onClick={() => {
                          setCancelTarget({ training, enrollment: myEnr });
                          setCancelJustification('');
                        }}
                        className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                          isDark
                            ? 'border-amber-500/35 text-amber-300 hover:bg-amber-500/15'
                            : 'border-amber-300 text-amber-800 hover:bg-amber-50'
                        }`}
                      >
                        <span>Cancelar com justificativa</span>
                      </button>
                    )}
                  </div>

                  {/* Botão de Solicitar Inscrição */}
                  {(!myEnr || myEnr.status === 'cancelado_antecipado' || myEnr.status === 'reprovado') && (
                    <div className="flex flex-col items-end gap-1 ml-auto">
                      <button
                        type="button"
                        disabled={!enrollCheck.allowed || busyTrainingId === training.id}
                        onClick={() => handleSelfEnroll(training)}
                        title={enrollCheck.message}
                        className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                          enrollCheck.allowed
                            ? 'bg-gradient-to-r from-[#96183C] to-[#F89847] text-white hover:opacity-95 cursor-pointer shadow-md'
                            : isDark
                            ? 'bg-white/5 text-slate-500 border border-white/10 cursor-not-allowed'
                            : 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
                        }`}
                      >
                        {busyTrainingId === training.id
                          ? 'Solicitando...'
                          : seats.isFull
                          ? 'Turma Lotada'
                          : 'Solicitar Inscrição'}
                      </button>
                      {!enrollCheck.allowed && enrollCheck.message && (
                        <span className="text-[10px] text-rose-400 text-right max-w-[230px]">
                          {enrollCheck.message}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal de Cancelamento Antecipado com Justificativa */}
      {cancelTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCancelTarget(null);
          }}
        >
          <form
            onSubmit={handleConfirmEarlyCancel}
            className={`w-full max-w-md rounded-2xl border p-5 space-y-4 shadow-2xl ${cardBg}`}
          >
            <div>
              <h3 className="text-base font-extrabold">Cancelar Participação Antecipadamente</h3>
              <p className="text-xs opacity-75 mt-1">
                Turma: <strong>{cancelTarget.training.title}</strong>. Cancelar antes do início libera a vaga para outro colaborador e evita a suspensão automática por No-Show.
              </p>
            </div>

            <div>
              <label className="block text-xs font-bold mb-1.5">Justificativa antecipada *</label>
              <textarea
                rows={3}
                required
                minLength={5}
                value={cancelJustification}
                onChange={(e) => setCancelJustification(e.target.value)}
                placeholder="Ex.: Reunião operacional urgente na filial no mesmo horário..."
                className={`w-full rounded-xl border p-3 text-xs outline-none ${
                  isDark
                    ? 'bg-white/5 border-white/15 text-white placeholder:text-slate-500'
                    : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400'
                }`}
              />
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                  isDark ? 'bg-white/5 text-slate-300' : 'bg-slate-100 text-slate-700'
                }`}
              >
                Voltar
              </button>
              <button
                type="submit"
                disabled={cancelSubmitting || cancelJustification.trim().length < 5}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-[#96183C] hover:bg-[#7e1231] disabled:opacity-50 text-white cursor-pointer"
              >
                {cancelSubmitting ? 'Cancelando...' : 'Confirmar Cancelamento'}
              </button>
            </div>
          </form>
        </div>
      )}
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
