/* ==========================================================================
   INFRAESTRUCTURA — configuración del entorno: DESARROLLO (DEV).

   Es la que usa la app en local y en los previews de Cloudflare. Al compilar
   producción, build.sh la sustituye por la de PROD (que sale de variables de
   Cloudflare y no está en el repositorio).

   Solo datos públicos: dirección del proyecto y clave pública («anon» /
   «publishable»). NUNCA pongas aquí una clave «service_role», «sb_secret_…»
   ni contraseñas: la guardia (entorno-guardia.js) y la compilación lo rechazan.
   ========================================================================== */
window.BDV_ENTORNO = Object.freeze({
  nombre: 'dev',
  supabaseUrl: 'https://lrfuxmewghuhycerplte.supabase.co',
  supabaseClave: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxyZnV4bWV3Z2h1aHljZXJwbHRlIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQ4NzgyODcsImV4cCI6MjExMDQ1NDI4N30.wxBNqzlk8nm_fnLIMi3JCyiHJR2wHxyXJJyRpU2_CGo',
  // Sin clave VAPID todavía: los recordatorios push están desactivados en DEV
  // hasta generar el par de claves propio de este proyecto.
  vapidPublica: '',
  origenes: Object.freeze([
    'https://avanzaya-desa.marisolduran-eng.workers.dev',
    'http://localhost:8765', 'http://127.0.0.1:8765',
    'http://localhost:8080', 'http://127.0.0.1:8080'
  ]),
  // previews de Cloudflare: https://<rama>-avanzaya-desa.marisolduran-eng.workers.dev
  sufijosPreview: Object.freeze(['-avanzaya-desa.marisolduran-eng.workers.dev'])
});
