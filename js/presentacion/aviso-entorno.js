/* ==========================================================================
   PRESENTACIÓN — franja «DEV · Entorno de desarrollo».

   Se muestra solo si la configuración del entorno (entorno.js, que fija la
   compilación) dice 'dev'. No depende de ninguna preferencia de la persona.
   No intercepta toques (pointer-events: none). En producción este archivo ni
   siquiera se publica: build.sh lo quita de dist/.
   ========================================================================== */
(function () {
  'use strict';
  var c = window.BDV_ENTORNO;
  if (!c || c.nombre !== 'dev') return;
  var titulo = String(document.title || '');
  if (titulo.indexOf('[DEV]') !== 0) document.title = '[DEV] ' + titulo;
  function pintar() {
    if (document.getElementById('aviso-entorno')) return;
    var d = document.createElement('div');
    d.id = 'aviso-entorno';
    d.setAttribute('role', 'note');
    d.setAttribute('aria-label', 'Entorno de desarrollo');
    d.textContent = 'DEV · Entorno de desarrollo';
    var s = d.style;
    s.position = 'fixed'; s.top = '0'; s.left = '50%'; s.transform = 'translateX(-50%)';
    s.zIndex = '2147483647'; s.pointerEvents = 'none';
    s.background = '#b3261e'; s.color = '#fff'; s.font = '600 11px/1.4 system-ui, sans-serif';
    s.letterSpacing = '.04em'; s.padding = '2px 10px'; s.borderRadius = '0 0 8px 8px'; s.opacity = '.92';
    document.body.appendChild(d);
  }
  if (document.body) pintar(); else document.addEventListener('DOMContentLoaded', pintar);
})();
