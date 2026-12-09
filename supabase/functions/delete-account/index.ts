// Brújula de Vida — eliminar la propia cuenta.
// La llama la app (Perfil › Eliminar cuenta) con la sesión de la persona. Solo
// borra la cuenta de esa sesión: el usuario sale del token, nunca del cuerpo de
// la petición, así que nadie puede borrar la cuenta de otra persona.
//
// Borra el usuario de Supabase Auth; su copia (states) y sus suscripciones push
// (push_subscriptions) se van con él, porque cuelgan de auth.users con
// «on delete cascade». Se borran también aquí por si esa regla faltara.
//
// SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY los inyecta Supabase solo.
// Se despliega CON verificación de JWT (sin --no-verify-jwt).

import { createClient } from 'npm:@supabase/supabase-js@2';

// Solo la web de la app de ESTE entorno puede llamarla desde un navegador.
// Secreto ORIGENES_PERMITIDOS: direcciones separadas por comas.
const ORIGENES = (Deno.env.get('ORIGENES_PERMITIDOS') || '').split(',').map((o) => o.trim()).filter(Boolean);

// Entorno: cada proyecto (DEV o PROD) lleva sus propios secretos ENTORNO y
// PROYECTO_ESPERADO. Si no cuadran con el proyecto donde corre, no hace nada:
// así una función copiada al proyecto equivocado nunca actúa.
function entornoError(): string | null {
  const ent = Deno.env.get('ENTORNO');
  const ref = Deno.env.get('PROYECTO_ESPERADO');
  if (ent !== 'dev' && ent !== 'prod') return 'falta ENTORNO (dev|prod)';
  if (!ref || Deno.env.get('SUPABASE_URL') !== `https://${ref}.supabase.co`) return 'PROYECTO_ESPERADO no coincide con este proyecto';
  return null;
}

function cabeceras(req: Request) {
  const origen = req.headers.get('Origin') || '';
  return {
    'Access-Control-Allow-Origin': ORIGENES.includes(origen) ? origen : 'null',
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
    'Content-Type': 'application/json'
  };
}

Deno.serve(async (req) => {
  const h = cabeceras(req);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
  if (req.method !== 'POST') return new Response('{"error":"metodo"}', { status: 405, headers: h });
  if (entornoError()) return new Response('{"error":"entorno"}', { status: 503, headers: h });
  if (!ORIGENES.includes(req.headers.get('Origin') || '')) return new Response('{"error":"origen"}', { status: 403, headers: h });

  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) return new Response('{"error":"sin-sesion"}', { status: 401, headers: h });

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  // Quién es, según su propia sesión (la clave pública sola no es una sesión).
  const { data, error } = await admin.auth.getUser(token);
  const user = data && data.user;
  if (error || !user) return new Response('{"error":"sin-sesion"}', { status: 401, headers: h });

  await admin.from('push_subscriptions').delete().eq('user_id', user.id);
  await admin.from('states').delete().eq('user_id', user.id);
  const { error: e2 } = await admin.auth.admin.deleteUser(user.id);
  if (e2) return new Response('{"error":"no-borrada"}', { status: 500, headers: h });

  return new Response('{"ok":true}', { status: 200, headers: h });
});
