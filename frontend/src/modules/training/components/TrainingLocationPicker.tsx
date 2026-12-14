import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ExternalLink,
  Loader2,
  MapPin,
  Navigation,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import type { Shift, WorkplaceLocation } from '@/types';
import {
  createWorkplaceFromAddress,
  deleteWorkplace,
  getDeletedWorkplaceIds,
  getStoredWorkplaces,
  registerWorkplaceIfNew,
} from '@/shared/services/workplaceService';
import {
  AddressSuggestion,
  getCurrentCoordinates,
  reverseGeocode,
  searchAddressSuggestions,
} from '@/shared/utils/geolocation';
import { sanitizeSafeUrl } from '@/shared/utils/security';
import { DraggableMapPicker } from '@/shared/components/DraggableMapPicker';
import { filterPhysicalWorkplaces } from '../domain/enrollmentRules';

export interface TrainingLocationPickerProps {
  isOpen: boolean;
  isDark: boolean;
  shifts?: Shift[];
  locationPlace: string;
  locationAddress: string;
  selectedWorkplaceId: string;
  onSelectWorkplace: (workplace: WorkplaceLocation | null) => void;
  onChangePlace: (value: string) => void;
  onChangeAddress: (value: string) => void;
}

const TOLERANCE_RADII_METERS = [100, 200, 300, 500, 1000] as const;

function buildGoogleMapsUrl(wp: WorkplaceLocation): string {
  const hasCoords =
    Number.isFinite(wp.latitude) &&
    Number.isFinite(wp.longitude) &&
    (wp.latitude !== 0 || wp.longitude !== 0);

  const rawUrl = hasCoords
    ? `https://www.google.com/maps/search/?api=1&query=${wp.latitude},${wp.longitude}`
    : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
        [wp.name, wp.address].filter(Boolean).join(' ')
      )}`;

  return sanitizeSafeUrl(rawUrl, { fallback: '' });
}

/**
 * Seletor e cadastro inline de locais físicos para treinamentos presenciais,
 * compartilhando o armazenamento de locais/postos do módulo de Escalas.
 */
export const TrainingLocationPicker: React.FC<TrainingLocationPickerProps> = ({
  isOpen,
  isDark,
  shifts,
  locationPlace,
  locationAddress,
  selectedWorkplaceId,
  onSelectWorkplace,
  onChangePlace,
  onChangeAddress,
}) => {
  const [workplacesList, setWorkplacesList] = useState<WorkplaceLocation[]>(() =>
    filterPhysicalWorkplaces(getStoredWorkplaces())
  );
  const [isAddingNewWorkplace, setIsAddingNewWorkplace] = useState(false);
  const [isManagingWorkplaces, setIsManagingWorkplaces] = useState(false);

  const [newWorkplaceName, setNewWorkplaceName] = useState('');
  const [newWorkplaceAddress, setNewWorkplaceAddress] = useState('');
  const [isSearchingAddress, setIsSearchingAddress] = useState(false);
  const [addressSuggestions, setAddressSuggestions] = useState<AddressSuggestion[]>([]);
  const [isSearchingSuggestions, setIsSearchingSuggestions] = useState(false);
  const [selectedCoordinates, setSelectedCoordinates] = useState<{
    latitude: number;
    longitude: number;
  } | null>(null);
  const [customRadiusMeters, setCustomRadiusMeters] = useState<number>(200);
  const [addressErrorMessage, setAddressErrorMessage] = useState<string | null>(null);

  const onSelectWorkplaceRef = useRef(onSelectWorkplace);
  onSelectWorkplaceRef.current = onSelectWorkplace;
  const selectedWorkplaceIdRef = useRef(selectedWorkplaceId);
  selectedWorkplaceIdRef.current = selectedWorkplaceId;

  const loadPhysicalWorkplaces = useCallback(() => {
    const list = [...getStoredWorkplaces()];
    const deletedIds = getDeletedWorkplaceIds();

    (shifts || []).forEach((s) => {
      if (s.workplaceLocation && s.workplaceLocation.name) {
        const wName = s.workplaceLocation.name.toLowerCase().trim();
        if (!deletedIds.includes(s.workplaceLocation.id) && !deletedIds.includes(wName)) {
          const exists = list.some(
            (w) =>
              w.id === s.workplaceLocation?.id || w.name.toLowerCase().trim() === wName
          );
          if (!exists) {
            list.push(s.workplaceLocation);
            registerWorkplaceIfNew(s.workplaceLocation);
          }
        }
      }
    });

    const physical = filterPhysicalWorkplaces(list);
    setWorkplacesList(physical);

    const activeSelection = selectedWorkplaceIdRef.current;
    if (activeSelection && !physical.some((w) => w.id === activeSelection)) {
      onSelectWorkplaceRef.current(null);
    }
  }, [shifts]);

  useEffect(() => {
    if (isOpen) {
      loadPhysicalWorkplaces();
    } else {
      setIsAddingNewWorkplace(false);
      setIsManagingWorkplaces(false);
      setNewWorkplaceName('');
      setNewWorkplaceAddress('');
      setAddressSuggestions([]);
      setSelectedCoordinates(null);
      setCustomRadiusMeters(200);
      setAddressErrorMessage(null);
    }
  }, [isOpen, loadPhysicalWorkplaces]);

  useEffect(() => {
    if (!isOpen || !isAddingNewWorkplace || newWorkplaceAddress.trim().length < 3) {
      setAddressSuggestions([]);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setIsSearchingSuggestions(true);
      try {
        const results = await searchAddressSuggestions(newWorkplaceAddress);
        if (!cancelled) {
          setAddressSuggestions(results);
        }
      } catch (err) {
        console.warn('Erro ao buscar sugestões de endereço:', err);
      } finally {
        if (!cancelled) {
          setIsSearchingSuggestions(false);
        }
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isOpen, isAddingNewWorkplace, newWorkplaceAddress]);

  const inputClass = `w-full rounded-xl border px-3 py-2.5 outline-none ${
    isDark
      ? 'bg-white/5 border-white/15 text-white placeholder:text-white/30'
      : 'bg-white border-slate-200 text-slate-900 placeholder:text-slate-400'
  }`;

  const optionStyle: React.CSSProperties = {
    background: isDark ? '#181920' : '#ffffff',
    color: isDark ? '#ffffff' : '#0f172a',
  };

  const selectedWorkplace = workplacesList.find((w) => w.id === selectedWorkplaceId) || null;
  const selectedMapsUrl = selectedWorkplace ? buildGoogleMapsUrl(selectedWorkplace) : '';
  const previewCoordsMapsUrl = selectedCoordinates
    ? sanitizeSafeUrl(
        `https://www.google.com/maps/search/?api=1&query=${selectedCoordinates.latitude},${selectedCoordinates.longitude}`,
        { fallback: '' }
      )
    : '';

  const handleSelectSuggestion = (sugg: AddressSuggestion) => {
    setNewWorkplaceAddress(sugg.displayName);
    setSelectedCoordinates({ latitude: sugg.latitude, longitude: sugg.longitude });
    setAddressSuggestions([]);
    setAddressErrorMessage(null);
    if (!newWorkplaceName.trim()) {
      const autoName = sugg.road
        ? `${sugg.road}${sugg.city ? ` - ${sugg.city}` : ''}`
        : sugg.displayName.split(',')[0] || 'Novo Local';
      setNewWorkplaceName(autoName);
    }
  };

  const handleUseCurrentLocation = async () => {
    setIsSearchingAddress(true);
    setAddressErrorMessage(null);
    try {
      const coords = await getCurrentCoordinates();
      const geocoded = await reverseGeocode(coords.latitude, coords.longitude);
      setNewWorkplaceAddress(geocoded.formattedAddress);
      setSelectedCoordinates({ latitude: coords.latitude, longitude: coords.longitude });
      if (!newWorkplaceName.trim()) {
        setNewWorkplaceName(
          geocoded.road
            ? `${geocoded.road} (${geocoded.city || 'Local'})`
            : 'Meu Local Atual'
        );
      }
      setAddressSuggestions([]);
    } catch (err: any) {
      setAddressErrorMessage(
        err?.message || 'Não foi possível capturar o GPS do seu dispositivo.'
      );
    } finally {
      setIsSearchingAddress(false);
    }
  };

  const handleAddNewWorkplace = async () => {
    if (!newWorkplaceName.trim() || !newWorkplaceAddress.trim() || isSearchingAddress) return;
    setIsSearchingAddress(true);
    setAddressErrorMessage(null);
    try {
      const created = await createWorkplaceFromAddress({
        name: newWorkplaceName.trim(),
        address: newWorkplaceAddress.trim(),
        radiusMeters: customRadiusMeters || 200,
        manualCoordinates: selectedCoordinates || undefined,
      });
      const updatedPhysical = filterPhysicalWorkplaces(getStoredWorkplaces());
      setWorkplacesList(updatedPhysical);
      onSelectWorkplace(created);
      setIsAddingNewWorkplace(false);
      setNewWorkplaceName('');
      setNewWorkplaceAddress('');
      setSelectedCoordinates(null);
      setAddressSuggestions([]);
    } catch (err: any) {
      console.error('Erro ao cadastrar local de treinamento:', err);
      setAddressErrorMessage(
        err?.message ||
          'Não foi possível localizar o endereço. Verifique as sugestões da lista.'
      );
    } finally {
      setIsSearchingAddress(false);
    }
  };

  const handleDeleteWorkplace = (id: string) => {
    const wp = workplacesList.find((w) => w.id === id);
    if (!wp) return;
    if (
      window.confirm(
        `Deseja realmente excluir o local "${wp.name}"? Ele deixará de aparecer na lista de locais cadastrados.`
      )
    ) {
      const updated = filterPhysicalWorkplaces(deleteWorkplace(id));
      setWorkplacesList(updated);
      if (selectedWorkplaceId === id) {
        onSelectWorkplace(null);
      }
    }
  };

  return (
    <div
      className={`rounded-2xl border p-3.5 space-y-3 ${
        isDark ? 'bg-white/[0.03] border-white/10' : 'bg-slate-50 border-slate-200'
      }`}
    >
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2 font-bold">
          <MapPin className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>Endereço / Local do Curso (opcional)</span>
        </div>

        <div className="flex items-center gap-3">
          {workplacesList.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setIsManagingWorkplaces((prev) => !prev);
                setIsAddingNewWorkplace(false);
              }}
              className={`text-[11px] font-medium flex items-center gap-1 cursor-pointer transition-colors ${
                isDark
                  ? 'text-slate-400 hover:text-slate-200'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>
                {isManagingWorkplaces
                  ? 'Fechar Gerenciador'
                  : `Gerenciar / Excluir Locais (${workplacesList.length})`}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setIsAddingNewWorkplace((prev) => !prev);
              setIsManagingWorkplaces(false);
              setAddressErrorMessage(null);
            }}
            className="text-[11px] font-bold text-[#F89847] hover:underline flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3 h-3" />
            <span>
              {isAddingNewWorkplace ? 'Cancelar' : 'Novo Local via Endereço/CEP'}
            </span>
          </button>
        </div>
      </div>

      {!isAddingNewWorkplace ? (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <label className="block text-[11px] font-semibold opacity-80">
              Local já cadastrado (mesma lista de Escalas)
            </label>
            <div className="flex items-center gap-2">
              <select
                value={selectedWorkplaceId}
                onChange={(e) => {
                  const found = workplacesList.find((w) => w.id === e.target.value) || null;
                  onSelectWorkplace(found);
                }}
                aria-label="Selecionar local já cadastrado"
                className={`${inputClass} flex-1 cursor-pointer font-medium`}
                style={{ colorScheme: isDark ? 'dark' : 'light' }}
              >
                <option value="" style={optionStyle}>
                  {workplacesList.length > 0
                    ? 'Selecionar local já cadastrado (ou digitar abaixo)...'
                    : 'Nenhum local físico cadastrado — cadastre em + Novo Local ou digite abaixo'}
                </option>
                {workplacesList.map((w) => (
                  <option key={w.id} value={w.id} style={optionStyle}>
                    {w.name}
                    {w.address ? ` — ${w.address}` : ''}
                    {w.radiusMeters ? ` (${w.radiusMeters}m)` : ''}
                  </option>
                ))}
              </select>

              {selectedWorkplaceId && (
                <button
                  type="button"
                  onClick={() => handleDeleteWorkplace(selectedWorkplaceId)}
                  className={`px-3 py-2.5 rounded-xl border transition-all cursor-pointer flex items-center gap-1.5 text-xs font-medium shrink-0 ${
                    isDark
                      ? 'bg-white/5 border-white/15 text-slate-300 hover:bg-white/10 hover:text-white'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                  title="Excluir o local selecionado da lista"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Excluir</span>
                </button>
              )}
            </div>

            {selectedWorkplace && (
              <div
                className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-[11px] ${
                  isDark
                    ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-200'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                }`}
              >
                <span className="truncate">
                  <strong>{selectedWorkplace.name}</strong>
                  {selectedWorkplace.address ? ` — ${selectedWorkplace.address}` : ''}
                </span>
                {selectedMapsUrl && (
                  <a
                    href={selectedMapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-bold text-sky-400 hover:text-sky-300 underline shrink-0"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>Ver no Google Maps</span>
                  </a>
                )}
              </div>
            )}
          </div>

          {isManagingWorkplaces && (
            <div
              className={`p-3 rounded-2xl border space-y-2 ${
                isDark ? 'bg-black/40 border-white/10' : 'bg-white border-slate-200 shadow-inner'
              }`}
            >
              <div
                className={`flex items-center justify-between pb-1.5 border-b ${
                  isDark ? 'border-white/10' : 'border-slate-200'
                }`}
              >
                <span className={`text-xs font-bold ${isDark ? 'text-white' : 'text-slate-800'}`}>
                  Lista de Locais Cadastrados ({workplacesList.length})
                </span>
                <span className="text-[11px] text-slate-400">
                  Remova locais desnecessários da lista
                </span>
              </div>

              <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                {workplacesList.map((wp) => (
                  <div
                    key={wp.id}
                    className={`p-2.5 rounded-xl border flex items-center justify-between gap-3 text-xs transition-all ${
                      isDark
                        ? 'bg-white/5 border-white/10 hover:border-white/20'
                        : 'bg-slate-50 border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className={`font-bold truncate ${isDark ? 'text-white' : 'text-slate-900'}`}>
                        {wp.name}
                      </p>
                      <p
                        className={`text-[11px] truncate ${
                          isDark ? 'text-slate-400' : 'text-slate-500'
                        }`}
                      >
                        {wp.address || 'Sem endereço'} {wp.radiusMeters ? `(${wp.radiusMeters}m)` : ''}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleDeleteWorkplace(wp.id)}
                      className={`px-2.5 py-1.5 rounded-lg border font-medium text-xs flex items-center gap-1 shrink-0 cursor-pointer transition-all ${
                        isDark
                          ? 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10 hover:text-white'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                      title={`Excluir ${wp.name}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Excluir</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className={`space-y-2.5 pt-2 border-t ${isDark ? 'border-white/10' : 'border-slate-200'}`}>
            <div>
              <label className="block text-[11px] font-semibold opacity-80 mb-1">
                Local / Sala (opcional)
              </label>
              <input
                type="text"
                maxLength={80}
                value={locationPlace}
                onChange={(e) => onChangePlace(e.target.value)}
                placeholder="Ex.: Auditório Matriz — 3º andar, Sala 2"
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold opacity-80 mb-1">
                Endereço (opcional)
              </label>
              <input
                type="text"
                maxLength={180}
                value={locationAddress}
                onChange={(e) => onChangeAddress(e.target.value)}
                placeholder="Ex.: Rua Exemplo, 123 — Centro, Curitiba/PR"
                className={inputClass}
              />
            </div>
          </div>
        </div>
      ) : (
        <div
          className={`p-3.5 rounded-2xl border space-y-3 relative ${
            isDark ? 'bg-white/5 border-white/10' : 'bg-white border-slate-200'
          }`}
        >
          <div className="flex items-center justify-between flex-wrap gap-2">
            <p
              className={`text-[11px] font-semibold flex items-center gap-1.5 ${
                isDark ? 'text-slate-300' : 'text-slate-600'
              }`}
            >
              <Search className="w-3.5 h-3.5 text-[#F89847]" />
              <span>Digite a rua, bairro, CEP ou nome do local:</span>
            </p>
            <button
              type="button"
              onClick={() => void handleUseCurrentLocation()}
              disabled={isSearchingAddress}
              className={`text-[11px] font-bold px-2.5 py-1 rounded-lg border flex items-center gap-1 transition-all cursor-pointer disabled:opacity-50 ${
                isDark
                  ? 'border-white/20 bg-white/10 text-white hover:border-[#F89847] hover:text-[#F89847]'
                  : 'border-slate-300 bg-white text-slate-700 hover:border-[#96183c] hover:text-[#96183c]'
              }`}
              title="Preencher com o GPS atual do seu dispositivo"
            >
              <Navigation className="w-3 h-3 text-[#F89847]" />
              <span>Usar Minha Localização</span>
            </button>
          </div>

          <input
            type="text"
            placeholder="Nome do Local / Posto (ex.: Auditório Matriz)"
            value={newWorkplaceName}
            onChange={(e) => setNewWorkplaceName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
              }
            }}
            className={inputClass}
          />

          <div className="relative">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <input
                  type="text"
                  placeholder="Endereço, Rua ou CEP"
                  value={newWorkplaceAddress}
                  onChange={(e) => {
                    setNewWorkplaceAddress(e.target.value);
                    setSelectedCoordinates(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleAddNewWorkplace();
                    }
                  }}
                  className={`${inputClass} pr-8`}
                />
                {isSearchingSuggestions && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin absolute right-2.5 top-3 text-slate-400" />
                )}
              </div>

              <button
                type="button"
                onClick={() => void handleAddNewWorkplace()}
                disabled={
                  isSearchingAddress ||
                  !newWorkplaceName.trim() ||
                  !newWorkplaceAddress.trim()
                }
                className="px-4 py-2.5 rounded-xl bg-[#96183c] hover:bg-[#b32047] text-white text-xs font-bold cursor-pointer transition-all disabled:opacity-50 shrink-0 shadow-sm"
              >
                {isSearchingAddress ? 'Salvando...' : 'Salvar Local'}
              </button>
            </div>

            {addressSuggestions.length > 0 && (
              <div
                className={`absolute left-0 right-0 top-full mt-1.5 z-50 rounded-2xl border shadow-2xl overflow-hidden divide-y backdrop-blur-md ${
                  isDark
                    ? 'bg-[#181920]/95 border-white/15 divide-white/10'
                    : 'bg-white/95 border-slate-200 divide-slate-100'
                }`}
              >
                <div
                  className={`px-3 py-1.5 text-[10px] font-mono uppercase text-slate-400 font-bold ${
                    isDark ? 'bg-white/5' : 'bg-slate-50'
                  }`}
                >
                  Sugestões de Endereço (OpenStreetMap / Correios):
                </div>
                {addressSuggestions.map((sugg, idx) => (
                  <button
                    key={`${sugg.latitude}-${sugg.longitude}-${idx}`}
                    type="button"
                    onClick={() => handleSelectSuggestion(sugg)}
                    className={`w-full text-left px-3.5 py-2.5 flex items-start gap-2.5 transition-colors cursor-pointer ${
                      isDark ? 'hover:bg-white/10' : 'hover:bg-slate-100'
                    }`}
                  >
                    <MapPin className="w-4 h-4 text-[#F89847] shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <p
                        className={`text-xs font-bold truncate ${
                          isDark ? 'text-white' : 'text-slate-800'
                        }`}
                      >
                        {sugg.road
                          ? `${sugg.road}${sugg.houseNumber ? `, ${sugg.houseNumber}` : ''}`
                          : sugg.displayName.split(',')[0]}
                      </p>
                      <p className="text-[10px] text-slate-400 truncate">
                        {[sugg.neighbourhood, sugg.city, sugg.state]
                          .filter(Boolean)
                          .join(' - ')}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div
            className={`pt-2 border-t flex flex-wrap items-center justify-between gap-2 text-[11px] ${
              isDark ? 'border-white/10' : 'border-slate-200'
            }`}
          >
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-semibold text-slate-400 text-[10.5px]">
                Raio de Tolerância:
              </span>
              {TOLERANCE_RADII_METERS.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setCustomRadiusMeters(r)}
                  className={`px-2 py-0.5 rounded-lg text-[10px] font-bold cursor-pointer transition-all ${
                    customRadiusMeters === r
                      ? 'bg-[#F89847] text-black shadow-xs'
                      : isDark
                      ? 'bg-white/10 text-white/70'
                      : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {r >= 1000 ? '1km' : `${r}m`}
                </button>
              ))}
            </div>

            {previewCoordsMapsUrl && (
              <a
                href={previewCoordsMapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[10.5px] font-bold text-sky-400 hover:text-sky-300 flex items-center gap-1 underline"
              >
                <ExternalLink className="w-3 h-3" />
                <span>Ver no Google Maps</span>
              </a>
            )}
          </div>

          {selectedCoordinates && (
            <div className="pt-1">
              <DraggableMapPicker
                latitude={selectedCoordinates.latitude}
                longitude={selectedCoordinates.longitude}
                radiusMeters={customRadiusMeters}
                onLocationChange={(newLat, newLng) => {
                  setSelectedCoordinates({ latitude: newLat, longitude: newLng });
                }}
                isLight={!isDark}
              />
            </div>
          )}

          {addressErrorMessage && (
            <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-400 text-[11px] font-medium">
              ⚠️ {addressErrorMessage}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
