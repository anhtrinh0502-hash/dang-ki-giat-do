const fs = require('node:fs');
const path = require('node:path');

const publicDir = path.join(__dirname, '..', 'public');
const outPath = path.join(__dirname, '..', 'worker', 'assets.js');

const files = {
  '/index.html': {
    contentType: 'text/html; charset=utf-8',
    body: fs.readFileSync(path.join(publicDir, 'index.html'), 'utf8'),
  },
  '/styles.css': {
    contentType: 'text/css; charset=utf-8',
    body: fs.readFileSync(path.join(publicDir, 'styles.css'), 'utf8'),
  },
  '/app.js': {
    contentType: 'application/javascript; charset=utf-8',
    body: fs.readFileSync(path.join(publicDir, 'app.js'), 'utf8'),
  },
};

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(
  outPath,
  `// Auto-generated from public/ — do not edit directly\nexport const STATIC_ASSETS = ${JSON.stringify(files, null, 2)};\n`,
  'utf8'
);
console.log('Built worker/assets.js successfully.');
