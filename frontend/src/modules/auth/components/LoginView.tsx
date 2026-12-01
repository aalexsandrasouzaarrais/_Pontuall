import React, { useState, useEffect, useRef } from 'react';
import { supabase } from '@/shared/services/supabase';
import { mapBneToEmployee, createGestorSupabase, checkEmailExists, hasUserChangedPasswordLocal, getColaboradorByIdSupabase } from '../services/colaboradorService';
import { Employee } from '@/types';
import { useTheme } from '@/shared/context/ThemeContext';
import { PasswordResetPage } from './PasswordResetPage';
import { safeStorage } from '@/shared/utils/safeStorage';
import { quotePostgrestValue } from '@/shared/utils/security';
import { resetWorkplacesToDefaultForActiveCompany } from '@/shared/services/workplaceService';
import bcrypt from 'bcryptjs';

// Imagens originais idênticas ao login do projeto
import logoPontualTransparente from '../assets/images/logo_pontual_transparente.png';
import logoPontualClaro from '../assets/images/logo_pontual_claro.png';
import pontualBranco from '../assets/images/Pontual-Branco.png';

// CSS com as classes e regras visuais originais
import '../assets/css/login.css';

interface LoginViewProps {
  onLoginSuccess: (user: Employee, role: 'manager' | 'employee') => void;
  externalFeedback?: { message: string; type: 'error' | 'warning' | 'success' } | null;
  onBackToLanding?: () => void;
}



export const LoginView: React.FC<LoginViewProps> = ({ onLoginSuccess, externalFeedback, onBackToLanding }) => {
  const { theme, setTheme } = useTheme();
  const isDark = theme === 'dark';

  // Modo: 'login', 'register' (cadastro autônomo do gestor) ou 'reset-password'
  const [viewMode, setViewMode] = useState<'login' | 'register' | 'reset-password'>(() => {
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const isRecovery = urlParams.get('reset') === 'true' || urlParams.get('type') === 'recovery';
      const isPrimeiroAcesso = urlParams.get('primeiro_acesso') === 'true';
      const hasResetToken = Boolean(urlParams.get('token'));
      const isResetPath = typeof window !== 'undefined' && window.location.pathname.includes('/redefinir-senha');
      if (isRecovery || isPrimeiroAcesso || hasResetToken || isResetPath) {
        return 'reset-password';
      }
    } catch {}
    return 'login';
  });

  const [currentRole, setCurrentRole] = useState<'colaborador' | 'gestor'>(() => {
    try {
      if (typeof window !== 'undefined') {
        const path = window.location.pathname.toLowerCase();
        const urlParams = new URLSearchParams(window.location.search);
        if (urlParams.get('primeiro_acesso') === 'true' || urlParams.get('matricula') || path.includes('/colaborador')) {
          return 'colaborador';
        }
        if (path.includes('/gestor')) {
          return 'gestor';
        }
      }
    } catch {}
    return 'colaborador';
  });
  const [loginInput, setLoginInput] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isPasswordFocused, setIsPasswordFocused] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);

  // Estados do formulário de cadastro de empresa/RH
  const [regEmpresaNome, setRegEmpresaNome] = useState('');
  const [regNome, setRegNome] = useState('');
  const [regCnpj, setRegCnpj] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regCargo, setRegCargo] = useState('Gerente de RH & Gestão Geral');
  const [regSenha, setRegSenha] = useState('');
  const [regConfirmarSenha, setRegConfirmarSenha] = useState('');
  const [showRegSenha, setShowRegSenha] = useState(false);
  const [showRegConfirmarSenha, setShowRegConfirmarSenha] = useState(false);
  const [isRegLoading, setIsRegLoading] = useState(false);
  const [regSuccess, setRegSuccess] = useState(false);

  // Feedback flutuante
  const [feedback, setFeedback] = useState<{ message: string; type: 'error' | 'warning' | 'success' } | null>(null);
  const feedbackTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const emailInputRef = useRef<HTMLInputElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);
  const continueBtnRef = useRef<HTMLButtonElement>(null);

  const regNomeInputRef = useRef<HTMLInputElement>(null);

  const showFeedback = (message: string, type: 'error' | 'warning' | 'success' = 'error', duration = 6000) => {
    if (feedbackTimeoutRef.current) {
      clearTimeout(feedbackTimeoutRef.current);
    }
    setFeedback({ message, type });
    feedbackTimeoutRef.current = setTimeout(() => {
      setFeedback(null);
    }, duration);
  };

  const clearFeedback = () => {
    if (feedback) {
      setFeedback(null);
    }
  };

  // Reage a avisos externos (ex: conta Google não cadastrada)
  useEffect(() => {
    if (externalFeedback) {
      showFeedback(externalFeedback.message, externalFeedback.type, 7000);
    }
  }, [externalFeedback]);

  // Formatador de CNPJ: XX.XXX.XXX/XXXX-XX
  const formatCnpj = (value: string) => {
    const digits = value.replace(/\D/g, '').slice(0, 14);
    if (!digits) return '';
    if (digits.length <= 2) return digits;
    if (digits.length <= 5) return `${digits.slice(0, 2)}.${digits.slice(2)}`;
    if (digits.length <= 8) return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5)}`;
    if (digits.length <= 12) return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8)}`;
    return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12, 14)}`;
  };

  // Cálculo da Força de Senha
  const checkPasswordStrength = (pass: string) => {
    if (!pass) return { status: '', label: '' };
    let score = 0;
    if (pass.length >= 6) score++;
    if (pass.length >= 8) score++;
    if (/[a-z]/.test(pass) && /[A-Z]/.test(pass)) score++;
    if (/[0-9]/.test(pass)) score++;
    if (/[^A-Za-z0-9]/.test(pass)) score++;

    if (pass.length < 6 || score <= 2) {
      return { status: 'weak', label: 'Senha fraca' };
    } else if (score <= 3) {
      return { status: 'medium', label: 'Senha média' };
    } else {
      return { status: 'strong', label: 'Senha forte' };
    }
  };

  const regStrength = checkPasswordStrength(regSenha);

  // Cálculo das Etapas para Login
  const hasEmailText = loginInput.trim().length > 0;
  const isEmailValid = loginInput.includes('@')
    ? /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(loginInput.trim())
    : loginInput.trim().length >= 3;

  const hasPasswordText = password.length > 0;
  const isPassValid = password.length >= 4;

  const step1ActiveLogin = true;
  const step1CompletedLogin = isSuccess || (hasEmailText && isEmailValid);

  const step2ActiveLogin = isSuccess || hasPasswordText || isPasswordFocused;
  const step2CompletedLogin = isSuccess || (hasPasswordText && isPassValid);

  const step3ActiveLogin = isSuccess || (hasEmailText && hasPasswordText);
  const step3CompletedLogin = isSuccess || (isEmailValid && isPassValid);

  // Cálculo das Etapas para Cadastro de Gestor
  const isRegEmailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(regEmail.trim());
  const isRegStep1Complete = regSuccess || (regNome.trim().length >= 3 && isRegEmailValid);
  const isRegPassMatch = regSenha.length >= 6 && regSenha === regConfirmarSenha;
  const isRegStep2Complete = regSuccess || isRegPassMatch;
  const isRegStep3Complete = regSuccess;

  // Alterna entre abas de perfil (Colaborador / Gestor) no Login
  const handleRoleChange = (role: 'colaborador' | 'gestor') => {
    setCurrentRole(role);
    clearFeedback();
  };

  // Abrir tela de cadastro do gestor
  const handleOpenRegister = () => {
    setViewMode('register');
    setCurrentRole('gestor');
    clearFeedback();
    setTimeout(() => {
      regNomeInputRef.current?.focus();
    }, 100);
  };

  // Voltar para a tela de login
  const handleBackToLogin = () => {
    setViewMode('login');
    setCurrentRole('gestor');
    clearFeedback();
  };

  // Autenticação oficial com Supabase e Fallback
  const handleLogin = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    clearFeedback();

    const cleanInput = loginInput.trim();

    if (!cleanInput) {
      showFeedback('Por favor, digite seu email ou ID de colaborador.', 'error');
      emailInputRef.current?.focus();
      return;
    }

    if (!password) {
      showFeedback('Por favor, digite sua senha.', 'error');
      passwordInputRef.current?.focus();
      return;
    }

    setIsLoading(true);

    try {
      const passNorm = password.trim();

      // 0. Fluxo Server-First para login via e-mail OU matrícula (sem expor Des_Senha_Hash no cliente)
      if (typeof fetch !== 'undefined') {
        const backendBase = (import.meta.env.VITE_BACKEND_URL || import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');
        const authEndpoints = [
          ...(backendBase ? [`${backendBase}/api/auth/login`] : []),
          '/api/auth/login',
          ...(import.meta.env.DEV ? ['http://localhost:5000/api/auth/login'] : []),
        ];

        for (const authEndpoint of authEndpoints) {
          try {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 3500);
            const res = await fetch(authEndpoint, {
              method: 'POST',
              credentials: 'include',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                identificador: cleanInput,
                ...(cleanInput.includes('@') ? { email: cleanInput.toLowerCase() } : {}),
                senha: passNorm,
              }),
              signal: controller.signal,
            });
            clearTimeout(timer);

            if (res.status === 401 || res.status === 403 || res.status === 429) {
              const errJson = await res.json().catch(() => null);
              showFeedback(errJson?.error || 'E-mail, matrícula ou senha inválidos.', 'error');
              setIsLoading(false);
              passwordInputRef.current?.focus();
              return;
            }

            if (res.ok) {
              const json = await res.json().catch(() => null);
              if (json?.token && json?.colaborador) {
                const c = json.colaborador;
                const perfilLower = String(c.perfil || 'colaborador').toLowerCase();
                const isRhUserServer = perfilLower === 'rh' || c.isMasterManager === true;
                const systemRoleServer: 'manager' | 'employee' =
                  perfilLower === 'rh' || perfilLower === 'gestor' || perfilLower === 'manager' ? 'manager' : 'employee';

                if (perfilLower !== currentRole && currentRole !== 'gestor') {
                  setCurrentRole(systemRoleServer === 'manager' ? 'gestor' : 'colaborador');
                }

                try {
                  const { data: sessionData } = await supabase.auth.getSession();
                  if (sessionData?.session && sessionData.session.user?.email?.toLowerCase() !== String(c.email || '').toLowerCase()) {
                    await supabase.auth.signOut();
                  }
                } catch {}

                let employeeObj: Employee = {
                  id: c.id,
                  name: c.nome || 'Colaborador',
                  role: c.cargo || 'Colaborador',
                  department: c.departamento || 'Geral',
                  avatar: c.avatar || '',
                  email: c.email || '',
                  phone: '',
                  standardHoursPerWeek: Number(c.horasSemanais) || 40,
                  registrationId: c.matricula || '',
                  companyId: c.companyId || '',
                  companyCnpj: c.companyCnpj,
                  isMasterManager: Boolean(c.isMasterManager),
                  isRh: isRhUserServer,
                  roleType: perfilLower === 'rh' ? 'rh' : perfilLower === 'gestor' ? 'gestor' : 'colaborador',
                  managerIds: Array.isArray(c.managerIds) ? c.managerIds : [],
                };

                try {
                  const detailed = await getColaboradorByIdSupabase(c.id);
                  if (detailed) {
                    employeeObj = { ...employeeObj, ...detailed, companyCnpj: detailed.companyCnpj || c.companyCnpj };
                  }
                } catch {}

                safeStorage.setItem('pontual_auth_token', json.token);
                safeStorage.setItem('pontual_role', systemRoleServer);
                safeStorage.setItem('pontual_active_user', JSON.stringify({
                  Idf_Colaborador: employeeObj.id,
                  Nme_Colaborador: employeeObj.name,
                  Eml_Corporativo: employeeObj.email,
                  Cod_Matricula: employeeObj.registrationId,
                  Tpo_Perfil: employeeObj.roleType,
                  Tpo_Cargo: employeeObj.role,
                  Des_Departamento: employeeObj.department,
                  Des_Avatar_Url: employeeObj.avatar,
                  Idf_Empresa: employeeObj.companyId,
                  Flg_Gestor_Master: isRhUserServer,
                  ...employeeObj,
                }));

                setIsSuccess(true);
                showFeedback(`Bem-vindo(a), ${employeeObj.name}! Redirecionando...`, 'success');
                setTimeout(() => {
                  onLoginSuccess(employeeObj, systemRoleServer);
                }, 600);
                return;
              }
            }
          } catch {
            // Endpoint indisponível; tenta próximo endpoint ou contingência
          }
        }
      }

      // 1. Contingência (matrícula ou ambiente sem endpoint server): busca sanitizada na tabela TAB_Colaborador
      const escapeLike = (v: string) => v.replace(/[\\%_]/g, '\\$&');
      let query = supabase.from('TAB_Colaborador').select('*').eq('Flg_Ativo', true);
      let matriculaCandidates: string[] = [];

      if (cleanInput.includes('@')) {
        const quotedEmail = quotePostgrestValue(escapeLike(cleanInput.toLowerCase()));
        query = query.or(`Eml_Corporativo.ilike.${quotedEmail},Eml_Secundario.ilike.${quotedEmail}`);
      } else {
        // Busca exata por matrícula (aceita com ou sem prefixo PNT-/GST-/COL-/PJ-/MAT-, sem wildcard %...%)
        matriculaCandidates = [cleanInput];
        if (!cleanInput.includes('-') && /^[a-z0-9]{3,}$/i.test(cleanInput)) {
          for (const prefix of ['PNT-', 'GST-', 'COL-', 'PJ-', 'MAT-']) {
            matriculaCandidates.push(`${prefix}${cleanInput}`);
          }
        }
        const orFilter = matriculaCandidates
          .map((c) => `Cod_Matricula.ilike.${quotePostgrestValue(escapeLike(c))}`)
          .join(',');
        query = query.or(orFilter);
      }

      const { data: rows } = await query.limit(10);

      let matchedUser: any = null;
      if (rows && rows.length > 0) {
        const normInput = cleanInput.toLowerCase();
        const candidateSet = new Set(matriculaCandidates.map((c) => c.toLowerCase()));
        const exactMatches = rows.filter((r: any) => {
          const eml = String(r.Eml_Corporativo || '').trim().toLowerCase();
          const sec = String(r.Eml_Secundario || '').trim().toLowerCase();
          const mat = String(r.Cod_Matricula || '').trim().toLowerCase();
          return (
            eml === normInput ||
            sec === normInput ||
            mat === normInput ||
            (candidateSet.size > 0 && candidateSet.has(mat))
          );
        });
        const pool = exactMatches.length > 0 ? exactMatches : rows;
        matchedUser =
          pool.find((r: any) => String(r.Cod_Matricula || '').trim().toLowerCase() === normInput) ||
          pool[0];
      }

      // Se não encontrou no Supabase, busca nos gestores registrados localmente no navegador
      if (!matchedUser) {
        const norm = cleanInput.toLowerCase();
        try {
          const localRegistered = JSON.parse(safeStorage.getItem('pontual_registered_users') || '[]');
          matchedUser = localRegistered.find(
            (u: any) =>
              u.Eml_Corporativo?.toLowerCase() === norm ||
              (u.Cod_Matricula && u.Cod_Matricula.toLowerCase().includes(norm))
          );
        } catch {}
      }

      if (!matchedUser) {
        showFeedback('E-mail, matrícula ou senha inválidos.', 'error');
        setIsLoading(false);
        passwordInputRef.current?.focus();
        return;
      }

      // 2. Detecção automática de perfil (RH, Gestor ou Colaborador)
      const isRhUser = matchedUser.Tpo_Perfil === 'rh' || matchedUser.Flg_Gestor_Master === true || matchedUser.isRh === true;
      const userPerfil = isRhUser ? 'rh' : (matchedUser.Tpo_Perfil || matchedUser.perfil || 'colaborador').toLowerCase();

      if (userPerfil !== currentRole && currentRole !== 'gestor') {
        setCurrentRole(userPerfil === 'rh' || userPerfil === 'gestor' ? 'gestor' : 'colaborador');
      }

      // 3. Validação segura da senha com hash bcrypt:
      const matriculaNorm = matchedUser.Cod_Matricula ? matchedUser.Cod_Matricula.trim().toLowerCase() : '';
      const matriculaDigits = matriculaNorm.replace(/^pnt-|^gst-|^col-|^mat-/i, '');
      const isPasswordEqualToMatricula = Boolean(
        matriculaNorm && (
          passNorm.toLowerCase() === matriculaNorm ||
          (matriculaDigits.length >= 3 && passNorm.toLowerCase() === matriculaDigits)
        )
      );
      const isBcrypt = Boolean(
        matchedUser.Des_Senha_Hash && (
          matchedUser.Des_Senha_Hash.startsWith('$2a$') ||
          matchedUser.Des_Senha_Hash.startsWith('$2b$') ||
          matchedUser.Des_Senha_Hash.startsWith('$2y$')
        )
      );

      // Verifica se o usuário já alterou sua senha provisória (hash no banco não é mais o da matrícula ou já possui registro de troca)
      let hashStillMatchesMatricula = false;
      if (isBcrypt && matriculaNorm) {
        try {
          hashStillMatchesMatricula =
            bcrypt.compareSync(matchedUser.Cod_Matricula.trim(), matchedUser.Des_Senha_Hash) ||
            bcrypt.compareSync(matchedUser.Cod_Matricula.trim().toUpperCase(), matchedUser.Des_Senha_Hash);
        } catch {
          hashStillMatchesMatricula = false;
        }
      }
      const alreadyChangedPassword = !hashStillMatchesMatricula || hasUserChangedPasswordLocal(matchedUser);

      // REGRA ESTRITA: Quando a pessoa muda a senha, não é mais possível logar utilizando a matrícula
      if (alreadyChangedPassword && isPasswordEqualToMatricula) {
        showFeedback('E-mail, matrícula ou senha inválidos.', 'error');
        setIsLoading(false);
        passwordInputRef.current?.focus();
        return;
      }

      let senhaValida = false;
      if (isBcrypt) {
        try {
          senhaValida = bcrypt.compareSync(passNorm, matchedUser.Des_Senha_Hash);
          // Caso o colaborador digite a matrícula provisória em minúsculas apenas no 1º acesso (quando ainda não trocou a senha)
          if (!senhaValida && !alreadyChangedPassword && matriculaNorm && passNorm.toLowerCase() === matriculaNorm) {
            senhaValida = bcrypt.compareSync(passNorm.toUpperCase(), matchedUser.Des_Senha_Hash);
          }
        } catch {
          senhaValida = false;
        }
      } else {
        // Suporte retrocompatível apenas se a senha no banco ainda estiver em texto plano ou vazia no 1º acesso
        const storedPlain = matchedUser.Des_Senha_Hash ? String(matchedUser.Des_Senha_Hash).trim() : '';
        senhaValida =
          (Boolean(storedPlain) && storedPlain !== 'google_oauth_authenticated' && storedPlain === passNorm && !(alreadyChangedPassword && isPasswordEqualToMatricula)) ||
          (!storedPlain && !alreadyChangedPassword && Boolean(matriculaNorm) && matriculaNorm === passNorm.toLowerCase());

        // Se a senha estiver correta mas não estava hasheada, atualiza automaticamente no banco com bcrypt
        if (senhaValida && matchedUser.Idf_Colaborador) {
          try {
            const autoHash = bcrypt.hashSync(passNorm, 10);
            supabase
              .from('TAB_Colaborador')
              .update({ Des_Senha_Hash: autoHash })
              .eq('Idf_Colaborador', matchedUser.Idf_Colaborador)
              .then(() => {});
          } catch {}
        }
      }

      if (!senhaValida) {
        showFeedback('E-mail, matrícula ou senha inválidos.', 'error');
        setIsLoading(false);
        passwordInputRef.current?.focus();
        return;
      }

      // 4. Sucesso!
      setIsSuccess(true);
      showFeedback(`Bem-vindo(a), ${matchedUser.Nme_Colaborador}! Redirecionando...`, 'success');

      // Se houver sessão remanescente do Google OAuth de outra conta no Supabase, desloga para não conflitar no F5
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        if (sessionData?.session && sessionData.session.user?.email?.toLowerCase() !== matchedUser.Eml_Corporativo?.toLowerCase()) {
          await supabase.auth.signOut();
        }
      } catch {}

      const employeeObj = mapBneToEmployee(matchedUser);
      if (isRhUser) {
        employeeObj.isRh = true;
        employeeObj.roleType = 'rh';
        employeeObj.isMasterManager = true;
      }

      // Obtém JWT assinado do backend (best-effort, timeout de 3s) para autenticar ações administrativas como envio de e-mails
      try {
        const backendBase = (import.meta.env.VITE_BACKEND_URL || import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');
        const authEndpoints = [
          ...(backendBase ? [`${backendBase}/api/auth/login`] : []),
          '/api/auth/login',
          ...(import.meta.env.DEV ? ['http://localhost:5000/api/auth/login'] : []),
        ];
        if (employeeObj.email && typeof fetch !== 'undefined') {
          for (const authEndpoint of authEndpoints) {
            try {
              const controller = new AbortController();
              const timer = setTimeout(() => controller.abort(), 3000);
              const res = await fetch(authEndpoint, {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: employeeObj.email, senha: passNorm }),
                signal: controller.signal,
              });
              clearTimeout(timer);
              if (res.ok) {
                const json = await res.json().catch(() => null);
                if (json?.token) {
                  safeStorage.setItem('pontual_auth_token', json.token);
                  break;
                }
              }
            } catch {
              // ignora e tenta próximo endpoint sem bloquear o login
            }
          }
        }
      } catch {}

      const systemRole: 'manager' | 'employee' = (userPerfil === 'rh' || userPerfil === 'gestor' || userPerfil === 'manager') ? 'manager' : 'employee';
      const { Des_Senha_Hash: _omittedHash, ...safeMatchedUser } = matchedUser;

      safeStorage.setItem('pontual_role', systemRole);
      safeStorage.setItem('pontual_active_user', JSON.stringify({
        ...safeMatchedUser,
        id: employeeObj.id,
        name: employeeObj.name,
        role: employeeObj.role,
        department: employeeObj.department,
        avatar: employeeObj.avatar,
        email: employeeObj.email,
        registrationId: employeeObj.registrationId,
        companyId: employeeObj.companyId,
        isRh: isRhUser,
        roleType: isRhUser ? 'rh' : (matchedUser.Tpo_Perfil || 'gestor'),
        Flg_Gestor_Master: isRhUser,
        contractType: employeeObj.contractType,
        contractStartDate: employeeObj.contractStartDate,
        contractEndDate: employeeObj.contractEndDate,
        pjMonthlyHoursQuota: employeeObj.monthlyHoursQuota,
        hourlyRate: employeeObj.hourlyRate
      }));

      setTimeout(() => {
        onLoginSuccess(employeeObj, systemRole);
      }, 600);
    } catch (err) {
      if (import.meta.env.DEV) {
        console.error('Erro ao autenticar:', err);
      } else {
        console.error('Erro ao autenticar.');
      }
      showFeedback('Ocorreu um erro ao processar o login. Tente novamente.', 'error');
      setIsLoading(false);
    }
  };

  // Cadastro de Empresa & Administrador de RH no Supabase
  const handleRegisterGestor = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();

    const cleanEmpresa = regEmpresaNome.trim();
    const cleanNome = regNome.trim();
    const cleanEmail = regEmail.trim().toLowerCase();
    const cleanCnpj = regCnpj.trim();

    if (!cleanNome || cleanNome.length < 3) {
      showFeedback('Por favor, informe o nome do responsável de RH.', 'error');
      return;
    }

    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      showFeedback('Por favor, informe um e-mail corporativo válido.', 'error');
      return;
    }

    if (regSenha.length < 6) {
      showFeedback('A senha deve possuir pelo menos 6 caracteres.', 'error');
      return;
    }

    const weakPasswords = ['123456', '1234567', '12345678', '123456789', '000000', '111111', 'abcdef', 'senha123', 'admin123', 'password'];
    if (weakPasswords.includes(regSenha.trim().toLowerCase())) {
      showFeedback('Por segurança, não utilize senhas sequenciais ou padrão (como 123456). Crie uma senha mais segura.', 'error');
      return;
    }

    if (regSenha !== regConfirmarSenha) {
      showFeedback('As senhas não coincidem. Digite a mesma senha em ambos os campos.', 'error');
      return;
    }

    // 0. Verifica se o e-mail já existe localmente ou no Supabase antes de prosseguir
    try {
      const registeredUsers = JSON.parse(safeStorage.getItem('pontual_registered_users') || '[]');
      const userExistsLocal = registeredUsers.some((u: any) => {
        const uEmail = (u.Eml_Corporativo || u.email || '').toLowerCase().trim();
        const uSec = (u.Eml_Secundario || '').toLowerCase().trim();
        return uEmail === cleanEmail || uSec === cleanEmail;
      });
      if (userExistsLocal) {
        showFeedback('Este e-mail corporativo já está cadastrado no sistema. Não é possível se cadastrar novamente. Faça login para acessar sua conta.', 'error');
        return;
      }
    } catch {}

    setIsRegLoading(true);

    try {
      const existsInDb = await checkEmailExists(cleanEmail);
      if (existsInDb) {
        showFeedback('Este e-mail corporativo já está cadastrado no sistema. Não é possível se cadastrar novamente. Faça login para acessar sua conta.', 'error');
        setIsRegLoading(false);
        return;
      }
    } catch {}

    try {
      let createdEmployee: Employee | null = null;
      let registeredViaServer = false;
      const matricula = `GST-${Math.floor(1000 + Math.random() * 9000)}`;

      // 0. Fluxo Server-First: criação da empresa/gestor + cookie HttpOnly no backend
      if (typeof fetch !== 'undefined') {
        const backendBase = (import.meta.env.VITE_BACKEND_URL || import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');
        const registerEndpoints = [
          ...(backendBase ? [`${backendBase}/api/auth/registro-gestor`] : []),
          '/api/auth/registro-gestor',
          ...(import.meta.env.DEV ? ['http://localhost:5000/api/auth/registro-gestor'] : []),
        ];

        for (const registerEndpoint of registerEndpoints) {
          try {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 5000);
            const res = await fetch(registerEndpoint, {
              method: 'POST',
              credentials: 'include',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                nome: cleanNome,
                email: cleanEmail,
                senha: regSenha,
                cnpj: cleanCnpj,
                companyName: cleanEmpresa || undefined,
                cargo: regCargo.trim() || 'Gerente de RH & Administração Geral',
                departamento: 'Recursos Humanos & Gestão Geral',
                isRh: true,
              }),
              signal: controller.signal,
            });
            clearTimeout(timer);

            if (res.status === 409 || res.status === 400 || res.status === 429) {
              const errJson = await res.json().catch(() => null);
              showFeedback(
                errJson?.error || 'Não foi possível concluir o cadastro com os dados informados.',
                'error'
              );
              setIsRegLoading(false);
              return;
            }

            if (res.ok) {
              const json = await res.json().catch(() => null);
              if (json?.gestor) {
                const g = json.gestor;
                createdEmployee = {
                  id: g.id,
                  name: g.nome || cleanNome,
                  role: g.cargo || regCargo.trim() || 'Gerente de RH & Administração Geral',
                  department: g.departamento || 'Recursos Humanos & Gestão Geral',
                  avatar: g.avatar || 'https://images.unsplash.com/photo-1573497019940-1c28c88b4f3e?w=150&auto=format&fit=crop&q=80',
                  email: g.email || cleanEmail,
                  phone: '(11) 98765-4321',
                  standardHoursPerWeek: Number(g.horasSemanais) || 44,
                  registrationId: g.matricula || matricula,
                  companyId: g.companyId || '',
                  companyCnpj: g.companyCnpj || cleanCnpj || undefined,
                  isRh: true,
                  isMasterManager: true,
                  roleType: 'rh',
                };
                if (json?.token) {
                  safeStorage.setItem('pontual_auth_token', json.token);
                }
                registeredViaServer = true;
                break;
              }
            }
          } catch {
            // Endpoint indisponível; tenta próximo endpoint ou contingência
          }
        }
      }

      // 1. Contingência: Salva na TAB_Empresa e TAB_Colaborador do Supabase caso backend não responda
      if (!createdEmployee) {
        try {
          createdEmployee = await createGestorSupabase({
            name: cleanNome,
            email: cleanEmail,
            password: regSenha,
            cnpj: cleanCnpj,
            companyName: cleanEmpresa || undefined,
            role: regCargo.trim() || 'Gerente de RH & Administração Geral',
            department: 'Recursos Humanos & Gestão Geral',
            isRh: true
          });
        } catch (dbErr: any) {
          console.warn('Supabase offline ou retorno com aviso, operando com contingência local:', dbErr?.message);

          if (dbErr?.message && dbErr.message.includes('DUPLICATE_CNPJ')) {
            showFeedback('Este CNPJ já possui uma organização cadastrada no sistema. Solicite o acesso diretamente ao gestor administrador da empresa.', 'error');
            setIsRegLoading(false);
            return;
          }

          if (
            dbErr?.message &&
            (dbErr.message.includes('unique') ||
              dbErr.message.includes('23505') ||
              dbErr.message.includes('already exists') ||
              dbErr.message.includes('DUPLICATE_EMAIL') ||
              dbErr.message.includes('já está cadastrado'))
          ) {
            showFeedback('Este e-mail corporativo já está cadastrado no sistema. Não é possível se cadastrar novamente. Faça login para acessar sua conta.', 'error');
            setIsRegLoading(false);
            return;
          }

          createdEmployee = {
            id: `mgr-${Date.now()}`,
            name: cleanNome,
            role: regCargo.trim() || 'Gerente de RH & Administração Geral',
            department: 'Recursos Humanos & Gestão Geral',
            avatar: 'https://images.unsplash.com/photo-1573497019940-1c28c88b4f3e?w=150&auto=format&fit=crop&q=80',
            email: cleanEmail,
            phone: '(11) 98765-4321',
            standardHoursPerWeek: 44,
            registrationId: matricula,
            companyId: cleanCnpj ? `emp-${cleanCnpj}` : `emp-${Date.now()}`,
            companyCnpj: cleanCnpj || undefined,
            isRh: true,
            isMasterManager: true,
            roleType: 'rh'
          };
        }
      }

      if (!createdEmployee.companyId) {
        createdEmployee.companyId = cleanCnpj ? `emp-${cleanCnpj}` : `emp-${Date.now()}`;
      }
      if (!createdEmployee.companyCnpj && cleanCnpj) {
        createdEmployee.companyCnpj = cleanCnpj;
      }

      // 2. Registra apenas dados seguros na sessão (só grava hash local em contingência offline)
      try {
        const userRecord: Record<string, any> = {
          Idf_Colaborador: createdEmployee.id,
          Nme_Colaborador: createdEmployee.name,
          Eml_Corporativo: createdEmployee.email,
          Cod_Matricula: createdEmployee.registrationId || matricula,
          Tpo_Perfil: 'rh',
          Tpo_Cargo: createdEmployee.role,
          Des_Departamento: createdEmployee.department,
          Des_Avatar_Url: createdEmployee.avatar,
          Idf_Empresa: createdEmployee.companyId || `emp-${cleanCnpj}`,
          Num_CNPJ: createdEmployee.companyCnpj || cleanCnpj,
          Flg_Gestor_Master: true,
          isRh: true,
          roleType: 'rh',
          Flg_Ativo: true,
        };

        if (!registeredViaServer) {
          const registeredUsers = JSON.parse(safeStorage.getItem('pontual_registered_users') || '[]');
          const offlineRecord = {
            ...userRecord,
            Des_Senha_Hash: bcrypt.hashSync(regSenha, 10),
          };
          const filtered = registeredUsers.filter((u: any) => u.Eml_Corporativo?.toLowerCase() !== cleanEmail);
          filtered.push(offlineRecord);
          safeStorage.setItem('pontual_registered_users', JSON.stringify(filtered));
        }

        safeStorage.setItem('pontual_role', 'manager');
        safeStorage.setItem('pontual_active_user', JSON.stringify(userRecord));
        resetWorkplacesToDefaultForActiveCompany();
      } catch (storageErr) {
        console.warn('Erro ao salvar no storage local:', storageErr);
      }

      // 3. Sucesso!
      setRegSuccess(true);
      showFeedback(`Empresa e Conta de RH registradas no Supabase! Bem-vindo(a), ${cleanNome}!`, 'success');

      setTimeout(() => {
        onLoginSuccess(createdEmployee, 'manager');
      }, 750);
    } catch (err) {
      if (import.meta.env.DEV) {
        console.error('Erro ao cadastrar empresa/RH:', err);
      } else {
        console.error('Erro ao cadastrar empresa/RH.');
      }
      showFeedback('Ocorreu um erro ao realizar o cadastro. Tente novamente.', 'error');
      setIsRegLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    try {
      setIsLoading(true);
      showFeedback('Conectando ao Google Workspace...', 'warning');

      const isFileProtocol = typeof window !== 'undefined' && (window.location.protocol === 'file:' || !window.location.origin || window.location.origin === 'null');

      // Em file://, o Google OAuth não suporta redirecionamento web; não há login automático por segurança.
      if (isFileProtocol) {
        showFeedback(
          'O login com Google Workspace exige acesso via servidor web (HTTPS ou localhost). Acesse pela URL oficial da aplicação ou utilize e-mail corporativo e senha.',
          'error'
        );
        setIsLoading(false);
        return;
      }

      const redirectUrl = typeof window !== 'undefined'
        ? `${window.location.origin}${window.location.pathname}`
        : 'http://localhost:3000';

      // Marca o início explícito do fluxo OAuth para evitar que retornos sejam bloqueados após F5/redirect
      safeStorage.setItem('pontual_oauth_in_progress', 'true');

      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: redirectUrl,
          queryParams: {
            access_type: 'offline',
            prompt: 'select_account',
          },
        },
      });

      if (error) {
        safeStorage.removeItem('pontual_oauth_in_progress');
        throw error;
      }

      if (data?.url) {
        window.location.href = data.url;
        return;
      }
    } catch (err: any) {
      console.warn('Erro na autenticação Google:', err?.message);
      showFeedback(
        'Falha ao conectar via Google Workspace. Tente novamente ou acesse informando seu e-mail corporativo e senha.',
        'warning'
      );
      setIsLoading(false);
    }
  };

  if (viewMode === 'reset-password') {
    return (
      <PasswordResetPage
        matriculaInicial={loginInput}
        onBackToLogin={() => {
          if (typeof window !== 'undefined' && window.history?.replaceState) {
            window.history.replaceState({}, document.title, window.location.pathname);
          }
          setViewMode('login');
        }}
        onSuccess={() => {
          if (typeof window !== 'undefined' && window.history?.replaceState) {
            window.history.replaceState({}, document.title, window.location.pathname);
          }
          setViewMode('login');
          showFeedback('Senha redefinida com sucesso! Faça login com sua nova senha.', 'success');
        }}
      />
    );
  }

  return (
    <main className={`pontual-login-page page ${theme === 'light' ? 'theme-light' : 'theme-dark'}`}>
      <section className="signup-container">
        {/* =================================================
             LADO ESQUERDO
        ================================================== */}
        <div className="left-panel">
          {/* Logo */}
          <div className="logo2 cursor-pointer" onClick={() => { if (viewMode === 'login' && onBackToLanding) { onBackToLanding(); } else { setViewMode('login'); } }} title="Ir para o início">
            <img src={logoPontualTransparente} alt="Pontual Logo" width="160px" />
            <img src={pontualBranco} alt="" />
          </div>

          {/* Conteúdo */}
          <div className="hero-content">
            <div className="badge">
              {viewMode === 'register' ? 'Cadastro Corporativo' : 'Junte-se a nós'}
            </div>

            <h1 id="heroTitle">
              {viewMode === 'register' ? (
                <>
                  Cadastre sua
                  <br />
                  <span>empresa & RH</span>
                </>
              ) : currentRole === 'gestor' ? (
                <>
                  Painel de
                  <br />
                  <span>gestão & RH</span>
                </>
              ) : (
                <>
                  Acesse sua
                  <br />
                  <span>jornada</span>
                </>
              )}
            </h1>

            <p className="hero-description" id="heroDesc">
              {viewMode === 'register'
                ? 'Siga estes passos simples para cadastrar sua empresa e configurar a conta de RH.'
                : currentRole === 'gestor'
                ? 'Informe seus dados para acessar o painel de RH e gestão.'
                : 'Siga estes passos simples para acessar sua conta.'}
            </p>

            {/* ETAPAS */}
            <div className="steps">
              {/* Etapa 1 */}
              <div
                className={`step ${
                  viewMode === 'register'
                    ? 'active ' + (isRegStep1Complete ? 'completed' : '')
                    : (step1ActiveLogin ? 'active ' : '') + (step1CompletedLogin ? 'completed' : '')
                }`}
                id="step1"
                onClick={() => {
                  if (viewMode === 'register') {
                    regNomeInputRef.current?.focus();
                  } else {
                    emailInputRef.current?.focus();
                  }
                }}
                style={{ cursor: 'pointer' }}
              >
                <div className="step-number" id="stepNum1">
                  {viewMode === 'register'
                    ? (isRegStep1Complete ? '✓' : '1')
                    : (step1CompletedLogin ? '✓' : '1')}
                </div>
                <div className="step-text" id="stepText1">
                  {viewMode === 'register' ? (
                    <>
                      Dados da
                      <br />
                      empresa & RH
                    </>
                  ) : (
                    <>
                      Informe seu
                      <br />
                      email ou ID
                    </>
                  )}
                </div>
              </div>

              {/* Etapa 2 */}
              <div
                className={`step ${
                  viewMode === 'register'
                    ? ((regSenha.length > 0 || isRegStep1Complete) ? 'active ' : '') + (isRegStep2Complete ? 'completed' : '')
                    : (step2ActiveLogin ? 'active ' : '') + (step2CompletedLogin ? 'completed' : '')
                }`}
                id="step2"
                onClick={() => {
                  if (viewMode === 'register') {
                    document.getElementById('regSenha')?.focus();
                  } else {
                    passwordInputRef.current?.focus();
                  }
                }}
                style={{ cursor: 'pointer' }}
              >
                <div className="step-number" id="stepNum2">
                  {viewMode === 'register'
                    ? (isRegStep2Complete ? '✓' : '2')
                    : (step2CompletedLogin ? '✓' : '2')}
                </div>
                <div className="step-text" id="stepText2">
                  {viewMode === 'register' ? (
                    <>
                      Configure sua
                      <br />
                      senha
                    </>
                  ) : (
                    <>
                      Digite sua
                      <br />
                      senha
                    </>
                  )}
                </div>
              </div>

              {/* Etapa 3 */}
              <div
                className={`step ${
                  viewMode === 'register'
                    ? ((isRegStep1Complete && isRegStep2Complete) ? 'active ' : '') + (isRegStep3Complete ? 'completed' : '')
                    : (step3ActiveLogin ? 'active ' : '') + (step3CompletedLogin ? 'completed' : '')
                }`}
                id="step3"
                onClick={() => {
                  if (viewMode === 'register') {
                    document.getElementById('btnSubmitRegister')?.focus();
                  } else {
                    continueBtnRef.current?.focus();
                  }
                }}
                style={{ cursor: 'pointer' }}
              >
                <div className="step-number" id="stepNum3">
                  {viewMode === 'register'
                    ? (isRegStep3Complete ? '✓' : '3')
                    : (step3CompletedLogin ? '★' : '3')}
                </div>
                <div className="step-text" id="stepText3">
                  {viewMode === 'register' ? (
                    <>
                      Confirme seu
                      <br />
                      cadastro
                    </>
                  ) : currentRole === 'gestor' ? (
                    <>
                      Acesse o painel
                      <br />
                      Pontual
                    </>
                  ) : (
                    <>
                      Aproveite sua experiência
                      <br />
                      Pontual
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* =================================================
             LADO DIREITO
        ================================================== */}
        <div className="right-panel">
          {/* SELETOR DE TEMA */}
          <div className="theme-switcher" id="themeSwitcher" aria-label="Escolha o tema">
            <button
              type="button"
              className={`theme-option theme-option--dark ${theme === 'dark' ? 'is-active' : ''}`}
              onClick={() => setTheme('dark')}
              aria-label="Tema escuro"
              aria-pressed={theme === 'dark'}
              title="Tema escuro"
            >
              <svg
                className="theme-option__icon"
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>
              </svg>
            </button>

            <button
              type="button"
              className={`theme-option theme-option--light ${theme === 'light' ? 'is-active' : ''}`}
              onClick={() => setTheme('light')}
              aria-label="Tema claro"
              aria-pressed={theme === 'light'}
              title="Tema claro"
            >
              <svg
                className="theme-option__icon"
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="4"></circle>
                <path d="M12 2v2"></path>
                <path d="M12 20v2"></path>
                <path d="m4.93 4.93 1.41 1.41"></path>
                <path d="m17.66 17.66 1.41 1.41"></path>
                <path d="M2 12h2"></path>
                <path d="M20 12h2"></path>
                <path d="m6.34 17.66-1.41 1.41"></path>
                <path d="m19.07 4.93-1.41 1.41"></path>
              </svg>
            </button>
          </div>

          <div className="form-container">
            {/* Logo */}
            <img
              className={`icon-login ${isDark ? 'icon-login--dark' : 'icon-login--light'}`}
              src={isDark ? logoPontualTransparente : logoPontualClaro}
              alt="Pontual Logo"
              onClick={() => setViewMode('login')}
              title="Ir para o início"
              style={{ cursor: 'pointer' }}
            />

            {/* MENSAGEM DE FEEDBACK FLUTUANTE */}
            {feedback && (
              <div
                id="loginFeedback"
                className="login-feedback"
                style={{
                  display: 'block',
                  position: 'fixed',
                  top: '24px',
                  left: '50%',
                  transform: 'translateX(-50%)',
                  zIndex: 9999,
                  padding: '12px 24px',
                  borderRadius: '12px',
                  fontSize: '13px',
                  fontWeight: 600,
                  boxShadow: '0 12px 30px rgba(0,0,0,0.6)',
                  pointerEvents: 'none',
                  transition: 'all .25s ease',
                  background:
                    feedback.type === 'error'
                      ? 'rgba(220, 38, 38, 0.95)'
                      : feedback.type === 'warning'
                      ? 'rgba(217, 119, 6, 0.95)'
                      : 'rgba(16, 185, 129, 0.95)',
                  border:
                    feedback.type === 'error'
                      ? '1px solid rgba(239, 68, 68, 0.8)'
                      : feedback.type === 'warning'
                      ? '1px solid rgba(245, 158, 11, 0.8)'
                      : '1px solid rgba(16, 185, 129, 0.8)',
                  color: '#ffffff',
                }}
              >
                {feedback.message}
              </div>
            )}

            {/* =================================================
                 FORMULÁRIO DE LOGIN
            ================================================== */}
            {viewMode === 'login' ? (
              <>
                {/* SELETOR DE PERFIL (COLABORADOR / GESTOR) */}
                <div className="role-selector" role="tablist" aria-label="Selecione o perfil de acesso">
                  <button
                    type="button"
                    className={`role-btn ${currentRole === 'colaborador' ? 'active' : ''}`}
                    id="btnRoleColaborador"
                    role="tab"
                    aria-selected={currentRole === 'colaborador'}
                    onClick={() => handleRoleChange('colaborador')}
                  >
                    <svg
                      className="role-icon"
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                      <circle cx="12" cy="7" r="4"></circle>
                    </svg>
                    <span>Colaborador</span>
                  </button>

                  <button
                    type="button"
                    className={`role-btn ${currentRole === 'gestor' ? 'active' : ''}`}
                    id="btnRoleGestor"
                    role="tab"
                    aria-selected={currentRole === 'gestor'}
                    onClick={() => handleRoleChange('gestor')}
                  >
                    <svg
                      className="role-icon"
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"></path>
                      <circle cx="9" cy="7" r="4"></circle>
                      <path d="M22 21v-2a4 4 0 0 0-3-3.87"></path>
                      <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
                    </svg>
                    <span>Gestor / RH</span>
                  </button>
                </div>

                <h2 id="formTitle">
                  {currentRole === 'gestor' ? 'Entrar como RH / Gestor' : 'Entrar como Colaborador'}
                </h2>
                <p className="form-subtitle" id="formSubtitle">
                  {currentRole === 'gestor'
                    ? 'Acesse o painel de controle, RH e gestão de pontos.'
                    : 'Acesse com seu email corporativo (ou ID) e senha.'}
                </p>

                <form onSubmit={handleLogin}>
                  {/* EMAIL OU ID */}
                  <div className="input-group">
                    <label htmlFor="email">Email ou ID do Colaborador</label>
                    <div className="input-wrapper">
                      <input
                        type="text"
                        id="email"
                        ref={emailInputRef}
                        placeholder="Digite seu email ou ID (ex: PNT-8478)"
                        value={loginInput}
                        onChange={(e) => {
                          setLoginInput(e.target.value);
                          clearFeedback();
                        }}
                        required
                      />
                    </div>
                  </div>

                  {/* SENHA */}
                  <div className="input-group">
                    <label htmlFor="password">Senha</label>
                    <div className="password-wrapper">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        id="password"
                        ref={passwordInputRef}
                        placeholder="••••••••••••••••"
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          clearFeedback();
                        }}
                        onFocus={() => setIsPasswordFocused(true)}
                        onBlur={() => setIsPasswordFocused(false)}
                        required
                      />
                      <button
                        type="button"
                        className="eye"
                        id="togglePassword"
                        onClick={() => setShowPassword(!showPassword)}
                        aria-label="Mostrar ou ocultar senha"
                      >
                        {showPassword ? (
                          <svg
                            id="eyeIcon"
                            width="18"
                            height="18"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8 a18.45 18.45 0 0 1 5.06-5.94 M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8 a18.5 18.5 0 0 1-2.16 3.19 m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path>
                            <line x1="1" y1="1" x2="23" y2="23"></line>
                          </svg>
                        ) : (
                          <svg
                            id="eyeIcon"
                            width="18"
                            height="18"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                            <circle cx="12" cy="12" r="3"></circle>
                          </svg>
                        )}
                      </button>
                    </div>
                    <div className="flex justify-end mt-1.5 mb-2">
                      <button
                        type="button"
                        onClick={() => setViewMode('reset-password')}
                        className="text-xs text-[#f89847] hover:underline bg-transparent border-0 p-0 cursor-pointer"
                      >
                        Esqueceu ou deseja redefinir sua senha?
                      </button>
                    </div>
                  </div>

                  {/* BOTÃO ENTRAR */}
                  <button
                    type="submit"
                    className="continue-button"
                    id="continueButton"
                    ref={continueBtnRef}
                    disabled={isLoading}
                    style={
                      isSuccess
                        ? {
                            background: 'linear-gradient(90deg, #10b981, #059669)',
                          }
                        : undefined
                    }
                  >
                    <span id="continueButtonText">
                      {isLoading
                        ? 'Autenticando...'
                        : isSuccess
                        ? '✓ Acesso autorizado!'
                        : 'Entrar'}
                    </span>
                  </button>
                </form>

                {/* CRIAR CONTA (EMPRESA / RH) */}
                {currentRole === 'gestor' && (
                  <p className="login-text" id="signupPrompt">
                    <span id="signupPromptText">Sua empresa ainda não está cadastrada? </span>
                    <a
                      href="#cadastrar-empresa-rh"
                      id="toggleSignMode"
                      onClick={(e) => {
                        e.preventDefault();
                        handleOpenRegister();
                      }}
                      style={{ fontWeight: 600, textDecoration: 'underline', cursor: 'pointer' }}
                    >
                      Cadastrar Empresa & RH
                    </a>
                  </p>
                )}

                {/* DIVISOR OU */}
                <div className="divider">
                  <span></span>
                  <p>Ou</p>
                  <span></span>
                </div>

                {/* BOTÃO GOOGLE */}
                <button
                  type="button"
                  className="google-button"
                  id="googleButton"
                  onClick={handleGoogleLogin}
                >
                  <span className="google-icon">G</span>
                  <span id="googleButtonText">Entrar com Google</span>
                </button>
              </>
            ) : (
              /* =================================================
                 FORMULÁRIO DE CADASTRO DA EMPRESA E RH
              ================================================== */
              <div className="signup-flow-container">
                <h2>Cadastre sua Empresa & RH</h2>
                <p className="form-subtitle">Preencha os dados da sua empresa e crie sua conta de RH para começar.</p>

                <form onSubmit={handleRegisterGestor} noValidate>
                  {/* GRID EMPRESA E CNPJ */}
                  <div className="signup-grid-2">
                    <div className="input-group">
                      <label htmlFor="regEmpresa">Nome da Empresa / Razão Social*</label>
                      <div className="input-wrapper">
                        <input
                          type="text"
                          id="regEmpresa"
                          ref={regNomeInputRef}
                          placeholder="Ex: Minha Empresa S.A."
                          value={regEmpresaNome}
                          onChange={(e) => {
                            setRegEmpresaNome(e.target.value);
                            clearFeedback();
                          }}
                          required
                        />
                      </div>
                    </div>

                    <div className="input-group">
                      <label htmlFor="regCnpj">CNPJ da Empresa*</label>
                      <div className="input-wrapper">
                        <input
                          type="text"
                          id="regCnpj"
                          placeholder="00.000.000/0001-00"
                          value={regCnpj}
                          maxLength={18}
                          onChange={(e) => {
                            setRegCnpj(formatCnpj(e.target.value));
                            clearFeedback();
                          }}
                          required
                        />
                      </div>
                    </div>
                  </div>

                  {/* GRID RESPONSÁVEL E EMAIL */}
                  <div className="signup-grid-2">
                    <div className="input-group">
                      <label htmlFor="regNome">Nome do Responsável de RH*</label>
                      <div className="input-wrapper">
                        <input
                          type="text"
                          id="regNome"
                          placeholder="Ex: Ana Souza"
                          value={regNome}
                          onChange={(e) => {
                            setRegNome(e.target.value);
                            clearFeedback();
                          }}
                          required
                        />
                      </div>
                    </div>

                    <div className="input-group">
                      <label htmlFor="regEmail">Email corporativo do RH*</label>
                      <div className="input-wrapper">
                        <input
                          type="email"
                          id="regEmail"
                          placeholder="rh@empresa.com.br"
                          value={regEmail}
                          onChange={(e) => {
                            setRegEmail(e.target.value);
                            clearFeedback();
                          }}
                          required
                        />
                      </div>
                    </div>
                  </div>

                  {/* CARGO */}
                  <div className="input-group mb-3">
                    <label htmlFor="regCargo">Cargo / Função</label>
                    <div className="input-wrapper">
                      <input
                        type="text"
                        id="regCargo"
                        placeholder="Ex: Gerente de RH & Gestão Geral"
                        value={regCargo}
                        onChange={(e) => {
                          setRegCargo(e.target.value);
                          clearFeedback();
                        }}
                      />
                    </div>
                  </div>

                  {/* SENHA */}
                  <div className="input-group">
                    <label htmlFor="regSenha">Senha* (mínimo 6 caracteres)</label>
                    <div className="password-wrapper">
                      <input
                        type={showRegSenha ? 'text' : 'password'}
                        id="regSenha"
                        placeholder="Crie uma senha segura"
                        value={regSenha}
                        onChange={(e) => {
                          setRegSenha(e.target.value);
                          clearFeedback();
                        }}
                        required
                      />
                      <button
                        type="button"
                        className="eye"
                        onClick={() => setShowRegSenha(!showRegSenha)}
                        aria-label="Mostrar ou ocultar senha"
                      >
                        {showRegSenha ? (
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8 a18.45 18.45 0 0 1 5.06-5.94 M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8 a18.5 18.5 0 0 1-2.16 3.19 m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path>
                            <line x1="1" y1="1" x2="23" y2="23"></line>
                          </svg>
                        ) : (
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                            <circle cx="12" cy="12" r="3"></circle>
                          </svg>
                        )}
                      </button>
                    </div>

                    {/* Barra de força da senha */}
                    {regSenha && (
                      <div className="password-strength" id="passwordStrength">
                        <div className="strength-track">
                          <div className={`strength-bar ${regStrength.status}`}></div>
                        </div>
                        <div className="strength-info">
                          <span className={`strength-label ${regStrength.status}`}>
                            {regStrength.label}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* CONFIRMAR SENHA */}
                  <div className="input-group">
                    <label htmlFor="regConfirmarSenha">Confirmar senha*</label>
                    <div className="password-wrapper">
                      <input
                        type={showRegConfirmarSenha ? 'text' : 'password'}
                        id="regConfirmarSenha"
                        placeholder="Repita sua senha"
                        value={regConfirmarSenha}
                        onChange={(e) => {
                          setRegConfirmarSenha(e.target.value);
                          clearFeedback();
                        }}
                        required
                      />
                      <button
                        type="button"
                        className="eye"
                        onClick={() => setShowRegConfirmarSenha(!showRegConfirmarSenha)}
                        aria-label="Mostrar ou ocultar senha"
                      >
                        {showRegConfirmarSenha ? (
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8 a18.45 18.45 0 0 1 5.06-5.94 M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8 a18.5 18.5 0 0 1-2.16 3.19 m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path>
                            <line x1="1" y1="1" x2="23" y2="23"></line>
                          </svg>
                        ) : (
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                            <circle cx="12" cy="12" r="3"></circle>
                          </svg>
                        )}
                      </button>
                    </div>
                  </div>

                  {/* BOTÃO CADASTRAR GESTOR */}
                  <button
                    type="submit"
                    className="continue-button"
                    id="btnSubmitRegister"
                    disabled={isRegLoading}
                    style={
                      regSuccess
                        ? {
                            background: 'linear-gradient(90deg, #10b981, #059669)',
                          }
                        : undefined
                    }
                  >
                    <span>
                      {isRegLoading
                        ? 'Criando conta corporativa...'
                        : regSuccess
                        ? '✓ Conta criada com sucesso!'
                        : 'Criar conta de RH & Empresa'}
                    </span>
                  </button>
                </form>

                {/* VOLTAR AO LOGIN */}
                <p className="login-text" style={{ marginTop: '16px' }}>
                  <span>Já possui uma conta? </span>
                  <a
                    href="#voltar-login"
                    onClick={(e) => {
                      e.preventDefault();
                      handleBackToLogin();
                    }}
                    style={{ fontWeight: 600, textDecoration: 'underline', cursor: 'pointer' }}
                  >
                    Entrar
                  </a>
                </p>
              </div>
            )}
          </div>
        </div>
      </section>
    </main>
  );
};
