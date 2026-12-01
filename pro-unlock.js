// Settings → Pro Edition Code: a CosmoU Pro key turns this CosmoU into the Pro Edition, without a new download.
// The key is checked with the license server; with a valid key the server hands over the Pro Edition, which is kept
// in <CosmoU's folder>/pro and started from then on by boot.js. A key works on one computer only.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const API = process.env.COSMOU_LICENSE_API || 'https://cosmou-license.erykdervishaj16.workers.dev';
const SHOP = 'https://eryski.github.io/cosmou-store/';

module.exports = function ({ app, ipcMain, shell }) {
  const dir = () => app.getPath('userData');
  const licFile = () => path.join(dir(), 'license.json');
  const load = () => {
    try {
      return JSON.parse(fs.readFileSync(licFile(), 'utf8'));
    } catch {
      return {};
    }
  };
  const save = o => {
    fs.writeFileSync(licFile(), JSON.stringify(o, null, 2), { mode: 0o600 });
    try {
      fs.chmodSync(licFile(), 0o600);
    } catch {}
  };
  // this computer: a random id, made once (no hardware data) – the same one the Pro Edition uses
  const device = () => {
    const o = load();
    if (/^[a-f0-9-]{36}$/.test(o.device || '')) return o.device;
    o.device = crypto.randomUUID();
    save(o);
    return o.device;
  };
  const norm = k => {
    const s = String(k || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    return /^COSM[OT][A-Z0-9]{20}$/.test(s) ? s.slice(0, 5) + '-' + s.slice(5).match(/.{5}/g).join('-') : '';
  };
  async function post(route, body, ms) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), ms);
    try {
      const r = await fetch(API + route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal });
      return await r.json();
    } finally {
      clearTimeout(t);
    }
  }

  let ready = false; // the Pro Edition is in place: a restart starts it
  async function activate(raw, progress) {
    const key = norm(raw);
    if (!key) return { ok: false, error: 'format' };
    let v;
    try {
      v = await post('/verify', { key, device: device() }, 15000);
    } catch {
      return { ok: false, error: 'offline' };
    }
    if (!v || !v.valid) return { ok: false, error: (v && v.error) || 'unknown_key' };
    progress('download');
    let b;
    try {
      b = await post('/bundle', { key, device: device() }, 120000);
    } catch {
      return { ok: false, error: 'offline' };
    }
    if (!b || !b.ok || !b.files || !/^[A-Za-z0-9._-]+$/.test(b.version || '')) return { ok: false, error: (b && b.error) || 'bundle' };
    progress('install');
    // written to a new folder first; only a complete one becomes the current Pro Edition
    const root = path.join(dir(), 'pro');
    const name = b.version + '-' + Date.now().toString(36);
    const into = path.join(root, name);
    try {
      for (const [rel, data] of Object.entries(b.files)) {
        const f = path.resolve(into, rel);
        if (!f.startsWith(into + path.sep)) throw new Error('bad path ' + rel);
        fs.mkdirSync(path.dirname(f), { recursive: true });
        fs.writeFileSync(f, Buffer.from(data, 'base64'));
      }
      if (!fs.existsSync(path.join(into, 'main.js'))) throw new Error('no main.js');
      let old = '';
      try {
        old = JSON.parse(fs.readFileSync(path.join(root, 'current.json'), 'utf8')).dir || '';
      } catch {}
      fs.writeFileSync(path.join(root, 'current.json'), JSON.stringify({ dir: name, version: b.version, at: new Date().toISOString() }));
      if (old && old !== name) fs.rmSync(path.join(root, old), { recursive: true, force: true });
    } catch (e) {
      fs.rmSync(into, { recursive: true, force: true });
      return { ok: false, error: 'install', detail: String(e && e.message) };
    }
    const o = load();
    o.key = key;
    o.checked = Date.now();
    save(o);
    ready = true;
    return { ok: true, version: b.version, test: !!v.test };
  }

  ipcMain.handle('proActivate', (e, k) => activate(typeof k === 'string' ? k.slice(0, 64) : '', step => e.sender.send('proProgress', step)));
  ipcMain.handle('proRestart', () => {
    if (!ready) return false;
    app.relaunch();
    app.exit(0);
    return true;
  });
  ipcMain.handle('proShop', () => shell.openExternal(SHOP));
};
