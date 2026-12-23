import { describe, expect, it } from 'vitest';
import { Employee, Shift } from '@/types';
import {
  buildAuditCsv,
  buildBulkShiftsSummary,
  buildEmployeeUpdateDiff,
  buildShiftUpdateDiff,
  computeAuditSummaryMetrics,
  formatAuditDiffEntries,
  isRhAuditor,
  resolveAuditActorRole,
  sanitizeAuditSnapshot,
} from '../domain/auditDomain';
import { AuditEvent } from '../types/audit';

function makeEmployee(overrides: Partial<Employee> = {}): Employee {
  return {
    id: 'emp-1',
    name: 'Maria Silva',
    role: 'Analista',
    department: 'Operações',
    avatar: '',
    email: 'maria@empresa.com',
    phone: '(11) 99999-0000',
    standardHoursPerWeek: 40,
    contractType: 'CLT',
    roleType: 'colaborador',
    ...overrides,
  };
}

function makeShift(overrides: Partial<Shift> = {}): Shift {
  return {
    id: 'shift-1',
    employeeId: 'emp-1',
    date: '2026-12-20',
    startTime: '08:00',
    endTime: '17:00',
    breakMinutes: 60,
    status: 'published',
    attendanceStatus: 'pending',
    type: 'regular',
    title: 'Turno Regular',
    workplace: 'Matriz',
    ...overrides,
  };
}

describe('auditDomain', () => {
  describe('isRhAuditor e resolveAuditActorRole', () => {
    it('identifica corretamente quem tem acesso de auditoria RH', () => {
      expect(isRhAuditor({ isRh: true })).toBe(true);
      expect(isRhAuditor({ roleType: 'rh' })).toBe(true);
      expect(isRhAuditor({ isMasterManager: true })).toBe(true);
      expect(isRhAuditor({ roleType: 'gestor', isRh: false, isMasterManager: false })).toBe(false);
      expect(isRhAuditor({ roleType: 'colaborador' })).toBe(false);
      expect(isRhAuditor(null)).toBe(false);
    });

    it('resolve o papel do autor para o snapshot de auditoria', () => {
      expect(resolveAuditActorRole({ isRh: true })).toBe('rh');
      expect(resolveAuditActorRole({ isMasterManager: true })).toBe('rh');
      expect(resolveAuditActorRole({ roleType: 'gestor' })).toBe('gestor');
      expect(resolveAuditActorRole({ roleType: 'colaborador' })).toBe('colaborador');
      expect(resolveAuditActorRole(null)).toBe('sistema');
    });
  });

  describe('sanitizeAuditSnapshot (LGPD e tamanho enxuto)', () => {
    it('remove chaves sensíveis, substitui data URIs e trunca textos longos', () => {
      const longText = 'A'.repeat(300);
      const sanitized = sanitizeAuditSnapshot({
        nome: 'João',
        senha: 'secret',
        Des_Senha_Hash: '$2b$12$hash',
        accessToken: 'jwt-token',
        avatar: 'https://example.com/a.png',
        documentUrl: 'data:application/pdf;base64,AAAA',
        comprovante: 'data:image/png;base64,BBBB',
        observacao: longText,
        cid: 'A00',
        nulo: undefined,
      });

      expect(sanitized).not.toBeNull();
      expect(sanitized?.nome).toBe('João');
      expect(sanitized?.senha).toBeUndefined();
      expect(sanitized?.Des_Senha_Hash).toBeUndefined();
      expect(sanitized?.accessToken).toBeUndefined();
      expect(sanitized?.avatar).toBeUndefined();
      expect(sanitized?.documentUrl).toBeUndefined();
      expect(sanitized?.cid).toBeUndefined();
      expect(sanitized?.comprovante).toBe('[anexo omitido]');
      expect(String(sanitized?.observacao).length).toBeLessThanOrEqual(241);
      expect(String(sanitized?.observacao).endsWith('…')).toBe(true);
    });

    it('retorna null quando não restam campos válidos', () => {
      expect(sanitizeAuditSnapshot({ senha: '123', token: 'abc' })).toBeNull();
      expect(sanitizeAuditSnapshot(null)).toBeNull();
    });
  });

  describe('buildEmployeeUpdateDiff', () => {
    it('detecta alterações de papel, contrato, valor/hora PJ e gestor vinculado', () => {
      const mgrA = makeEmployee({ id: 'mgr-a', name: 'Ana Gestora', roleType: 'gestor' });
      const mgrB = makeEmployee({ id: 'mgr-b', name: 'Bruno Gestor', roleType: 'gestor' });
      const before = makeEmployee({ managerIds: ['mgr-a'], contractType: 'CLT', hourlyRate: 0 });
      const after = makeEmployee({
        managerIds: ['mgr-b'],
        roleType: 'gestor',
        contractType: 'PJ',
        hourlyRate: 85.5,
      });

      const diff = buildEmployeeUpdateDiff(before, after, [mgrA, mgrB]);
      expect(diff.changed).toBe(true);
      expect(diff.before?.contractType).toBe('CLT');
      expect(diff.after?.contractType).toBe('PJ');
      expect(diff.after?.hourlyRate).toBe(85.5);
      expect(diff.before?.gestorResponsavel).toBe('Ana Gestora');
      expect(diff.after?.gestorResponsavel).toBe('Bruno Gestor');
      expect(diff.summary).toContain('Maria Silva');
      expect(diff.summary).toContain('CLT → PJ');
      expect(diff.summary).toContain('R$ 85,50');
    });

    it('retorna changed false quando os dados auditáveis são idênticos', () => {
      const emp = makeEmployee();
      const diff = buildEmployeeUpdateDiff(emp, { ...emp }, [emp]);
      expect(diff.changed).toBe(false);
      expect(diff.before).toBeNull();
      expect(diff.after).toBeNull();
    });
  });

  describe('buildShiftUpdateDiff', () => {
    it('gera diff limpo ignorando tag interna [WP:...]', () => {
      const before = makeShift({ notes: '[WP:{"name":"Matriz"}] Observação antiga' });
      const after = makeShift({
        startTime: '09:00',
        endTime: '18:00',
        attendanceStatus: 'present',
        workplace: 'Filial Sul',
        notes: '[WP:{"name":"Filial Sul"}] Observação antiga',
      });

      const diff = buildShiftUpdateDiff(before, after, 'Maria Silva', 'Troca de posto');
      expect(diff.changed).toBe(true);
      expect(diff.before?.notes).toBeUndefined();
      expect(diff.before?.startTime).toBe('08:00');
      expect(diff.after?.startTime).toBe('09:00');
      expect(diff.after?.workplace).toBe('Filial Sul');
      expect(diff.summary).toContain('Motivo: "Troca de posto"');
    });
  });

  describe('buildBulkShiftsSummary', () => {
    it('consolida operações em lote em um único resumo com limite de nomes', () => {
      const employeesList = Array.from({ length: 10 }, (_, idx) =>
        makeEmployee({ id: `emp-${idx}`, name: `Colab ${idx + 1}` })
      );
      const shifts = employeesList.map((e, idx) => ({
        date: idx % 2 === 0 ? '2026-12-01' : '2026-12-05',
        employeeId: e.id,
        startTime: '08:00',
        endTime: '17:00',
        title: 'Escala Padrão',
      }));

      const res = buildBulkShiftsSummary({
        operation: 'criar',
        shifts,
        employeesList,
        templateName: 'Semana Comercial',
      });

      expect(res.targetName).toBe('Modelo: Semana Comercial');
      expect(res.summary).toContain('Criou 10 turno(s)');
      expect(res.summary).toContain('2026-12-01 a 2026-12-05');
      expect(res.metadata?.quantidade).toBe(10);
      const affected = res.metadata?.colaboradoresAfetados as string[];
      expect(affected).toHaveLength(9);
      expect(affected[8]).toBe('+2 outro(s)');
    });
  });

  describe('formatAuditDiffEntries e computeAuditSummaryMetrics', () => {
    it('formata rótulos em português, moeda e booleanos', () => {
      const entries = formatAuditDiffEntries(
        { hourlyRate: 40, contractType: 'CLT' },
        { hourlyRate: 75.25, contractType: 'PJ', overtimePolicy: 'banco_horas' }
      );
      const rateEntry = entries.find((e) => e.key === 'hourlyRate');
      expect(rateEntry?.label).toBe('Valor/Hora PJ');
      expect(rateEntry?.before).toBe('R$ 40,00');
      expect(rateEntry?.after).toBe('R$ 75,25');
      const policyEntry = entries.find((e) => e.key === 'overtimePolicy');
      expect(policyEntry?.after).toBe('Banco de Horas');
    });

    it('calcula métricas resumidas corretamente', () => {
      const metrics = computeAuditSummaryMetrics([
        { module: 'equipe', action: 'inativar' },
        { module: 'escalas', action: 'excluir' },
        { module: 'aprovacoes', action: 'aprovar' },
        { module: 'pj', action: 'recusar' },
        { module: 'treinamentos', action: 'criar' },
      ]);
      expect(metrics).toEqual({
        total: 5,
        destructiveCount: 2,
        decisionsCount: 2,
        teamAndPjChangesCount: 2,
      });
    });
  });

  describe('buildAuditCsv', () => {
    it('gera CSV com BOM UTF-8, separador ponto-e-vírgula e neutraliza Formula Injection', () => {
      const event: AuditEvent = {
        id: 'aud-1',
        companyId: 'cmp-1',
        actorId: 'usr-1',
        actorName: '=CMD()',
        actorEmail: 'gestor@empresa.com',
        actorRole: 'gestor',
        module: 'equipe',
        action: 'editar',
        entityName: 'colaborador',
        entityId: 'emp-1',
        targetName: '+1+1',
        summary: '@SUM(A1:A2)',
        before: { cargo: '-2' },
        after: { cargo: 'Líder' },
        metadata: null,
        createdAt: '2026-12-22T15:30:00.000Z',
      };

      const csv = buildAuditCsv([event]);
      expect(csv.startsWith('\uFEFF')).toBe(true);
      expect(csv).toContain(';');
      expect(csv).toContain('"\'=CMD()"');
      expect(csv).toContain('"\'+1+1"');
      expect(csv).toContain('"\'@SUM(A1:A2)"');
    });
  });
});
