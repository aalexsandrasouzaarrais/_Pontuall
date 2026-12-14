import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BellRing,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  MapPin,
  Send,
  Video,
} from 'lucide-react';
import type { Employee } from '@/types';
import { sanitizeSafeUrl } from '@/shared/utils/security';
import { showPolishedToast } from '@/components/ui/halo-toast';
import type { Training, TrainingEnrollment } from '../types/training';
import {
  getTrainingExpirationMs,
  isPendingAcknowledgmentVisible,
} from '../domain/dispatchRules';
import {
  confirmEnrollmentAcknowledgment,
  getPendingAcknowledgmentsForEmployeeSupabase,
  notifyDirectEnrollment,
  PendingAcknowledgmentItem,
} from '../services/trainingDispatchService';

function formatDateTimePt(iso?: string | null): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

interface EmployeeAcknowledgmentCardProps {
  enrollment: TrainingEnrollment;
  training: Training;
  enrolledByName?: string;
  employeeId: string;
  companyId?: string;
  isDark: boolean;
  demoMode?: boolean;
  onConfirmed?: (enrollmentId: string) => void;
}

export const EmployeeAcknowledgmentCard: React.FC<EmployeeAcknowledgmentCardProps> = ({
  enrollment,
  training,
  enrolledByName,
  employeeId,
  companyId,
  isDark,
  demoMode = false,
  onConfirmed,
}) => {
  const [submitting, setSubmitting] = useState(false);

  const safeMeetUrl = useMemo(
    () =>
      training.modality === 'meet_ao_vivo' && training.meetUrl
        ? sanitizeSafeUrl(training.meetUrl, { fallback: '' })
        : '',
    [training.modality, training.meetUrl]
  );

  const handleConfirm = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const res = await confirmEnrollmentAcknowledgment({
        enrollmentId: enrollment.id,
        employeeId,
        companyId,
        demoMode,
      });

      if (!res.ok) {
        showPolishedToast({
          title: 'Não foi possível confirmar ciência',
          description: res.error || 'Tente novamente em instantes.',
          rimVariant: 'destructive',
        });
        return;
      }

      showPolishedToast({
        title: 'Ciência confirmada!',
        description: `Você confirmou sua participação em "${training.title}".`,
        rimVariant: 'success',
      });
      onConfirmed?.(enrollment.id);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className={`rounded-2xl border p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 transition-all ${
        isDark
          ? 'bg-gradient-to-r from-[#2b141e] via-[#1b151e] to-[#15161b] border-[#96183C]/50 text-white'
          : 'bg-gradient-to-r from-rose-50 via-amber-50/50 to-white border-rose-200 text-slate-800 shadow-xs'
      }`}
    >
      <div className="space-y-1.5 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-[#96183C] text-white">
            <BellRing className="w-3 h-3" />
            <span>Inscrição pelo Líder / RH • Confirmar Ciência</span>
          </span>
          <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-[#F59242]/20 text-[#F59242]">
            {training.program}
          </span>
          {training.isMandatory && (
            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-500/20 text-rose-400">
              Obrigatório
            </span>
          )}
        </div>

        <h4 className="font-extrabold text-sm sm:text-base truncate">{training.title}</h4>

        <div className="flex flex-wrap items-center gap-3 text-xs opacity-85">
          <span className="inline-flex items-center gap-1">
            <Calendar className="w-3.5 h-3.5 text-[#F59242]" />
            <span>{formatDateTimePt(training.startAt)}</span>
          </span>
          <span className="inline-flex items-center gap-1">
            {training.modality === 'meet_ao_vivo' ? (
              <Video className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <MapPin className="w-3.5 h-3.5 text-amber-400" />
            )}
            <span>
              {training.modality === 'meet_ao_vivo'
                ? 'Google Meet (Ao Vivo)'
                : training.location || 'Presencial'}
            </span>
          </span>
          {enrolledByName && (
            <span>
              Inscrito por: <strong>{enrolledByName}</strong>
            </span>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        {safeMeetUrl && (
          <a
            href={safeMeetUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-colors ${
              isDark
                ? 'bg-[#0f1117] border-[#282a33] text-emerald-300 hover:border-emerald-400/50'
                : 'bg-white border-slate-200 text-emerald-700 hover:bg-emerald-50'
            }`}
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Link do Meet</span>
          </a>
        )}

        <button
          type="button"
          onClick={handleConfirm}
          disabled={submitting}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-[#96183C] to-[#F59242] text-white text-xs font-extrabold shadow-md hover:brightness-110 transition-all cursor-pointer disabled:opacity-60"
        >
          <CheckCircle2 className="w-4 h-4" />
          <span>{submitting ? 'Confirmando...' : 'Confirmar ciência'}</span>
        </button>
      </div>
    </div>
  );
};

interface EmployeePendingAcknowledgmentsBannerProps {
  employee: Employee;
  isDark: boolean;
}

/**
 * Banner enxuto na visao do colaborador para confirmar ciencia de inscricoes diretas
 * feitas pelo lider/RH (inclui cursos obrigatorios para Gerentes de Filiais).
 */
export const EmployeePendingAcknowledgmentsBanner: React.FC<
  EmployeePendingAcknowledgmentsBannerProps
> = ({ employee, isDark }) => {
  const [pendingItems, setPendingItems] = useState<PendingAcknowledgmentItem[]>([]);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const loadPending = useCallback(async () => {
    if (!employee?.id) return;
    const now = new Date();
    setNowMs(now.getTime());
    const res = await getPendingAcknowledgmentsForEmployeeSupabase(
      employee.id,
      employee.companyId,
      now
    );
    if (res.tablesReady) {
      setPendingItems(res.items);
    } else {
      setPendingItems([]);
    }
  }, [employee?.id, employee?.companyId]);

  useEffect(() => {
    loadPending();
  }, [loadPending]);

  const visibleItems = useMemo(() => {
    const now = new Date(nowMs);
    return pendingItems.filter((item) =>
      isPendingAcknowledgmentVisible(item.training, item.enrollment, now)
    );
  }, [pendingItems, nowMs]);

  useEffect(() => {
    if (visibleItems.length === 0) return;

    const refreshClock = () => setNowMs(Date.now());
    // Limita o timeout a 60s para evitar overflow de 32 bits em datas distantes e recuperar após suspensão do sistema
    let minDelayMs = 60_000;

    for (const item of visibleItems) {
      const expMs = getTrainingExpirationMs(item.training);
      if (expMs !== null) {
        const remaining = expMs - Date.now();
        if (remaining <= 0) {
          refreshClock();
          return;
        }
        if (remaining + 250 < minDelayMs) {
          minDelayMs = remaining + 250;
        }
      }
    }

    const timer = window.setTimeout(refreshClock, Math.max(250, minDelayMs));
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        refreshClock();
      }
    };

    window.addEventListener('focus', refreshClock);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', refreshClock);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [visibleItems, nowMs]);

  if (visibleItems.length === 0) return null;

  return (
    <div className="space-y-2.5">
      {visibleItems.map((item) => (
        <EmployeeAcknowledgmentCard
          key={item.enrollment.id}
          enrollment={item.enrollment}
          training={item.training}
          enrolledByName={item.enrolledByName}
          employeeId={employee.id}
          companyId={employee.companyId}
          isDark={isDark}
          onConfirmed={(confirmedId) => {
            setPendingItems((prev) => prev.filter((x) => x.enrollment.id !== confirmedId));
          }}
        />
      ))}
    </div>
  );
};

interface ManagerAcknowledgmentTrackerProps {
  trainings: Training[];
  enrollments: TrainingEnrollment[];
  employees: Employee[];
  activeEmployee?: Employee;
  isDark: boolean;
  demoMode?: boolean;
  onAckUpdated?: (enrollmentId: string) => void;
}

export const ManagerAcknowledgmentTracker: React.FC<ManagerAcknowledgmentTrackerProps> = ({
  trainings,
  enrollments,
  employees,
  activeEmployee,
  isDark,
  demoMode = false,
  onAckUpdated,
}) => {
  const [selectedTrainingId, setSelectedTrainingId] = useState<string>('all');
  const [sendingReminderId, setSendingReminderId] = useState<string | null>(null);

  const employeeMap = useMemo(() => {
    const map = new Map<string, Employee>();
    employees.forEach((e) => map.set(e.id, e));
    return map;
  }, [employees]);

  const trainingMap = useMemo(() => {
    const map = new Map<string, Training>();
    trainings.forEach((t) => map.set(t.id, t));
    return map;
  }, [trainings]);

  const trackedEnrollments = useMemo(() => {
    return enrollments
      .filter((e) => {
        if (e.status !== 'confirmado' && e.status !== 'presente') return false;
        if (selectedTrainingId !== 'all' && e.trainingId !== selectedTrainingId) return false;
        return trainingMap.has(e.trainingId);
      })
      .sort((a, b) => Number(a.employeeAcknowledged) - Number(b.employeeAcknowledged));
  }, [enrollments, selectedTrainingId, trainingMap]);

  const acknowledgedCount = trackedEnrollments.filter((e) => e.employeeAcknowledged).length;
  const pendingCount = trackedEnrollments.length - acknowledgedCount;

  const handleResendAlert = async (enrollment: TrainingEnrollment) => {
    const training = trainingMap.get(enrollment.trainingId);
    const targetEmp = employeeMap.get(enrollment.employeeId);
    if (!training || !targetEmp) return;

    setSendingReminderId(enrollment.id);
    try {
      const res = await notifyDirectEnrollment({
        training,
        targetEmployees: [targetEmp],
        actor: activeEmployee || null,
        enrollmentId: enrollment.id,
        resetAcknowledgment: true,
        demoMode,
      });

      if (res.ok) {
        showPolishedToast({
          title: 'Alerta reenviado',
          description: `Push, Chat direto e E-mail enviados para ${targetEmp.name} confirmar ciência.`,
          rimVariant: 'success',
        });
      } else {
        showPolishedToast({
          title: 'Falha ao reenviar alerta',
          description: res.error || 'Não foi possível notificar o colaborador.',
          rimVariant: 'destructive',
        });
      }
    } finally {
      setSendingReminderId(null);
    }
  };

  const handleSimulateEmployeeConfirm = async (enrollment: TrainingEnrollment) => {
    const res = await confirmEnrollmentAcknowledgment({
      enrollmentId: enrollment.id,
      employeeId: enrollment.employeeId,
      companyId: enrollment.companyId,
      demoMode: true,
    });
    if (res.ok) {
      onAckUpdated?.(enrollment.id);
      showPolishedToast({
        title: 'Ciência registrada (Simulação)',
        description: 'Flg_Ciente_Colaborador atualizado para true.',
        rimVariant: 'success',
      });
    }
  };

  return (
    <div
      className={`rounded-2xl border p-5 space-y-4 ${
        isDark
          ? 'bg-[#15161b] border-[#282a33] text-slate-100'
          : 'bg-white border-slate-200 text-slate-800 shadow-2xs'
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="font-extrabold text-base flex items-center gap-2">
            <BellRing className="w-4 h-4 text-[#F59242]" />
            <span>Controle de Ciência — Inscrições do Líder &amp; Obrigatórios</span>
          </h3>
          <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Acompanhe quem já confirmou ciência após Push + Chat direto + E-mail e reenvie lembretes aos pendentes.
          </p>
        </div>

        <select
          value={selectedTrainingId}
          onChange={(e) => setSelectedTrainingId(e.target.value)}
          aria-label="Filtrar turma para controle de ciência"
          className={`px-3 py-2 rounded-xl border text-xs font-semibold outline-none ${
            isDark
              ? 'bg-[#0f1117] border-[#282a33] text-white'
              : 'bg-slate-50 border-slate-200 text-slate-800'
          }`}
        >
          <option value="all">Todas as turmas ({trackedEnrollments.length})</option>
          {trainings.map((t) => (
            <option key={t.id} value={t.id}>
              [{t.program}] {t.title}
            </option>
          ))}
        </select>
      </div>

      {/* Resumo de ciencia */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div
          className={`p-3.5 rounded-xl border ${
            isDark ? 'bg-[#0f1117] border-[#282a33]' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <div className="text-[11px] font-bold uppercase opacity-65">Inscritos Confirmados</div>
          <div className="text-2xl font-black font-mono mt-1">{trackedEnrollments.length}</div>
        </div>
        <div
          className={`p-3.5 rounded-xl border ${
            isDark
              ? 'bg-emerald-950/20 border-emerald-500/30'
              : 'bg-emerald-50 border-emerald-200'
          }`}
        >
          <div className="text-[11px] font-bold uppercase text-emerald-500">Já Confirmaram Ciência</div>
          <div className="text-2xl font-black font-mono mt-1 text-emerald-500">
            {acknowledgedCount}
          </div>
        </div>
        <div
          className={`p-3.5 rounded-xl border ${
            isDark ? 'bg-amber-950/20 border-amber-500/30' : 'bg-amber-50 border-amber-200'
          }`}
        >
          <div className="text-[11px] font-bold uppercase text-amber-500">Ainda Não Viram</div>
          <div className="text-2xl font-black font-mono mt-1 text-amber-500">{pendingCount}</div>
        </div>
      </div>

      {/* Tabela de ciencia */}
      {trackedEnrollments.length === 0 ? (
        <div className="text-center py-8 text-xs opacity-65">
          Nenhuma inscrição confirmada para acompanhamento de ciência no filtro atual.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr
                className={`border-b ${
                  isDark ? 'border-[#282a33] text-slate-400' : 'border-slate-200 text-slate-500'
                }`}
              >
                <th className="py-2.5 pr-3 font-bold">Colaborador</th>
                <th className="py-2.5 pr-3 font-bold">Filial / Cargo</th>
                <th className="py-2.5 pr-3 font-bold">Turma</th>
                <th className="py-2.5 pr-3 font-bold">Ciência</th>
                <th className="py-2.5 text-right font-bold">Ações</th>
              </tr>
            </thead>
            <tbody>
              {trackedEnrollments.map((enr) => {
                const emp = employeeMap.get(enr.employeeId);
                const tr = trainingMap.get(enr.trainingId);
                const empName = emp?.name || enr.employeeName || 'Colaborador';
                const empDept = emp?.department || enr.employeeDepartment || 'Geral';
                const empRole = emp?.role || enr.employeeRole || 'Colaborador';

                return (
                  <tr
                    key={enr.id}
                    className={`border-b ${
                      isDark ? 'border-[#282a33]/60' : 'border-slate-100'
                    }`}
                  >
                    <td className="py-3 pr-3 font-bold">{empName}</td>
                    <td className="py-3 pr-3">
                      <div>{empDept}</div>
                      <div className="text-[11px] opacity-65">{empRole}</div>
                    </td>
                    <td className="py-3 pr-3">
                      <div className="font-semibold">{tr?.title || 'Treinamento'}</div>
                      <div className="text-[11px] opacity-65">
                        {formatDateTimePt(tr?.startAt)}
                      </div>
                    </td>
                    <td className="py-3 pr-3">
                      {enr.employeeAcknowledged ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-500">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Ciente</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-500">
                          <AlertCircle className="w-3.5 h-3.5" />
                          <span>Pendente</span>
                        </span>
                      )}
                    </td>
                    <td className="py-3 text-right">
                      {!enr.employeeAcknowledged ? (
                        <div className="inline-flex items-center gap-1.5 justify-end flex-wrap">
                          <button
                            type="button"
                            onClick={() => handleResendAlert(enr)}
                            disabled={sendingReminderId === enr.id}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#96183C] text-white text-[11px] font-bold hover:brightness-110 cursor-pointer disabled:opacity-50"
                          >
                            <Send className="w-3 h-3" />
                            <span>
                              {sendingReminderId === enr.id ? 'Enviando...' : 'Reenviar Push + Chat'}
                            </span>
                          </button>
                          {demoMode && (
                            <button
                              type="button"
                              onClick={() => handleSimulateEmployeeConfirm(enr)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer ${
                                isDark
                                  ? 'border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10'
                                  : 'border-emerald-300 text-emerald-700 hover:bg-emerald-50'
                              }`}
                            >
                              <Clock className="w-3 h-3" />
                              <span>Simular ciência</span>
                            </button>
                          )}
                        </div>
                      ) : (
                        <span className="text-[11px] opacity-60">Confirmado</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
