import { OvertimeDestination, OvertimePolicy } from '@/types';
import { isDirectionalForgetfulnessMatch } from './attendanceUtils';
import { normalizeDateToISO } from './dateUtils';

export const CLT_PER_PUNCH_TOLERANCE_MIN = 5;
export const CLT_DAILY_TOLERANCE_MIN = 10;
export const CLT_DAILY_OVERTIME_CAP_MIN = 120;
export const DEFAULT_TIME_BANK_EXPIRY_MONTHS = 6;

export interface ParsedShiftDecisionNotes {
  isOvertimeHomologated: boolean;
  destination?: OvertimeDestination;
  isOvertimeAdjusted: boolean;
  isForgetfulnessExit: boolean;
  isForgetfulnessEntry: boolean;
  isDelayAbonado: boolean;
  isDelayDebited: boolean;
  isEarlyLeaveAbonado: boolean;
  isEarlyLeaveDebited: boolean;
}

/**
 * Determina o percentual adicional padrão CLT para uma data:
 * Domingo (ou feriado explícito) => 100%; Segunda a Sábado => 50%.
 */
export function resolveOvertimeRatePercent(dateIso?: string, isHoliday: boolean = false): 50 | 100 {
  if (isHoliday) return 100;
  const iso = normalizeDateToISO(dateIso);
  if (!iso) return 50;
  const parts = iso.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return 50;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  if (Number.isNaN(dt.getTime())) return 50;
  return dt.getUTCDay() === 0 ? 100 : 50;
}

/**
 * Resolve o destino padrão de hora extra com base na política e dia da semana.
 */
export function resolveDefaultOvertimeDestination(
  dateIso?: string,
  policy: OvertimePolicy = 'hibrido',
  isHoliday: boolean = false
): OvertimeDestination {
  if (policy === 'pagamento') {
    return resolveOvertimeRatePercent(dateIso, isHoliday) === 100
      ? 'pagamento_100'
      : 'pagamento_50';
  }
  return 'banco_horas';
}

export function exceedsCltDailyOvertimeCap(overtimeMinutes: number): boolean {
  return overtimeMinutes > CLT_DAILY_OVERTIME_CAP_MIN;
}

export function formatOvertimeDestinationLabel(destination?: OvertimeDestination): string {
  switch (destination) {
    case 'banco_horas':
      return 'Banco de Horas';
    case 'pagamento_50':
      return 'Pagar em Folha (+50%)';
    case 'pagamento_100':
      return 'Pagar em Folha (+100%)';
    default:
      return 'Pendente';
  }
}

export function formatOvertimeDestinationShort(destination?: OvertimeDestination): string {
  switch (destination) {
    case 'banco_horas':
      return 'Banco';
    case 'pagamento_50':
      return 'Folha +50%';
    case 'pagamento_100':
      return 'Folha +100%';
    default:
      return 'Pendente';
  }
}

/**
 * Gera a tag canônica de homologação de hora extra gravada em Des_Observacoes.
 * Todas começam com "[HOMOLOGADO GESTOR: Hora Extra" para manter 100% de retrocompatibilidade.
 */
export function buildOvertimeHomologationTag(destination: OvertimeDestination): string {
  switch (destination) {
    case 'pagamento_50':
      return '[HOMOLOGADO GESTOR: Hora Extra -> Folha 50%]';
    case 'pagamento_100':
      return '[HOMOLOGADO GESTOR: Hora Extra -> Folha 100%]';
    case 'banco_horas':
    default:
      return '[HOMOLOGADO GESTOR: Hora Extra -> Banco de Horas]';
  }
}

/**
 * Extrai decisões do gestor e flags de esquecimento a partir das observações do turno.
 * Corrige o antigo descompasso entre "[HOMOLOGADO GESTOR: Aprovado para Banco de Horas]" e o analytics.
 */
export function parseOvertimeStatusFromNotes(notes?: string): ParsedShiftDecisionNotes {
  const raw = String(notes || '');
  const lower = raw.toLowerCase();

  const hasLegacyBancoTag = raw.includes('[HOMOLOGADO GESTOR: Aprovado para Banco de Horas]');
  const isOvertimeHomologated =
    raw.includes('[HOMOLOGADO GESTOR: Hora Extra') ||
    hasLegacyBancoTag ||
    raw.includes('[ABONO GESTOR: HE');

  let destination: OvertimeDestination | undefined;
  if (isOvertimeHomologated) {
    if (/Folha\s*100%/i.test(raw) || /HE\s*100%/i.test(raw)) {
      destination = 'pagamento_100';
    } else if (/Folha\s*50%/i.test(raw) || /HE\s*50%/i.test(raw)) {
      destination = 'pagamento_50';
    } else {
      destination = 'banco_horas';
    }
  }

  const isOvertimeAdjusted =
    raw.includes('AJUSTE GESTOR: Ajustado') ||
    raw.includes('Hora Extra Não Homologada') ||
    raw.includes('AJUSTE GESTOR: Ajuste aplicado');

  const hasForgetfulness = lower.includes('esquecimento');
  const isForgetfulnessExit = hasForgetfulness && isDirectionalForgetfulnessMatch(raw, 'exit');
  const isForgetfulnessEntry = hasForgetfulness && isDirectionalForgetfulnessMatch(raw, 'entry');

  const isDelayAbonado =
    raw.includes('[ABONO GESTOR: Atraso') ||
    raw.includes('Esquecimento de Entrada Homologado');
  const isDelayDebited = raw.includes('Débito de Atraso Confirmado');

  const isEarlyLeaveAbonado = raw.includes('[ABONO GESTOR: Saída Antecipada');
  const isEarlyLeaveDebited = raw.includes('Saída Antecipada Não Abonada');

  return {
    isOvertimeHomologated,
    destination,
    isOvertimeAdjusted,
    isForgetfulnessExit,
    isForgetfulnessEntry,
    isDelayAbonado,
    isDelayDebited,
    isEarlyLeaveAbonado,
    isEarlyLeaveDebited,
  };
}

/**
 * Remove tags anteriores de decisão de hora extra antes de gravar nova homologação ou ajuste.
 */
export function stripOvertimeDecisionTags(notes?: string): string {
  return String(notes || '')
    .replace(/\|?\s*\[HOMOLOGADO GESTOR:\s*(?:Hora Extra[^\]]*|Aprovado para Banco de Horas)\]/gi, '')
    .replace(/\|?\s*\[ABONO GESTOR:\s*HE[^\]]*\]/gi, '')
    .replace(/\|?\s*\[AJUSTE GESTOR:\s*(?:Ajustado[^\]]*|Hora Extra Não Homologada[^\]]*|Ajuste aplicado[^\]]*)\]/gi, '')
    .replace(/^\s*\|\s*|\s*\|\s*$/g, '')
    .replace(/\s*\|\s*\|\s*/g, ' | ')
    .trim();
}
