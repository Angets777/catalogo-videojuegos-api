# JETAXX: catálogo de videojuegos

API REST de solo consulta (GET) sobre 88 186 videojuegos de PC y 34 consolas, con una página web que la consulta. Hecha con Node.js y Express.

- **Backend:** `server.js`, con los datos en `games.json`.
- **Frontend:** `index.html`, que consulta la API con `fetch()`. Tiene portada con destacados, sección Explorar con filtros, Consolas, Los 100 mejores y una ficha por juego (`#/juego/7`). La tipografía (Archivo, licencia SIL OFL) está en `fonts/`.
- **Pruebas:** `/pruebas` en el navegador y `npm test` en la terminal.

## Ejecutar en local

```bash
npm install
npm start      # http://localhost:3000
npm test       # 29 pruebas automáticas
```

## Endpoints

| Ruta | Descripción |
| --- | --- |
| `GET /api/games` | Lista con filtros (`q`, `genre`, `platform`, `developer`, `company`, `series`, `year`, `year_from`, `year_to`, `min_rating`), orden (`sort`) y paginación (`page`, `limit`) |
| `GET /api/games/:id` | Un juego |
| `GET /api/games/:id/media` | Capturas, tráiler y precio en Steam (consultados en vivo) o capturas de la eShop de Switch |
| `GET /api/series` | Sagas con cantidad de juegos y años |
| `GET /api/series/:slug` | Una saga (`zelda`, `final-fantasy`...); sus juegos con `/api/games?series=zelda` |
| `GET /api/games/random` | Un juego al azar |
| `GET /api/genres` | Géneros con cantidad de juegos |
| `GET /api/platforms` | Plataformas con cantidad de juegos |
| `GET /api/developers` | Desarrolladoras con cantidad de juegos |
| `GET /api/stats` | Estadísticas del catálogo |
| `GET /health` | Estado del servidor |

Ejemplo: `/api/games?genre=rpg&sort=-rating&limit=5`

Los errores responden con el código HTTP correspondiente (400, 404 o 405) y un JSON como `{ "error": { "status": 404, "message": "No existe un juego con id 999999." } }`.

## Notas

- La lista de Metacritic no dice la plataforma: la nota se deja solo en la versión cuya fecha de lanzamiento coincide (según VGChartz) y, si empatan, en la de mejor crítica.
- Famitsu solo se muestra en las plataformas que la revista calificó.
- Las fichas repetidas (mismo título y misma plataforma) se unieron en una.
- Para ordenar, cada nota se mezcla con una nota neutral de 75 según cuántas reseñas tenga detrás.

## Mi colección

Los botones «Quiero jugarlo», «Lo he jugado» y «Favorito» guardan los juegos en el navegador (`localStorage`), sin cuentas.

## Imágenes de los juegos

Cada juego muestra una portada ilustrada que la página dibuja según su género, con las iniciales y el año. Para usar una imagen propia, agrega el campo `image` al juego en `games.json` con la dirección de la imagen y ejecuta `npm run sync`:

```json
"image": "https://ejemplo.com/portada.jpg"
```

Si la imagen no carga, la página vuelve a mostrar la portada ilustrada. `image` también puede ser una lista de direcciones: se prueban en orden.

38 de los 50 juegos usan la imagen oficial de su página en Steam. Los otros 12, que no están en Steam, intentan cargar la carátula de su artículo en Wikipedia. Las imágenes pertenecen a sus respectivos dueños y se enlazan desde esos sitios, sin copiarse al proyecto. Si alguna no carga, se muestra la portada ilustrada.

## Búsqueda por abreviatura

El parámetro `q` entiende abreviaturas: `gta` (Grand Theft Auto), `cod` (Call of Duty), `tlou`, `botw`, `ff7`, `smash`, `kh`, `gta sa`, `mario n64`… Salen de las iniciales de cada título (con números y romanos: `ff7` = `ffvii`) y de una lista de abreviaturas populares en `search.js`, que comparten el servidor y la página. Sin un orden elegido, los resultados van por relevancia.

## Origen de los datos

- **Switch y Switch 2** (`"source": "switch"`, 19 098 juegos): catálogo de la eShop de Nintendo en español de [titledb](https://github.com/blawar/titledb), con su imagen oficial y su descripción. Los de Switch 2 se reconocen por su código (empieza por 04) y por las ediciones "Nintendo Switch 2 Edition".
- **PS4, PS5, Xbox One y Xbox Series X/S** (`"source": "moderna"`, 2 932 juegos con carátula): conjunto de datos VGChartz 2024, con carátula, ventas y nota de la crítica.
- **Valoraciones externas** (`ratings`): Metacritic ("Best Games of All Time", 13 834 juegos), VGChartz (nota sobre 10) y Famitsu (los juegos con 40/40 y 39/40, según Wikipedia). `rating` es la nota principal sobre 100 y `rating_source` dice de dónde sale. Las notas de Metacritic se asignan por título, así que un juego que salió en varias consolas recibe la misma nota en todas.
- **Ventas** (`sales`, `sales_jp`): millones de copias según VGChartz.
- **Los juegos de consola** (`"source": "consola"`, unos 40 000 de 28 consolas: NES, Super Nintendo, Nintendo 64, GameCube, Wii, Wii U, Game Boy, Game Boy Color, Game Boy Advance, Nintendo DS, Nintendo 3DS, Virtual Boy, PlayStation 1, 2 y 3, PSP, PS Vita, Xbox, Xbox 360, Sega Genesis, Master System, Saturn, Dreamcast, Game Gear, Atari 2600, TurboGrafx-16, Neo Geo Pocket Color y WonderSwan Color) salen de [libretro-thumbnails](https://github.com/libretro-thumbnails), que tiene la carátula escaneada de cada uno, y de [libretro-database](https://github.com/libretro/libretro-database) (año, género y empresas cuando existen). El campo `boxart` dice dónde está su carátula. No tienen valoración (`rating: null`) y algunos no tienen año (`year: null`).
- **Los primeros 50 juegos** (id 1 a 50) se escribieron a mano; su `rating` es una nota de referencia cercana a la de la crítica.
- **Los otros 25 844** (id 51 en adelante) son todos los juegos de la tienda de Steam del conjunto de datos [Steam Store Games](https://www.kaggle.com/datasets/nikdavis/steam-store-games) de Nik Davis (licencia CC BY 4.0, datos hasta mayo de 2019). Se quitaron programas que no son juegos, contenido sexual y juegos que ya estaban en el catálogo. Su carátula oficial se arma con su número de Steam (`steam_appid`), y `reviews` es su cantidad de reseñas. Para ordenar por rating se usa una nota ponderada por la cantidad de reseñas, y `sort=-reviews` ordena por popularidad. Su `rating` es el porcentaje de reseñas positivas de los usuarios de Steam, su descripción se genera en español a partir de sus datos y llevan `"source": "steam"`.

## Despliegue

- **Render:** servicio web de Node con `npm install` y `npm start` (está en `render.yaml`). Ahí funcionan la API, la página y las pruebas.
- **GitHub Pages:** publica solo la página. Como Pages no ejecuta Node, la página descarga `games.json` y aplica los mismos filtros y resultados que la API.

Si editas `games.json`, ejecuta `npm run sync` para copiar los datos dentro de `index.html`.

Los ratings son valores de referencia aproximados, no datos oficiales.
