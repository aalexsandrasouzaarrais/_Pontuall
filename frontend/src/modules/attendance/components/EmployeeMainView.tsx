import React, { useState, useEffect, useMemo } from 'react';
import { 
  Clock, 
  MapPin, 
  CheckCircle2, 
  AlertCircle, 
  CalendarDays, 
  Video, 
  TrendingUp, 
  FileCheck, 
  ArrowRight,
  ExternalLink,
  ShieldCheck,
  Building,
  Check,
  ArrowUpRight,
  RotateCcw,
  History,
  FileText,
  X,
  Briefcase,
  Wallet
} from 'lucide-react';
import { Employee, Shift, ManagerReminder, AbsenceJustification, TimeBankMovement, TimeOffRequest } from '@/types';
import { sanitizeSafeUrl } from '@/shared/utils/security';
import { getWeekDates, 
  calculateShiftDurationHours, 
  formatMinutesToHoursString,
  hoursToMinutes,
  calculatePunchDurationMinutes,
  evaluatePunchTolerance,
  isShiftPast24hWithoutPunch, formatDateBR, addDaysLocal, toLocalDateString, normalizeDateToISO } from '@/shared/utils/dateUtils';
import { ReminderDetailModal } from './ReminderDetailModal';
import { isDirectionalForgetfulnessMatch } from '@/shared/utils/attendanceUtils';
import { getCurrentCoordinates, reverseGeocode, validateGeofence, calculateHaversineDistance } from '@/shared/utils/geolocation';
import { findWorkplaceByName, getStoredWorkplaces } from '@/shared/services/workplaceService';
import { getPunchesSupabase } from '@/modules/shifts/services/shiftService';
import {
  resolveEmployeeScheduleSnapshot,
  resolveTodayShiftDisplay,
  resolveTodayWorkplaceMapsUrl,
} from '../domain/todayScheduleDomain';
import {
  buildEffectiveTimeBankLedger,
  classifyTimeBankMovementLabel,
  formatOvertimeDestinationLabel,
  formatSignedMinutes,
} from '../domain/overtimeTimeBankDomain';
import { PjTimesheetTracker } from './PjTimesheetTracker';
import { PjNotepadSection } from './PjNotepadSection';
import { showPolishedToast } from '@/components/ui/halo-toast';

const formatDistance = (meters?: number) => {
  if (meters === undefined || meters === null) return '0 m';
  if (meters >= 1000) return `${(meters / 1000).toFixed(1)} km`;
  return `${Math.round(meters)} m`;
};

interface EmployeeMainViewProps {
  employee: Employee;
  shifts: Shift[];
  reminders: ManagerReminder[];
  onCheckIn: (
    shiftId: string,
    locationData: {
      address: string;
      gpsValidated: boolean;
      latitude?: number;
      longitude?: number;
      accuracy?: number;
      distanceMeters?: number;
      reportedWorkplace?: string;
    },
    punchType?: 'entrada' | 'saida',
    notesOrReason?: string,
    simulatedTime?: string
  ) => void | string | Promise<string | void>;
  onNavigateToCalendar: () => void;
  onNavigateToRequests: () => void;
  onNavigateToJustifications: () => void;
  onNavigateToPjReports?: () => void;
  onShiftClick: (shift: Shift) => void;
  isLightTheme: boolean;
  employees?: Employee[];
  justifications?: AbsenceJustification[];
  requests?: TimeOffRequest[];
  timeBankMovements?: TimeBankMovement[];
  onOpenJustificationModal?: (shiftId?: string, date?: string, type?: 'absence' | 'delay' | 'early_entry' | 'early_leave' | 'overtime' | 'forgetfulness', delayMinutes?: number, reason?: string) => void;
}

export const EmployeeMainView: React.FC<EmployeeMainViewProps> = ({
  employee,
  shifts,
  reminders,
  onCheckIn,
  onNavigateToCalendar,
  onNavigateToRequests,
  onNavigateToJustifications,
  onNavigateToPjReports,
  onShiftClick,
  isLightTheme,
  employees = [],
  justifications = [],
  requests = [],
  timeBankMovements = [],
  onOpenJustificationModal,
}) => {
  const [selectedReminder, setSelectedReminder] = useState<ManagerReminder | null>(null);
  const [currentTime, setCurrentTime] = useState(new Date());
  const [isCapturingGps, setIsCapturingGps] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [temporaryWorkplaceName, setTemporaryWorkplaceName] = useState('');
  const [checkInSuccess, setCheckInSuccess] = useState(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [isTimeBankModalOpen, setIsTimeBankModalOpen] = useState(false);
  const [historyFilter, setHistoryFilter] = useState<'all' | 'presencas' | 'faltas' | 'atrasos' | 'justificados'>('all');
  const [dbPunches, setDbPunches] = useState<any[]>([]);
  const [isLoadingPunches, setIsLoadingPunches] = useState(false);
  const [selectedTodayShiftId, setSelectedTodayShiftId] = useState<string | null>(null);

  const myTimeBankSummary = useMemo(() => {
    if (employee.contractType === 'PJ') return null;
    const empShiftsOnly = (shifts || []).filter(s => s.employeeId === employee.id);
    const ledger = buildEffectiveTimeBankLedger({
      employees: [employee],
      shifts: empShiftsOnly,
      requests,
      justifications,
      persistedMovements: timeBankMovements,
    });
    return ledger.summaries[0] || null;
  }, [employee, shifts, requests, justifications, timeBankMovements]);

  const loadPunches = async () => {
    setIsLoadingPunches(true);
    try {
      const list = await getPunchesSupabase(employee.id);
      setDbPunches(list);
    } catch (err) {
      console.warn('Erro ao buscar batidas de ponto:', err);
    } finally {
      setIsLoadingPunches(false);
    }
  };

  useEffect(() => {
    loadPunches();
  }, [employee.id]);

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Ponto Rápido: Sem bloqueio na batida. Registro em 1 clique com sinalização de status; justificativa posterior em Minhas Ocorrências

  const todayStr = toLocalDateString(currentTime);
  const weekDays = getWeekDates(currentTime);
  const currentWeekDateStrings = weekDays.map(d => d.dateString);

  const scheduleSnapshot = React.useMemo(
    () =>
      resolveEmployeeScheduleSnapshot({
        shifts,
        employeeId: employee.id,
        todayIso: todayStr,
        selectedTodayShiftId,
      }),
    [shifts, employee.id, todayStr, selectedTodayShiftId]
  );

  const {
    publishedShifts: empShifts,
    todayShifts,
    todayShift,
    hasTodayShift,
    nextUpcomingShift,
    punchState,
    statusLabel,
  } = scheduleSnapshot;

  const todayShiftDisplay = resolveTodayShiftDisplay(todayShift);

  const weeklyShifts = empShifts.filter(s =>
    currentWeekDateStrings.includes(normalizeDateToISO(s.date))
  );

  // 1. Atestados homologados: considera tanto os turnos marcados como 'justified' quanto justificativas homologadas da semana
  const weeklyApprovedJustifications = (justifications || []).filter(j => {
    const isApproved = j.status === 'approved' || (j as any).Tpo_Status === 'approved';
    const isThisEmp = !j.employeeId || j.employeeId === employee.id;
    const jDate = (j.date || (j as any).Dta_Ausencia || '').slice(0, 10);
    const isThisWeek = currentWeekDateStrings.includes(jDate);
    return isApproved && isThisEmp && isThisWeek;
  });

  const justifiedShifts = weeklyShifts.filter(s => {
    if (s.attendanceStatus === 'justified') return true;
    return (justifications || []).some(j => {
      const isApproved = j.status === 'approved' || (j as any).Tpo_Status === 'approved';
      const jDate = (j.date || (j as any).Dta_Ausencia || '').slice(0, 10);
      return isApproved && (j.shiftId === s.id || ((!j.employeeId || j.employeeId === employee.id) && jDate === s.date));
    });
  });

  const totalAtestadosCount = Math.max(justifiedShifts.length, weeklyApprovedJustifications.length);

  // 2. Presenças: turnos com presença confirmada ('present' ou 'late') ou com batida de ponto
  const presentShifts = weeklyShifts.filter(s => {
    const isJustified = justifiedShifts.some(js => js.id === s.id);
    if (isJustified) return false;
    return s.attendanceStatus === 'present' || s.attendanceStatus === 'late' || Boolean(s.checkInTime);
  });

  // 3. Faltas da semana: turnos ausentes (>24h sem ponto e sem atestado) OU com status 'absent'
  const absentShifts = weeklyShifts.filter(s => {
    if (s.attendanceStatus === 'absent') return true;
    const isJustified = justifiedShifts.some(js => js.id === s.id);
    if (isJustified) return false;
    const isPresent = presentShifts.some(ps => ps.id === s.id);
    if (isPresent) return false;
    return isShiftPast24hWithoutPunch(s);
  });

  // Histórico e Ocorrências consolidado (Presenças, Faltas >24h, Atrasos e Atestados)
  const occurrences = React.useMemo(() => {
    type OccurrenceItem = {
      id: string;
      date: string;
      dateFormatted: string;
      type: 'presenca' | 'falta' | 'atraso' | 'justificado';
      title: string;
      subtitle: string;
      timeDisplay: string;
      badgeText: string;
      badgeClass: string;
      address?: string;
      shiftId?: string;
      canJustify: boolean;
      justificationReasonDefault?: string;
      isGpsOk?: boolean;
      delayInfo?: {
        kind: 'delay' | 'early_entry' | 'early_leave' | 'overtime' | 'forgetfulness';
        minutes: number;
        isJustified: boolean;
        justificationStatus?: 'approved' | 'pending' | 'rejected' | 'none';
        justificationReason?: string;
      };
      absenceStatus?: 'pending' | 'rejected' | 'none';
    };

    const items: OccurrenceItem[] = [];

    const evaluateDeviationInfo = (
      shift: Shift,
      dateStr: string,
      diffMin: number,
      rawKind: 'delay' | 'early_entry' | 'early_leave' | 'overtime' | 'forgetfulness'
    ): OccurrenceItem['delayInfo'] => {
      const notes = shift.notes || '';
      const notesLower = notes.toLowerCase();

      // Esquecimento é direcional: um esquecimento de SAÍDA não pode contaminar a batida de ENTRADA do mesmo turno (e vice-versa)
      const isEntryPunch = rawKind === 'delay' || rawKind === 'early_entry';
      const mentionsForgetEntry = (t: string) => t.includes('esquecimento de entrada');
      const mentionsForgetExit = (t: string) => t.includes('esquecimento de saída') || t.includes('esquecimento de saida');
      const forgetMatchesDirection = (t: string) =>
        isDirectionalForgetfulnessMatch(t, isEntryPunch ? 'entry' : 'exit');
      const forgetJust = rawKind === 'forgetfulness' ? undefined : (justifications || []).find(j => {
        const jDate = (j.date || (j as any).Dta_Ausencia || '').slice(0, 10);
        const isThisEmp = !j.employeeId || j.employeeId === employee.id;
        if (!isThisEmp || !(j.shiftId === shift.id || jDate === dateStr)) return false;
        const rLower = (j.reason || '').toLowerCase();
        const isForget = rLower.includes('[esquecimento') || (j as any).justificationType === 'forgetfulness';
        return isForget && forgetMatchesDirection(rLower);
      });
      const notesHaveDirectionalForget = isEntryPunch ? mentionsForgetEntry(notesLower) : mentionsForgetExit(notesLower);
      const notesHaveLegacyForget = notesLower.includes('esquecimento') && !mentionsForgetEntry(notesLower) && !mentionsForgetExit(notesLower);
      const kind: 'delay' | 'early_entry' | 'early_leave' | 'overtime' | 'forgetfulness' =
        rawKind === 'forgetfulness' || forgetJust || notesHaveDirectionalForget || notesHaveLegacyForget
          ? 'forgetfulness'
          : rawKind;
      const forgetDirLabel = isEntryPunch ? 'esquecimento de entrada' : 'esquecimento de saída';
      const tagRegex = kind === 'early_entry'
        ? /\[Entrada Antecipada \d+m:\s*([^\]]+)\]/i
        : kind === 'early_leave'
          ? /\[Sa[íi]da Antecipada \d+m:\s*([^\]]+)\]/i
          : kind === 'overtime'
            ? /\[HE \+\d+m:\s*([^\]]+)\]/i
            : kind === 'forgetfulness'
              ? (isEntryPunch
                  ? /\[Esquecimento de Entrada[^:]*:\s*([^\]]+)\]/i
                  : /\[Esquecimento de Sa[íi]da[^:]*:\s*([^\]]+)\]/i)
              : /\[Atraso \d+m:\s*([^\]]+)\]/i;
      const matchNote = notes.match(tagRegex) || (kind === 'forgetfulness' && notesHaveLegacyForget ? notes.match(/\[Esquecimento[^:]*:\s*([^\]]+)\]/i) : null);
      const rawNoteReason = matchNote ? matchNote[1].trim() : '';
      const lowerNote = rawNoteReason.toLowerCase();
      const hasSubmittedNoteReason = Boolean(
        rawNoteReason &&
        !lowerNote.includes('sem justificativa') &&
        !lowerNote.includes('aguardando justificativa')
      );

      const matchingJust = kind === 'forgetfulness' && forgetJust ? forgetJust : (justifications || []).find(j => {
        const jDate = (j.date || (j as any).Dta_Ausencia || '').slice(0, 10);
        const isThisEmp = !j.employeeId || j.employeeId === employee.id;
        if (!isThisEmp || !(j.shiftId === shift.id || jDate === dateStr)) return false;

        const rLower = (j.reason || '').toLowerCase();
        const jType = (j as any).justificationType;
        if (kind === 'early_entry') return rLower.includes('entrada antecipada') || jType === 'early_entry';
        if (kind === 'early_leave') return rLower.includes('saída antecipada') || rLower.includes('saida antecipada') || jType === 'early_leave';
        if (kind === 'overtime') return rLower.includes('hora extra') || jType === 'overtime';
        if (kind === 'forgetfulness') return (rLower.includes('[esquecimento') || jType === 'forgetfulness') && forgetMatchesDirection(rLower);
        if (rLower.includes('[esquecimento') || jType === 'forgetfulness') return false;
        return rLower.includes('atraso') || jType === 'delay';
      });

      const justStatus = matchingJust?.status || (matchingJust as any)?.Tpo_Status;

      const isManagerAbonado =
        justStatus === 'approved' ||
        (kind === 'delay' && (notes.includes('[ABONO GESTOR: Atraso') || shift.attendanceStatus === 'justified')) ||
        (kind === 'early_entry' && notes.includes('[ABONO GESTOR: Entrada Antecipada')) ||
        (kind === 'early_leave' && notes.includes('[ABONO GESTOR: Saída Antecipada')) ||
        (kind === 'overtime' && (notes.includes('[HOMOLOGADO GESTOR: Hora Extra') || notes.includes('[ABONO GESTOR: HE') || notes.includes('Hora Extra Aprovada'))) ||
        (kind === 'forgetfulness' && (notesLower.includes(`${forgetDirLabel} homologado`) || (notesHaveLegacyForget && notes.includes('Esquecimento Homologado'))));

      const isManagerRejected =
        justStatus === 'rejected' ||
        (kind === 'delay' && notes.includes('Débito de Atraso Confirmado')) ||
        (kind === 'early_entry' && notes.includes('Entrada Antecipada Não Homologada')) ||
        (kind === 'early_leave' && notes.includes('Saída Antecipada Não Abonada')) ||
        (kind === 'overtime' && (notes.includes('[AJUSTE GESTOR: Ajustado') || notes.includes('Hora Extra Não Homologada'))) ||
        (kind === 'forgetfulness' && (notesLower.includes(`${forgetDirLabel} não aceito`) || (notesHaveLegacyForget && notes.includes('Esquecimento Não Aceito'))));

      const pendingNoteTag = kind === 'early_entry'
        ? '[Justificativa Entrada Antecipada:'
        : kind === 'early_leave'
          ? '[Justificativa Saída Antecipada:'
          : kind === 'overtime'
            ? '[Justificativa Hora Extra:'
            : kind === 'forgetfulness'
              ? (notesHaveLegacyForget ? '[Justificativa Esquecimento:' : `[Justificativa Esquecimento: [${isEntryPunch ? 'Esquecimento de Entrada' : 'Esquecimento de Saída'}`)
              : '[Justificativa Atraso:';

      const isPendingApproval =
        !isManagerAbonado &&
        !isManagerRejected &&
        (
          justStatus === 'pending' ||
          notes.includes(pendingNoteTag) ||
          hasSubmittedNoteReason
        );

      const justificationStatus: 'approved' | 'pending' | 'rejected' | 'none' = isManagerAbonado
        ? 'approved'
        : isManagerRejected
          ? 'rejected'
          : isPendingApproval
            ? 'pending'
            : 'none';

      const effectiveKind = kind;

      return {
        kind: effectiveKind,
        minutes: diffMin,
        isJustified: isManagerAbonado,
        justificationStatus,
        justificationReason: matchingJust?.reason || (hasSubmittedNoteReason ? rawNoteReason : undefined),
      };
    };

    // Mapeamento auxiliar dos turnos por data e por id
    const shiftByDate = new Map<string, Shift>();
    empShifts.forEach(s => {
      shiftByDate.set(normalizeDateToISO(s.date), s);
    });

    // A) Batidas reais do banco de dados (dbPunches)
    if (dbPunches && dbPunches.length > 0) {
      dbPunches.forEach((punch: any, idx: number) => {
        const dt = punch.Dta_Hora_Registro ? new Date(punch.Dta_Hora_Registro) : new Date();
        const dateStr = !isNaN(dt.getTime()) ? toLocalDateString(dt) : todayStr;
        const dateFormatted = !isNaN(dt.getTime()) ? dt.toLocaleDateString('pt-BR') : todayStr;
        const timeFormatted = !isNaN(dt.getTime()) ? dt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '--:--';
        const isEntrada = punch.Tpo_Registro?.toLowerCase() === 'entrada';
        const isValid = punch.Flg_Gps_Validado !== false;

        // Verifica desvios de horário em relação ao turno (entrada atrasada/antecipada ou saída antecipada)
        const matchingShift = punch.Idf_Turno 
          ? empShifts.find(s => s.id === punch.Idf_Turno) 
          : shiftByDate.get(dateStr);

        let delayInfo: OccurrenceItem['delayInfo'] = undefined;
        let isDeviation = false;

        if (isEntrada && matchingShift?.startTime) {
          const tol = evaluatePunchTolerance(matchingShift.startTime, timeFormatted, 'entrada', 10);
          if (tol.isLate) {
            isDeviation = true;
            delayInfo = evaluateDeviationInfo(matchingShift, dateStr, tol.diffMinutes, 'delay');
          } else if (tol.isEarly) {
            isDeviation = true;
            delayInfo = evaluateDeviationInfo(matchingShift, dateStr, tol.diffMinutes, 'early_entry');
          }
        } else if (!isEntrada && matchingShift?.endTime) {
          const tol = evaluatePunchTolerance(matchingShift.endTime, timeFormatted, 'saida', 10);
          if (tol.isEarlyLeave) {
            isDeviation = true;
            delayInfo = evaluateDeviationInfo(matchingShift, dateStr, tol.diffMinutes, 'early_leave');
          } else if (tol.isOvertime) {
            isDeviation = true;
            delayInfo = evaluateDeviationInfo(matchingShift, dateStr, tol.diffMinutes, 'overtime');
          }
        }

        // Subtítulo descritivo
        let subtitle = punch.Des_Endereco || 'Localização Registrada';
        if (delayInfo) {
          const kindLabel = delayInfo.kind === 'early_entry'
            ? 'Entrada antecipada'
            : delayInfo.kind === 'early_leave'
              ? 'Saída antecipada'
              : delayInfo.kind === 'overtime'
                ? 'Hora extra'
                : delayInfo.kind === 'forgetfulness'
                  ? 'Esquecimento de ponto'
                  : 'Atraso';
          const refTime = (delayInfo.kind === 'early_leave' || delayInfo.kind === 'overtime')
            ? (matchingShift?.endTime || '17:00')
            : (matchingShift?.startTime || '08:00');
          if (delayInfo.justificationStatus === 'approved') {
            subtitle = `${subtitle} • ${kindLabel} homologada pelo gestor${delayInfo.justificationReason ? `: "${delayInfo.justificationReason}"` : ''}`;
          } else if (delayInfo.justificationStatus === 'pending') {
            subtitle = `${subtitle} • Justificativa em análise pelo gestor${delayInfo.justificationReason ? `: "${delayInfo.justificationReason}"` : ''}`;
          } else if (delayInfo.justificationStatus === 'rejected') {
            subtitle = `${subtitle} • Justificativa não homologada`;
          } else {
            subtitle = `${subtitle} • Horário previsto: ${refTime}`;
          }
        }

        const defaultReason = delayInfo?.kind === 'early_entry'
          ? `Justificativa de entrada antecipada (${delayInfo.minutes} min antes) no dia ${dateFormatted}`
          : delayInfo?.kind === 'early_leave'
            ? `Justificativa de saída antecipada (${delayInfo.minutes} min antes) no dia ${dateFormatted}`
            : delayInfo?.kind === 'overtime'
              ? `Justificativa de hora extra (+${delayInfo.minutes} min) no dia ${dateFormatted}`
              : delayInfo?.kind === 'forgetfulness'
                ? `Justificativa de esquecimento de ponto no dia ${dateFormatted}`
                : `Justificativa de atraso de ${delayInfo?.minutes || ''} minutos no dia ${dateFormatted}`;

        items.push({
          id: punch.Idf_Registro_Ponto ? `punch-${punch.Idf_Registro_Ponto}` : `punch-${idx}`,
          date: dateStr,
          dateFormatted,
          type: isDeviation ? 'atraso' : 'presenca',
          title: isEntrada ? `Entrada: ${timeFormatted}` : `Saída: ${timeFormatted}`,
          subtitle,
          timeDisplay: timeFormatted,
          badgeText: isValid ? 'GPS OK' : 'Fora do Raio',
          badgeClass: isValid 
            ? (isLightTheme ? 'bg-slate-100 text-slate-700 border-slate-200' : 'bg-white/10 text-slate-300 border-white/10')
            : (isLightTheme ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-amber-500/10 text-amber-300 border-amber-500/20'),
          address: punch.Des_Endereco,
          shiftId: matchingShift?.id,
          canJustify: Boolean(isDeviation && delayInfo && delayInfo.justificationStatus === 'none'),
          justificationReasonDefault: defaultReason,
          isGpsOk: isValid,
          delayInfo
        });
      });
    }

    // B) Turnos do colaborador (empShifts) para detectar Faltas (>24h sem ponto), ou se não há dbPunches
    empShifts.forEach(shift => {
      const matchingJust = (justifications || []).find(j => {
        const jDate = (j.date || (j as any).Dta_Ausencia || '').slice(0, 10);
        const isThisEmp = !j.employeeId || j.employeeId === employee.id;
        return isThisEmp && (j.shiftId === shift.id || jDate === shift.date);
      });
      const justStatus = matchingJust?.status || (matchingJust as any)?.Tpo_Status;

      const isJustified = justStatus === 'approved' || shift.attendanceStatus === 'justified';
      const isAbsencePending = !isJustified && justStatus === 'pending';
      const isAbsenceRejected = !isJustified && justStatus === 'rejected';

      const hasPunchIn = Boolean(shift.checkInTime);
      const isPast24h = isShiftPast24hWithoutPunch(shift);
      const dateParts = shift.date.split('-');
      const dateFormatted = dateParts.length === 3 ? `${dateParts[2]}/${dateParts[1]}/${dateParts[0]}` : shift.date;

      // 1. Falta (>24h sem ponto e sem atestado homologado) OU status 'absent'
      if (!isJustified && !hasPunchIn && (isPast24h || shift.attendanceStatus === 'absent')) {
        items.push({
          id: `falta-${shift.id}`,
          date: shift.date,
          dateFormatted,
          type: 'falta',
          title: `Falta não registrada (${shift.startTime} – ${shift.endTime})`,
          subtitle: isAbsencePending
            ? 'Atestado/justificativa enviado(a) — aguardando análise do gestor'
            : isAbsenceRejected
              ? 'Justificativa não homologada pelo gestor'
              : `Turno agendado em ${shift.workplace || 'Posto Presencial'} sem batida após 24h`,
          timeDisplay: `${shift.startTime} – ${shift.endTime}`,
          badgeText: isAbsencePending ? 'Em análise' : isAbsenceRejected ? 'Não abonada' : 'Ausente',
          badgeClass: isLightTheme ? 'bg-rose-50 text-[#96183c] border-rose-200 font-semibold' : 'bg-rose-500/15 text-rose-300 border-rose-500/30 font-semibold',
          shiftId: shift.id,
          canJustify: !isAbsencePending,
          absenceStatus: isAbsencePending ? 'pending' : isAbsenceRejected ? 'rejected' : 'none',
          justificationReasonDefault: `Justificativa de ausência no turno do dia ${dateFormatted} (${shift.startTime} - ${shift.endTime})`,
        });
      }

      // 2. Justificado / Atestado (apenas quando homologado e sem punch no turno)
      if (isJustified && !hasPunchIn) {
        items.push({
          id: `justificado-${shift.id}`,
          date: shift.date,
          dateFormatted,
          type: 'justificado',
          title: `Ausência abonada (${shift.startTime} – ${shift.endTime})`,
          subtitle: `Atestado ou justificativa homologada pelo gestor para ${shift.workplace || 'Posto'}`,
          timeDisplay: `${shift.startTime} – ${shift.endTime}`,
          badgeText: 'Justificado',
          badgeClass: isLightTheme ? 'bg-slate-100 text-slate-700 border-slate-200 font-semibold' : 'bg-white/10 text-slate-300 border-white/15 font-semibold',
          shiftId: shift.id,
          canJustify: false
        });
      }

      // 3. Fallback se dbPunches estiver vazio mas houver turnos com checkInTime / checkOutTime
      if ((!dbPunches || dbPunches.length === 0) && hasPunchIn && !items.some(it => it.shiftId === shift.id)) {
        const isGpsOk = shift.checkInLocation?.gpsValidated !== false;
        let isEntryDeviation = false;
        let entryDelayInfo: OccurrenceItem['delayInfo'] = undefined;

        if (shift.startTime && shift.checkInTime) {
          const tol = evaluatePunchTolerance(shift.startTime, shift.checkInTime, 'entrada', 10);
          if (tol.isLate) {
            isEntryDeviation = true;
            entryDelayInfo = evaluateDeviationInfo(shift, shift.date, tol.diffMinutes, 'delay');
          } else if (tol.isEarly) {
            isEntryDeviation = true;
            entryDelayInfo = evaluateDeviationInfo(shift, shift.date, tol.diffMinutes, 'early_entry');
          }
        }

        let entrySubtitle = shift.checkInLocation?.address || shift.workplace || 'Posto Presencial';
        if (entryDelayInfo) {
          const label = entryDelayInfo.kind === 'early_entry' ? 'Entrada antecipada' : 'Atraso';
          if (entryDelayInfo.justificationStatus === 'approved') {
            entrySubtitle = `${entrySubtitle} • ${label} abonado pelo gestor`;
          } else if (entryDelayInfo.justificationStatus === 'pending') {
            entrySubtitle = `${entrySubtitle} • Justificativa em análise pelo gestor`;
          } else if (entryDelayInfo.justificationStatus === 'rejected') {
            entrySubtitle = `${entrySubtitle} • Justificativa não homologada`;
          }
        }

        items.push({
          id: `shift-punch-${shift.id}`,
          date: shift.date,
          dateFormatted,
          type: isEntryDeviation ? 'atraso' : 'presenca',
          title: `Entrada: ${shift.checkInTime}`,
          subtitle: entrySubtitle,
          timeDisplay: shift.checkInTime!,
          badgeText: isGpsOk ? 'GPS OK' : 'Fora do Raio',
          badgeClass: isGpsOk
            ? (isLightTheme ? 'bg-slate-100 text-slate-700 border-slate-200' : 'bg-white/10 text-slate-300 border-white/10')
            : (isLightTheme ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-amber-500/10 text-amber-300 border-amber-500/20'),
          shiftId: shift.id,
          canJustify: Boolean(isEntryDeviation && entryDelayInfo && entryDelayInfo.justificationStatus === 'none'),
          justificationReasonDefault: entryDelayInfo?.kind === 'early_entry'
            ? `Justificativa de entrada antecipada (${entryDelayInfo.minutes} min antes) no dia ${dateFormatted}`
            : `Justificativa de atraso de ${entryDelayInfo?.minutes || ''} minutos no dia ${dateFormatted}`,
          isGpsOk,
          delayInfo: entryDelayInfo
        });

        if (shift.checkOutTime) {
          const isOutGpsOk = shift.checkOutLocation?.gpsValidated !== false;
          let isExitDeviation = false;
          let exitDelayInfo: OccurrenceItem['delayInfo'] = undefined;

          if (shift.endTime) {
            const tol = evaluatePunchTolerance(shift.endTime, shift.checkOutTime, 'saida', 10);
            if (tol.isEarlyLeave) {
              isExitDeviation = true;
              exitDelayInfo = evaluateDeviationInfo(shift, shift.date, tol.diffMinutes, 'early_leave');
            } else if (tol.isOvertime) {
              isExitDeviation = true;
              exitDelayInfo = evaluateDeviationInfo(shift, shift.date, tol.diffMinutes, 'overtime');
            }
          }

          let exitSubtitle = shift.checkOutLocation?.address || shift.workplace || 'Posto Presencial';
          if (exitDelayInfo) {
            const kindLabel = exitDelayInfo.kind === 'overtime'
              ? 'Hora extra'
              : exitDelayInfo.kind === 'forgetfulness'
                ? 'Esquecimento de ponto'
                : 'Saída antecipada';
            if (exitDelayInfo.justificationStatus === 'approved') {
              exitSubtitle = `${exitSubtitle} • ${kindLabel} homologada pelo gestor`;
            } else if (exitDelayInfo.justificationStatus === 'pending') {
              exitSubtitle = `${exitSubtitle} • Justificativa em análise pelo gestor`;
            } else if (exitDelayInfo.justificationStatus === 'rejected') {
              exitSubtitle = `${exitSubtitle} • Justificativa não homologada`;
            } else {
              exitSubtitle = `${exitSubtitle} • Horário previsto: ${shift.endTime}`;
            }
          }

          items.push({
            id: `shift-punch-out-${shift.id}`,
            date: shift.date,
            dateFormatted,
            type: isExitDeviation ? 'atraso' : 'presenca',
            title: `Saída: ${shift.checkOutTime}`,
            subtitle: exitSubtitle,
            timeDisplay: shift.checkOutTime,
            badgeText: isOutGpsOk ? 'GPS OK' : 'Fora do Raio',
            badgeClass: isOutGpsOk
              ? (isLightTheme ? 'bg-slate-100 text-slate-700 border-slate-200' : 'bg-white/10 text-slate-300 border-white/10')
              : (isLightTheme ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-amber-500/10 text-amber-300 border-amber-500/20'),
            shiftId: shift.id,
            canJustify: Boolean(isExitDeviation && exitDelayInfo && exitDelayInfo.justificationStatus === 'none'),
            justificationReasonDefault: exitDelayInfo?.kind === 'overtime'
              ? `Justificativa de hora extra (+${exitDelayInfo.minutes} min) no dia ${dateFormatted}`
              : `Justificativa de saída antecipada (${exitDelayInfo?.minutes || ''} min antes) no dia ${dateFormatted}`,
            isGpsOk: isOutGpsOk,
            delayInfo: exitDelayInfo
          });
        }
      }
    });

    // Ordenar itens por data decrescente
    return items.sort((a, b) => b.date.localeCompare(a.date));
  }, [dbPunches, empShifts, justifications, employee.id, isLightTheme, todayStr]);

  const presencasCount = occurrences.filter(o => o.type === 'presenca' || o.type === 'atraso').length;
  const faltasCount = occurrences.filter(o => o.type === 'falta').length;
  const pendingUnjustifiedAbsencesCount = occurrences.filter(o => o.type === 'falta' && o.canJustify).length;
  const atrasosCount = occurrences.filter(o => Boolean(o.delayInfo)).length;
  const justificadosCount = occurrences.filter(o => o.type === 'justificado' || o.delayInfo?.justificationStatus === 'approved').length;

  const filteredOccurrences = React.useMemo(() => {
    if (historyFilter === 'all') return occurrences;
    if (historyFilter === 'presencas') return occurrences.filter(o => o.type === 'presenca' || o.type === 'atraso');
    if (historyFilter === 'faltas') return occurrences.filter(o => o.type === 'falta');
    if (historyFilter === 'atrasos') return occurrences.filter(o => Boolean(o.delayInfo));
    if (historyFilter === 'justificados') return occurrences.filter(o => o.type === 'justificado' || o.delayInfo?.justificationStatus === 'approved');
    return occurrences;
  }, [occurrences, historyFilter]);

  // 4. Carga Horária: minutos reais das batidas + abono integral de atestados homologados
  let totalWorkedMinutes = weeklyShifts.reduce((acc, s) => {
    // Atestado médico homologado abona a jornada prevista integral
    const isJustified = justifiedShifts.some(js => js.id === s.id);
    if (isJustified) {
      const scheduledHours = calculateShiftDurationHours(s.startTime, s.endTime, s.breakMinutes);
      return acc + hoursToMinutes(scheduledHours);
    }

    // Se possui entrada e saída: calcula duração real das batidas
    if (s.checkInTime && s.checkOutTime) {
      return acc + calculatePunchDurationMinutes(s.checkInTime, s.checkOutTime, s.breakMinutes);
    }

    // Se possui apenas entrada hoje (turno em andamento): calcula tempo decorrido até agora
    if (s.checkInTime && !s.checkOutTime && normalizeDateToISO(s.date) === todayStr) {
      const [inH, inM] = s.checkInTime.split(':').map(Number);
      const inMinutes = inH * 60 + inM;
      const currentMin = currentTime.getHours() * 60 + currentTime.getMinutes();
      const elapsed = Math.max(0, currentMin - inMinutes);
      return acc + elapsed;
    }

    // Fallback: se status for presente mas sem horas registradas
    if (s.attendanceStatus === 'present' || s.attendanceStatus === 'late') {
      const scheduledHours = calculateShiftDurationHours(s.startTime, s.endTime, s.breakMinutes);
      return acc + hoursToMinutes(scheduledHours);
    }

    return acc;
  }, 0);

  // Se houver atestado homologado sem turno cadastrado na escala, abona jornada padrão (ex: 8h)
  const unlinkedAtestados = Math.max(0, totalAtestadosCount - justifiedShifts.length);
  if (unlinkedAtestados > 0) {
    const dailyGoalMinutes = hoursToMinutes((employee.standardHoursPerWeek || 40) / 5);
    totalWorkedMinutes += unlinkedAtestados * dailyGoalMinutes;
  }

  const goalMinutes = hoursToMinutes(employee.standardHoursPerWeek || 40);
  const progressPercent = Math.min(
    100,
    Math.round((totalWorkedMinutes / (goalMinutes || 1)) * 100)
  );

  const hasMetGoal = totalWorkedMinutes >= goalMinutes;
  const remainingMinutes = Math.max(0, goalMinutes - totalWorkedMinutes);

  // Assiduidade real calculada com base nos turnos avaliados
  const totalEvaluatedShifts = presentShifts.length + absentShifts.length + totalAtestadosCount;
  const assiduidadePercent = totalEvaluatedShifts > 0
    ? Math.round(((presentShifts.length + totalAtestadosCount) / totalEvaluatedShifts) * 100)
    : 100;



  const directManager = employees.find(e => employee.managerIds?.includes(e.id)) ||
    employees.find(e => e.id !== employee.id && e.department?.toLowerCase() === employee.department?.toLowerCase() && (e.roleType === 'gestor' || e.role.toLowerCase().includes('gestor') || e.role.toLowerCase().includes('gerente'))) ||
    (employee.roleType === 'colaborador' ? employees.find(e => e.id !== employee.id && (e.roleType === 'gestor' || e.isMasterManager || e.isRh)) : null);

  const isTemporaryWorker =
    employee.contractType === 'TEMPORARIO' ||
    todayShift?.workplace?.toLowerCase().includes('temporario') ||
    todayShift?.workplace?.toLowerCase().includes('externo');

  const rawWorkplace = todayShift
    ? todayShift.workplaceLocation ||
      findWorkplaceByName(todayShift.workplace) ||
      findWorkplaceByName(employee.department) ||
      findWorkplaceByName(employee.workplace)
    : undefined;

  const currentShiftWorkplace = todayShift
    ? rawWorkplace ||
      (getStoredWorkplaces()[0]?.latitude
        ? getStoredWorkplaces()[0]
        : {
            id: 'wp-padrao',
            name: todayShift.workplace || employee.workplace || 'Posto Presencial',
            address: 'Endereço definido pelo gestor',
            latitude: 0,
            longitude: 0,
            radiusMeters: 200,
            isRemote: false,
          })
    : null;

  const hasCheckedIn = Boolean(todayShift?.checkInTime);
  const hasCheckedOut = Boolean(todayShift?.checkOutTime);

  const isRemoteShiftOrWorkplace = Boolean(
    hasTodayShift &&
      (currentShiftWorkplace?.isRemote ||
        (currentShiftWorkplace?.name || '').toLowerCase().includes('home office') ||
        (currentShiftWorkplace?.name || '').toLowerCase().includes('remoto') ||
        (currentShiftWorkplace?.address || '').toLowerCase().includes('remoto') ||
        (currentShiftWorkplace?.address || '').toLowerCase().includes('domiciliar') ||
        (todayShift?.workplace || '').toLowerCase().includes('home office') ||
        (todayShift?.workplace || '').toLowerCase().includes('remoto'))
  );

  const workplaceMapsUrl = resolveTodayWorkplaceMapsUrl({
    hasTodayShift,
    isRemote: isRemoteShiftOrWorkplace,
    latitude: currentShiftWorkplace?.latitude,
    longitude: currentShiftWorkplace?.longitude,
    address: currentShiftWorkplace?.address,
  });

  const punchLat = todayShift?.checkInLocation?.latitude;
  const punchLng = todayShift?.checkInLocation?.longitude;
  const punchOutLat = todayShift?.checkOutLocation?.latitude;
  const punchOutLng = todayShift?.checkOutLocation?.longitude;
  const targetLat = currentShiftWorkplace?.latitude;
  const targetLng = currentShiftWorkplace?.longitude;
  const targetRadius = currentShiftWorkplace?.radiusMeters || 200;

  let dynamicDistance = todayShift?.checkInLocation?.distanceMeters;
  let isGpsValidDynamic = todayShift?.checkInLocation?.gpsValidated;

  if (
    punchLat !== undefined &&
    punchLng !== undefined &&
    punchLat !== 0 &&
    punchLng !== 0 &&
    targetLat !== undefined &&
    targetLng !== undefined &&
    targetLat !== 0 &&
    targetLng !== 0
  ) {
    dynamicDistance = calculateHaversineDistance(punchLat, punchLng, targetLat, targetLng);
    isGpsValidDynamic = dynamicDistance <= targetRadius;
  }

  let dynamicOutDistance = todayShift?.checkOutLocation?.distanceMeters;
  let isGpsOutValidDynamic = todayShift?.checkOutLocation?.gpsValidated;

  if (
    punchOutLat !== undefined &&
    punchOutLng !== undefined &&
    punchOutLat !== 0 &&
    punchOutLng !== 0 &&
    targetLat !== undefined &&
    targetLng !== undefined &&
    targetLat !== 0 &&
    targetLng !== 0
  ) {
    dynamicOutDistance = calculateHaversineDistance(punchOutLat, punchOutLng, targetLat, targetLng);
    isGpsOutValidDynamic = dynamicOutDistance <= targetRadius;
  }

  const calculateTodayWorkedHours = () => {
    if (!todayShift?.checkInTime || !todayShift?.checkOutTime) return null;
    const [inH, inM] = todayShift.checkInTime.split(':').map(Number);
    const [outH, outM] = todayShift.checkOutTime.split(':').map(Number);
    let diffMinutes = (outH * 60 + outM) - (inH * 60 + inM);
    if (diffMinutes < 0) diffMinutes += 24 * 60;
    const h = Math.floor(diffMinutes / 60);
    const m = diffMinutes % 60;
    return `${h}h${m > 0 ? ` ${m}m` : ''}`;
  };

  const showPunchToleranceToast = (punchType: 'entrada' | 'saida', shift: Shift, timeStr: string) => {
    if (punchType === 'saida' && shift.endTime) {
      const tol = evaluatePunchTolerance(shift.endTime, timeStr, 'saida', 10);
      if (tol.isOvertime) {
        showPolishedToast({
          id: 'overtime-punch-toast',
          title: `Saída Registrada (+${tol.diffMinutes} min)`,
          description: `Batida registrada às ${timeStr} com permanência além do horário contratual. Se desejar justificar, acesse "Minhas Ocorrências".`,
          rimVariant: 'default',
          duration: 6000,
          closeButton: true,
        });
      } else if (tol.isEarlyLeave) {
        showPolishedToast({
          id: 'early-leave-punch-toast',
          title: `Saída Antecipada (-${Math.abs(tol.diffMinutes)} min)`,
          description: `Batida registrada às ${timeStr}. Se possuir justificativa ou autorização, acesse "Minhas Ocorrências".`,
          rimVariant: 'default',
          duration: 6000,
          closeButton: true,
        });
      }
    } else if (punchType === 'entrada' && shift.startTime) {
      const tol = evaluatePunchTolerance(shift.startTime, timeStr, 'entrada', 10);
      if (tol.isLate) {
        showPolishedToast({
          id: 'late-punch-toast',
          title: `Entrada Registrada (-${tol.diffMinutes} min de atraso)`,
          description: `Batida registrada às ${timeStr}. Você pode anexar comprovante médico ou justificativa em "Minhas Ocorrências".`,
          rimVariant: 'default',
          duration: 6000,
          closeButton: true,
        });
      } else if (tol.isEarly) {
        showPolishedToast({
          id: 'early-entry-toast',
          title: 'Entrada Antecipada',
          description: `Batida registrada às ${timeStr} antes do início previsto da escala.`,
          rimVariant: 'default',
          duration: 5000,
          closeButton: true,
        });
      }
    }
  };

  const executePunchClock = async (forceType?: 'entrada' | 'saida', notesOrReason?: string, simulatedTime?: string) => {
    if (!todayShift) return;
    const punchType: 'entrada' | 'saida' = forceType || (hasCheckedIn ? 'saida' : 'entrada');
    const targetShift = todayShift;
    const targetShiftId = targetShift.id;
    const nowFallback = new Date();
    const fallbackTime = simulatedTime || `${String(nowFallback.getHours()).padStart(2, '0')}:${String(nowFallback.getMinutes()).padStart(2, '0')}`;
    setGpsError(null);
    setIsCapturingGps(true);

    try {
      // 1. Obtém coordenadas reais do GPS do navegador/aparelho via HTML5 Geolocation
      const coords = await getCurrentCoordinates();

      // 2. Geocodificação reversa gratuita via OpenStreetMap Nominatim (com fallback BigDataCloud)
      const geoAddress = await reverseGeocode(coords.latitude, coords.longitude);
      const formattedAddress = geoAddress.formattedAddress;

      // 3. Validação de Geofence contra o local alocado para o turno/colaborador
      let gpsValidated = true;
      let distanceMeters = 0;
      let reportedWorkplace: string | undefined = undefined;

      if (isTemporaryWorker) {
        reportedWorkplace = temporaryWorkplaceName.trim() || 'Posto Externo / Temporário';
        gpsValidated = true;
      } else {
        const targetWorkplace = currentShiftWorkplace;

        if (targetWorkplace && !targetWorkplace.isRemote && targetWorkplace.latitude !== 0) {
          const geofenceResult = validateGeofence(
            coords.latitude,
            coords.longitude,
            targetWorkplace.latitude,
            targetWorkplace.longitude,
            targetWorkplace.radiusMeters || 200
          );
          gpsValidated = geofenceResult.isValid;
          distanceMeters = geofenceResult.distanceMeters;
        } else {
          gpsValidated = true;
        }
      }

      // 4. Executa o check-in e usa o horário oficial retornado pelo servidor para exibir o toast
      const serverTimeResult = await onCheckIn(targetShiftId, {
        address: formattedAddress,
        gpsValidated,
        latitude: coords.latitude,
        longitude: coords.longitude,
        accuracy: coords.accuracy,
        distanceMeters,
        reportedWorkplace,
      }, punchType, notesOrReason, simulatedTime);

      if (serverTimeResult === '') {
        return;
      }

      const recordedTime = serverTimeResult || fallbackTime;
      showPunchToleranceToast(punchType, targetShift, recordedTime);
      setCheckInSuccess(true);
      setTimeout(() => setCheckInSuccess(false), 5000);
      await loadPunches();
    } catch (err: any) {
      console.warn('GPS indisponível no dispositivo ao registrar ponto:', err);
      // Nunca fabrica coordenadas geográficas falsas quando o GPS não está disponível
      const serverTimeResult = await onCheckIn(targetShiftId, {
        address: 'GPS indisponível no dispositivo',
        gpsValidated: false,
        latitude: undefined,
        longitude: undefined,
      }, punchType, notesOrReason, simulatedTime);

      if (serverTimeResult === '') {
        return;
      }

      const recordedTime = serverTimeResult || fallbackTime;
      showPunchToleranceToast(punchType, targetShift, recordedTime);
      setCheckInSuccess(true);
      setTimeout(() => setCheckInSuccess(false), 5000);
      await loadPunches();
    } finally {
      setIsCapturingGps(false);
    }
  };

  const handlePunchClock = (forceType?: 'entrada' | 'saida', simulatedTime?: string) => {
    if (!todayShift) {
      const msg = 'Você não possui turno escalado para hoje. Não é possível bater ponto.';
      setGpsError(msg);
      showPolishedToast({
        id: 'no-shift-alert',
        title: 'Sem Turno Cadastrado',
        description: msg,
        rimVariant: 'destructive',
        duration: 5000,
        closeButton: true,
      });
      return;
    }

    const punchType: 'entrada' | 'saida' = forceType || (hasCheckedIn ? 'saida' : 'entrada');

    // Registra o ponto imediatamente em 1 clique (Ponto Rápido, sem bloqueio de tela!)
    executePunchClock(punchType, undefined, simulatedTime);
  };

  const handleSimulatePunch = (scenario: 'entrada_atraso' | 'saida_extra') => {
    if (!todayShift) return;
    if (scenario === 'entrada_atraso') {
      const baseStart = todayShift.startTime || '08:00';
      const [h, m] = baseStart.split(':').map(Number);
      const totalM = (isNaN(h) ? 8 : h) * 60 + (isNaN(m) ? 0 : m) + 35; // +35 min
      const simH = String(Math.floor(totalM / 60) % 24).padStart(2, '0');
      const simM = String(totalM % 60).padStart(2, '0');
      handlePunchClock('entrada', `${simH}:${simM}`);
    } else {
      const baseEnd = todayShift.endTime || '15:20';
      const [h, m] = baseEnd.split(':').map(Number);
      const totalM = (isNaN(h) ? 15 : h) * 60 + (isNaN(m) ? 20 : m) + 39; // +39 min (ex: 15:20 -> 15:59)
      const simH = String(Math.floor(totalM / 60) % 24).padStart(2, '0');
      const simM = String(totalM % 60).padStart(2, '0');
      handlePunchClock('saida', `${simH}:${simM}`);
    }
  };

  return (
    <div
      className={`space-y-5 font-sans transition-all duration-300 relative ${
        isLightTheme ? 'text-[#0F172A]' : 'text-white'
      }`}
    >
      {/* 1. TOP SECTION: HERO COM AS CORES DA MARCA & LAYOUT COMPLETO */}
      <div
        className={`rounded-3xl p-4 sm:p-7 relative overflow-hidden transition-all duration-300 border shadow-2xl ${
          isLightTheme
            ? 'bg-[#FFFDF9] border-amber-200/70 shadow-xl text-slate-900'
            : 'bg-[#0B080D] border-white/10 shadow-black/60 text-white'
        }`}
        style={{
          background: isLightTheme
            ? 'radial-gradient(ellipse 75% 75% at 18% 45%, rgba(249, 222, 151, 0.12) 0%, rgba(245, 146, 66, 0.04) 40%, transparent 70%), #FFFDF9'
            : 'radial-gradient(ellipse 75% 75% at 18% 45%, rgba(245, 215, 140, 0.08) 0%, rgba(200, 150, 60, 0.02) 38%, transparent 70%), radial-gradient(ellipse 85% 85% at 78% 55%, rgba(230, 90, 45, 0.10) 0%, rgba(150, 24, 60, 0.08) 40%, transparent 75%), #0B080D',
        }}
      >
        {employee.contractType === 'PJ' ? (
          <div className="p-2 space-y-3">
            <PjTimesheetTracker 
              employee={employee}
              isDark={!isLightTheme}
              compactMode={true}
              onNavigateToFullView={onNavigateToPjReports}
            />
          </div>
        ) : (
          <div className="space-y-6">
            {/* Linha Superior: Relógio Digital com risquinho e segundos + Badge de Status */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className={`border-l-[3.5px] ${isLightTheme ? 'border-[#e85d45]' : 'border-[#f89642]'} pl-3.5 space-y-0.5`}>
                <div className={`text-4xl sm:text-5xl font-black tracking-tight font-sans ${
                  isLightTheme ? 'text-slate-900' : 'text-white'
                }`}>
                  {currentTime.toLocaleTimeString('pt-BR', {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })}
                </div>
                <div className={`text-xs sm:text-sm font-bold mt-1 ${
                  isLightTheme ? 'text-slate-700' : 'text-slate-200'
                }`}>
                  {(() => {
                    const weekday = currentTime.toLocaleDateString('pt-BR', { weekday: 'long' });
                    const day = currentTime.getDate();
                    const month = currentTime.toLocaleDateString('pt-BR', { month: 'long' });
                    const year = currentTime.getFullYear();
                    const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
                    const formattedWeekday = weekday.split('-').map(cap).join('-');
                    return `${formattedWeekday}, ${day} De ${cap(month)} De ${year}`;
                  })()}
                </div>
              </div>

              {/* Status Badge / Pill nas cores da marca */}
              <div className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full border self-start sm:self-auto text-xs font-bold transition-all shadow-xs ${
                punchState === 'no_shift'
                  ? isLightTheme
                    ? 'bg-slate-100 border-slate-200 text-slate-600'
                    : 'bg-white/5 border-white/15 text-slate-300'
                  : isLightTheme
                  ? 'bg-amber-50 border-amber-300 text-[#96183c]'
                  : 'bg-[#2a131a]/90 border-[#F89847]/40 text-[#F9DE97]'
              }`}>
                <div className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                  punchState === 'no_shift'
                    ? isLightTheme
                      ? 'bg-slate-200/80 border-slate-300 text-slate-600'
                      : 'bg-white/10 border-white/15 text-slate-300'
                    : 'bg-[#F89847]/20 border-[#F89847]/40'
                }`}>
                  {punchState === 'no_shift' ? (
                    <CalendarDays className="w-3 h-3" />
                  ) : (
                    <Clock className="w-3 h-3 text-[#F89847]" />
                  )}
                </div>
                <span>{statusLabel}</span>
              </div>
            </div>

            {/* Linha do Meio: Linha do Tempo / Stepper totalmente responsiva sem estouro no mobile */}
            {hasTodayShift && (
              <div className="w-full px-0.5 sm:px-1 py-1">
                <div className="flex items-center justify-between relative w-full">
                  {/* Etapa 1: Entrada */}
                  <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
                    <div className={`w-5 h-5 sm:w-6 sm:h-6 rounded-full flex items-center justify-center shrink-0 transition-all ${
                      hasCheckedIn
                        ? 'bg-[#F89847]/20 border-2 border-[#F89847] shadow-[0_0_10px_rgba(248,152,71,0.3)]'
                        : isLightTheme ? 'bg-slate-100 border border-slate-300' : 'bg-white/5 border border-white/15'
                    }`}>
                      {hasCheckedIn ? (
                        <div className="w-2 sm:w-2.5 h-2 sm:h-2.5 rounded-full bg-[#96183c] dark:bg-[#F89847]" />
                      ) : (
                        <div className={`w-1.5 sm:w-2 h-1.5 sm:h-2 rounded-full ${isLightTheme ? 'bg-slate-300' : 'bg-white/20'}`} />
                      )}
                    </div>
                    <div className="leading-tight">
                      <span className={`block text-[11px] sm:text-xs font-bold whitespace-nowrap ${
                        hasCheckedIn
                          ? isLightTheme ? 'text-[#96183c]' : 'text-[#F9DE97]'
                          : isLightTheme ? 'text-slate-500' : 'text-slate-400'
                      }`}>
                        Entrada
                      </span>
                      <span className={`block text-[11px] sm:text-xs font-mono font-black ${
                        hasCheckedIn
                          ? isLightTheme ? 'text-slate-900' : 'text-white'
                          : isLightTheme ? 'text-slate-400' : 'text-slate-500'
                      }`}>
                        {todayShift?.checkInTime || '--:--'}
                      </span>
                    </div>
                  </div>

                  {/* Linha Conectora 1 */}
                  <div className={`flex-1 min-w-[6px] h-[2px] mx-1 sm:mx-3 transition-colors ${
                    hasCheckedIn
                      ? 'bg-gradient-to-r from-[#F89847] to-[#96183c]'
                      : isLightTheme ? 'bg-slate-200' : 'bg-white/10'
                  }`} />

                  {/* Etapa 2: Em andamento */}
                  <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
                    <div className={`w-5 h-5 sm:w-6 sm:h-6 rounded-full flex items-center justify-center shrink-0 transition-all ${
                      hasCheckedIn && !hasCheckedOut
                        ? 'bg-[#96183c]/30 border-2 border-[#F89847] shadow-[0_0_10px_rgba(248,152,71,0.3)]'
                        : hasCheckedOut
                        ? 'bg-[#96183c]/40 border-2 border-[#96183c]'
                        : isLightTheme ? 'bg-slate-100 border border-slate-300' : 'bg-white/5 border border-white/15'
                    }`}>
                      <div className={`w-2 sm:w-2.5 h-2 sm:h-2.5 rounded-full ${
                        hasCheckedOut
                          ? 'bg-[#F9DE97]'
                          : hasCheckedIn
                          ? 'bg-[#F89847] animate-pulse'
                          : isLightTheme ? 'bg-slate-300' : 'bg-white/20'
                      }`} />
                    </div>
                    <div className="leading-tight">
                      <span className={`block text-[11px] sm:text-xs font-semibold whitespace-nowrap ${
                        hasCheckedIn && !hasCheckedOut
                          ? isLightTheme ? 'text-[#96183c]' : 'text-[#F9DE97]'
                          : isLightTheme ? 'text-slate-600' : 'text-slate-400'
                      }`}>
                        Em andamento
                      </span>
                      <span className={`block text-[11px] sm:text-xs font-bold font-mono ${
                        hasCheckedIn && !hasCheckedOut
                          ? isLightTheme ? 'text-[#96183c]' : 'text-[#F9DE97]'
                          : isLightTheme ? 'text-slate-800' : 'text-slate-300'
                      }`}>
                        {hasCheckedIn && hasCheckedOut
                          ? calculateTodayWorkedHours() || '8h'
                          : hasCheckedIn
                          ? `${todayShiftDisplay?.durationHours ?? 0}h`
                          : '0h'}
                      </span>
                    </div>
                  </div>

                  {/* Linha Conectora 2 */}
                  <div className={`flex-1 min-w-[6px] h-[2px] mx-1 sm:mx-3 transition-colors ${
                    hasCheckedIn && hasCheckedOut
                      ? 'bg-gradient-to-r from-[#96183c] to-[#F89847]'
                      : isLightTheme ? 'bg-slate-200' : 'bg-white/10'
                  }`} />

                  {/* Etapa 3: Saída */}
                  <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
                    <div className={`w-5 h-5 sm:w-6 sm:h-6 rounded-full flex items-center justify-center shrink-0 transition-all ${
                      hasCheckedOut
                        ? 'bg-[#96183c]/30 border-2 border-[#96183c] dark:border-[#F89847] shadow-[0_0_10px_rgba(248,152,71,0.3)]'
                        : isLightTheme ? 'bg-slate-100 border border-slate-300' : 'bg-white/5 border border-white/15'
                    }`}>
                      {hasCheckedOut ? (
                        <div className="w-2 sm:w-2.5 h-2 sm:h-2.5 rounded-full bg-[#96183c] dark:bg-[#F89847]" />
                      ) : (
                        <div className={`w-1.5 sm:w-2 h-1.5 sm:h-2 rounded-full ${isLightTheme ? 'bg-slate-300' : 'bg-white/20'}`} />
                      )}
                    </div>
                    <div className="leading-tight text-right sm:text-left">
                      <span className={`block text-[11px] sm:text-xs font-semibold whitespace-nowrap ${
                        hasCheckedOut
                          ? isLightTheme ? 'text-[#96183c]' : 'text-[#F9DE97]'
                          : isLightTheme ? 'text-slate-500' : 'text-slate-400'
                      }`}>
                        Saída
                      </span>
                      <span className={`block text-[11px] sm:text-xs font-mono font-black ${
                        hasCheckedOut
                          ? isLightTheme ? 'text-slate-900' : 'text-white'
                          : isLightTheme ? 'text-slate-400' : 'text-slate-500'
                      }`}>
                        {todayShift?.checkOutTime || '--:--'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Card Unificado com as cores da marca (risquinho lateral & badges harmonizados) */}
            {!hasTodayShift || !todayShiftDisplay ? (
              <div className={`rounded-2xl border border-l-4 p-4 transition-all ${
                isLightTheme
                  ? 'bg-slate-50/90 border-slate-200 border-l-slate-300 shadow-sm'
                  : 'bg-[#14161f]/90 border-white/10 border-l-white/25 shadow-md'
              }`}>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 border ${
                      isLightTheme
                        ? 'bg-slate-100 border-slate-200 text-slate-600'
                        : 'bg-white/5 border-white/10 text-slate-300'
                    }`}>
                      <CalendarDays className="w-4 h-4 stroke-[2.2]" />
                    </div>
                    <div className="min-w-0">
                      <span className={`block text-[11px] font-bold ${
                        isLightTheme ? 'text-slate-500' : 'text-slate-400'
                      }`}>
                        Turno de hoje
                      </span>
                      <p className={`text-xs sm:text-sm font-black mt-0.5 ${
                        isLightTheme ? 'text-slate-900' : 'text-white'
                      }`}>
                        Sem escala agendada para hoje
                      </p>
                      <p className={`text-[11px] font-medium mt-0.5 ${
                        isLightTheme ? 'text-slate-600' : 'text-slate-400'
                      }`}>
                        {nextUpcomingShift
                          ? `Próximo turno: ${formatDateBR(nextUpcomingShift.date)} • ${nextUpcomingShift.startTime} – ${nextUpcomingShift.endTime}`
                          : 'Você não possui turnos publicados para hoje ou próximos dias. Em caso de dúvida, fale com seu gestor.'}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={onNavigateToCalendar}
                    className={`shrink-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-bold border transition-all cursor-pointer active:scale-95 ${
                      isLightTheme
                        ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                        : 'bg-white/5 border-white/15 text-slate-200 hover:bg-white/10'
                    }`}
                  >
                    <CalendarDays className="w-3.5 h-3.5" />
                    <span>Ver minha escala</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className={`rounded-2xl border border-l-4 p-4 transition-all ${
                isLightTheme
                  ? 'bg-slate-50/90 border-slate-200 border-l-[#e85d45] shadow-sm'
                  : 'bg-[#14161f]/90 border-white/10 border-l-[#F89847] shadow-md'
              }`}>
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  {/* Lado Esquerdo: Turno de hoje */}
                  <div className="flex items-center gap-3.5 md:flex-1">
                    <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 border ${
                      isLightTheme
                        ? 'bg-amber-100 border-amber-200 text-[#96183c]'
                        : 'bg-[#2a1b1b] border-[#F89847]/30 text-[#F89847]'
                    }`}>
                      <Clock className="w-4 h-4 stroke-[2.5]" />
                    </div>
                    <div>
                      <span className={`block text-[11px] font-bold ${
                        isLightTheme ? 'text-slate-500' : 'text-slate-400'
                      }`}>
                        Turno de hoje
                      </span>
                      <div className="flex items-center gap-2 mt-0.5">
                        <span className={`text-xs sm:text-sm font-black font-mono ${
                          isLightTheme ? 'text-slate-900' : 'text-white'
                        }`}>
                          {todayShiftDisplay.startTime} – {todayShiftDisplay.endTime} ({todayShiftDisplay.durationHours}h)
                        </span>
                      </div>
                      <span className={`inline-block mt-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                        isLightTheme
                          ? 'bg-white border-slate-200 text-[#96183c]'
                          : 'bg-[#96183c]/15 border-[#F89847]/25 text-[#F9DE97]'
                      }`}>
                        {todayShiftDisplay.title}
                      </span>
                      {todayShifts.length > 1 && (
                        <div className="flex items-center gap-1.5 flex-wrap mt-2">
                          {todayShifts.map((s, idx) => {
                            const isActive = s.id === todayShift?.id;
                            const isCompleted = Boolean(s.checkInTime && s.checkOutTime);
                            return (
                              <button
                                key={s.id}
                                type="button"
                                onClick={() => setSelectedTodayShiftId(s.id)}
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border transition-all cursor-pointer ${
                                  isActive
                                    ? 'bg-[#96183c] border-[#96183c] text-white shadow-xs'
                                    : isLightTheme
                                      ? 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                                      : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                                }`}
                                title={s.title || `Turno ${idx + 1}`}
                              >
                                {isCompleted && <Check className="w-2.5 h-2.5" />}
                                <span>Turno {idx + 1} • {s.startTime}–{s.endTime}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Separador vertical em telas médias/grandes */}
                  <div className={`hidden md:block w-px h-12 ${isLightTheme ? 'bg-slate-200' : 'bg-white/10'}`} />

                  {/* Lado Direito: Meu local atual */}
                  <div className="flex items-center justify-between gap-3 md:flex-1">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 border ${
                        isLightTheme
                          ? 'bg-rose-100 border-rose-200 text-[#96183c]'
                          : 'bg-[#2a1b1b] border-[#F89847]/30 text-[#F89847]'
                      }`}>
                        <MapPin className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <span className={`block text-[11px] font-bold ${
                          isLightTheme ? 'text-slate-500' : 'text-slate-400'
                        }`}>
                          Meu local atual
                        </span>
                        <p className={`text-xs sm:text-sm font-black truncate leading-tight mt-0.5 ${
                          isLightTheme ? 'text-slate-900' : 'text-white'
                        }`}>
                          {currentShiftWorkplace?.name || todayShift?.workplace || 'Home Office / Remoto'}
                        </p>
                        <p className={`text-[10.5px] truncate font-medium mt-0.5 ${
                          isLightTheme ? 'text-slate-500' : 'text-slate-400'
                        }`}>
                          {currentShiftWorkplace?.address || 'Trabalho Remoto / Domiciliar'}
                        </p>
                      </div>
                    </div>

                    {workplaceMapsUrl && sanitizeSafeUrl(workplaceMapsUrl, { fallback: '' }) && (
                      <a
                        href={sanitizeSafeUrl(workplaceMapsUrl)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border transition-all cursor-pointer hover:scale-105 active:scale-95 shadow-xs ${
                          isLightTheme
                            ? 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50'
                            : 'bg-[#1e171a] border-[#F89847]/40 text-[#F9DE97] hover:border-[#F89847] hover:bg-[#282024]'
                        }`}
                        title="Abrir rota no Google Maps"
                      >
                        <MapPin className="w-3.5 h-3.5 text-[#F89847]" />
                        <span>Como chegar</span>
                      </a>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Linha de Ações: Botão Principal (com degradê bordô-laranja) + Meus Registros */}
            <div className="flex flex-col sm:flex-row items-center gap-3">
              {/* Botão de Registro de Ponto */}
              {!hasTodayShift ? (
                <div className={`w-full sm:flex-1 py-3.5 px-6 rounded-2xl border text-center font-bold text-xs sm:text-sm flex items-center justify-center gap-2 ${
                  isLightTheme
                    ? 'bg-slate-100 border-slate-200 text-slate-500'
                    : 'bg-white/[0.04] border-white/10 text-slate-400'
                }`}>
                  <CalendarDays className="w-4 h-4 opacity-75" />
                  <span>Sem turno escalado hoje</span>
                </div>
              ) : hasCheckedIn && hasCheckedOut ? (
                <div className={`w-full sm:flex-1 py-3.5 px-6 rounded-2xl border text-center font-bold text-xs sm:text-sm flex items-center justify-center gap-2 ${
                  isLightTheme
                    ? 'bg-rose-50 border-rose-200 text-[#96183c]'
                    : 'bg-[#96183c]/15 border-[#96183c]/40 text-[#F9DE97]'
                }`}>
                  <CheckCircle2 className={`w-4 h-4 ${isLightTheme ? 'text-[#96183c]' : 'text-[#F89847]'}`} />
                  <span>Jornada de Hoje Concluída</span>
                </div>
              ) : hasCheckedIn ? (
                <button
                  type="button"
                  onClick={() => handlePunchClock('saida')}
                  disabled={isCapturingGps}
                  className="w-full sm:flex-1 py-3.5 px-6 rounded-2xl text-white font-black text-xs sm:text-sm shadow-xl flex items-center justify-center gap-2 cursor-pointer transition-all hover:brightness-110 active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed"
                  style={{
                    background: 'linear-gradient(90deg, #640C1E 0%, #96183c 55%, #F89847 100%)',
                    boxShadow: '0 8px 24px rgba(150, 24, 60, 0.35)'
                  }}
                >
                  <ArrowRight className="w-4 h-4 stroke-[3]" />
                  <span>{isCapturingGps ? 'Obtendo GPS e Endereço...' : 'Registrar Saída'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handlePunchClock('entrada')}
                  disabled={isCapturingGps}
                  className="w-full sm:flex-1 py-3.5 px-6 rounded-2xl text-white font-black text-xs sm:text-sm shadow-xl flex items-center justify-center gap-2 cursor-pointer transition-all hover:brightness-110 active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed"
                  style={{
                    background: 'linear-gradient(90deg, #640C1E 0%, #96183c 55%, #F89847 100%)',
                    boxShadow: '0 8px 24px rgba(150, 24, 60, 0.35)'
                  }}
                >
                  <ArrowRight className="w-4 h-4 stroke-[3]" />
                  <span>{isCapturingGps ? 'Obtendo GPS e Endereço...' : 'Registrar Entrada'}</span>
                </button>
              )}

              {/* Botão Secundário: Meus Registros & Ocorrências */}
              <button
                type="button"
                onClick={() => {
                  setHistoryFilter('all');
                  setIsHistoryOpen(true);
                }}
                className={`w-full sm:flex-1 py-3.5 px-6 rounded-2xl border font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all cursor-pointer shadow-xs ${
                  isLightTheme
                    ? 'bg-white hover:bg-slate-50 border-slate-300 text-slate-800'
                    : 'bg-transparent hover:bg-white/5 border-white/15 text-white hover:border-[#F89847]/40'
                }`}
              >
                <History className="w-4 h-4 text-[#F89847]" />
                <span>Meus Registros & Ocorrências</span>
                {faltasCount > 0 && (
                  <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping" title={`${faltasCount} falta(s) pendente(s)`} />
                )}
              </button>
            </div>

            {/* Barra Inferior: GPS Auditado */}
            {hasTodayShift && (
              <div className="pt-3 border-t border-dashed border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2">
                  {hasCheckedIn ? (
                    <>
                      <span className={`w-2 h-2 rounded-full ${isGpsValidDynamic ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                      <span className={`text-[11px] font-semibold ${isLightTheme ? 'text-slate-600' : 'text-slate-400'}`}>
                        GPS: {isGpsValidDynamic ? `No perímetro (${formatDistance(dynamicDistance)})` : `Fora (${formatDistance(dynamicDistance)})`}
                      </span>
                    </>
                  ) : isRemoteShiftOrWorkplace ? (
                    <>
                      <span className="w-2 h-2 rounded-full bg-emerald-500" />
                      <span className={`text-[11px] font-semibold ${isLightTheme ? 'text-slate-600' : 'text-slate-400'}`}>
                        GPS: Turno remoto (dispensa perímetro)
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="w-2 h-2 rounded-full bg-slate-400" />
                      <span className={`text-[11px] font-semibold ${isLightTheme ? 'text-slate-600' : 'text-slate-400'}`}>
                        GPS: Aguardando registro de ponto
                      </span>
                    </>
                  )}
                  {gpsError && (
                    <span className="text-[11px] text-rose-400 ml-1">⚠️ {gpsError}</span>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 2. CENTRAL WIDGETS: CARGA HORÁRIA, FREQUÊNCIA & AÇÕES RÁPIDAS */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        
        {/* Card 1: Carga Horária Semanal */}
        <div
          className={`rounded-[28px] p-5 sm:p-6 border flex flex-col justify-between transition-all duration-300 ${
            isLightTheme
              ? 'bg-white border-slate-200 shadow-xs'
              : 'bg-[#111318] border-white/10'
          }`}
        >
          <div>
            <div
              className={`text-[10px] font-black uppercase tracking-wider font-mono mb-2 ${
                isLightTheme ? 'text-slate-500' : 'text-slate-400'
              }`}
            >
              CARGA HORÁRIA SEMANAL
            </div>

            <div className="flex items-baseline gap-2">
              <span
                className={`text-3xl font-black font-sans ${
                  isLightTheme ? 'text-[#0F172A]' : 'text-white'
                }`}
              >
                {formatMinutesToHoursString(totalWorkedMinutes)}
              </span>
              <span
                className={`text-xs font-bold ${
                  isLightTheme ? 'text-slate-500' : 'text-slate-400'
                }`}
              >
                de {formatMinutesToHoursString(goalMinutes)}
              </span>
            </div>

            {/* Progress Bar with Bordô & Laranja Accent */}
            <div
              className={`w-full h-3 rounded-full mt-3 overflow-hidden p-0.5 border ${
                isLightTheme
                  ? 'bg-slate-100 border-slate-200'
                  : 'bg-white/10 border-white/5'
              }`}
            >
              <div
                className="employee-weekly-progress-bar h-full rounded-full transition-all duration-500 bg-gradient-to-r from-[#96183c] via-[#f89642] to-[#faf0ac]"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>

          <div
            className={`mt-4 pt-3 border-t flex items-center justify-between text-xs ${
              isLightTheme ? 'border-slate-100' : 'border-white/10'
            }`}
          >
            <span
              className={`font-bold ${
                isLightTheme ? 'text-slate-600' : 'text-slate-400'
              }`}
            >
              Meta semanal:
            </span>
            <span
              className={`font-black px-3 py-1 rounded-full text-xs ${
                hasMetGoal
                  ? 'bg-[#96183c] text-white shadow-2xs'
                  : isLightTheme
                  ? 'bg-[#faf0ac] border border-[#f89642]/50 text-[#96183c]'
                  : 'bg-[#96183c]/40 text-white'
              }`}
            >
              {hasMetGoal ? 'Meta Atingida ✓' : `Faltam ${formatMinutesToHoursString(remainingMinutes)}`}
            </span>
          </div>
        </div>

        {/* Card 2: Frequência da Semana */}
        <div
          className={`rounded-[28px] p-5 sm:p-6 border flex flex-col justify-between transition-all duration-300 ${
            isLightTheme
              ? 'bg-white border-slate-200 shadow-xs'
              : 'bg-[#111318] border-white/10'
          }`}
        >
          <div>
            <div
              className={`text-[10px] font-black uppercase tracking-wider font-mono mb-3 ${
                isLightTheme ? 'text-slate-500' : 'text-slate-400'
              }`}
            >
              FREQUÊNCIA DA SEMANA
            </div>

            <div className="grid grid-cols-3 gap-2.5 text-center">
              {/* Presenças (Bordô) */}
              <button
                type="button"
                onClick={() => {
                  setHistoryFilter('presencas');
                  setIsHistoryOpen(true);
                }}
                title="Clique para ver registros de presença"
                className={`freq-card-presencas py-3 px-2 rounded-2xl border flex flex-col items-center justify-center transition-all duration-150 cursor-pointer hover:scale-[1.03] active:scale-95 text-left ${
                  isLightTheme
                    ? 'bg-[#96183c]/10 hover:bg-[#96183c]/15 border-[#96183c]/30'
                    : 'bg-[#96183c]/30 hover:bg-[#96183c]/40 border-[#96183c]/50'
                }`}
              >
                <div
                  className={`freq-card-value text-2xl font-black font-sans ${
                    isLightTheme ? 'text-[#96183c]' : 'text-white'
                  }`}
                >
                  {presentShifts.length}
                </div>
                <div
                  className={`freq-card-label text-[9px] font-black uppercase tracking-wider mt-0.5 ${
                    isLightTheme ? 'text-[#96183c]' : 'text-rose-300'
                  }`}
                >
                  PRESENÇAS
                </div>
              </button>

              {/* Faltas (Laranja) */}
              <button
                type="button"
                onClick={() => {
                  setHistoryFilter('faltas');
                  setIsHistoryOpen(true);
                }}
                title="Clique para ver e justificar faltas"
                className={`freq-card-faltas py-3 px-2 rounded-2xl border flex flex-col items-center justify-center transition-all duration-150 cursor-pointer hover:scale-[1.03] active:scale-95 ${
                  absentShifts.length > 0 ? 'ring-2 ring-orange-500/40' : ''
                } ${
                  isLightTheme
                    ? 'bg-[#f89642]/15 hover:bg-[#f89642]/25 border-[#f89642]/40'
                    : 'bg-orange-500/10 hover:bg-orange-500/20 border-orange-500/30'
                }`}
              >
                <div
                  className={`freq-card-value text-2xl font-black font-sans ${
                    isLightTheme ? 'text-[#c2410c]' : 'text-white'
                  }`}
                >
                  {absentShifts.length}
                </div>
                <div
                  className={`freq-card-label text-[9px] font-black uppercase tracking-wider mt-0.5 ${
                    isLightTheme ? 'text-[#c2410c]' : 'text-orange-300'
                  }`}
                >
                  FALTAS
                </div>
              </button>

              {/* Atestados (Amarelo) */}
              <button
                type="button"
                onClick={() => {
                  setHistoryFilter('justificados');
                  setIsHistoryOpen(true);
                }}
                title="Clique para ver atestados e justificativas"
                className={`freq-card-atestados py-3 px-2 rounded-2xl border flex flex-col items-center justify-center transition-all duration-150 cursor-pointer hover:scale-[1.03] active:scale-95 ${
                  isLightTheme
                    ? 'bg-[#faf0ac]/60 hover:bg-[#faf0ac]/80 border-[#f89642]/40'
                    : 'bg-amber-500/10 hover:bg-amber-500/20 border-amber-500/30'
                }`}
              >
                <div
                  className={`freq-card-value text-2xl font-black font-sans ${
                    isLightTheme ? 'text-[#854d0e]' : 'text-white'
                  }`}
                >
                  {totalAtestadosCount}
                </div>
                <div
                  className={`freq-card-label text-[9px] font-black uppercase tracking-wider mt-0.5 ${
                    isLightTheme ? 'text-[#854d0e]' : 'text-amber-300'
                  }`}
                >
                  ATESTADOS
                </div>
              </button>
            </div>
          </div>

          <div
            className={`mt-4 pt-3 border-t flex items-center justify-between text-xs ${
              isLightTheme ? 'border-slate-100' : 'border-white/10'
            }`}
          >
            <span
              className={`font-bold ${
                isLightTheme ? 'text-slate-600' : 'text-slate-400'
              }`}
            >
              Assiduidade:
            </span>
            <span
              className={`font-black ${
                isLightTheme ? 'text-[#0F172A]' : 'text-white'
              }`}
            >
              {assiduidadePercent}%
            </span>
          </div>
        </div>

        {/* Card 3: Ações Rápidas */}
        <div
          className={`rounded-[28px] p-5 sm:p-6 border flex flex-col justify-between transition-all duration-300 ${
            isLightTheme
              ? 'bg-white border-slate-200 shadow-xs'
              : 'bg-[#111318] border-white/10'
          }`}
        >
          <div>
            <div
              className={`text-[10px] font-black uppercase tracking-wider font-mono mb-3 ${
                isLightTheme ? 'text-slate-500' : 'text-slate-400'
              }`}
            >
              AÇÕES RÁPIDAS
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={onNavigateToRequests}
                className={`w-full py-2.5 px-4 rounded-full border text-xs font-black transition-all flex items-center justify-between shadow-2xs active:scale-98 cursor-pointer ${
                  isLightTheme
                    ? 'bg-gradient-to-r from-[#faf0ac]/60 via-[#f89642]/20 to-[#faf0ac]/40 hover:from-[#faf0ac] hover:to-[#f89642]/30 border-[#f89642]/50 text-[#96183c]'
                    : 'bg-white/5 hover:bg-[#96183c] hover:border-[#96183c] border-white/10 text-white'
                }`}
              >
                <span>Pedir Folga ou Troca</span>
                <ArrowRight
                  className={`w-3.5 h-3.5 opacity-80 ${
                    isLightTheme ? 'text-[#96183c]' : 'text-white'
                  }`}
                />
              </button>

              <button
                type="button"
                onClick={onNavigateToJustifications}
                className={`w-full py-2.5 px-4 rounded-full border text-xs font-black transition-all flex items-center justify-between shadow-2xs active:scale-98 cursor-pointer ${
                  isLightTheme
                    ? 'bg-gradient-to-r from-[#faf0ac]/60 via-[#f89642]/20 to-[#faf0ac]/40 hover:from-[#faf0ac] hover:to-[#f89642]/30 border-[#f89642]/50 text-[#96183c]'
                    : 'bg-white/5 hover:bg-[#96183c] hover:border-[#96183c] border-white/10 text-white'
                }`}
              >
                <span>Enviar Atestado / Justif.</span>
                <ArrowRight
                  className={`w-3.5 h-3.5 opacity-80 ${
                    isLightTheme ? 'text-[#96183c]' : 'text-white'
                  }`}
                />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 2B. MEU BANCO DE HORAS & HORAS EXTRAS (CLT / Temporário) */}
      {employee.contractType !== 'PJ' && myTimeBankSummary && (
        <div
          className={`rounded-[28px] p-5 sm:p-6 border transition-all duration-300 ${
            isLightTheme
              ? 'bg-white border-slate-200 shadow-xs'
              : 'bg-[#111318] border-white/10'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-2xl bg-[#96183c]/15 border border-[#96183c]/30 text-[#F59242] flex items-center justify-center shrink-0">
                <Wallet className="w-4 h-4" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className={`font-black text-sm ${isLightTheme ? 'text-[#0F172A]' : 'text-white'}`}>
                    Meu Banco de Horas
                  </h3>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-mono font-black border ${
                      myTimeBankSummary.balanceMinutes > 0
                        ? 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30'
                        : myTimeBankSummary.balanceMinutes < 0
                          ? 'bg-rose-500/15 text-rose-500 border-rose-500/30'
                          : isLightTheme
                            ? 'bg-slate-100 text-slate-600 border-slate-200'
                            : 'bg-white/5 text-slate-300 border-white/10'
                    }`}
                  >
                    Saldo: {formatSignedMinutes(myTimeBankSummary.balanceMinutes)}
                  </span>
                </div>
                <p className={`text-[11px] font-medium mt-1 ${isLightTheme ? 'text-slate-500' : 'text-slate-400'}`}>
                  Créditos: +{formatMinutesToHoursString(myTimeBankSummary.creditMinutes)} • Débitos / Folgas Comp.: -{formatMinutesToHoursString(myTimeBankSummary.debitMinutes)}
                  {myTimeBankSummary.payrollHe50Minutes + myTimeBankSummary.payrollHe100Minutes > 0 && (
                    <> • HE p/ Folha: +{formatMinutesToHoursString(myTimeBankSummary.payrollHe50Minutes + myTimeBankSummary.payrollHe100Minutes)}</>
                  )}
                  {myTimeBankSummary.pendingOvertimeMinutes > 0 && (
                    <> • Em análise: +{formatMinutesToHoursString(myTimeBankSummary.pendingOvertimeMinutes)}</>
                  )}
                </p>
                {(myTimeBankSummary.expiringSoonMinutes > 0 || myTimeBankSummary.expiredMinutes > 0) && (
                  <p className="text-[11px] font-bold text-amber-500 mt-1">
                    {myTimeBankSummary.expiredMinutes > 0
                      ? `Atenção: ${formatMinutesToHoursString(myTimeBankSummary.expiredMinutes)} com prazo vencido para compensação.`
                      : `Aviso: ${formatMinutesToHoursString(myTimeBankSummary.expiringSoonMinutes)} vencem em ${myTimeBankSummary.nextExpiryDate ? formatDateBR(myTimeBankSummary.nextExpiryDate) : 'breve'}.`}
                  </p>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setIsTimeBankModalOpen(true)}
              className={`px-4 py-2 rounded-full border text-xs font-black flex items-center gap-1.5 shrink-0 cursor-pointer transition-all ${
                isLightTheme
                  ? 'bg-slate-50 border-slate-200 text-[#96183c] hover:bg-slate-100'
                  : 'bg-white/5 border-white/10 text-white hover:bg-white/10'
              }`}
            >
              <History className="w-3.5 h-3.5 text-[#F59242]" />
              <span>Ver Extrato ({myTimeBankSummary.movements.length})</span>
            </button>
          </div>
        </div>
      )}

      {/* 3. MINHA ESCALA DA SEMANA */}
      <div
        className={`rounded-[28px] p-5 sm:p-6 border transition-all duration-300 ${
          isLightTheme
            ? 'bg-white border-slate-200 shadow-xs'
            : 'bg-[#111318] border-white/10'
        }`}
      >
        <div
          className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b pb-4 mb-4 ${
            isLightTheme ? 'border-slate-100' : 'border-white/10'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-full bg-[#96183c] text-white flex items-center justify-center font-bold text-xs shadow-xs">
              <CalendarDays className="w-4 h-4" />
            </div>
            <div>
              <h3
                className={`font-black text-sm leading-tight ${
                  isLightTheme ? 'text-[#0F172A]' : 'text-white'
                }`}
              >
                Minha Escala da Semana
              </h3>
              <p
                className={`text-[11px] font-bold ${
                  isLightTheme ? 'text-slate-500' : 'text-white/60'
                }`}
              >
                Horários, reuniões e presenças confirmadas
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onNavigateToCalendar}
            className={`text-xs font-black hover:underline flex items-center gap-1 cursor-pointer ${
              isLightTheme ? 'text-[#96183c]' : 'text-[#f89642]'
            }`}
          >
            <span>Ver Calendário Completo</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* 7 Days Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3">
          {weekDays.map(day => {
            const dayShift = weeklyShifts.find(s => normalizeDateToISO(s.date) === day.dateString);
            const isToday = day.isToday;

            return (
              <div
                key={day.dateString}
                onClick={() => dayShift && onShiftClick(dayShift)}
                className={`p-3.5 rounded-2xl border transition-all flex flex-col justify-between min-h-[145px] ${
                  dayShift ? 'cursor-pointer hover:shadow-md' : 'opacity-70'
                } ${
                  isToday
                    ? isLightTheme
                      ? 'bg-gradient-to-b from-[#faf0ac]/35 to-[#f89642]/10 border-2 border-[#96183c] shadow-sm'
                      : 'bg-[#96183c]/20 border-2 border-[#f89642]'
                    : isLightTheme
                    ? 'bg-slate-50/70 hover:bg-white border-slate-200'
                    : 'bg-white/5 border-white/10'
                }`}
              >
                <div>
                  {/* Day Header */}
                  <div className="flex items-center justify-between mb-2">
                    <span
                      className={`text-[11px] font-black uppercase tracking-wider ${
                        isLightTheme ? 'text-slate-600' : 'text-white/60'
                      }`}
                    >
                      {day.dayShort}
                    </span>
                    <span
                      className={`text-xs font-black ${
                        isToday
                          ? isLightTheme
                            ? 'text-[#96183c] text-sm'
                            : 'text-[#f89642] text-sm'
                          : isLightTheme
                          ? 'text-[#0F172A]'
                          : 'text-white'
                      }`}
                    >
                      {day.date.getDate()}
                    </span>
                  </div>

                  {/* Shift Information */}
                  {dayShift ? (
                    <div className="space-y-1">
                      <div
                        className={`text-[11px] font-black font-mono flex items-center gap-1 ${
                          isLightTheme ? 'text-[#0F172A]' : 'text-white'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            isLightTheme ? 'bg-[#96183c]' : 'bg-[#f89642]'
                          }`}
                        />
                        <span>{dayShift.startTime} - {dayShift.endTime}</span>
                      </div>
                      <div
                        className={`text-[11px] font-bold line-clamp-2 leading-snug ${
                          isLightTheme ? 'text-slate-700' : 'text-white/80'
                        }`}
                      >
                        {dayShift.title || 'Turno Normal'}
                      </div>
                      {dayShift.type === 'meeting' && (
                        <span
                          className={`inline-block text-[9px] font-black px-2 py-0.5 rounded-full mt-1 ${
                            isLightTheme
                              ? 'bg-[#faf0ac] text-[#96183c] border border-[#f89642]/40'
                              : 'bg-[#96183c]/20 text-[#f89847] border border-[#f89847]/30'
                          }`}
                        >
                          Reunião
                        </span>
                      )}
                    </div>
                  ) : (
                    <div
                      className={`text-center py-6 text-[11px] font-bold ${
                        isLightTheme ? 'text-slate-400' : 'text-slate-500'
                      }`}
                    >
                      Folga
                    </div>
                  )}
                </div>

                {/* Bottom Status Pill */}
                {dayShift && (
                  <div
                    className={`pt-2 border-t mt-2 flex items-center justify-between ${
                      isLightTheme ? 'border-slate-200' : 'border-white/10'
                    }`}
                  >
                    {(() => {
                      const isPast24h = isShiftPast24hWithoutPunch(dayShift);
                      const isJustified =
                        dayShift.attendanceStatus === 'justified' ||
                        (justifications || []).some(
                          j =>
                            j.employeeId === employee.id &&
                            (j.shiftId === dayShift.id || j.date === dayShift.date) &&
                            j.status === 'approved'
                        );

                      if (dayShift.attendanceStatus === 'present' || dayShift.attendanceStatus === 'late') {
                        return (
                          <span className="text-[9px] font-black px-2.5 py-0.5 rounded-full bg-[#96183c] text-white shadow-2xs">
                            Presente
                          </span>
                        );
                      }
                      if (isJustified) {
                        return (
                          <span className="text-[9px] font-black px-2.5 py-0.5 rounded-full bg-sky-500/20 text-sky-400 border border-sky-500/30">
                            Justificado
                          </span>
                        );
                      }
                      if (isPast24h || dayShift.attendanceStatus === 'absent') {
                        return (
                          <span className="text-[9px] font-black px-2.5 py-0.5 rounded-full bg-rose-500/20 text-rose-400 border border-rose-500/30">
                            Ausente
                          </span>
                        );
                      }
                      return (
                        <span className={`text-[9px] font-black px-2.5 py-0.5 rounded-full ${
                          isLightTheme ? 'bg-slate-200 text-slate-800 border border-slate-300' : 'bg-white/10 text-white/70'
                        }`}>
                          Pendente
                        </span>
                      );
                    })()}

                    {dayShift.meetingLink && sanitizeSafeUrl(dayShift.meetingLink, { fallback: '' }) && (
                      <a
                        href={sanitizeSafeUrl(dayShift.meetingLink)}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className={`p-1 ${
                          isLightTheme
                            ? 'text-[#96183c] hover:text-[#750e2c]'
                            : 'text-white/80 hover:text-white'
                        }`}
                        title="Abrir Reunião"
                      >
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* 4. LEMBRETES & REUNIÕES DA GESTÃO */}
      {(() => {
        const upcomingReminders = (reminders || []).filter(rem => !rem.date || normalizeDateToISO(rem.date) >= todayStr);
        if (upcomingReminders.length === 0) return null;
        return (
        <div
          className={`rounded-[28px] p-5 border transition-all duration-300 ${
            isLightTheme
              ? 'bg-white border-slate-200 shadow-xs'
              : 'bg-[#111318] border-white/10'
          }`}
        >
          <div
            className={`flex items-center justify-between pb-3 border-b mb-3 ${
              isLightTheme ? 'border-slate-100' : 'border-white/10'
            }`}
          >
            <div className="flex items-center gap-2">
              <h3
                className={`font-black text-sm ${
                  isLightTheme ? 'text-[#0F172A]' : 'text-white'
                }`}
              >
                Lembretes & Reuniões da Gestão
              </h3>
            </div>

            <span
              className={`text-xs font-bold flex items-center gap-1 ${
                isLightTheme ? 'text-slate-600' : 'text-white/70'
              }`}
            >
              <Check
                className={`w-3.5 h-3.5 stroke-[3] ${
                  isLightTheme ? 'text-[#96183c]' : 'text-[#f89642]'
                }`}
              />
              {upcomingReminders.length} compromissos
            </span>
          </div>

          <div className="space-y-2">
            {upcomingReminders.map(rem => (
              <div
                key={rem.id}
                onClick={() => setSelectedReminder(rem)}
                className={`group p-3 rounded-2xl border flex items-center justify-between gap-3 cursor-pointer transition-all duration-200 hover:scale-[1.008] ${
                  isLightTheme
                    ? 'bg-slate-50 border-slate-200 hover:bg-slate-100/80 hover:border-[#96183c]/30 hover:shadow-xs'
                    : 'bg-white/5 border-white/10 hover:bg-white/[0.08] hover:border-[#f89642]/30 hover:shadow-md'
                }`}
                title="Toque para ver a descrição completa e detalhes do compromisso"
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      isLightTheme ? 'bg-[#96183c]' : 'bg-[#f89642]'
                    }`}
                  />
                  <span
                    className={`text-xs font-bold truncate group-hover:text-[#96183c] dark:group-hover:text-[#f89642] transition-colors ${
                      isLightTheme ? 'text-[#0F172A]' : 'text-white'
                    }`}
                  >
                    {rem.title}
                  </span>
                  <span
                    className={`text-[10px] font-mono font-black px-2.5 py-0.5 rounded-full shrink-0 ${
                      isLightTheme
                        ? 'bg-[#faf0ac] text-[#96183c] border border-[#f89642]/40'
                        : 'bg-rose-950/40 text-rose-300 border border-rose-500/30'
                    }`}
                  >
                    {formatDateBR(rem.date)} {rem.time}
                  </span>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {rem.link && sanitizeSafeUrl(rem.link, { fallback: '' }) && (
                    <a
                      href={sanitizeSafeUrl(rem.link)}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={e => e.stopPropagation()}
                      className="px-4 py-1.5 bg-gradient-to-r from-[#96183c] to-[#b32047] hover:opacity-95 text-white rounded-full text-xs font-black shrink-0 flex items-center gap-1.5 shadow-xs transition-all"
                    >
                      <Video className="w-3.5 h-3.5" />
                      Entrar
                    </a>
                  )}

                  <span
                    className={`p-1 rounded-lg text-xs transition-colors opacity-60 group-hover:opacity-100 ${
                      isLightTheme ? 'text-slate-400 group-hover:text-slate-800' : 'text-white/40 group-hover:text-white'
                    }`}
                    title="Ver detalhes"
                  >
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
        );
      })()}

      {/* 5. MEU BLOCO DE NOTAS DO COLABORADOR */}
      <PjNotepadSection employeeId={employee.id} isDark={!isLightTheme} />

      {/* MODAL DE DETALHES DO LEMBRETE */}
      <ReminderDetailModal
        isOpen={!!selectedReminder}
        onClose={() => setSelectedReminder(null)}
        reminder={selectedReminder}
        employees={employees}
        currentEmployee={employee}
        isLightTheme={isLightTheme}
      />

      {/* MODAL DE HISTÓRICO DE BATIDAS / FOLHA DE PONTO DO COLABORADOR */}
      {/* MODAL DE HISTÓRICO DE BATIDAS / FOLHA DE PONTO DO COLABORADOR */}
      {isHistoryOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-2 sm:p-4 bg-black/70 backdrop-blur-xs animate-in fade-in duration-200">
          <div
            className={`w-full max-w-2xl rounded-2xl sm:rounded-3xl border shadow-2xl overflow-hidden flex flex-col max-h-[92vh] sm:max-h-[85vh] ${
              isLightTheme ? 'bg-[#F8FAFC] border-slate-200 text-slate-900' : 'bg-[#12141c] border-white/10 text-white'
            }`}
          >
            {/* Header (Responsivo Mobile) */}
            <div className={`px-4 sm:px-6 py-3.5 sm:py-4.5 border-b flex items-center justify-between gap-3 ${
              isLightTheme ? 'bg-white border-slate-200' : 'bg-white/[0.03] border-white/10'
            }`}>
              <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                <div className={`w-8 h-8 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl border flex items-center justify-center shrink-0 ${
                  isLightTheme ? 'border-slate-200 text-slate-600 bg-slate-100/60' : 'border-white/10 text-slate-300 bg-white/5'
                }`}>
                  <History className="w-4 h-4 sm:w-5 sm:h-5 stroke-[2]" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                    <h3 className="text-sm sm:text-base font-black tracking-tight truncate">Meus Registros & Ocorrências</h3>
                    <span className={`text-[10px] sm:text-[11px] font-bold px-1.5 sm:px-2 py-0.5 rounded-full shrink-0 ${
                      isLightTheme ? 'bg-slate-100 text-slate-700' : 'bg-white/10 text-slate-300'
                    }`}>
                      {occurrences.length} {occurrences.length === 1 ? 'evento' : 'eventos'}
                    </span>
                  </div>
                  <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 font-medium truncate hidden sm:block">
                    Extrato consolidado de presenças, faltas, atrasos e justificativas com 1 clique
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsHistoryOpen(false)}
                className="p-1.5 sm:p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:text-white dark:hover:bg-white/10 transition-all cursor-pointer shrink-0"
                title="Fechar"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Filter Tabs Bar (Responsivo com Scroll Suave no Mobile) */}
            {/* Filter Tabs Bar (Sem corte ou barra de rolagem no Mobile) */}
            <div className={`px-3 sm:px-5 py-2 sm:py-2.5 border-b flex items-center gap-1.5 flex-wrap text-xs font-bold ${
              isLightTheme ? 'bg-slate-50/80 border-slate-200' : 'bg-black/20 border-white/5'
            }`}>
              <button
                type="button"
                onClick={() => setHistoryFilter('all')}
                className={`px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-lg sm:rounded-xl text-[11px] sm:text-xs transition-all cursor-pointer flex items-center gap-1 ${
                  historyFilter === 'all'
                    ? isLightTheme
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'bg-white/20 text-white'
                    : isLightTheme
                      ? 'text-slate-600 hover:bg-slate-200/60'
                      : 'text-slate-400 hover:bg-white/10'
                }`}
              >
                <span>Todos</span>
                <span className="text-[10px] opacity-75 font-mono font-normal">({occurrences.length})</span>
              </button>

              <button
                type="button"
                onClick={() => setHistoryFilter('presencas')}
                className={`px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-lg sm:rounded-xl text-[11px] sm:text-xs transition-all cursor-pointer flex items-center gap-1 ${
                  historyFilter === 'presencas'
                    ? isLightTheme
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'bg-white/20 text-white'
                    : isLightTheme
                      ? 'text-slate-600 hover:bg-slate-200/60'
                      : 'text-slate-400 hover:bg-white/10'
                }`}
              >
                <span>Presenças</span>
                <span className="text-[10px] opacity-75 font-mono font-normal">({presencasCount})</span>
              </button>

              <button
                type="button"
                onClick={() => setHistoryFilter('faltas')}
                className={`px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-lg sm:rounded-xl text-[11px] sm:text-xs transition-all cursor-pointer flex items-center gap-1 ${
                  historyFilter === 'faltas'
                    ? 'bg-[#96183c] text-white shadow-xs'
                    : isLightTheme
                      ? 'text-slate-600 hover:bg-rose-50'
                      : 'text-slate-400 hover:bg-white/10'
                }`}
              >
                <span>Faltas</span>
                {faltasCount > 0 ? (
                  <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-white text-[#96183c] font-black font-mono">
                    {faltasCount}
                  </span>
                ) : (
                  <span className="text-[10px] opacity-75 font-mono font-normal">(0)</span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setHistoryFilter('atrasos')}
                className={`px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-lg sm:rounded-xl text-[11px] sm:text-xs transition-all cursor-pointer flex items-center gap-1 ${
                  historyFilter === 'atrasos'
                    ? isLightTheme
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'bg-white/20 text-white'
                    : isLightTheme
                      ? 'text-slate-600 hover:bg-slate-200/60'
                      : 'text-slate-400 hover:bg-white/10'
                }`}
              >
                <span>Atrasos / Saídas</span>
                <span className="text-[10px] opacity-75 font-mono font-normal">({atrasosCount})</span>
              </button>

              <button
                type="button"
                onClick={() => setHistoryFilter('justificados')}
                className={`px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-lg sm:rounded-xl text-[11px] sm:text-xs transition-all cursor-pointer flex items-center gap-1 ${
                  historyFilter === 'justificados'
                    ? isLightTheme
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'bg-white/20 text-white'
                    : isLightTheme
                      ? 'text-slate-600 hover:bg-slate-200/60'
                      : 'text-slate-400 hover:bg-white/10'
                }`}
              >
                <span>Justificados</span>
                <span className="text-[10px] opacity-75 font-mono font-normal">({justificadosCount})</span>
              </button>
            </div>

            {/* Content List */}
            <div className="p-3 sm:p-5 overflow-y-auto overflow-x-hidden space-y-2 sm:space-y-2.5 flex-1 custom-scrollbar">
              {/* Banner discreto apenas quando houver faltas ainda não justificadas */}
              {pendingUnjustifiedAbsencesCount > 0 && historyFilter !== 'presencas' && (
                <div className={`p-3 sm:p-3.5 rounded-xl sm:rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 text-xs ${
                  isLightTheme
                    ? 'bg-rose-50/70 border-rose-200 text-rose-900'
                    : 'bg-rose-500/10 border-rose-500/25 text-rose-200'
                }`}>
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-[#96183c] shrink-0" />
                    <div>
                      <p className="font-bold text-[11px] sm:text-xs">
                        Você possui {pendingUnjustifiedAbsencesCount} {pendingUnjustifiedAbsencesCount === 1 ? 'ausência pendente de justificativa' : 'ausências pendentes de justificativa'}.
                      </p>
                      <p className="text-[10px] sm:text-[11px] opacity-80">
                        Envie seu atestado médico ou declaração para análise e homologação do gestor.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const firstPending = occurrences.find(o => o.type === 'falta' && o.canJustify) || occurrences.find(o => o.canJustify);
                      if (firstPending && onOpenJustificationModal) {
                        setIsHistoryOpen(false);
                        onOpenJustificationModal(
                          firstPending.shiftId,
                          firstPending.date,
                          firstPending.type === 'falta' ? 'absence' : (firstPending.delayInfo?.kind || 'delay'),
                          firstPending.delayInfo?.minutes
                        );
                      } else if (onOpenJustificationModal) {
                        setIsHistoryOpen(false);
                        onOpenJustificationModal();
                      }
                    }}
                    className={`w-full sm:w-auto px-3 py-1.5 rounded-xl border text-[11px] sm:text-xs font-bold transition-all cursor-pointer shrink-0 text-center ${
                      isLightTheme
                        ? 'border-rose-300 bg-white hover:bg-rose-100 text-rose-800'
                        : 'border-rose-500/40 bg-rose-500/15 hover:bg-rose-500/25 text-rose-200'
                    }`}
                  >
                    Justificar Agora →
                  </button>
                </div>
              )}

              {isLoadingPunches ? (
                <div className="text-center py-12 text-xs text-slate-400 font-medium space-y-2">
                  <div className="w-6 h-6 border-2 border-[#96183c] border-t-transparent rounded-full animate-spin mx-auto" />
                  <p>Carregando registros de ponto do banco de dados...</p>
                </div>
              ) : filteredOccurrences && filteredOccurrences.length > 0 ? (
                filteredOccurrences.map((item) => {
                  const isEntrada = item.title.toLowerCase().startsWith('entrada');
                  const isFalta = item.type === 'falta';
                  const isAtraso = Boolean(item.delayInfo);
                  const isDelayJustified = item.delayInfo?.isJustified;
                  const deviationKind = item.delayInfo?.kind || 'delay';
                  const deviationBadgeText = deviationKind === 'early_entry'
                    ? (isDelayJustified ? `Entrada antecipada justificada (-${item.delayInfo?.minutes}m)` : `Entrada antecipada (-${item.delayInfo?.minutes}m)`)
                    : deviationKind === 'early_leave'
                      ? (isDelayJustified ? `Saída antecipada justificada (-${item.delayInfo?.minutes}m)` : `Saída antecipada (-${item.delayInfo?.minutes}m)`)
                      : deviationKind === 'overtime'
                        ? (isDelayJustified ? `Hora extra homologada (+${item.delayInfo?.minutes}m)` : item.delayInfo?.justificationStatus === 'pending' ? `Hora extra em análise (+${item.delayInfo?.minutes}m)` : `Saída após o horário (+${item.delayInfo?.minutes}m)`)
                        : deviationKind === 'forgetfulness'
                          ? (isDelayJustified ? `Esquecimento homologado` : item.delayInfo?.justificationStatus === 'pending' ? `Esquecimento em análise` : `Esquecimento de ponto`)
                          : (isDelayJustified ? `Atraso justificado (-${item.delayInfo?.minutes}m)` : item.delayInfo?.justificationStatus === 'pending' ? `Atraso em análise (-${item.delayInfo?.minutes}m)` : `Atraso (-${item.delayInfo?.minutes}m)`);

                  return (
                    <div
                      key={item.id}
                      className={`p-3 sm:p-3.5 rounded-xl sm:rounded-2xl border transition-all duration-200 ${
                        isFalta
                          ? isLightTheme
                            ? 'bg-rose-50/30 border-rose-200/80 hover:border-rose-300 shadow-xs'
                            : 'bg-rose-500/5 border-rose-500/20 hover:border-rose-500/30 shadow-sm'
                          : isLightTheme
                            ? 'bg-white border-slate-200 hover:border-slate-300 shadow-xs'
                            : 'bg-white/[0.04] border-white/10 hover:border-white/15 shadow-sm'
                      }`}
                    >
                      {/* Linha 1: ● Entrada/Saída/Falta e Data */}
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className="flex items-center gap-1.5 text-xs sm:text-sm font-black truncate"
                          style={{
                            color: isFalta
                              ? (isLightTheme ? '#881337' : '#fda4af')
                              : isEntrada
                                ? (isLightTheme ? '#064e3b' : '#6ee7b7')
                                : (isLightTheme ? '#881337' : '#fda4af')
                          }}
                        >
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{
                              backgroundColor: isFalta
                                ? '#e11d48'
                                : isEntrada
                                  ? '#10b981'
                                  : '#f43f5e'
                            }}
                          />
                          {item.title}
                        </span>

                        <span
                          className="text-[10px] sm:text-[11px] font-semibold px-2 py-0.5 rounded-md font-mono shrink-0"
                          style={{
                            backgroundColor: isLightTheme ? '#f1f5f9' : 'rgba(255,255,255,0.08)',
                            color: isLightTheme ? '#475569' : '#cbd5e1',
                          }}
                        >
                          {item.dateFormatted}
                        </span>
                      </div>

                      {/* Linha 2: Badges de Status (Atraso/Antecipação/Hora Extra, GPS, Justificativa) e Botão Justificar */}
                      <div className="flex items-center gap-1.5 flex-wrap mt-2">
                        {/* Badge de Desvio de Horário se aplicável */}
                        {isAtraso && (
                          <span
                            className="text-[10px] sm:text-[11px] px-2 py-0.5 rounded-full font-black border shadow-xs shrink-0"
                            style={
                              isDelayJustified
                                ? isLightTheme
                                  ? { backgroundColor: '#f1f5f9', color: '#475569', borderColor: '#cbd5e1' }
                                  : { backgroundColor: 'rgba(255, 255, 255, 0.08)', color: '#cbd5e1', borderColor: 'rgba(255, 255, 255, 0.15)' }
                                : deviationKind === 'overtime'
                                  ? isLightTheme
                                    ? { backgroundColor: '#dcfce7', color: '#166534', borderColor: '#86efac' }
                                    : { backgroundColor: 'rgba(16, 185, 129, 0.2)', color: '#a7f3d0', borderColor: 'rgba(16, 185, 129, 0.4)' }
                                  : deviationKind === 'forgetfulness'
                                    ? isLightTheme
                                      ? { backgroundColor: '#f3e8ff', color: '#6b21a8', borderColor: '#d8b4fe' }
                                      : { backgroundColor: 'rgba(168, 85, 247, 0.2)', color: '#e9d5ff', borderColor: 'rgba(168, 85, 247, 0.4)' }
                                    : isLightTheme
                                      ? { backgroundColor: '#fef3c7', color: '#78350f', borderColor: '#fcd34d' }
                                      : { backgroundColor: 'rgba(245, 158, 11, 0.25)', color: '#fde68a', borderColor: 'rgba(245, 158, 11, 0.4)' }
                            }
                          >
                            {deviationBadgeText}
                          </span>
                        )}

                        {/* Badge de GPS / Ausente / Justificado */}
                        <span
                          className="text-[10px] sm:text-[11px] px-2 py-0.5 rounded-full font-black border shadow-xs shrink-0"
                          style={
                            isFalta
                              ? item.absenceStatus === 'pending'
                                ? isLightTheme
                                  ? { backgroundColor: '#fef3c7', color: '#78350f', borderColor: '#fcd34d' }
                                  : { backgroundColor: 'rgba(245, 158, 11, 0.2)', color: '#fde68a', borderColor: 'rgba(245, 158, 11, 0.35)' }
                                : isLightTheme
                                  ? { backgroundColor: '#ffe4e6', color: '#9f1239', borderColor: '#fecdd3' }
                                  : { backgroundColor: 'rgba(225, 29, 72, 0.25)', color: '#fda4af', borderColor: 'rgba(225, 29, 72, 0.4)' }
                              : item.type === 'justificado'
                                ? isLightTheme
                                  ? { backgroundColor: '#e0f2fe', color: '#0369a1', borderColor: '#bae6fd' }
                                  : { backgroundColor: 'rgba(14, 165, 233, 0.25)', color: '#7dd3fc', borderColor: 'rgba(14, 165, 233, 0.4)' }
                                : item.isGpsOk
                                  ? isLightTheme
                                    ? { backgroundColor: '#dcfce7', color: '#064e3b', borderColor: '#86efac' }
                                    : { backgroundColor: 'rgba(16, 185, 129, 0.25)', color: '#a7f3d0', borderColor: 'rgba(16, 185, 129, 0.4)' }
                                  : isLightTheme
                                    ? { backgroundColor: '#fef3c7', color: '#78350f', borderColor: '#fcd34d' }
                                    : { backgroundColor: 'rgba(245, 158, 11, 0.25)', color: '#fde68a', borderColor: 'rgba(245, 158, 11, 0.4)' }
                          }
                        >
                          {isFalta
                            ? (item.badgeText || 'Ausente')
                            : item.type === 'justificado'
                              ? 'Justificado'
                              : (item.isGpsOk ? 'GPS OK' : 'Fora do Raio')
                          }
                        </span>

                        {/* Ação de Justificar (Falta, Atraso, Entrada Antecipada, Saída Antecipada ou Hora Extra) */}
                        {item.canJustify && onOpenJustificationModal && (
                          <button
                            type="button"
                            onClick={() => {
                              setIsHistoryOpen(false);
                              onOpenJustificationModal(
                                item.shiftId,
                                item.date,
                                isFalta ? 'absence' : (item.delayInfo?.kind || 'delay'),
                                item.delayInfo?.minutes
                              );
                            }}
                            className={`ml-auto px-2.5 sm:px-3 py-1 rounded-lg sm:rounded-xl font-bold text-[11px] sm:text-xs transition-all cursor-pointer shadow-xs flex items-center gap-1 shrink-0 ${
                              isFalta
                                ? 'bg-[#96183c] hover:bg-[#b32047] text-white'
                                : isLightTheme
                                  ? 'bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300'
                                  : 'bg-white/10 hover:bg-white/20 text-white border border-white/15'
                            }`}
                            title={
                              isFalta
                                ? 'Enviar justificativa/atestado para esta falta'
                                : deviationKind === 'early_entry'
                                  ? 'Enviar justificativa para entrada antecipada'
                                  : deviationKind === 'early_leave'
                                    ? 'Enviar justificativa para saída antecipada'
                                    : deviationKind === 'overtime'
                                      ? 'Justificar saída tardia (Hora extra ou Esquecimento)'
                                      : 'Enviar justificativa para este atraso'
                            }
                          >
                            <FileText className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                            <span>Justificar</span>
                          </button>
                        )}
                        {item.delayInfo?.justificationStatus === 'approved' && (
                          <span className="ml-auto inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Justificado</span>
                          </span>
                        )}
                        {(item.delayInfo?.justificationStatus === 'pending' || (!item.delayInfo && item.absenceStatus === 'pending')) && (
                          <span className="ml-auto inline-flex items-center gap-1 text-[11px] font-bold text-amber-600 dark:text-amber-400">
                            <Clock className="w-3.5 h-3.5" />
                            <span>Em análise</span>
                          </span>
                        )}
                        {item.delayInfo?.justificationStatus === 'rejected' && (
                          <span className="ml-auto inline-flex items-center gap-1 text-[11px] font-bold text-rose-600 dark:text-rose-400">
                            <AlertCircle className="w-3.5 h-3.5" />
                            <span>Não abonado</span>
                          </span>
                        )}
                      </div>

                      {/* Linha 3: Endereço e observação */}
                      {item.subtitle && (
                        <p
                          className="text-[11px] sm:text-xs font-medium mt-1.5 break-words line-clamp-2"
                          style={{ color: isLightTheme ? '#475569' : '#94a3b8' }}
                        >
                          {item.subtitle}
                        </p>
                      )}
                    </div>
                  );
                })
              ) : (
                <div className="text-center py-12 sm:py-14 text-xs text-slate-400 font-medium space-y-1">
                  <FileCheck className="w-8 h-8 text-slate-400/50 mx-auto mb-2 stroke-[1.5]" />
                  <p className="font-bold text-slate-600 dark:text-slate-300 text-xs sm:text-sm">
                    Nenhum registro encontrado para este filtro.
                  </p>
                  <p className="text-[10px] sm:text-[11px] text-slate-400">
                    {historyFilter === 'faltas'
                      ? 'Você não possui faltas pendentes.'
                      : historyFilter === 'atrasos'
                        ? 'Nenhum atraso registrado.'
                        : 'Nenhum registro para exibir no momento.'}
                  </p>
                </div>
              )}
            </div>

            {/* Footer (Responsivo Mobile) */}
            <div className={`px-4 sm:px-6 py-3 sm:py-3.5 border-t flex flex-col sm:flex-row items-center justify-between gap-2.5 text-xs text-slate-500 dark:text-slate-400 ${
              isLightTheme ? 'bg-white border-slate-200' : 'bg-white/[0.03] border-white/10'
            }`}>
              <div className="flex items-center gap-2 self-start sm:self-auto">
                <span className="text-[10.5px] sm:text-[11.5px] font-medium">
                  Conforme Portaria MTP 671/2021 • Registro Digital Seguro
                </span>
              </div>
              <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                {onOpenJustificationModal && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsHistoryOpen(false);
                      onOpenJustificationModal();
                    }}
                    className="flex-1 sm:flex-initial text-center justify-center px-3 py-2 rounded-xl border border-slate-300 dark:border-white/20 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 font-bold text-xs transition-all cursor-pointer"
                  >
                    + Nova Justificativa
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsHistoryOpen(false)}
                  className="flex-1 sm:flex-initial text-center justify-center px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white dark:bg-white/15 dark:hover:bg-white/25 font-bold text-xs transition-all cursor-pointer shadow-xs"
                >
                  Fechar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Extrato do Meu Banco de Horas */}
      {isTimeBankModalOpen && myTimeBankSummary && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs"
          onClick={() => setIsTimeBankModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-xl rounded-3xl border shadow-2xl overflow-hidden flex flex-col max-h-[85vh] ${
              isLightTheme ? 'bg-white border-slate-200 text-slate-900' : 'bg-[#12141a] border-white/10 text-white'
            }`}
          >
            <div className={`p-5 border-b flex items-center justify-between gap-3 ${isLightTheme ? 'border-slate-200' : 'border-white/10'}`}>
              <div>
                <h3 className="text-base font-black">Extrato — Meu Banco de Horas</h3>
                <p className={`text-xs ${isLightTheme ? 'text-slate-500' : 'text-slate-400'}`}>
                  Saldo atual: <strong className="font-mono">{formatSignedMinutes(myTimeBankSummary.balanceMinutes)}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsTimeBankModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-2.5 flex-1">
              {myTimeBankSummary.movements.length === 0 ? (
                <div className="text-center py-8 text-xs text-slate-400">
                  Nenhuma movimentação registrada no Banco de Horas até o momento.
                </div>
              ) : (
                myTimeBankSummary.movements.map((mov) => (
                  <div
                    key={mov.id}
                    className={`p-3.5 rounded-2xl border flex items-center justify-between gap-3 ${
                      isLightTheme ? 'bg-slate-50 border-slate-200' : 'bg-white/[0.03] border-white/10'
                    }`}
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-bold">{classifyTimeBankMovementLabel(mov.type)}</span>
                        <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${isLightTheme ? 'bg-slate-200 text-slate-700' : 'bg-white/10 text-slate-300'}`}>
                          {formatDateBR(mov.referenceDate)}
                        </span>
                        {mov.destination && (
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#F59242]/15 text-[#F59242]">
                            {formatOvertimeDestinationLabel(mov.destination)}
                          </span>
                        )}
                      </div>
                      <p className={`text-[11px] truncate ${isLightTheme ? 'text-slate-600' : 'text-slate-400'}`}>
                        {mov.reason || 'Apuração automática do espelho de ponto'}
                      </p>
                      {mov.expiresAt && (
                        <span className="text-[10px] font-mono text-slate-400 block">
                          Vencimento: {formatDateBR(mov.expiresAt)}
                        </span>
                      )}
                    </div>
                    <span
                      className={`font-mono font-black text-sm shrink-0 ${
                        mov.minutes >= 0 ? 'text-emerald-500' : 'text-rose-500'
                      }`}
                    >
                      {formatSignedMinutes(mov.minutes)}
                    </span>
                  </div>
                ))
              )}
            </div>

            <div className={`p-4 border-t flex items-center justify-end ${isLightTheme ? 'border-slate-200' : 'border-white/10'}`}>
              <button
                type="button"
                onClick={() => setIsTimeBankModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-white/15 text-white text-xs font-bold cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};