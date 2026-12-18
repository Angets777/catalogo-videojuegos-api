'use strict';

const path = require('path');
const express = require('express');
// games.json tiene un juego por línea: se lee por partes para no cargar 50 MB de texto de una vez
function loadGames(file) {
  const fs = require('fs');
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.alloc(1 << 20);
  const list = [];
  let rest = '';
  const take = (line) => {
    line = line.trim().replace(/,$/, '');
    if (line && line !== '[' && line !== ']') list.push(JSON.parse(line));
  };
  let n;
  while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
    const lines = (rest + buf.toString('utf8', 0, n)).split('\n');
    rest = lines.pop();
    lines.forEach(take);
  }
  take(rest);
  fs.closeSync(fd);
  return list;
}
const games = loadGames(path.join(__dirname, 'games.json'));

// Los juegos de Steam guardan solo su número; la carátula oficial se arma a partir de él
const steamImages = (appid) => [
  `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appid}/header.jpg`,
  `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/header.jpg`
];
// Los juegos de consola guardan "carpeta/archivo" de su carátula en libretro-thumbnails
const boxartImages = (boxart) => {
  const [repo, file] = [boxart.slice(0, boxart.indexOf('/')), boxart.slice(boxart.indexOf('/') + 1)];
  const enc = encodeURIComponent(file + '.png');
  // GitHub primero: thumbnails.libretro.com rechaza las carátulas pedidas desde otras páginas
  return [
    `https://raw.githubusercontent.com/libretro-thumbnails/${repo}/master/Named_Boxarts/${enc}`,
    `https://thumbnails.libretro.com/${encodeURIComponent(repo.replace(/_/g, ' '))}/Named_Boxarts/${enc}`
  ];
};
// Las carátulas se arman al responder (no se guardan): ahorra mucha memoria con ~90 000 juegos
function withImages(g) {
  if (!g.steam_appid && !g.boxart) return g;
  let image = [].concat(g.image || []);
  if (g.steam_appid && !image.some((u) => /steamstatic/.test(u))) image = [...steamImages(g.steam_appid), ...image];
  if (g.boxart) {
    const box = boxartImages(g.boxart);
    // Steam primero (imagen horizontal); si no, la carátula de la caja antes que las de Wikipedia
    image = image.some((u) => /steamstatic/.test(u)) ? [...image, ...box] : [...box, ...image];
  }
  return { ...g, image };
}

// Índice de búsqueda (texto, abreviaturas y popularidad), calculado una vez
const GameSearch = require('./search.js');
const GameSeries = require('./series.js');
const searchIndex = new Map(games.map((g) => [g, GameSearch.indexGame(g)]));
if (global.gc) global.gc();

// Para ordenar por rating se usa una nota ponderada: un 100 % con 3 reseñas
// no debe quedar por encima de un 97 % con 100 000. Los 50 juegos escritos a mano
// (nota de la crítica) cuentan como muy confiables; Metacritic y Famitsu, bastante;
// una sola nota de VGChartz, poco.
// Cuánta evidencia hay detrás de la nota principal (en "reseñas equivalentes")
const TRUST = { Metacritic: 3000, Famitsu: 2000, VGChartz: 30, Usuarios: 200, Backloggd: 100 };
const trustOf = (g) => {
  const src = g.rating_source || (g.source === 'steam' ? 'Steam' : null);
  if (src === 'Steam') return g.reviews || 0;
  return src ? TRUST[src] || 30 : 5000;
};
const score = (g) => {
  if (g.rating === null || g.rating === undefined) return -1;   // juegos de consola sin valoración
  const n = trustOf(g);
  // Las notas de jugadores en Steam suelen ser más altas que las de la crítica: se ajustan antes de comparar
  const src = g.rating_source || (g.source === 'steam' ? 'Steam' : null);
  const v = src === 'Steam' ? g.rating * 0.85 + 10 : g.rating;
  return (v * n + 75 * 200) / (n + 200);
};

const compression = require('compression');
const app = express();
app.disable('x-powered-by');
// Respuestas comprimidas (gzip): la página y la API pesan de 4 a 8 veces menos por la red
app.use(compression());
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
    const range = max === Infinity ? `ser mayor o igual a ${min}` : `estar entre ${min} y ${max}`;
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
// Buscadores y lectores: pueden leer todo
app.get('/robots.txt', (req, res) => {
  res.type('text/plain').set('Cache-Control', 'public, max-age=86400');
  res.send('User-agent: *\nAllow: /\n');
});

// no-cache: el navegador pregunta siempre si hay una versión nueva (si no cambió, responde 304 sin reenviarla)
app.get('/', (req, res) => {
  res.set('Cache-Control', 'no-cache');
  res.sendFile(path.join(__dirname, 'index.html'));
});

// Pruebas del backend en el navegador: llaman a esta API en vivo y muestran el resultado
app.get('/search.js', (req, res) => {
  res.set('Cache-Control', 'no-cache');
  res.sendFile(path.join(__dirname, 'search.js'));
});

// Tipografía de la página (Archivo, licencia SIL OFL), servida desde el propio servidor
app.use('/fonts', express.static(path.join(__dirname, 'fonts'), { maxAge: '30d', immutable: true }));
// Módulo de cuentas (Firebase empaquetado): se pide después de pintar la página
app.use('/vendor', express.static(path.join(__dirname, 'vendor'), { maxAge: '1h' }));

app.get('/series.js', (req, res) => {
  res.set('Cache-Control', 'no-cache');
  res.sendFile(path.join(__dirname, 'series.js'));
});

app.get('/pruebas', (req, res) => {
  res.sendFile(path.join(__dirname, 'pruebas.html'));
});

app.get('/api', (req, res) => {
  res.json({
    name: 'API de JETAXX',
    version: '1.0.0',
    endpoints: {
      'GET /': 'Frontend web que consume esta API',
      'GET /pruebas': 'Pruebas del backend que se ejecutan en el navegador',
      'GET /api/games': 'Lista con filtros, orden y paginación',
      'GET /api/games/random': 'Un juego al azar',
      'GET /api/games/:id': 'Detalle de un juego',
      'GET /api/games/:id/media': 'Capturas, tráilers y precio en Steam de un juego',
      'GET /api/series': 'Sagas (Zelda, Final Fantasy...) con cantidad de juegos',
      'GET /api/series/:slug': 'Datos de una saga; sus juegos con GET /api/games?series=slug',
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

// Posición de cada juego en cada orden posible (se calcula la primera vez que se pide)
const sortRanks = new Map();
function sortRank(field, dir) {
  const key = `${field}:${dir}`;
  if (sortRanks.has(key)) return sortRanks.get(key);
  const keyOf = (g) => (field === 'rating' ? score(g) : field === 'reviews' ? (g.reviews === undefined ? -1 : g.reviews) : g[field]);
  const keyed = games.map((g) => [keyOf(g), g]);
  const collator = new Intl.Collator('es');
  keyed.sort(([av, a], [bv, b]) => {
    // Los juegos sin dato (por ejemplo sin año) van al final, en cualquier sentido
    if (av === null || av === undefined || bv === null || bv === undefined) {
      const an = av === null || av === undefined;
      const bn = bv === null || bv === undefined;
      return an === bn ? a.id - b.id : an ? 1 : -1;
    }
    const cmp = typeof av === 'string' ? collator.compare(av, bv) : av - bv;
    return cmp * dir || a.id - b.id;
  });
  // Int32Array por posición del juego en el catálogo: mucho menos memoria que un Map por cada orden
  const rank = new Int32Array(games.length);
  keyed.forEach(([, g], i) => { rank[gameIndex.get(g)] = i; });
  sortRanks.set(key, rank);
  return rank;
}
const gameIndex = new Map(games.map((g, i) => [g, i]));
const sortedLists = new Map();
function sortedList(field, dir) {
  const key = `${field}:${dir}`;
  if (!sortedLists.has(key)) {
    const rank = sortRank(field, dir);
    const list = new Array(games.length);
    games.forEach((g, i) => { list[rank[i]] = g; });
    sortedLists.set(key, list);
  }
  return sortedLists.get(key);
}
// norm() con memoria: géneros, plataformas y empresas se repiten miles de veces
const normCache = new Map();
const normed = (v) => {
  let r = normCache.get(v);
  if (r === undefined) { r = norm(v); normCache.set(v, r); }
  return r;
};

const resultsCache = new Map();

app.get('/api/games', (req, res) => {
  // Si un parámetro viene repetido se usa el primer valor, igual que URLSearchParams.get()
  const query = {};
  for (const [key, value] of Object.entries(req.query)) query[key] = Array.isArray(value) ? value[0] : value;
  const { q, genre, platform, developer, company, series, year, year_from, year_to, min_rating, sort } = query;
  if (series !== undefined && !GameSeries.bySlug.has(series)) {
    throw new ApiError(400, `No existe la saga '${series}'. Consulta GET /api/series.`);
  }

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

  // Los datos no cambian mientras el servidor corre: la misma búsqueda (cualquier página) sale de memoria
  const cacheKey = JSON.stringify([q, genre, platform, developer, company, series, exactYear, from, to, minRating, sortField, sortDir]);
  let results = resultsCache.get(cacheKey);
  if (results) {
    resultsCache.delete(cacheKey);
    resultsCache.set(cacheKey, results); // la más usada queda al final
  } else {
    results = computeResults();
    if (results.length < 20000) {
      if (resultsCache.size >= 300) resultsCache.delete(resultsCache.keys().next().value);
      resultsCache.set(cacheKey, results);
    }
  }
  function computeResults() {
  const nGenre = genre && norm(genre);
  const nPlatform = platform && norm(platform);
  const nDeveloper = developer && norm(developer);
  const nCompany = company && norm(company);
  const filtered = Boolean(genre || platform || developer || company || series || exactYear !== null || from !== null || to !== null || minRating !== null);
  let results = !filtered ? games : games.filter((g) => {
    if (genre && !g.genres.some((x) => normed(x) === nGenre)) return false;
    if (platform && !g.platforms.some((x) => normed(x) === nPlatform)) return false;
    if (developer && normed(g.developer) !== nDeveloper) return false;
    if (company && normed(g.developer) !== nCompany && normed(g.publisher) !== nCompany) return false;
    if (series && !SERIES_IDS.get(series).has(g.id)) return false;
    if (exactYear !== null && g.year !== exactYear) return false;
    if (from !== null && (g.year === null || g.year < from)) return false;
    if (to !== null && (g.year === null || g.year > to)) return false;
    if (minRating !== null && (g.rating === null || g.rating < minRating)) return false;
    return true;
  });

  // Búsqueda por texto o abreviatura ("gta", "cod", "botw"); sin orden elegido, lo más relevante primero
  if (q) {
    const scored = [];
    const match = GameSearch.compile(q);
    for (const g of results) {
      const ix = searchIndex.get(g);
      const r = match(ix);
      if (r) scored.push([r, g, r - ix.popularity]);
    }
    // Si la búsqueda es una sigla conocida (gta, botw), se quitan las casuales
    const strongest = scored.reduce((m, x) => Math.max(m, x[2]), 0);
    const kept = strongest >= 120 ? scored.filter((x) => x[2] >= 80) : scored;
    if (!sortField) kept.sort((a, b) => b[0] - a[0]);
    results = kept.map((x) => x[1]);
  }

  if (sortField) {
    // Orden precalculado de todo el catálogo: sin filtros se usa tal cual; con filtros, ordenar es comparar dos números
    const rank = sortRank(sortField, sortDir);
    results = results === games ? sortedList(sortField, sortDir)
      : results.map((g) => [rank[gameIndex.get(g)], g]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  }

  return results;
  }
  const total = results.length;
  const pages = Math.max(1, Math.ceil(total / limit));
  const start = (page - 1) * limit;

  res.json({
    data: results.slice(start, start + limit).map(withImages),
    meta: { total, page, limit, pages }
  });
});

// Debe ir antes de /api/games/:id para que "random" no se interprete como un id
app.get('/api/games/random', (req, res) => {
  res.json({ data: withImages(games[Math.floor(Math.random() * games.length)]) });
});

// ---------- Capturas, tráilers y precio ----------
// Steam: se consulta su API pública desde el servidor (el navegador no puede por CORS).
// Switch: capturas de la eShop guardadas en media-switch.json (se carga la primera vez).
let switchMedia = null;
const mediaCache = new Map();
const ESHOP = (h) => `https://img-eshop.cdn.nintendo.net/i/${h}.jpg`;

async function steamDetails(appid) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const url = `https://store.steampowered.com/api/appdetails?appids=${appid}&cc=co&l=spanish`;
    const res = await fetch(url, { signal: controller.signal, headers: { 'User-Agent': 'JETAXX/1.0' } });
    if (!res.ok) return null;
    const body = await res.json();
    const entry = body && body[appid];
    return entry && entry.success ? entry.data : null;
  } catch (err) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function steamMedia(data) {
  const out = { screenshots: [], videos: [], price: null };
  if (!data) return out;
  out.screenshots = (data.screenshots || []).slice(0, 10).map((s) => ({ thumb: s.path_thumbnail, full: s.path_full }));
  // Steam pone primero los videos más nuevos, que suelen ser de expansiones o del modo en línea
  // (en GTA V, todos los primeros son de GTA Online): se prefieren los tráileres del juego en sí
  const rank = (m) => {
    const n = String(m.name || '');
    let r = 0;
    if (/\b(online|dlc|update|actualizaci|season|temporada|pass|expansion|expansión|pack|bundle|soundtrack|esrb|pegi|usk|cero)\b/i.test(n)) r += 10;
    if (/\b(launch|official|oficial|story|historia|reveal|announce|gameplay|trailer|tráiler)\b/i.test(n)) r -= 3;
    return r;
  };
  const movies = (data.movies || []).map((m, i) => [rank(m), i, m]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);
  out.videos = movies.slice(0, 3).map((m) => ({
    title: m.name,
    poster: m.thumbnail,
    mp4: (m.mp4 && (m.mp4.max || m.mp4['480'])) || null,
    webm: (m.webm && (m.webm.max || m.webm['480'])) || null,
    hls: m.hls_h264 || null
  })).filter((v) => v.mp4 || v.webm || v.hls);
  if (data.is_free) out.price = { free: true };
  else if (data.price_overview) {
    const p = data.price_overview;
    out.price = { currency: p.currency, final: p.final_formatted, initial: p.initial_formatted, discount: p.discount_percent || 0 };
  }
  return out;
}

// Videos de YouTube: se lee la primera respuesta de la búsqueda (sin clave de API)
const ytCache = new Map();
async function youtubeVideo(query) {
  if (ytCache.has(query)) return ytCache.get(query);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  let found = null;
  let ok = false;
  try {
    const res = await fetch(`https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&hl=es`, {
      signal: controller.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', 'Accept-Language': 'es-CO,es;q=0.9,en;q=0.8', Cookie: 'CONSENT=YES+1; SOCS=CAI' }
    });
    if (res.ok) {
      ok = true;
      found = parseYoutube(await res.text());
    }
  } catch (err) { /* sin conexión o sin respuesta: se intenta otra vez más tarde */ } finally {
    clearTimeout(timer);
  }
  if (ok) {
    if (ytCache.size > 3000) ytCache.delete(ytCache.keys().next().value);
    ytCache.set(query, found);
  }
  return found;
}
function parseYoutube(html) {
  const re = /"videoRenderer":\{"videoId":"([\w-]{11})"/g;
  let m;
  while ((m = re.exec(html))) {
    const chunk = html.slice(m.index, m.index + 4000);
    if (/"badges":\[\{"metadataBadgeRenderer":\{"style":"BADGE_STYLE_TYPE_LIVE_NOW"/.test(chunk)) continue;
    const t = chunk.match(/"title":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"/);
    let title = null;
    try { title = t ? JSON.parse(`"${t[1]}"`) : null; } catch (e) { title = null; }
    return { id: m[1], title };
  }
  return null;
}
// Capturas reales del juego en libretro (Named_Snaps y Named_Titles); si no existen, el navegador las quita
const snapImages = (boxart) => {
  const [repo, file] = [boxart.slice(0, boxart.indexOf('/')), boxart.slice(boxart.indexOf('/') + 1)];
  const enc = encodeURIComponent(file + '.png');
  return ['Named_Snaps', 'Named_Titles'].map((dir) => {
    const u = `https://raw.githubusercontent.com/libretro-thumbnails/${repo}/master/${dir}/${enc}`;
    return { thumb: u, full: u };
  });
};
let aliasesOf = null;
// Tráileres oficiales elegidos a mano cuando la tienda no tiene uno del juego principal
const TRAILERS = {
  85255: { youtube: 'QkkoHAzjnUs', title: 'Grand Theft Auto V: tráiler oficial (Rockstar Games)' }
};

app.get('/api/games/:id/media', async (req, res, next) => {
  try {
    const id = parseInteger(req.params.id, 'id', { min: 1, max: 99999999 });
    const game = findGame(id);
    if (!game) throw new ApiError(404, `No existe un juego con id ${id}.`);
    if (mediaCache.has(id)) return res.json({ data: mediaCache.get(id) });
    let media = { screenshots: [], videos: [], price: null, source: null };
    let complete = true;
    if (game.steam_appid) {
      const details = await steamDetails(game.steam_appid);
      complete = details !== null; // si Steam no respondió, no se guarda en caché para reintentar luego
      if (details) media = { ...steamMedia(details), source: 'Steam' };
    }
    if (!media.screenshots.length) {
      if (!switchMedia) {
        try { switchMedia = JSON.parse(require('fs').readFileSync(path.join(__dirname, 'media-switch.json'), 'utf8')); } catch (e) { switchMedia = {}; }
      }
      if (!aliasesOf) {
        aliasesOf = new Map();
        for (const [a, b] of ALIASES) { if (!aliasesOf.has(b)) aliasesOf.set(b, []); aliasesOf.get(b).push(a); }
      }
      const hashes = [game.id, ...(aliasesOf.get(game.id) || [])].map((k) => switchMedia[k]).find(Boolean);
      if (hashes) media = { ...media, screenshots: hashes.map((h) => ({ thumb: ESHOP(h), full: ESHOP(h) })), source: 'Nintendo eShop' };
    }
    if (!media.screenshots.length && game.boxart) media = { ...media, screenshots: snapImages(game.boxart), source: 'libretro' };
    media.trailer_search = `https://www.youtube.com/results?search_query=${encodeURIComponent(`${game.title} ${game.platforms[0] || ''} trailer`)}`;
    const fixed = TRAILERS[game.id];
    if (fixed) media.videos = [{ ...fixed, poster: `https://i.ytimg.com/vi/${fixed.youtube}/hqdefault.jpg`, kind: 'trailer' }, ...media.videos].slice(0, 3);
    // Sin tráiler de la tienda: un gameplay de YouTube
    if (!media.videos.length) {
      const yt = await youtubeVideo(`${game.title} ${game.platforms[0] || ''} gameplay`);
      if (yt) media.videos = [{ youtube: yt.id, title: yt.title, poster: `https://i.ytimg.com/vi/${yt.id}/hqdefault.jpg`, kind: 'gameplay' }];
      else complete = false;
    }
    if (complete) {
      if (mediaCache.size > 2000) mediaCache.delete(mediaCache.keys().next().value);
      mediaCache.set(id, media);
    }
    res.json({ data: media });
  } catch (err) {
    next(err);
  }
});

// Fichas que se unieron a otra: su id antiguo lleva a la ficha que quedó
let ALIASES = new Map();
try {
  ALIASES = new Map(Object.entries(JSON.parse(require('fs').readFileSync(path.join(__dirname, 'aliases.json'), 'utf8'))).map(([a, b]) => [Number(a), b]));
} catch (e) { /* sin alias */ }
const findGame = (id) => byId.get(id) || byId.get(ALIASES.get(id));

app.get('/api/games/:id', (req, res) => {
  const id = parseInteger(req.params.id, 'id', { min: 1, max: 99999999 });
  const game = findGame(id);
  if (!game) throw new ApiError(404, `No existe un juego con id ${id}.`);
  res.json({ data: withImages(game) });
});

const COUNTS = { genres: countBy('genres'), platforms: countBy('platforms') };

// ---------- Sagas ----------
// Qué juegos pertenecen a cada saga (por el título), calculado una vez
const SERIES_IDS = new Map(GameSeries.LIST.map((s) => [s.slug, new Set()]));
for (const g of games) {
  for (const s of GameSeries.LIST) if (GameSeries.inSeries(g.title, s.slug)) SERIES_IDS.get(s.slug).add(g.id);
}
const byId = new Map(games.map((g) => [g.id, g]));
const SERIES = GameSeries.LIST.map((s) => {
  const list = [...SERIES_IDS.get(s.slug)].map((id) => byId.get(id));
  const years = list.map((g) => g.year).filter(Boolean);
  const best = list.filter((g) => g.rating !== null && g.rating !== undefined).sort((a, b) => score(b) - score(a))[0];
  return {
    slug: s.slug,
    name: s.name,
    count: list.length,
    first_year: years.length ? Math.min(...years) : null,
    last_year: years.length ? Math.max(...years) : null,
    platforms: new Set(list.flatMap((g) => g.platforms)).size,
    top_game: best ? (({ id, title, rating, image, steam_appid, platforms, genres }) => ({ id, title, rating, image, steam_appid, platforms, genres }))(withImages(best)) : null
  };
}).filter((s) => s.count > 0).sort((a, b) => b.count - a.count);

app.get('/api/series', (req, res) => res.json({ data: SERIES }));
app.get('/api/series/:slug', (req, res) => {
  const s = SERIES.find((x) => x.slug === req.params.slug);
  if (!s) throw new ApiError(404, `No existe la saga '${req.params.slug}'.`);
  res.json({ data: s });
});
app.get('/api/genres', (req, res) => res.json({ data: COUNTS.genres }));
app.get('/api/platforms', (req, res) => res.json({ data: COUNTS.platforms }));
let DEVELOPERS = null; // se calcula una sola vez
app.get('/api/developers', (req, res) => res.json({ data: DEVELOPERS || (DEVELOPERS = countBy('developer')) }));

// Las estadísticas no cambian: se calculan una vez
const STATS = (() => {
  const years = games.map((g) => g.year).filter((y) => y !== null && y !== undefined);
  const rated = games.filter((g) => g.rating !== null && g.rating !== undefined);
  const byDecade = {};
  for (const y of years) {
    const decade = `${Math.floor(y / 10) * 10}s`;
    byDecade[decade] = (byDecade[decade] || 0) + 1;
  }
  const byPlatform = {};
  for (const g of games) for (const p of g.platforms) byPlatform[p] = (byPlatform[p] || 0) + 1;
  const best = rated.reduce((a, b) => (score(b) > score(a) ? b : a));
  return {
    total_games: games.length,
    rated_games: rated.length,
    platforms: Object.keys(byPlatform).length,
    oldest_year: years.reduce((a, b) => Math.min(a, b)),
    newest_year: years.reduce((a, b) => Math.max(a, b)),
    average_rating: Math.round((rated.reduce((sum, g) => sum + g.rating, 0) / rated.length) * 10) / 10,
    top_rated: { id: best.id, title: best.title, rating: best.rating },
    games_by_decade: byDecade
  };
})();

app.get('/api/stats', (req, res) => res.json({ data: STATS }));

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
    console.log(`JETAXX: API de videojuegos escuchando en http://localhost:${port}`);
    console.log(`Frontend: http://localhost:${port}   Pruebas: http://localhost:${port}/pruebas`);
    console.log('Cada petición que llegue se mostrará aquí. Ctrl + C para apagar el servidor.\n');
    // Deja listos los órdenes que más usa la página, para que la primera visita no espere
    setTimeout(() => {
      for (const [f, d] of [['rating', -1], ['year', -1], ['reviews', -1], ['title', 1]]) sortedList(f, d);
      DEVELOPERS = DEVELOPERS || countBy('developer');
    }, 200);
  });
}

module.exports = app;
module.exports.parseYoutube = parseYoutube;
