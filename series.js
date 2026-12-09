// Sagas de videojuegos: se reconocen por el título. Lo usan el servidor y la página.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GameSeries = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // [slug, nombre, expresión del título, expresión que excluye (opcional)]
  const LIST = [
    ['zelda', 'The Legend of Zelda', /\bzelda\b/i, /cadence of hyrule|hyrule warriors|link'?s crossbow|tingle/i],
    ['super-mario', 'Super Mario', /\b(super mario|mario (odyssey|sunshine|galaxy|64|bros|world|land|wonder|3d))\b/i, /kart|party|tennis|golf|strikers|olympic|paper|rabbids|sports|smash|maker|rpg|picross|dr\. mario|luigi|baseball|hoops|& sonic/i],
    ['mario-kart', 'Mario Kart', /\bmario kart\b/i],
    ['pokemon', 'Pokémon', /\bpok[eé]mon\b/i],
    ['metroid', 'Metroid', /\bmetroid\b/i],
    ['kirby', 'Kirby', /\bkirby/i],
    ['donkey-kong', 'Donkey Kong', /\bdonkey kong\b/i],
    ['smash-bros', 'Super Smash Bros.', /\bsmash bros/i],
    ['fire-emblem', 'Fire Emblem', /\bfire emblem\b/i],
    ['animal-crossing', 'Animal Crossing', /\banimal crossing\b/i],
    ['xenoblade', 'Xenoblade', /\bxenoblade\b/i],
    ['final-fantasy', 'Final Fantasy', /\bfinal fantasy\b/i],
    ['dragon-quest', 'Dragon Quest', /\b(dragon quest|dragon warrior)\b/i],
    ['kingdom-hearts', 'Kingdom Hearts', /\bkingdom hearts\b/i],
    ['persona', 'Persona', /\bpersona\b/i],
    ['metal-gear', 'Metal Gear', /\bmetal gear\b/i],
    ['resident-evil', 'Resident Evil', /\b(resident evil|biohazard)\b/i],
    ['silent-hill', 'Silent Hill', /\bsilent hill\b/i],
    ['street-fighter', 'Street Fighter', /\bstreet fighter\b/i],
    ['tekken', 'Tekken', /\btekken\b/i],
    ['mortal-kombat', 'Mortal Kombat', /\bmortal kombat\b/i],
    ['monster-hunter', 'Monster Hunter', /\bmonster hunter\b/i],
    ['mega-man', 'Mega Man', /\b(mega ?man|rockman)\b/i],
    ['sonic', 'Sonic the Hedgehog', /\bsonic\b/i, /sonic (wings|blast man)|supersonic/i],
    ['castlevania', 'Castlevania', /\bcastlevania\b/i],
    ['souls', 'Souls de FromSoftware', /\b(dark souls|demon'?s souls|elden ring|bloodborne|sekiro)\b/i],
    ['grand-theft-auto', 'Grand Theft Auto', /\bgrand theft auto\b/i],
    ['red-dead', 'Red Dead', /\bred dead\b/i],
    ['call-of-duty', 'Call of Duty', /\bcall of duty\b/i],
    ['halo', 'Halo', /^halo\b/i],
    ['gears-of-war', 'Gears of War', /\bgears (of war|\d|tactics)\b/i],
    ['forza', 'Forza', /\bforza\b/i],
    ['god-of-war', 'God of War', /\bgod of war\b/i],
    ['uncharted', 'Uncharted', /\buncharted\b/i],
    ['the-last-of-us', 'The Last of Us', /\bthe last of us\b/i],
    ['ratchet-clank', 'Ratchet & Clank', /\bratchet\b/i],
    ['crash-bandicoot', 'Crash Bandicoot', /\bcrash (bandicoot|team|nitro|bash|twinsanity|of the titans|mind over)/i],
    ['spyro', 'Spyro', /\bspyro\b/i],
    ['gran-turismo', 'Gran Turismo', /\bgran turismo\b/i],
    ['assassins-creed', "Assassin's Creed", /\bassassin'?s creed\b/i],
    ['far-cry', 'Far Cry', /\bfar cry\b/i],
    ['tomb-raider', 'Tomb Raider', /\b(tomb raider|lara croft)\b/i],
    ['prince-of-persia', 'Prince of Persia', /\bprince of persia\b/i],
    ['elder-scrolls', 'The Elder Scrolls', /\belder scrolls\b/i],
    ['fallout', 'Fallout', /\bfallout\b/i],
    ['doom', 'Doom', /^doom\b|\bdoom (eternal|ii|3|64)\b/i],
    ['half-life', 'Half-Life', /\bhalf-life\b/i],
    ['the-witcher', 'The Witcher', /\bwitcher\b/i],
    ['mass-effect', 'Mass Effect', /\bmass effect\b/i],
    ['bioshock', 'BioShock', /\bbioshock\b/i],
    ['borderlands', 'Borderlands', /\bborderlands\b/i],
    ['diablo', 'Diablo', /\bdiablo\b/i],
    ['civilization', 'Civilization', /\bcivilization\b/i],
    ['age-of-empires', 'Age of Empires', /\bage of (empires|mythology)\b/i],
    ['total-war', 'Total War', /\btotal war\b/i],
    ['the-sims', 'Los Sims', /^(the )?sims\b/i],
    ['need-for-speed', 'Need for Speed', /\bneed for speed\b/i],
    ['fifa', 'FIFA y EA Sports FC', /\b(fifa|ea sports fc)\b/i],
    ['pes', 'Pro Evolution Soccer', /\b(pro evolution soccer|winning eleven|efootball)\b/i],
    ['tony-hawk', "Tony Hawk's", /\btony hawk/i],
    ['lego', 'LEGO', /^lego\b/i],
    ['batman-arkham', 'Batman: Arkham', /\bbatman:? arkham\b/i],
    ['hitman', 'Hitman', /^hitman\b/i],
    ['dragon-ball', 'Dragon Ball', /\bdragon ball\b/i],
    ['naruto', 'Naruto', /\bnaruto\b/i],
    ['tetris', 'Tetris', /\btetris\b/i],
    ['pac-man', 'Pac-Man', /\bpac-?man\b/i],
    ['bomberman', 'Bomberman', /\bbomberman\b/i],
    ['ori', 'Ori', /^ori and the\b/i],
    ['hollow-knight', 'Hollow Knight', /\bhollow knight\b/i]
  ].map(([slug, name, re, not]) => ({ slug, name, re, not }));

  const bySlug = new Map(LIST.map((s) => [s.slug, s]));

  function seriesOf(title) {
    const t = String(title || '');
    for (const s of LIST) if (s.re.test(t) && !(s.not && s.not.test(t))) return s.slug;
    return null;
  }
  function inSeries(title, slug) {
    const s = bySlug.get(slug);
    if (!s) return false;
    const t = String(title || '');
    return s.re.test(t) && !(s.not && s.not.test(t));
  }
  return { LIST, bySlug, seriesOf, inSeries };
});
