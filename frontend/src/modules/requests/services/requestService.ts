import { getTodayDateString } from '@/shared/utils/dateUtils';
import { supabase } from '@/shared/services/supabase';
import { TimeOffRequest, AbsenceJustification, Employee } from '@/types';
import { quotePostgrestValue } from '@/shared/utils/security';
import { normalizeIsoDatePart, resolveTimeOffCategory } from '@/shared/utils/timeOffTypes';
import {
  calculateInclusiveDays,
  encodeLegacyTimeOffMeta,
  parseLegacyTimeOffMetaFromReason,
} from '../domain/timeOffDomain';
import bcrypt from 'bcryptjs';

function isValidUuid(id?: string): boolean {
  if (!id) return false;
  // Sem checagem de versão: os UUIDs fixos do seed (ex: b0000000-0000-0000-0000-000000000001) também são válidos
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}

export async function ensureColaboradorUuidSupabase(activeEmp?: Employee): Promise<string | null> {
  if (!activeEmp) return null;

  if (isValidUuid(activeEmp.id)) {
    return activeEmp.id;
  }

  const cleanEmail = activeEmp.email?.trim().toLowerCase();
  if (cleanEmail) {
    try {
      const quotedEmail = quotePostgrestValue(cleanEmail);
      const { data: empData } = await supabase
        .from('TAB_Colaborador')
        .select('Idf_Colaborador')
        .or(`Eml_Corporativo.ilike.${quotedEmail},Eml_Secundario.ilike.${quotedEmail}`)
        .limit(1)
        .maybeSingle();

      if (empData?.Idf_Colaborador && isValidUuid(empData.Idf_Colaborador)) {
        return empData.Idf_Colaborador;
      }
    } catch (err) {
      console.warn('Aviso ao consultar TAB_Colaborador por e-mail:', err);
    }
  }

  // Obs: removido o fallback que pegava "qualquer colaborador ativo" (limit 1) —
  // ele fazia atestados/solicitações serem gravados em nome de outra pessoa (e até de outra empresa).

  try {
    const matricula = activeEmp.registrationId || `MAT-${Math.floor(1000 + Math.random() * 9000)}`;
    const isRh = activeEmp.isRh || activeEmp.roleType === 'rh' || activeEmp.isMasterManager;
    const perfil = isRh ? 'rh' : (activeEmp.roleType === 'gestor' || activeEmp.isMasterManager ? 'gestor' : 'colaborador');
    const finalEmail = cleanEmail || `colab-${Date.now()}@pontual.com`;

    const payload = {
      Cod_Matricula: matricula,
      Nme_Colaborador: activeEmp.name || 'Colaborador',
      Eml_Corporativo: finalEmail,
      Des_Senha_Hash: bcrypt.hashSync(matricula, 10),
      Tpo_Perfil: perfil,
      Tpo_Cargo: activeEmp.role || 'Colaborador',
      Des_Departamento: activeEmp.department || 'Geral',
      Des_Avatar_Url: activeEmp.avatar || null,
      Num_Telefone: activeEmp.phone || '(11) 99999-9999',
      Num_Horas_Semanais: activeEmp.standardHoursPerWeek || 40,
      Idf_Empresa: activeEmp.companyId || null,
      Flg_Gestor_Master: activeEmp.isMasterManager || false,
      Flg_Ativo: true
    };

    const { data: created, error: createErr } = await supabase
      .from('TAB_Colaborador')
      .insert(payload)
      .select('Idf_Colaborador')
      .single();

    if (!createErr && created?.Idf_Colaborador) {
      return created.Idf_Colaborador;
    }
    if (createErr) {
      console.error('Erro ao auto-criar colaborador no Supabase:', createErr.message);
    }
  } catch (err: any) {
    console.error('Exceção ao auto-criar colaborador no Supabase:', err.message);
  }

  return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. ATESTATOS / JUSTIFICATIVAS DE AUSÊNCIA (TAB_Justificativa_Ausencia)
// ─────────────────────────────────────────────────────────────────────────────

export async function getJustificativasSupabase(empIds?: string[]): Promise<AbsenceJustification[]> {
  try {
    if (!empIds || empIds.length === 0) return [];
    const validEmpIds = empIds.filter(id => isValidUuid(id));
    if (validEmpIds.length === 0) return [];

    const query = supabase
      .from('TAB_Justificativa_Ausencia')
      .select('*')
      .in('Idf_Colaborador', validEmpIds);

    const { data, error } = await query.order('Dta_Envio', { ascending: false });

    if (error) {
      console.warn('Aviso ao buscar TAB_Justificativa_Ausencia do Supabase:', error.message);
      return [];
    }

    if (data && data.length > 0) {
      return data.map((row: any) => {
        const rawUrl = (row.Des_Url_Documento || '').trim();
        const hasValidUrl = Boolean(rawUrl && rawUrl !== 'null' && rawUrl !== 'undefined');
        return {
          id: row.Idf_Justificativa,
          employeeId: row.Idf_Colaborador,
          employeeName: '',
          employeeAvatar: '',
          shiftId: row.Idf_Turno || '',
          date: row.Dta_Ausencia,
          reason: row.Des_Motivo || '',
          documentName: hasValidUrl ? (row.Nme_Documento || 'Comprovante.pdf') : '',
          documentType: hasValidUrl ? (row.Tpo_Documento || 'application/pdf') : undefined,
          documentUrl: hasValidUrl ? rawUrl : '',
          status: (row.Tpo_Status === 'approved' || row.Tpo_Status === 'aprovado') ? 'approved' : (row.Tpo_Status === 'rejected' || row.Tpo_Status === 'recusado') ? 'rejected' : 'pending',
          submittedAt: row.Dta_Envio ? new Date(row.Dta_Envio).toLocaleDateString('pt-BR') : 'Hoje',
          managerNotes: row.Des_Parecer_Gestor || row.Des_Motivo_Recusa || row.Des_Feedback || ''
        };
      });
    }
    return [];
  } catch (err: any) {
    console.error('Erro ao buscar justificativas no Supabase:', err.message);
    return [];
  }
}

export async function createJustificativaSupabase(
  just: Partial<AbsenceJustification>,
  activeEmp?: Employee
): Promise<AbsenceJustification | null> {
  try {
    let colabId = just.employeeId;
    if (!isValidUuid(colabId)) {
      colabId = (await ensureColaboradorUuidSupabase(activeEmp)) || undefined;
    }

    if (!colabId || !isValidUuid(colabId)) {
      console.warn('Não foi possível identificar UUID válido para o colaborador ao salvar justificativa.');
      return null;
    }

    const rawUrl = (just.documentUrl || '').trim();
    const hasValidDoc = Boolean(rawUrl && rawUrl !== 'null' && rawUrl !== 'undefined');

    const payload = {
      Idf_Colaborador: colabId,
      Idf_Turno: isValidUuid(just.shiftId) ? just.shiftId : null,
      Dta_Ausencia: just.date || getTodayDateString(),
      Des_Motivo: just.reason || 'Justificativa de Ausência / Atestado Médico',
      Cod_Cid_Atestado: (just as any).cidCode || null,
      Nme_Documento: hasValidDoc ? (just.documentName || 'Comprovante.pdf') : null,
      Tpo_Documento: hasValidDoc ? (just.documentType || 'application/pdf') : null,
      Des_Url_Documento: hasValidDoc ? rawUrl : null,
      Tpo_Status: 'pending',
      Dta_Envio: new Date().toISOString(),
      Dta_Atualizacao: new Date().toISOString()
    };

    const { data, error } = await supabase
      .from('TAB_Justificativa_Ausencia')
      .insert(payload)
      .select()
      .single();

    if (error) {
      console.error('Erro ao inserir em TAB_Justificativa_Ausencia:', error.message);
      return null;
    }

    return {
      id: data.Idf_Justificativa,
      employeeId: data.Idf_Colaborador,
      employeeName: activeEmp?.name || 'Colaborador',
      employeeAvatar: activeEmp?.avatar || '',
      shiftId: data.Idf_Turno || '',
      date: data.Dta_Ausencia,
      reason: data.Des_Motivo,
      documentName: hasValidDoc ? (data.Nme_Documento || undefined) : undefined,
      documentType: hasValidDoc ? (data.Tpo_Documento || undefined) : undefined,
      documentUrl: hasValidDoc ? (data.Des_Url_Documento || undefined) : undefined,
      status: 'pending',
      submittedAt: new Date().toLocaleDateString('pt-BR'),
      managerNotes: data.Des_Parecer_Gestor || ''
    };
  } catch (err: any) {
    console.error('Erro ao criar justificativa no Supabase:', err.message);
    return null;
  }
}

export async function updateJustificativaStatusSupabase(
  id: string,
  status: 'approved' | 'rejected',
  parecer?: string
): Promise<boolean> {
  try {
    if (!isValidUuid(id)) return false;

    const { error } = await supabase
      .from('TAB_Justificativa_Ausencia')
      .update({
        Tpo_Status: status,
        Des_Parecer_Gestor: parecer || (status === 'approved' ? 'Homologado pelo RH' : 'Não homologado'),
        Dta_Atualizacao: new Date().toISOString()
      })
      .eq('Idf_Justificativa', id);

    if (error) {
      console.error('Erro ao atualizar status em TAB_Justificativa_Ausencia:', error.message);
      return false;
    }
    return true;
  } catch (err: any) {
    console.error('Erro ao atualizar justificativa no Supabase:', err.message);
    return false;
  }
}

export async function deleteJustificativaSupabase(id: string): Promise<boolean> {
  try {
    if (!isValidUuid(id)) return true;

    const { error } = await supabase
      .from('TAB_Justificativa_Ausencia')
      .delete()
      .eq('Idf_Justificativa', id);

    if (error) {
      console.error('Erro ao deletar em TAB_Justificativa_Ausencia:', error.message);
      return false;
    }
    return true;
  } catch (err: any) {
    console.error('Erro ao excluir justificativa:', err.message);
    return false;
  }
}

export async function updateJustificativaSupabase(
  id: string,
  updates: Partial<AbsenceJustification>
): Promise<boolean> {
  try {
    if (!isValidUuid(id)) return true;

    const payload: any = {
      Dta_Atualizacao: new Date().toISOString()
    };
    if (updates.date) payload.Dta_Ausencia = updates.date;
    if (updates.reason) payload.Des_Motivo = updates.reason;
    if (updates.documentName) payload.Nme_Documento = updates.documentName;
    if (updates.documentUrl) payload.Des_Url_Documento = updates.documentUrl;
    if (updates.documentType) payload.Tpo_Documento = updates.documentType;

    const { error } = await supabase
      .from('TAB_Justificativa_Ausencia')
      .update(payload)
      .eq('Idf_Justificativa', id);

    if (error) {
      console.error('Erro ao atualizar dados em TAB_Justificativa_Ausencia:', error.message);
      return false;
    }
    return true;
  } catch (err: any) {
    console.error('Erro ao atualizar justificativa:', err.message);
    return false;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. SOLICITAÇÕES DE FOLGA / TROCA (TAB_Solicitacao_Colaborador)
// ─────────────────────────────────────────────────────────────────────────────

function isMissingTimeOffColumnError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const code = String(error.code || '').toUpperCase();
  const msg = String(error.message || '').toLowerCase();
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    msg.includes('dta_fim') ||
    msg.includes('tpo_folga') ||
    msg.includes('num_dias_folga') ||
    msg.includes('idf_criado_por') ||
    msg.includes('nme_documento') ||
    msg.includes('des_url_documento') ||
    msg.includes('schema cache')
  );
}

function mapSolicitacaoRowToModel(row: any, activeEmpName?: string, activeEmpAvatar?: string): TimeOffRequest {
  const isSwap =
    String(row.Tpo_Solicitacao || '').toLowerCase() === 'troca' ||
    String(row.Tpo_Solicitacao || '').toLowerCase() === 'swap';

  let peerStatus: 'pending' | 'accepted' | 'rejected' | undefined = undefined;
  if (isSwap) {
    if (row.Des_Parecer_Gestor?.includes('[PEER:accepted]')) {
      peerStatus = 'accepted';
    } else if (row.Des_Parecer_Gestor?.includes('[PEER:rejected]') || row.Tpo_Status_Solicitacao === 'rejected') {
      peerStatus = 'rejected';
    } else {
      peerStatus = 'pending';
    }
  }

  const parsedLegacy = parseLegacyTimeOffMetaFromReason(row.Des_Motivo || '');
  const startDate = normalizeIsoDatePart(row.Dta_Solicitada) || String(row.Dta_Solicitada || '');
  const endDate = !isSwap
    ? normalizeIsoDatePart(row.Dta_Fim) || parsedLegacy.endDate || startDate
    : startDate;
  const timeOffType = !isSwap
    ? row.Tpo_Folga
      ? resolveTimeOffCategory(row.Tpo_Folga)
      : parsedLegacy.timeOffType || 'folga_compensatoria'
    : undefined;
  const computedDays = !isSwap
    ? Number(row.Num_Dias_Folga) >= 1
      ? Number(row.Num_Dias_Folga)
      : Math.max(1, calculateInclusiveDays(startDate, endDate))
    : undefined;

  const rawDocUrl = String(row.Des_Url_Documento || '').trim();
  const hasDocUrl = Boolean(rawDocUrl && rawDocUrl !== 'null' && rawDocUrl !== 'undefined');

  return {
    id: row.Idf_Solicitacao,
    employeeId: row.Idf_Colaborador_Solicitante,
    employeeName: activeEmpName || '',
    employeeAvatar: activeEmpAvatar || '',
    type: isSwap ? 'swap' : 'time_off',
    date: startDate,
    endDate: !isSwap ? endDate : undefined,
    timeOffType,
    daysCount: computedDays,
    createdById: row.Idf_Criado_Por || undefined,
    documentName: hasDocUrl ? row.Nme_Documento || 'Comprovante.pdf' : undefined,
    documentType: hasDocUrl ? row.Tpo_Documento || undefined : undefined,
    documentUrl: hasDocUrl ? rawDocUrl : undefined,
    shiftId: row.Idf_Turno || '',
    targetEmployeeId: row.Idf_Colaborador_Destino || '',
    targetEmployeeName: '',
    reason: parsedLegacy.cleanReason,
    status:
      row.Tpo_Status_Solicitacao === 'approved' || row.Tpo_Status_Solicitacao === 'aprovado'
        ? 'approved'
        : row.Tpo_Status_Solicitacao === 'rejected' || row.Tpo_Status_Solicitacao === 'recusado'
          ? 'rejected'
          : 'pending',
    peerStatus,
    createdAt: row.Dta_Cadastro ? new Date(row.Dta_Cadastro).toLocaleDateString('pt-BR') : 'Hoje',
    managerNotes: (row.Des_Parecer_Gestor || '').replace(/\[PEER:[a-z]+\]\s*/gi, '').trim(),
  };
}

export async function getSolicitacoesSupabase(empIds?: string[]): Promise<TimeOffRequest[]> {
  try {
    if (!empIds || empIds.length === 0) return [];
    const validEmpIds = empIds.filter(id => isValidUuid(id));
    if (validEmpIds.length === 0) return [];

    const query = supabase
      .from('TAB_Solicitacao_Colaborador')
      .select('*')
      .in('Idf_Colaborador_Solicitante', validEmpIds);

    const { data, error } = await query.order('Dta_Cadastro', { ascending: false });

    if (error) {
      console.warn('Aviso ao buscar TAB_Solicitacao_Colaborador do Supabase:', error.message);
      return [];
    }

    if (data && data.length > 0) {
      return data.map((row: any) => mapSolicitacaoRowToModel(row));
    }
    return [];
  } catch (err: any) {
    console.error('Erro ao buscar solicitações no Supabase:', err.message);
    return [];
  }
}

export async function createSolicitacaoSupabase(
  req: Partial<TimeOffRequest>,
  activeEmp?: Employee
): Promise<TimeOffRequest | null> {
  try {
    let colabId = req.employeeId;
    if (!isValidUuid(colabId)) {
      colabId = (await ensureColaboradorUuidSupabase(activeEmp)) || undefined;
    }

    if (!colabId || !isValidUuid(colabId)) {
      console.warn('Não foi possível identificar UUID válido para o solicitante.');
      return null;
    }

    const isSwap = req.type === 'swap';
    const startDate = normalizeIsoDatePart(req.date) || getTodayDateString();
    const endDate = !isSwap ? normalizeIsoDatePart(req.endDate) || startDate : startDate;
    const finalEndDate = endDate >= startDate ? endDate : startDate;
    const category = resolveTimeOffCategory(req.timeOffType);
    const daysCount = !isSwap ? Math.max(1, calculateInclusiveDays(startDate, finalEndDate)) : null;

    const rawDocUrl = String(req.documentUrl || '').trim();
    const hasDoc = Boolean(rawDocUrl && rawDocUrl !== 'null' && rawDocUrl !== 'undefined');
    const cleanReason = String(req.reason || 'Solicitação de Folga / Troca de Turno').trim();
    const peerTag = isSwap ? '[PEER:pending]' : '';

    const fullPayload: Record<string, any> = {
      Idf_Colaborador_Solicitante: colabId,
      Idf_Colaborador_Destino: isValidUuid(req.targetEmployeeId) ? req.targetEmployeeId : null,
      Idf_Turno: isValidUuid(req.shiftId) ? req.shiftId : null,
      Tpo_Solicitacao: isSwap ? 'troca' : 'folga',
      Dta_Solicitada: startDate,
      Des_Motivo: cleanReason,
      Des_Parecer_Gestor: peerTag,
      Tpo_Status_Solicitacao: 'pending',
      Dta_Cadastro: new Date().toISOString(),
      Dta_Atualizacao: new Date().toISOString(),
      ...(!isSwap
        ? {
            Dta_Fim: finalEndDate,
            Tpo_Folga: category,
            Num_Dias_Folga: daysCount,
            Idf_Criado_Por: isValidUuid(req.createdById || activeEmp?.id) ? req.createdById || activeEmp?.id : null,
            Nme_Documento: hasDoc ? req.documentName || 'Comprovante.pdf' : null,
            Tpo_Documento: hasDoc ? req.documentType || 'application/pdf' : null,
            Des_Url_Documento: hasDoc ? rawDocUrl : null,
          }
        : {}),
    };

    let { data, error } = await supabase
      .from('TAB_Solicitacao_Colaborador')
      .insert(fullPayload)
      .select()
      .single();

    if (error && isMissingTimeOffColumnError(error)) {
      console.warn(
        '[Solicitacoes] Colunas estendidas de folga ainda não aplicadas no Supabase. Execute backend/scripts/15_folgas_periodo_e_tipos.sql. Usando fallback em Des_Motivo.'
      );
      const legacyPayload = {
        Idf_Colaborador_Solicitante: colabId,
        Idf_Colaborador_Destino: fullPayload.Idf_Colaborador_Destino,
        Idf_Turno: fullPayload.Idf_Turno,
        Tpo_Solicitacao: fullPayload.Tpo_Solicitacao,
        Dta_Solicitada: startDate,
        Des_Motivo: isSwap ? cleanReason : encodeLegacyTimeOffMeta(cleanReason, category, finalEndDate),
        Des_Parecer_Gestor: peerTag,
        Tpo_Status_Solicitacao: 'pending',
        Dta_Cadastro: fullPayload.Dta_Cadastro,
        Dta_Atualizacao: fullPayload.Dta_Atualizacao,
      };
      const retry = await supabase
        .from('TAB_Solicitacao_Colaborador')
        .insert(legacyPayload)
        .select()
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error) {
      console.error('Erro ao inserir em TAB_Solicitacao_Colaborador:', error.message);
      return null;
    }

    const mapped = mapSolicitacaoRowToModel(data, activeEmp?.name || 'Colaborador', activeEmp?.avatar || '');
    return {
      ...mapped,
      shiftStartTime: req.shiftStartTime,
      shiftEndTime: req.shiftEndTime,
      shiftTitle: req.shiftTitle,
      targetEmployeeName: req.targetEmployeeName || '',
      documentName: mapped.documentName || (hasDoc ? req.documentName : undefined),
      documentType: mapped.documentType || (hasDoc ? req.documentType : undefined),
      documentUrl: mapped.documentUrl || (hasDoc ? rawDocUrl : undefined),
    };
  } catch (err: any) {
    console.error('Erro ao criar solicitação no Supabase:', err.message);
    return null;
  }
}

export async function createDirectTimeOffSupabase(
  req: Partial<TimeOffRequest>,
  managerEmp?: Employee,
  targetEmp?: Employee
): Promise<TimeOffRequest | null> {
  try {
    let colabId = req.employeeId;
    if (!isValidUuid(colabId)) {
      colabId = (await ensureColaboradorUuidSupabase(targetEmp)) || undefined;
    }
    if (!colabId || !isValidUuid(colabId)) {
      console.warn('Não foi possível identificar UUID válido do colaborador para lançamento direto.');
      return null;
    }

    const startDate = normalizeIsoDatePart(req.date) || getTodayDateString();
    const rawEnd = normalizeIsoDatePart(req.endDate) || startDate;
    const finalEndDate = rawEnd >= startDate ? rawEnd : startDate;
    const category = resolveTimeOffCategory(req.timeOffType);
    const daysCount = Math.max(1, calculateInclusiveDays(startDate, finalEndDate));
    const rawDocUrl = String(req.documentUrl || '').trim();
    const hasDoc = Boolean(rawDocUrl && rawDocUrl !== 'null' && rawDocUrl !== 'undefined');
    const cleanReason = String(req.reason || 'Afastamento / Folga registrada pela gestão').trim();
    const parecer = String(req.managerNotes || 'Lançado e aprovado pelo gestor').trim();
    const nowIso = new Date().toISOString();

    const fullPayload = {
      Idf_Colaborador_Solicitante: colabId,
      Idf_Colaborador_Destino: null,
      Idf_Turno: null,
      Tpo_Solicitacao: 'folga',
      Dta_Solicitada: startDate,
      Dta_Fim: finalEndDate,
      Tpo_Folga: category,
      Num_Dias_Folga: daysCount,
      Idf_Criado_Por: isValidUuid(managerEmp?.id) ? managerEmp!.id : null,
      Nme_Documento: hasDoc ? req.documentName || 'Comprovante.pdf' : null,
      Tpo_Documento: hasDoc ? req.documentType || 'application/pdf' : null,
      Des_Url_Documento: hasDoc ? rawDocUrl : null,
      Des_Motivo: cleanReason,
      Des_Parecer_Gestor: parecer,
      Tpo_Status_Solicitacao: 'approved',
      Dta_Cadastro: nowIso,
      Dta_Atualizacao: nowIso,
    };

    let { data, error } = await supabase
      .from('TAB_Solicitacao_Colaborador')
      .insert(fullPayload)
      .select()
      .single();

    if (error && isMissingTimeOffColumnError(error)) {
      console.warn(
        '[Solicitacoes] Colunas estendidas ausentes ao lançar folga direta. Execute backend/scripts/15_folgas_periodo_e_tipos.sql.'
      );
      const retry = await supabase
        .from('TAB_Solicitacao_Colaborador')
        .insert({
          Idf_Colaborador_Solicitante: colabId,
          Idf_Colaborador_Destino: null,
          Idf_Turno: null,
          Tpo_Solicitacao: 'folga',
          Dta_Solicitada: startDate,
          Des_Motivo: encodeLegacyTimeOffMeta(cleanReason, category, finalEndDate),
          Des_Parecer_Gestor: parecer,
          Tpo_Status_Solicitacao: 'approved',
          Dta_Cadastro: nowIso,
          Dta_Atualizacao: nowIso,
        })
        .select()
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error || !data) {
      console.error('Erro ao lançar folga direta no Supabase:', error?.message);
      return null;
    }

    const mapped = mapSolicitacaoRowToModel(data, targetEmp?.name || req.employeeName || 'Colaborador', targetEmp?.avatar || req.employeeAvatar || '');
    return {
      ...mapped,
      documentName: mapped.documentName || (hasDoc ? req.documentName : undefined),
      documentType: mapped.documentType || (hasDoc ? req.documentType : undefined),
      documentUrl: mapped.documentUrl || (hasDoc ? rawDocUrl : undefined),
    };
  } catch (err: any) {
    console.error('Erro ao criar folga direta no Supabase:', err.message);
    return null;
  }
}

export async function updateSolicitacaoStatusSupabase(
  id: string,
  status: 'approved' | 'rejected',
  parecer?: string
): Promise<boolean> {
  try {
    if (!isValidUuid(id)) return false;

    let existingPeerTag = '';
    try {
      const { data: currentRow } = await supabase
        .from('TAB_Solicitacao_Colaborador')
        .select('Des_Parecer_Gestor')
        .eq('Idf_Solicitacao', id)
        .maybeSingle();
      if (currentRow?.Des_Parecer_Gestor) {
        const match = String(currentRow.Des_Parecer_Gestor).match(/\[PEER:(pending|accepted|rejected)\]/i);
        if (match) existingPeerTag = match[0];
      }
    } catch {}

    const baseNote = (parecer || (status === 'approved' ? 'Aprovado pelo gestor' : 'Recusado pelo gestor'))
      .replace(/\[PEER:[a-z]+\]\s*/gi, '')
      .trim();
    const finalParecer = existingPeerTag
      ? `${existingPeerTag}${baseNote ? ` ${baseNote}` : ''}`
      : baseNote;

    const { error } = await supabase
      .from('TAB_Solicitacao_Colaborador')
      .update({
        Tpo_Status_Solicitacao: status,
        Des_Parecer_Gestor: finalParecer,
        Dta_Atualizacao: new Date().toISOString()
      })
      .eq('Idf_Solicitacao', id);

    if (error) {
      console.error('Erro ao atualizar status em TAB_Solicitacao_Colaborador:', error.message);
      return false;
    }
    return true;
  } catch (err: any) {
    console.error('Erro ao atualizar solicitação no Supabase:', err.message);
    return false;
  }
}

export async function updateSolicitacaoPeerStatusSupabase(
  id: string,
  peerStatus: 'accepted' | 'rejected',
  feedbackNotes?: string
): Promise<boolean> {
  try {
    if (!isValidUuid(id)) return false;

    const peerTag = `[PEER:${peerStatus}]`;
    const cleanFeedback = String(feedbackNotes || '').replace(/\[PEER:[a-z]+\]\s*/gi, '').trim();
    const payload: any = {
      Dta_Atualizacao: new Date().toISOString()
    };

    if (peerStatus === 'rejected') {
      payload.Tpo_Status_Solicitacao = 'rejected';
      payload.Des_Parecer_Gestor = `${peerTag} ${cleanFeedback || 'Recusado pelo colega substituto'}`;
    } else {
      payload.Des_Parecer_Gestor = peerTag;
    }

    const { error } = await supabase
      .from('TAB_Solicitacao_Colaborador')
      .update(payload)
      .eq('Idf_Solicitacao', id);

    if (error) {
      console.error('Erro ao atualizar peerStatus em TAB_Solicitacao_Colaborador:', error.message);
      return false;
    }
    return true;
  } catch (err: any) {
    console.error('Erro ao atualizar peerStatus no Supabase:', err.message);
    return false;
  }
}

export async function deleteSolicitacaoSupabase(id: string): Promise<boolean> {
  try {
    if (!isValidUuid(id)) return true;

    const { error } = await supabase
      .from('TAB_Solicitacao_Colaborador')
      .delete()
      .eq('Idf_Solicitacao', id);

    if (error) {
      console.error('Erro ao deletar em TAB_Solicitacao_Colaborador:', error.message);
      return false;
    }
    return true;
  } catch (err: any) {
    console.error('Erro ao excluir solicitação:', err.message);
    return false;
  }
}

export async function updateSolicitacaoSupabase(
  id: string,
  updates: Partial<TimeOffRequest>
): Promise<boolean> {
  try {
    if (!isValidUuid(id)) return true;

    const nowIso = new Date().toISOString();
    const payload: Record<string, any> = {
      Dta_Atualizacao: nowIso,
    };

    const normStart = updates.date ? normalizeIsoDatePart(updates.date) : '';
    const normEnd = updates.endDate ? normalizeIsoDatePart(updates.endDate) : '';

    if (normStart) payload.Dta_Solicitada = normStart;
    if (normEnd) payload.Dta_Fim = normStart && normEnd < normStart ? normStart : normEnd;
    if (updates.timeOffType) payload.Tpo_Folga = resolveTimeOffCategory(updates.timeOffType);
    if (normStart || normEnd) {
      const startForCount = normStart || normEnd;
      const endForCount = payload.Dta_Fim || startForCount;
      payload.Num_Dias_Folga = Math.max(1, calculateInclusiveDays(startForCount, endForCount));
    } else if (updates.daysCount && updates.daysCount >= 1) {
      payload.Num_Dias_Folga = Math.floor(updates.daysCount);
    }
    if (updates.reason !== undefined) payload.Des_Motivo = updates.reason;
    if (updates.type) payload.Tpo_Solicitacao = updates.type === 'swap' ? 'troca' : 'folga';
    if (updates.status) payload.Tpo_Status_Solicitacao = updates.status;
    if (updates.managerNotes !== undefined) payload.Des_Parecer_Gestor = updates.managerNotes;
    if (updates.documentUrl !== undefined) {
      const cleanDoc = String(updates.documentUrl || '').trim();
      const hasDoc = Boolean(cleanDoc && cleanDoc !== 'null' && cleanDoc !== 'undefined');
      payload.Des_Url_Documento = hasDoc ? cleanDoc : null;
      payload.Nme_Documento = hasDoc ? updates.documentName || 'Comprovante.pdf' : null;
      payload.Tpo_Documento = hasDoc ? updates.documentType || 'application/pdf' : null;
    }
    if (updates.targetEmployeeId && isValidUuid(updates.targetEmployeeId)) {
      payload.Idf_Colaborador_Destino = updates.targetEmployeeId;
    }

    let { error } = await supabase
      .from('TAB_Solicitacao_Colaborador')
      .update(payload)
      .eq('Idf_Solicitacao', id);

    if (error && isMissingTimeOffColumnError(error)) {
      console.warn(
        '[Solicitacoes] Colunas estendidas ausentes ao atualizar folga. Execute backend/scripts/15_folgas_periodo_e_tipos.sql.'
      );
      const legacyPayload: Record<string, any> = {
        Dta_Atualizacao: nowIso,
      };
      if (normStart) legacyPayload.Dta_Solicitada = normStart;
      if (updates.type) legacyPayload.Tpo_Solicitacao = updates.type === 'swap' ? 'troca' : 'folga';
      if (updates.status) legacyPayload.Tpo_Status_Solicitacao = updates.status;
      if (updates.managerNotes !== undefined) legacyPayload.Des_Parecer_Gestor = updates.managerNotes;
      if (updates.reason !== undefined || updates.timeOffType || normEnd) {
        const category = resolveTimeOffCategory(updates.timeOffType);
        legacyPayload.Des_Motivo =
          updates.type === 'swap'
            ? String(updates.reason || '')
            : encodeLegacyTimeOffMeta(String(updates.reason || ''), category, normEnd || normStart);
      }
      if (payload.Idf_Colaborador_Destino) {
        legacyPayload.Idf_Colaborador_Destino = payload.Idf_Colaborador_Destino;
      }

      const retry = await supabase
        .from('TAB_Solicitacao_Colaborador')
        .update(legacyPayload)
        .eq('Idf_Solicitacao', id);
      error = retry.error;
    }

    if (error) {
      console.error('Erro ao atualizar dados em TAB_Solicitacao_Colaborador:', error.message);
      return false;
    }
    return true;
  } catch (err: any) {
    console.error('Erro ao atualizar solicitação:', err.message);
    return false;
  }
}
