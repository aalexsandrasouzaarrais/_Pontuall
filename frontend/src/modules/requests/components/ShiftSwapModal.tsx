import { formatDateBR, getTodayDateString } from '@/shared/utils/dateUtils';
import React, { useState, useMemo, useEffect } from 'react';
import { X, ArrowLeftRight, Calendar, AlertTriangle, Info } from 'lucide-react';
import { Employee, Shift, TimeOffCategory, TimeOffRequest } from '@/types';
import { TIME_OFF_TYPE_LIST, getTimeOffTypeMeta, normalizeIsoDatePart, resolveTimeOffCategory } from '@/shared/utils/timeOffTypes';
import {
  addDaysToIsoDate,
  calculateInclusiveDays,
  findConflictingShiftsInPeriod,
  isValidTimeOffRange,
} from '../domain/timeOffDomain';
import { TimeOffDocumentPicker } from './TimeOffDocumentPicker';

interface ShiftSwapModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentEmployee: Employee;
  employees: Employee[];
  myShifts: Shift[];
  allShifts?: Shift[];
  onSubmitRequest: (request: Partial<TimeOffRequest>) => void;
  onUpdateRequest?: (id: string, updates: Partial<TimeOffRequest>) => void;
  editingRequest?: TimeOffRequest | null;
  isLightTheme?: boolean;
}

export const ShiftSwapModal: React.FC<ShiftSwapModalProps> = ({
  isOpen,
  onClose,
  currentEmployee,
  employees,
  myShifts,
  allShifts = [],
  onSubmitRequest,
  onUpdateRequest,
  editingRequest,
  isLightTheme = false,
}) => {
  const isPj = currentEmployee.contractType === 'PJ';

  const [requestType, setRequestType] = useState<'swap' | 'time_off'>('time_off');
  const [timeOffType, setTimeOffType] = useState<TimeOffCategory>('folga_compensatoria');
  const [selectedShiftId, setSelectedShiftId] = useState('');
  const [targetEmployeeId, setTargetEmployeeId] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [reason, setReason] = useState('');
  const [documentName, setDocumentName] = useState('');
  const [documentType, setDocumentType] = useState('');
  const [documentUrl, setDocumentUrl] = useState('');
  const [dateError, setDateError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setDateError(null);
      if (editingRequest) {
        const start = normalizeIsoDatePart(editingRequest.date);
        const end = normalizeIsoDatePart(editingRequest.endDate) || start;
        setRequestType(isPj ? 'time_off' : editingRequest.type || 'time_off');
        setTimeOffType(resolveTimeOffCategory(editingRequest.timeOffType));
        setSelectedShiftId(editingRequest.shiftId || myShifts[0]?.id || '');
        setTargetEmployeeId(editingRequest.targetEmployeeId || '');
        setTargetDate(start);
        setEndDate(end);
        setReason(editingRequest.reason || '');
        setDocumentName(editingRequest.documentName || '');
        setDocumentType(editingRequest.documentType || '');
        setDocumentUrl(editingRequest.documentUrl || '');
      } else {
        setRequestType('time_off');
        setTimeOffType('folga_compensatoria');
        setSelectedShiftId(myShifts[0]?.id || '');
        setTargetEmployeeId('');
        setTargetDate('');
        setEndDate('');
        setReason('');
        setDocumentName('');
        setDocumentType('');
        setDocumentUrl('');
      }
    }
  }, [isOpen, editingRequest, myShifts, isPj]);

  const handleClose = () => {
    setRequestType('time_off');
    setTimeOffType('folga_compensatoria');
    setSelectedShiftId('');
    setTargetEmployeeId('');
    setTargetDate('');
    setEndDate('');
    setReason('');
    setDocumentName('');
    setDocumentType('');
    setDocumentUrl('');
    setDateError(null);
    onClose();
  };

  const chosenShift = myShifts.find((s) => s.id === selectedShiftId);
  const targetEmp = employees.find((e) => e.id === targetEmployeeId);
  const timeOffMeta = useMemo(() => getTimeOffTypeMeta(timeOffType), [timeOffType]);
  const effectiveEndDate = endDate || targetDate;
  const totalDays = useMemo(
    () => (targetDate ? calculateInclusiveDays(targetDate, effectiveEndDate) : 0),
    [targetDate, effectiveEndDate]
  );

  const conflictingMyShifts = useMemo(() => {
    if (requestType !== 'time_off' || !targetDate || !isValidTimeOffRange(targetDate, effectiveEndDate)) {
      return [];
    }
    return findConflictingShiftsInPeriod(currentEmployee.id, targetDate, effectiveEndDate, myShifts);
  }, [requestType, targetDate, effectiveEndDate, currentEmployee.id, myShifts]);

  const targetConflictingShift = useMemo(() => {
    if (!targetEmployeeId || !chosenShift || requestType !== 'swap') return null;

    const targetShifts = (allShifts || []).filter(
      (s) => s.employeeId === targetEmployeeId && s.date === chosenShift.date
    );

    if (targetShifts.length === 0) return null;

    const overlapping = targetShifts.find((s) => {
      if (!chosenShift.startTime || !chosenShift.endTime || !s.startTime || !s.endTime) {
        return true;
      }
      return s.startTime < chosenShift.endTime && s.endTime > chosenShift.startTime;
    });

    return overlapping || targetShifts[0];
  }, [allShifts, targetEmployeeId, chosenShift, requestType]);

  const getEmployeeShiftOnDate = (empId: string) => {
    if (!chosenShift || !allShifts) return null;
    return allShifts.find((s) => s.employeeId === empId && s.date === chosenShift.date);
  };

  if (!isOpen) return null;

  const handleTimeOffTypeChange = (nextType: TimeOffCategory) => {
    setTimeOffType(nextType);
    const meta = getTimeOffTypeMeta(nextType);
    if (targetDate) {
      setEndDate(addDaysToIsoDate(targetDate, meta.defaultDays));
      setDateError(null);
    }
  };

  const handleStartDateChange = (nextStart: string) => {
    setTargetDate(nextStart);
    setDateError(null);
    if (!nextStart) {
      setEndDate('');
      return;
    }
    if (!endDate) {
      setEndDate(addDaysToIsoDate(nextStart, timeOffMeta.defaultDays));
    } else if (endDate < nextStart) {
      setEndDate(nextStart);
    }
  };

  const handleQuickDuration = (days: number) => {
    const baseStart = targetDate || getTodayDateString();
    if (!targetDate) setTargetDate(baseStart);
    setEndDate(addDaysToIsoDate(baseStart, days));
    setDateError(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) return;

    if (requestType === 'swap') {
      const myDept = (currentEmployee.department || '').trim().toLowerCase();
      const theirDept = (targetEmp?.department || '').trim().toLowerCase();
      if (!targetEmp || !myDept || !theirDept || myDept !== theirDept) {
        return;
      }
    } else {
      if (!targetDate || !isValidTimeOffRange(targetDate, effectiveEndDate)) {
        setDateError('A data de fim deve ser igual ou posterior à data de início.');
        return;
      }
    }

    const timeOffPayload: Partial<TimeOffRequest> =
      requestType === 'time_off'
        ? {
            date: targetDate,
            endDate: effectiveEndDate,
            timeOffType,
            daysCount: Math.max(1, totalDays),
            documentName: documentUrl ? documentName || 'Comprovante.pdf' : '',
            documentType: documentUrl ? documentType || 'application/pdf' : '',
            documentUrl: documentUrl || '',
          }
        : {
            shiftId: selectedShiftId,
            shiftStartTime: chosenShift?.startTime,
            shiftEndTime: chosenShift?.endTime,
            shiftTitle: chosenShift?.title,
            targetEmployeeId,
            targetEmployeeName: targetEmp?.name,
            date: chosenShift?.date || targetDate,
          };

    if (editingRequest && onUpdateRequest) {
      onUpdateRequest(editingRequest.id, {
        type: requestType,
        ...timeOffPayload,
        reason: reason.trim(),
      });
    } else {
      onSubmitRequest({
        employeeId: currentEmployee.id,
        employeeName: currentEmployee.name,
        employeeAvatar: currentEmployee.avatar,
        type: requestType,
        ...timeOffPayload,
        reason: reason.trim(),
        status: 'pending',
        peerStatus: requestType === 'swap' ? 'pending' : undefined,
      });
    }

    handleClose();
  };

  const otherEmployees = employees.filter((e) => {
    if (e.id === currentEmployee.id) return false;
    if (e.isRh || e.isMasterManager) return false;
    if (e.roleType === 'rh' || e.roleType === 'gestor') return false;
    const roleLower = (e.role || '').toLowerCase();
    if (
      roleLower.includes('gestor') ||
      roleLower.includes('gestora') ||
      roleLower.includes('gerente') ||
      roleLower.includes('rh') ||
      roleLower.includes('recursos humanos')
    ) {
      return false;
    }
    const myManagers = currentEmployee.managerIds || [];
    if (myManagers.includes(e.id)) return false;
    if (currentEmployee.companyId && e.companyId && e.companyId !== currentEmployee.companyId) {
      return false;
    }
    const theirManagers = e.managerIds || [];
    if (myManagers.length > 0) {
      const sharesManager = myManagers.some((mId) => theirManagers.includes(mId));
      if (!sharesManager) return false;
    }
    const myDept = (currentEmployee.department || '').trim().toLowerCase();
    const theirDept = (e.department || '').trim().toLowerCase();
    if (!myDept || !theirDept || myDept !== theirDept) {
      return false;
    }
    return true;
  });

  const selectClass = `w-full rounded-xl px-3 py-2.5 text-sm transition-colors appearance-none focus:outline-none border ${
    isLightTheme
      ? 'bg-slate-50 border-slate-200 text-slate-900 focus:bg-white focus:border-[#96183C] focus:ring-1 focus:ring-[#96183C]'
      : 'bg-white/5 border-white/10 text-white focus:border-[#F89847] focus:ring-1 focus:ring-[#F89847]'
  }`;

  const inputClass = `w-full rounded-xl px-3 py-2.5 text-sm transition-colors focus:outline-none border ${
    isLightTheme
      ? 'bg-slate-50 border-slate-200 text-slate-900 focus:bg-white focus:border-[#96183C] focus:ring-1 focus:ring-[#96183C]'
      : 'bg-white/5 border-white/10 text-white focus:border-[#F89847] focus:ring-1 focus:ring-[#F89847]'
  }`;

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 ${
        isLightTheme ? 'bg-slate-900/40 backdrop-blur-xs' : 'bg-black/70 backdrop-blur-md'
      } animate-in fade-in duration-200`}
    >
      <div
        className={`relative rounded-2xl shadow-2xl max-w-lg w-full max-h-[90vh] overflow-hidden flex flex-col transition-colors ${
          isLightTheme ? 'bg-white border border-slate-200 text-slate-800' : 'text-white'
        }`}
        style={
          isLightTheme
            ? {
                background: '#ffffff',
                border: '1px solid #e2e8f0',
                boxShadow: '0 25px 50px -12px rgba(0,0,0,0.15)',
              }
            : {
                background: 'linear-gradient(160deg, #181920 0%, #111217 60%, #0d0e12 100%)',
                border: '1px solid rgba(150, 24, 60, 0.35)',
                boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.8)',
              }
        }
      >
        <div className="h-1.5 w-full bg-gradient-to-r from-[#96183C] via-[#F89847] to-[#FCEABB] shrink-0" />

        {/* Header */}
        <div
          className={`px-5 py-4 flex items-center justify-between border-b shrink-0 ${
            isLightTheme ? 'border-slate-100 bg-slate-50/60' : 'border-white/5 bg-transparent'
          }`}
        >
          <div>
            <h3 className={`font-bold text-base leading-tight ${isLightTheme ? 'text-slate-900' : 'text-white'}`}>
              {editingRequest
                ? 'Editar Solicitação'
                : isPj
                  ? 'Solicitar Folga, Pausa ou Licença'
                  : 'Solicitação de Folga, Licença ou Troca'}
            </h3>
            <p className={`text-[11px] mt-0.5 ${isLightTheme ? 'text-slate-500' : 'text-white/50'}`}>
              {isPj
                ? 'Informe o período e o tipo de pausa ou licença para alinhamento com o gestor'
                : 'Envie seu pedido para aprovação do gestor e RH'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
              isLightTheme
                ? 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'
                : 'text-white/40 hover:text-white hover:bg-white/10'
            }`}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className={`p-5 space-y-4 overflow-y-auto flex-1 ${isLightTheme ? 'text-slate-800' : 'text-white'}`}>
          {!isPj && (
            <div>
              <label
                className={`block text-[10px] font-semibold uppercase tracking-wider mb-2 ${
                  isLightTheme ? 'text-slate-600' : 'text-white/60'
                }`}
              >
                Tipo de Solicitação
              </label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setRequestType('swap')}
                  className={`py-2.5 px-3 rounded-xl border text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer ${
                    requestType === 'swap'
                      ? isLightTheme
                        ? 'bg-[#96183C]/10 text-[#96183C] border-[#96183C]/40 shadow-xs ring-1 ring-[#96183C]/20 font-bold'
                        : 'bg-gradient-to-br from-[#96183C]/20 to-[#F89847]/10 text-[#F89847] border-[#F89847]/40 shadow-inner'
                      : isLightTheme
                        ? 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100 hover:text-slate-900'
                        : 'bg-white/5 text-white/60 border-white/5 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <ArrowLeftRight className="w-4 h-4" /> Troca com Colega
                </button>

                <button
                  type="button"
                  onClick={() => setRequestType('time_off')}
                  className={`py-2.5 px-3 rounded-xl border text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer ${
                    requestType === 'time_off'
                      ? isLightTheme
                        ? 'bg-[#96183C]/10 text-[#96183C] border-[#96183C]/40 shadow-xs ring-1 ring-[#96183C]/20 font-bold'
                        : 'bg-gradient-to-br from-[#96183C]/20 to-[#F89847]/10 text-[#F89847] border-[#F89847]/40 shadow-inner'
                      : isLightTheme
                        ? 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100 hover:text-slate-900'
                        : 'bg-white/5 text-white/60 border-white/5 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Calendar className="w-4 h-4" /> Folga / Afastamento
                </button>
              </div>
            </div>
          )}

          {requestType === 'swap' && !isPj ? (
            <>
              <div>
                <label
                  className={`block text-[10px] font-semibold uppercase tracking-wider mb-2 ${
                    isLightTheme ? 'text-slate-600' : 'text-white/60'
                  }`}
                >
                  Meu Turno a Ser Trocado
                </label>
                <select
                  value={selectedShiftId}
                  onChange={(e) => setSelectedShiftId(e.target.value)}
                  className={selectClass}
                  required
                >
                  <option value="" className={isLightTheme ? 'bg-white text-slate-900' : 'bg-[#1a0010] text-white'}>
                    Selecione um turno da sua escala...
                  </option>
                  {myShifts.map((s) => (
                    <option
                      key={s.id}
                      value={s.id}
                      className={isLightTheme ? 'bg-white text-slate-900' : 'bg-[#1a0010] text-white'}
                    >
                      {formatDateBR(s.date)} — {s.startTime} às {s.endTime} ({s.title || 'Turno Regular'})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  className={`block text-[10px] font-semibold uppercase tracking-wider mb-2 ${
                    isLightTheme ? 'text-slate-600' : 'text-white/60'
                  }`}
                >
                  Colega que assumirá o turno
                </label>
                <select
                  value={targetEmployeeId}
                  onChange={(e) => setTargetEmployeeId(e.target.value)}
                  className={selectClass}
                  required
                >
                  <option value="" className={isLightTheme ? 'bg-white text-slate-900' : 'bg-[#1a0010] text-white'}>
                    {otherEmployees.length === 0
                      ? `Nenhum colega do setor "${currentEmployee.department || 'atual'}" disponível para troca`
                      : 'Selecione o colega...'}
                  </option>
                  {otherEmployees.map((emp) => {
                    const conflict = getEmployeeShiftOnDate(emp.id);
                    return (
                      <option
                        key={emp.id}
                        value={emp.id}
                        className={isLightTheme ? 'bg-white text-slate-900' : 'bg-[#1a0010] text-white'}
                      >
                        {emp.name} — {emp.role} ({emp.department})
                        {conflict ? ` ⚠️ (Já escalado ${conflict.startTime ? `${conflict.startTime}-${conflict.endTime}` : 'nesse dia'})` : ''}
                      </option>
                    );
                  })}
                </select>

                {targetConflictingShift && (
                  <div
                    className={`p-3 rounded-xl border flex items-start gap-2.5 mt-2.5 animate-in fade-in duration-200 ${
                      isLightTheme
                        ? 'bg-amber-50 border-amber-300 text-amber-900 shadow-xs'
                        : 'bg-amber-500/15 border-amber-500/30 text-amber-200 shadow-xs'
                    }`}
                  >
                    <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                    <div className="text-xs leading-relaxed">
                      <p className="font-bold flex items-center gap-1.5">Colega já escalado nesse dia/horário</p>
                      <p className="mt-0.5 opacity-90">
                        Aviso: <strong>{targetEmp?.name}</strong> já possui escala no dia <strong>{chosenShift?.date}</strong>
                        {targetConflictingShift.startTime && targetConflictingShift.endTime && (
                          <span>
                            {' '}
                            das <strong>{targetConflictingShift.startTime} às {targetConflictingShift.endTime}</strong>
                          </span>
                        )}
                        {targetConflictingShift.title && <span> ({targetConflictingShift.title})</span>}.
                      </p>
                    </div>
                  </div>
                )}

                <p
                  className={`text-[11px] mt-2 leading-relaxed flex items-start gap-1.5 ${
                    isLightTheme ? 'text-slate-500' : 'text-slate-400'
                  }`}
                >
                  <span>ℹ️</span>
                  <span>
                    O colega receberá a proposta para confirmar. Assim que ele aceitar, a solicitação irá para homologação do gestor.
                  </span>
                </p>
              </div>
            </>
          ) : (
            <>
              {/* Tipo de Folga / Afastamento */}
              <div>
                <label
                  className={`block text-[10px] font-semibold uppercase tracking-wider mb-1.5 ${
                    isLightTheme ? 'text-slate-600' : 'text-white/60'
                  }`}
                >
                  Categoria da Folga / Licença
                </label>
                <select
                  value={timeOffType}
                  onChange={(e) => handleTimeOffTypeChange(e.target.value as TimeOffCategory)}
                  className={selectClass}
                >
                  {TIME_OFF_TYPE_LIST.map((item) => (
                    <option
                      key={item.id}
                      value={item.id}
                      className={isLightTheme ? 'bg-white text-slate-900' : 'bg-[#1a0010] text-white'}
                    >
                      {item.label}
                    </option>
                  ))}
                </select>
                <p className={`text-[11px] mt-1.5 flex items-start gap-1.5 ${isLightTheme ? 'text-slate-500' : 'text-white/50'}`}>
                  <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#F89847]" />
                  <span>{timeOffMeta.legalHint}</span>
                </p>
              </div>

              {/* Período Início / Fim */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    className={`block text-[10px] font-semibold uppercase tracking-wider mb-1.5 ${
                      isLightTheme ? 'text-slate-600' : 'text-white/60'
                    }`}
                  >
                    Data de Início
                  </label>
                  <input
                    type="date"
                    value={targetDate}
                    onChange={(e) => handleStartDateChange(e.target.value)}
                    className={inputClass}
                    style={{ colorScheme: isLightTheme ? 'light' : 'dark' }}
                    required
                  />
                </div>

                <div>
                  <label
                    className={`block text-[10px] font-semibold uppercase tracking-wider mb-1.5 ${
                      isLightTheme ? 'text-slate-600' : 'text-white/60'
                    }`}
                  >
                    Data de Fim
                  </label>
                  <input
                    type="date"
                    value={effectiveEndDate}
                    min={targetDate || undefined}
                    onChange={(e) => {
                      setEndDate(e.target.value);
                      setDateError(null);
                    }}
                    className={inputClass}
                    style={{ colorScheme: isLightTheme ? 'light' : 'dark' }}
                    required
                  />
                </div>
              </div>

              {/* Atalhos de duração + contador */}
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className={`text-[10px] uppercase font-semibold ${isLightTheme ? 'text-slate-500' : 'text-white/50'}`}>
                    Atalhos:
                  </span>
                  {timeOffMeta.quickDurations.map((days) => (
                    <button
                      key={days}
                      type="button"
                      onClick={() => handleQuickDuration(days)}
                      className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer ${
                        totalDays === days && targetDate
                          ? isLightTheme
                            ? 'bg-[#96183C]/10 border-[#96183C]/40 text-[#96183C]'
                            : 'bg-[#F89847]/20 border-[#F89847]/50 text-[#F89847]'
                          : isLightTheme
                            ? 'bg-slate-100 border-slate-200 text-slate-600 hover:bg-slate-200'
                            : 'bg-white/5 border-white/10 text-white/70 hover:bg-white/10'
                      }`}
                    >
                      {days === 1 ? '1 dia' : `${days} dias`}
                    </button>
                  ))}
                </div>

                {targetDate && totalDays > 0 && (
                  <span
                    className={`text-[11px] font-mono font-bold px-2.5 py-0.5 rounded-full border ${
                      isLightTheme
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                        : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                    }`}
                  >
                    {totalDays} {totalDays === 1 ? 'dia corrido' : 'dias corridos'}
                  </span>
                )}
              </div>

              {dateError && (
                <p className={`text-xs font-medium ${isLightTheme ? 'text-rose-600' : 'text-rose-400'}`}>{dateError}</p>
              )}

              {conflictingMyShifts.length > 0 && (
                <div
                  className={`p-3 rounded-xl border flex items-start gap-2.5 text-xs ${
                    isLightTheme
                      ? 'bg-amber-50 border-amber-200 text-amber-900'
                      : 'bg-amber-500/15 border-amber-500/30 text-amber-200'
                  }`}
                >
                  <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold">
                      Você possui {conflictingMyShifts.length}{' '}
                      {conflictingMyShifts.length === 1 ? 'turno escalado' : 'turnos escalados'} neste período
                    </p>
                    <p className="mt-0.5 opacity-90">
                      Ao aprovar, a gestão será alertada para ajustar ou desescalar sua escala nessas datas.
                    </p>
                  </div>
                </div>
              )}

              {/* Comprovante opcional */}
              <TimeOffDocumentPicker
                documentName={documentName}
                documentUrl={documentUrl}
                recommendsDocument={timeOffMeta.recommendsDocument}
                isLightTheme={isLightTheme}
                onChange={({ documentName: name, documentType: type, documentUrl: url }) => {
                  setDocumentName(name);
                  setDocumentType(type);
                  setDocumentUrl(url);
                }}
              />
            </>
          )}

          {/* Reason */}
          <div>
            <label
              className={`block text-[10px] font-semibold uppercase tracking-wider mb-1.5 ${
                isLightTheme ? 'text-slate-600' : 'text-white/60'
              }`}
            >
              Motivo / Observações
            </label>
            <textarea
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={
                requestType === 'time_off'
                  ? `Ex.: ${timeOffMeta.shortLabel} programada, detalhes ou combinado com a equipe...`
                  : 'Descreva brevemente o motivo para análise...'
              }
              className={`w-full rounded-xl px-3 py-2.5 text-sm transition-colors focus:outline-none border ${
                isLightTheme
                  ? 'bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400 focus:bg-white focus:border-[#96183C] focus:ring-1 focus:ring-[#96183C]'
                  : 'bg-white/5 border-white/10 text-white placeholder-white/30 focus:border-[#F89847] focus:ring-1 focus:ring-[#F89847]'
              }`}
              required
            />
          </div>

          {/* Footer Actions */}
          <div
            className={`pt-4 flex items-center justify-end gap-3 border-t shrink-0 ${
              isLightTheme ? 'border-slate-100' : 'border-white/5'
            }`}
          >
            <button
              type="button"
              onClick={handleClose}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer border ${
                isLightTheme
                  ? 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 border-slate-200'
                  : 'text-white/60 hover:text-white hover:bg-white/5 border-transparent'
              }`}
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#96183C] via-[#F89847] to-[#FCEABB] hover:brightness-110 active:scale-[0.98] text-white text-xs font-bold shadow-lg shadow-[#96183C]/25 transition-all flex items-center gap-2 cursor-pointer"
            >
              {editingRequest ? 'Salvar Alterações' : 'Confirmar Solicitação'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
