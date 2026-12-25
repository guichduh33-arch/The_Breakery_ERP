import { backendStamp, SELF_HOSTED_PRODUCTION_URL, VALIDATION_URL } from './verify-shop.mjs';

const property = (obj, name) => obj?.properties?.find(p => !p.computed && p.key?.name === name)?.value;

// Vite 6 émet la configuration, parseAppEnv(config) puis le client au niveau
// module. Vérifier les liaisons dans l'AST final, même après renommage.
// Tout changement de forme du compilateur exige de requalifier ce contrat.
export function checkClient(program, expected) {
  const constants = new Map();
  let clients = 0;
  for (const statement of program.body) {
    if (statement.kind !== 'const') continue;
    for (const { id, init } of statement.declarations) {
      if (id.type !== 'Identifier' || !init) continue;
      constants.set(id.name, init);
      if (init.type !== 'CallExpression') continue;
      const [options] = init.arguments;
      const key = property(options, 'anonKey');
      if (!key || !property(options, 'url')) continue;
      const url = property(options, 'url');
      const env = constants.get(url.object?.name);
      const raw = env?.type === 'CallExpression' && constants.get(env.arguments[0]?.name);
      const target = property(raw, 'VITE_SUPABASE_URL');
      if (options.properties.length !== 2 || url.computed || key.computed ||
          url.property?.name !== 'VITE_SUPABASE_URL' || key.property?.name !== 'VITE_SUPABASE_ANON_KEY' ||
          key.object?.name !== url.object?.name || env?.arguments?.length !== 1 ||
          target?.type !== 'Literal' || target.value !== expected ||
          raw.properties.some(p => p.type !== 'Property' || p.computed) ||
          raw.properties.filter(p => p.key.name === 'VITE_SUPABASE_URL').length !== 1)
        throw new Error('Unverified Supabase client target');
      clients++;
    }
  }
  if (clients !== 1) throw new Error('Expected one eager Supabase client');
}

// Avant minification, rattacher l'appel au bon export et aux imports réels.
// La vérification du code émis ci-dessus contrôle ensuite la valeur injectée.
function checkModule(program) {
  const imports = new Map();
  const variables = new Map();
  for (const node of program.body) {
    if (node.type === 'ImportDeclaration') {
      for (const spec of node.specifiers) if (spec.imported?.name === spec.local.name)
        imports.set(spec.local.name, node.source.value);
    }
    const declaration = node.type === 'ExportNamedDeclaration' ? node.declaration : node;
    if (declaration?.kind === 'const') for (const item of declaration.declarations)
      variables.set(item.id.name, item.init);
  }
  const client = variables.get('supabase');
  const options = client?.arguments?.[0];
  const url = property(options, 'url');
  const key = property(options, 'anonKey');
  if (imports.get('getSupabaseClient') !== '@breakery/supabase' ||
      imports.get('parseAppEnv') !== '@breakery/utils' ||
      variables.get('env')?.callee?.name !== 'parseAppEnv' ||
      client?.callee?.name !== 'getSupabaseClient' || client.arguments.length !== 1 ||
      options?.properties?.length !== 2 || url?.object?.name !== 'env' ||
      url.property?.name !== 'VITE_SUPABASE_URL' || key?.object?.name !== 'env' ||
      key.property?.name !== 'VITE_SUPABASE_ANON_KEY')
    throw new Error('Unverified Supabase module bindings');
}

// Une seule référence à l'import de l'initialiseur dans l'entrée officielle.
// Le kiosque peut uniquement relire le singleton sans le configurer.
function checkReferences(program, binding, expectedArgs) {
  let calls = 0;
  function visit(node, parent) {
    if (!node || typeof node !== 'object' || node.type === 'ImportDeclaration') return;
    if (node.type === 'Identifier' && node.name === binding) {
      if (parent.type !== 'CallExpression' || parent.callee !== node || parent.arguments.length !== expectedArgs)
        throw new Error('Unexpected Supabase initializer reference');
      calls++;
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(child => visit(child, node));
      else if (value?.type) visit(value, node);
    }
  }
  visit(program);
  if (calls !== 1) throw new Error('Unexpected Supabase initializer count');
}

export function backendEvidence(component) {
  const appModule = '/apps/' + component + '/src/lib/supabase.ts';
  const boundary = '/packages/supabase/src/client.ts';
  let target;
  return {
    name: 'breakery-backend-evidence',
    apply: 'build',
    enforce: 'post',
    configResolved(config) {
      target = config.env.VITE_SUPABASE_URL;
      if (!target) return;
      const client = config.environments.client;
      client.define = { ...client.define, 'import.meta.breakeryClientTarget': JSON.stringify(target) };
    },
    moduleParsed({ id, ast }) {
      if (![SELF_HOSTED_PRODUCTION_URL, VALIDATION_URL].includes(target)) return;
      const path = id.replaceAll('\\', '/');
      if (!ast || path.includes('/node_modules/')) return;
      for (const declaration of ast.body) {
        if (declaration.type !== 'ImportDeclaration') continue;
        const source = declaration.source.value;
        if (source === '@supabase/supabase-js') {
          const [factory] = declaration.specifiers;
          if (!path.endsWith(boundary) || declaration.specifiers.length !== 1 || factory.imported?.name !== 'createClient')
            throw new Error('Supabase SDK outside client boundary');
          checkReferences(ast, factory.local.name, 3);
        }
        for (const spec of declaration.specifiers) {
          if (source === '@breakery/supabase' && spec.type === 'ImportNamespaceSpecifier')
            throw new Error('Ambiguous Supabase initializer');
          if (spec.imported?.name !== 'getSupabaseClient') continue;
          if (path.endsWith(appModule)) checkReferences(ast, spec.local.name, 1);
          else if (path.endsWith('/packages/supabase/src/auth/kioskAuth.ts')) checkReferences(ast, spec.local.name, 0);
          else throw new Error('Unexpected Supabase initializer import');
        }
      }
    },
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        if (![SELF_HOSTED_PRODUCTION_URL, VALIDATION_URL].includes(target)) return;
        const html = bundle['index.html'];
        const chunks = Object.values(bundle).filter(item => item.type === 'chunk');
        const entries = chunks.filter(chunk => chunk.isEntry);
        const [entry] = entries;
        const moduleId = entry && Object.keys(entry.modules).find(id =>
          id.replaceAll('\\', '/').endsWith('/apps/' + component + '/src/lib/supabase.ts'));
        if (!html || entries.length !== 1 || !moduleId || !entry.modules[moduleId].renderedLength ||
            !html.source.includes(`<script type="module" crossorigin src="/${entry.fileName}"></script>`))
          throw new Error('Missing entry client module');
        const shared = Object.keys(entry.modules).find(id => id.replaceAll('\\', '/').endsWith(boundary));
        const pin = shared && this.getModuleInfo(shared).ast.body
          .filter(node => node.kind === 'const').flatMap(node => node.declarations)
          .find(item => item.id.name === 'compiledBackend')?.init;
        if (!shared || !entry.modules[shared].renderedLength || pin?.type !== 'Literal' || pin.value !== target ||
            !entry.code.includes('Supabase client target mismatch'))
          throw new Error('Missing compiled Supabase client target guard');
        checkModule(this.getModuleInfo(moduleId).ast);
        checkClient(this.parse(entry.code), target);
        const scripts = new Map(chunks.map(chunk => [chunk.fileName, chunk.code]));
        html.source += backendStamp(component, target, html.source, scripts);
      },
    },
  };
}
