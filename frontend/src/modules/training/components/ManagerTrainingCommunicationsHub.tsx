import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart3, Bell, BellRing, Send, X } from 'lucide-react';
import type { Employee, Shift } from '@/types';
import {
  getNotificationPermissionStatus,
  subscribeToWebPush,
} from '@/shared/services/webPushService';
import { showPolishedToast } from '@/components/ui/halo-toast';
import type { ManagerGroupMetaMap, TeamSubGroup } from '@/shared/utils/teamGroupUtils';
import type { Training, TrainingDispatch, TrainingEnrollment } from '../types/training';
import type { ManagerEmployeeLink } from '../types/trainingDispatchAnalytics';
import { getTrainingAnalyticsDatasetSupabase } from '../services/trainingDispatchService';
import { ManagerTrainingView } from './ManagerTrainingView';
import { TrainingDispatchControls } from './TrainingDispatchControls';
import { ManagerAcknowledgmentTracker } from './TrainingAcknowledgmentPanel';
import { TrainingAnalyticsView } from './TrainingAnalyticsView';

interface ManagerTrainingCommunicationsHubProps {
  employees: Employee[];
  shifts?: Shift[];
  activeEmployee?: Employee;
  isDark: boolean;
  isRh?: boolean;
  groupMetaByManagerId?: ManagerGroupMetaMap;
  subTeams?: TeamSubGroup[];
  onShiftCreated?: (shift: Shift) => void;
  onNavigateToCalendar?: () => void;
}

type AnalyticsSubMode = 'analytics' | 'acknowledgments';

/**
 * Container integrador da Parte 2 sobre o ManagerTrainingView da Parte 1.
 * Preenche os slots oficiais `renderDispatchActions` (Chat + E-mail + Push + Re-enviar
 * com trava automatica) e `renderAnalyticsTab` (People Analytics Diretoria + Ciencia).
 */
export const ManagerTrainingCommunicationsHub: React.FC<
  ManagerTrainingCommunicationsHubProps
> = ({
  employees,
  shifts,
  activeEmployee,
  isDark,
  isRh,
  groupMetaByManagerId = {},
  subTeams = [],
  onShiftCreated,
  onNavigateToCalendar,
}) => {
  const companyId = activeEmployee?.companyId || employees[0]?.companyId || 'default';

  const [dispatches, setDispatches] = useState<TrainingDispatch[]>([]);
  const [managerLinks, setManagerLinks] = useState<ManagerEmployeeLink[]>([]);
  const [cachedEnrollments, setCachedEnrollments] = useState<TrainingEnrollment[]>([]);
  const [analyticsSubMode, setAnalyticsSubMode] = useState<AnalyticsSubMode>('analytics');
  const [dispatchModal, setDispatchModal] = useState<{
    training: Training;
    remainingSeats?: number;
  } | null>(null);
  const [pushPermission, setPushPermission] = useState(() => getNotificationPermissionStatus());

  const employeeNameMap = useMemo(() => {
    const map = new Map<string, string>();
    employees.forEach((e) => map.set(e.id, e.name));
    return map;
  }, [employees]);

  const loadCommunicationsMeta = useCallback(async () => {
    const ds = await getTrainingAnalyticsDatasetSupabase(companyId);
    const enrichedDispatches = ds.dispatches.map((d) => ({
      ...d,
      sentByName: d.sentByName || (d.sentById ? employeeNameMap.get(d.sentById) : undefined),
    }));
    setDispatches(enrichedDispatches);
    setManagerLinks(ds.managerLinks);
    setCachedEnrollments(ds.enrollments);
  }, [companyId, employeeNameMap]);

  useEffect(() => {
    void loadCommunicationsMeta();
  }, [loadCommunicationsMeta]);

  const handleDispatchCreated = (created: TrainingDispatch) => {
    setDispatches((prev) => [
      {
        ...created,
        sentByName: created.sentByName || activeEmployee?.name || 'Gestão / RH',
      },
      ...prev.filter((d) => d.id !== created.id),
    ]);
  };

  const handleEnableWebPush = async () => {
    const res = await subscribeToWebPush();
    setPushPermission(getNotificationPermissionStatus());

    if (res.ok) {
      showPolishedToast({
        title: 'Web Push real ativado!',
        description:
          'Assinatura salva! Alertas de treinamentos e ciência chegam mesmo com o app ou navegador fechados.',
        rimVariant: 'success',
      });
    } else {
      showPolishedToast({
        title:
          res.errorCode === 'ios_requires_install'
            ? 'Instale o PWA no iOS para ativar o Push'
            : 'Fallback para o Sino ativo',
        description:
          res.error ||
          'Permissão de push não concedida — todos os avisos seguem entregues via TAB_Notificacao.',
        rimVariant: res.errorCode === 'ios_requires_install' ? 'default' : 'destructive',
      });
    }
  };

  const modalEnrollments = useMemo(() => {
    if (!dispatchModal) return [];
    return cachedEnrollments.filter((e) => e.trainingId === dispatchModal.training.id);
  }, [dispatchModal, cachedEnrollments]);

  return (
    <>
      <ManagerTrainingView
        employees={employees}
        shifts={shifts}
        activeEmployee={activeEmployee}
        isDark={isDark}
        isRh={isRh}
        onShiftCreated={onShiftCreated}
        onNavigateToCalendar={onNavigateToCalendar}
        onDispatchCreated={handleDispatchCreated}
        renderDispatchActions={isRh ? undefined : (training, remainingSeats) => {
          const countForTraining = dispatches.filter((d) => d.trainingId === training.id).length;
          return (
            <div className="flex flex-wrap items-center gap-1.5">
              <TrainingDispatchControls
                compact
                training={training}
                remainingSeatsOverride={remainingSeats}
                dispatches={dispatches}
                employees={employees}
                activeEmployee={activeEmployee}
                isDark={isDark}
                onDispatchCreated={handleDispatchCreated}
              />
              <button
                type="button"
                onClick={() => setDispatchModal({ training, remainingSeats })}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-colors cursor-pointer ${
                  isDark
                    ? 'bg-white/5 border-white/15 text-slate-300 hover:text-white'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
                title="Selecionar canais (Chat/E-mail/Push) e ver histórico TAB_Treinamento_Disparo"
              >
                <Send className="w-3 h-3 text-[#F59242]" />
                <span>Canais &amp; Histórico ({countForTraining})</span>
              </button>
            </div>
          );
        }}
        renderAnalyticsTab={({ trainings, enrollments, penalties }) => (
          <div className="space-y-4">
            {/* Barra de alternancia entre People Analytics e Ciencia/Web Push */}
            <div
              className={`rounded-2xl border p-3 flex flex-wrap items-center justify-between gap-3 ${
                isDark
                  ? 'bg-[#12131a] border-white/10 text-slate-100'
                  : 'bg-white border-slate-200 text-slate-800 shadow-2xs'
              }`}
            >
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAnalyticsSubMode('analytics')}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-extrabold cursor-pointer transition-all ${
                    analyticsSubMode === 'analytics'
                      ? 'bg-gradient-to-r from-[#96183C] to-[#F59242] text-white shadow-sm'
                      : isDark
                      ? 'bg-white/5 text-slate-300 hover:text-white'
                      : 'bg-slate-100 text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <BarChart3 className="w-3.5 h-3.5" />
                  <span>Painel People Analytics (Diretoria)</span>
                </button>

                <button
                  type="button"
                  onClick={() => setAnalyticsSubMode('acknowledgments')}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-extrabold cursor-pointer transition-all ${
                    analyticsSubMode === 'acknowledgments'
                      ? 'bg-gradient-to-r from-[#96183C] to-[#F59242] text-white shadow-sm'
                      : isDark
                      ? 'bg-white/5 text-slate-300 hover:text-white'
                      : 'bg-slate-100 text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <BellRing className="w-3.5 h-3.5" />
                  <span>Ciência dos Colaboradores &amp; Pushes</span>
                </button>
              </div>

              <button
                type="button"
                onClick={handleEnableWebPush}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
                  pushPermission === 'granted'
                    ? isDark
                      ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-300'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                    : isDark
                    ? 'bg-white/5 border-white/15 text-slate-200 hover:border-[#F59242]'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Bell className="w-3.5 h-3.5" />
                <span>
                  {pushPermission === 'granted' ? 'Web Push PWA Ativo' : 'Ativar Web Push PWA'}
                </span>
              </button>
            </div>

            {analyticsSubMode === 'analytics' ? (
              <TrainingAnalyticsView
                trainings={trainings}
                enrollments={enrollments}
                penalties={penalties}
                dispatches={dispatches}
                employees={employees}
                managerLinks={managerLinks}
                groupMetaByManagerId={groupMetaByManagerId}
                subTeams={subTeams}
                isDark={isDark}
                onSelectTrainingForDispatch={
                  isRh
                    ? undefined
                    : (trainingId) => {
                        const found = trainings.find((t) => t.id === trainingId);
                        if (!found) return;
                        const occupied = enrollments.filter(
                          (e) =>
                            e.trainingId === trainingId &&
                            ['pendente_lider', 'confirmado', 'presente', 'noshow'].includes(e.status)
                        ).length;
                        setDispatchModal({
                          training: found,
                          remainingSeats: Math.max(0, found.maxSeats - occupied),
                        });
                      }
                }
              />
            ) : (
              <ManagerAcknowledgmentTracker
                trainings={trainings}
                enrollments={enrollments}
                employees={employees}
                activeEmployee={activeEmployee}
                isDark={isDark}
              />
            )}
          </div>
        )}
      />

      {/* Modal Completo de Divulgacao Multicanal & Historico TAB_Treinamento_Disparo */}
      {!isRh && dispatchModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDispatchModal(null);
          }}
        >
          <div
            className={`w-full max-w-2xl rounded-3xl border shadow-2xl overflow-hidden flex flex-col max-h-[90vh] ${
              isDark
                ? 'bg-[#0f1117] border-[#282a33] text-white'
                : 'bg-white border-slate-200 text-slate-800'
            }`}
          >
            <div className="px-5 py-4 border-b border-slate-500/20 flex items-center justify-between">
              <div className="flex items-center gap-2 font-extrabold text-sm">
                <Send className="w-4 h-4 text-[#F59242]" />
                <span>Divulgação Multicanal (Chat + E-mail + Push) &amp; Histórico</span>
              </div>
              <button
                type="button"
                onClick={() => setDispatchModal(null)}
                className="p-1.5 rounded-lg opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto">
              <TrainingDispatchControls
                training={dispatchModal.training}
                enrollments={modalEnrollments}
                remainingSeatsOverride={dispatchModal.remainingSeats}
                dispatches={dispatches}
                employees={employees}
                activeEmployee={activeEmployee}
                isDark={isDark}
                onDispatchCreated={(d) => {
                  handleDispatchCreated(d);
                }}
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
};
