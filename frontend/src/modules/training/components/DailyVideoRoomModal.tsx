import React, { useMemo } from 'react';
import { ExternalLink, LogOut, ShieldCheck, Video } from 'lucide-react';

interface DailyVideoRoomModalProps {
  isOpen: boolean;
  trainingTitle: string;
  joinUrl: string;
  isOwner?: boolean;
  isDark: boolean;
  onClose: () => void;
}

function getSafeDailyEmbedUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    if (parsed.protocol !== 'https:') return null;
    if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.daily\.co$/i.test(parsed.hostname)) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export const DailyVideoRoomModal: React.FC<DailyVideoRoomModalProps> = ({
  isOpen,
  trainingTitle,
  joinUrl,
  isOwner = false,
  isDark,
  onClose,
}) => {
  const safeJoinUrl = useMemo(() => getSafeDailyEmbedUrl(joinUrl), [joinUrl]);

  if (!isOpen) return null;

  const surface = isDark
    ? 'bg-[#101218] border-white/15 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/80 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={`w-full max-w-6xl h-[88vh] rounded-3xl border shadow-2xl overflow-hidden flex flex-col ${surface}`}>
        <div className="h-1.5 w-full bg-gradient-to-r from-[#96183C] via-[#F89847] to-[#FCEABB]" />

        <div
          className={`px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3 border-b ${
            isDark ? 'border-white/10 bg-[#141720]' : 'border-slate-200 bg-slate-50'
          }`}
        >
          <div className="min-w-0 flex items-center gap-2.5 flex-wrap">
            <span className="w-8 h-8 rounded-xl bg-sky-500/15 text-sky-400 border border-sky-500/30 flex items-center justify-center shrink-0">
              <Video className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-extrabold truncate">{trainingTitle || 'Sala de Treinamento'}</h3>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] opacity-80">
                <span>Daily.co · Presença automática</span>
                {isOwner && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-bold text-[10px]">
                    <ShieldCheck className="w-3 h-3" />
                    <span>Moderador</span>
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {safeJoinUrl && (
              <a
                href={safeJoinUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-colors ${
                  isDark
                    ? 'bg-white/5 border-white/15 text-slate-200 hover:bg-white/10'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Abrir em nova aba</span>
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-[#96183C] hover:bg-[#7d1331] text-white cursor-pointer shadow-sm"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sair da Sala</span>
            </button>
          </div>
        </div>

        <div className="flex-1 bg-black relative">
          {safeJoinUrl ? (
            <iframe
              src={safeJoinUrl}
              title={trainingTitle || 'Sala Daily.co'}
              allow="camera; microphone; fullscreen; speaker; display-capture; autoplay"
              className="w-full h-full border-0"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center p-6 text-center text-sm text-rose-300">
              URL da sala Daily.co inválida ou indisponível. Verifique a configuração do treinamento.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
