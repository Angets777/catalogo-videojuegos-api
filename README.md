# JETAXX: catálogo de videojuegos

Catálogo de 97 155 videojuegos de PC y 39 plataformas, con sus notas, dónde comprarlos, sagas, cuentas de usuario y reseñas. Es una API REST de solo consulta hecha con Node.js y Express, más una página web que la usa.

En vivo: https://catalogo-videojuegos-api.onrender.com/

## Qué hay en el repositorio

| Archivo | Qué es |
| --- | --- |
| `server.js` | La API y el servidor de la página |
| `games.json` | Los juegos (un juego por línea) |
| `aliases.json` | Números de fichas viejas que se unieron a otra (los enlaces viejos siguen funcionando) |
| `search.js`, `series.js` | Búsqueda por siglas y sagas; los usan el servidor y la página |
| `index.html` | La página completa (se genera desde `tools/site/` en el proyecto de trabajo) |
| `vendor/cloud.js` | Cuentas, listas y reseñas con Firebase (empaquetado) |
| `firestore.rules` | Reglas de seguridad de la base de datos de Firebase |
| `media-switch.json` | Capturas de la eShop para los juegos de Switch |
| `test.js` | 45 pruebas automáticas (`npm test`) |
| `pruebas.html` | Pruebas que se ejecutan en el navegador, en `/pruebas` |
| `oracle/instalar.sh` | Instalación en un servidor propio (Oracle Cloud u otro Ubuntu) |
| `.github/workflows/despertar.yml` | Visita la página cada 10 minutos para que Render no la apague |

## Ejecutar en local

```bash
npm install
npm start      # http://localhost:3000
npm test       # 45 pruebas automáticas
```

Usa unos 350 MB de memoria con todo el catálogo cargado.

## Endpoints

| Ruta | Descripción |
| --- | --- |
| `GET /api/games` | Lista con filtros (`q`, `genre`, `platform`, `developer`, `company`, `series`, `year`, `year_from`, `year_to`, `min_rating`), orden (`sort`: `title`, `year`, `rating`, `reviews`, con `-` delante para descendente) y paginación (`page`, `limit` hasta 50) |
| `GET /api/games/:id` | Un juego (también acepta el número de una ficha que se unió a otra) |
| `GET /api/games/:id/media` | Capturas, tráiler y precio de Steam; capturas de la eShop o de libretro; si no hay tráiler, un video de gameplay de YouTube |
| `GET /api/games/random` | Un juego al azar |
| `GET /api/series` y `/api/series/:slug` | Sagas (`zelda`, `final-fantasy`...); sus juegos con `/api/games?series=zelda` |
| `GET /api/genres`, `/api/platforms`, `/api/developers` | Listas con cantidad de juegos |
| `GET /api/stats` | Estadísticas del catálogo |
| `GET /health` | Estado del servidor |

Ejemplo: `/api/games?genre=rpg&sort=-rating&limit=5`

Los errores responden con el código HTTP correspondiente (400, 404 o 405) y un JSON como `{ "error": { "status": 404, "message": "No existe un juego con id 999999." } }`. Las respuestas van comprimidas con gzip. Los órdenes de todo el catálogo se calculan una vez al arrancar, así que ordenar tarda milisegundos.

## Cuentas, listas y reseñas

- Sin cuenta se puede ver todo. Al guardar un juego («Quiero jugarlo», «Lo he jugado», «Favorito») la página pide entrar con Google o con correo y contraseña. La primera vez se elige un apodo único.
- Las listas se guardan en la cuenta (Firebase Firestore) y se ven desde cualquier dispositivo. Los juegos que alguien había guardado en el navegador antes de tener cuenta pasan a su cuenta al entrar.
- Las reseñas llevan una nota del 1 al 10 y un texto de hasta 2000 caracteres. Solo se reseñan juegos marcados como jugados, una por persona y juego. Los demás pueden marcarlas como «me fue útil», y las más útiles salen primero.
- Las reglas de `firestore.rules` impiden ver las listas de otro, escribir reseñas a nombre de otro, reseñar juegos no jugados o votar más de una vez.
- La configuración de Firebase (proyecto `jetaxx-e5ad0`) va dentro de `index.html`. No es secreta: la protección está en las reglas.
- Si la página se publica en otro dominio, hay que agregarlo en Firebase → Authentication → Settings → Authorized domains.

## Origen de los datos

- **Steam** (`"source": "steam"`): conjuntos de datos públicos de la tienda de Steam (Nik Davis, CC BY 4.0, y otros hasta 2025) más los juegos populares de la tienda consultados en diciembre de 2026. `rating` es el porcentaje de reseñas positivas y `reviews` su cantidad.
- **Switch y Switch 2** (`"source": "switch"`): catálogo de la eShop en español de [titledb](https://github.com/blawar/titledb).
- **PS4, PS5, Xbox One y Series X/S** (`"source": "moderna"`): VGChartz 2024, con carátula y ventas.
- **Consolas clásicas** (`"source": "consola"`): carátulas escaneadas de [libretro-thumbnails](https://github.com/libretro-thumbnails) y datos de [libretro-database](https://github.com/libretro/libretro-database).
- **Notas** (`ratings`): Metacritic por plataforma (crítica y usuarios), Steam, Famitsu, VGChartz y Backloggd. `rating` es la nota principal sobre 100 y `rating_source` dice de dónde sale. Los grandes lanzamientos de 2025 y 2026 (GTA VI, Kingdom Come: Deliverance II, Marvel's Wolverine, Pokémon Legends: Z-A...) se revisaron a mano con su nota de Metacritic de diciembre de 2026.
- Unos 40 000 juegos, sobre todo clásicos poco conocidos y juegos pequeños de la eShop, no tienen nota porque ninguna fuente pública los califica. No se inventan notas.
- **Descripciones y sinopsis en español:** la descripción de cada juego se escribe en español a partir de sus datos. Las 25 208 sinopsis oficiales (tiendas y Metacritic), que venían en inglés, se tradujeron con Argos Translate (traducción automática de código abierto, sin servicios externos), dejando sin traducir los nombres de juegos, empresas y sagas. Se guardan en `summary_es`.
- **Los primeros 50 juegos** (id 1 a 50) se escribieron a mano.
- Para ordenar por nota, cada nota se mezcla con una nota neutral de 75 según cuántas reseñas tiene detrás, y las de jugadores de Steam se ajustan porque suelen ser más altas que las de la crítica.

## Despliegue

- **Render** (actual): servicio web de Node con `npm install` y `npm start` (`render.yaml`), plan gratis. Cada `git push` a `main` publica solo. El aviso de `.github/workflows/despertar.yml` evita que se apague por inactividad.
- **Servidor propio** (Oracle Cloud Always Free u otro Ubuntu): `oracle/instalar.sh` instala Node, el servicio, HTTPS con Caddy y la actualización automática desde GitHub cada 5 minutos. Uso: `curl -fsSL https://raw.githubusercontent.com/Angets777/catalogo-videojuegos-api/main/oracle/instalar.sh | sudo bash -s -- [dominio]`. Después hay que agregar el dominio nuevo en Firebase.

Si editas `games.json` a mano, ejecuta `npm run sync` para copiar la muestra de datos dentro de `index.html` (la usa la página cuando se abre sin servidor).
