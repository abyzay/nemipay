# NemiPay

![NemiPay — POS móvil y cobros CoDi al instante](./assets/images/readme-hero.jpg)

**NemiPay** es una aplicación para celular y computadora que permite a **cualquier negocio en México** —desde una taquería o un puesto en el tianguis hasta una tienda de abarrotes, cafetería, estética o comercio informal— **cobrar con CoDi sin pagar comisiones** y llevar el control de sus ventas desde un solo lugar.

Solo necesitas tu teléfono. No necesitas comprar terminales bancarias, no pagas rentas mensuales y el dinero llega directo a tu cuenta.

> Este proyecto participa en el **[Hackatón México](https://hackatonmexico.com/)** integrando la API de **[Pey](https://pey.build)** para cobros digitales con **CoDi**.

## Demo en vivo (Pruebas)

Prueba la aplicación directamente desde tu navegador en **[https://nemipay.netlify.app/](https://nemipay.netlify.app/)**:

- **Landing + demo interactiva en marco móvil:** [https://nemipay.netlify.app/](https://nemipay.netlify.app/)
- **App en pantalla completa:** [https://nemipay.netlify.app/app.html](https://nemipay.netlify.app/app.html)
- **Cuenta demo:** `demo@nemipay.mx` / `12345678` *(también puedes crear tu propia cuenta con confirmación de correo y registrar tu CLABE en Perfil → Métodos de pago).*

---

## ¿Qué problema resuelve?

Imagina que tienes un puesto de tacos o vendes fruta en el tianguis:

- Muchas veces el cliente **no trae efectivo** o solo trae un billete grande y no tienes cambio.
- Aceptar tarjetas tradicionales cuesta caro: te cobran comisión por cada venta y necesitas comprar o rentar una terminal.
- Si te pagan por transferencia, tienes que estar dictando tu número de cuenta, revisando tu app del banco a cada rato y confiando en capturas de pantalla.

**Con NemiPay eso se acaba:**

1. Marcas lo que te van a pagar (o tocas los productos en tu menú).
2. En tu pantalla aparece un **código QR de CoDi**.
3. Tu cliente lo escanea con la app de su banco y paga en segundos.
4. **NemiPay te avisa al instante en pantalla y con una voz en español** (por ejemplo: *"Pago recibido por 85 pesos"*) para que ni siquiera tengas que soltar lo que estás haciendo.

---

## Planes a futuro y modelo de monetización

NemiPay nació para eliminar las comisiones por venta en cobros digitales, por lo que su visión comercial mantiene esa promesa: **0% de comisión por transacción CoDi** y una monetización sostenible mediante suscripciones accesibles.

- **Suscripción mensual muy competitiva:** en lugar de cobrar un porcentaje por cada venta como las terminales bancarias tradicionales, el objetivo es ofrecer un plan fijo de bajo costo que cubra los gastos de infraestructura en la nube y el consumo de API (con un nivel gratuito o de entrada para microcomercios que van empezando).
- **Modalidad BYOK y opción administrada:** mantener el esquema actual **BYOK** (*Bring Your Own Key*), donde cada negocio conecta sus propias credenciales de Pey, y sumar a futuro una modalidad administrada para comercios que prefieran activarse sin configuraciones técnicas.
- **Planes Multi-tienda y equipo (escalamiento sencillo):** la base de datos ya cuenta con infraestructura multi-comercio aislada por `merchant_id` (en `products`, `categories`, `charges`, `bills`, `merchant_bank_accounts`, `merchant_pey_configs`, `merchant_pey_secrets` y `webhook_events`). Como hoy cada registro en `public.merchants` está ligado 1:1 a un usuario en `auth.users`, habilitar **múltiples sucursales bajo una misma cuenta** y **roles de cajeros/encargados** no requiere rehacer el sistema: bastaría con ajustar `public.merchants`, incorporar una tabla intermedia de miembros/roles (por ejemplo `merchant_members`), actualizar las políticas RLS y añadir el control de planes/suscripciones.

---

## ¿Qué puedes hacer con NemiPay?

### 1. Pagos rápidos (Cobro al instante)
¿Tienes prisa o quieres cobrar algo que no está en tu menú?
En la pantalla de **Cobro rápido** (`/cobrar`) usas un teclado numérico tipo calculadora: escribes el monto, tocas cobrar y listo, se genera el código QR CoDi al momento.

### 2. Punto de Venta (POS) en tu celular
En la pestaña **POS** (`/(tabs)/pos`) tienes tu catálogo visual con fotos y precios:
- Tocas una vez un producto (por ejemplo: *Tacos al pastor*) y se agrega a **Tu pedido**.
- Puedes sumar o restar cantidades con los botones `+` y `-` sin complicaciones.
- Antes de generar el QR, ves un resumen del pedido por si necesitas ajustar algo.

### 3. Administración del POS (Tu menú bajo control)
Desde el mismo POS puedes administrar todo tu negocio sin usar computadora:
- **Productos:** crea nuevos productos, cambia su nombre, precio, descripción, categoría o desactívalos cuando se acaben.
- **Categorías:** organiza tu catálogo (por ejemplo: *Tacos*, *Bebidas*, *Antojitos*, *Postres*).
- **Fotos desde tu celular:** toma una foto con la cámara o elige una de tu galería. La app la comprime automáticamente a **WebP** para que cargue rápido y ocupe poco espacio.

### 4. Dividir la cuenta (Cuentas compartidas)
¿Llegó un grupo de amigos y cada quien quiere pagar lo suyo?
Tanto en **Cobro rápido** como en el **POS** puedes activar **Dividir cuenta** (`/bill/[billId]`) y elegir:
- **Equitativa:** divide el total entre 2, 3 o 4 personas en partes iguales.
- **Personalizada:** asignas nombres y el monto exacto que paga cada persona.
- **Libre:** cada quien abona lo que quiera hasta completar la cuenta.

Cada persona recibe su propio QR CoDi y la app muestra en vivo cuánto falta por pagar y avisa por voz cada abono y cuando la cuenta queda liquidada.

### 5. Confirmación en vivo, pantalla despierta y aviso por voz
- Mientras esperas el pago, la pantalla no se apaga (`expo-keep-awake`).
- En cuanto el banco confirma, la app cambia sola a **comprobante de pago recibido** y lo anuncia por voz en español (`es-MX`).

### 6. Inicio, Movimientos, Reportes y Perfil
- **Inicio (`/(tabs)`):** ves cuánto vendiste hoy, accesos rápidos para cobrar y tus últimos movimientos.
- **Movimientos (`/(tabs)/activity`):** historial completo de tus cobros con filtros por estado.
- **Reportes (`/reports`):** gráficas de ventas y resumen por rango de fechas para saber cómo va tu negocio.
- **Mi perfil (`/(tabs)/profile`):** editas los datos de tu negocio, inicias el **Asistente de configuración Pey (6 pasos)** para conectar tu API Key y Webhook único, registras una CLABE dedicada opcional y activas o desactivas sonidos y notificaciones.

---

## ¿Cómo funciona un cobro? (El flujo paso a paso)

Así viaja la información desde que el cliente pide su orden hasta que escuchas la confirmación:

```mermaid
flowchart LR
    A["1. Vendedor arma pedido<br/>o escribe monto"] --> B["2. Servidor calcula total<br/>y pide QR a Pey (CoDi)"]
    B --> C["3. Cliente escanea QR<br/>desde su banco"]
    C --> D["4. Pey envía aviso<br/>(Webhook firmado)"]
    D --> E["5. Base de datos actualiza<br/>el cobro a Pagado"]
    E --> F["6. App avisa en pantalla<br/>y por voz al instante"]
```

1. **En el celular:** el vendedor escribe un monto o selecciona productos del POS.
2. **En el servidor:** NemiPay nunca confía en el precio que manda el teléfono. Una función segura busca los precios reales en la base de datos, calcula el total y le pide a **Pey** un código QR CoDi válido por tiempo limitado (por defecto 10 minutos).
3. **El cliente paga:** escanea el QR con la app de su banco en México y aprueba el pago.
4. **Confirmación automática:**
   - **Vía rápida (Webhook):** Pey envía un mensaje instantáneo a `pey-webhook`, que verifica que el mensaje sea auténtico y marca el cobro como pagado.
   - **Plan de respaldo (Reconciliación):** si por alguna falla de internet el mensaje no llegara, la app puede consultar el estado (`check-charge`) y además un reloj automático (`reconcile-charges` con `pg_cron`) revisa los cobros pendientes periódicamente para que ningún pago se quede perdido.
5. **Aviso inmediato:** gracias a **Supabase Realtime**, la pantalla del vendedor se actualiza sola sin tener que recargar y la app lee en voz alta el pago recibido.

---

## Seguridad: ¿Cómo protegemos tu negocio?

Aunque NemiPay es muy fácil de usar por fuera, por dentro tiene candados estrictos:

- **Precios calculados en el servidor:** si alguien intentara modificar la app en su teléfono para cobrar `$1` peso por un producto de `$100`, no funcionaría. El servidor siempre recalcula los totales desde la base de datos.
- **Webhooks con firma criptográfica:** cada notificación de pago que llega a `pey-webhook` se valida con el estándar **Standard Webhooks** (`webhook-id`, `webhook-timestamp`, `webhook-signature`). Si la firma no coincide, se rechaza.
- **Sin cobros duplicados (Idempotencia):** cada evento recibido se registra en `public.webhook_events` y las transiciones de estado pasan por funciones SQL controladas (`apply_charge_transition`).
- **Cada comercio solo ve lo suyo (RLS):** la base de datos usa **Row Level Security (RLS)** en todas las tablas y en las carpetas de fotos (`product-images/<tu-id>/...`). Ningún usuario puede ver ni modificar productos, ventas o datos bancarios de otro comercio.
- **Secretos fuera del celular (BYOK cifrado):** cada comercio conecta su propia API Key y `whsec_` en **Perfil → Iniciar configuración** (`/setup-pey`), y el backend los cifra en reposo con **AES-256-GCM** (`PEY_CREDENTIALS_ENCRYPTION_KEY`) dentro de `public.merchant_pey_secrets` (accesible solo con `service_role`). Además, cada comercio recibe una URL de webhook exclusiva (`.../pey-webhook/wh_<token>`) con aislamiento cross-tenant.
- **Límites y expiración:** los cobros tienen un monto máximo configurable (por defecto `$99,999.00 MXN`) y caducan automáticamente si no se pagan a tiempo.

---

## Arquitectura del proyecto

Si lo comparamos con un restaurante:
- **La app (Expo / React Native)** es el mostrador: lo que ve y toca el vendedor en Android, iOS o Web.
- **Las Edge Functions (Supabase / Deno)** son la cocina y la caja: hacen las cuentas, hablan con Pey y validan los pagos.
- **La base de datos y Storage (PostgreSQL + Supabase)** son la libreta y el archivo: guardan productos, categorías, fotos, cobros y cuentas divididas de forma segura.

```text
app/                                    # Pantallas y rutas (Expo Router)
├── _layout.tsx                         # Arranque de sesión, fuentes y estado global
├── index.tsx                           # Redirección inicial según sesión
├── cobrar.tsx                          # Cobro rápido por monto libre (/cobrar)
├── reports.tsx                         # Reportes y gráficas de ventas (/reports)
├── setup-pey.tsx                       # Asistente guiado de 6 pasos para Pey BYOK (/setup-pey)
├── bill/[billId].tsx                   # Cuentas compartidas / dividir cuenta
├── collect/index.tsx                   # QR CoDi en vivo, temporizador y comprobante
├── (auth)/                             # Bienvenida, inicio de sesión y registro
└── (tabs)/                             # Barra inferior: Inicio, POS, Movimientos, Perfil

src/
├── components/                         # Botones, tarjetas, modales y componentes financieros
├── features/
│   ├── authentication/                 # Inicio de sesión y perfil del comercio
│   ├── bills/                          # Lógica y pantallas para dividir cuentas
│   ├── dashboard/                      # Resumen diario y accesos rápidos
│   ├── movements/                      # Historial paginado y filtros de cobros
│   ├── payments/                       # Teclado rápido, pantalla de cobro y voz (es-MX)
│   ├── pos/                            # Catálogo, carrito, CRUD de productos/categorías y WebP
│   ├── profile/                        # Datos del negocio, CLABE de 18 dígitos y ajustes
│   └── reports/                        # Gráficas y reportes por rango de fechas
├── services/                           # Cliente HTTP, cliente Supabase y utilidades
└── types/database.ts                   # Tipos TypeScript generados desde la base de datos

supabase/
├── config.toml                         # Configuración local de Supabase y Edge Functions
├── migrations/                         # Migraciones SQL (tablas, RLS, Realtime, cron, POS, CLABE, splits, BYOK)
├── functions/                          # Edge Functions en Deno:
│   ├── create-charge/                  # Crea cobro CoDi (monto libre o carrito POS)
│   ├── check-charge/                   # Consulta el estado actual de un cobro en Pey
│   ├── cancel-charge/                  # Cancela un cobro pendiente
│   ├── create-bill/                    # Crea una cuenta compartida (split)
│   ├── create-share-charge/            # Genera QR CoDi para una parte de la cuenta
│   ├── cancel-bill/                    # Cancela una cuenta compartida
│   ├── manage-bank-account/            # Registra/sincroniza CLABE dedicada en Pey
│   ├── manage-pey-config/              # Asistente BYOK de 6 pasos, webhook único y prueba real
│   ├── pey-webhook/                    # Recibe y verifica webhooks firmados de Pey por comercio
│   ├── reconcile-charges/              # Reconcilia cobros pendientes en segundo plano
│   └── _shared/                        # Validación Zod, CORS, crypto AES-GCM, cliente Pey y peyFake
└── tests/                              # Pruebas SQL (pgTAP) de RLS y reglas de negocio

scripts/
└── seed-demo.ts                        # Crea usuario demo, 4 categorías y 10 productos de taquería
```

---

## Cómo instalar y ejecutar NemiPay paso a paso

### Requisitos previos

Antes de empezar, asegúrate de tener:

1. **Node.js** `>= 20` y **npm** `>= 10`.
2. Una cuenta gratuita en **[Supabase](https://supabase.com)** (con un proyecto creado).
3. Una cuenta en **[Pey](https://pey.build)** (`portal.pey.mx`) para generar tu API Key y tu Webhook Secret (`whsec_...`) desde el asistente de 6 pasos dentro de la app.
4. En tu celular: la app **Expo Go** (disponible en Play Store y App Store) para probar sin cables ni compilación pesada.
5. *(Opcional)* **Docker Desktop** y **Deno** si quieres correr la base de datos o las pruebas de funciones en tu propia computadora.

---

### Paso 1: Descargar el proyecto e instalar dependencias

Abre una terminal y ejecuta:

```bash
git clone https://github.com/abyzay/nemipay.git
cd nemipay
npm install
```

---

### Paso 2: Configurar las variables de entorno (`.env`)

Copia el archivo de ejemplo `.env.example` para crear tu `.env`:

En Mac / Linux:
```bash
cp .env.example .env
```

En Windows (PowerShell):
```powershell
Copy-Item .env.example .env
```

Abre `.env` y llena los datos de tu proyecto de Supabase (los encuentras en **Supabase Dashboard → Settings → API**):

#### Variables de la aplicación

| Variable                        | Obligatoria | Ejemplo                             | ¿Para qué sirve?                                     |
| ------------------------------- | :---------: | ----------------------------------- | ---------------------------------------------------- |
| `EXPO_PUBLIC_APP_ENV`           |     Sí      | `development`                       | Indica si estás en `development` o `production`.     |
| `EXPO_PUBLIC_SUPABASE_URL`      |     Sí      | `https://<project-ref>.supabase.co` | Dirección de tu proyecto en Supabase.                |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` |     Sí      | `eyJhbGci...`                       | Llave pública (`anon` / `publishable`) de Supabase.  |
| `EXPO_PUBLIC_API_TIMEOUT_MS`  |     No      | `15000`                             | Tiempo máximo de espera de red en milisegundos.      |
| `EXPO_PUBLIC_MAX_CHARGE_CENTS`  |     No      | `9999900`                           | Tope máximo por cobro en centavos (`$99,999.00 MXN`).|

#### Variables solo para cargar datos de ejemplo (`scripts/seed-demo.ts`)

> **Importante:** estas variables **nunca** llevan el prefijo `EXPO_PUBLIC_` porque contienen permisos de administrador y solo se usan desde tu computadora.

| Variable                    | Obligatoria para seed | Ejemplo                             | ¿Para qué sirve?                                         |
| --------------------------- | :-------------------: | ----------------------------------- | -------------------------------------------------------- |
| `SUPABASE_URL`              |          Sí           | `https://<project-ref>.supabase.co` | Dirección de tu proyecto en Supabase.                    |
| `SUPABASE_SERVICE_ROLE_KEY` |          Sí           | `eyJhbGci...`                       | Llave privada `service_role` (Settings → API).           |
| `DEMO_EMAIL`                |          Sí           | `demo@nemipay.mx`                   | Correo de la cuenta demo que se creará.                  |
| `DEMO_PASSWORD`             |          Sí           | `TuPasswordSegura123`               | Contraseña para iniciar sesión en la app.                |
| `DEMO_MERCHANT_NAME`        |          No           | `Taquería Demo NemiPay`             | Nombre del negocio que aparecerá en el perfil.           |

---

### Paso 3: Crear las tablas y permisos en Supabase

Conecta tu terminal con tu proyecto de Supabase y sube todas las migraciones (`supabase/migrations/`):

```bash
npx supabase login
npx supabase link --project-ref <tu-project-ref>
npx supabase db push --linked
```

Esto crea automáticamente las tablas de comercios, categorías, productos, cobros, cuentas compartidas, eventos de webhook, funciones SQL, reglas de seguridad (RLS) y el espacio en **Storage** (`product-images`) para las fotos de productos.

---

### Paso 4: Configurar secretos y subir las Edge Functions

Guarda las llaves maestras del servidor en Supabase (la `API Key` y el `whsec_` de cada comercio ya **no** son globales; cada usuario los configura desde la app en **Perfil → Iniciar configuración**):

```bash
npx supabase secrets set \
  APP_ENV=production \
  PEY_BASE_URL=https://api.pey.mx \
  PEY_CREDENTIALS_ENCRYPTION_KEY=<clave-maestra-aleatoria-larga> \
  ALLOWED_ORIGINS=http://localhost:8081,https://tu-dominio-web.com \
  MAX_CHARGE_CENTS=9999900 \
  CHARGE_TTL_SECONDS=600 \
  BILL_TTL_SECONDS=600 \
  MAX_LIVE_SHARES=2 \
  CRON_SECRET=<secreto-aleatorio-largo>
```

> `PEY_CREDENTIALS_ENCRYPTION_KEY` cifra con AES-256-GCM las credenciales Pey de cada comercio en `public.merchant_pey_secrets`.

Ahora despliega todas las Edge Functions a Supabase:

```bash
npx supabase functions deploy
```

#### Conectar el Webhook único por comercio y el reloj automático (Cron)

1. Dentro de la app (incluyendo la cuenta demo), entra a **Perfil → Iniciar configuración** y sigue los **6 pasos**:
   - **Paso 1:** Bienvenida y verificación de moneda `MXN`.
   - **Paso 2:** Genera tu URL única de Webhook (`https://<tu-project-ref>.supabase.co/functions/v1/pey-webhook/wh_<token>`).
   - **Paso 3:** Pega tu **API Key** de `portal.pey.mx` y elige si cobrarás con la cuenta vinculada a tu API Key o con una CLABE dedicada.
   - **Paso 4:** Copia tu URL única, regístrala en `portal.pey.mx → Desarrollador → Webhooks` y pega tu secreto `whsec_...`.
   - **Paso 5:** Ejecuta la prueba real de conexión con Pey.
   - **Paso 6:** Activa los cobros CoDi en la app.
2. En **Supabase Dashboard → SQL Editor**, guarda en Vault la URL y el secreto para la reconciliación automática:
   ```sql
   select vault.create_secret(
     'https://<tu-project-ref>.supabase.co/functions/v1/reconcile-charges',
     'reconcile_charges_url'
   );
   select vault.create_secret('<CRON_SECRET>', 'cron_secret');
   ```

---

### Paso 5: Crear tu cuenta y cargar un menú de taquería de ejemplo

Para entrar a la app necesitas un usuario en Supabase Auth vinculado a un registro en `public.merchants`. La forma más rápida es correr el script automático incluido en el proyecto:

```bash
node --env-file=.env scripts/seed-demo.ts
```

Este comando crea la cuenta demo con correo confirmado, registra el comercio y carga **4 categorías** (`Tacos`, `Bebidas`, `Antojitos`, `Postres`) y **10 productos** listos para usar en el POS.

*(Si prefieres crear un usuario manual desde cero, puedes hacerlo en **Supabase Dashboard → Authentication → Users** y luego insertar su fila en `public.merchants` con el mismo `id`.)*

---

### Paso 6: Encender la aplicación

¡Listo! Ya puedes arrancar NemiPay:

```bash
# Inicia el servidor de Expo (muestra un QR para escanear con Expo Go en tu celular)
npx expo start
```

También puedes abrirla directo en una plataforma:

```bash
npm run android   # Emulador o dispositivo Android
npm run ios       # Simulador iOS (solo Mac)
npm run web       # Navegador web en tu computadora
```

---

## Comandos útiles de pruebas y desarrollo

```bash
npm run typecheck        # Revisa errores de tipos en TypeScript
npm run lint             # Revisa estilo y reglas de código (ESLint + Prettier)
npm test                 # Corre las pruebas de la app (Jest + Testing Library)
npm run functions:test   # Corre las pruebas de Edge Functions (requiere Deno)
npm run build:web        # Genera la versión web lista para publicar en dist/
npm run build:web:landing # Envuelve dist/ con la landing page y demo en marco móvil
```

Si usas **Docker Desktop** para trabajar con Supabase en local:

```bash
npm run db:start         # Enciende Supabase local
npm run db:reset         # Reinicia y aplica migraciones locales
npm run db:lint          # Valida el esquema SQL
npm run db:test          # Corre pruebas pgTAP en supabase/tests/
npm run db:types         # Actualiza src/types/database.ts desde la BD local
```
