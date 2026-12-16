import React, { useCallback, useEffect, useState } from 'react';
import {
  X,
  Bell,
  BellOff,
  BellRing,
  CheckCircle2,
  Send,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { NotificationItem } from '@/types';
import {
  getWebPushEnvironmentState,
  sendTestWebPush,
  subscribeToWebPush,
  unsubscribeFromWebPush,
  WebPushEnvironmentState,
} from '@/shared/services/webPushService';

interface NotificationsModalProps {
  isOpen: boolean;
  onClose: () => void;
  notifications: NotificationItem[];
  onMarkAllAsRead: () => void;
  onClearAll?: () => void;
  onDeleteNotification?: (id: string) => void;
  isLightTheme?: boolean;
}

export const NotificationsModal: React.FC<NotificationsModalProps> = ({
  isOpen,
  onClose,
  notifications,
  onMarkAllAsRead,
  onClearAll,
  onDeleteNotification,
  isLightTheme = false,
}) => {
  const [pushEnv, setPushEnv] = useState<WebPushEnvironmentState | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [testingMode, setTestingMode] = useState<'now' | 'delay' | null>(null);
  const [pushFeedback, setPushFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  const refreshPushState = useCallback(async () => {
    const state = await getWebPushEnvironmentState();
    setPushEnv(state);
  }, []);

  useEffect(() => {
    if (isOpen) {
      setPushFeedback(null);
      void refreshPushState();
    }
  }, [isOpen, refreshPushState]);

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  const handleEnablePush = async () => {
    if (pushBusy) return;
    setPushBusy(true);
    setPushFeedback(null);
    try {
      const res = await subscribeToWebPush();
      await refreshPushState();
      if (res.ok) {
        setPushFeedback({
          type: 'success',
          text: 'Web Push ativado! Agora você pode enviar um teste abaixo.',
        });
      } else {
        setPushFeedback({
          type: res.errorCode === 'ios_requires_install' ? 'info' : 'error',
          text: res.error || 'Não foi possível ativar o Web Push.',
        });
      }
    } finally {
      setPushBusy(false);
    }
  };

  const handleDisablePush = async () => {
    if (pushBusy) return;
    setPushBusy(true);
    setPushFeedback(null);
    try {
      const res = await unsubscribeFromWebPush();
      await refreshPushState();
      if (res.ok) {
        setPushFeedback({
          type: 'info',
          text: 'Web Push desativado neste dispositivo.',
        });
      } else {
        setPushFeedback({
          type: 'error',
          text: res.error || 'Erro ao desativar Web Push.',
        });
      }
    } finally {
      setPushBusy(false);
    }
  };

  const handleTestPush = async (delaySeconds = 0) => {
    if (pushBusy || testingMode) return;
    setTestingMode(delaySeconds > 0 ? 'delay' : 'now');
    setPushFeedback(
      delaySeconds > 0
        ? {
            type: 'info',
            text: `Disparo agendado para ${delaySeconds}s — minimize ou feche a aba agora para testar em segundo plano!`,
          }
        : null
    );

    try {
      const res = await sendTestWebPush({ delaySeconds });
      if (res.ok) {
        setPushFeedback({
          type: 'success',
          text: res.message || 'Notificação Web Push real enviada ao serviço do navegador!',
        });
      } else {
        setPushFeedback({
          type: 'error',
          text: res.error || 'Falha ao enviar notificação de teste.',
        });
        await refreshPushState();
      }
    } finally {
      setTestingMode(null);
    }
  };

  if (!isOpen) return null;

  const hasUnread = notifications.some(n => !n.read);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Minhas Notificações"
      className={`fixed inset-0 z-[70] w-full h-[100dvh] flex flex-col overflow-hidden animate-in fade-in duration-200 ${
        isLightTheme
          ? 'bg-slate-50 text-slate-800'
          : 'bg-[#0D0E12] text-white'
      }`}
    >
      {/* Header Fixo em Tela Cheia com Safe Area Superior */}
      <div
        className={`shrink-0 border-b px-4 sm:px-6 pt-[max(1rem,env(safe-area-inset-top))] pb-3.5 sm:py-5 ${
          isLightTheme
            ? 'bg-gradient-to-br from-white via-white to-slate-50 border-slate-200'
            : 'bg-gradient-to-br from-[#171820] via-[#111217] to-[#111217] border-[#292C35]'
        }`}
      >
        <div className="max-w-4xl mx-auto w-full flex items-start sm:items-center justify-between gap-3 sm:gap-4">
          <div className="flex items-center gap-3 sm:gap-4 min-w-0">
            <div className="w-10 h-10 sm:w-12 sm:h-12 shrink-0 rounded-xl sm:rounded-2xl bg-gradient-to-br from-[#A40E3A] to-[#F47C3B] flex items-center justify-center shadow-lg shadow-red-950/25">
              <Bell className="w-5 h-5 sm:w-6 sm:h-6 text-white" strokeWidth={1.8} />
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <div className="w-4 sm:w-5 h-[3px] bg-gradient-to-r from-[#E3483F] to-[#F59E0B] rounded-full shrink-0" />
                <span
                  className={`text-[10px] sm:text-[11px] font-black tracking-wider uppercase truncate ${
                    isLightTheme ? 'text-slate-500' : 'text-[#A7AAB5]'
                  }`}
                >
                  Central de Alertas
                </span>
              </div>

              <h3
                className={`text-lg sm:text-2xl font-black leading-tight tracking-tight ${
                  isLightTheme ? 'text-slate-900' : 'text-white'
                }`}
              >
                Minhas{' '}
                <span
                  className={
                    isLightTheme
                      ? 'bg-gradient-to-r from-[#96183c] via-[#f89642] to-[#c98200] bg-clip-text text-transparent'
                      : 'bg-gradient-to-r from-[#F4F4F5] via-[#FBBF24] to-[#F97316] bg-clip-text text-transparent'
                  }
                >
                  Notificações
                </span>
              </h3>

              <p
                className={`text-[11.5px] sm:text-[13px] mt-0.5 sm:mt-1 leading-snug ${
                  isLightTheme ? 'text-slate-500' : 'text-[#A3A6B2]'
                }`}
              >
                Avisos, atualizações de escala e comunicados operacionais.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar notificações"
            className={`shrink-0 w-9 h-9 sm:w-10 sm:h-10 rounded-xl border flex items-center justify-center transition-all cursor-pointer ${
              isLightTheme
                ? 'border-slate-200 bg-white text-slate-400 hover:text-slate-700 hover:bg-slate-100 hover:border-slate-300'
                : 'border-[#292C35] bg-[#0A0B0E] text-[#7F8798] hover:text-white hover:border-[#555B6A]'
            }`}
          >
            <X className="w-4 h-4 sm:w-5 sm:h-5" strokeWidth={1.8} />
          </button>
        </div>
      </div>

      {/* Barra de Ações Fixa */}
      <div
        className={`shrink-0 border-b px-4 sm:px-6 py-2.5 sm:py-3 ${
          isLightTheme ? 'bg-white/90 border-slate-200' : 'bg-[#0C0D10] border-[#292C35]'
        }`}
      >
        <div className="max-w-4xl mx-auto w-full flex flex-wrap items-center justify-between gap-2">
          <div
            className={`px-3 py-1 rounded-full border whitespace-nowrap shrink-0 ${
              isLightTheme ? 'border-amber-200 bg-amber-50' : 'border-[#5B321D] bg-[#241910]'
            }`}
          >
            <span
              className={`text-[11px] sm:text-xs font-bold tracking-wide ${
                isLightTheme ? 'text-amber-800' : 'text-[#F59E45]'
              }`}
            >
              {notifications.length} {notifications.length === 1 ? 'aviso' : 'avisos'}
            </span>
          </div>

          {(hasUnread || (onClearAll && notifications.length > 0)) && (
            <div className="flex items-center gap-2 flex-wrap">
              {hasUnread && (
                <button
                  type="button"
                  onClick={onMarkAllAsRead}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold whitespace-nowrap border transition-colors cursor-pointer ${
                    isLightTheme
                      ? 'bg-white border-amber-200/80 text-[#96183c] hover:bg-amber-50'
                      : 'bg-[#171820] border-[#382620] text-[#F59E45] hover:bg-[#241910]'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Marcar lidas</span>
                </button>
              )}

              {onClearAll && notifications.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    if (
                      window.confirm(
                        'Tem certeza de que deseja apagar todas as notificações? Esta ação não pode ser desfeita.'
                      )
                    ) {
                      onClearAll();
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold whitespace-nowrap border transition-colors cursor-pointer ${
                    isLightTheme
                      ? 'bg-white border-rose-200 text-rose-600 hover:bg-rose-50'
                      : 'bg-[#171820] border-rose-950/60 text-rose-400 hover:bg-rose-950/30'
                  }`}
                  title="Apagar todas as notificações permanentemente"
                >
                  <Trash2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Apagar todas</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Lista Principal Rolável em Tela Cheia */}
      <div
        className={`flex-1 overflow-y-auto overscroll-contain px-3.5 py-4 sm:px-6 sm:py-6 ${
          isLightTheme ? 'bg-slate-50' : 'bg-[#0D0E12]'
        }`}
      >
        <div className="max-w-4xl mx-auto w-full space-y-3 sm:space-y-3.5">
          {notifications.length === 0 ? (
            <div className="min-h-[45vh] flex flex-col items-center justify-center text-center py-10 px-4">
              <div
                className={`w-14 h-14 rounded-2xl flex items-center justify-center border mb-3.5 ${
                  isLightTheme
                    ? 'bg-white border-slate-200 text-slate-400 shadow-xs'
                    : 'bg-[#15161C] border-[#292C35] text-[#656B7A]'
                }`}
              >
                <Bell className="w-6 h-6" strokeWidth={1.7} />
              </div>
              <p
                className={`text-sm sm:text-base font-bold ${
                  isLightTheme ? 'text-slate-700' : 'text-slate-300'
                }`}
              >
                Tudo em dia por aqui
              </p>
              <p
                className={`text-xs sm:text-sm mt-1 ${
                  isLightTheme ? 'text-slate-400' : 'text-[#656B7A]'
                }`}
              >
                Nenhuma notificação no momento.
              </p>
            </div>
          ) : (
            notifications.map((n) => (
              <div
                key={n.id}
                className={`relative p-3.5 sm:p-5 rounded-2xl border transition-all duration-200 ${
                  n.read
                    ? isLightTheme
                      ? 'bg-white border-slate-200 shadow-2xs hover:border-slate-300'
                      : 'bg-[#15161C] border-[#292C35] hover:border-white/10'
                    : isLightTheme
                      ? 'bg-gradient-to-br from-rose-50/70 via-white to-amber-50/40 border-rose-200 shadow-xs hover:border-rose-300'
                      : 'bg-gradient-to-br from-[#30171F] via-[#25171E] to-[#2B211D] border-[#73452F] shadow-lg shadow-black/20'
                }`}
              >
                {!n.read && (
                  <div className="absolute left-0 top-3.5 bottom-3.5 w-1 rounded-r-full bg-gradient-to-b from-[#F43F5E] to-[#9F1239]" />
                )}

                <div className="flex items-start gap-3 sm:gap-3.5">
                  <div
                    className={`shrink-0 w-9 h-9 sm:w-11 sm:h-11 rounded-xl sm:rounded-2xl flex items-center justify-center border ${
                      n.read
                        ? isLightTheme
                          ? 'bg-slate-100 border-slate-200 text-slate-500'
                          : 'bg-[#0C0E13] border-[#292E3A] text-[#7B8DA8]'
                        : isLightTheme
                          ? 'bg-rose-100/70 border-rose-200 text-[#96183c]'
                          : 'bg-[#54281E] border-[#914623] text-[#F47B3B]'
                    }`}
                  >
                    {n.read ? (
                      <CheckCircle2 className="w-4 h-4 sm:w-5 sm:h-5" strokeWidth={1.8} />
                    ) : (
                      <Bell className="w-4 h-4 sm:w-5 sm:h-5" strokeWidth={1.8} />
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    {/* Linha 1: Título + Apagar */}
                    <div className="flex items-start justify-between gap-2">
                      <h4
                        className={`flex-1 min-w-0 break-words font-extrabold text-[13.5px] sm:text-base leading-snug ${
                          isLightTheme
                            ? n.read
                              ? 'text-slate-800'
                              : 'text-slate-900'
                            : n.read
                              ? 'text-[#E5E7EB]'
                              : 'text-[#F1F1F3]'
                        }`}
                      >
                        {n.title}
                      </h4>

                      {onDeleteNotification && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteNotification(n.id);
                          }}
                          className={`shrink-0 p-1.5 -mt-1 -mr-1 rounded-lg transition-colors cursor-pointer ${
                            isLightTheme
                              ? 'text-slate-400 hover:text-rose-600 hover:bg-rose-50'
                              : 'text-slate-500 hover:text-rose-400 hover:bg-white/10'
                          }`}
                          title="Apagar notificação"
                          aria-label="Apagar notificação"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    {/* Linha 2: Badge "Nova" + Horário */}
                    <div className="flex flex-wrap items-center gap-2 mt-1">
                      {!n.read && (
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#F59E0B]" />
                          <span
                            className={`text-[10px] sm:text-[11px] font-bold uppercase tracking-wider ${
                              isLightTheme ? 'text-rose-700' : 'text-[#F59E0B]'
                            }`}
                          >
                            Nova
                          </span>
                        </span>
                      )}

                      <span
                        className={`text-[11px] sm:text-xs font-mono ${
                          isLightTheme ? 'text-slate-400' : 'text-[#8591A5]'
                        }`}
                      >
                        {n.timestamp}
                      </span>
                    </div>

                    {/* Linha 3: Mensagem */}
                    <p
                      className={`text-xs sm:text-[13px] leading-relaxed mt-2 break-words ${
                        isLightTheme
                          ? n.read
                            ? 'text-slate-600'
                            : 'text-slate-700 font-medium'
                          : 'text-[#C4C5CC]'
                      }`}
                    >
                      {n.message}
                    </p>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Painel Web Push PWA (VAPID) Fixo */}
      <div
        className={`shrink-0 border-t px-4 sm:px-6 py-3 ${
          isLightTheme ? 'bg-slate-50/95 border-slate-200' : 'bg-[#0F1016] border-[#292C35]'
        }`}
      >
        <div className="max-w-4xl mx-auto w-full space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <div
                className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                  pushEnv?.hasActiveSubscription
                    ? 'bg-[#10B981] animate-pulse'
                    : pushEnv?.iosRequiresInstall || pushEnv?.permission === 'denied'
                    ? 'bg-amber-500'
                    : 'bg-slate-400'
                }`}
              />
              <span
                className={`text-[11.5px] sm:text-xs font-bold leading-snug ${
                  isLightTheme ? 'text-slate-700' : 'text-slate-200'
                }`}
              >
                {pushEnv?.iosRequiresInstall
                  ? 'iOS detectado: instale na Tela de Início para receber Push'
                  : pushEnv && !pushEnv.supported
                  ? 'Web Push não suportado neste navegador'
                  : pushEnv?.permission === 'denied'
                  ? 'Notificações bloqueadas nas configurações do navegador'
                  : pushEnv?.hasActiveSubscription
                  ? 'Web Push real ativo neste dispositivo'
                  : 'Receba alertas mesmo com o app fechado'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {pushEnv?.hasActiveSubscription ? (
                <>
                  <button
                    type="button"
                    disabled={pushBusy || testingMode !== null}
                    onClick={() => void handleTestPush(0)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-[11px] font-bold cursor-pointer transition-colors disabled:opacity-50 ${
                      isLightTheme
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                        : 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                    }`}
                  >
                    <Send className="w-3 h-3" />
                    <span>{testingMode === 'now' ? 'Enviando...' : 'Testar Push'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={pushBusy || testingMode !== null}
                    onClick={() => void handleTestPush(5)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-[11px] font-bold cursor-pointer transition-colors disabled:opacity-50 ${
                      isLightTheme
                        ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                        : 'border-[#5B321D] bg-[#241910] text-[#F59E45] hover:brightness-110'
                    }`}
                    title="Envia um push real após 5 segundos para testar com a aba minimizada ou fechada"
                  >
                    <BellRing className="w-3 h-3" />
                    <span>{testingMode === 'delay' ? 'Enviando em 5s...' : 'Testar em 5s'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={pushBusy || testingMode !== null}
                    onClick={() => void handleDisablePush()}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold cursor-pointer transition-colors disabled:opacity-50 ${
                      isLightTheme
                        ? 'border-slate-200 bg-white text-slate-600 hover:text-rose-600'
                        : 'border-white/10 bg-white/5 text-slate-400 hover:text-rose-400'
                    }`}
                  >
                    <BellOff className="w-3 h-3" />
                    <span>Desativar</span>
                  </button>
                </>
              ) : (
                !pushEnv?.iosRequiresInstall &&
                pushEnv?.supported !== false &&
                pushEnv?.permission !== 'denied' && (
                  <button
                    type="button"
                    disabled={pushBusy}
                    onClick={() => void handleEnablePush()}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-[11px] font-bold cursor-pointer transition-colors disabled:opacity-50 ${
                      isLightTheme
                        ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                        : 'border-[#5B321D] bg-[#241910] text-[#F59E45] hover:brightness-110'
                    }`}
                  >
                    <BellRing className="w-3.5 h-3.5" />
                    <span>{pushBusy ? 'Ativando...' : 'Ativar Push PWA'}</span>
                  </button>
                )
              )}
            </div>
          </div>

          {pushEnv?.iosRequiresInstall && (
            <div
              className={`rounded-xl border px-3 py-2 text-[11px] flex items-start gap-2 ${
                isLightTheme
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : 'bg-amber-950/30 border-amber-500/30 text-amber-200'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-500" />
              <span>
                No iPhone/iPad, abra no Safari, toque em <strong>Compartilhar</strong> e depois em{' '}
                <strong>Adicionar à Tela de Início</strong>. Em seguida abra o app instalado para ativar o Push.
              </span>
            </div>
          )}

          {pushFeedback && (
            <div
              className={`rounded-xl border px-3 py-2 text-[11px] font-medium ${
                pushFeedback.type === 'success'
                  ? isLightTheme
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-emerald-950/30 border-emerald-500/30 text-emerald-200'
                  : pushFeedback.type === 'error'
                  ? isLightTheme
                    ? 'bg-rose-50 border-rose-200 text-rose-800'
                    : 'bg-rose-950/30 border-rose-500/30 text-rose-200'
                  : isLightTheme
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : 'bg-amber-950/30 border-amber-500/30 text-amber-200'
              }`}
            >
              {pushFeedback.text}
            </div>
          )}
        </div>
      </div>

      {/* Rodapé Fixo com Safe Area Inferior */}
      <div
        className={`shrink-0 border-t px-4 sm:px-6 pt-3 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:py-4 ${
          isLightTheme ? 'bg-white border-slate-200' : 'bg-[#0C0D10] border-[#292C35]'
        }`}
      >
        <div className="max-w-4xl mx-auto w-full flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-gradient-to-r from-[#990D36] to-[#F47B3B] text-white text-xs sm:text-sm font-bold shadow-lg shadow-red-950/20 hover:brightness-110 hover:scale-[1.01] sm:hover:scale-105 active:scale-95 transition-all cursor-pointer"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
};
