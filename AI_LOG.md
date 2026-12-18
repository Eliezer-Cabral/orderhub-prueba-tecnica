# AI_LOG - uso real de IA en OrderHub

## Herramientas
- **Claude Code (CLI, modelo Claude Sonnet 5.5)**: análisis de requisitos, PLAN.md, código (API Express + MongoDB), tests, queries.js, README/docs.
- **Subagentes de Claude Code** lanzados desde esa sesión: (1) *red-team* que intentó romper la API contra MongoDB 7 real (Docker); (2) *documentación* que redactó README y docs/ leyendo el código.
- **mongosh (contenedor mongo:7)** para ejecutar y verificar queries.js y los índices.

## Contexto entregado a la IA
Pegué el enunciado de cada sección del formulario (A, B, C) tal cual. No se incluyeron datos personales ni credenciales.

## Prompts reales (resumidos del original)
1. "Ve creando todo el proyecto y dándome las respuestas para ir poniéndolas aquí" (con captura de la sección A del formulario).
2. "Documento técnico, documento funcional y demás... verifica cada pregunta... manda agentes para que vayan dando todo como vamos, cómo tenemos que romper".
   Prompt al agente red-team (extracto): "Eres un tester adversarial... encuentra formas de ROMPERLA contra Mongo real (DB orderhub_redteam)... no modifiques src/ ni test/, solo reporta con request reproducible, severidad y fix sugerido."

## Verificación y correcciones (decisiones propias)
1. **Stack descartado tras leer la spec completa.** La IA empezó con .NET + SQLite por el enunciado parcial de la sección A. Al conocer las secciones B/C (mongosh, MongoDB, centavos, dummyjson) se descartó ese esqueleto y se rehízo en Node + Express + MongoDB. Evidencia: commit 495a488 contiene solo el stack final.
2. **Test placeholder detectado y corregido.** La IA generó un test "400 JSON malformado" que en realidad no enviaba JSON (assert sobre un fetch sin sentido). Al revisar la salida verde sospeché del test, lo reescribí para enviar `{oops` real y comprobar 400.
3. **Hallazgo del red-team: quantity sin tope.** Con `quantity: 9007199254740991` la API devolvía 201 con totalCents 8098372849937625000 (impreciso) y con 1e308 devolvía nulls. Corrección: `quantity` entre 1 y 10000 + verificación de entero seguro del subtotal. Test de regresión incluido; suite pasó de 32 a 37 tests en verde.
4. **Hallazgo del red-team: redondeo.** `Math.round(1.005 * 100)` da 100 (esperado 101). Corregido con `Number((price*100).toFixed(6))`; test con 8 precios conflictivos.
5. **Hallazgo del red-team: errores 4xx del middleware salían como 500** (body > 100 kb, charset inválido). Ahora 413/415.
6. **Descartado a propósito:** `?customerId[$ne]=x` no es inyección porque Express 5 usa el parser simple; el agente lo comprobó contra Mongo real y aun así se endureció a 400 cuando customerId no es un texto no vacío.

## Qué NO se verificó automáticamente
- La concurrencia contra Mongo real (30 POST simultáneos -> un solo 201) la comprobó el agente red-team con un script externo; en el repo el test de concurrencia corre contra el repositorio en memoria.
