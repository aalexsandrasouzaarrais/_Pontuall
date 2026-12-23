import nodemailer, { Transporter } from 'nodemailer';
import { supabaseAdmin } from '../../../shared/supabase.js';
import { escapeHtml, isUuid, isValidEmail, maskEmail } from '../../../shared/authSecurity.js';
import { sendWebPushToEmployees } from '../../push/services/webPushDeliveryService.js';

export type DispatchChannel = 'chat' | 'email' | 'push';

export interface TrainingRowDto {
  Idf_Treinamento: string;
  Idf_Empresa: string;
  Idf_Criado_Por?: string | null;
  Nme_Titulo: string;
  Des_Descricao?: string | null;
  Tpo_Programa: 'MoveOn' | 'Conecta' | 'Lideranca';
  Tpo_Modalidade: 'meet_ao_vivo' | 'presencial';
  Url_Meet?: string | null;
  Cod_Meet_Room?: string | null;
  Des_Local?: string | null;
  Dta_Inicio: string;
  Dta_Fim: string;
  Dta_Inicio_Inscricao: string;
  Dta_Fim_Inscricao: string;
  Num_Max_Vagas: number;
  Num_Percentual_Minimo_Presenca: number;
  Flg_Obrigatorio: boolean;
  Des_Cargos_Obrigatorios_Json?: unknown;
  Tpo_Status: 'aberto' | 'lotado' | 'encerrado' | 'cancelado';
  Flg_Ativo: boolean;
}

export interface CollaboratorContactRow {
  Idf_Colaborador: string;
  Nme_Colaborador: string;
  Eml_Corporativo?: string | null;
  Eml_Secundario?: string | null;
  Tpo_Cargo?: string | null;
  Des_Departamento?: string | null;
  Des_Avatar_Url?: string | null;
  Tpo_Perfil?: string | null;
  Flg_Gestor_Master?: boolean | null;
  Idf_Empresa?: string | null;
}

let cachedTransporter: Transporter | null = null;
let cachedSmtpKey = '';

const RETRYABLE_SMTP_ERROR_CODES = new Set([
  'ETIMEDOUT',
  'ESOCKET',
  'ECONNECTION',
  'ECONNRESET',
  'ECONNREFUSED',
  'ETLS',
]);

export function cleanSmtpEnv(raw?: string | null): string {
  const trimmed = String(raw ?? '').trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export function resolveSmtpConfig() {
  const user = cleanSmtpEnv(process.env.EMAIL_USER);
  const rawPass = cleanSmtpEnv(process.env.EMAIL_PASS);
  const host = cleanSmtpEnv(process.env.SMTP_HOST) || 'smtp.gmail.com';
  const pass = host.toLowerCase().includes('gmail.com') ? rawPass.replace(/\s+/g, '') : rawPass;
  const rawPort = cleanSmtpEnv(process.env.SMTP_PORT);
  const explicitPort = rawPort ? Number(rawPort) : 0;
  const port = Number.isFinite(explicitPort) && explicitPort > 0 ? explicitPort : 465;
  const rawSecure = cleanSmtpEnv(process.env.SMTP_SECURE);
  const secure = rawSecure !== '' ? rawSecure === 'true' : port === 465;
  return { user, pass, host, port, secure, hasExplicitPort: Boolean(explicitPort) };
}

export function buildSmtpTransporter(config: {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
}): Transporter {
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    requireTLS: !config.secure,
    auth: { user: config.user, pass: config.pass },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
    tls: {
      rejectUnauthorized: true,
      minVersion: 'TLSv1.2',
    },
  });
}

export function isRetryableSmtpError(err: any): boolean {
  const code = String(err?.code || '').trim().toUpperCase();
  if (RETRYABLE_SMTP_ERROR_CODES.has(code)) return true;
  const msg = String(err?.message || '').toUpperCase();
  return Array.from(RETRYABLE_SMTP_ERROR_CODES).some((c) => msg.includes(c));
}

export function getSmtpSender(): string {
  return cleanSmtpEnv(process.env.EMAIL_FROM) || cleanSmtpEnv(process.env.EMAIL_USER);
}

export function getMailTransporter(): Transporter | null {
  const cfg = resolveSmtpConfig();
  if (!cfg.user || !cfg.pass) return null;

  const key = `${cfg.host}:${cfg.port}:${cfg.secure}:${cfg.user}`;
  if (!cachedTransporter || cachedSmtpKey !== key) {
    cachedTransporter = buildSmtpTransporter(cfg);
    cachedSmtpKey = key;
  }

  return cachedTransporter;
}

export const DEFAULT_TRAINING_APP_URL = 'https://pontuall.vercel.app';
const VERCEL_PREVIEW_HOST_REGEX = /-git-[a-z0-9-]+\.vercel\.app$/i;
const LOCAL_HOST_REGEX = /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\d+\.\d+\.\d+\.\d+)$/i;

export function resolveTrainingAppUrl(rawUrl?: string | null): string {
  const fallback = `${DEFAULT_TRAINING_APP_URL}/?open=trainings`;
  const clean = sanitizeHttpUrl(rawUrl);
  if (!clean) return fallback;
  try {
    const parsed = new URL(clean);
    if (
      VERCEL_PREVIEW_HOST_REGEX.test(parsed.hostname) ||
      LOCAL_HOST_REGEX.test(parsed.hostname)
    ) {
      return fallback;
    }
    if (!parsed.searchParams.has('open')) {
      parsed.searchParams.set('open', 'trainings');
    }
    return parsed.toString();
  } catch {
    return fallback;
  }
}

export function sanitizeHttpUrl(rawUrl?: string | null): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || /[\u0000-\u001F\u007F]/.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function formatDateTimePtBr(iso?: string | null): string {
  if (!iso) return 'Data a definir';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return 'Data a definir';
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(dt);
  } catch {
    return dt.toISOString().slice(0, 16).replace('T', ' ');
  }
}

export function formatTimePtBr(iso?: string | null): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      hour: '2-digit',
      minute: '2-digit',
    }).format(dt);
  } catch {
    return dt.toISOString().slice(11, 16);
  }
}

export function formatDatePtBr(iso?: string | null): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(dt);
  } catch {
    return dt.toISOString().slice(0, 10);
  }
}

export function parseMandatoryRoles(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((item) => String(item || '').trim()).filter(Boolean);
  }
  if (typeof raw === 'string' && raw.trim().startsWith('[')) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.map((item) => String(item || '').trim()).filter(Boolean);
      }
    } catch {
      return [];
    }
  }
  return [];
}

export function buildDispatchCopy(params: {
  training: TrainingRowDto;
  remainingSeats: number;
  appUrl?: string | null;
  customNote?: string | null;
}) {
  const { training, remainingSeats, appUrl, customNote } = params;
  const maxSeats = Number(training.Num_Max_Vagas || 0);
  const mandatoryRoles = parseMandatoryRoles(training.Des_Cargos_Obrigatorios_Json);

  const modalityLabel =
    training.Tpo_Modalidade === 'meet_ao_vivo'
      ? 'Google Meet (Ao Vivo)'
      : `Presencial${training.Des_Local ? ` • ${training.Des_Local}` : ''}`;

  const startDateLabel = formatDatePtBr(training.Dta_Inicio);
  const startTimeLabel = formatTimePtBr(training.Dta_Inicio);
  const startLabel = formatDateTimePtBr(training.Dta_Inicio);
  const endTimeLabel = formatTimePtBr(training.Dta_Fim);
  const regEndLabel = formatDatePtBr(training.Dta_Fim_Inscricao);

  const scheduleLine =
    startDateLabel !== '—'
      ? startTimeLabel
        ? `*Data:* ${startDateLabel} (${startTimeLabel}${endTimeLabel ? ` às ${endTimeLabel}` : ''})`
        : `*Data:* ${startDateLabel}`
      : `*Data:* ${startLabel}`;

  const seatsSummary =
    remainingSeats === 1
      ? `Resta 1 de ${maxSeats} vagas — sem lista de espera`
      : `Restam ${remainingSeats} de ${maxSeats} vagas — sem lista de espera`;

  const cleanAppUrl = appUrl ? resolveTrainingAppUrl(appUrl) : '';
  const lines = [
    `*Novo Treinamento*`,
    `*${training.Nme_Titulo}*`,
    ``,
    scheduleLine,
    `*Modalidade:* ${modalityLabel}`,
    `*Vagas:* ${seatsSummary}`,
    `*Inscrições até:* ${regEndLabel}`,
    ...(training.Flg_Obrigatorio
      ? [
          `*Obrigatório:*${
            mandatoryRoles.length > 0 ? ` ${mandatoryRoles.join(', ')}` : ' Sim'
          }`,
        ]
      : []),
    ...(customNote ? [``, String(customNote).trim().slice(0, 300)] : []),
    ...(cleanAppUrl ? [``, `*Inscreva-se no Pontual:*`, cleanAppUrl] : []),
  ];

  return {
    seatsSummary,
    modalityLabel,
    startLabel,
    endTimeLabel,
    regEndLabel,
    mandatoryRoles,
    chatCardText: lines.join('\n'),
    pushTitle: `Treinamento: ${training.Nme_Titulo}`,
    pushBody: `${startLabel} • ${seatsSummary}. Prazo até ${regEndLabel}.`,
    emailSubject: `[Pontuall] ${training.Nme_Titulo} — ${seatsSummary}`,
  };
}

export function buildDispatchEmailHtml(params: {
  recipientName: string;
  training: TrainingRowDto;
  remainingSeats: number;
  appUrl?: string | null;
  customNote?: string | null;
}): { subject: string; text: string; html: string } {
  const copy = buildDispatchCopy({
    training: params.training,
    remainingSeats: params.remainingSeats,
    appUrl: params.appUrl,
    customNote: params.customNote,
  });

  const safeRecipient = escapeHtml(params.recipientName || 'Colaborador(a)');
  const safeTitle = escapeHtml(params.training.Nme_Titulo);
  const safeModality = escapeHtml(copy.modalityLabel);
  const safeWhen = escapeHtml(
    `${copy.startLabel}${copy.endTimeLabel ? ` às ${copy.endTimeLabel}` : ''}`
  );
  const safeSeats = escapeHtml(copy.seatsSummary);
  const safeDeadline = escapeHtml(copy.regEndLabel);
  const safeDesc = escapeHtml(params.training.Des_Descricao || '');
  const safeNote = escapeHtml(params.customNote || '');
  const safeMandatory = escapeHtml(
    params.training.Flg_Obrigatorio
      ? copy.mandatoryRoles.length > 0
        ? `Obrigatório para: ${copy.mandatoryRoles.join(', ')}`
        : 'Treinamento Obrigatório'
      : ''
  );
  const safeAppUrl = escapeHtml(params.appUrl ? resolveTrainingAppUrl(params.appUrl) : '#');

  const text = [
    `Olá, ${params.recipientName || 'Colaborador(a)'}!`,
    '',
    copy.chatCardText.replace(/\*/g, ''),
  ].join('\n');

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:24px 12px;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#1e293b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
    <tr><td align="center">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border-radius:14px;border:1px solid #e2e8f0;overflow:hidden;">
        <tr><td style="height:5px;background:#670D20;"></td></tr>
        <tr><td style="padding:22px 28px;border-bottom:1px solid #f1f5f9;">
          <span style="color:#670D20;font-weight:800;font-size:18px;">PONTUAL</span>
          <span style="color:#64748b;font-size:12px;margin-left:8px;">| Treinamentos</span>
        </td></tr>
        <tr><td style="padding:26px 28px;">
          <p style="margin:0 0 12px;font-size:15px;">Olá, <strong>${safeRecipient}</strong>,</p>
          <h2 style="margin:0 0 14px;font-size:20px;color:#0f172a;">${safeTitle}</h2>
          ${safeMandatory ? `<div style="display:inline-block;margin:0 0 14px;padding:5px 10px;background:#fef2f2;border:1px solid #fecaca;color:#991b1b;border-radius:999px;font-size:12px;font-weight:700;">${safeMandatory}</div>` : ''}
          ${safeDesc ? `<p style="margin:0 0 16px;font-size:14px;color:#475569;line-height:1.5;">${safeDesc}</p>` : ''}
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-left:4px solid #670D20;border-radius:8px;margin-bottom:18px;">
            <tr><td style="padding:16px 18px;font-size:13.5px;line-height:1.7;color:#334155;">
              <div><strong>Modalidade:</strong> ${safeModality}</div>
              <div><strong>Data e Horário:</strong> ${safeWhen}</div>
              <div><strong>Vagas Disponíveis:</strong> <span style="color:#96183C;font-weight:800;">${safeSeats}</span></div>
              <div><strong>Prazo de Inscrição:</strong> até ${safeDeadline} (janela de 15 dias)</div>
            </td></tr>
          </table>
          ${safeNote ? `<p style="margin:0 0 16px;padding:10px 14px;background:#fffbeb;border:1px solid #fde68a;border-radius:8px;font-size:13px;color:#92400e;">${safeNote}</p>` : ''}
          ${safeAppUrl !== '#' ? `<a href="${safeAppUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;background:#670D20;color:#ffffff;text-decoration:none;font-size:14px;font-weight:700;padding:12px 24px;border-radius:8px;">Acessar Pontuall e Garantir Vaga</a>` : ''}
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  return { subject: copy.emailSubject, text, html };
}

export function buildWorkflowNotificationEmailHtml(params: {
  recipientName: string;
  headline: string;
  badge: string;
  bodyParagraphs: string[];
  training: TrainingRowDto;
  actionUrl?: string | null;
  actionLabel?: string;
}): { subject: string; text: string; html: string } {
  const safeRecipient = escapeHtml(params.recipientName || 'Colaborador(a)');
  const safeHeadline = escapeHtml(params.headline);
  const safeBadge = escapeHtml(params.badge);
  const safeTitle = escapeHtml(params.training.Nme_Titulo);
  const safeWhen = escapeHtml(formatDateTimePtBr(params.training.Dta_Inicio));
  const safeWhere = escapeHtml(
    params.training.Tpo_Modalidade === 'meet_ao_vivo'
      ? sanitizeHttpUrl(params.training.Url_Meet) || 'Google Meet (disponível na sua escala)'
      : params.training.Des_Local || 'Presencial'
  );
  const safeActionUrl = escapeHtml(sanitizeHttpUrl(params.actionUrl) || '#');
  const safeActionLabel = escapeHtml(params.actionLabel || 'Abrir no Pontuall');

  const paragraphsHtml = params.bodyParagraphs
    .map((p) => `<p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#334155;">${escapeHtml(p)}</p>`)
    .join('');

  const text = [
    `Olá, ${params.recipientName || 'Colaborador(a)'}!`,
    params.headline,
    ...params.bodyParagraphs,
    `Turma: ${params.training.Nme_Titulo} (${formatDateTimePtBr(params.training.Dta_Inicio)})`,
  ].join('\n\n');

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:24px 12px;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#1e293b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
    <tr><td align="center">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border-radius:14px;border:1px solid #e2e8f0;overflow:hidden;">
        <tr><td style="height:5px;background:#670D20;"></td></tr>
        <tr><td style="padding:22px 28px;border-bottom:1px solid #f1f5f9;">
          <span style="color:#670D20;font-weight:800;font-size:18px;">PONTUAL</span>
          <span style="color:#64748b;font-size:12px;margin-left:8px;">| ${safeBadge}</span>
        </td></tr>
        <tr><td style="padding:26px 28px;">
          <p style="margin:0 0 10px;font-size:14px;color:#475569;">Olá, <strong>${safeRecipient}</strong></p>
          <h2 style="margin:0 0 14px;font-size:19px;color:#0f172a;">${safeHeadline}</h2>
          ${paragraphsHtml}
          <div style="margin:16px 0 20px;padding:14px 16px;background:#f8fafc;border:1px solid #e2e8f0;border-left:4px solid #F59242;border-radius:8px;font-size:13px;line-height:1.6;">
            <div><strong>Treinamento:</strong> ${safeTitle}</div>
            <div><strong>Data/Hora:</strong> ${safeWhen}</div>
            <div><strong>Link / Local:</strong> ${safeWhere}</div>
          </div>
          ${safeActionUrl !== '#' ? `<a href="${safeActionUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;background:#670D20;color:#ffffff;text-decoration:none;font-size:14px;font-weight:700;padding:12px 24px;border-radius:8px;">${safeActionLabel}</a>` : ''}
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  return {
    subject: `[Pontuall] ${params.headline}`,
    text,
    html,
  };
}

export function buildExecutiveSummaryEmailHtml(payload: {
  senderName: string;
  periodLabel: string;
  departmentLabel: string;
  programLabel: string;
  kpis: {
    totalTrainings: number;
    occupancyRatePercent: number;
    totalSeatsFilled: number;
    totalSeatsOffered: number;
    mandatoryCompliancePercent: number;
    avgMeetAttendancePercent: number;
    noShowCount: number;
    noShowRatePercent: number;
    avgResponseSlaHours: number | null;
    totalDevelopmentHours: number;
    suspendedEmployeesCount: number;
  };
  topDepartments: Array<{
    department: string;
    attendanceRatePercent: number;
    mandatoryCompliancePercent: number;
    totalHours: number;
    noShowCount: number;
  }>;
}): { subject: string; text: string; html: string } {
  const safePeriod = escapeHtml(payload.periodLabel || 'Período Selecionado');
  const safeDept = escapeHtml(payload.departmentLabel || 'Todas as Filiais');
  const safeSender = escapeHtml(payload.senderName || 'Gestão de Pessoas');

  const deptRowsHtml = (payload.topDepartments || [])
    .slice(0, 15)
    .map(
      (d) => `
      <tr>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-weight:600;">${escapeHtml(d.department)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:right;">${escapeHtml(String(d.mandatoryCompliancePercent))}%</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:right;">${escapeHtml(String(d.attendanceRatePercent))}%</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:right;">${escapeHtml(String(d.noShowCount))}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:right;">${escapeHtml(String(d.totalHours))}h</td>
      </tr>`
    )
    .join('');

  const subject = `Relatório Executivo People Analytics — Treinamentos (${payload.periodLabel})`;
  const text = [
    `Relatório Executivo — Treinamentos (Pontuall)`,
    `Período: ${payload.periodLabel} | Filial: ${payload.departmentLabel}`,
    `Turmas: ${payload.kpis.totalTrainings} | Ocupação: ${payload.kpis.occupancyRatePercent}% (${payload.kpis.totalSeatsFilled}/${payload.kpis.totalSeatsOffered})`,
    `Compliance Obrigatórios: ${payload.kpis.mandatoryCompliancePercent}%`,
    `Presença Média Meet: ${payload.kpis.avgMeetAttendancePercent}% | No-Show: ${payload.kpis.noShowCount} (${payload.kpis.noShowRatePercent}%)`,
    `SLA Aprovação Líderes: ${payload.kpis.avgResponseSlaHours !== null ? `${payload.kpis.avgResponseSlaHours}h` : '—'} | Horas Desenvolvimento: ${payload.kpis.totalDevelopmentHours}h`,
    `Colaboradores Suspensos por No-Show: ${payload.kpis.suspendedEmployeesCount}`,
  ].join('\n');

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:24px 12px;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#1e293b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
    <tr><td align="center">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:640px;background:#ffffff;border-radius:14px;border:1px solid #e2e8f0;overflow:hidden;">
        <tr><td style="height:5px;background:#670D20;"></td></tr>
        <tr><td style="padding:22px 28px;border-bottom:1px solid #f1f5f9;">
          <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#96183C;letter-spacing:0.8px;">Diretoria • People Analytics</div>
          <h2 style="margin:6px 0 4px;font-size:20px;color:#0f172a;">Treinamentos (Ao Vivo &amp; Presencial)</h2>
          <div style="font-size:12.5px;color:#64748b;">Período: ${safePeriod} • Filial: ${safeDept}</div>
        </td></tr>
        <tr><td style="padding:24px 28px;">
          <table role="presentation" width="100%" cellspacing="8" cellpadding="0" style="margin-bottom:20px;">
            <tr>
              <td style="padding:12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;width:50%;">
                <div style="font-size:11px;color:#64748b;text-transform:uppercase;">Ocupação das Turmas</div>
                <div style="font-size:20px;font-weight:800;color:#0f172a;">${escapeHtml(String(payload.kpis.occupancyRatePercent))}%</div>
                <div style="font-size:12px;color:#475569;">${escapeHtml(String(payload.kpis.totalSeatsFilled))}/${escapeHtml(String(payload.kpis.totalSeatsOffered))} vagas em ${escapeHtml(String(payload.kpis.totalTrainings))} turmas</div>
              </td>
              <td style="padding:12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;width:50%;">
                <div style="font-size:11px;color:#64748b;text-transform:uppercase;">Compliance Obrigatórios</div>
                <div style="font-size:20px;font-weight:800;color:#670D20;">${escapeHtml(String(payload.kpis.mandatoryCompliancePercent))}%</div>
                <div style="font-size:12px;color:#475569;">Cargos obrigatórios (ex.: Gerentes de Filiais)</div>
              </td>
            </tr>
            <tr>
              <td style="padding:12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;">
                <div style="font-size:11px;color:#64748b;text-transform:uppercase;">Presença Real Meet vs No-Show</div>
                <div style="font-size:20px;font-weight:800;color:#047857;">${escapeHtml(String(payload.kpis.avgMeetAttendancePercent))}%</div>
                <div style="font-size:12px;color:#475569;">${escapeHtml(String(payload.kpis.noShowCount))} No-Shows (${escapeHtml(String(payload.kpis.noShowRatePercent))}%) • ${escapeHtml(String(payload.kpis.suspendedEmployeesCount))} suspensos</div>
              </td>
              <td style="padding:12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;">
                <div style="font-size:11px;color:#64748b;text-transform:uppercase;">Horas &amp; SLA Líderes</div>
                <div style="font-size:20px;font-weight:800;color:#0f172a;">${escapeHtml(String(payload.kpis.totalDevelopmentHours))}h</div>
                <div style="font-size:12px;color:#475569;">SLA médio líderes: ${payload.kpis.avgResponseSlaHours !== null ? `${escapeHtml(String(payload.kpis.avgResponseSlaHours))}h` : '—'}</div>
              </td>
            </tr>
          </table>
          ${
            deptRowsHtml
              ? `<h3 style="margin:0 0 10px;font-size:14px;color:#0f172a;">Desempenho por Filial / Departamento</h3>
                 <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;font-size:12.5px;border:1px solid #e2e8f0;">
                   <thead>
                     <tr style="background:#f8fafc;color:#475569;">
                       <th style="padding:8px 10px;text-align:left;border-bottom:1px solid #e2e8f0;">Filial / Depto</th>
                       <th style="padding:8px 10px;text-align:right;border-bottom:1px solid #e2e8f0;">Obrig.</th>
                       <th style="padding:8px 10px;text-align:right;border-bottom:1px solid #e2e8f0;">Presença</th>
                       <th style="padding:8px 10px;text-align:right;border-bottom:1px solid #e2e8f0;">No-Show</th>
                       <th style="padding:8px 10px;text-align:right;border-bottom:1px solid #e2e8f0;">Horas</th>
                     </tr>
                   </thead>
                   <tbody>${deptRowsHtml}</tbody>
                 </table>`
              : ''
          }
          <p style="margin:18px 0 0;font-size:11.5px;color:#64748b;">Relatório gerado por ${safeSender} via Pontuall People Analytics.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  return { subject, text, html };
}

export function resolveCollaboratorEmail(
  row?: Pick<CollaboratorContactRow, 'Eml_Corporativo' | 'Eml_Secundario'> | null
): string | null {
  if (!row || typeof row !== 'object') return null;
  const primary = typeof row.Eml_Corporativo === 'string' ? row.Eml_Corporativo.trim() : '';
  if (isValidEmail(primary)) return primary;
  const secondary = typeof row.Eml_Secundario === 'string' ? row.Eml_Secundario.trim() : '';
  if (isValidEmail(secondary)) return secondary;
  return null;
}

export interface EmailBatchStats {
  attempted: number;
  sent: number;
  failed: number;
  simulated: boolean;
  reason?: string;
}

export function describeSmtpFailure(err: any): {
  errorCode: string;
  errorMessage: string;
} {
  const code = String(err?.code || '').trim().toUpperCase();
  const responseCode = err?.responseCode ? String(err.responseCode).trim() : '';
  const rawResp = String(err?.response || err?.message || '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const combined = [code, responseCode, rawResp].filter(Boolean).join(' ');
  const scrubbedDetail = rawResp
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[e-mail]')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 110);

  if (
    /5\.4\.5|daily\s+(user\s+)?sending\s+(limit|quota)|sending\s+limit\s+exceeded|too\s+many\s+messages/i.test(
      combined
    )
  ) {
    return {
      errorCode: responseCode === '550' || /5\.4\.5/.test(combined) ? '550 5.4.5' : code || responseCode || 'SMTP_DAILY_LIMIT',
      errorMessage:
        'Limite diário de envios da conta SMTP/Gmail atingido (550 5.4.5). Aguarde o reset de 24h ou configure outro remetente/provedor SMTP.',
    };
  }

  if (
    code === 'EAUTH' ||
    responseCode === '535' ||
    /5\.7\.8|invalid login|username and password not accepted|authentication failed/i.test(combined)
  ) {
    return {
      errorCode: code || responseCode || 'EAUTH',
      errorMessage:
        'Autenticação SMTP recusada (535/EAUTH). Verifique EMAIL_USER e a Senha de App em EMAIL_PASS.',
    };
  }

  if (isRetryableSmtpError(err)) {
    const netTag = code || 'NETWORK';
    return {
      errorCode: netTag,
      errorMessage: `Não foi possível conectar ao servidor SMTP (${netTag}). Verifique SMTP_HOST, SMTP_PORT e conectividade.`,
    };
  }

  if (code === 'EENVELOPE' || ['501', '550', '551', '553'].includes(responseCode)) {
    const tag = [code, responseCode].filter(Boolean).join(' ') || 'EENVELOPE';
    return {
      errorCode: tag,
      errorMessage: `Envelope SMTP recusado (${tag})${
        scrubbedDetail ? `: ${scrubbedDetail}` : '. Verifique remetente EMAIL_USER e destinatários.'
      }`,
    };
  }

  const tag = [code, responseCode].filter(Boolean).join(' ') || 'SMTP_ERROR';
  return {
    errorCode: tag,
    errorMessage: `Falha ao enviar e-mail pelo SMTP (${tag}${scrubbedDetail ? `: ${scrubbedDetail}` : ''}).`,
  };
}

export async function sendMailSafe(params: {
  to: string | string[];
  bcc?: string[];
  subject: string;
  text: string;
  html: string;
}): Promise<{
  sent: boolean;
  simulated: boolean;
  messageId?: string;
  errorCode?: string;
  errorMessage?: string;
}> {
  const transporter = getMailTransporter();
  const sender = getSmtpSender();
  if (!transporter || !sender) {
    return {
      sent: false,
      simulated: true,
      errorCode: 'SMTP_NOT_CONFIGURED',
      errorMessage: 'Variáveis SMTP (EMAIL_USER / EMAIL_PASS) não configuradas no servidor.',
    };
  }

  if (!isValidEmail(sender)) {
    return {
      sent: false,
      simulated: false,
      errorCode: 'INVALID_SMTP_USER',
      errorMessage: 'Variável EMAIL_USER não contém um endereço de e-mail válido.',
    };
  }

  const toList = Array.from(
    new Set(
      (Array.isArray(params.to) ? params.to : [params.to])
        .map((e) => String(e || '').trim())
        .filter((e) => isValidEmail(e))
    )
  );
  const bccList = Array.from(
    new Set(
      (params.bcc || [])
        .map((e) => String(e || '').trim())
        .filter((e) => isValidEmail(e))
    )
  );
  if (toList.length === 0 && bccList.length === 0) {
    return {
      sent: false,
      simulated: false,
      errorCode: 'NO_VALID_RECIPIENT',
      errorMessage: 'Nenhum destinatário possui e-mail válido cadastrado.',
    };
  }

  const mailOptions = {
    from: `"Pontual Gestão de Pessoas" <${sender}>`,
    replyTo: `"Suporte Pontual" <${sender}>`,
    to: toList.length > 0 ? toList.join(', ') : sender,
    ...(bccList.length > 0 ? { bcc: bccList.join(', ') } : {}),
    subject: params.subject,
    text: params.text,
    html: params.html,
  };

  try {
    const info = await transporter.sendMail(mailOptions);
    return { sent: true, simulated: false, messageId: info.messageId };
  } catch (err: any) {
    const cfg = resolveSmtpConfig();
    if (!cfg.hasExplicitPort && cfg.port === 465 && isRetryableSmtpError(err)) {
      cachedTransporter = null;
      cachedSmtpKey = '';
      try {
        const fallbackTransporter = buildSmtpTransporter({
          host: cfg.host,
          port: 587,
          secure: false,
          user: cfg.user,
          pass: cfg.pass,
        });
        const info = await fallbackTransporter.sendMail(mailOptions);
        cachedTransporter = fallbackTransporter;
        cachedSmtpKey = `${cfg.host}:587:false:${cfg.user}`;
        return { sent: true, simulated: false, messageId: info.messageId };
      } catch (fallbackErr: any) {
        err = fallbackErr;
      }
    }

    const { errorCode, errorMessage } = describeSmtpFailure(err);
    console.warn(
      '[TrainingMail] Falha ao enviar e-mail:',
      maskEmail(toList[0] || bccList[0] || sender),
      errorCode
    );
    return { sent: false, simulated: false, errorCode, errorMessage };
  }
}

export async function sendMailBatchTracked(
  messages: Array<{ to: string | string[]; bcc?: string[]; subject: string; text: string; html: string }>
): Promise<EmailBatchStats> {
  if (!messages || messages.length === 0) {
    return {
      attempted: 0,
      sent: 0,
      failed: 0,
      simulated: false,
      reason: 'Nenhum destinatário possui e-mail válido cadastrado (corporativo ou secundário).',
    };
  }

  let sent = 0;
  let failed = 0;
  let simulated = false;
  let firstErrorCode = '';
  let firstErrorMessage = '';

  for (const msg of messages) {
    const res = await sendMailSafe(msg);
    if (res.sent) {
      sent += 1;
    } else {
      failed += 1;
      if (res.simulated) simulated = true;
      if (!firstErrorCode && res.errorCode) firstErrorCode = res.errorCode;
      if (!firstErrorMessage && res.errorMessage) firstErrorMessage = res.errorMessage;
    }
  }

  let reason: string | undefined;
  if (sent === 0) {
    reason = simulated
      ? 'Variáveis SMTP (EMAIL_USER / EMAIL_PASS) não configuradas no servidor.'
      : firstErrorMessage ||
        `Falha ao enviar e-mail pelo SMTP${firstErrorCode ? ` (${firstErrorCode})` : ''}. Verifique Senha de App e provedor.`;
  } else if (failed > 0) {
    reason = `${sent} e-mail(s) enviado(s); ${failed} falha(s)${
      firstErrorMessage ? `: ${firstErrorMessage}` : firstErrorCode ? ` (${firstErrorCode})` : ''
    }`;
  }

  return {
    attempted: messages.length,
    sent,
    failed,
    simulated,
    ...(reason ? { reason } : {}),
  };
}

export async function insertChatMessageDual(params: {
  companyId: string;
  senderId: string;
  senderName: string;
  senderRole: string;
  senderAvatar: string;
  recipientId: string | null;
  text: string;
  channelId?: string;
  channelName?: string;
  channelDesc?: string;
  channelMembers?: string[];
}): Promise<boolean> {
  let bneOk = false;

  if (isUuid(params.senderId)) {
    try {
      const { error } = await supabaseAdmin.from('TAB_Mensagem_Chat').insert({
        Idf_Colaborador_Remetente: params.senderId,
        Idf_Colaborador_Destinatario:
          params.recipientId && isUuid(params.recipientId) ? params.recipientId : null,
        Des_Conteudo: params.text,
        Dta_Envio: new Date().toISOString(),
      });
      if (!error) bneOk = true;
    } catch {
      // Fallback para espelhamento em messages
    }
  }

  const cleanCompany = (params.companyId || 'demo').replace(/[^a-zA-Z0-9_-]/g, '_');
  let scopedChannel: string;

  if (params.recipientId) {
    const pair = [params.senderId, params.recipientId].sort().join('_');
    scopedChannel = `cmp_${cleanCompany}__direct_${pair}`;
  } else {
    const rawGroup =
      typeof params.channelId === 'string' && /^grupo_[a-zA-Z0-9_-]{3,64}$/.test(params.channelId)
        ? params.channelId
        : 'grupo_treinamentos';
    const resolvedName =
      typeof params.channelName === 'string' && params.channelName.trim()
        ? params.channelName.trim().slice(0, 80)
        : 'Treinamentos Ao Vivo';
    const resolvedDesc =
      typeof params.channelDesc === 'string' && params.channelDesc.trim()
        ? params.channelDesc.trim().slice(0, 140)
        : 'Divulgação de turmas de treinamento';
    const resolvedMembers =
      Array.isArray(params.channelMembers) && params.channelMembers.length > 0
        ? Array.from(
            new Set(params.channelMembers.map((id) => String(id || '').trim()).filter(Boolean))
          )
        : ['__PUBLIC__'];

    scopedChannel = `cmp_${cleanCompany}__${rawGroup}`;
    const systemMetaScoped = `cmp_${cleanCompany}__system_meta`;

    try {
      const { error: chErr } = await supabaseAdmin.from('chat_channels').upsert([
        {
          id: scopedChannel,
          name: resolvedName,
          description: resolvedDesc,
          badge: 'Treinos',
          created_by: params.senderName || 'RH / Gestão',
          members: resolvedMembers,
        },
      ]);
      if (chErr) {
        await supabaseAdmin.from('chat_channels').upsert([
          {
            id: scopedChannel,
            name: resolvedName,
            description: resolvedDesc,
            badge: 'Treinos',
            created_by: params.senderName || 'RH / Gestão',
          },
        ]);
      }
    } catch {
      // Tabela auxiliar opcional
    }

    try {
      await supabaseAdmin
        .from('messages')
        .delete()
        .eq('channel', systemMetaScoped)
        .eq('recipient_id', `group_meta_id:${rawGroup}`);
      await supabaseAdmin.from('messages').insert([
        {
          channel: systemMetaScoped,
          recipient_id: `group_meta_id:${rawGroup}`,
          attachment: JSON.stringify({
            id: rawGroup,
            name: resolvedName,
            desc: resolvedDesc,
            badge: 'Treinos',
            members: resolvedMembers,
          }),
          text: '__group_meta__',
          sender_id: 'system_meta',
          sender_name: params.senderName || 'Gestão',
          sender_role: params.senderRole || 'Gestor',
          sender_avatar: params.senderAvatar || '',
        },
      ]);
    } catch {
      // Fallback opcional de metadados
    }
  }

  try {
    const { error } = await supabaseAdmin.from('messages').insert([
      {
        sender_id: params.senderId,
        sender_name: params.senderName || 'Gestor / RH',
        sender_role: params.senderRole || 'Gestor',
        sender_avatar: params.senderAvatar || '',
        text: params.text,
        channel: scopedChannel,
        recipient_id: params.recipientId,
      },
    ]);
    if (!error) return true;
  } catch {
    // Tabela auxiliar opcional
  }

  return bneOk;
}

export async function insertNotificationsBatch(params: {
  recipientIds: string[];
  title: string;
  message: string;
  actionRequired?: boolean;
}): Promise<number> {
  const uniqueIds = Array.from(new Set(params.recipientIds.filter((id) => isUuid(id))));
  if (uniqueIds.length === 0) return 0;

  const nowIso = new Date().toISOString();
  const rows = uniqueIds.map((targetId) => ({
    Idf_Colaborador_Destino: targetId,
    Titulo_Notificacao: params.title.slice(0, 150),
    Des_Mensagem: params.message,
    Tpo_Notificacao: 'training',
    Flg_Lida: false,
    Flg_Acao_Requerida: Boolean(params.actionRequired),
    Dta_Envio: nowIso,
    Dta_Exclusao: null,
  }));

  const { error } = await supabaseAdmin.from('TAB_Notificacao').insert(rows);
  if (error) {
    console.warn('[TrainingNotifications] Erro ao inserir TAB_Notificacao:', error.message);
    return 0;
  }

  void sendWebPushToEmployees({
    employeeIds: uniqueIds,
    payload: {
      title: params.title,
      body: params.message,
      url: '/',
      tag: 'pontual-training',
      requireInteraction: Boolean(params.actionRequired),
    },
  }).catch(() => undefined);

  return rows.length;
}

export async function resolveDirectLeaderIds(
  employeeId: string,
  companyId: string
): Promise<CollaboratorContactRow[]> {
  if (!isUuid(employeeId) || !isUuid(companyId)) return [];

  const { data: links } = await supabaseAdmin
    .from('TAB_Gestor_Colaborador')
    .select('Idf_Gestor')
    .eq('Idf_Colaborador', employeeId);

  const leaderIds = Array.from(
    new Set((links || []).map((l: any) => l.Idf_Gestor).filter((id: unknown) => isUuid(id)))
  );

  if (leaderIds.length > 0) {
    const { data: managers } = await supabaseAdmin
      .from('TAB_Colaborador')
      .select('Idf_Colaborador, Nme_Colaborador, Eml_Corporativo, Eml_Secundario, Tpo_Cargo, Des_Departamento, Des_Avatar_Url, Tpo_Perfil, Flg_Gestor_Master, Idf_Empresa')
      .in('Idf_Colaborador', leaderIds)
      .eq('Idf_Empresa', companyId)
      .eq('Flg_Ativo', true);

    const sectorManagers = (managers || []).filter(
      (m: any) =>
        m &&
        String(m.Tpo_Perfil || '').toLowerCase() !== 'rh' &&
        String(m.Tpo_Perfil || '').toLowerCase() !== 'admin' &&
        m.Flg_Gestor_Master !== true
    );

    if (sectorManagers.length > 0) {
      return sectorManagers as CollaboratorContactRow[];
    }
  }

  // Fallback apenas para gestores de setor ativos da mesma empresa (RH não aprova inscrições)
  const { data: fallbackManagers } = await supabaseAdmin
    .from('TAB_Colaborador')
    .select('Idf_Colaborador, Nme_Colaborador, Eml_Corporativo, Eml_Secundario, Tpo_Cargo, Des_Departamento, Des_Avatar_Url, Tpo_Perfil, Flg_Gestor_Master, Idf_Empresa')
    .eq('Idf_Empresa', companyId)
    .eq('Flg_Ativo', true)
    .eq('Tpo_Perfil', 'gestor')
    .eq('Flg_Gestor_Master', false)
    .limit(5);

  return (fallbackManagers || []) as CollaboratorContactRow[];
}
