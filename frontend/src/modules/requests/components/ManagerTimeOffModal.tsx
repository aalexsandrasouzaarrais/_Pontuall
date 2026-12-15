import { formatDateBR, getTodayDateString } from '@/shared/utils/dateUtils';
import React, { useEffect, useMemo, useState } from 'react';
import { X, Calendar, AlertTriangle, CalendarPlus, ArrowRight } from 'lucide-react';
import { Employee, Shift, TimeOffCategory, TimeOffRequest } from '@/types';
import {
  TIME_OFF_TYPE_LIST,
  getTimeOffTypeMeta,
  normalizeIsoDatePart,
  resolveTimeOffCategory,
} from '@/shared/utils/timeOffTypes';
import {
  addDaysToIsoDate,
  calculateInclusiveDays,
  findConflictingShiftsInPeriod,
  findOverlappingTimeOff,
  formatTimeOffPeriodBR,
  isValidTimeOffRange,
} from '../domain/timeOffDomain';
import { TimeOffDocumentPicker } from './TimeOffDocumentPicker';

interface ManagerTimeOffModalProps {
  isOpen: boolean;
  onClose: () => void;
  employees: Employee[];
  shifts: Shift[];
  requests: TimeOffRequest[];
  editingRequest?: TimeOffRequest | null;
  isDark?: boolean;
  onSaveDirectTimeOff: (payload: Partial<TimeOffRequest>, shiftIdsToRemove: string[]) => void | Promise<void>;
  onUpdateTimeOff: (id: string, updates: Partial<TimeOffRequest>, shiftIdsToRemove: string[]) => void | Promise<void>;
}

export const ManagerTimeOffModal: React.FC<ManagerTimeOffModalProps> = ({
  isOpen,
  onClose,
  employees,
  shifts,
  requests,
  editingRequest,
  isDark = true,
  onSaveDirectTimeOff,
  onUpdateTimeOff,
}) => {
  const isLightTheme = !isDark;
  const activeEmployees = useMemo(
    () => [...(employees || [])].sort((a, b) => a.name.localeCompare(b.name)),
    [employees]
  );

  const [employeeId, setEmployeeId] = useState('');
  const [timeOffType, setTimeOffType] = useState<TimeOffCategory>('folga_compensatoria');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [reason, setReason] = useState('');
  const [managerNotes, setManagerNotes] = useState('');
  const [documentName, setDocumentName] = useState('');
  const [documentType, setDocumentType] = useState('');
  const [documentUrl, setDocumentUrl] = useState('');
  const [removeConflictingShifts, setRemoveConflictingShifts] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setIsSubmitting(false);
    setRemoveConflictingShifts(true);

    if (editingRequest) {
      const s = normalizeIsoDatePart(editingRequest.date) || getTodayDateString();
      const e = normalizeIsoDatePart(editingRequest.endDate) || s;
      setEmployeeId(editingRequest.employeeId || activeEmployees[0]?.id || '');
      setTimeOffType(resolveTimeOffCategory(editingRequest.timeOffType));
      setStartDate(s);
      setEndDate(e);
      setReason(editingRequest.reason || '');
      setManagerNotes(editingRequest.managerNotes || '');
      setDocumentName(editingRequest.documentName || '');
      setDocumentType(editingRequest.documentType || '');
      setDocumentUrl(editingRequest.documentUrl || '');
    } else {
      const today = getTodayDateString();
      setEmployeeId(activeEmployees[0]?.id || '');
      setTimeOffType('ferias');
      setStartDate(today);
      setEndDate(addDaysToIsoDate(today, getTimeOffTypeMeta('ferias').defaultDays));
      setReason('');
      setManagerNotes('Aprovado e lançado pela gestão');
      setDocumentName('');
      setDocumentType('');
      setDocumentUrl('');
    }
  }, [isOpen, editingRequest, activeEmployees]);

  const selectedEmployee = useMemo(
    () => activeEmployees.find((e) => e.id === employeeId),
    [activeEmployees, employeeId]
  );

  const typeMeta = useMemo(() => getTimeOffTypeMeta(timeOffType), [timeOffType]);
  const effectiveEnd = endDate || startDate;
  const totalDays = useMemo(
    () => (startDate ? calculateInclusiveDays(startDate, effectiveEnd) : 0),
    [startDate, effectiveEnd]
  );

  const originalDays = useMemo(() => {
    if (!editingRequest) return 0;
    return editingRequest.daysCount || Math.max(1, calculateInclusiveDays(editingRequest.date, editingRequest.endDate));
  }, [editingRequest]);

  const conflictingShifts = useMemo(() => {
    if (!employeeId || !startDate || !isValidTimeOffRange(startDate, effectiveEnd)) return [];
    return findConflictingShiftsInPeriod(employeeId, startDate, effectiveEnd, shifts);
  }, [employeeId, startDate, effectiveEnd, shifts]);

  const overlappingRequest = useMemo(() => {
    if (!employeeId || !startDate || !isValidTimeOffRange(startDate, effectiveEnd)) return null;
    return findOverlappingTimeOff(
      { id: editingRequest?.id, employeeId, startDate, endDate: effectiveEnd },
      requests
    );
  }, [employeeId, startDate, effectiveEnd, editingRequest?.id, requests]);

  if (!isOpen) return null;

  const handleTypeChange = (nextType: TimeOffCategory) => {
    setTimeOffType(nextType);
    if (!editingRequest && startDate) {
      setEndDate(addDaysToIsoDate(startDate, getTimeOffTypeMeta(nextType).defaultDays));
      setErrorMsg(null);
    }
  };

  const handleExtendDays = (extraDays: number) => {
    const baseEnd = normalizeIsoDatePart(effectiveEnd || startDate) || getTodayDateString();
    const nextEnd = addDaysToIsoDate(baseEnd, extraDays + 1);
    if (nextEnd) {
      setEndDate(nextEnd);
      setErrorMsg(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!employeeId) {
      setErrorMsg('Selecione um colaborador.');
      return;
    }
    if (!startDate || !isValidTimeOffRange(startDate, effectiveEnd)) {
      setErrorMsg('A data final deve ser igual ou posterior à data inicial.');
      return;
    }
    if (!reason.trim()) {
      setErrorMsg('Informe o motivo ou descrição do afastamento.');
      return;
    }

    setIsSubmitting(true);
    try {
      const shiftIdsToRemove = removeConflictingShifts ? conflictingShifts.map((s) => s.id) : [];

      if (editingRequest) {
        await onUpdateTimeOff(
          editingRequest.id,
          {
            date: startDate,
            endDate: effectiveEnd,
            timeOffType,
            daysCount: Math.max(1, totalDays),
            reason: reason.trim(),
            managerNotes: managerNotes.trim() || editingRequest.managerNotes,
            documentName: documentUrl ? documentName || 'Comprovante.pdf' : '',
            documentType: documentUrl ? documentType || 'application/pdf' : '',
            documentUrl: documentUrl || '',
          },
          shiftIdsToRemove
        );
      } else {
        await onSaveDirectTimeOff(
          {
            employeeId,
            employeeName: selectedEmployee?.name || 'Colaborador',
            employeeAvatar: selectedEmployee?.avatar || '',
            type: 'time_off',
            date: startDate,
            endDate: effectiveEnd,
            timeOffType,
            daysCount: Math.max(1, totalDays),
            reason: reason.trim(),
            managerNotes: managerNotes.trim() || 'Lançado e aprovado pelo gestor',
            documentName: documentUrl ? documentName || 'Comprovante.pdf' : undefined,
            documentType: documentUrl ? documentType || 'application/pdf' : undefined,
            documentUrl: documentUrl || undefined,
            status: 'approved',
          },
          shiftIdsToRemove
        );
      }
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  const inputClass = `w-full rounded-xl px-3 py-2.5 text-sm transition-colors focus:outline-none border ${
    isLightTheme
      ? 'bg-slate-50 border-slate-200 text-slate-900 focus:bg-white focus:border-[#96183C] focus:ring-1 focus:ring-[#96183C]'
      : 'bg-[#0e0f12] border-[#282a33] text-white focus:border-[#F59242] focus:ring-1 focus:ring-[#F59242]'
  }`;

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 ${
        isLightTheme ? 'bg-slate-900/40 backdrop-blur-xs' : 'bg-black/75 backdrop-blur-md'
      } animate-in fade-in duration-200`}
      onClick={onClose}
    >
      <div
        className={`relative rounded-2xl shadow-2xl max-w-xl w-full max-h-[92vh] overflow-hidden flex flex-col border ${
          isLightTheme ? 'bg-white border-slate-200 text-slate-800' : 'bg-[#15161b] border-[#282a33] text-white'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="h-1.5 w-full bg-gradient-to-r from-[#640C1E] via-[#9F243C] to-[#F59242] shrink-0" />

        {/* Header */}
        <div
          className={`px-5 py-4 flex items-center justify-between border-b shrink-0 ${
            isLightTheme ? 'border-slate-100 bg-slate-50/70' : 'border-white/10 bg-[#101115]'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#640C1E] to-[#F59242] flex items-center justify-center text-white">
              <CalendarPlus className="w-4 h-4" />
            </div>
            <div>
              <h3 className={`font-bold text-base leading-tight ${isLightTheme ? 'text-slate-900' : 'text-white'}`}>
                {editingRequest ? 'Editar / Estender Período de Folga' : 'Lançar Folga, Férias ou Licença'}
              </h3>
              <p className={`text-[11px] mt-0.5 ${isLightTheme ? 'text-slate-500' : 'text-slate-400'}`}>
                {editingRequest
                  ? 'Ajuste as datas (prorrogação ou alteração) e a categoria do afastamento'
                  : 'Registro direto já homologado para colaboradores CLT, Temporário ou PJ'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
              isLightTheme ? 'text-slate-400 hover:text-slate-700 hover:bg-slate-100' : 'text-slate-400 hover:text-white hover:bg-white/10'
            }`}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto flex-1">
          {/* Colaborador */}
          <div>
            <label className={`block text-[10px] font-semibold uppercase tracking-wider mb-1.5 ${isLightTheme ? 'text-slate-600' : 'text-slate-400'}`}>
              Colaborador (CLT, Temporário ou PJ)
            </label>
            <select
              value={employeeId}
              onChange={(e) => setEmployeeId(e.target.value)}
              disabled={Boolean(editingRequest)}
              className={`${inputClass} ${editingRequest ? 'opacity-70 cursor-not-allowed' : ''}`}
              required
            >
              <option value="">Selecione o colaborador...</option>
              {activeEmployees.map((emp) => (
                <option key={emp.id} value={emp.id} className={isLightTheme ? 'bg-white text-slate-900' : 'bg-[#0e0f12] text-white'}>
                  {emp.name} [{emp.contractType || 'CLT'}] — {emp.department || 'Geral'} ({emp.role || 'Colaborador'})
                </option>
              ))}
            </select>
          </div>

          {/* Categoria */}
          <div>
            <label className={`block text-[10px] font-semibold uppercase tracking-wider mb-1.5 ${isLightTheme ? 'text-slate-600' : 'text-slate-400'}`}>
              Tipo de Folga / Afastamento
            </label>
            <select
              value={timeOffType}
              onChange={(e) => handleTypeChange(e.target.value as TimeOffCategory)}
              className={inputClass}
            >
              {TIME_OFF_TYPE_LIST.map((item) => (
                <option key={item.id} value={item.id} className={isLightTheme ? 'bg-white text-slate-900' : 'bg-[#0e0f12] text-white'}>
                  {item.label} ({item.groupLabel})
                </option>
              ))}
            </select>
            <p className={`text-[11px] mt-1 ${isLightTheme ? 'text-slate-500' : 'text-slate-400'}`}>
              {typeMeta.legalHint}
            </p>
          </div>

          {/* Datas */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={`block text-[10px] font-semibold uppercase tracking-wider mb-1.5 ${isLightTheme ? 'text-slate-600' : 'text-slate-400'}`}>
                Data de Início
              </label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => {
                  const next = e.target.value;
                  setStartDate(next);
                  setErrorMsg(null);
                  if (next && (!endDate || endDate < next)) {
                    setEndDate(next);
                  }
                }}
                className={inputClass}
                style={{ colorScheme: isLightTheme ? 'light' : 'dark' }}
                required
              />
            </div>

            <div>
              <label className={`block text-[10px] font-semibold uppercase tracking-wider mb-1.5 ${isLightTheme ? 'text-slate-600' : 'text-slate-400'}`}>
                Data de Fim
              </label>
              <input
                type="date"
                value={effectiveEnd}
                min={startDate || undefined}
                onChange={(e) => {
                  setEndDate(e.target.value);
                  setErrorMsg(null);
                }}
                className={inputClass}
                style={{ colorScheme: isLightTheme ? 'light' : 'dark' }}
                required
              />
            </div>
          </div>

          {/* Atalhos / Prorrogação + resumo */}
          <div className={`p-3 rounded-xl border space-y-2 ${isLightTheme ? 'bg-slate-50 border-slate-200' : 'bg-[#0e0f12] border-[#282a33]'}`}>
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <Calendar className="w-3.5 h-3.5 text-[#F59242]" />
                <span>{startDate ? formatTimeOffPeriodBR(startDate, effectiveEnd) : 'Selecione o período'}</span>
              </div>

              {editingRequest && totalDays > 0 && originalDays !== totalDays && (
                <span className="inline-flex items-center gap-1 text-[11px] font-mono font-bold text-[#F59242]">
                  {originalDays}d <ArrowRight className="w-3 h-3" /> {totalDays}d
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              <span className={`text-[10px] uppercase font-semibold ${isLightTheme ? 'text-slate-500' : 'text-slate-400'}`}>
                {editingRequest ? 'Aumentar período:' : 'Duração:'}
              </span>
              {editingRequest
                ? [1, 5, 15, 30, 60].map((extra) => (
                    <button
                      key={extra}
                      type="button"
                      onClick={() => handleExtendDays(extra)}
                      className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer ${
                        isLightTheme
                          ? 'bg-white border-slate-200 text-slate-700 hover:border-[#9F243C] hover:text-[#9F243C]'
                          : 'bg-white/5 border-white/10 text-slate-200 hover:border-[#F59242] hover:text-[#F59242]'
                      }`}
                    >
                      +{extra} {extra === 1 ? 'dia' : 'dias'}
                    </button>
                  ))
                : typeMeta.quickDurations.map((days) => (
                    <button
                      key={days}
                      type="button"
                      onClick={() => {
                        const base = startDate || getTodayDateString();
                        if (!startDate) setStartDate(base);
                        setEndDate(addDaysToIsoDate(base, days));
                        setErrorMsg(null);
                      }}
                      className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer ${
                        totalDays === days
                          ? isLightTheme
                            ? 'bg-[#96183C]/10 border-[#96183C]/40 text-[#96183C]'
                            : 'bg-[#F59242]/20 border-[#F59242]/50 text-[#F59242]'
                          : isLightTheme
                            ? 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                            : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      {days === 1 ? '1 dia' : `${days} dias`}
                    </button>
                  ))}
            </div>
          </div>

          {overlappingRequest && (
            <div
              className={`p-3 rounded-xl border text-xs flex items-start gap-2.5 ${
                isLightTheme ? 'bg-sky-50 border-sky-200 text-sky-900' : 'bg-sky-500/10 border-sky-500/30 text-sky-200'
              }`}
            >
              <AlertTriangle className="w-4 h-4 text-sky-500 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Sobreposição com outro pedido do colaborador</p>
                <p className="opacity-90 mt-0.5">
                  Já existe <strong>{getTimeOffTypeMeta(overlappingRequest.timeOffType).label}</strong> (
                  {formatTimeOffPeriodBR(overlappingRequest.date, overlappingRequest.endDate)}) —{' '}
                  {overlappingRequest.status === 'approved' ? 'Aprovado' : 'Pendente'}.
                </p>
              </div>
            </div>
          )}

          {conflictingShifts.length > 0 && (
            <div
              className={`p-3.5 rounded-xl border space-y-2.5 text-xs ${
                isLightTheme ? 'bg-amber-50 border-amber-300 text-amber-900' : 'bg-amber-500/10 border-amber-500/35 text-amber-200'
              }`}
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">
                    {conflictingShifts.length}{' '}
                    {conflictingShifts.length === 1 ? 'turno escalado neste período' : 'turnos escalados neste período'}
                  </p>
                  <ul className="mt-1 space-y-0.5 text-[11px] opacity-90">
                    {conflictingShifts.slice(0, 4).map((s) => (
                      <li key={s.id}>
                        • {formatDateBR(s.date)} ({s.startTime} às {s.endTime}){s.title ? ` — ${s.title}` : ''}
                      </li>
                    ))}
                    {conflictingShifts.length > 4 && (
                      <li className="italic">+ {conflictingShifts.length - 4} outro(s) turno(s) no intervalo</li>
                    )}
                  </ul>
                </div>
              </div>

              <label className="flex items-center gap-2 cursor-pointer font-semibold pt-1 border-t border-amber-500/20">
                <input
                  type="checkbox"
                  checked={removeConflictingShifts}
                  onChange={(e) => setRemoveConflictingShifts(e.target.checked)}
                  className="rounded accent-amber-500 w-4 h-4 cursor-pointer"
                />
                <span>
                  Desescalar automaticamente os {conflictingShifts.length} turno(s) agendados neste período
                </span>
              </label>
            </div>
          )}

          {/* Motivo e Parecer */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={`block text-[10px] font-semibold uppercase tracking-wider mb-1.5 ${isLightTheme ? 'text-slate-600' : 'text-slate-400'}`}>
                Motivo / Justificativa
              </label>
              <textarea
                rows={2}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Ex.: Férias anuais programadas, prorrogação de licença..."
                className={inputClass}
                required
              />
            </div>

            <div>
              <label className={`block text-[10px] font-semibold uppercase tracking-wider mb-1.5 ${isLightTheme ? 'text-slate-600' : 'text-slate-400'}`}>
                Parecer da Gestão (Opcional)
              </label>
              <textarea
                rows={2}
                value={managerNotes}
                onChange={(e) => setManagerNotes(e.target.value)}
                placeholder="Ex.: Homologado conforme alinhamento RH..."
                className={inputClass}
              />
            </div>
          </div>

          <TimeOffDocumentPicker
            documentName={documentName}
            documentUrl={documentUrl}
            recommendsDocument={typeMeta.recommendsDocument}
            isLightTheme={isLightTheme}
            onChange={({ documentName: n, documentType: t, documentUrl: u }) => {
              setDocumentName(n);
              setDocumentType(t);
              setDocumentUrl(u);
            }}
          />

          {errorMsg && (
            <p className={`text-xs font-medium ${isLightTheme ? 'text-rose-600' : 'text-rose-400'}`}>{errorMsg}</p>
          )}

          {/* Footer */}
          <div
            className={`pt-4 flex items-center justify-end gap-2.5 border-t shrink-0 ${
              isLightTheme ? 'border-slate-100' : 'border-white/10'
            }`}
          >
            <button
              type="button"
              onClick={onClose}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer border ${
                isLightTheme
                  ? 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 border-slate-200'
                  : 'text-slate-300 hover:text-white hover:bg-white/5 border-white/10'
              }`}
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-5 py-2 rounded-xl text-xs font-bold text-white shadow-md hover:brightness-110 transition-all cursor-pointer disabled:opacity-60"
              style={{ background: 'linear-gradient(90deg, #640C1E 0%, #9F243C 55%, #F59242 100%)' }}
            >
              {isSubmitting ? 'Salvando...' : editingRequest ? 'Salvar Período' : 'Lançar e Homologar'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
