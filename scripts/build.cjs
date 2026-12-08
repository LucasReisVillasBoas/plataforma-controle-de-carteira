const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const output = path.join(root, 'dist', 'central');
const assets = ['index.html', 'app.js', 'style.css'];

// O build só publica a interface. Interrompa se o checkout contiver saídas de outro projeto.
fs.mkdirSync(output, {recursive: true});
for (const entry of fs.readdirSync(output, {withFileTypes: true})) {
  if (!entry.isFile() || !assets.includes(entry.name)) {
    throw Error('A pasta dist/central contém arquivos de outro build. Use um checkout limpo.');
  }
}
for (const file of assets) {
  fs.copyFileSync(path.join(root, 'execucao/prototipo-faturamento', file), path.join(output, file));
}
