'use strict';

const path = require('path');
const express = require('express');
const games = require('./games.json');

// Los juegos de Steam guardan solo su número; la carátula oficial se arma a partir de él
const steamImages = (appid) => [
  `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appid}/header.jpg`,
  `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/header.jpg`
];
for (const g of games) if (!g.image && g.steam_appid) g.image = steamImages(g.steam_appid);

// Para ordenar por rating se usa una nota ponderada: un 100 % con 3 reseñas
// no debe quedar por encima de un 97 % con 100 000. Los 50 juegos escritos a mano
// (nota de la crítica) cuentan como muy confiables.
const score = (g) => {
  const n = g.reviews === undefined ? 5000 : g.reviews;
  return (g.rating * n + 75 * 200) / (n + 200);
};

const app = express();
app.disable('x-powered-by');
app.set('query parser', 'simple'); // ?a=1 da texto; ?a=1&a=2 da una lista (se usa el primero)

const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 50;
const MAX_PAGE = 100000;
const SORT_FIELDS = ['title', 'year', 'rating', 'reviews'];

// ---------- Utilidades ----------

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Minúsculas y sin tildes: "pokemon" == "Pokémon"
const norm = (value) =>
  String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

function parseInteger(value, name, { min = -Infinity, max = Infinity } = {}) {
  if (!/^-?\d+$/.test(String(value))) {
    throw new ApiError(400, `El parámetro '${name}' debe ser un número entero.`);
  }
  const n = Number(value);
  if (n < min || n > max) {
    const range = max === Infinity ? `mayor o igual a ${min}` : `estar entre ${min} y ${max}`;
    throw new ApiError(400, `El parámetro '${name}' debe ${range}.`);
  }
  return n;
}

function parseNumber(value, name, { min = -Infinity, max = Infinity } = {}) {
  const n = Number(value);
  if (String(value).trim() === '' || Number.isNaN(n) || n < min || n > max) {
    throw new ApiError(400, `El parámetro '${name}' debe ser un número entre ${min} y ${max}.`);
  }
  return n;
}

// Cuenta cuántos juegos hay por cada valor de un campo (string o lista)
function countBy(field) {
  const counts = new Map();
  for (const game of games) {
    const values = Array.isArray(game[field]) ? game[field] : [game[field]];
    for (const v of values) counts.set(v, (counts.get(v) || 0) + 1);
  }
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

// ---------- Middleware ----------

// Muestra en la terminal cada petición que recibe el servidor (no durante npm test)
const LOG_REQUESTS = require.main === module;
app.use((req, res, next) => {
  if (!LOG_REQUESTS) return next();
  const started = Date.now();
  res.on('finish', () => {
    const hora = new Date().toLocaleTimeString('es-CO', { hour12: false });
    console.log(`[${hora}] ${req.method} ${decodeURIComponent(req.originalUrl)} -> ${res.statusCode} (${Date.now() - started} ms)`);
  });
  next();
});

// API de solo lectura: solo GET, HEAD y OPTIONS
app.use((req, res, next) => {
  res.set('Access-Control-Allow-Origin', '*');
  res.set('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');

  if (req.method === 'OPTIONS') return res.sendStatus(204);
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.set('Allow', 'GET, HEAD, OPTIONS');
    return next(new ApiError(405, 'Esta API es de solo consulta: usa GET.'));
  }
  next();
});

// ---------- Rutas ----------

// Frontend: una página estática que consume esta misma API con fetch()
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// Pruebas del backend en el navegador: llaman a esta API en vivo y muestran el resultado
app.get('/pruebas', (req, res) => {
  res.sendFile(path.join(__dirname, 'pruebas.html'));
});

app.get('/api', (req, res) => {
  res.json({
    name: 'API de videojuegos',
    version: '1.0.0',
    endpoints: {
      'GET /': 'Frontend web que consume esta API',
      'GET /pruebas': 'Pruebas del backend que se ejecutan en el navegador',
      'GET /api/games': 'Lista con filtros, orden y paginación',
      'GET /api/games/random': 'Un juego al azar',
      'GET /api/games/:id': 'Detalle de un juego',
      'GET /api/genres': 'Géneros y cantidad de juegos',
      'GET /api/platforms': 'Plataformas y cantidad de juegos',
      'GET /api/developers': 'Desarrolladoras y cantidad de juegos',
      'GET /api/stats': 'Estadísticas generales',
      'GET /health': 'Estado del servicio'
    }
  });
});

app.get('/health', (req, res) => {
  res.json({ status: 'ok', uptime_seconds: Math.round(process.uptime()) });
});

app.get('/api/games', (req, res) => {
  // Si un parámetro viene repetido se usa el primer valor, igual que URLSearchParams.get()
  const query = {};
  for (const [key, value] of Object.entries(req.query)) query[key] = Array.isArray(value) ? value[0] : value;
  const { q, genre, platform, developer, year, year_from, year_to, min_rating, sort } = query;

  const page = query.page === undefined ? 1 : parseInteger(query.page, 'page', { min: 1, max: MAX_PAGE });
  const limit =
    query.limit === undefined
      ? DEFAULT_LIMIT
      : parseInteger(query.limit, 'limit', { min: 1, max: MAX_LIMIT });

  const exactYear = year === undefined ? null : parseInteger(year, 'year', { min: 1950, max: 2100 });
  const from = year_from === undefined ? null : parseInteger(year_from, 'year_from', { min: 1950, max: 2100 });
  const to = year_to === undefined ? null : parseInteger(year_to, 'year_to', { min: 1950, max: 2100 });
  const minRating = min_rating === undefined ? null : parseNumber(min_rating, 'min_rating', { min: 0, max: 100 });

  let sortField = null;
  let sortDir = 1;
  if (sort !== undefined) {
    sortDir = String(sort).startsWith('-') ? -1 : 1;
    sortField = String(sort).replace(/^-/, '');
    if (!SORT_FIELDS.includes(sortField)) {
      throw new ApiError(400, `El parámetro 'sort' debe ser uno de: ${SORT_FIELDS.join(', ')} (con '-' delante para orden descendente).`);
    }
  }

  let results = games.filter((g) => {
    if (q && !norm(`${g.title} ${g.developer} ${g.publisher} ${g.description}`).includes(norm(q))) return false;
    if (genre && !g.genres.some((x) => norm(x) === norm(genre))) return false;
    if (platform && !g.platforms.some((x) => norm(x) === norm(platform))) return false;
    if (developer && norm(g.developer) !== norm(developer)) return false;
    if (exactYear !== null && g.year !== exactYear) return false;
    if (from !== null && g.year < from) return false;
    if (to !== null && g.year > to) return false;
    if (minRating !== null && g.rating < minRating) return false;
    return true;
  });

  if (sortField) {
    results = [...results].sort((a, b) => {
      const key = (g) => (sortField === 'rating' ? score(g) : sortField === 'reviews' ? (g.reviews === undefined ? -1 : g.reviews) : g[sortField]);
      const av = key(a);
      const bv = key(b);
      const cmp = typeof av === 'string' ? av.localeCompare(bv) : av - bv;
      return cmp * sortDir || a.id - b.id;
    });
  }

  const total = results.length;
  const pages = Math.max(1, Math.ceil(total / limit));
  const start = (page - 1) * limit;

  res.json({
    data: results.slice(start, start + limit),
    meta: { total, page, limit, pages }
  });
});

// Debe ir antes de /api/games/:id para que "random" no se interprete como un id
app.get('/api/games/random', (req, res) => {
  res.json({ data: games[Math.floor(Math.random() * games.length)] });
});

app.get('/api/games/:id', (req, res) => {
  const id = parseInteger(req.params.id, 'id', { min: 1 });
  const game = games.find((g) => g.id === id);
  if (!game) throw new ApiError(404, `No existe un juego con id ${id}.`);
  res.json({ data: game });
});

app.get('/api/genres', (req, res) => res.json({ data: countBy('genres') }));
app.get('/api/platforms', (req, res) => res.json({ data: countBy('platforms') }));
app.get('/api/developers', (req, res) => res.json({ data: countBy('developer') }));

app.get('/api/stats', (req, res) => {
  const years = games.map((g) => g.year);
  const byDecade = {};
  for (const g of games) {
    const decade = `${Math.floor(g.year / 10) * 10}s`;
    byDecade[decade] = (byDecade[decade] || 0) + 1;
  }
  const average = games.reduce((sum, g) => sum + g.rating, 0) / games.length;
  const best = games.reduce((a, b) => (b.rating > a.rating ? b : a));

  res.json({
    data: {
      total_games: games.length,
      oldest_year: Math.min(...years),
      newest_year: Math.max(...years),
      average_rating: Math.round(average * 10) / 10,
      top_rated: { id: best.id, title: best.title, rating: best.rating },
      games_by_decade: byDecade
    }
  });
});

// ---------- Errores ----------

app.use((req, res, next) => next(new ApiError(404, `Ruta no encontrada: ${req.method} ${req.path}`)));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const status = err.status || 500;
  if (status === 500) console.error(err);
  res.status(status).json({
    error: { status, message: status === 500 ? 'Error interno del servidor.' : err.message }
  });
});

// ---------- Arranque ----------

if (require.main === module) {
  const port = process.env.PORT || 3000;
  app.listen(port, () => {
    console.log(`API de videojuegos escuchando en http://localhost:${port}`);
    console.log(`Frontend: http://localhost:${port}   Pruebas: http://localhost:${port}/pruebas`);
    console.log('Cada petición que llegue se mostrará aquí. Ctrl + C para apagar el servidor.\n');
  });
}

module.exports = app;
