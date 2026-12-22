import React, { useMemo, useState } from 'react';
import { parseChatFormattedLines } from '@/shared/utils/chatUtils';
import {
  Bell,
  CheckCircle2,
  Clock,
  Lock,
  Mail,
  MessageSquare,
  RefreshCw,
  Send,
  Users,
} from 'lucide-react';
import type { Employee } from '@/types';
import { showPolishedToast } from '@/components/ui/halo-toast';
import type {
  Training,
  TrainingDispatch,
  TrainingDispatchChannel,
  TrainingEnrollment,
} from '../types/training';
import {
  buildTrainingDispatchCopy,
  evaluateDispatchEligibility,
} from '../domain/dispatchRules';
import { dispatchTrainingAnnouncement } from '../services/trainingDispatchService';

interface TrainingDispatchControlsProps {
  training: Training;
  enrollments?: TrainingEnrollment[];
  dispatches?: TrainingDispatch[];
  employees?: Employee[];
  activeEmployee?: Employee;
  isDark: boolean;
  remainingSeatsOverride?: number;
  compact?: boolean;
  demoMode?: boolean;
  onDispatchCreated?: (dispatch: TrainingDispatch) => void;
}

function formatDateTimeShort(iso?: string | null): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

export const TrainingDispatchControls: React.FC<TrainingDispatchControlsProps> = ({
  training,
  enrollments = [],
  dispatches = [],
  employees = [],
  activeEmployee,
  isDark,
  remainingSeatsOverride,
  compact = false,
  demoMode = false,
  onDispatchCreated,
}) => {
  const [selectedChannels, setSelectedChannels] = useState<TrainingDispatchChannel[]>([
    'chat',
    'email',
    'push',
  ]);
  const [targetDepartment, setTargetDepartment] = useState<string>('all');
  const [customNote, setCustomNote] = useState<string>('');
  const [isSending, setIsSending] = useState(false);

  const trainingDispatches = useMemo(
    () =>
      dispatches
        .filter((d) => d.trainingId === training.id)
        .sort((a, b) => new Date(b.sentAt).getTime() - new Date(a.sentAt).getTime()),
    [dispatches, training.id]
  );

  const eligibility = useMemo(
    () =>
      evaluateDispatchEligibility(
        training,
        enrollments,
        new Date(),
        remainingSeatsOverride
      ),
    [training, enrollments, remainingSeatsOverride]
  );

  const previewCopy = useMemo(
    () => buildTrainingDispatchCopy(training, eligibility),
    [training, eligibility]
  );

  const departments = useMemo(() => {
    const set = new Set<string>();
    employees.forEach((e) => {
      if (e.department) set.add(e.department);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [employees]);

  const hasPreviousDispatch = trainingDispatches.length > 0;

  const toggleChannel = (channel: TrainingDispatchChannel) => {
    setSelectedChannels((prev) => {
      if (prev.includes(channel)) {
        return prev.length > 1 ? prev.filter((c) => c !== channel) : prev;
      }
      return [...prev, channel];
    });
  };

  const handleDispatch = async () => {
    if (!eligibility.canDispatch || isSending) return;
    setIsSending(true);
    try {
      const res = await dispatchTrainingAnnouncement({
        training,
        enrollments,
        employees,
        sender: activeEmployee || null,
        channels: selectedChannels,
        targetDepartment,
        customNote: customNote.trim() || undefined,
        remainingSeatsOverride,
        demoMode,
      });

      if (!res.ok) {
        showPolishedToast({
          title: res.locked ? 'Turma Lotada / Encerrada' : 'Falha na divulgação',
          description: res.error || 'Não foi possível divulgar esta turma.',
          rimVariant: 'destructive',
        });
        return;
      }

      if (res.dispatch) {
        onDispatchCreated?.(res.dispatch);
      }

      setCustomNote('');
      const emailMissed =
        selectedChannels.includes('email') && res.emailStats && res.emailStats.sent === 0;
      const emailPartial =
        selectedChannels.includes('email') &&
        res.emailStats &&
        res.emailStats.sent > 0 &&
        res.emailStats.failed > 0;

      showPolishedToast({
        title: emailMissed
          ? 'Divulgado no sistema (E-mail não enviado)'
          : emailPartial
          ? 'Divulgado com falha parcial no e-mail'
          : hasPreviousDispatch
          ? 'Re-envio realizado com sucesso'
          : 'Turma divulgada!',
        description:
          emailMissed || emailPartial
            ? `${res.message || res.emailStats?.reason || previewCopy.seatsSummary}`
            : `${res.message || previewCopy.seatsSummary} (${res.recipientCount} destinatário(s)).`,
        rimVariant: emailMissed || emailPartial ? 'default' : 'success',
      });
    } finally {
      setIsSending(false);
    }
  };

  const occupancyPct =
    eligibility.maxSeats > 0
      ? Math.min(100, Math.round((eligibility.occupiedSeats / eligibility.maxSeats) * 100))
      : 0;

  if (compact) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleDispatch}
          disabled={!eligibility.canResend || isSending}
          title={eligibility.lockReason || previewCopy.seatsSummary}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
            eligibility.canResend
              ? 'bg-gradient-to-r from-[#96183C] to-[#F59242] text-white hover:brightness-110 cursor-pointer shadow-xs'
              : isDark
              ? 'bg-slate-800 text-slate-400 border border-slate-700 cursor-not-allowed'
              : 'bg-slate-100 text-slate-500 border border-slate-200 cursor-not-allowed'
          }`}
        >
          {eligibility.canResend ? (
            hasPreviousDispatch ? (
              <RefreshCw className={`w-3.5 h-3.5 ${isSending ? 'animate-spin' : ''}`} />
            ) : (
              <Send className="w-3.5 h-3.5" />
            )
          ) : (
            <Lock className="w-3.5 h-3.5" />
          )}
          <span>
            {eligibility.canResend
              ? hasPreviousDispatch
                ? `Re-enviar (${eligibility.remainingSeats} vagas)`
                : `Divulgar (${eligibility.remainingSeats} vagas)`
              : 'Turma Lotada / Encerrada'}
          </span>
        </button>
      </div>
    );
  }

  return (
    <div
      className={`rounded-2xl border p-5 space-y-4 transition-colors ${
        isDark
          ? 'bg-[#15161b] border-[#282a33] text-slate-100'
          : 'bg-white border-slate-200 text-slate-800 shadow-2xs'
      }`}
    >
      {/* Header + Badge de Trava */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider bg-[#96183C]/15 text-[#F59242] border border-[#96183C]/30">
              {training.modality === 'meet_ao_vivo' ? 'Google Meet' : 'Presencial'}
            </span>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold flex items-center gap-1 ${
                eligibility.canResend
                  ? isDark
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                    : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : isDark
                  ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                  : 'bg-rose-50 text-rose-700 border border-rose-200'
              }`}
            >
              {eligibility.canResend ? (
                <CheckCircle2 className="w-3 h-3" />
              ) : (
                <Lock className="w-3 h-3" />
              )}
              <span>{eligibility.lockBadgeLabel}</span>
            </span>
          </div>
          <h4 className="font-extrabold text-base mt-1.5">{training.title}</h4>
          <p className={`text-xs mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            {previewCopy.seatsSummary} • Inscrições até {formatDateTimeShort(training.enrollmentEndAt)}
          </p>
        </div>

        <button
          type="button"
          onClick={handleDispatch}
          disabled={!eligibility.canResend || isSending}
          className={`shrink-0 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-extrabold transition-all ${
            eligibility.canResend
              ? 'bg-gradient-to-r from-[#96183C] to-[#F59242] text-white hover:brightness-110 shadow-md cursor-pointer active:scale-95'
              : isDark
              ? 'bg-slate-800/90 text-slate-400 border border-slate-700 cursor-not-allowed'
              : 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
          }`}
        >
          {!eligibility.canResend ? (
            <>
              <Lock className="w-4 h-4" />
              <span>Turma Lotada / Encerrada</span>
            </>
          ) : hasPreviousDispatch ? (
            <>
              <RefreshCw className={`w-4 h-4 ${isSending ? 'animate-spin' : ''}`} />
              <span>
                {isSending
                  ? 'Re-enviando...'
                  : `Re-enviar divulgação (${eligibility.remainingSeats} vagas)`}
              </span>
            </>
          ) : (
            <>
              <Send className="w-4 h-4" />
              <span>{isSending ? 'Divulgando...' : 'Divulgar turma'}</span>
            </>
          )}
        </button>
      </div>

      {/* Barra de ocupacao em tempo real */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs font-semibold">
          <span className="flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 text-[#F59242]" />
            <span>
              {eligibility.occupiedSeats}/{eligibility.maxSeats} vagas ocupadas
            </span>
          </span>
          <span
            className={
              eligibility.remainingSeats === 0
                ? 'text-rose-500 font-bold'
                : 'text-emerald-500 font-bold'
            }
          >
            {eligibility.remainingSeats} restante(s) • sem lista de espera
          </span>
        </div>
        <div
          className={`w-full h-2.5 rounded-full overflow-hidden border ${
            isDark ? 'bg-[#0f1117] border-[#282a33]' : 'bg-slate-100 border-slate-200'
          }`}
        >
          <div
            className={`h-full transition-all duration-300 ${
              eligibility.remainingSeats === 0
                ? 'bg-rose-500'
                : 'bg-gradient-to-r from-[#96183C] to-[#F59242]'
            }`}
            style={{ width: `${occupancyPct}%` }}
          />
        </div>
      </div>

      {eligibility.lockReason && (
        <div
          className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
            isDark
              ? 'bg-rose-950/30 border-rose-500/30 text-rose-200'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          <Lock className="w-4 h-4 shrink-0" />
          <span>{eligibility.lockReason}</span>
        </div>
      )}

      {/* Canais & Segmentacao */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
        <div className="space-y-1.5">
          <label className="text-[11px] font-bold uppercase tracking-wider opacity-70 block">
            Canais simultâneos
          </label>
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: 'chat', label: 'Chat Equipe', icon: <MessageSquare className="w-3.5 h-3.5" /> },
                { id: 'email', label: 'E-mail', icon: <Mail className="w-3.5 h-3.5" /> },
                { id: 'push', label: 'Push / Sino', icon: <Bell className="w-3.5 h-3.5" /> },
              ] as const
            ).map((ch) => {
              const active = selectedChannels.includes(ch.id);
              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => toggleChannel(ch.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                    active
                      ? isDark
                        ? 'bg-[#96183C]/25 border-[#F59242]/60 text-white'
                        : 'bg-rose-50 border-[#96183C] text-[#96183C]'
                      : isDark
                      ? 'bg-[#0f1117] border-[#282a33] text-slate-400'
                      : 'bg-slate-50 border-slate-200 text-slate-500'
                  }`}
                >
                  {ch.icon}
                  <span>{ch.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor={`dispatch-dept-${training.id}`}
            className="text-[11px] font-bold uppercase tracking-wider opacity-70 block"
          >
            Público / Filial
          </label>
          <select
            id={`dispatch-dept-${training.id}`}
            value={targetDepartment}
            onChange={(e) => setTargetDepartment(e.target.value)}
            className={`w-full px-3 py-2 rounded-xl border text-xs font-semibold outline-none ${
              isDark
                ? 'bg-[#0f1117] border-[#282a33] text-white'
                : 'bg-slate-50 border-slate-200 text-slate-800'
            }`}
          >
            <option value="all">Toda a empresa ({employees.length} colaborador(es))</option>
            {departments.map((dept) => (
              <option key={dept} value={dept}>
                Filial / Depto: {dept}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Observacao opcional + Preview */}
      <div className="space-y-2">
        <input
          type="text"
          value={customNote}
          onChange={(e) => setCustomNote(e.target.value)}
          maxLength={240}
          disabled={!eligibility.canResend}
          placeholder="Nota adicional opcional para o card do Chat e E-mail (ex.: últimas vagas para Gerentes de Filiais)..."
          className={`w-full px-3.5 py-2 rounded-xl border text-xs outline-none ${
            isDark
              ? 'bg-[#0f1117] border-[#282a33] text-white placeholder:text-slate-500'
              : 'bg-slate-50 border-slate-200 text-slate-800 placeholder:text-slate-400'
          }`}
        />

        <details
          className={`rounded-xl border p-3 text-xs ${
            isDark ? 'bg-[#0f1117] border-[#282a33]' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <summary className="cursor-pointer font-bold select-none">
            Pré-visualização do card que será enviado no Chat / Push / E-mail
          </summary>
          <div className="mt-2 whitespace-pre-line break-words font-sans text-xs leading-relaxed opacity-90">
            {parseChatFormattedLines(previewCopy.chatCardText).map((segments, lineIdx, allLines) => (
              <React.Fragment key={lineIdx}>
                {segments.length === 0 ? (
                  <span className="block h-2" aria-hidden="true" />
                ) : (
                  segments.map((seg, segIdx) => {
                    if (seg.type === 'bold') {
                      return (
                        <strong key={segIdx} className="font-bold">
                          {seg.value}
                        </strong>
                      );
                    }
                    if (seg.type === 'link') {
                      return (
                        <a
                          key={segIdx}
                          href={seg.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={seg.href}
                          className="underline font-semibold text-[#F59242] hover:opacity-80"
                        >
                          {seg.value}
                        </a>
                      );
                    }
                    return <React.Fragment key={segIdx}>{seg.value}</React.Fragment>;
                  })
                )}
                {lineIdx < allLines.length - 1 && segments.length > 0 && <br />}
              </React.Fragment>
            ))}
          </div>
        </details>
      </div>

      {/* Historico de Disparos */}
      <div className="pt-2 border-t border-slate-200/10 space-y-2">
        <div className="flex items-center justify-between text-xs font-bold">
          <span className="flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-[#F59242]" />
            <span>Histórico de disparos ({trainingDispatches.length})</span>
          </span>
        </div>

        {trainingDispatches.length === 0 ? (
          <p className={`text-xs ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
            Nenhuma divulgação disparada ainda para esta turma.
          </p>
        ) : (
          <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
            {trainingDispatches.map((disp) => (
              <div
                key={disp.id}
                className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs ${
                  isDark
                    ? 'bg-[#0f1117] border-[#282a33] text-slate-300'
                    : 'bg-slate-50 border-slate-200 text-slate-700'
                }`}
              >
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono text-[11px] opacity-75">
                    {formatDateTimeShort(disp.sentAt)}
                  </span>
                  <span className="font-bold">{disp.sentByName || 'Gestão / RH'}</span>
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#96183C]/15 text-[#F59242] font-bold">
                    {disp.channels.join(' + ').toUpperCase()}
                  </span>
                </div>
                <div className="font-mono text-[11px] font-bold">
                  {disp.remainingSeatsAtDispatch} vaga(s) no envio • {disp.recipientCount} dest.
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
