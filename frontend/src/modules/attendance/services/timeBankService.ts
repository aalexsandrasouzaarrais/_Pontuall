import { supabase } from '@/shared/services/supabase';
import {
  OvertimeDestination,
  OvertimePolicy,
  TimeBankMovement,
  TimeBankMovementType,
} from '@/types';
import { normalizeDateToISO } from '@/shared/utils/dateUtils';

function isValidUuid(id?: string | null): boolean {
  if (!id) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}

let hasWarnedMissingTable = false;

function isMissingTableOrColumnError(error: any): boolean {
  const code = String(error?.code || '');
  const msg = String(error?.message || '');
  return (
    code === '42P01' ||
    code === '42703' ||
    code === 'PGRST205' ||
    /TAB_Banco_Horas_Movimento|Tpo_Politica_Hora_Extra|Num_Prazo_Banco_Meses|does not exist/i.test(
      msg
    )
  );
}

function mapRowToMovement(row: any): TimeBankMovement {
  return {
    id: row.Idf_Movimento || row.id,
    companyId: row.Idf_Empresa || undefined,
    employeeId: row.Idf_Colaborador,
    shiftId: row.Idf_Turno || undefined,
    requestId: row.Idf_Solicitacao || undefined,
    referenceDate: normalizeDateToISO(row.Dta_Referencia) || String(row.Dta_Referencia || '').slice(0, 10),
    type: row.Tpo_Movimento as TimeBankMovementType,
    minutes: Number(row.Num_Minutos) || 0,
    destination: (row.Tpo_Destino_He as OvertimeDestination) || undefined,
    multiplier: row.Num_Fator_Multiplicador !== undefined ? Number(row.Num_Fator_Multiplicador) : 1,
    expiresAt: row.Dta_Vencimento ? normalizeDateToISO(row.Dta_Vencimento) : undefined,
    reason: row.Des_Motivo || undefined,
    createdById: row.Idf_Criado_Por || undefined,
    createdAt: row.Dta_Criacao || undefined,
    isSynthetic: false,
  };
}

export async function getTimeBankMovementsSupabase(
  employeeIds: string[],
  companyId?: string
): Promise<TimeBankMovement[]> {
  try {
    const validIds = Array.from(new Set((employeeIds || []).filter(isValidUuid)));
    if (validIds.length === 0) return [];

    let query = supabase
      .from('TAB_Banco_Horas_Movimento')
      .select('*')
      .in('Idf_Colaborador', validIds)
      .order('Dta_Referencia', { ascending: false })
      .order('Dta_Criacao', { ascending: false });

    if (isValidUuid(companyId)) {
      query = query.or(`Idf_Empresa.eq.${companyId},Idf_Empresa.is.null`);
    }

    const { data, error } = await query;
    if (error) {
      if (isMissingTableOrColumnError(error)) {
        if (!hasWarnedMissingTable) {
          hasWarnedMissingTable = true;
          console.warn(
            '[BancoHoras] Tabela TAB_Banco_Horas_Movimento ainda não criada no Supabase. Execute backend/scripts/16_banco_horas_e_hora_extra.sql.'
          );
        }
        return [];
      }
      console.warn('[BancoHoras] Aviso ao buscar TAB_Banco_Horas_Movimento:', error.message);
      return [];
    }

    return (data || []).map(mapRowToMovement);
  } catch (err: any) {
    console.warn('[BancoHoras] Erro ao consultar movimentos:', err?.message || err);
    return [];
  }
}

export type CreateTimeBankMovementInput = Omit<
  TimeBankMovement,
  'id' | 'createdAt' | 'isSynthetic'
>;

export async function createTimeBankMovementSupabase(
  input: CreateTimeBankMovementInput
): Promise<TimeBankMovement | null> {
  const localFallback: TimeBankMovement = {
    id: `local-tb-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    ...input,
    referenceDate: normalizeDateToISO(input.referenceDate) || input.referenceDate,
    expiresAt: input.expiresAt ? normalizeDateToISO(input.expiresAt) : undefined,
    createdAt: new Date().toISOString(),
    isSynthetic: false,
  };

  if (!isValidUuid(input.employeeId)) {
    return localFallback;
  }

  try {
    const payload: Record<string, any> = {
      Idf_Empresa: isValidUuid(input.companyId) ? input.companyId : null,
      Idf_Colaborador: input.employeeId,
      Idf_Turno: isValidUuid(input.shiftId) ? input.shiftId : null,
      Idf_Solicitacao: isValidUuid(input.requestId) ? input.requestId : null,
      Dta_Referencia: normalizeDateToISO(input.referenceDate) || input.referenceDate,
      Tpo_Movimento: input.type,
      Num_Minutos: Math.trunc(Number(input.minutes) || 0),
      Tpo_Destino_He: input.destination || null,
      Num_Fator_Multiplicador:
        input.multiplier !== undefined ? Number(input.multiplier) : 1.0,
      Dta_Vencimento: input.expiresAt ? normalizeDateToISO(input.expiresAt) || null : null,
      Des_Motivo: input.reason || null,
      Idf_Criado_Por: isValidUuid(input.createdById) ? input.createdById : null,
    };

    const { data, error } = await supabase
      .from('TAB_Banco_Horas_Movimento')
      .insert(payload)
      .select('*')
      .single();

    if (error) {
      if (error.code === '23505') {
        // Movimento já registrado de forma idempotente para o mesmo turno/solicitação e tipo
        return null;
      }
      if (isMissingTableOrColumnError(error)) {
        if (!hasWarnedMissingTable) {
          hasWarnedMissingTable = true;
          console.warn(
            '[BancoHoras] Tabela TAB_Banco_Horas_Movimento ausente. Operando com estado em memória até executar backend/scripts/16_banco_horas_e_hora_extra.sql.'
          );
        }
        return localFallback;
      }
      console.warn('[BancoHoras] Erro ao gravar movimento no Supabase:', error.message);
      return localFallback;
    }

    return data ? mapRowToMovement(data) : localFallback;
  } catch (err: any) {
    console.warn('[BancoHoras] Exceção ao gravar movimento:', err?.message || err);
    return localFallback;
  }
}

export async function updateEmployeeOvertimePolicySupabase(
  employeeId: string,
  policy: OvertimePolicy,
  expiryMonths?: number
): Promise<boolean> {
  if (!isValidUuid(employeeId)) return true;
  try {
    const payload: Record<string, any> = {
      Tpo_Politica_Hora_Extra: policy,
    };
    if (expiryMonths !== undefined) {
      payload.Num_Prazo_Banco_Meses = Math.max(1, Math.min(12, Math.trunc(expiryMonths)));
    }

    const { error } = await supabase
      .from('TAB_Colaborador')
      .update(payload)
      .eq('Idf_Colaborador', employeeId);

    if (error) {
      if (isMissingTableOrColumnError(error)) {
        console.warn(
          '[BancoHoras] Colunas Tpo_Politica_Hora_Extra / Num_Prazo_Banco_Meses ausentes em TAB_Colaborador.'
        );
        return false;
      }
      console.warn('[BancoHoras] Erro ao atualizar política de HE:', error.message);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}
