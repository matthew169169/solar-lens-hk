// Serve the production build under the same subpath as GitHub Pages.
const { createServer } = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve('dist');
const types = { '.js':'application/javascript', '.mjs':'application/javascript',
  '.html':'text/html', '.json':'application/json', '.css':'text/css', '.wasm':'application/wasm',
  '.jpg':'image/jpeg', '.svg':'image/svg+xml' };

const server = createServer((req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname.replace(/^\/solar-lens-hk\//, '');
  const file = path.resolve(root, pathname || 'index.html');
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});

module.exports = server;
