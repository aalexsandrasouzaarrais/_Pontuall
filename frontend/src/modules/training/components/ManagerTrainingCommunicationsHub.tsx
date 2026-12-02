import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Bell,
  BellRing,
  GraduationCap,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
} from 'lucide-react';
import type { Employee } from '@/types';
import {
  getNotificationPermissionStatus,
  requestWebPushPermission,
  showPwaNotificationOrFallback,
  subscribeWebPushIfAvailable,
} from '@/shared/services/webPushService';
import { showPolishedToast } from '@/components/ui/halo-toast';
import type {
  Training,
  TrainingDispatch,
  TrainingEnrollment,
  TrainingPenalty,
} from '../types/training';
import type { ManagerEmployeeLink } from '../types/trainingDispatchAnalytics';
import { getTrainingAnalyticsDatasetSupabase } from '../services/trainingDispatchService';
import { buildDemoTrainingDataset } from '../utils/demoTrainingData';
import { TrainingDispatchControls } from './TrainingDispatchControls';
import { ManagerAcknowledgmentTracker } from './TrainingAcknowledgmentPanel';
import { TrainingAnalyticsView } from './TrainingAnalyticsView';

interface ManagerTrainingCommunicationsHubProps {
  employees: Employee[];
  activeEmployee?: Employee;
  isDark: boolean;
  isRh?: boolean;
}

type HubSubTab = 'analytics' | 'dispatch' | 'acknowledgments';

export const ManagerTrainingCommunicationsHub: React.FC<
  ManagerTrainingCommunicationsHubProps
> = ({ employees, activeEmployee, isDark }) => {
  const companyId = activeEmployee?.companyId || employees[0]?.companyId || 'demo-company';

  const [subTab, setSubTab] = useState<HubSubTab>('analytics');
  const [loading, setLoading] = useState(true);
  const [tablesReady, setTablesReady] = useState(false);
  const [useDemoMode, setUseDemoMode] = useState(false);

  const [realTrainings, setRealTrainings] = useState<Training[]>([]);
  const [realEnrollments, setRealEnrollments] = useState<TrainingEnrollment[]>([]);
  const [realPenalties, setRealPenalties] = useState<TrainingPenalty[]>([]);
  const [realDispatches, setRealDispatches] = useState<TrainingDispatch[]>([]);
  const [realLinks, setRealLinks] = useState<ManagerEmployeeLink[]>([]);

  const [demoData, setDemoData] = useState(() => buildDemoTrainingDataset(employees, companyId));
  const [selectedTrainingId, setSelectedTrainingId] = useState<string>('');
  const [pushPermission, setPushPermission] = useState(() => getNotificationPermissionStatus());

  const loadDataset = useCallback(async () => {
    setLoading(true);
    try {
      const ds = await getTrainingAnalyticsDatasetSupabase(companyId);
      setTablesReady(ds.tablesReady);
      setRealTrainings(ds.trainings);
      setRealEnrollments(ds.enrollments);
      setRealPenalties(ds.penalties);
      setRealDispatches(ds.dispatches);
      setRealLinks(ds.managerLinks);

      if (!ds.tablesReady || ds.trainings.length === 0) {
        setUseDemoMode(true);
      } else {
        setUseDemoMode(false);
      }
    } finally {
      setLoading(false);
    }
  }, [companyId]);

  useEffect(() => {
    loadDataset();
  }, [loadDataset]);

  useEffect(() => {
    setDemoData(buildDemoTrainingDataset(employees, companyId));
  }, [employees, companyId]);

  const activeTrainings = useDemoMode ? demoData.trainings : realTrainings;
  const activeEnrollments = useDemoMode ? demoData.enrollments : realEnrollments;
  const activePenalties = useDemoMode ? demoData.penalties : realPenalties;
  const activeDispatches = useDemoMode ? demoData.dispatches : realDispatches;
  const activeEmployees = useDemoMode ? demoData.employees : employees;
  const activeLinks = useDemoMode ? demoData.managerLinks : realLinks;

  useEffect(() => {
    if (
      activeTrainings.length > 0 &&
      !activeTrainings.some((t) => t.id === selectedTrainingId)
    ) {
      setSelectedTrainingId(activeTrainings[0].id);
    }
  }, [activeTrainings, selectedTrainingId]);

  const selectedTraining = useMemo(
    () => activeTrainings.find((t) => t.id === selectedTrainingId) || activeTrainings[0] || null,
    [activeTrainings, selectedTrainingId]
  );

  const handleEnableWebPush = async () => {
    const status = await requestWebPushPermission();
    setPushPermission(status);
    if (status === 'granted') {
      await subscribeWebPushIfAvailable();
      await showPwaNotificationOrFallback({
        title: '🔔 Web Push Ativado no Pontuall',
        body: 'Alertas de treinamentos, aprovações e ciência agora chegam em tempo real no PWA.',
        tag: 'pontual-push-enabled',
      });
      showPolishedToast({
        title: 'Web Push ativado!',
        description: 'Notificações em tempo real habilitadas no navegador/PWA.',
        rimVariant: 'success',
      });
    } else {
      showPolishedToast({
        title: 'Fallback para o Sino ativo',
        description: 'Permissão de push não concedida — todos os avisos seguem entregues via TAB_Notificacao.',
        rimVariant: 'default',
      });
    }
  };

  const handleDispatchCreated = (dispatch: TrainingDispatch) => {
    if (useDemoMode) {
      setDemoData((prev) => ({
        ...prev,
        dispatches: [dispatch, ...prev.dispatches],
      }));
    } else {
      setRealDispatches((prev) => [dispatch, ...prev]);
    }
  };

  const handleSimulateSeatFillDemo = () => {
    if (!useDemoMode || !selectedTraining) return;
    setDemoData((prev) => {
      const currentOccupied = prev.enrollments.filter(
        (e) =>
          e.trainingId === selectedTraining.id &&
          ['pendente_lider', 'confirmado', 'presente', 'noshow'].includes(e.status)
      ).length;
      if (currentOccupied >= selectedTraining.maxSeats) return prev;

      const syntheticEnroll: TrainingEnrollment = {
        id: `demo-sim-${Date.now()}`,
        companyId,
        trainingId: selectedTraining.id,
        employeeId: `demo-sim-emp-${currentOccupied + 1}`,
        employeeName: `Participante Simulado #${currentOccupied + 1}`,
        employeeDepartment: 'Filial Centro',
        enrolledById: activeEmployee?.id || 'demo-mgr-1',
        leaderApproverId: activeEmployee?.id || 'demo-mgr-1',
        status: 'confirmado',
        watchedMinutes: 0,
        watchedPercent: 0,
        employeeAcknowledged: false,
        enrolledAt: new Date().toISOString(),
        decidedAt: new Date().toISOString(),
      };

      return {
        ...prev,
        enrollments: [...prev.enrollments, syntheticEnroll],
      };
    });
  };

  const cardBg = isDark
    ? 'bg-[#15161b] border-[#282a33] text-white'
    : 'bg-white border-slate-200 text-slate-800 shadow-2xs';

  return (
    <div className="space-y-5">
      {/* Banner superior do Hub Parte 2 (slot preparado para acoplar ManagerTrainingView da Parte 1 após merge) */}
      <div className={`rounded-2xl border p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${cardBg}`}>
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-black uppercase tracking-wider bg-gradient-to-r from-[#96183C] to-[#F59242] text-white">
              <GraduationCap className="w-3.5 h-3.5" />
              <span>Treinamentos Ao Vivo • Comunicação &amp; Diretoria</span>
            </span>
            {useDemoMode && (
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-400 border border-amber-500/30">
                Modo Demonstração {tablesReady ? '(Sem turmas cadastradas)' : '(Aguardando SQL Parte 1)'}
              </span>
            )}
          </div>
          <h1 className="text-xl sm:text-2xl font-black tracking-tight">
            Divulgação Multicanal, Ciência &amp; People Analytics
          </h1>
          <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Controle de disparos (Chat + E-mail + Push + Re-envio até lotar), rastreamento de ciência e indicadores executivos MoveOn / Conecta.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleEnableWebPush}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
              pushPermission === 'granted'
                ? isDark
                  ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-300'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                : isDark
                ? 'bg-[#0f1117] border-[#282a33] text-slate-200 hover:border-[#F59242]'
                : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Bell className="w-3.5 h-3.5" />
            <span>
              {pushPermission === 'granted' ? 'Web Push Ativo' : 'Ativar Web Push PWA'}
            </span>
          </button>

          {tablesReady && realTrainings.length > 0 && (
            <button
              type="button"
              onClick={() => setUseDemoMode((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold cursor-pointer ${
                isDark
                  ? 'bg-[#0f1117] border-[#282a33] text-slate-300'
                  : 'bg-slate-50 border-slate-200 text-slate-700'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 text-[#F59242]" />
              <span>{useDemoMode ? 'Ver Dados Reais' : 'Ver Demo'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={loadDataset}
            disabled={loading}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold cursor-pointer ${
              isDark
                ? 'bg-[#0f1117] border-[#282a33] text-slate-300'
                : 'bg-slate-50 border-slate-200 text-slate-700'
            }`}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Atualizar</span>
          </button>
        </div>
      </div>

      {/* Sub-navegacao */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            {
              id: 'analytics',
              label: 'People Analytics (Diretoria)',
              icon: <BarChart3 className="w-4 h-4" />,
            },
            {
              id: 'dispatch',
              label: 'Divulgação & Re-envio até Lotar',
              icon: <Send className="w-4 h-4" />,
            },
            {
              id: 'acknowledgments',
              label: 'Ciência & Pushes Líder ↔ Liderado',
              icon: <BellRing className="w-4 h-4" />,
            },
          ] as const
        ).map((tab) => {
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-extrabold transition-all cursor-pointer ${
                active
                  ? 'bg-gradient-to-r from-[#96183C] to-[#F59242] text-white shadow-md'
                  : isDark
                  ? 'bg-[#15161b] border border-[#282a33] text-slate-300 hover:text-white'
                  : 'bg-white border border-slate-200 text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Conteudo */}
      {subTab === 'analytics' && (
        <TrainingAnalyticsView
          trainings={activeTrainings}
          enrollments={activeEnrollments}
          penalties={activePenalties}
          employees={activeEmployees}
          dispatches={activeDispatches}
          managerLinks={activeLinks}
          isDark={isDark}
          onSelectTrainingForDispatch={(id) => {
            setSelectedTrainingId(id);
            setSubTab('dispatch');
          }}
        />
      )}

      {subTab === 'dispatch' && (
        <div className="space-y-4">
          <div className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${cardBg}`}>
            <div className="flex items-center gap-3 flex-1 min-w-0">
              <label className="text-xs font-extrabold shrink-0">Selecionar Turma:</label>
              <select
                value={selectedTraining?.id || ''}
                onChange={(e) => setSelectedTrainingId(e.target.value)}
                className={`flex-1 max-w-xl px-3 py-2 rounded-xl border text-xs font-semibold outline-none ${
                  isDark
                    ? 'bg-[#0f1117] border-[#282a33] text-white'
                    : 'bg-slate-50 border-slate-200 text-slate-800'
                }`}
              >
                {activeTrainings.map((t) => (
                  <option key={t.id} value={t.id}>
                    [{t.program}] {t.title} ({t.status})
                  </option>
                ))}
              </select>
            </div>

            {useDemoMode && selectedTraining && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleSimulateSeatFillDemo}
                  className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer ${
                    isDark
                      ? 'bg-[#0f1117] border-[#282a33] text-[#F59242] hover:border-[#F59242]'
                      : 'bg-amber-50 border-amber-200 text-amber-800'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Simular +1 inscrição</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDemoData(buildDemoTrainingDataset(employees, companyId))}
                  className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer ${
                    isDark
                      ? 'bg-[#0f1117] border-[#282a33] text-slate-300'
                      : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Resetar Demo</span>
                </button>
              </div>
            )}
          </div>

          {selectedTraining ? (
            <TrainingDispatchControls
              training={selectedTraining}
              enrollments={activeEnrollments}
              dispatches={activeDispatches}
              employees={activeEmployees}
              activeEmployee={activeEmployee}
              isDark={isDark}
              demoMode={useDemoMode}
              onDispatchCreated={handleDispatchCreated}
            />
          ) : (
            <div className={`rounded-2xl border p-8 text-center text-xs opacity-65 ${cardBg}`}>
              Nenhuma turma disponível para divulgação no momento.
            </div>
          )}
        </div>
      )}

      {subTab === 'acknowledgments' && (
        <ManagerAcknowledgmentTracker
          trainings={activeTrainings}
          enrollments={activeEnrollments}
          employees={activeEmployees}
          activeEmployee={activeEmployee}
          isDark={isDark}
          demoMode={useDemoMode}
          onAckUpdated={(enrollmentId) => {
            if (useDemoMode) {
              setDemoData((prev) => ({
                ...prev,
                enrollments: prev.enrollments.map((enr) =>
                  enr.id === enrollmentId ? { ...enr, employeeAcknowledged: true } : enr
                ),
              }));
            }
          }}
        />
      )}
    </div>
  );
};
