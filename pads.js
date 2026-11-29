// CosmoU – controllers through SDL, the library Cemu and most emulators read controllers with.
// The window only sees the controllers Chromium knows. A controller in "Switch mode" that is not a real Nintendo one
// (8BitDo Ultimate 2 and other Pro Controller look-alikes) does not answer Chromium's Nintendo handshake – and is
// then not there at all (TheWeakestWitch: "the buttons just don't register with a pro controller"). SDL knows them.
// Here, every controller SDL finds is read while CosmoU's window has the focus and sent to the window
// (js/sdl-pads.js), which shows it like any other controller. While another window has the focus (a game is running)
// the controllers are let go, so the emulator has them to itself.
// Windows and Linux. (On a Mac the system's Game Controller framework already knows these controllers.)
module.exports = function ({ win, ipcMain }) {
  let sdl = null,
    timer = null,
    last = '',
    blurT = null;
  const open = new Map();

  function load() {
    if (sdl !== null) return sdl;
    sdl = false;
    if (process.platform !== 'win32' && process.platform !== 'linux') return sdl;
    if (process.env.COSMOU_NO_SDL) return sdl;
    // SDL starts its video and sound too: their "dummy" drivers – they never touch CosmoU's own window. Controllers
    // are read even without a window of SDL's own. (Only for this start: emulators CosmoU starts later get the
    // environment as it was.)
    // On Windows SDL reads only through its own HID drivers (Switch-mode pads and the like). Its Raw Input, Windows
    // Gaming Input, XInput and DirectInput drivers stay off: Raw Input belongs to the window's own controller reading
    // – SDL taking it over in the same program left CosmoU with no controller at all (Eduard, 0.15.0).
    const set = {
        SDL_VIDEODRIVER: 'dummy',
        SDL_AUDIODRIVER: 'dummy',
        SDL_JOYSTICK_ALLOW_BACKGROUND_EVENTS: '1',
        SDL_JOYSTICK_RAWINPUT: '0',
        SDL_JOYSTICK_WGI: '0',
        SDL_XINPUT_ENABLED: '0',
        SDL_DIRECTINPUT_ENABLED: '0',
        SDL_JOYSTICK_HIDAPI_XBOX: '0',
        SDL_JOYSTICK_HIDAPI_PS4: '0',
        SDL_JOYSTICK_HIDAPI_PS5: '0',
      },
      was = {};
    for (const k in set) (was[k] = process.env[k]), (process.env[k] = set[k]);
    try {
      const m = require('@kmamal/sdl');
      if (m && m.controller && m.info && m.info.initialized && m.info.initialized.controller) sdl = m;
      if (process.env.COSMOU_DEBUG) console.error('SDL controllers:', sdl ? 'ready, SDL ' + JSON.stringify(m.info.version.runtime) : 'not started');
    } catch (e) {
      if (process.env.COSMOU_DEBUG) console.error('SDL controllers not available:', e && e.message);
    }
    for (const k in set) {
      if (was[k] === undefined) delete process.env[k];
      else process.env[k] = was[k];
    }
    return sdl;
  }

  const hex = n => (Number(n) || 0).toString(16).padStart(4, '0');
  // Nintendo's controllers: SDL names their buttons by the letters printed on them (A on the right). The window
  // wants them by their place, like every other controller (the bottom one first) – js/ds.js then follows the letters.
  const nin = d => /^nintendo/i.test(String(d.type || '')) || d.vendor === 0x057e;

  function state() {
    const pads = [];
    for (const [id, c] of open) {
      if (c.closed) {
        open.delete(id);
        continue;
      }
      const b = c.buttons,
        a = c.axes,
        d = c.device,
        n = nin(d);
      pads.push({
        key: id,
        id: (d.name || 'Controller') + ' (STANDARD GAMEPAD Vendor: ' + hex(d.vendor) + ' Product: ' + hex(d.product) + ')',
        // the standard gamepad's order: bottom, right, left, top, LB, RB, LT, RT, back, start, L3, R3, ↑ ↓ ← →, home
        buttons: [
          n ? b.b : b.a,
          n ? b.a : b.b,
          n ? b.y : b.x,
          n ? b.x : b.y,
          b.leftShoulder,
          b.rightShoulder,
          Math.max(0, a.leftTrigger),
          Math.max(0, a.rightTrigger),
          b.back,
          b.start,
          b.leftStick,
          b.rightStick,
          b.dpadUp,
          b.dpadDown,
          b.dpadLeft,
          b.dpadRight,
          b.guide,
        ].map(v => (typeof v === 'number' ? Math.round(v * 100) / 100 : v ? 1 : 0)),
        axes: [a.leftStickX, a.leftStickY, a.rightStickX, a.rightStickY].map(v => Math.round((v || 0) * 100) / 100),
        rumble: !!c.hasRumble,
      });
    }
    return pads;
  }

  function tick() {
    const w = win();
    if (!w || w.isDestroyed()) return;
    try {
      // new controllers are opened, the ones gone are closed
      const devs = sdl.controller.devices;
      const ids = new Set(devs.map(d => d.id));
      for (const d of devs)
        if (!open.has(d.id))
          try {
            open.set(d.id, sdl.controller.openDevice(d));
          } catch {}
      for (const [id, c] of open)
        if (!ids.has(id)) {
          try {
            c.close();
          } catch {}
          open.delete(id);
        }
      const s = state(),
        j = JSON.stringify(s);
      if (j === last) return;
      last = j;
      w.webContents.send('sdl-pads', s);
    } catch (e) {
      if (process.env.COSMOU_DEBUG) console.error('SDL controllers:', e && e.message);
    }
  }

  function start() {
    clearTimeout(blurT);
    if (timer || !load()) return;
    timer = setInterval(tick, 8);
    tick();
  }
  function stop() {
    clearInterval(timer);
    timer = null;
    for (const c of open.values())
      try {
        c.close();
      } catch {}
    open.clear();
    last = '';
    const w = win();
    if (w && !w.isDestroyed()) w.webContents.send('sdl-pads', []);
  }

  ipcMain.on('sdl-rumble', (e, key, ms, strong, weak) => {
    const c = open.get(key);
    if (!c || c.closed || !c.hasRumble) return;
    try {
      c.rumble(Math.max(0, Math.min(1, +strong || 0)), Math.max(0, Math.min(1, +weak || 0)), Math.max(0, Math.min(2000, +ms || 0)));
    } catch {}
  });

  return {
    // the window: read while it has the focus; a game in front – let go after a moment (a dialog of CosmoU's own
    // that takes the focus for a blink does not count)
    attach(w) {
      w.on('focus', start);
      w.on('blur', () => {
        clearTimeout(blurT);
        blurT = setTimeout(stop, 1500);
      });
      w.on('closed', stop);
      w.webContents.on('did-finish-load', () => {
        last = '';
        if (w.isFocused()) start();
      });
    },
    stop,
  };
};
