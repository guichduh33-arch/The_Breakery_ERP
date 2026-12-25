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

export function backendEvidence(component) {
  let target;
  return {
    name: 'breakery-backend-evidence',
    apply: 'build',
    enforce: 'post',
    configResolved(config) { target = config.env.VITE_SUPABASE_URL; },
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
        checkModule(this.getModuleInfo(moduleId).ast);
        checkClient(this.parse(entry.code), target);
        const scripts = new Map(chunks.map(chunk => [chunk.fileName, chunk.code]));
        html.source += backendStamp(component, target, html.source, scripts);
      },
    },
  };
}
