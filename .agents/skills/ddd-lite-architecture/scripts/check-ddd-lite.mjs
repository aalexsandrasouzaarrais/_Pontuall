#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const STRICT = process.argv.includes('--strict');
const ROOT = process.cwd();

const FRONTEND_ALLOWED_MODULE_DIRS = new Set([
  'domain',
  'application',
  'services',
  'components',
  'hooks',
  'types',
  'utils',
  'assets',
  '__tests__',
]);

const BACKEND_ALLOWED_MODULE_DIRS = new Set([
  'domain',
  'application',
  'services',
  'repositories',
  'routes',
  'types',
  'utils',
  '__tests__',
]);

const FRONTEND_SRC_ALLOWED_ENTRIES = new Set([
  'App.tsx',
  'main.tsx',
  'index.css',
  'vite-env.d.ts',
  'modules',
  'shared',
  'types',
  'components',
  'lib',
  'data',
  'assets',
]);

// Dívida técnica legada já catalogada em references/bounded-contexts.md
const LEGACY_SHARED_IMPORTS_MODULE_ALLOWLIST = new Set([
  'frontend/src/shared/components/ProfileEditModal.tsx',
]);

const LEGACY_COMPONENT_SUPABASE_ALLOWLIST = new Set([
  'frontend/src/modules/attendance/components/EmployeeMainView.tsx',
  'frontend/src/modules/auth/components/LoginView.tsx',
  'frontend/src/modules/chat/components/ChatModal.tsx',
  'frontend/src/modules/shifts/components/ManagerMatrixGrid.tsx',
]);

const errors = [];
const warnings = [];
const passes = [];

function toPosix(p) {
  return p.split(path.sep).join('/');
}

function relPath(absPath) {
  return toPosix(path.relative(ROOT, absPath));
}

function exists(absPath) {
  return fs.existsSync(absPath);
}

function listDirEntries(absDir) {
  if (!exists(absDir)) return [];
  return fs.readdirSync(absDir, { withFileTypes: true });
}

function walkFiles(absDir, extensions) {
  const out = [];
  if (!exists(absDir)) return out;
  for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
    const full = path.join(absDir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full, extensions));
    } else if (!extensions || extensions.some((ext) => entry.name.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

function extractImports(content) {
  const specifiers = [];
  const fromRe = /(?:^|\n)\s*(?:import|export)\b[\s\S]*?\bfrom\s*['"]([^'"]+)['"]/g;
  const sideEffectRe = /(?:^|\n)\s*import\s+['"]([^'"]+)['"]/g;
  const dynamicRe = /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;

  let m;
  while ((m = fromRe.exec(content)) !== null) specifiers.push(m[1]);
  while ((m = sideEffectRe.exec(content)) !== null) specifiers.push(m[1]);
  while ((m = dynamicRe.exec(content)) !== null) specifiers.push(m[1]);
  return specifiers;
}

function checkAllowedModuleSubdirs(baseRel, allowedSet, label) {
  const baseAbs = path.join(ROOT, baseRel);
  const modules = listDirEntries(baseAbs).filter((e) => e.isDirectory());
  let invalidCount = 0;

  for (const mod of modules) {
    const modAbs = path.join(baseAbs, mod.name);
    for (const sub of listDirEntries(modAbs)) {
      if (sub.isDirectory() && !allowedSet.has(sub.name)) {
        errors.push(
          `[CAMADAS ${label}] Diretório não permitido "${toPosix(path.join(baseRel, mod.name, sub.name))}". Permitidos: ${Array.from(allowedSet).join(', ')}`
        );
        invalidCount++;
      }
    }
  }

  if (invalidCount === 0) {
    passes.push(`Pastas de camada DDD-Lite válidas em ${baseRel} (${modules.length} módulos).`);
  }
}

function checkFrontendRootHygiene() {
  const srcAbs = path.join(ROOT, 'frontend/src');
  const entries = listDirEntries(srcAbs);
  let bad = 0;
  for (const entry of entries) {
    if (!FRONTEND_SRC_ALLOWED_ENTRIES.has(entry.name)) {
      errors.push(
        `[RAIZ] Entrada não esperada em "frontend/src/${entry.name}". Código de negócio deve ficar em modules/ ou shared/.`
      );
      bad++;
    }
  }
  if (bad === 0) {
    passes.push('Raiz frontend/src/ limpa (somente entrypoints, assets, types, shared/ e modules/).');
  }
}

function checkDomainIsolation() {
  const domainFiles = [
    ...walkFiles(path.join(ROOT, 'frontend/src/modules'), ['.ts', '.tsx', '.js', '.mjs']),
    ...walkFiles(path.join(ROOT, 'backend/src/modules'), ['.ts', '.tsx', '.js', '.mjs']),
  ].filter((abs) => {
    const rel = relPath(abs);
    if (/\.(test|spec)\.[tj]sx?$/.test(rel)) return false;
    return /\/domain\//.test(rel);
  });

  const forbiddenSpecifiers = [/^react$/, /^react-dom$/, /^express$/, /supabase/i, /\/components(\/|$)/, /\/routes(\/|$)/];
  let violations = 0;

  for (const fileAbs of domainFiles) {
    const rel = relPath(fileAbs);
    const content = fs.readFileSync(fileAbs, 'utf8');
    const imports = extractImports(content);
    for (const spec of imports) {
      if (forbiddenSpecifiers.some((re) => re.test(spec))) {
        errors.push(`[DOMÍNIO PURO] "${rel}" importa dependência proibida "${spec}".`);
        violations++;
      }
    }
    if (/\b(window|document|localStorage|sessionStorage)\./.test(content)) {
      errors.push(`[DOMÍNIO PURO] "${rel}" acessa APIs de navegador (window/document/storage).`);
      violations++;
    }
  }

  if (violations === 0) {
    passes.push(`Isolamento da camada domain/ verificado (${domainFiles.length} arquivos puros analisados).`);
  }
}

function checkServicesIsolation() {
  const serviceFiles = walkFiles(path.join(ROOT, 'frontend/src/modules'), ['.ts', '.tsx']).filter((abs) => {
    const rel = relPath(abs);
    return /\/services\//.test(rel) && !/\.(test|spec)\.[tj]sx?$/.test(rel);
  });

  let violations = 0;
  for (const fileAbs of serviceFiles) {
    const rel = relPath(fileAbs);
    const imports = extractImports(fs.readFileSync(fileAbs, 'utf8'));
    for (const spec of imports) {
      if (/(^|\/)components(\/|$)/.test(spec)) {
        errors.push(`[SERVIÇO] "${rel}" não pode importar camada UI ("${spec}").`);
        violations++;
      }
    }
  }

  if (violations === 0) {
    passes.push(`Isolamento de services/ -> sem imports de components/ (${serviceFiles.length} serviços).`);
  }
}

function checkSharedPurity() {
  const sharedFiles = [
    ...walkFiles(path.join(ROOT, 'frontend/src/shared'), ['.ts', '.tsx', '.js', '.mjs']),
    ...walkFiles(path.join(ROOT, 'backend/src/shared'), ['.ts', '.tsx', '.js', '.mjs']),
  ].filter((abs) => !/\.(test|spec)\.[tj]sx?$/.test(relPath(abs)));

  let newViolations = 0;
  for (const fileAbs of sharedFiles) {
    const rel = relPath(fileAbs);
    const imports = extractImports(fs.readFileSync(fileAbs, 'utf8'));
    for (const spec of imports) {
      if (/^@\/modules\//.test(spec) || /(^|\/)\.\.\/modules(\/|$)/.test(spec) || /(^|\/)\.\.\/\.\.\/modules(\/|$)/.test(spec)) {
        if (LEGACY_SHARED_IMPORTS_MODULE_ALLOWLIST.has(rel)) {
          warnings.push(`[LEGADO shared->modules] "${rel}" importa "${spec}" (refatorar ao editar).`);
        } else {
          errors.push(`[SHARED KERNEL] "${rel}" importa de modules/ ("${spec}").`);
          newViolations++;
        }
      }
    }
  }

  if (newViolations === 0) {
    passes.push(`Shared Kernel sem novas dependências de modules/ (${sharedFiles.length} arquivos).`);
  }
}

function checkComponentsNoDirectSupabase() {
  const componentFiles = walkFiles(path.join(ROOT, 'frontend/src/modules'), ['.ts', '.tsx']).filter((abs) => {
    const rel = relPath(abs);
    return /\/components\//.test(rel) && !/\.(test|spec)\.[tj]sx?$/.test(rel);
  });

  let newViolations = 0;
  for (const fileAbs of componentFiles) {
    const rel = relPath(fileAbs);
    const imports = extractImports(fs.readFileSync(fileAbs, 'utf8'));
    for (const spec of imports) {
      if (/shared\/services\/supabase|@supabase\/supabase-js/.test(spec)) {
        if (LEGACY_COMPONENT_SUPABASE_ALLOWLIST.has(rel)) {
          warnings.push(`[LEGADO UI->Supabase] "${rel}" importa "${spec}" diretamente (migrar para services/).`);
        } else {
          errors.push(`[UI FINA] Novo/outro componente "${rel}" importa Supabase diretamente ("${spec}"). Mova para services/.`);
          newViolations++;
        }
      }
    }
  }

  if (newViolations === 0) {
    passes.push(`Componentes React livres de novos imports diretos do Supabase (${componentFiles.length} arquivos).`);
  }
}

function checkBackendRoutesMounted() {
  const serverAbs = path.join(ROOT, 'backend/src/server.ts');
  if (!exists(serverAbs)) {
    errors.push('[BACKEND] Arquivo "backend/src/server.ts" não encontrado.');
    return;
  }
  const serverContent = fs.readFileSync(serverAbs, 'utf8');
  const routeFiles = walkFiles(path.join(ROOT, 'backend/src/modules'), ['.ts']).filter((abs) =>
    /Routes\.ts$/.test(abs)
  );

  let unmounted = 0;
  for (const fileAbs of routeFiles) {
    const relFromServer = relPath(fileAbs).replace(/^backend\/src\//, '').replace(/\.ts$/, '');
    const baseName = path.basename(relFromServer);
    if (!serverContent.includes(relFromServer) && !serverContent.includes(baseName)) {
      errors.push(`[BACKEND] Módulo de rotas "${relPath(fileAbs)}" não está montado em "backend/src/server.ts".`);
      unmounted++;
    }
  }

  if (unmounted === 0) {
    passes.push(`Todas as rotas DDD-Lite do backend (${routeFiles.length}) estão registradas em backend/src/server.ts.`);
  }
}

function main() {
  console.log(`\n=== Validador Arquitetural DDD-Lite — Pontuall ${STRICT ? '(MODO STRICT)' : ''} ===\n`);

  checkAllowedModuleSubdirs('frontend/src/modules', FRONTEND_ALLOWED_MODULE_DIRS, 'Frontend');
  checkAllowedModuleSubdirs('backend/src/modules', BACKEND_ALLOWED_MODULE_DIRS, 'Backend');
  checkFrontendRootHygiene();
  checkDomainIsolation();
  checkServicesIsolation();
  checkSharedPurity();
  checkComponentsNoDirectSupabase();
  checkBackendRoutesMounted();

  for (const msg of passes) console.log(`[PASS] ${msg}`);
  for (const msg of warnings) console.warn(`[WARN] ${msg}`);
  for (const msg of errors) console.error(`[FAIL] ${msg}`);

  console.log(
    `\nResumo: ${passes.length} ok | ${warnings.length} avisos legados | ${errors.length} erros\n`
  );

  if (errors.length > 0 || (STRICT && warnings.length > 0)) {
    process.exit(1);
  }
  process.exit(0);
}

main();
