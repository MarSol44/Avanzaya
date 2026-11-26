// Pruebas de la separación de entornos (DEV / PROD): la guardia que usa la app
// y la compilación (build.sh + scripts/preparar-entorno.js) con cada
// combinación de variables. No usan red ni Supabase: claves de prueba sin firma.
const fs = require('fs'), path = require('path'), os = require('os'), cp = require('child_process');
const raiz = process.argv[2] || path.join(__dirname, '..');
const G = require(path.join(raiz, 'js/infraestructura/entorno-guardia.js'));
let fallos = 0;
function ok(c, t) { console.log((c ? 'ok   ' : 'FALLO') + ' ' + t); if (!c) fallos++; }

const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (ref, role) => 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.' + b64({ iss: 'supabase', ref, role }) + '.firmaDePrueba';
const DEV = G.PROYECTOS.dev, PROD = G.PROYECTOS.prod, VIEJO = G.LEGADO[0];
const claveDev = jwt(DEV, 'anon'), claveProd = jwt(PROD, 'anon');
const cfgDev = { nombre: 'dev', supabaseUrl: G.urlDe(DEV), supabaseClave: claveDev, vapidPublica: '',
  origenes: ['http://localhost:8765', 'https://avanzaya-desa.marisolduran-eng.workers.dev'],
  sufijosPreview: ['-avanzaya-desa.marisolduran-eng.workers.dev'] };
const cfgProd = { nombre: 'prod', supabaseUrl: G.urlDe(PROD), supabaseClave: claveProd, vapidPublica: '',
  origenes: G.ORIGENES_PROD.slice(), sufijosPreview: [] };

// ── guardia
ok(G.comprobar(cfgDev, 'http://localhost:8765').ok, 'DEV funciona en local');
ok(G.comprobar(cfgDev, 'https://feature-x-avanzaya-desa.marisolduran-eng.workers.dev').ok, 'DEV funciona en un preview');
ok(!G.comprobar(cfgDev, G.ORIGENES_PROD[0]).ok, 'DEV NO funciona en la dirección de producción');
ok(!G.comprobar(cfgDev, 'https://evil.com').ok, 'DEV no funciona en una dirección ajena');
ok(!G.comprobar(cfgDev, 'https://a.b-avanzaya-desa.marisolduran-eng.workers.dev').ok, 'un subdominio falso no pasa por preview');
ok(G.comprobar(cfgProd, G.ORIGENES_PROD[0]).ok, 'PROD funciona en la dirección de producción');
ok(!G.comprobar(cfgProd, 'http://localhost:8765').ok, 'PROD NO funciona en local');
ok(!G.comprobar(cfgProd, 'https://avanzaya-desa.marisolduran-eng.workers.dev').ok, 'PROD NO funciona en la dirección de DEV');
ok(G.validarConfig(Object.assign({}, cfgDev, { supabaseUrl: G.urlDe(PROD) })).length > 0, 'DEV con la dirección de PROD se rechaza');
ok(G.validarConfig(Object.assign({}, cfgProd, { supabaseUrl: G.urlDe(DEV) })).length > 0, 'PROD con la dirección de DEV se rechaza');
ok(G.validarConfig(Object.assign({}, cfgDev, { supabaseUrl: G.urlDe(VIEJO) })).length > 0, 'la dirección del proyecto antiguo se rechaza');
ok(G.validarConfig(Object.assign({}, cfgProd, { supabaseClave: claveDev })).length > 0, 'PROD con la clave de DEV se rechaza');
ok(G.validarConfig(Object.assign({}, cfgDev, { supabaseClave: jwt(DEV, 'service_role') })).length > 0, 'una clave service_role se rechaza');
ok(G.validarConfig(Object.assign({}, cfgDev, { supabaseClave: 'sb_secret_abcdefghijklmnop' })).length > 0, 'una clave sb_secret_ se rechaza');
ok(G.validarConfig(Object.assign({}, cfgDev, { supabaseClave: '' })).length > 0, 'sin clave se rechaza');
ok(G.validarConfig(Object.assign({}, cfgDev, { supabaseClave: 'sb_publishable_abcdefghijklmnop' })).length === 0, 'una clave sb_publishable_ se acepta');
ok(G.validarConfig(Object.assign({}, cfgDev, { origenes: G.ORIGENES_PROD.slice() })).length > 0, 'DEV no puede permitir la dirección de PROD');
ok(G.validarConfig(Object.assign({}, cfgProd, { sufijosPreview: ['-x.dev'] })).length > 0, 'PROD no admite previews');
ok(!G.comprobar(null, 'http://localhost:8765').ok, 'sin configuración no hay nube');

// ── la app real (nube-supabase.js): solo conecta si la guardia lo permite
function abrirApp(cfg, origen) {
  let creados = [];
  const Bus = { on() {}, emit() {} };
  const Nube = { state: { accountEmail: () => '', snapshot: () => ({}), rawLocal: () => '', apply() {} }, provide() {} };
  const c = { Nube, Bus, BdvIdentidad: { esInterno: () => false }, console: { warn() {}, log() {}, error() {} }, Promise, Date,
    setTimeout, clearTimeout, setInterval: () => 0,
    location: { hash: '', origin: origen, pathname: '/', search: '' }, history: { replaceState() {} },
    localStorage: { getItem: () => null, setItem() {} }, sessionStorage: { setItem() {} },
    document: { addEventListener() {}, getElementById: () => null, visibilityState: 'hidden' }, navigator: {}, Intl,
    EntornoGuardia: G, BDV_ENTORNO: cfg };
  c.window = c;
  c.supabase = { createClient: (url, clave) => { creados.push(url); return {
    auth: { onAuthStateChange() { return { data: { subscription: {} } }; }, getSession: () => Promise.resolve({ data: { session: null } }) } }; } };
  require('vm').createContext(c);
  try { require('vm').runInContext(fs.readFileSync(path.join(raiz, 'js/infraestructura/nube-supabase.js'), 'utf8'), c); } catch (e) { }
  return creados;
}
ok(JSON.stringify(abrirApp(cfgDev, 'http://localhost:8765')) === JSON.stringify([G.urlDe(DEV)]), 'app: DEV en local conecta con el proyecto de DEV');
ok(abrirApp(cfgDev, G.ORIGENES_PROD[0]).length === 0, 'app: DEV abierta en la dirección de PROD no conecta con nada');
ok(abrirApp(cfgProd, 'http://localhost:8765').length === 0, 'app: PROD abierta en local no conecta con nada');
ok(abrirApp(Object.assign({}, cfgDev, { supabaseUrl: G.urlDe(PROD) }), 'http://localhost:8765').length === 0, 'app: DEV con dirección de PROD no conecta con nada');
ok(abrirApp(undefined, 'http://localhost:8765').length === 0, 'app: sin configuración no conecta con nada');

// ── la configuración de DEV del repositorio
const ctx = { window: {} }; require('vm').createContext(ctx);
require('vm').runInContext(fs.readFileSync(path.join(raiz, 'js/infraestructura/entorno.js'), 'utf8'), ctx);
const repo = ctx.window.BDV_ENTORNO;
ok(repo && repo.nombre === 'dev' && repo.supabaseUrl === G.urlDe(DEV), 'entorno.js del repositorio es DEV y apunta al proyecto de DEV');

// ── la compilación, en una copia temporal del proyecto
function copia(claveDevRepo) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'bdv-'));
  for (const f of ['build.sh', 'index.html', 'app.css', 'sw.js', 'manifest.webmanifest', 'robots.txt', 'sitemap.xml', '_headers'])
    fs.copyFileSync(path.join(raiz, f), path.join(d, f));
  for (const dir of ['js', 'icons', 'vendor', 'scripts']) fs.cpSync(path.join(raiz, dir), path.join(d, dir), { recursive: true });
  const e = path.join(d, 'js/infraestructura/entorno.js');
  fs.writeFileSync(e, fs.readFileSync(e, 'utf8').replace(/supabaseClave: '[^']*'/, "supabaseClave: '" + claveDevRepo + "'"));
  return d;
}
const limpio = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(PROD_|BDV_ENTORNO|WORKERS_CI)/.test(k)));
function compilar(vars, claveDevRepo = claveDev) {
  const d = copia(claveDevRepo);
  const r = cp.spawnSync('bash', ['build.sh'], { cwd: d, env: Object.assign({}, limpio, vars), encoding: 'utf8' });
  return { ok: r.status === 0, salida: (r.stdout || '') + (r.stderr || ''), dist: path.join(d, 'dist'), d };
}
const leerDist = (r, f) => fs.readFileSync(path.join(r.dist, f), 'utf8');
const varsProd = { PROD_SUPABASE_URL: G.urlDe(PROD), PROD_SUPABASE_ANON_KEY: claveProd };
function todoDist(r) {
  const out = []; (function rec(d) { for (const e of fs.readdirSync(d, { withFileTypes: true }))
    e.isDirectory() ? rec(path.join(d, e.name)) : e.name !== 'entorno-guardia.js' && out.push(fs.readFileSync(path.join(d, e.name), 'latin1')); })(r.dist);
  return out.join('\n');
}

let r = compilar({});
ok(r.ok, 'compilación local sin variables → DEV');
if (r.ok) {
  const t = todoDist(r);
  ok(JSON.parse(leerDist(r, 'entorno.json')).entorno === 'dev', 'entorno.json dice dev');
  ok(t.includes(DEV) && !t.includes(PROD) && !t.includes(VIEJO), 'DEV: dist/ solo contiene el proyecto de DEV (salvo la guardia)');
  ok(fs.existsSync(path.join(r.dist, 'js/presentacion/aviso-entorno.js')) && leerDist(r, 'index.html').includes('aviso-entorno.js'), 'DEV: el aviso de entorno está');
  ok(/connect-src 'self' https:\/\/lrfuxmewghuhycerplte\.supabase\.co/.test(leerDist(r, 'index.html')), 'DEV: la CSP apunta a DEV');
  ok(/Disallow: \//.test(leerDist(r, 'robots.txt')), 'DEV: los buscadores no la indexan');
}
r = compilar({ WORKERS_CI_BRANCH: 'feature/x' });
ok(r.ok && JSON.parse(leerDist(r, 'entorno.json')).entorno === 'dev', 'Cloudflare, rama que no es main → DEV');

r = compilar(Object.assign({ BDV_ENTORNO: 'prod' }, varsProd));
ok(r.ok, 'PROD con variables correctas compila');
if (r.ok) {
  const t = todoDist(r);
  ok(t.includes(PROD) && !t.includes(DEV) && !t.includes(VIEJO), 'PROD: dist/ solo contiene el proyecto de PROD (salvo la guardia)');
  ok(!fs.existsSync(path.join(r.dist, 'js/presentacion/aviso-entorno.js')), 'PROD: el archivo del aviso de DEV no se publica');
  ok(!/aviso-entorno|Entorno de desarrollo|\[DEV\]/i.test(t), 'PROD: ningún rastro del aviso de DEV en dist/');
  ok(!t.includes(claveDev), 'PROD: la clave de DEV no está en dist/');
  ok(/connect-src 'self' https:\/\/ivzjxyqsljnilffojwqn\.supabase\.co/.test(leerDist(r, 'index.html')), 'PROD: la CSP apunta a PROD');
  // ejecutar el aviso tal cual quedó publicado: no pinta nada (no existe)
  const c = { window: {}, document: null }; require('vm').createContext(c);
  require('vm').runInContext(leerDist(r, 'js/infraestructura/entorno.js'), c);
  ok(c.window.BDV_ENTORNO.nombre === 'prod' && G.comprobar(c.window.BDV_ENTORNO, G.ORIGENES_PROD[0]).ok, 'PROD: la configuración publicada pasa la guardia');
}
r = compilar(Object.assign({ WORKERS_CI_BRANCH: 'main' }, varsProd));
ok(r.ok && JSON.parse(leerDist(r, 'entorno.json')).entorno === 'prod', 'Cloudflare, rama main → PROD');

const debeFallar = (vars, t, clave) => { const x = compilar(vars, clave); ok(!x.ok && /DETENIDA/.test(x.salida), t); };
debeFallar({ WORKERS_CI_BRANCH: 'main' }, 'rama main sin variables de PROD → falla');
debeFallar({ BDV_ENTORNO: 'prod' }, 'PROD sin variables → falla');
debeFallar({ BDV_ENTORNO: 'prod', PROD_SUPABASE_URL: G.urlDe(DEV), PROD_SUPABASE_ANON_KEY: claveDev }, 'PROD con la dirección y clave de DEV → falla');
debeFallar({ BDV_ENTORNO: 'prod', PROD_SUPABASE_URL: G.urlDe(PROD), PROD_SUPABASE_ANON_KEY: jwt(PROD, 'service_role') }, 'PROD con clave service_role → falla');
debeFallar({ BDV_ENTORNO: 'prod', PROD_SUPABASE_URL: G.urlDe(PROD), PROD_SUPABASE_ANON_KEY: 'sb_secret_abcdefghijklmnopqrstuv' }, 'PROD con clave sb_secret_ → falla');
debeFallar(Object.assign({ WORKERS_CI_BRANCH: 'feature/x', BDV_ENTORNO: 'prod' }, varsProd), 'pedir PROD desde una rama que no es main → falla');
debeFallar({ WORKERS_CI_BRANCH: 'main', BDV_ENTORNO: 'dev' }, 'pedir DEV desde main → falla');
debeFallar(Object.assign({}, varsProd), 'compilar DEV con variables de PROD presentes → falla');
debeFallar({}, 'DEV con una clave privada en entorno.js → falla', jwt(DEV, 'service_role'));
debeFallar({}, 'DEV con la clave de PROD en entorno.js → falla', claveProd);
debeFallar({}, 'DEV sin clave en entorno.js → falla', '__CLAVE_PUBLICA_DEV__');

process.exit(fallos ? 1 : 0);
