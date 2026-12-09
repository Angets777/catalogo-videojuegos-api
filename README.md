# Catálogo de videojuegos: API REST de consulta

API REST de solo consulta (GET) sobre 25 894 videojuegos, con una página web que la consulta. Hecha con Node.js y Express.

- **Backend:** `server.js`, con los datos en `games.json`.
- **Frontend:** `index.html`, que consulta la API con `fetch()`.
- **Pruebas:** `/pruebas` en el navegador y `npm test` en la terminal.

## Ejecutar en local

```bash
npm install
npm start      # http://localhost:3000
npm test       # 22 pruebas automáticas
```

## Endpoints

| Ruta | Descripción |
| --- | --- |
| `GET /api/games` | Lista con filtros (`q`, `genre`, `platform`, `developer`, `year`, `year_from`, `year_to`, `min_rating`), orden (`sort`) y paginación (`page`, `limit`) |
| `GET /api/games/:id` | Un juego |
| `GET /api/games/random` | Un juego al azar |
| `GET /api/genres` | Géneros con cantidad de juegos |
| `GET /api/platforms` | Plataformas con cantidad de juegos |
| `GET /api/developers` | Desarrolladoras con cantidad de juegos |
| `GET /api/stats` | Estadísticas del catálogo |
| `GET /health` | Estado del servidor |

Ejemplo: `/api/games?genre=rpg&sort=-rating&limit=5`

Los errores responden con el código HTTP correspondiente (400, 404 o 405) y un JSON como `{ "error": { "status": 404, "message": "No existe un juego con id 999999." } }`.

## Imágenes de los juegos

Cada juego muestra una portada ilustrada que la página dibuja según su género, con las iniciales y el año. Para usar una imagen propia, agrega el campo `image` al juego en `games.json` con la dirección de la imagen y ejecuta `npm run sync`:

```json
"image": "https://ejemplo.com/portada.jpg"
```

Si la imagen no carga, la página vuelve a mostrar la portada ilustrada. `image` también puede ser una lista de direcciones: se prueban en orden.

38 de los 50 juegos usan la imagen oficial de su página en Steam. Los otros 12, que no están en Steam, intentan cargar la carátula de su artículo en Wikipedia. Las imágenes pertenecen a sus respectivos dueños y se enlazan desde esos sitios, sin copiarse al proyecto. Si alguna no carga, se muestra la portada ilustrada.

## Origen de los datos

- **Los primeros 50 juegos** (id 1 a 50) se escribieron a mano; su `rating` es una nota de referencia cercana a la de la crítica.
- **Los otros 25 844** (id 51 en adelante) son todos los juegos de la tienda de Steam del conjunto de datos [Steam Store Games](https://www.kaggle.com/datasets/nikdavis/steam-store-games) de Nik Davis (licencia CC BY 4.0, datos hasta mayo de 2019). Se quitaron programas que no son juegos, contenido sexual y juegos que ya estaban en el catálogo. Su carátula oficial se arma con su número de Steam (`steam_appid`), y `reviews` es su cantidad de reseñas. Para ordenar por rating se usa una nota ponderada por la cantidad de reseñas, y `sort=-reviews` ordena por popularidad. Su `rating` es el porcentaje de reseñas positivas de los usuarios de Steam, su descripción se genera en español a partir de sus datos y llevan `"source": "steam"`.

## Despliegue

- **Render:** servicio web de Node con `npm install` y `npm start` (está en `render.yaml`). Ahí funcionan la API, la página y las pruebas.
- **GitHub Pages:** publica solo la página. Como Pages no ejecuta Node, la página descarga `games.json` y aplica los mismos filtros y resultados que la API.

Si editas `games.json`, ejecuta `npm run sync` para copiar los datos dentro de `index.html`.

Los ratings son valores de referencia aproximados, no datos oficiales.
