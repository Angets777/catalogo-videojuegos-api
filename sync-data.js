'use strict';

// Copia dentro de index.html (bloque <script id="games-data">) los juegos escritos a mano.
// Son el respaldo mínimo del servidor simulado si se abre la página como archivo; desde
// un servidor web (por ejemplo GitHub Pages) el simulado descarga games.json completo.
// Uso: npm run sync

const fs = require('fs');
const path = require('path');

const games = JSON.parse(fs.readFileSync(path.join(__dirname, 'games.json'), 'utf8')).filter((g) => g.source !== 'steam');
const htmlPath = path.join(__dirname, 'index.html');
const html = fs.readFileSync(htmlPath, 'utf8');

const pattern = /(<script id="games-data" type="application\/json">)[\s\S]*?(<\/script>)/;
if (!pattern.test(html)) {
  console.error('No se encontró el bloque <script id="games-data"> en index.html.');
  process.exit(1);
}

// "<" se escribe como < para que ningún texto pueda cerrar el bloque <script>
const json = JSON.stringify(games, null, 2).replace(/</g, '\\u003c');
fs.writeFileSync(htmlPath, html.replace(pattern, (match, open, close) => `${open}${json}${close}`));

console.log(`index.html actualizado con ${games.length} juegos.`);
