import { describe, it, expect } from 'vitest';
import type { Shift } from '@/types';
import {
  resolveEmployeeScheduleSnapshot,
  resolveTodayShiftDisplay,
  resolveTodayWorkplaceMapsUrl,
} from '../domain/todayScheduleDomain';

function makeShift(overrides: Partial<Shift> = {}): Shift {
  return {
    id: 'shift-1',
    employeeId: 'emp-1',
    date: '2026-12-14',
    startTime: '08:00',
    endTime: '17:00',
    breakMinutes: 60,
    status: 'published',
    attendanceStatus: 'pending',
    type: 'regular',
    title: 'Turno Operacional',
    ...overrides,
  };
}

describe('todayScheduleDomain', () => {
  const todayIso = '2026-12-14';

  describe('sem escala publicada para hoje', () => {
    it('retorna no_shift quando não há turnos, quando são passados, rascunhos ou de outro colaborador', () => {
      const scenarios: Shift[][] = [
        [],
        [makeShift({ id: 'past', date: '2026-12-10' })],
        [makeShift({ id: 'draft', date: todayIso, status: 'draft' })],
        [makeShift({ id: 'other', employeeId: 'emp-2', date: todayIso })],
      ];

      for (const shifts of scenarios) {
        const snap = resolveEmployeeScheduleSnapshot({
          shifts,
          employeeId: 'emp-1',
          todayIso,
        });

        expect(snap.hasTodayShift).toBe(false);
        expect(snap.todayShift).toBeUndefined();
        expect(snap.todayShifts).toEqual([]);
        expect(snap.punchState).toBe('no_shift');
        expect(snap.statusLabel).toBe('Sem escala hoje');
        expect(snap.canPunch).toBe(false);
        expect(snap.nextUpcomingShift).toBeUndefined();
        expect(resolveTodayShiftDisplay(snap.todayShift)).toBeNull();
      }
    });

    it('identifica o próximo turno futuro mais próximo mesmo com datas fora de ordem e formato DD/MM/AAAA', () => {
      const shifts: Shift[] = [
        makeShift({ id: 'past', date: '2026-12-01' }),
        makeShift({ id: 'draft-soon', date: '2026-12-15', status: 'draft' }),
        makeShift({ id: 'later', date: '2026-12-20', startTime: '09:00', endTime: '18:00' }),
        makeShift({ id: 'earliest-late-hour', date: '16/12/2026', startTime: '14:00', endTime: '22:00' }),
        makeShift({ id: 'earliest-early-hour', date: '16/12/2026', startTime: '08:00', endTime: '12:00' }),
      ];

      const snap = resolveEmployeeScheduleSnapshot({
        shifts,
        employeeId: 'emp-1',
        todayIso,
      });

      expect(snap.hasTodayShift).toBe(false);
      expect(snap.punchState).toBe('no_shift');
      expect(snap.nextUpcomingShift?.id).toBe('earliest-early-hour');
    });
  });

  describe('com turno publicado para hoje', () => {
    it('resolve awaiting_start, in_progress e completed corretamente', () => {
      const awaiting = resolveEmployeeScheduleSnapshot({
        shifts: [makeShift({ startTime: '09:00', endTime: '18:00', title: '' })],
        employeeId: 'emp-1',
        todayIso,
      });
      expect(awaiting.hasTodayShift).toBe(true);
      expect(awaiting.punchState).toBe('awaiting_start');
      expect(awaiting.statusLabel).toBe('Aguardando início');
      expect(awaiting.canPunch).toBe(true);

      const display = resolveTodayShiftDisplay(awaiting.todayShift);
      expect(display).toEqual({
        startTime: '09:00',
        endTime: '18:00',
        durationHours: 8,
        title: 'Turno Regular',
      });
      expect(display?.title).not.toBe('Comercial (5x2)');

      const inProgress = resolveEmployeeScheduleSnapshot({
        shifts: [makeShift({ checkInTime: '08:02' })],
        employeeId: 'emp-1',
        todayIso,
      });
      expect(inProgress.punchState).toBe('in_progress');
      expect(inProgress.statusLabel).toBe('Expediente em andamento');
      expect(inProgress.canPunch).toBe(true);

      const completed = resolveEmployeeScheduleSnapshot({
        shifts: [makeShift({ checkInTime: '08:00', checkOutTime: '17:05' })],
        employeeId: 'emp-1',
        todayIso,
      });
      expect(completed.punchState).toBe('completed');
      expect(completed.statusLabel).toBe('Jornada concluída');
      expect(completed.canPunch).toBe(false);
    });

    it('suporta múltiplos turnos no mesmo dia e respeita seleção explícita', () => {
      const s1 = makeShift({
        id: 't1',
        date: '14/12/2026',
        startTime: '08:00',
        endTime: '12:00',
        checkInTime: '08:00',
        checkOutTime: '12:00',
      });
      const s2 = makeShift({
        id: 't2',
        date: todayIso,
        startTime: '14:00',
        endTime: '18:00',
      });

      const autoSelected = resolveEmployeeScheduleSnapshot({
        shifts: [s2, s1],
        employeeId: 'emp-1',
        todayIso,
      });
      expect(autoSelected.todayShifts.map(s => s.id)).toEqual(['t1', 't2']);
      expect(autoSelected.todayShift?.id).toBe('t2');
      expect(autoSelected.punchState).toBe('awaiting_start');

      const explicitSelected = resolveEmployeeScheduleSnapshot({
        shifts: [s2, s1],
        employeeId: 'emp-1',
        todayIso,
        selectedTodayShiftId: 't1',
      });
      expect(explicitSelected.todayShift?.id).toBe('t1');
      expect(explicitSelected.punchState).toBe('completed');
    });
  });

  describe('resolveTodayWorkplaceMapsUrl', () => {
    it('retorna null quando não há turno hoje, quando é remoto ou quando é placeholder sem coordenadas', () => {
      expect(
        resolveTodayWorkplaceMapsUrl({
          hasTodayShift: false,
          isRemote: false,
          latitude: -23.5505,
          longitude: -46.6333,
          address: 'Av. Paulista, 1000',
        })
      ).toBeNull();

      expect(
        resolveTodayWorkplaceMapsUrl({
          hasTodayShift: true,
          isRemote: true,
          latitude: -23.5505,
          longitude: -46.6333,
          address: 'Av. Paulista, 1000',
        })
      ).toBeNull();

      expect(
        resolveTodayWorkplaceMapsUrl({
          hasTodayShift: true,
          isRemote: false,
          latitude: 0,
          longitude: 0,
          address: 'Endereço definido pelo gestor',
        })
      ).toBeNull();

      expect(
        resolveTodayWorkplaceMapsUrl({
          hasTodayShift: true,
          isRemote: false,
          latitude: 0,
          longitude: 0,
          address: 'Trabalho Remoto / Domiciliar',
        })
      ).toBeNull();
    });

    it('gera URL com coordenadas reais ou endereço físico válido', () => {
      expect(
        resolveTodayWorkplaceMapsUrl({
          hasTodayShift: true,
          isRemote: false,
          latitude: -23.5505,
          longitude: -46.6333,
          address: 'Av. Paulista, 1000',
        })
      ).toBe('https://www.google.com/maps/dir/?api=1&destination=-23.5505,-46.6333');

      expect(
        resolveTodayWorkplaceMapsUrl({
          hasTodayShift: true,
          isRemote: false,
          latitude: 0,
          longitude: 0,
          address: 'Av. Paulista, 1000 - São Paulo',
        })
      ).toBe(
        `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
          'Av. Paulista, 1000 - São Paulo'
        )}`
      );
    });
  });
});
