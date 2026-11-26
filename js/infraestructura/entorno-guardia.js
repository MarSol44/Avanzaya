/* ==========================================================================
   INFRAESTRUCTURA — guardia de entornos (DEV / PROD).

   Comprueba que la configuración pública de Supabase que trae la app
   (js/infraestructura/entorno.js) es coherente con el entorno y con la
   dirección desde la que se abre. Se usa en dos sitios:
     · en el navegador, antes de conectar con Supabase (nube-supabase.js);
     · al compilar (scripts/preparar-entorno.js), para que una
       configuración cruzada haga fallar la publicación.

   Solo trabaja con datos públicos: la dirección del proyecto y su clave
   pública («anon» o «publishable»). Una clave privada se rechaza siempre.
   ========================================================================== */
(function (raiz, fabrica) {
  var g = fabrica();
  if (typeof module === 'object' && module.exports) module.exports = g;
  else raiz.EntornoGuardia = g;
})(this, function () {
  'use strict';

  // Proyecto de Supabase de cada entorno (organización «Brujula-Vida-»).
  var PROYECTOS = Object.freeze({ dev: 'lrfuxmewghuhycerplte', prod: 'ivzjxyqsljnilffojwqn' });
  // Proyecto antiguo («Avanza Ya»): solo lo usa la versión publicada antes de
  // separar los entornos. Ningún entorno nuevo puede conectarse a él.
  var LEGADO = Object.freeze(['fgpwhdfvqtlvfmmzhxsy']);
  // Direcciones de producción. La configuración de DEV nunca funciona en ellas.
  var ORIGENES_PROD = Object.freeze(['https://brujula-de-vida.marisolduran-eng.workers.dev']);

  function urlDe(ref) { return 'https://' + ref + '.supabase.co'; }

  function base64url(s) {
    s = String(s).replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    if (typeof atob === 'function') return decodeURIComponent(escape(atob(s)));
    return Buffer.from(s, 'base64').toString('utf8');
  }

  // Qué clase de clave es: 'publishable', 'anon' (JWT con role anon), 'secreta' o 'invalida'.
  function tipoClave(k) {
    k = String(k || '');
    if (/^sb_secret_/.test(k)) return { tipo: 'secreta' };
    if (/^sb_publishable_[A-Za-z0-9_-]{10,}$/.test(k)) return { tipo: 'publishable' };
    var partes = k.split('.');
    if (partes.length === 3 && /^eyJ/.test(k)) {
      try {
        var p = JSON.parse(base64url(partes[1]));
        if (p.role === 'anon') return { tipo: 'anon', ref: p.ref };
        return { tipo: 'secreta', rol: p.role };
      } catch (e) { return { tipo: 'invalida' }; }
    }
    return { tipo: 'invalida' };
  }

  function validarConfig(c) {
    var e = [];
    if (!c || typeof c !== 'object') return ['no hay configuración de entorno'];
    if (c.nombre !== 'dev' && c.nombre !== 'prod') { e.push('entorno desconocido: ' + c.nombre); return e; }
    var ref = PROYECTOS[c.nombre], otro = c.nombre === 'dev' ? PROYECTOS.prod : PROYECTOS.dev;
    if (c.supabaseUrl !== urlDe(ref)) {
      if (c.supabaseUrl === urlDe(otro)) e.push('la configuración de ' + c.nombre + ' apunta al proyecto del otro entorno');
      else if (LEGADO.some(function (r) { return c.supabaseUrl === urlDe(r); })) e.push('la configuración apunta al proyecto antiguo');
      else e.push('dirección de Supabase inesperada para ' + c.nombre + ': ' + c.supabaseUrl);
    }
    var t = tipoClave(c.supabaseClave);
    if (t.tipo === 'secreta') e.push('la clave de Supabase es PRIVADA: nunca puede ir en la app');
    else if (t.tipo === 'invalida') e.push('falta la clave pública de Supabase o no tiene forma válida');
    else if (t.tipo === 'anon' && t.ref !== ref) e.push('la clave pública es de otro proyecto (' + t.ref + ')');
    if (c.vapidPublica && !/^[A-Za-z0-9_-]{80,100}$/.test(c.vapidPublica)) e.push('la clave VAPID pública no tiene forma válida');
    if (!Array.isArray(c.origenes) || !c.origenes.length) e.push('faltan las direcciones permitidas');
    else if (c.nombre === 'dev' && c.origenes.some(function (o) { return ORIGENES_PROD.indexOf(o) >= 0; }))
      e.push('DEV no puede permitir una dirección de producción');
    else if (c.nombre === 'prod' && c.origenes.some(function (o) { return !/^https:\/\//.test(o); }))
      e.push('PROD solo admite direcciones https');
    if (c.nombre === 'prod' && c.sufijosPreview && c.sufijosPreview.length) e.push('PROD no admite direcciones de preview');
    return e;
  }

  function origenPermitido(c, origen) {
    origen = String(origen || '');
    if ((c.origenes || []).indexOf(origen) >= 0) return true;
    return (c.sufijosPreview || []).some(function (suf) {
      return origen.slice(0, 8) === 'https://' && origen.slice(-suf.length) === suf &&
        /^[a-z0-9-]+$/.test(origen.slice(8, origen.length - suf.length));
    });
  }

  // Lo que usa la app al arrancar: { ok, errores }.
  function comprobar(c, origen) {
    var e = validarConfig(c);
    if (!e.length) {
      if (c.nombre === 'dev' && ORIGENES_PROD.indexOf(origen) >= 0) e.push('la configuración de DEV se abrió en la dirección de producción');
      else if (!origenPermitido(c, origen)) e.push('la dirección ' + origen + ' no está permitida para ' + c.nombre);
    }
    return { ok: !e.length, errores: e };
  }

  return { PROYECTOS: PROYECTOS, LEGADO: LEGADO, ORIGENES_PROD: ORIGENES_PROD, urlDe: urlDe,
           tipoClave: tipoClave, validarConfig: validarConfig, origenPermitido: origenPermitido, comprobar: comprobar };
});
