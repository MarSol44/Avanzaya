# Entornos — DEV y PROD

Brújula de Vida es una web estática (HTML + JavaScript sin compilar, sin
framework). `build.sh` copia los archivos a `dist/` y
`scripts/preparar-entorno.js` deja `dist/` lista para **un** entorno y
comprueba que DEV y PROD no se mezclan.

## Qué es cada entorno

| | DEV (desarrollo) | PROD (producción) |
|---|---|---|
| Supabase | `Brujula-de-vida-dev` · `lrfuxmewghuhycerplte` | `Brujula-de-Vida-prod` · `ivzjxyqsljnilffojwqn` |
| Configuración | `js/infraestructura/entorno.js` (en el repositorio, solo datos públicos) | Variables de compilación de Cloudflare (no están en el repositorio) |
| Dónde funciona | `localhost:8765` / `:8080`, `avanzaya-desa.marisolduran-eng.workers.dev` y sus previews `*-avanzaya-desa…` | `brujula-de-vida.marisolduran-eng.workers.dev` (Worker aún **no creado**) |
| Aviso visible | Franja roja «DEV · Entorno de desarrollo» y `[DEV]` en el título | Ninguno: el archivo del aviso ni se publica |
| Buscadores | `robots.txt` lo prohíbe y cabecera `X-Robots-Tag: noindex` | Normal |
| Push | Desactivado hasta crear el par VAPID de DEV | Con `PROD_VAPID_PUBLIC_KEY` |

El proyecto antiguo `fgpwhdfvqtlvfmmzhxsy` («Avanza Ya») solo lo usa la
versión v40 que sigue publicada en `avanzaya-desa`. Ningún entorno nuevo puede
conectarse a él: la guardia lo rechaza.

## Ejecutar DEV en local

```bash
# sin compilar: sirve la carpeta tal cual (usa entorno.js = DEV)
python3 -m http.server 8765
# o, igual que en Cloudflare:
bash build.sh && cd dist && python3 -m http.server 8765
```

Abre `http://localhost:8765`. Para que funcione la entrada con cuenta, esa
dirección ya está en las Redirect URLs del proyecto DEV.

## Compilar cada entorno

```bash
bash build.sh                       # DEV
BDV_ENTORNO=prod PROD_SUPABASE_URL=… PROD_SUPABASE_ANON_KEY=… bash build.sh   # PROD
node tests/todas.js                 # todas las pruebas (incluye tests/entorno.test.js)
```

Cada compilación deja `dist/entorno.json` con el entorno, el proyecto, la rama
y el commit, para comprobar desde fuera qué se publicó.

## Variables

Todas son **de compilación** y **públicas**. Ver `.env.example`.

| Variable | Entorno | Obligatoria | Qué es |
|---|---|---|---|
| `BDV_ENTORNO` | ambos | no | `dev` o `prod`. Si falta: en Cloudflare decide la rama; en local, `dev` |
| `PROD_SUPABASE_URL` | PROD | sí | `https://ivzjxyqsljnilffojwqn.supabase.co` |
| `PROD_SUPABASE_ANON_KEY` | PROD | sí | Clave pública del proyecto PROD (`anon` o `sb_publishable_…`) |
| `PROD_VAPID_PUBLIC_KEY` | PROD | no | Clave VAPID pública de PROD |
| `PROD_ORIGENES` | PROD | no | Direcciones de producción separadas por comas |

`WORKERS_CI_BRANCH` y `WORKERS_CI_COMMIT_SHA` los pone Cloudflare solo.

## Barreras de seguridad

**Al compilar** (`scripts/preparar-entorno.js`, falla → Cloudflare no publica):

- Rama `main` → PROD; cualquier otra → DEV. Pedir con `BDV_ENTORNO` lo
  contrario de lo que toca a la rama hace fallar la compilación.
- PROD sin `PROD_SUPABASE_URL` o `PROD_SUPABASE_ANON_KEY` → falla.
- DEV con alguna variable `PROD_*` definida → falla (sería el Worker de PROD
  compilando una rama que no es `main`).
- La dirección tiene que ser exactamente la del proyecto de ese entorno; la del
  otro entorno o la del proyecto antiguo → falla.
- Clave privada (`sb_secret_…` o un JWT con rol distinto de `anon`), o clave
  `anon` de otro proyecto → falla.
- Revisa todo `dist/`: ningún archivo puede nombrar el proyecto de otro entorno
  (salvo la propia guardia, que los lista para reconocerlos), ni contener claves
  privadas; en PROD no puede quedar rastro del aviso de DEV.
- Reescribe la CSP (`connect-src`) de `index.html` y `_headers` para que solo
  permita el Supabase de ese entorno.

**En el navegador** (`js/infraestructura/entorno-guardia.js`, la usa
`nube-supabase.js` antes de conectar): si la configuración no cuadra o la app
se abre en una dirección que no es de su entorno (DEV en la dirección de
producción, PROD en local o en DEV), **no conecta con ninguna nube**: la app
sigue funcionando en local y lo deja escrito en la consola.

## GitHub y Cloudflare (pendiente de configurar)

Nada de esto está hecho todavía; es lo que hará falta en la fase de Cloudflare:

1. **Worker de DEV `avanzaya-desa`**: hoy publica `main` como producción. Pasará
   a publicar la rama `dev` y a crear previews del resto de ramas, sin
   variables `PROD_*`. Mientras siga con `main`, un merge a `main` haría una
   compilación PROD sin variables y **fallaría sin publicar nada**.
2. **Worker de PROD `brujula-de-vida`** (por crear, con tu autorización):
   rama de producción `main`, sin previews, con `PROD_SUPABASE_URL` y
   `PROD_SUPABASE_ANON_KEY` en *Build → Variables and secrets*.
3. `wrangler.jsonc` lleva `name: "avanzaya"`, que ya no coincide con ningún
   Worker. No se cambia: cada Worker pondrá su nombre en su propio comando de
   despliegue (`npx wrangler deploy --name avanzaya-desa` en DEV,
   `npx wrangler deploy --name brujula-de-vida` en PROD). Así un mismo
   repositorio sirve a los dos sin tocar ningún despliegue existente.
4. Flujo de ramas: `feature/*` → `dev` (DEV) → `main` (PROD).

## Secretos que viven fuera del repositorio

Nunca en el código, en GitHub ni en Cloudflare como variable de compilación
pública:

| Dónde | Qué |
|---|---|
| Supabase → cada proyecto → Edge Functions → Secrets | `VAPID_PRIVATE_KEY`, `VAPID_PUBLIC_KEY`, `VAPID_SUBJECT`, `RESEND_API_KEY`, `RESEND_FROM` (aún sin configurar en DEV y PROD) |
| Supabase → cada proyecto → Vault | `cron_secret` y `project_url` (ya creados en DEV y PROD por la migración) |
| Supabase → Auth → Providers | Client secret de Google OAuth de cada entorno (pendiente) |
| Supabase → Auth → SMTP | Credenciales del proveedor de correo (pendiente) |

La `service_role` / `sb_secret_` la inyecta Supabase en sus funciones: no se
copia a ningún sitio.

## Base de datos

`supabase/migrations/20261109000000_esquema_base.sql` y
`supabase/configurar-project-url.sql` son exactamente lo que se aplicó en DEV
y en PROD el 16 de noviembre de 2026 (verificado: mismo esquema, 0 usuarios).

## Copias de seguridad (GitHub Actions)

`.github/workflows/respaldo-diario.yml` copia cada día (03:17 Lima) DEV y PROD:
esquema y datos de `public` y las cuentas (`auth.users`, `auth.identities`).
Cada copia se **restaura en una base vacía dentro del propio trabajo** y se
comparan los recuentos; si no coinciden, el trabajo falla. Después se cifra
(AES-256) y se guarda 30 días como artefacto.

Para activarla (una vez):
1. Supabase → cada proyecto → **Connect** → *Session pooler* → copia la cadena
   (si no sabes la contraseña de la base: Project Settings → Database → Reset).
2. GitHub → el repositorio → Settings → Secrets and variables → Actions →
   *New repository secret*: `SUPABASE_DB_URL_PROD`, `SUPABASE_DB_URL_DEV`,
   `BACKUP_PASSPHRASE` (frase larga; guárdala también en tu gestor de contraseñas).
3. El archivo tiene que estar en `main` para que se ejecute cada día.

Recuperar una copia:
```bash
gpg -d respaldo-prod-AAAA-MM-DD.tar.gpg > copia.tar && tar -xf copia.tar
pg_restore --no-owner --no-privileges -d "<cadena de la base destino>" copia/public.dump
pg_restore --no-owner --no-privileges --data-only -d "<cadena de la base destino>" copia/auth.dump
```
Restaurar en PROD es una operación destructiva: solo con tu aprobación.
