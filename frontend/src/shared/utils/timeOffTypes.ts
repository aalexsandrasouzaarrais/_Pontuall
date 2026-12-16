import { TimeOffCategory } from '@/types';

export type TimeOffGroup = 'folga' | 'ferias' | 'licenca';

export interface TimeOffTypeMeta {
  id: TimeOffCategory;
  label: string;
  shortLabel: string;
  group: TimeOffGroup;
  groupLabel: string;
  defaultDays: number;
  quickDurations: number[];
  recommendsDocument: boolean;
  legalHint: string;
}

export const TIME_OFF_TYPE_LIST: readonly TimeOffTypeMeta[] = [
  {
    id: 'folga_compensatoria',
    label: 'Folga Compensatória (Banco de Horas)',
    shortLabel: 'Folga Compensatória',
    group: 'folga',
    groupLabel: 'Folga',
    defaultDays: 1,
    quickDurations: [1, 2, 3],
    recommendsDocument: false,
    legalHint: 'Compensação de saldo positivo em banco de horas ou acordo de compensação.',
  },
  {
    id: 'day_off',
    label: 'Day Off',
    shortLabel: 'Day Off',
    group: 'folga',
    groupLabel: 'Folga',
    defaultDays: 1,
    quickDurations: [1, 2],
    recommendsDocument: false,
    legalHint: 'Folga concedida por benefício interno (ex.: aniversário ou meta atingida).',
  },
  {
    id: 'ferias',
    label: 'Férias',
    shortLabel: 'Férias',
    group: 'ferias',
    groupLabel: 'Férias',
    defaultDays: 15,
    quickDurations: [5, 10, 15, 20, 30],
    recommendsDocument: false,
    legalHint: 'Descanso anual remunerado (integral de 30 dias ou fracionado conforme CLT).',
  },
  {
    id: 'licenca_maternidade',
    label: 'Licença Maternidade',
    shortLabel: 'Lic. Maternidade',
    group: 'licenca',
    groupLabel: 'Licença',
    defaultDays: 120,
    quickDurations: [120, 180],
    recommendsDocument: true,
    legalHint: '120 dias pela CLT ou 180 dias pelo Programa Empresa Cidadã. Recomenda atestado/certidão.',
  },
  {
    id: 'licenca_paternidade',
    label: 'Licença Paternidade',
    shortLabel: 'Lic. Paternidade',
    group: 'licenca',
    groupLabel: 'Licença',
    defaultDays: 5,
    quickDurations: [5, 20],
    recommendsDocument: true,
    legalHint: '5 dias pela CLT/CF ou 20 dias pelo Programa Empresa Cidadã. Recomenda certidão.',
  },
  {
    id: 'licenca_medica',
    label: 'Licença Médica / Afastamento INSS',
    shortLabel: 'Licença Médica',
    group: 'licenca',
    groupLabel: 'Licença',
    defaultDays: 15,
    quickDurations: [3, 5, 15, 30, 60],
    recommendsDocument: true,
    legalHint: 'Afastamento clínico por múltiplos dias ou encaminhamento ao INSS. Recomenda laudo/atestado.',
  },
  {
    id: 'licenca_casamento',
    label: 'Licença Casamento (Gala)',
    shortLabel: 'Lic. Casamento',
    group: 'licenca',
    groupLabel: 'Licença',
    defaultDays: 3,
    quickDurations: [3, 5],
    recommendsDocument: true,
    legalHint: 'Art. 473, II CLT — mínimo de 3 dias consecutivos em virtude de casamento.',
  },
  {
    id: 'licenca_luto',
    label: 'Licença Luto (Nojo)',
    shortLabel: 'Licença Luto',
    group: 'licenca',
    groupLabel: 'Licença',
    defaultDays: 2,
    quickDurations: [2, 3, 5],
    recommendsDocument: true,
    legalHint: 'Art. 473, I CLT — falecimento de familiar próximo (cônjuge, ascendente, descendente, irmão).',
  },
  {
    id: 'folga_eleitoral',
    label: 'Folga Eleitoral (TRE / Mesário)',
    shortLabel: 'Folga Eleitoral',
    group: 'folga',
    groupLabel: 'Folga',
    defaultDays: 2,
    quickDurations: [1, 2, 4],
    recommendsDocument: true,
    legalHint: 'Lei 9.504/97 — dois dias de folga para cada dia trabalhado à Justiça Eleitoral.',
  },
  {
    id: 'doacao_sangue',
    label: 'Doação de Sangue',
    shortLabel: 'Doação de Sangue',
    group: 'folga',
    groupLabel: 'Folga',
    defaultDays: 1,
    quickDurations: [1],
    recommendsDocument: true,
    legalHint: 'Art. 473, IV CLT — 1 dia a cada 12 meses de trabalho com comprovante do hemocentro.',
  },
  {
    id: 'licenca_nao_remunerada',
    label: 'Licença Não Remunerada',
    shortLabel: 'Lic. Não Remun.',
    group: 'licenca',
    groupLabel: 'Licença',
    defaultDays: 15,
    quickDurations: [5, 15, 30, 60],
    recommendsDocument: false,
    legalHint: 'Suspensão temporária acordada entre colaborador e organização sem vencimentos.',
  },
  {
    id: 'abono_gestor',
    label: 'Dispensa / Recesso / Emenda',
    shortLabel: 'Dispensa / Recesso',
    group: 'folga',
    groupLabel: 'Folga',
    defaultDays: 1,
    quickDurations: [1, 2, 3, 5],
    recommendsDocument: false,
    legalHint: 'Dispensa remunerada ou emenda/recesso concedido pela gestão ou empresa.',
  },
  {
    id: 'outros',
    label: 'Outro Afastamento / Folga',
    shortLabel: 'Outro Afastamento',
    group: 'folga',
    groupLabel: 'Folga',
    defaultDays: 1,
    quickDurations: [1, 2, 5, 10],
    recommendsDocument: false,
    legalHint: 'Afastamentos por convenção coletiva (acompanhamento de dependente, prova/vestibular etc.).',
  },
] as const;

export const VALID_TIME_OFF_CATEGORIES: readonly TimeOffCategory[] = TIME_OFF_TYPE_LIST.map((t) => t.id);

const TIME_OFF_META_MAP: Record<TimeOffCategory, TimeOffTypeMeta> = TIME_OFF_TYPE_LIST.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<TimeOffCategory, TimeOffTypeMeta>
);

export function resolveTimeOffCategory(raw?: string | null): TimeOffCategory {
  const clean = String(raw || '').trim().toLowerCase();
  if ((VALID_TIME_OFF_CATEGORIES as readonly string[]).includes(clean)) {
    return clean as TimeOffCategory;
  }
  return 'folga_compensatoria';
}

export function getTimeOffTypeMeta(raw?: string | null): TimeOffTypeMeta {
  return TIME_OFF_META_MAP[resolveTimeOffCategory(raw)];
}

export function normalizeIsoDatePart(raw?: string | null): string {
  const clean = String(raw || '').trim();
  const isoMatch = clean.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoMatch) return isoMatch[1];
  const brMatch = clean.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (brMatch) return `${brMatch[3]}-${brMatch[2]}-${brMatch[1]}`;
  return '';
}

export function isDateWithinTimeOffPeriod(
  dateIso: string,
  startDate?: string | null,
  endDate?: string | null
): boolean {
  const target = normalizeIsoDatePart(dateIso);
  const start = normalizeIsoDatePart(startDate);
  const end = normalizeIsoDatePart(endDate) || start;
  if (!target || !start || end < start) return false;
  return target >= start && target <= end;
}
