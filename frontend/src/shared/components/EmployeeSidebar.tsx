import React, { useState, useEffect } from "react";
import {
  Clock,
  CalendarDays,
  ArrowLeftRight,
  FileText,
  MessageSquare,
  ChevronLeft,
  Bell,
  ShieldCheck,
  Briefcase,
  GraduationCap,
} from "lucide-react";
import { Employee, NotificationItem } from '@/types';
import { useTheme } from '@/shared/context/ThemeContext';
import logoColaborador from '@/assets/logo-colaborador.png';
import logoColaboradorLight from '@/assets/logo-colaborador-light.png';

export type EmployeeTabId =
  | "overview"
  | "pj_reports"
  | "calendar"
  | "trainings"
  | "requests"
  | "justifications"
  | "chat";

interface SidebarItem {
  id: EmployeeTabId;
  label: string;
  shortLabel?: string;
  icon: React.ReactNode;
  badge?: number | string;
}

interface EmployeeSidebarProps {
  activeTab: EmployeeTabId;
  onTabChange: (tab: EmployeeTabId) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  activeEmployee: Employee;
  employees: Employee[];
  onSelectEmployee: (emp: Employee) => void;
  notifications: NotificationItem[];
  onOpenNotifications: () => void;
  unreadChatCount?: number;
  incomingSwapCount?: number;
  isLightTheme: boolean;
  onOpenProfile?: () => void;
}

export const EmployeeSidebar: React.FC<EmployeeSidebarProps> = ({
  activeTab,
  onTabChange,
  collapsed,
  onToggleCollapse,
  activeEmployee,
  employees,
  onSelectEmployee,
  notifications,
  onOpenNotifications,
  unreadChatCount,
  incomingSwapCount,
  isLightTheme,
  onOpenProfile,
}) => {
  const unreadCount = notifications.filter((n) => !n.read).length;
  const [logoError, setLogoError] = useState(false);
  const { branding } = useTheme();
  const isCustomBrand = Boolean(branding?.isCustom);
  const isPresetBrand = Boolean(branding?.isCustom && branding?.presetId);
  const isCustomOnlyBrand = Boolean(branding?.isCustom && !branding?.presetId);
  const brandAppName = branding?.appName?.trim() || 'Pontual';
  const customLogoExpanded = branding?.faviconUrl || null;
  const customLogoCollapsed = branding?.faviconUrl || null;

  useEffect(() => {
    setLogoError(false);
  }, [customLogoExpanded, customLogoCollapsed, isLightTheme]);

  const isPj = activeEmployee.contractType === 'PJ';

  const navItems: SidebarItem[] = isPj
    ? [
        {
          id: "overview",
          label: "Painel & Notas PJ",
          shortLabel: "Painel PJ",
          icon: <FileText className="w-5 h-5" />,
        },
        {
          id: "pj_reports",
          label: "Timesheet & Entregas",
          shortLabel: "Timesheet",
          icon: <Briefcase className="w-5 h-5" />,
        },
        {
          id: "trainings",
          label: "Treinamentos",
          shortLabel: "Cursos",
          icon: <GraduationCap className="w-5 h-5" />,
        },
        {
          id: "requests",
          label: "Folgas & Licenças",
          shortLabel: "Folgas",
          icon: <CalendarDays className="w-5 h-5" />,
        },
        {
          id: "chat",
          label: "Chat",
          shortLabel: "Chat",
          icon: <MessageSquare className="w-5 h-5" />,
          badge: unreadChatCount && unreadChatCount > 0 ? unreadChatCount : undefined,
        },
      ]
    : [
        {
          id: "overview",
          label: "Minha Presença & Ponto",
          shortLabel: "Presença",
          icon: <Clock className="w-5 h-5" />,
        },
        {
          id: "calendar",
          label: "Calendário",
          shortLabel: "Escala",
          icon: <CalendarDays className="w-5 h-5" />,
        },
        {
          id: "trainings",
          label: "Treinamentos",
          shortLabel: "Cursos",
          icon: <GraduationCap className="w-5 h-5" />,
        },
        {
          id: "requests",
          label: "Folgas & Trocas",
          shortLabel: "Folgas",
          icon: <ArrowLeftRight className="w-5 h-5" />,
          badge: incomingSwapCount && incomingSwapCount > 0 ? incomingSwapCount : undefined,
        },
        {
          id: "justifications",
          label: "Atestados",
          shortLabel: "Atestados",
          icon: <FileText className="w-5 h-5" />,
        },
        {
          id: "chat",
          label: "Chat",
          shortLabel: "Chat",
          icon: <MessageSquare className="w-5 h-5" />,
          badge: unreadChatCount && unreadChatCount > 0 ? unreadChatCount : undefined,
        },
      ];

  const [isMobile, setIsMobile] = React.useState(() => {
    if (typeof window !== "undefined") {
      return window.innerWidth < 768;
    }
    return false;
  });

  React.useEffect(() => {
    const checkMobile = () => {
      setIsMobile(window.innerWidth < 768);
    };
    window.addEventListener("resize", checkMobile);
    return () => window.removeEventListener("resize", checkMobile);
  }, []);

  const isActuallyCollapsed = isMobile || collapsed;
  const currentWidth = isActuallyCollapsed ? 72 : 260;

  return (
    <>
      {/* ── BARRA DE NAVEGAÇÃO MOBILE HORIZONTAL (Embaixo do Header) ── */}
      <nav
        aria-label="Navegação Mobile do Colaborador"
        className={`md:hidden w-full flex items-center justify-center px-3 py-1.5 border-b select-none shrink-0 z-40 transition-colors duration-200 ${
          isLightTheme
            ? "bg-white/95 border-slate-200/90 shadow-2xs backdrop-blur-md"
            : "bg-[#0F1117]/95 border-[#222634] shadow-sm backdrop-blur-md"
        }`}
      >
        <div className="flex items-center justify-around w-full max-w-md mx-auto py-0.5">
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onTabChange(item.id)}
                aria-label={item.label}
                title={item.label}
                aria-current={isActive ? "page" : undefined}
                className={`relative flex items-center justify-center h-10 w-11 sm:w-13 rounded-2xl transition-all duration-200 cursor-pointer ${
                  isActive
                    ? isCustomBrand
                      ? "shadow-xs font-bold"
                      : isLightTheme
                      ? "bg-gradient-to-r from-[#96183C]/18 to-[#F89847]/18 text-[#96183C] shadow-xs"
                      : "bg-gradient-to-r from-[#96183C]/35 to-[#F89847]/20 text-[#F89847] border border-[#F89847]/40 shadow-xs"
                    : isLightTheme
                    ? "text-slate-500 hover:text-[#96183C] hover:bg-slate-100"
                    : "text-slate-400 hover:text-white hover:bg-white/5"
                }`}
                style={
                  isActive && isPresetBrand
                    ? isLightTheme
                      ? {
                          background: "linear-gradient(90deg, color-mix(in srgb, var(--brand-grad-mid) 18%, transparent), color-mix(in srgb, var(--brand-accent-text) 18%, transparent))",
                          color: "var(--brand-highlight)",
                        }
                      : {
                          background: "linear-gradient(90deg, color-mix(in srgb, var(--brand-grad-mid) 34%, transparent), color-mix(in srgb, var(--brand-accent-text) 20%, transparent))",
                          color: "var(--brand-accent-text)",
                          border: "1px solid color-mix(in srgb, var(--brand-accent-text) 42%, transparent)",
                        }
                    : isActive && isCustomOnlyBrand
                    ? { backgroundColor: "var(--brand-primary)", color: "var(--brand-on-primary)" }
                    : undefined
                }
              >
                <div className="relative flex items-center justify-center">
                  <span className={`transition-transform duration-200 ${isActive ? "scale-110" : ""}`}>
                    {item.icon}
                  </span>
                  {item.badge !== undefined && (
                    <span
                      className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full text-[9px] font-black flex items-center justify-center shadow-xs"
                      style={
                        isPresetBrand
                          ? { backgroundColor: "var(--brand-primary)", color: "var(--brand-on-primary)" }
                          : isActive && isCustomOnlyBrand
                          ? { backgroundColor: "rgba(0,0,0,0.28)", color: "var(--brand-on-primary)" }
                          : { backgroundColor: "var(--brand-primary)", color: "var(--brand-on-primary)" }
                      }
                    >
                      {item.badge}
                    </span>
                  )}
                </div>
                {isActive && !isCustomBrand && (
                  <span
                    className="absolute bottom-1 left-2.5 right-2.5 h-0.5 rounded-full"
                    style={{
                      background: "linear-gradient(90deg, #96183C, #F89847)",
                    }}
                  />
                )}
                {isActive && isPresetBrand && (
                  <span
                    className="absolute bottom-1 left-2.5 right-2.5 h-0.5 rounded-full"
                    style={{
                      background: "linear-gradient(90deg, var(--brand-grad-mid), var(--brand-accent-text))",
                    }}
                  />
                )}
              </button>
            );
          })}

          {/* Notificações na Sidebar Mobile */}
          <button
            type="button"
            onClick={onOpenNotifications}
            aria-label="Notificações"
            title="Notificações"
            className={`relative flex items-center justify-center h-10 w-11 sm:w-13 rounded-2xl transition-all duration-200 cursor-pointer ${
              isLightTheme
                ? "text-slate-500 hover:text-[#96183C] hover:bg-slate-100"
                : "text-slate-400 hover:text-white hover:bg-white/5"
            }`}
          >
            <div className="relative flex items-center justify-center">
              <Bell className="w-5 h-5 transition-transform duration-200 hover:scale-110" />
              {unreadCount > 0 && (
                <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 bg-gradient-to-br from-[#96183C] to-[#F89847] text-white rounded-full text-[9px] font-black flex items-center justify-center shadow-xs">
                  {unreadCount > 99 ? "99+" : unreadCount}
                </span>
              )}
            </div>
          </button>
        </div>
      </nav>

      {/* ── SIDEBAR VERTICAL DESKTOP (≥ 768px) ── */}
      <aside
        aria-label="Navegação do Colaborador"
        aria-expanded={!isActuallyCollapsed}
        style={{
          width: `${currentWidth}px`,
          minWidth: `${currentWidth}px`,
          transition:
            "width 0.3s cubic-bezier(0.4, 0, 0.2, 1), min-width 0.3s cubic-bezier(0.4, 0, 0.2, 1)",
        }}
        className={`hidden md:flex flex-col select-none relative flex-shrink-0 self-stretch transition-colors duration-300 ${
          isLightTheme
            ? "bg-white border-r border-slate-200 shadow-2xl shadow-slate-200/60"
            : "bg-[#0F1117] border-r border-[#222634] shadow-2xl"
        }`}
      >
      {/* Toggle Button - Apenas no desktop (hidden md:flex), impedindo expansão no mobile */}
      <button
        type="button"
        onClick={onToggleCollapse}
        title={
          isActuallyCollapsed
            ? "Expandir barra lateral"
            : "Recolher barra lateral"
        }
        className={`hidden md:flex absolute -right-3 top-6 w-6 h-6 rounded-full border text-sm items-center justify-center shadow-lg z-50 cursor-pointer hover:scale-110 transition-all duration-200 ${
          isLightTheme
            ? "bg-white border-slate-200 text-slate-500 hover:text-white hover:bg-[#96183C]"
            : "bg-[#1E2230] border-[#222634] text-slate-400 hover:text-white hover:bg-[#96183C]"
        }`}
      >
        <ChevronLeft
          className={`w-3.5 h-3.5 transition-transform duration-300 ${
            isActuallyCollapsed ? "rotate-180" : "rotate-0"
          }`}
        />
      </button>

      {/* Header: Logo (Clicável: retorna ao painel inicial) */}
<button
  type="button"
  onClick={() => onTabChange('overview')}
  title="Ir para o Painel Inicial"
  className={`h-[70px] w-full flex items-center border-b relative overflow-hidden flex-shrink-0 transition-all text-left cursor-pointer hover:bg-black/5 dark:hover:bg-white/5 active:scale-[0.99] ${
    isLightTheme ? "border-slate-200" : "border-[#222634]"
  }`}
>
  {/* Logo */}
  <div className="w-[60px] min-w-[60px] h-[70px] flex items-center justify-center flex-shrink-0">
    {!logoError ? (
      <img
        src={(isActuallyCollapsed ? customLogoCollapsed : customLogoExpanded) || (isLightTheme ? logoColaboradorLight : logoColaborador)}
        alt={`Logo ${brandAppName}`}
        className={`w-10 h-10 object-contain select-none transition-transform ${
          !(isActuallyCollapsed ? customLogoCollapsed : customLogoExpanded) && isLightTheme ? "scale-[1.6]" : "scale-100"
        }`}
        onError={() => setLogoError(true)}
      />
    ) : (
      <div className="w-9 h-9 rounded-[10px] bg-gradient-to-br from-[#96183C] to-[#F89847] flex items-center justify-center text-white font-black text-base select-none">
        {brandAppName.slice(0, 1).toUpperCase()}
      </div>
    )}
  </div>

  {/* Texto */}
  <div
    className={`flex flex-col whitespace-nowrap overflow-hidden pl-2 pr-3 transition-all duration-300 ${
      isActuallyCollapsed
        ? "opacity-0 -translate-x-2 pointer-events-none max-w-0"
        : "min-w-0 flex-1 opacity-100 translate-x-0"
    }`}
  >
    <span
      className={`font-extrabold text-sm tracking-tight leading-tight truncate ${
        isLightTheme ? "text-slate-900" : "text-white"
      }`}
      title={brandAppName}
    >
      {brandAppName}
    </span>

    <span className="text-[9px] font-bold text-[#F89847] uppercase tracking-wider truncate">
      Portal Colaborador
    </span>
  </div>
</button>

      {/* Nav Items */}
      <nav className="flex-1 py-4 px-2.5 flex flex-col gap-1.5 overflow-y-auto overflow-x-hidden">
        {navItems.map((item) => {
          const isActive = activeTab === item.id;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onTabChange(item.id)}
              aria-label={item.label}
              aria-current={isActive ? "page" : undefined}
              className={`group relative flex items-center h-12 rounded-xl text-left cursor-pointer transition-all duration-200 outline-none ${
  isActive
    ? isPresetBrand
      ? isLightTheme
        ? "font-bold"
        : "text-white font-bold"
      : isCustomOnlyBrand
      ? "font-bold shadow-sm"
      : isLightTheme
      ? "bg-gradient-to-r from-[#96183C]/30 via-[#96183C]/18 to-[#F89847]/22 text-[#96183C] font-bold"
      : "bg-gradient-to-r from-[#96183C]/30 via-[#96183C]/15 to-[#F89847]/12 text-white font-bold"
    : isLightTheme
    ? "text-slate-600 hover:text-[#96183C] hover:bg-slate-100 font-semibold"
    : "text-slate-400 hover:text-white hover:bg-white/5 font-semibold"
}`}
              style={
                isActive && isPresetBrand
                  ? isLightTheme
                    ? {
                        background:
                          "linear-gradient(90deg, color-mix(in srgb, var(--brand-grad-mid) 24%, transparent) 0%, color-mix(in srgb, var(--brand-grad-mid) 14%, transparent) 55%, color-mix(in srgb, var(--brand-accent-text) 20%, transparent) 100%)",
                        color: "var(--brand-highlight)",
                      }
                    : {
                        background:
                          "linear-gradient(90deg, color-mix(in srgb, var(--brand-grad-mid) 30%, transparent) 0%, color-mix(in srgb, var(--brand-grad-mid) 15%, transparent) 55%, color-mix(in srgb, var(--brand-accent-text) 16%, transparent) 100%)",
                        color: "#FFFFFF",
                      }
                  : isActive && isCustomOnlyBrand
                  ? { backgroundColor: "var(--brand-primary)", color: "var(--brand-on-primary)" }
                  : undefined
              }
            >
              {/* Active left bar (tema padrão Pontual e Temas Prontos) */}
              {isActive && !isCustomBrand && (
                <span
                  className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full"
                  style={{
                    background: "linear-gradient(180deg, #96183C, #F89847)",
                    boxShadow: "0 0 10px #F89847aa",
                  }}
                />
              )}
              {isActive && isPresetBrand && (
                <span
                  className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full"
                  style={{
                    background: "linear-gradient(180deg, var(--brand-grad-mid), var(--brand-accent-text))",
                    boxShadow: "0 0 10px color-mix(in srgb, var(--brand-accent-text) 65%, transparent)",
                  }}
                />
              )}

              {/* Icon block */}
              <div className="w-[68px] min-w-[68px] h-12 flex items-center justify-center relative flex-shrink-0">
                <span
                  className={`transition-all duration-200 group-hover:scale-110 ${
                    isActive
                      ? isCustomBrand
                        ? ""
                        : "text-[#F89847]"
                      : isLightTheme
                      ? "text-slate-500 group-hover:text-[#96183C]"
                      : "text-slate-400 group-hover:text-white"
                  }`}
                  style={isActive && isPresetBrand ? { color: "var(--brand-accent-text)" } : undefined}
                >
                  {item.icon}
                </span>

                {/* Badge collapsed */}
                {isActuallyCollapsed && item.badge !== undefined && (
                  <span
                    className={`absolute top-2 right-3 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-extrabold flex items-center justify-center border-2 shadow-sm ${
                      isLightTheme
                        ? "border-white"
                        : "border-[#0F1117]"
                    }`}
                    style={
                      isPresetBrand
                        ? { backgroundColor: "var(--brand-primary)", color: "var(--brand-on-primary)" }
                        : isActive && isCustomOnlyBrand
                        ? { backgroundColor: "rgba(0,0,0,0.32)", color: "var(--brand-on-primary)" }
                        : { backgroundColor: "var(--brand-primary)", color: "var(--brand-on-primary)" }
                    }
                  >
                    {item.badge}
                  </span>
                )}
              </div>

              {/* Label expanded */}
              <span
                className={`text-[13px] whitespace-nowrap overflow-hidden flex-1 pr-2 transition-all duration-300 ${
                  isActuallyCollapsed
                    ? "opacity-0 -translate-x-2 pointer-events-none max-w-0"
                    : "opacity-100 translate-x-0"
                }`}
              >
                {item.label}
              </span>

              {/* Badge expanded */}
              {!isActuallyCollapsed && item.badge !== undefined && (
                <span
                  className="mr-3 min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-extrabold flex items-center justify-center"
                  style={
                    isPresetBrand
                      ? { backgroundColor: "var(--brand-primary)", color: "var(--brand-on-primary)" }
                      : isActive && isCustomOnlyBrand
                      ? { backgroundColor: "rgba(0,0,0,0.28)", color: "var(--brand-on-primary)" }
                      : { backgroundColor: "var(--brand-primary)", color: "var(--brand-on-primary)" }
                  }
                >
                  {item.badge}
                </span>
              )}

              {/* Tooltip when collapsed */}
              {isActuallyCollapsed && (
                <span
                  className={`pointer-events-none absolute left-[76px] px-2.5 py-1.5 rounded-lg border text-xs font-semibold whitespace-nowrap opacity-0 group-hover:opacity-100 -translate-x-1 group-hover:translate-x-0 transition-all duration-200 shadow-xl z-50 ${
                    isLightTheme
                      ? "bg-white border-slate-200 text-slate-700 shadow-slate-200/70"
                      : "bg-[#1E2230] border-[#222634] text-white"
                  }`}
                >
                  {item.label}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom Section: Notifications + Profile */}
      <div
        className={`border-t flex-shrink-0 transition-colors duration-300 ${
          isLightTheme
            ? "border-slate-200"
            : "border-[#222634]"
        }`}
      >
        {/* Notifications Button */}
        <div className="px-2.5 py-2">
          <button
            type="button"
            onClick={onOpenNotifications}
            aria-label="Abrir notificações"
            className={`group relative flex items-center h-11 w-full rounded-xl text-left cursor-pointer transition-all duration-200 outline-none font-semibold ${
              isLightTheme
                ? "text-slate-600 hover:text-[#96183C] hover:bg-slate-100"
                : "text-slate-400 hover:text-white hover:bg-white/5"
            }`}
          >
            <div className="w-[68px] min-w-[68px] h-11 flex items-center justify-center relative flex-shrink-0">
              <Bell className="w-5 h-5 transition-all duration-200 group-hover:scale-110" />

              {unreadCount > 0 && (
                <span
                  className={`absolute top-1.5 right-3 min-w-[18px] h-[18px] px-1 bg-gradient-to-br from-[#96183C] to-[#F89847] text-white rounded-full text-[10px] font-extrabold flex items-center justify-center border-2 ${
                    isLightTheme
                      ? "border-white"
                      : "border-[#0F1117]"
                  }`}
                >
                  {unreadCount}
                </span>
              )}
            </div>

            <span
              className={`text-[13px] whitespace-nowrap overflow-hidden flex-1 pr-2 transition-all duration-300 ${
                isActuallyCollapsed
                  ? "opacity-0 -translate-x-2 pointer-events-none max-w-0"
                  : "opacity-100 translate-x-0"
              }`}
            >
              Notificações
            </span>

            {!isActuallyCollapsed && unreadCount > 0 && (
              <span className="mr-3 min-w-[20px] h-5 px-1.5 bg-gradient-to-br from-[#96183C] to-[#F89847] text-white rounded-full text-[11px] font-extrabold flex items-center justify-center">
                {unreadCount}
              </span>
            )}

            {isActuallyCollapsed && (
              <span
                className={`pointer-events-none absolute left-[76px] px-2.5 py-1.5 rounded-lg border text-xs font-semibold whitespace-nowrap opacity-0 group-hover:opacity-100 -translate-x-1 group-hover:translate-x-0 transition-all duration-200 shadow-xl z-50 ${
                  isLightTheme
                    ? "bg-white border-slate-200 text-slate-700 shadow-slate-200/70"
                    : "bg-[#1E2230] border-[#222634] text-white"
                }`}
              >
                Notificações{" "}
                {unreadCount > 0 ? `(${unreadCount})` : ""}
              </span>
            )}
          </button>
        </div>

        {/* Employee Profile / Selector */}
        <div
          className={`px-2.5 py-3 border-t transition-colors duration-300 ${
            isLightTheme
              ? "border-slate-200"
              : "border-[#222634]"
          }`}
        >
          {isActuallyCollapsed ? (
            /* Collapsed: just avatar */
            <div className="group relative flex justify-center">
              <button
                type="button"
                onClick={onOpenProfile || onOpenNotifications}
                title="Clique para alterar sua foto de perfil"
                className="cursor-pointer"
              >
                <img
                  src={activeEmployee.avatar}
                  alt={activeEmployee.name}
                  className="w-9 h-9 rounded-full object-cover ring-2 ring-[#F89847]/50 hover:ring-[#F89847] hover:scale-105 transition-all"
                />
              </button>

              <span
                className={`pointer-events-none absolute left-[56px] px-2.5 py-1.5 rounded-lg border text-xs font-semibold whitespace-nowrap opacity-0 group-hover:opacity-100 -translate-x-1 group-hover:translate-x-0 transition-all duration-200 shadow-xl z-50 ${
                  isLightTheme
                    ? "bg-white border-slate-200 text-slate-700 shadow-slate-200/70"
                    : "bg-[#1E2230] border-[#222634] text-white"
                }`}
              >
                <p className="font-bold">{activeEmployee.name}</p>
                <p className="text-[10px] text-emerald-500 font-medium">● Mudar foto</p>
              </span>
            </div>
          ) : (
            /* Expanded: profile card with select */
            <div className="flex items-center gap-2.5 w-full">
              <button
                type="button"
                onClick={onOpenProfile}
                title="Clique para alterar sua foto de perfil"
                className="cursor-pointer relative group shrink-0"
              >
                <img
                  src={activeEmployee.avatar}
                  alt={activeEmployee.name}
                  className="w-9 h-9 rounded-full object-cover ring-2 ring-[#F89847]/50 group-hover:ring-[#F89847] group-hover:scale-105 transition-all"
                />
                <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 border-2 border-white" />
              </button>

              <div className="flex-1 min-w-0">
                {/* Name */}
                <div
                  onClick={onOpenProfile}
                  title="Clique para ver seu perfil"
                  className={`text-xs font-extrabold truncate leading-tight cursor-pointer hover:underline ${
                    isLightTheme
                      ? "text-slate-900"
                      : "text-white"
                  }`}
                >
                  {activeEmployee.name}
                </div>

                <p className="text-[10px] text-emerald-500 font-medium truncate mt-0.5">
                  ● Mudar foto de perfil
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </aside>
  </>
  );
};