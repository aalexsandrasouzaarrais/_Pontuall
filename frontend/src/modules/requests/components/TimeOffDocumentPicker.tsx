import React, { useState } from 'react';
import { CheckCircle2, Paperclip, Trash2, Upload } from 'lucide-react';
import { uploadDocumentSupabase } from '@/shared/services/storageService';
import { validateUploadFile, validateUploadMagicBytes } from '@/shared/utils/security';

interface TimeOffDocumentPickerProps {
  documentName: string;
  documentUrl: string;
  recommendsDocument?: boolean;
  isLightTheme?: boolean;
  onChange: (doc: { documentName: string; documentType: string; documentUrl: string }) => void;
}

export const TimeOffDocumentPicker: React.FC<TimeOffDocumentPickerProps> = ({
  documentName,
  documentUrl,
  recommendsDocument = false,
  isLightTheme = false,
  onChange,
}) => {
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const hasFile = Boolean(documentName || documentUrl);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError(null);

    const validation = validateUploadFile(file, { mode: 'document', maxSizeBytes: 10 * 1024 * 1024 });
    if (!validation.valid) {
      setUploadError(validation.error || 'Arquivo inválido. Selecione PDF, PNG, JPG ou WEBP.');
      e.target.value = '';
      return;
    }

    const magicCheck = await validateUploadMagicBytes(file, { mode: 'document' });
    if (!magicCheck.valid) {
      setUploadError(magicCheck.error || 'Conteúdo inválido. Envie apenas PDF, PNG, JPG ou WEBP reais.');
      e.target.value = '';
      return;
    }

    const fileType = file.type || 'application/pdf';
    setIsUploading(true);

    let fallbackUrl = '';
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        fallbackUrl = reader.result;
        onChange({ documentName: file.name, documentType: fileType, documentUrl: reader.result });
      }
    };
    reader.readAsDataURL(file);

    try {
      const uploadRes = await uploadDocumentSupabase(file);
      if (uploadRes?.url) {
        onChange({ documentName: file.name, documentType: fileType, documentUrl: uploadRes.url });
      } else if (fallbackUrl) {
        onChange({ documentName: file.name, documentType: fileType, documentUrl: fallbackUrl });
      }
    } catch {
      // DataURL já preenchido pelo FileReader quando aplicável
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div>
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <label
          className={`block text-[10px] font-semibold uppercase tracking-wider ${
            isLightTheme ? 'text-slate-600' : 'text-white/60'
          }`}
        >
          Anexar Comprovante / Documento (Opcional)
        </label>
        {recommendsDocument && (
          <span
            className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
              isLightTheme
                ? 'bg-amber-50 border-amber-200 text-amber-800'
                : 'bg-amber-500/15 border-amber-500/30 text-amber-300'
            }`}
          >
            Comprovante recomendado
          </span>
        )}
      </div>

      {hasFile ? (
        <div
          className={`rounded-xl px-3.5 py-2.5 border flex items-center justify-between gap-2 text-xs ${
            isLightTheme
              ? 'border-amber-300 bg-amber-50/80 text-amber-900'
              : 'border-[#f89642]/40 bg-[#f89642]/10 text-[#f89642]'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0 font-semibold">
            {isUploading ? (
              <Paperclip className="w-4 h-4 shrink-0 animate-pulse" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            )}
            <span className="truncate">
              {isUploading ? `Enviando ${documentName || 'arquivo'}...` : documentName || 'Comprovante anexado'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setUploadError(null);
              onChange({ documentName: '', documentType: '', documentUrl: '' });
            }}
            className={`p-1 rounded-lg transition-colors cursor-pointer shrink-0 ${
              isLightTheme ? 'text-amber-800 hover:bg-amber-100' : 'text-white/60 hover:text-rose-400 hover:bg-white/10'
            }`}
            title="Remover anexo"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : (
        <label
          className={`border border-dashed rounded-xl px-4 py-3.5 flex items-center justify-center gap-3 cursor-pointer transition-colors ${
            isLightTheme
              ? 'border-slate-300 bg-slate-50 hover:bg-slate-100/80 text-slate-600'
              : 'border-white/20 bg-white/5 hover:bg-white/10 text-white/70'
          }`}
        >
          <input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" onChange={handleFileChange} className="hidden" />
          <Upload className={`w-4 h-4 shrink-0 ${isLightTheme ? 'text-slate-400' : 'text-white/40'}`} />
          <div className="text-xs">
            <span className="font-semibold">Clique para anexar</span>{' '}
            <span className={isLightTheme ? 'text-slate-400' : 'text-white/40'}>
              (certidão, laudo ou declaração • PDF, PNG, JPG até 10MB)
            </span>
          </div>
        </label>
      )}

      {uploadError && (
        <p className={`text-[11px] mt-1 font-medium ${isLightTheme ? 'text-rose-600' : 'text-rose-400'}`}>
          {uploadError}
        </p>
      )}
    </div>
  );
};
