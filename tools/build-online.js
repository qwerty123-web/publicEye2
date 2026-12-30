/* Makes a copy that runs fully inside the browser, with no server, for a quick online demo.
   Each visitor gets their own sample data. Run: node tools/build-online.js  (output: online-demo/) */
'use strict';
const fs = require('node:fs'), path = require('node:path'), root = path.join(__dirname, '..'), out = path.join(root, 'online-demo');
fs.rmSync(out, { recursive: true, force: true }); fs.cpSync(path.join(root, 'public'), out, { recursive: true });
const f = path.join(out, 'index.html');
fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('name="app-mode" content="server"', 'name="app-mode" content="browser"').replace('<script src="core.js"></script>', '<script src="roadnet.js"></script>\n<script src="core.js"></script>'));
const w = path.join(out, 'sw.js'); fs.writeFileSync(w, fs.readFileSync(w, 'utf8').replace("'core.js'", "'roadnet.js', 'core.js'"));
console.log('Ready: ' + out);
