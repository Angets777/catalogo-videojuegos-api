/* Búsqueda del catálogo: texto, abreviaturas ("gta", "cod", "botw", "ff7") y relevancia.
   Lo usan el servidor (require) y la página (<script src="search.js">), así los dos buscan igual. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GameSearch = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Minúsculas y sin tildes: "pokemon" == "Pokémon"
  const norm = (value) =>
    String(value || '')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .trim();

  // Abreviaturas populares que no salen de las iniciales del título
  const ALIASES = {
    gta: 'grand theft auto', cod: 'call of duty', cs: 'counter-strike', csgo: 'counter-strike: global offensive',
    pubg: "playerunknown's battlegrounds", tlou: 'the last of us', rdr: 'red dead redemption', mgs: 'metal gear solid',
    ff: 'final fantasy', kh: 'kingdom hearts', re: 'resident evil', dmc: 'devil may cry', gow: 'god of war',
    tes: 'the elder scrolls', nfs: 'need for speed', loz: 'the legend of zelda', zelda: 'the legend of zelda',
    smb: 'super mario bros', ssb: 'super smash bros', smash: 'super smash bros', mk: 'mortal kombat', mariokart: 'mario kart',
    ac: "assassin's creed", acnh: 'animal crossing: new horizons', pkmn: 'pokemon', poke: 'pokemon', dk: 'donkey kong',
    sf: 'street fighter', kof: 'the king of fighters', tf2: 'team fortress 2', l4d: 'left 4 dead', hl: 'half-life',
    bg3: "baldur's gate 3", p5: 'persona 5', p5r: 'persona 5 royal', ds: 'dark souls', er: 'elden ring', botw: 'breath of the wild',
    totk: 'tears of the kingdom', oot: 'ocarina of time', mm: "majora's mask", tp: 'twilight princess', ww: 'the wind waker',
    alttp: 'a link to the past', sotn: 'symphony of the night', ffvii: 'final fantasy vii', ff7: 'final fantasy vii',
    ffx: 'final fantasy x', ff10: 'final fantasy x', kotor: 'knights of the old republic', fnaf: "five nights at freddy's",
    pvz: 'plants vs. zombies', dbz: 'dragon ball z', wwe: 'wwe', nba: 'nba', pes: 'pro evolution soccer', fifa: 'fifa',
    ror2: 'risk of rain 2', tboi: 'the binding of isaac', sm64: 'super mario 64', smw: 'super mario world', mp: 'metroid prime',
    gt: 'gran turismo', tr: 'tomb raider', ow: 'overwatch', r6: 'rainbow six', bf: 'battlefield', ut: 'unreal tournament',
    wot: 'world of tanks', bl: 'borderlands', bl2: 'borderlands 2', ets2: 'euro truck simulator 2', aoe: 'age of empires',
    civ: "sid meier's civilization", gtasa: 'grand theft auto: san andreas', gtav: 'grand theft auto v', gta5: 'grand theft auto v',
    gtaiv: 'grand theft auto iv', gta4: 'grand theft auto iv', gtavc: 'grand theft auto: vice city', ds3: 'dark souls iii',
    mh: 'monster hunter', yugioh: 'yu-gi-oh', ygo: 'yu-gi-oh', tmnt: 'teenage mutant ninja turtles', sw: 'star wars',
    lego: 'lego', hp: 'harry potter', cv: 'castlevania', mmx: 'mega man x', sonic: 'sonic', crash: 'crash bandicoot',
    thps: "tony hawk's pro skater", rcr: 'ratchet & clank', jak: 'jak and daxter'
  };

  // Siglas de consolas para búsquedas como "mario n64" o "zelda gc"
  const PLATS = {
    n64: 'nintendo 64', nes: 'nes', snes: 'super nintendo', sfc: 'super nintendo', gc: 'gamecube', ngc: 'gamecube', wiiu: 'wii u',
    gb: 'game boy', gbc: 'game boy color', gba: 'game boy advance', nds: 'nintendo ds', '3ds': 'nintendo 3ds', ns: 'nintendo switch', ns2: 'nintendo switch 2',
    switch: 'nintendo switch', ps1: 'playstation', psx: 'playstation', ps2: 'playstation 2', ps3: 'playstation 3', ps4: 'playstation 4', ps5: 'playstation 5',
    psp: 'psp', vita: 'playstation vita', x360: 'xbox 360', xbox360: 'xbox 360', xone: 'xbox one', xbo: 'xbox one', xsx: 'xbox series x/s', xss: 'xbox series x/s', pc: 'pc',
    genesis: 'sega genesis', megadrive: 'sega genesis', dc: 'dreamcast'
  };
  const ROMAN = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10, xi: 11, xii: 12, xiii: 13, xiv: 14, xv: 15, xvi: 16 };
  const ARTICLES = new Set(['the', 'a', 'an', 'el', 'la', 'los', 'las']);

  // Iniciales de una lista de palabras, con números enteros y romanos en ambas formas
  function initialsOf(words) {
    let letters = [''];
    for (const w of words) {
      if (/^\d+[a-z]*$/.test(w)) { letters = letters.map((x) => x + w); continue; }
      if (ROMAN[w] && words.length > 1) {
        letters = letters.flatMap((x) => [x + w, x + ROMAN[w]]);
        continue;
      }
      letters = letters.map((x) => x + w[0]);
    }
    return letters;
  }

  // Todas las abreviaturas de un título: completo, sin artículo inicial y por cada parte del subtítulo
  function acronyms(title) {
    const t = norm(title).replace(/&/g, ' and ').replace(/'/g, '');
    const segments = t.split(/\s*(?::| - | – |—)\s*/).filter(Boolean);
    const toWords = (s) => s.split(/[^a-z0-9]+/).filter(Boolean);
    const out = new Set();
    const add = (words) => {
      if (!words.length) return;
      for (const a of initialsOf(words)) if (a.length >= 2) out.add(a);
      if (ARTICLES.has(words[0]) && words.length > 1) for (const a of initialsOf(words.slice(1))) if (a.length >= 2) out.add(a);
    };
    add(toWords(t));
    segments.forEach((seg, i) => {
      add(toWords(seg));
      if (i > 0) add(toWords(segments.slice(0, i + 1).join(' ')));
    });
    return [...out];
  }

  // Datos de búsqueda que se calculan una vez por juego
  function indexGame(g) {
    const title = norm(g.title);
    return {
      title,
      titleWords: title.split(/[^a-z0-9]+/).filter(Boolean),
      // Sin la descripción: así el índice ocupa poca memoria con decenas de miles de juegos
      text: norm(`${g.title} ${g.developer} ${g.publisher} ${(g.platforms || []).join(' ')} ${(g.genres || []).join(' ')}`),
      acr: acronyms(g.title),
      plats: '|' + norm((g.platforms || []).join('|')) + '|',
      // Fama: reseñas en Steam; en el resto, una base más un extra por buena nota
      popularity: (g.source === 'steam' ? Math.log10((g.reviews || 0) + 1) * 6 : g.source === 'consola' ? 8 : 30) +
        (g.rating !== null && g.rating !== undefined && g.source !== 'steam' ? Math.max(0, (g.rating - 60) / 2) : 0)
    };
  }

  const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const ROMAN_OF = Object.fromEntries(Object.entries(ROMAN).map(([r, n]) => [String(n), r]));

  // Prepara una búsqueda una sola vez (expresiones, palabras, sigla) y devuelve la función que puntúa cada juego.
  // Antes se armaban las expresiones para cada uno de los ~97 000 juegos: en un servidor pequeño eso tardaba segundos.
  function compile(query) {
    const q = norm(query);
    if (!q) return () => 1;
    const qc = q.replace(/[^a-z0-9]/g, '');
    const alias = ALIASES[qc];
    // La sigla debe coincidir con palabras completas: "ff7" no es "final fantasy viii"
    const aliasRe = alias ? new RegExp(`(^|[^a-z0-9])${esc(norm(alias))}($|[^a-z0-9])`) : null;
    const wordStartRe = new RegExp(`(^|[^a-z0-9])${esc(q)}`);
    // Varias palabras: cada una debe empezar una palabra del texto ("gta san andreas"); un número vale también en romano
    const words = q.split(/\s+/).filter(Boolean).map((w) => {
      const wc = w.replace(/[^a-z0-9]/g, '');
      const a = ALIASES[wc];
      const alts = [esc(w)];
      if (/^\d+$/.test(wc)) { alts.length = 0; alts.push(wc); if (ROMAN_OF[wc]) alts.push(ROMAN_OF[wc]); }
      const num = /^\d+$/.test(wc);
      const re = num ? new RegExp(`(^|[^a-z0-9])(${alts.join('|')})($|[^a-z0-9])`) : new RegExp(`(^|[^a-z0-9])${alts[0]}`);
      return { wc, re, num, alias: a ? new RegExp(`(^|[^a-z0-9])${esc(norm(a))}($|[^a-z0-9])`) : null, plat: PLATS[wc] || null };
    });
    return (ix) => {
      let best = 0;
      if (aliasRe && aliasRe.test(ix.title)) best = 120;
      if (ix.title === q) best = Math.max(best, 100);
      else if (ix.title.startsWith(q)) best = Math.max(best, 75);
      if (qc.length >= 2) {
        if (ix.acr.includes(qc)) best = Math.max(best, 75);
        else if (best < 55 && ix.acr.some((a) => a.startsWith(qc))) best = Math.max(best, 55);
      }
      if (best < 65 && ix.title.includes(q)) best = Math.max(best, wordStartRe.test(ix.title) ? 65 : 45);
      if (!best && ix.text.includes(q)) best = 15;
      if (!best && words.length > 1) {
        // Un número se busca solo en el título ("call of duty 4" no es "para PlayStation 4")
        const ok = words.every((w) => (w.num ? w.re.test(ix.title) : w.re.test(ix.text)) || (w.alias && w.alias.test(ix.title)) ||
          (w.plat && ix.plats.includes('|' + w.plat + '|')) || (w.wc.length >= 2 && !w.num && ix.acr.some((x) => x.startsWith(w.wc))));
        // Si todas las palabras están en el título, va antes que si alguna solo sale en la empresa o el género
        if (ok) best = words.every((w) => w.plat || w.re.test(ix.title) || (w.alias && w.alias.test(ix.title))) ? 40 : 28;
      }
      return best ? best + ix.popularity : 0;
    };
  }

  // Devuelve 0 si no coincide; si coincide, un puntaje: más alto = más relevante
  const compiled = new Map();
  function relevance(ix, query) {
    let fn = compiled.get(query);
    if (!fn) {
      if (compiled.size > 200) compiled.clear();
      fn = compile(query);
      compiled.set(query, fn);
    }
    return fn(ix);
  }

  return { norm, acronyms, indexGame, relevance, compile, ALIASES };
});
