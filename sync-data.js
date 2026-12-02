'use strict';

// Copia games.json dentro de index.html (bloque <script id="games-data">).
// Esa copia es la que usa el servidor simulado cuando no hay API disponible.
// Uso: npm run sync

const fs = require('fs');
const path = require('path');

const games = JSON.parse(fs.readFileSync(path.join(__dirname, 'games.json'), 'utf8'));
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
