// CosmoU starts here.
// Once CosmoU Pro has been unlocked on this computer (Settings → Pro Edition Code), the Pro Edition that came with
// the key runs instead of the Free Edition. Without it (or if anything about it is missing) the Free Edition runs.
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const Module = require('module');

// where CosmoU keeps its things – the same folder main.js picks (portable "CosmoU-data" or the usual one)
function dataDir() {
  const runDir = process.env.PORTABLE_EXECUTABLE_DIR || (process.env.APPIMAGE ? path.dirname(process.env.APPIMAGE) : '') || (app.isPackaged ? path.dirname(process.execPath) : '');
  if (runDir) {
    const d = path.join(runDir, 'CosmoU-data');
    if (process.env.PORTABLE_EXECUTABLE_DIR || fs.existsSync(d)) return d;
  }
  return app.getPath('userData');
}

function proMain() {
  if (process.env.COSMOU_FREE === '1') return '';
  try {
    const d = dataDir();
    const lic = JSON.parse(fs.readFileSync(path.join(d, 'license.json'), 'utf8'));
    if (!lic || !lic.key) return '';
    const cur = JSON.parse(fs.readFileSync(path.join(d, 'pro', 'current.json'), 'utf8'));
    if (!cur || !/^[A-Za-z0-9._-]+$/.test(cur.dir || '')) return '';
    const m = path.join(d, 'pro', cur.dir, 'main.js');
    return fs.existsSync(m) ? m : '';
  } catch {
    return '';
  }
}

const pro = proMain();
if (pro) {
  // the Pro Edition uses the modules that came with this CosmoU (controllers, zip, …)
  process.env.NODE_PATH = [path.join(__dirname, 'node_modules'), process.env.NODE_PATH].filter(Boolean).join(path.delimiter);
  Module._initPaths();
  process.env.COSMOU_EDITION = 'pro';
  try {
    require(pro);
  } catch (e) {
    console.error('CosmoU Pro could not start, starting the Free Edition:', e);
    require('./main.js');
  }
} else {
  require('./main.js');
}
