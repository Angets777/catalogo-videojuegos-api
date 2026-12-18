'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('./server');

let server;
let base;

test.before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => {
  if (server.closeAllConnections) server.closeAllConnections();
  server.close();
});

async function request(path, options) {
  const res = await fetch(base + path, options);
  return { status: res.status, headers: res.headers, body: await res.json() };
}

test('GET / sirve el frontend HTML', async () => {
  const res = await fetch(base + '/');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.match(await res.text(), /JETAXX/);
});

test('la tipografía de la página se sirve desde el propio servidor', async () => {
  const res = await fetch(`${base}/fonts/archivo-latin.woff2`);
  assert.equal(res.status, 200);
  assert.ok((await res.arrayBuffer()).byteLength > 10000);
});

test('index.html incluye los juegos escritos a mano de games.json', async () => {
  const html = await (await fetch(base + '/')).text();
  const match = html.match(/<script id="games-data" type="application\/json">([\s\S]*?)<\/script>/);
  assert.ok(match, 'no se encontró el bloque games-data');
  assert.deepEqual(JSON.parse(match[1]), JSON.parse(require('fs').readFileSync(require('path').join(__dirname, 'games.json'), 'utf8')).filter((g) => !g.source));
});

test('GET /pruebas sirve la página de pruebas', async () => {
  const res = await fetch(base + '/pruebas');
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Pruebas del backend/);
});

test('GET /api describe los endpoints', async () => {
  const { status, body } = await request('/api');
  assert.equal(status, 200);
  assert.ok(body.endpoints['GET /api/games']);
});

test('cada juego del catálogo tiene todos sus campos', () => {
  const games = require('./games.json');
  assert.equal(new Set(games.map((g) => g.id)).size, games.length, 'hay ids repetidos');
  for (const g of games) {
    assert.ok(g.title && g.developer && g.publisher && g.description, `faltan textos en el id ${g.id}`);
    // Los juegos de consola pueden no tener año ni valoración (null)
    const okNum = (v, allowNull) => Number.isInteger(v) || (allowNull && v === null);
    const nullable = g.source && g.source !== 'steam';
    assert.ok(okNum(g.year, nullable) && okNum(g.rating, nullable), `year o rating inválido en el id ${g.id}`);
    assert.ok(g.image || g.steam_appid || g.boxart, `sin carátula en el id ${g.id}`);
    assert.ok(g.genres.length > 0 && g.platforms.length > 0, `faltan géneros o plataformas en el id ${g.id}`);
  }
});

test('GET /health responde ok', async () => {
  const { status, body } = await request('/health');
  assert.equal(status, 200);
  assert.equal(body.status, 'ok');
});

test('GET /api/games devuelve la primera página con meta', async () => {
  const { status, body } = await request('/api/games');
  assert.equal(status, 200);
  assert.equal(body.data.length, 10);
  assert.equal(body.meta.page, 1);
  assert.equal(body.meta.limit, 10);
  const total = require('./games.json').length;
  assert.equal(body.meta.total, total);
  assert.equal(body.meta.pages, Math.ceil(total / 10));
});

test('paginación: la última página trae el resto', async () => {
  const total = require('./games.json').length;
  const last = Math.ceil(total / 12);
  const { body } = await request(`/api/games?page=${last}&limit=12`);
  assert.equal(body.data.length, total - (last - 1) * 12);
});

test('filtra por género sin importar mayúsculas', async () => {
  const { body } = await request('/api/games?genre=metroidvania');
  const titles = body.data.map((g) => g.title);
  for (const t of ['Dead Cells', 'Hollow Knight', 'Ori and the Will of the Wisps', 'Super Metroid']) assert.ok(titles.includes(t), t);
  assert.ok(body.data.every((g) => g.genres.some((x) => x.toLowerCase() === 'metroidvania')));
});

test('filtra por plataforma y rating mínimo', async () => {
  const { body } = await request('/api/games?platform=Nintendo%20Switch&min_rating=95');
  assert.ok(body.data.length > 0);
  for (const g of body.data) {
    assert.ok(g.platforms.includes('Nintendo Switch'));
    assert.ok(g.rating >= 95);
  }
});

test('filtra por desarrolladora y rango de años', async () => {
  const { body } = await request('/api/games?developer=fromsoftware&year_from=2015');
  const titles = body.data.map((g) => g.title);
  for (const t of ['Bloodborne', 'Elden Ring', 'Sekiro: Shadows Die Twice']) assert.ok(titles.includes(t), t);
  assert.ok(body.data.every((g) => g.year >= 2015 && /fromsoftware/i.test(g.developer)));
});

test('búsqueda de texto', async () => {
  const { body } = await request('/api/games?q=witcher');
  const titles = body.data.map((g) => g.title);
  assert.ok(titles.includes('The Witcher 3: Wild Hunt'));
  assert.ok(titles.every((t) => /witcher/i.test(t)));
});

test('ordena por rating descendente y por año ascendente', async () => {
  // El orden por rating usa una nota ponderada por la cantidad de reseñas
  const byRating = await request('/api/games?sort=-rating&limit=50');
  const TRUST = { Metacritic: 3000, Famitsu: 2000, VGChartz: 30, Usuarios: 200, Backloggd: 100 };
  const score = (g) => {
    const src = g.rating_source || (g.source === 'steam' ? 'Steam' : null);
    const n = src === 'Steam' ? g.reviews || 0 : src ? TRUST[src] || 30 : 5000;
    const v = src === 'Steam' ? g.rating * 0.85 + 10 : g.rating;
    return (v * n + 75 * 200) / (n + 200);
  };
  const scores = byRating.body.data.map(score);
  assert.deepEqual(scores, [...scores].sort((a, b) => b - a));
  assert.ok(byRating.body.data.every((g) => g.rating >= 85), 'los primeros deben tener buena nota');

  const popular = await request('/api/games?sort=-reviews&limit=5');
  assert.equal(popular.body.data[0].title, 'Counter-Strike: Global Offensive');

  const byYear = await request('/api/games?sort=year&limit=50');
  const years = require('./games.json').map((g) => g.year).filter((y) => y !== null);
  assert.equal(byYear.body.data[0].year, Math.min(...years));
  assert.ok(byYear.body.data.every((g, i, arr) => !i || arr[i - 1].year <= g.year));
});

test('parámetros inválidos devuelven 400', async () => {
  for (const qs of ['limit=0', 'limit=500', 'page=abc', 'year=dos', 'min_rating=200', 'sort=precio']) {
    const { status, body } = await request(`/api/games?${qs}`);
    assert.equal(status, 400, qs);
    assert.equal(body.error.status, 400);
    assert.ok(body.error.message);
  }
});

test('casos límite: página enorme, parámetro repetido y tildes', async () => {
  assert.equal((await request('/api/games?page=999999999999')).status, 400);

  const repeated = await request('/api/games?genre=rpg&genre=fps&limit=50');
  assert.equal(repeated.status, 200);
  assert.ok(repeated.body.data.length > 0);
  assert.ok(repeated.body.data.every((g) => g.genres.includes('RPG')));

  const accents = await request('/api/games?q=' + encodeURIComponent('POKÉMON') + '&limit=5');
  assert.ok(accents.body.meta.total > 10);
  assert.ok(accents.body.data.every((g) => /pok[eé]mon/i.test(g.title)));

  const zero = await request('/api/games/0');
  assert.match(zero.body.error.message, /entre 1 y 99999999/);
  assert.equal((await request('/api/games/123456789012')).status, 400);
});

test('la búsqueda también encuentra por desarrolladora', async () => {
  const { body } = await request('/api/games?q=valve&limit=50');
  assert.ok(body.meta.total > 5);
  assert.ok(body.data.some((g) => g.title === 'Portal 2'));
  assert.ok(body.data.every((g) => /valve/i.test(`${g.title} ${g.developer} ${g.publisher} ${g.description}`)));
});

test('los juegos de Steam traen su carátula oficial', async () => {
  const { body } = await request('/api/games?sort=-reviews&limit=20');
  for (const g of body.data) {
    assert.ok(Array.isArray(g.image) && g.image.length >= 1, g.title);
    assert.match(g.image[0], new RegExp(`/apps/${g.steam_appid}/header\\.jpg$`));
  }
});

test('la búsqueda entiende abreviaturas', async () => {
  const cases = {
    gta: /grand theft auto/i, cod: /call of duty/i, tlou: /the last of us/i, botw: /breath of the wild/i,
    ff7: /final fantasy vii/i, smash: /smash bros/i, pubg: /battlegrounds/i, kh: /kingdom hearts/i, 'gta sa': /san andreas/i
  };
  for (const [q, re] of Object.entries(cases)) {
    const { body } = await request('/api/games?q=' + encodeURIComponent(q) + '&limit=3');
    assert.match(body.data[0].title, re, `"${q}" devolvió primero ${body.data[0] && body.data[0].title}`);
  }
});

test('hay juegos de consolas con su carátula de caja', async () => {
  const { body } = await request('/api/games?platform=Nintendo%2064&q=mario&limit=10');
  assert.ok(body.meta.total > 3);
  for (const g of body.data) assert.match(g.image[0], /Named_Boxarts\/.+\.png$/);
  const plats = (await request('/api/platforms')).body.data.map((p) => p.name);
  for (const p of ['PlayStation 2', 'Game Boy Advance', 'Nintendo DS', 'Super Nintendo', 'Xbox']) assert.ok(plats.includes(p), p);
});

test('hay juegos de PS4, PS5, Xbox One, Series, Switch y Switch 2', async () => {
  for (const p of ['PlayStation 4', 'PlayStation 5', 'Xbox One', 'Xbox Series X/S', 'Nintendo Switch', 'Nintendo Switch 2']) {
    const { body } = await request('/api/games?limit=3&platform=' + encodeURIComponent(p));
    assert.ok(body.meta.total > 10, p);
    assert.ok(body.data.every((g) => Array.isArray(g.image) && g.image.length), p);
  }
  const mk = await request('/api/games?q=' + encodeURIComponent('mario kart world'));
  assert.ok(mk.body.data[0].platforms.includes('Nintendo Switch 2'));
});

test('los juegos de consola traen valoraciones de fuentes externas', async () => {
  const { body } = await request('/api/games?q=' + encodeURIComponent('ghost of tsushima') + '&limit=5');
  const g = body.data.find((x) => x.title === 'Ghost of Tsushima');
  const srcs = g.ratings.map((r) => r.src);
  assert.ok(srcs.includes('Metacritic') && srcs.includes('Famitsu'));
  assert.equal(g.ratings.find((r) => r.src === 'Famitsu').v, 40);
});

test('GET /search.js sirve el módulo de búsqueda', async () => {
  const res = await fetch(base + '/search.js');
  assert.equal(res.status, 200);
  assert.match(await res.text(), /GameSearch/);
});

test('GET /api/games/:id devuelve el juego', async () => {
  const { status, body } = await request('/api/games/7');
  assert.equal(status, 200);
  assert.equal(body.data.title, 'Elden Ring');
});

test('id inexistente da 404 y id inválido da 400', async () => {
  assert.equal((await request('/api/games/999999')).status, 404);
  assert.equal((await request('/api/games/abc')).status, 400);
});

test('GET /api/games/random devuelve un juego', async () => {
  const { status, body } = await request('/api/games/random');
  assert.equal(status, 200);
  assert.ok(body.data.id && body.data.title);
});

test('géneros, plataformas y desarrolladoras traen conteos', async () => {
  for (const path of ['/api/genres', '/api/platforms', '/api/developers']) {
    const { status, body } = await request(path);
    assert.equal(status, 200);
    assert.ok(body.data.length > 0);
    assert.ok(body.data.every((x) => typeof x.name === 'string' && x.count > 0));
  }
});

test('GET /api/stats resume el catálogo', async () => {
  const { body } = await request('/api/stats');
  assert.equal(body.data.total_games, require('./games.json').length);
  assert.ok(body.data.oldest_year <= 1991);
  assert.ok(body.data.platforms >= 25);
  assert.ok(body.data.newest_year >= 2025 && body.data.newest_year <= 2026);
});

test('métodos de escritura devuelven 405', async () => {
  const { status, headers } = await request('/api/games', { method: 'POST' });
  assert.equal(status, 405);
  assert.match(headers.get('allow'), /GET/);
});

test('ruta desconocida devuelve 404 en JSON', async () => {
  const { status, body } = await request('/api/nada');
  assert.equal(status, 404);
  assert.equal(body.error.status, 404);
});

test('un juego con varias versiones tiene una sola ficha y la nota de su versión', async () => {
  const { body } = await request('/api/games?q=' + encodeURIComponent('Grand Theft Auto V') + '&limit=20');
  const gta = body.data.filter((g) => g.title === 'Grand Theft Auto V');
  assert.equal(gta.length, 1);
  const g = gta[0];
  for (const p of ['PC', 'PlayStation 3', 'PlayStation 4', 'PlayStation 5']) assert.ok(g.platforms.includes(p), p);
  const meta = g.ratings.find((r) => r.src === 'Metacritic');
  assert.ok(meta && meta.v >= 90 && meta.plat);
  assert.ok(g.ratings.some((r) => r.src === 'Steam' && r.n > 1000));
  // El id de una ficha unida lleva a la ficha que quedó
  const old = await request('/api/games/55');
  assert.equal(old.status, 200);
  assert.equal(old.body.data.title, 'Grand Theft Auto V');
});

test('hay juegos de 2024 y 2025 con nota', async () => {
  const { body } = await request('/api/games?year_from=2025&min_rating=1&limit=5');
  assert.ok(body.meta.total > 100);
});

test('no hay dos fichas del mismo juego en la misma plataforma', async () => {
  const { body } = await request('/api/games?q=' + encodeURIComponent('ocarina of time') + '&platform=Nintendo%2064&limit=50');
  const same = body.data.filter((g) => g.title === 'The Legend of Zelda: Ocarina of Time');
  assert.equal(same.length, 1);
});

test('GET /api/series lista las sagas y filtra sus juegos', async () => {
  const { status, body } = await request('/api/series');
  assert.equal(status, 200);
  const zelda = body.data.find((s) => s.slug === 'zelda');
  assert.ok(zelda && zelda.count > 20 && zelda.first_year === 1987);
  const one = await request('/api/series/zelda');
  assert.equal(one.body.data.name, 'The Legend of Zelda');
  const list = await request('/api/games?series=zelda&limit=50');
  assert.equal(list.body.meta.total, zelda.count);
  assert.ok(list.body.data.every((g) => /zelda/i.test(g.title)));
  assert.equal((await request('/api/games?series=no-existe')).status, 400);
  assert.equal((await request('/api/series/no-existe')).status, 404);
});

test('el filtro company busca por desarrolladora o distribuidora', async () => {
  const { body } = await request('/api/games?company=FromSoftware&limit=50');
  assert.ok(body.meta.total > 5);
  assert.ok(body.data.every((g) => g.developer === 'FromSoftware' || g.publisher === 'FromSoftware'));
});

test('GET /api/games/:id/media devuelve capturas, video y precio de Steam', async () => {
  const realFetch = global.fetch;
  global.fetch = async (url, opts) => {
    if (String(url).includes('store.steampowered.com/api/appdetails')) {
      return new Response(JSON.stringify({ 1245620: { success: true, data: {
        screenshots: [{ path_thumbnail: 'https://x/t.jpg', path_full: 'https://x/f.jpg' }],
        movies: [{ name: 'Tráiler', thumbnail: 'https://x/m.jpg', mp4: { max: 'https://x/m.mp4' } }],
        price_overview: { currency: 'COP', final_formatted: 'COL$ 119.999', initial_formatted: 'COL$ 239.999', discount_percent: 50 }
      } } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return realFetch(url, opts);
  };
  try {
    const { status, body } = await request('/api/games/7/media');
    assert.equal(status, 200);
    assert.equal(body.data.source, 'Steam');
    assert.equal(body.data.screenshots[0].full, 'https://x/f.jpg');
    assert.equal(body.data.videos[0].mp4, 'https://x/m.mp4');
    assert.equal(body.data.price.discount, 50);
    assert.match(body.data.trailer_search, /youtube\.com/);
  } finally {
    global.fetch = realFetch;
  }
  assert.equal((await request('/api/games/999999/media')).status, 404);
});

test('las capturas de Switch salen de la eShop', async () => {
  const { body } = await request('/api/games?platform=Nintendo%20Switch&q=' + encodeURIComponent('Hollow Knight') + '&limit=5');
  const sw = body.data.find((g) => g.source === 'switch' || g.platforms.includes('Nintendo Switch'));
  assert.ok(sw);
  const media = await request(`/api/games/${sw.id}/media`);
  assert.equal(media.status, 200);
  assert.ok(Array.isArray(media.body.data.screenshots));
});

test('sin tráiler de la tienda, la ficha trae un gameplay de YouTube y capturas de libretro', async () => {
  const realFetch = global.fetch;
  const html = 'var ytInitialData = {"contents":[{"videoRenderer":{"videoId":"abcDEF12345","thumbnail":{},"title":{"runs":[{"text":"Super Metroid \\u0026 gameplay completo"}]}}}]};';
  let asked = '';
  global.fetch = async (url, opts) => {
    if (String(url).includes('youtube.com/results')) { asked = String(url); return new Response(html, { status: 200 }); }
    return realFetch(url, opts);
  };
  try {
    const all = require('./games.json');
    const retro = all.find((g) => g.boxart && !g.steam_appid && /^Super Metroid$/.test(g.title)) || all.find((g) => g.boxart && !g.steam_appid);
    const { status, body } = await request(`/api/games/${retro.id}/media`);
    assert.equal(status, 200);
    assert.match(asked, /gameplay/);
    assert.equal(body.data.videos[0].youtube, 'abcDEF12345');
    assert.equal(body.data.videos[0].title, 'Super Metroid & gameplay completo');
    assert.ok(body.data.screenshots.some((s) => /Named_Snaps/.test(s.full)));
  } finally {
    global.fetch = realFetch;
  }
});

test('el módulo de cuentas se sirve desde /vendor', async () => {
  const res = await fetch(`${base}/vendor/cloud.js`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /javascript/);
  const js = await res.text();
  assert.match(js, /JetaxxCloud/);
});

test('las reglas de Firestore protegen listas y reseñas', () => {
  const rules = require('fs').readFileSync(require('path').join(__dirname, 'firestore.rules'), 'utf8');
  assert.match(rules, /match \/lists\/\{uid\}[\s\S]*?allow read, write: if isMe\(uid\)/);
  assert.match(rules, /in get\(\/databases\/\$\(db\)\/documents\/lists\/\$\(request\.auth\.uid\)\)\.data\.played/);
  assert.match(rules, /d\.score >= 1 && d\.score <= 10/);
});

test('la página no se queda guardada vieja en el navegador', async () => {
  const res = await fetch(`${base}/`);
  assert.equal(res.headers.get('cache-control'), 'no-cache');
});

test('los grandes lanzamientos de 2025 y 2026 están con su año y su nota de Metacritic', async () => {
  const cases = [['Grand Theft Auto VI', 2026, 98], ['Kingdom Come: Deliverance II', 2025, 89], ["Marvel's Wolverine", 2026, 77], ['Pokémon Legends: Z-A', 2025, 78]];
  for (const [title, year, meta] of cases) {
    const { body } = await request('/api/games?q=' + encodeURIComponent(title) + '&limit=5');
    const g = body.data.find((x) => x.title === title);
    assert.ok(g, title);
    assert.equal(g.year, year, title);
    assert.equal(g.rating, meta, title);
    assert.equal(g.rating_source, 'Metacritic', title);
  }
});

test('un mismo juego no sale dos veces aunque la tienda le ponga ™', async () => {
  const { body } = await request('/api/games?q=' + encodeURIComponent('Battlefield V') + '&limit=20');
  assert.equal(body.data.filter((g) => g.title.replace(/[™®]/g, '') === 'Battlefield V').length, 1);
});

test('ordenar todo el catálogo es rápido (orden precalculado)', async () => {
  await request('/api/games?sort=-rating&limit=1');
  const t0 = Date.now();
  for (let i = 0; i < 5; i++) await request('/api/games?sort=-rating&page=' + (i + 1));
  assert.ok(Date.now() - t0 < 500, 'cinco páginas en menos de medio segundo');
});

test('las respuestas van comprimidas con gzip', async () => {
  const res = await fetch(`${base}/api/games?limit=50`, { headers: { 'Accept-Encoding': 'gzip' } });
  assert.equal(res.headers.get('content-encoding'), 'gzip');
});

test('la búsqueda entiende siglas de consola y números como en el título', async () => {
  const n64 = await request('/api/games?q=' + encodeURIComponent('mario n64') + '&limit=5');
  assert.equal(n64.body.data[0].title, 'Super Mario 64');
  assert.ok(n64.body.data.every((g) => g.platforms.includes('Nintendo 64')));
  const cod4 = await request('/api/games?q=' + encodeURIComponent('call of duty 4') + '&limit=10');
  assert.ok(cod4.body.data.every((g) => /\b(4|iv)\b/i.test(g.title)), 'un 4 de PlayStation 4 no cuenta');
  const gta6 = await request('/api/games?q=' + encodeURIComponent('gta 6') + '&limit=3');
  assert.equal(gta6.body.data[0].title, 'Grand Theft Auto VI');
  const ff7 = await request('/api/games?q=' + encodeURIComponent('ff7 ps1') + '&limit=10');
  assert.ok(ff7.body.data.every((g) => !/viii/i.test(g.title) && g.platforms.includes('PlayStation')));
});

test('las descripciones están en español (el texto de tienda en inglés va aparte como sinopsis original)', () => {
  const all = require('./games.json');
  const EN = /\b(the|and|you|your|with|of|is|are|to|in|for|this|game|play|world|will|can|an|on|from|be|it|that|as|at|by)\b/gi;
  const ES = /\b(el|la|los|las|y|de|en|un|una|que|con|por|para|es|del|se|su|sus|juego|al|lo|como|más)\b/gi;
  const english = all.filter((g) => {
    const d = g.description || '';
    const en = (d.match(EN) || []).length;
    const es = (d.match(ES) || []).length;
    return en >= 8 && en > es;
  });
  assert.ok(english.length < 20, `${english.length} descripciones parecen estar en inglés`);
  const mk = all.find((g) => g.title === 'Mario Kart World');
  assert.match(mk.description, /Lánzate a la carretera/);
});

test('las sinopsis se publican en español y ningún juego trae la versión en inglés', () => {
  const all = require('./games.json');
  assert.equal(all.filter((g) => g.summary_en).length, 0);
  assert.ok(all.filter((g) => g.summary_es).length > 20000);
  const botw = all.find((g) => g.id === 1);
  assert.match(botw.summary_es, /Breath of the Wild/, 'los nombres de los juegos no se traducen');
  assert.match(botw.summary_es, /\b(mundo|aventura)\b/);
});

test('GTA V muestra su tráiler oficial y no uno de GTA Online', async () => {
  const realFetch = global.fetch;
  global.fetch = async (url, opts) => {
    if (String(url).includes('appdetails')) {
      return new Response(JSON.stringify({ 271590: { success: true, data: { screenshots: [], movies: [
        { name: 'GTA Online: Oscar Guzman Flies Again', thumbnail: 'x', hls_h264: 'a' },
        { name: 'GTA Online: Agents of Sabotage - ESRB', thumbnail: 'x', hls_h264: 'b' },
        { name: 'Grand Theft Auto V: First Person Experience', thumbnail: 'x', hls_h264: 'c' }
      ] } } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return realFetch(url, opts);
  };
  try {
    const { body } = await request('/api/games/85255/media');
    assert.equal(body.data.videos[0].youtube, 'QkkoHAzjnUs');
    assert.equal(body.data.videos[0].kind, 'trailer');
    assert.equal(body.data.videos[1].hls, 'c', 'los videos del juego van antes que los de GTA Online');
  } finally {
    global.fetch = realFetch;
  }
});

test('robots.txt permite leer la página', async () => {
  const res = await fetch(`${base}/robots.txt`);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Allow: \//);
});
