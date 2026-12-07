#!/usr/bin/env node
/* Brújula de Vida — prepara dist/ para UN entorno y comprueba que no se
   mezclan DEV y PROD. Lo llama build.sh después de copiar los archivos.
   Si algo no cuadra, sale con código 1 y Cloudflare no publica nada.

   Qué entorno se compila:
     · BDV_ENTORNO=dev|prod, si está definida (local o Cloudflare).
     · Si no, en Cloudflare (WORKERS_CI_BRANCH): rama «main» → prod;
       cualquier otra → dev.
     · Fuera de Cloudflare y sin BDV_ENTORNO → dev.

   PROD necesita estas variables de compilación (Cloudflare → Worker de
   producción → Settings → Build → Variables and secrets):
     PROD_SUPABASE_URL      https://<ref de PROD>.supabase.co
     PROD_SUPABASE_ANON_KEY clave pública (anon o sb_publishable_…)
     PROD_VAPID_PUBLIC_KEY  opcional: sin ella, push desactivado
     PROD_ORIGENES          opcional: direcciones separadas por comas
   Solo datos públicos. Una clave privada hace fallar la compilación. */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const G = require('../js/infraestructura/entorno-guardia.js');

const raiz = path.join(__dirname, '..');
const dist = path.join(raiz, 'dist');
const env = process.env;
const errores = [];
const fallar = m => errores.push(m);
const salir = () => {
  if (!errores.length) return;
  console.error('\n✘ Compilación DETENIDA — no se publica nada:');
  errores.forEach(e => console.error('  · ' + e));
  process.exit(1);
};

// ── 1. qué entorno
const rama = env.WORKERS_CI_BRANCH || '';
const pedido = (env.BDV_ENTORNO || '').trim().toLowerCase();
if (pedido && pedido !== 'dev' && pedido !== 'prod') fallar('BDV_ENTORNO debe ser «dev» o «prod», no «' + pedido + '»');
const porRama = rama ? (rama === 'main' ? 'prod' : 'dev') : '';
const entorno = pedido || porRama || 'dev';
if (rama && pedido && pedido !== porRama)
  fallar('la rama «' + rama + '» compila ' + porRama.toUpperCase() + ', pero BDV_ENTORNO pide ' + pedido.toUpperCase());
const hayProd = ['PROD_SUPABASE_URL', 'PROD_SUPABASE_ANON_KEY', 'PROD_VAPID_PUBLIC_KEY', 'PROD_ORIGENES'].filter(k => env[k]);
if (entorno === 'dev' && hayProd.length)
  fallar('compilando DEV con variables de PROD definidas (' + hayProd.join(', ') + '): este no es el Worker de DEV');
salir();

// ── 2. la configuración
const archivoCfg = path.join(dist, 'js/infraestructura/entorno.js');
let cfg;
if (entorno === 'dev') {
  const ctx = { window: {} }; vm.createContext(ctx);
  try { vm.runInContext(fs.readFileSync(archivoCfg, 'utf8'), ctx); cfg = ctx.window.BDV_ENTORNO; }
  catch (e) { fallar('no se pudo leer entorno.js: ' + e.message); }
} else {
  ['PROD_SUPABASE_URL', 'PROD_SUPABASE_ANON_KEY'].forEach(k => { if (!env[k]) fallar('falta la variable ' + k); });
  cfg = {
    nombre: 'prod',
    supabaseUrl: (env.PROD_SUPABASE_URL || '').trim().replace(/\/+$/, ''),
    supabaseClave: (env.PROD_SUPABASE_ANON_KEY || '').trim(),
    vapidPublica: (env.PROD_VAPID_PUBLIC_KEY || '').trim(),
    origenes: (env.PROD_ORIGENES || G.ORIGENES_PROD.join(',')).split(',').map(s => s.trim().replace(/\/+$/, '')).filter(Boolean),
    sufijosPreview: []
  };
}
salir();
G.validarConfig(cfg).forEach(fallar);
salir();

const objetivo = cfg.supabaseUrl.replace('https://', '').replace('.supabase.co', '');
const otros = [G.PROYECTOS.dev, G.PROYECTOS.prod].concat(G.LEGADO).filter(r => r !== objetivo);

// ── 3. escribir lo propio de cada entorno en dist/
const leer = f => fs.readFileSync(path.join(dist, f), 'utf8');
const escribir = (f, s) => fs.writeFileSync(path.join(dist, f), s);
const reRef = /https:\/\/[a-z0-9]{20}\.supabase\.co/g;
['index.html', '_headers'].forEach(f => escribir(f, leer(f).replace(reRef, cfg.supabaseUrl)));

if (entorno === 'prod') {
  escribir('js/infraestructura/entorno.js',
    '/* Generado por scripts/preparar-entorno.js — entorno: PRODUCCIÓN. Solo datos públicos. */\n' +
    'window.BDV_ENTORNO = Object.freeze(' + JSON.stringify(Object.assign({}, cfg, {
      origenes: cfg.origenes, sufijosPreview: [] }), null, 2) + ');\n');
  fs.rmSync(path.join(dist, 'js/presentacion/aviso-entorno.js'), { force: true });
  escribir('index.html', leer('index.html').replace(/^.*aviso-entorno\.js.*\r?\n/m, ''));
  escribir('sw.js', leer('sw.js').replace(/^.*aviso-entorno\.js.*\r?\n/m, ''));
} else {
  // DEV: que los buscadores no la indexen
  escribir('robots.txt', 'User-agent: *\nDisallow: /\n');
  escribir('_headers', leer('_headers').replace(/^(\/\*\s*)$/m, '$1\n  X-Robots-Tag: noindex, nofollow'));
}

// ── 4. revisar TODO dist/
function archivos(d) {
  return fs.readdirSync(d, { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? archivos(path.join(d, e.name)) : [path.join(d, e.name)]);
}
for (const f of archivos(dist)) {
  const rel = path.relative(dist, f).replace(/\\/g, '/');
  if (/\.(png|jpe?g|webp|ico|woff2?)$/i.test(rel)) continue;
  const s = fs.readFileSync(f, 'utf8');
  // la guardia lista los proyectos de todos los entornos a propósito (para
  // reconocer una mezcla); cualquier otro archivo solo puede nombrar el suyo
  if (rel !== 'js/infraestructura/entorno-guardia.js')
    for (const r of otros) if (s.includes(r)) fallar(rel + ' contiene el proyecto de otro entorno (' + r + ')');
  if (/sb_secret_[A-Za-z0-9_-]{16,}/.test(s)) fallar(rel + ' contiene una clave sb_secret_');
  if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(s)) fallar(rel + ' contiene una clave privada');
  for (const jwt of s.match(/eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+/g) || []) {
    const t = G.tipoClave(jwt);
    if (t.tipo !== 'anon') fallar(rel + ' contiene un JWT que no es la clave pública (rol ' + (t.rol || t.tipo) + ')');
  }
  if (entorno === 'prod' && /aviso-entorno|Entorno de desarrollo/i.test(s)) fallar(rel + ' contiene el aviso de DEV');
}
salir();

// ── 5. huella de lo publicado, para comprobarlo desde fuera
escribir('entorno.json', JSON.stringify({
  entorno, proyecto: objetivo, rama: rama || null,
  commit: env.WORKERS_CI_COMMIT_SHA || null, compilado: new Date().toISOString()
}, null, 2) + '\n');
console.log('✔ entorno ' + entorno.toUpperCase() + ' → ' + cfg.supabaseUrl + (rama ? ' (rama ' + rama + ')' : ''));
