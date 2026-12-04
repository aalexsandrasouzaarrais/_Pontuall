import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  Upload,
  UserCheck,
  Video,
  X,
  XCircle,
} from 'lucide-react';
import {
  AttendanceOrigin,
  ManualAttendanceDecisionItem,
  Training,
  TrainingEnrollment,
  TrainingPenalty,
} from '../types/training';
import {
  detectTrainingVideoProvider,
  extractDailyRoomName,
  extractGoogleMeetCode,
} from '../domain/enrollmentRules';
import {
  parseGoogleMeetAttendanceCsv,
  reconcileMeetCsvWithEnrollments,
} from '../domain/meetAttendanceRules';
import { reconcileTrainingAttendance } from '../services/trainingService';

interface AttendanceReconciliationModalProps {
  isOpen: boolean;
  training: Training | null;
  enrollments: TrainingEnrollment[];
  penalties: TrainingPenalty[];
  isDark: boolean;
  onClose: () => void;
  onReconciled: (message: string) => void | Promise<void>;
}

export const AttendanceReconciliationModal: React.FC<AttendanceReconciliationModalProps> = ({
  isOpen,
  training,
  enrollments,
  penalties,
  isDark,
  onClose,
  onReconciled,
}) => {
  const [mode, setMode] = useState<AttendanceOrigin>('meet_csv');
  const [csvContent, setCsvContent] = useState('');
  const [googleAccessToken, setGoogleAccessToken] = useState('');
  const [manualStates, setManualStates] = useState<Record<string, ManualAttendanceDecisionItem>>({});
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const eligibleEnrollments = useMemo(() => {
    if (!training) return [];
    return enrollments.filter(
      (e) =>
        e.trainingId === training.id &&
        (e.status === 'confirmado' || e.status === 'presente' || e.status === 'noshow')
    );
  }, [training, enrollments]);

  useEffect(() => {
    if (!isOpen || !training) return;
    setErrorMsg(null);
    setCsvContent('');
    setGoogleAccessToken('');
    const provider = detectTrainingVideoProvider(training.meetUrl, training.meetRoomCode);
    setMode(
      training.modality === 'meet_ao_vivo'
        ? provider === 'daily'
          ? 'daily_api'
          : 'meet_api'
        : 'manual'
    );

    const initialManual: Record<string, ManualAttendanceDecisionItem> = {};
    for (const enr of eligibleEnrollments) {
      initialManual[enr.id] = {
        enrollmentId: enr.id,
        status: enr.status === 'noshow' ? 'noshow' : 'presente',
        absenceJustification: enr.absenceJustification || '',
      };
    }
    setManualStates(initialManual);
  }, [isOpen, training, eligibleEnrollments]);

  const csvPreview = useMemo(() => {
    if (!training || !csvContent.trim()) return null;
    const rows = parseGoogleMeetAttendanceCsv(csvContent);
    if (rows.length === 0) return { rows: [], items: [] };
    const items = reconcileMeetCsvWithEnrollments({
      training,
      enrollments: eligibleEnrollments,
      csvRows: rows,
    });
    return { rows, items };
  }, [training, csvContent, eligibleEnrollments]);

  if (!isOpen || !training) return null;

  const videoProvider = detectTrainingVideoProvider(training.meetUrl, training.meetRoomCode);
  const dailyRoomName =
    extractDailyRoomName(training.meetUrl) ||
    (videoProvider === 'daily' ? training.meetRoomCode || null : null);
  const meetCode = training.meetRoomCode || extractGoogleMeetCode(training.meetUrl);

  const handleCsvFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 45000) {
      setErrorMsg('O arquivo CSV deve ter no máximo 45KB.');
      return;
    }
    const text = await file.text();
    setCsvContent(text);
    setErrorMsg(null);
  };

  const handleConfirm = async () => {
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const manualItems = Object.values(manualStates);
      const res = await reconcileTrainingAttendance({
        training,
        enrollments,
        penalties,
        mode,
        csvContent: mode === 'meet_csv' ? csvContent : undefined,
        googleAccessToken: mode === 'meet_api' ? googleAccessToken : undefined,
        manualItems: mode === 'manual' ? manualItems : undefined,
      });

      if (!res.ok) {
        setErrorMsg(res.error || 'Não foi possível concluir a apuração de presença.');
        return;
      }

      await onReconciled(
        `Presença apurada (${res.processedCount} participante(s)): ${res.presentCount} presente(s) e ${res.noShowCount} No-Show.`
      );
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  const surface = isDark ? 'bg-[#13141c] border-white/10 text-slate-100' : 'bg-white border-slate-200 text-slate-800';
  const mutedBox = isDark ? 'bg-white/5 border-white/10' : 'bg-slate-50 border-slate-200';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={`w-full max-w-2xl rounded-3xl border shadow-2xl overflow-hidden flex flex-col max-h-[90vh] ${surface}`}>
        <div className="h-1.5 w-full bg-gradient-to-r from-[#96183C] via-[#F89847] to-[#FCEABB]" />

        {/* Header */}
        <div className="px-6 py-4 flex items-center justify-between border-b border-white/10">
          <div>
            <h3 className="text-base sm:text-lg font-extrabold">Apurar Presença Pós-Aula</h3>
            <p className="text-xs opacity-75">
              {training.title} · Presença mínima: <strong>{training.minAttendancePercent}%</strong> (No-Show sem justificativa gera suspensão progressiva)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="px-6 pt-4 flex flex-wrap gap-2">
          {training.modality === 'meet_ao_vivo' && (
            <>
              {videoProvider === 'daily' && (
                <button
                  type="button"
                  onClick={() => {
                    setMode('daily_api');
                    setErrorMsg(null);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer transition-all ${
                    mode === 'daily_api'
                      ? 'bg-gradient-to-r from-[#96183C] to-[#F89847] text-white'
                      : isDark
                      ? 'bg-white/5 text-slate-400 hover:text-white'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  <Video className="w-3.5 h-3.5" />
                  <span>Daily.co Automático</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setMode('meet_api');
                  setErrorMsg(null);
                }}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer transition-all ${
                  mode === 'meet_api'
                    ? 'bg-gradient-to-r from-[#96183C] to-[#F89847] text-white'
                    : isDark
                    ? 'bg-white/5 text-slate-400 hover:text-white'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                <Video className="w-3.5 h-3.5" />
                <span>Google Meet Automático</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('meet_csv');
                  setErrorMsg(null);
                }}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer transition-all ${
                  mode === 'meet_csv'
                    ? 'bg-gradient-to-r from-[#96183C] to-[#F89847] text-white'
                    : isDark
                    ? 'bg-white/5 text-slate-400 hover:text-white'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>CSV do Google Meet</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => {
              setMode('manual');
              setErrorMsg(null);
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer transition-all ${
              mode === 'manual'
                ? 'bg-gradient-to-r from-[#96183C] to-[#F89847] text-white'
                : isDark
                ? 'bg-white/5 text-slate-400 hover:text-white'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            <UserCheck className="w-3.5 h-3.5" />
            <span>Chamada Manual</span>
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-4 flex-1">
          {errorMsg && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 text-rose-300 p-3 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {eligibleEnrollments.length === 0 ? (
            <div className={`rounded-2xl border p-6 text-center text-xs opacity-75 ${mutedBox}`}>
              Não há inscritos confirmados aguardando apuração nesta turma.
            </div>
          ) : mode === 'daily_api' ? (
            <div className={`rounded-2xl border p-4 space-y-3 text-xs ${mutedBox}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold">Sala Daily.co</span>
                <span className="font-mono px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-400 font-bold">
                  {dailyRoomName || 'Não identificada'}
                </span>
              </div>
              <p className="opacity-80 leading-relaxed">
                Consulta automaticamente o tempo real de permanência no Daily.co usando a{' '}
                <code>DAILY_API_KEY</code> configurada no servidor — sem precisar colar nenhum token.
              </p>
              {!dailyRoomName && (
                <p className="text-amber-400 font-semibold">
                  Esta turma ainda não tem uma sala Daily.co vinculada. Gere a sala no card da turma ou selecione outra aba de apuração.
                </p>
              )}
            </div>
          ) : mode === 'meet_csv' ? (
            <div className="space-y-3">
              <div className={`rounded-2xl border p-4 space-y-3 ${mutedBox}`}>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="text-xs">
                    <p className="font-bold">Importar relatório oficial de presença do Google Meet (.csv)</p>
                    <p className="opacity-70">
                      Reconhece colunas em Português e Inglês (Nome, E-mail, Duração) e soma automaticamente reconexões.
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-sky-600 hover:bg-sky-500 text-white cursor-pointer shrink-0">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Selecionar CSV</span>
                    <input type="file" accept=".csv,text/csv" className="hidden" onChange={handleCsvFileUpload} />
                  </label>
                </div>
                <textarea
                  rows={4}
                  value={csvContent}
                  onChange={(e) => setCsvContent(e.target.value)}
                  placeholder="Ou cole aqui o conteúdo do CSV exportado pelo Google Meet (ex.: Nome;Sobrenome;E-mail;Duração)..."
                  className={`w-full rounded-xl border p-3 text-xs font-mono outline-none ${
                    isDark ? 'bg-black/30 border-white/10 text-white' : 'bg-white border-slate-200 text-slate-800'
                  }`}
                />
              </div>

              {csvPreview && (
                <div className={`rounded-2xl border p-4 space-y-2 ${mutedBox}`}>
                  <p className="text-xs font-bold">
                    Pré-visualização da conciliação ({csvPreview.items.length} inscrito(s) avaliado(s)):
                  </p>
                  {csvPreview.rows.length === 0 ? (
                    <p className="text-xs text-amber-400">
                      Cabeçalho não identificado. Verifique se o CSV possui colunas de E-mail/Nome e Duração.
                    </p>
                  ) : (
                    <div className="space-y-1.5 max-h-48 overflow-y-auto">
                      {csvPreview.items.map((item) => (
                        <div
                          key={item.enrollmentId}
                          className={`flex items-center justify-between px-3 py-2 rounded-xl border text-xs ${
                            isDark ? 'bg-white/[0.03] border-white/10' : 'bg-white border-slate-200'
                          }`}
                        >
                          <span className="font-semibold">{item.employeeName || 'Colaborador'}</span>
                          <div className="flex items-center gap-3">
                            <span className="opacity-75">
                              {item.watchedMinutes} min ({item.watchedPercent}%)
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                item.status === 'presente'
                                  ? 'bg-emerald-500/20 text-emerald-400'
                                  : 'bg-rose-500/20 text-rose-400'
                              }`}
                            >
                              {item.status === 'presente' ? 'Presente' : 'No-Show'}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : mode === 'meet_api' ? (
            <div className={`rounded-2xl border p-4 space-y-3 text-xs ${mutedBox}`}>
              <div className="flex items-center justify-between">
                <span className="font-bold">Código da Sala Google Meet</span>
                <span className="font-mono px-2.5 py-1 rounded-lg bg-sky-500/15 text-sky-400 font-bold">
                  {meetCode || 'Não identificado'}
                </span>
              </div>
              <p className="opacity-80 leading-relaxed">
                Consulta automaticamente o tempo real de participação no Google Meet usando a integração OAuth configurada no servidor — clique em{' '}
                <strong>Confirmar Apuração</strong>, sem precisar colar token.
              </p>
              {!meetCode && (
                <p className="text-amber-400 font-semibold">
                  Esta turma ainda não possui código do Google Meet vinculado. Gere a sala no card da turma ou use CSV / Chamada Manual.
                </p>
              )}
              <details className="pt-1">
                <summary className="cursor-pointer font-semibold opacity-75 hover:opacity-100 select-none">
                  Avançado: informar token OAuth manual temporário (opcional)
                </summary>
                <div className="mt-2">
                  <input
                    type="password"
                    value={googleAccessToken}
                    onChange={(e) => setGoogleAccessToken(e.target.value)}
                    placeholder="ya29.... (deixe em branco para usar OAuth automático do servidor)"
                    className={`w-full rounded-xl border px-3 py-2 text-xs outline-none ${
                      isDark ? 'bg-black/30 border-white/10 text-white' : 'bg-white border-slate-200 text-slate-800'
                    }`}
                  />
                </div>
              </details>
            </div>
          ) : (
            <div className="space-y-2">
              {eligibleEnrollments.map((enr) => {
                const state = manualStates[enr.id] || { enrollmentId: enr.id, status: 'presente' };
                return (
                  <div
                    key={enr.id}
                    className={`rounded-2xl border p-3.5 space-y-2 ${mutedBox}`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-extrabold">{enr.employeeName}</p>
                        <p className="text-[11px] opacity-65">
                          {enr.employeeRole || 'Colaborador'} · {enr.employeeEmail}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setManualStates((prev) => ({
                              ...prev,
                              [enr.id]: { ...state, status: 'presente' },
                            }))
                          }
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                            state.status === 'presente'
                              ? 'bg-emerald-600 text-white'
                              : isDark
                              ? 'bg-white/5 text-slate-400'
                              : 'bg-white border border-slate-200 text-slate-600'
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Presente
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setManualStates((prev) => ({
                              ...prev,
                              [enr.id]: { ...state, status: 'noshow' },
                            }))
                          }
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                            state.status === 'noshow'
                              ? 'bg-rose-600 text-white'
                              : isDark
                              ? 'bg-white/5 text-slate-400'
                              : 'bg-white border border-slate-200 text-slate-600'
                          }`}
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          No-Show
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setManualStates((prev) => ({
                              ...prev,
                              [enr.id]: { ...state, status: 'cancelado_antecipado' },
                            }))
                          }
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                            state.status === 'cancelado_antecipado'
                              ? 'bg-amber-600 text-white'
                              : isDark
                              ? 'bg-white/5 text-slate-400'
                              : 'bg-white border border-slate-200 text-slate-600'
                          }`}
                        >
                          Falta Justificada
                        </button>
                      </div>
                    </div>

                    {state.status === 'cancelado_antecipado' && (
                      <input
                        type="text"
                        value={state.absenceJustification || ''}
                        onChange={(e) =>
                          setManualStates((prev) => ({
                            ...prev,
                            [enr.id]: { ...state, absenceJustification: e.target.value },
                          }))
                        }
                        placeholder="Informe o motivo aceito para abonar a ausência sem gerar suspensão..."
                        className={`w-full rounded-xl border px-3 py-1.5 text-xs outline-none ${
                          isDark ? 'bg-black/30 border-white/10 text-white' : 'bg-white border-slate-200 text-slate-800'
                        }`}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-white/10 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ${
              isDark ? 'bg-white/5 text-slate-300' : 'bg-slate-100 text-slate-700'
            }`}
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={
              submitting ||
              eligibleEnrollments.length === 0 ||
              (mode === 'daily_api' && !dailyRoomName) ||
              (mode === 'meet_api' && !meetCode) ||
              (mode === 'meet_csv' && (!csvContent.trim() || (csvPreview?.rows.length || 0) === 0))
            }
            onClick={handleConfirm}
            className="px-5 py-2 rounded-xl text-xs font-bold bg-gradient-to-r from-[#96183C] to-[#F89847] text-white disabled:opacity-50 cursor-pointer shadow-md"
          >
            {submitting ? 'Apurando...' : 'Confirmar Apuração'}
          </button>
        </div>
      </div>
    </div>
  );
};
