import { Router, Request, Response } from 'express';
import { supabaseAdmin } from '../../shared/supabase.js';
import {
  AuthenticatedRequest,
  requireAuth,
  requireManagerOrRhAuth,
  isUuid,
  quotePostgrestValue,
} from '../../shared/authSecurity.js';

export const requestRoutes = Router();

const VALID_TIME_OFF_TYPES = new Set([
  'folga_compensatoria',
  'day_off',
  'ferias',
  'licenca_maternidade',
  'licenca_paternidade',
  'licenca_medica',
  'licenca_casamento',
  'licenca_luto',
  'folga_eleitoral',
  'doacao_sangue',
  'licenca_nao_remunerada',
  'abono_gestor',
  'outros',
]);

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function calculateInclusiveDaysServer(startIso: string, endIso: string): number {
  const [sy, sm, sd] = startIso.split('-').map(Number);
  const [ey, em, ed] = endIso.split('-').map(Number);
  const startUtc = Date.UTC(sy, sm - 1, sd);
  const endUtc = Date.UTC(ey, em - 1, ed);
  if (!Number.isFinite(startUtc) || !Number.isFinite(endUtc) || endUtc < startUtc) {
    return 0;
  }
  return Math.round((endUtc - startUtc) / 86_400_000) + 1;
}

function sanitizeSafeAttachmentUrl(rawUrl: unknown): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048 || /[\u0000-\u001f\u007f]/.test(trimmed)) return null;
  if (/^(javascript|vbscript):/i.test(trimmed)) return null;
  if (/^data:(?!image\/(png|jpeg|jpg|webp);base64,|application\/pdf;base64,)/i.test(trimmed)) return null;
  return trimmed;
}

// Listar solicitações com isolamento por usuário/empresa
requestRoutes.get('/', requireAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    const authUser = (req as AuthenticatedRequest).authUser;
    if (!authUser) {
      res.status(401).json({ error: 'Sessão inválida.' });
      return;
    }

    const { idf_colaborador } = req.query;
    const isManager = ['gestor', 'rh', 'admin'].includes(String(authUser.perfil || '').toLowerCase()) || Boolean(authUser.isMasterManager);

    if (idf_colaborador && !isUuid(idf_colaborador)) {
      res.status(400).json({ error: 'Identificador de colaborador inválido.' });
      return;
    }

    if (!isManager && idf_colaborador && String(idf_colaborador) !== authUser.sub) {
      res.status(403).json({ error: 'Não é permitido consultar solicitações de outro colaborador.' });
      return;
    }

    let query = supabaseAdmin
      .from('TAB_Solicitacao_Colaborador')
      .select('*, solicitante:TAB_Colaborador!Idf_Colaborador_Solicitante(Nme_Colaborador, Des_Avatar_Url, Idf_Empresa), destino:TAB_Colaborador!Idf_Colaborador_Destino(Nme_Colaborador)')
      .order('Dta_Cadastro', { ascending: false });

    if (!isManager) {
      const quotedSelf = quotePostgrestValue(authUser.sub);
      query = query.or(`Idf_Colaborador_Solicitante.eq.${quotedSelf},Idf_Colaborador_Destino.eq.${quotedSelf}`);
    } else if (authUser.companyId) {
      const { data: companyColabs } = await supabaseAdmin
        .from('TAB_Colaborador')
        .select('Idf_Colaborador')
        .eq('Idf_Empresa', authUser.companyId);

      const companyIds = (companyColabs || []).map((c: any) => c.Idf_Colaborador).filter(Boolean);
      if (companyIds.length === 0) {
        res.json([]);
        return;
      }

      if (idf_colaborador) {
        const targetId = String(idf_colaborador);
        if (!companyIds.includes(targetId)) {
          res.status(403).json({ error: 'Colaborador não pertence à sua organização.' });
          return;
        }
        const quotedTarget = quotePostgrestValue(targetId);
        query = query.or(`Idf_Colaborador_Solicitante.eq.${quotedTarget},Idf_Colaborador_Destino.eq.${quotedTarget}`);
      } else {
        query = query.in('Idf_Colaborador_Solicitante', companyIds);
      }
    } else {
      const quotedSelf = quotePostgrestValue(authUser.sub);
      query = query.or(`Idf_Colaborador_Solicitante.eq.${quotedSelf},Idf_Colaborador_Destino.eq.${quotedSelf}`);
    }

    const { data, error } = await query;

    if (error) {
      res.status(500).json({ error: 'Erro ao consultar solicitações.' });
      return;
    }

    res.json(data || []);
  } catch {
    res.status(500).json({ error: 'Erro interno ao consultar solicitações.' });
  }
});

// Criar nova solicitação de troca ou folga autenticada como solicitante real
requestRoutes.post('/', requireAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    const authUser = (req as AuthenticatedRequest).authUser;
    if (!authUser) {
      res.status(401).json({ error: 'Sessão inválida.' });
      return;
    }

    const {
      idf_colaborador_solicitante,
      idf_colaborador_destino,
      idf_turno,
      tpo_solicitacao,
      tpo_folga,
      dta_solicitada,
      dta_fim,
      des_motivo,
      status,
      des_parecer_gestor,
      nme_documento,
      tpo_documento,
      des_url_documento,
    } = req.body || {};

    if (!tpo_solicitacao || !dta_solicitada || !des_motivo) {
      res.status(400).json({ error: 'Campos obrigatórios ausentes.' });
      return;
    }

    const startDate = String(dta_solicitada).trim();
    if (!ISO_DATE_RE.test(startDate)) {
      res.status(400).json({ error: 'Formato de data solicitada inválido (esperado YYYY-MM-DD).' });
      return;
    }

    const isSwap = ['troca', 'swap'].includes(String(tpo_solicitacao).toLowerCase());
    let finalEndDate = startDate;
    let resolvedTimeOffType: string | null = null;
    let daysCount: number | null = null;

    if (!isSwap) {
      finalEndDate = dta_fim ? String(dta_fim).trim() : startDate;
      if (!ISO_DATE_RE.test(finalEndDate)) {
        res.status(400).json({ error: 'Formato de data final inválido (esperado YYYY-MM-DD).' });
        return;
      }
      daysCount = calculateInclusiveDaysServer(startDate, finalEndDate);
      if (daysCount < 1) {
        res.status(400).json({ error: 'A data final da folga deve ser igual ou posterior à data inicial.' });
        return;
      }

      const rawFolgaType = tpo_folga ? String(tpo_folga).trim().toLowerCase() : 'folga_compensatoria';
      if (!VALID_TIME_OFF_TYPES.has(rawFolgaType)) {
        res.status(400).json({ error: 'Tipo de folga / afastamento inválido.' });
        return;
      }
      resolvedTimeOffType = rawFolgaType;
    }

    if (idf_colaborador_destino && !isUuid(idf_colaborador_destino)) {
      res.status(400).json({ error: 'Destinatário inválido.' });
      return;
    }

    if (idf_turno && !isUuid(idf_turno)) {
      res.status(400).json({ error: 'Identificador de turno inválido.' });
      return;
    }

    const isManager =
      ['gestor', 'rh', 'admin'].includes(String(authUser.perfil || '').toLowerCase()) ||
      Boolean(authUser.isMasterManager);

    let solicitanteId = authUser.sub;
    let initialStatus: 'pending' | 'approved' = 'pending';

    if (idf_colaborador_solicitante && String(idf_colaborador_solicitante) !== authUser.sub) {
      if (!isManager || !authUser.companyId || !isUuid(idf_colaborador_solicitante)) {
        res.status(403).json({ error: 'Não é permitido criar solicitação em nome de outro colaborador.' });
        return;
      }
      const { data: targetOwner } = await supabaseAdmin
        .from('TAB_Colaborador')
        .select('Idf_Colaborador, Idf_Empresa')
        .eq('Idf_Colaborador', idf_colaborador_solicitante)
        .maybeSingle();

      if (!targetOwner || targetOwner.Idf_Empresa !== authUser.companyId) {
        res.status(403).json({ error: 'Colaborador informado não pertence à sua organização.' });
        return;
      }
      solicitanteId = String(idf_colaborador_solicitante);
      if (status === 'approved') {
        initialStatus = 'approved';
      }
    } else if (isManager && !isSwap && status === 'approved') {
      initialStatus = 'approved';
    }

    if (idf_colaborador_destino && String(idf_colaborador_destino).trim().toLowerCase() === solicitanteId.toLowerCase()) {
      res.status(400).json({ error: 'Não é permitido direcionar solicitação para si mesmo.' });
      return;
    }

    if (idf_turno) {
      const { data: turnoReg } = await supabaseAdmin
        .from('TAB_Escala_Turno')
        .select('Idf_Turno, Idf_Colaborador')
        .eq('Idf_Turno', idf_turno)
        .eq('Flg_Ativo', true)
        .maybeSingle();

      if (!turnoReg) {
        res.status(404).json({ error: 'Turno referenciado não encontrado.' });
        return;
      }

      if (turnoReg.Idf_Colaborador !== solicitanteId) {
        res.status(403).json({ error: 'Não é permitido vincular solicitação a turno de outro colaborador.' });
        return;
      }
    }

    if (idf_colaborador_destino) {
      const { data: colabs } = await supabaseAdmin
        .from('TAB_Colaborador')
        .select('Idf_Colaborador, Idf_Empresa, Des_Departamento')
        .in('Idf_Colaborador', [solicitanteId, idf_colaborador_destino]);

      const solicitante = colabs?.find(c => c.Idf_Colaborador === solicitanteId);
      const destino = colabs?.find(c => c.Idf_Colaborador === idf_colaborador_destino);

      if (!solicitante || !destino) {
        res.status(404).json({ error: 'Colaborador de destino não encontrado.' });
        return;
      }

      if (!solicitante.Idf_Empresa || !destino.Idf_Empresa || destino.Idf_Empresa !== solicitante.Idf_Empresa) {
        res.status(403).json({ error: 'Não é permitido direcionar solicitação para membro fora da sua organização.' });
        return;
      }

      if (isSwap) {
        const deptSolicitante = (solicitante.Des_Departamento || '').trim().toLowerCase();
        const deptDestino = (destino.Des_Departamento || '').trim().toLowerCase();

        if (!deptSolicitante || !deptDestino || deptSolicitante !== deptDestino) {
          res.status(400).json({ error: 'Só é permitido solicitar troca de turno com alguém do mesmo setor.' });
          return;
        }
      }
    }

    const safeDocUrl = sanitizeSafeAttachmentUrl(des_url_documento);

    const { data, error } = await supabaseAdmin
      .from('TAB_Solicitacao_Colaborador')
      .insert({
        Idf_Colaborador_Solicitante: solicitanteId,
        Idf_Colaborador_Destino: idf_colaborador_destino || null,
        Idf_Turno: idf_turno || null,
        Tpo_Solicitacao: isSwap ? 'troca' : 'folga',
        Dta_Solicitada: startDate,
        Dta_Fim: !isSwap ? finalEndDate : null,
        Tpo_Folga: !isSwap ? resolvedTimeOffType : null,
        Num_Dias_Folga: !isSwap ? daysCount : null,
        Idf_Criado_Por: authUser.sub,
        Nme_Documento: safeDocUrl && nme_documento ? String(nme_documento).trim().slice(0, 255) : null,
        Tpo_Documento: safeDocUrl && tpo_documento ? String(tpo_documento).trim().slice(0, 100) : null,
        Des_Url_Documento: safeDocUrl,
        Des_Motivo: String(des_motivo).trim().slice(0, 1000),
        Des_Parecer_Gestor:
          des_parecer_gestor && isManager
            ? String(des_parecer_gestor).trim().slice(0, 500)
            : isSwap
              ? '[PEER:pending]'
              : null,
        Tpo_Status_Solicitacao: initialStatus,
      })
      .select()
      .single();

    if (error) {
      res.status(500).json({ error: 'Erro ao registrar solicitação.' });
      return;
    }

    res.status(201).json(data);
  } catch {
    res.status(500).json({ error: 'Erro interno ao criar solicitação.' });
  }
});

// Aprovar ou recusar solicitação pelo gestor da mesma empresa
requestRoutes.patch('/:id/status', requireManagerOrRhAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    const authUser = (req as AuthenticatedRequest).authUser;
    if (!authUser) {
      res.status(401).json({ error: 'Sessão inválida.' });
      return;
    }

    const { id } = req.params;
    if (!isUuid(id)) {
      res.status(400).json({ error: 'Identificador de solicitação inválido.' });
      return;
    }

    const { status, parecer_gestor } = req.body || {};

    if (!['approved', 'rejected'].includes(status)) {
      res.status(400).json({ error: 'Status deve ser "approved" ou "rejected".' });
      return;
    }

    if (!authUser.companyId || !isUuid(authUser.companyId)) {
      res.status(403).json({ error: 'Gestor sem organização vinculada.' });
      return;
    }

    // Confirma que a solicitação pertence a um colaborador da mesma empresa do gestor
    const { data: existingReq } = await supabaseAdmin
      .from('TAB_Solicitacao_Colaborador')
      .select('Idf_Solicitacao, Idf_Colaborador_Solicitante, Des_Parecer_Gestor')
      .eq('Idf_Solicitacao', id)
      .maybeSingle();

    if (!existingReq) {
      res.status(404).json({ error: 'Solicitação não encontrada.' });
      return;
    }

    const { data: owner } = await supabaseAdmin
      .from('TAB_Colaborador')
      .select('Idf_Empresa')
      .eq('Idf_Colaborador', existingReq.Idf_Colaborador_Solicitante)
      .maybeSingle();

    if (!owner || !owner.Idf_Empresa || owner.Idf_Empresa !== authUser.companyId) {
      res.status(403).json({ error: 'Não é permitido alterar solicitações de outra organização.' });
      return;
    }

    const peerMatch = String(existingReq.Des_Parecer_Gestor || '').match(/\[PEER:(pending|accepted|rejected)\]/i);
    const cleanParecer = parecer_gestor
      ? String(parecer_gestor).replace(/\[PEER:[a-z]+\]\s*/gi, '').trim().slice(0, 460)
      : '';
    const finalParecer = peerMatch
      ? `${peerMatch[0]}${cleanParecer ? ` ${cleanParecer}` : ''}`.slice(0, 500)
      : (cleanParecer || null);

    const { data, error } = await supabaseAdmin
      .from('TAB_Solicitacao_Colaborador')
      .update({
        Tpo_Status_Solicitacao: status,
        Des_Parecer_Gestor: finalParecer,
        Dta_Atualizacao: new Date().toISOString()
      })
      .eq('Idf_Solicitacao', id)
      .select()
      .single();

    if (error) {
      res.status(500).json({ error: 'Erro ao atualizar status da solicitação.' });
      return;
    }

    res.json(data);
  } catch {
    res.status(500).json({ error: 'Erro interno ao atualizar solicitação.' });
  }
});

// Editar / prorrogar período, tipo ou comprovante de folga pelo gestor/RH da mesma empresa
requestRoutes.patch('/:id', requireManagerOrRhAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    const authUser = (req as AuthenticatedRequest).authUser;
    if (!authUser) {
      res.status(401).json({ error: 'Sessão inválida.' });
      return;
    }

    const { id } = req.params;
    if (!isUuid(id)) {
      res.status(400).json({ error: 'Identificador de solicitação inválido.' });
      return;
    }

    if (!authUser.companyId || !isUuid(authUser.companyId)) {
      res.status(403).json({ error: 'Gestor sem organização vinculada.' });
      return;
    }

    const { data: existingReq } = await supabaseAdmin
      .from('TAB_Solicitacao_Colaborador')
      .select('Idf_Solicitacao, Idf_Colaborador_Solicitante, Dta_Solicitada, Dta_Fim, Tpo_Folga, Des_Parecer_Gestor')
      .eq('Idf_Solicitacao', id)
      .maybeSingle();

    if (!existingReq) {
      res.status(404).json({ error: 'Solicitação não encontrada.' });
      return;
    }

    const { data: owner } = await supabaseAdmin
      .from('TAB_Colaborador')
      .select('Idf_Empresa')
      .eq('Idf_Colaborador', existingReq.Idf_Colaborador_Solicitante)
      .maybeSingle();

    if (!owner || !owner.Idf_Empresa || owner.Idf_Empresa !== authUser.companyId) {
      res.status(403).json({ error: 'Não é permitido alterar solicitações de outra organização.' });
      return;
    }

    const {
      dta_solicitada,
      dta_fim,
      tpo_folga,
      des_motivo,
      parecer_gestor,
      nme_documento,
      tpo_documento,
      des_url_documento,
    } = req.body || {};

    const finalStart = dta_solicitada ? String(dta_solicitada).trim() : String(existingReq.Dta_Solicitada || '').slice(0, 10);
    const finalEnd = dta_fim
      ? String(dta_fim).trim()
      : String(existingReq.Dta_Fim || finalStart).slice(0, 10);

    if (!ISO_DATE_RE.test(finalStart) || !ISO_DATE_RE.test(finalEnd)) {
      res.status(400).json({ error: 'Formato de data inválido (esperado YYYY-MM-DD).' });
      return;
    }

    const daysCount = calculateInclusiveDaysServer(finalStart, finalEnd);
    if (daysCount < 1) {
      res.status(400).json({ error: 'A data final deve ser igual ou posterior à data inicial.' });
      return;
    }

    let resolvedFolgaType = existingReq.Tpo_Folga || 'folga_compensatoria';
    if (tpo_folga !== undefined) {
      const cleanType = String(tpo_folga).trim().toLowerCase();
      if (!VALID_TIME_OFF_TYPES.has(cleanType)) {
        res.status(400).json({ error: 'Tipo de folga / afastamento inválido.' });
        return;
      }
      resolvedFolgaType = cleanType;
    }

    const updatePayload: Record<string, any> = {
      Dta_Solicitada: finalStart,
      Dta_Fim: finalEnd,
      Tpo_Folga: resolvedFolgaType,
      Num_Dias_Folga: daysCount,
      Dta_Atualizacao: new Date().toISOString(),
    };

    if (des_motivo !== undefined) {
      updatePayload.Des_Motivo = String(des_motivo).trim().slice(0, 1000);
    }

    if (parecer_gestor !== undefined) {
      const peerMatch = String(existingReq.Des_Parecer_Gestor || '').match(/\[PEER:(pending|accepted|rejected)\]/i);
      const cleanParecer = String(parecer_gestor).replace(/\[PEER:[a-z]+\]\s*/gi, '').trim().slice(0, 460);
      updatePayload.Des_Parecer_Gestor = peerMatch
        ? `${peerMatch[0]}${cleanParecer ? ` ${cleanParecer}` : ''}`.slice(0, 500)
        : (cleanParecer || null);
    }

    if (des_url_documento !== undefined) {
      const safeDocUrl = sanitizeSafeAttachmentUrl(des_url_documento);
      updatePayload.Des_Url_Documento = safeDocUrl;
      updatePayload.Nme_Documento = safeDocUrl && nme_documento ? String(nme_documento).trim().slice(0, 255) : null;
      updatePayload.Tpo_Documento = safeDocUrl && tpo_documento ? String(tpo_documento).trim().slice(0, 100) : null;
    }

    const { data, error } = await supabaseAdmin
      .from('TAB_Solicitacao_Colaborador')
      .update(updatePayload)
      .eq('Idf_Solicitacao', id)
      .select()
      .single();

    if (error) {
      res.status(500).json({ error: 'Erro ao atualizar período da solicitação.' });
      return;
    }

    res.json(data);
  } catch {
    res.status(500).json({ error: 'Erro interno ao atualizar solicitação.' });
  }
});
