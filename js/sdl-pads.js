// CosmoU – the controllers CosmoU reads itself through SDL (pads.js), next to the ones the window knows.
// They look like any other controller (navigator.getGamepads), so every menu works with them as it is.
// Several controllers: the one used last comes first – the menus follow the first one, so a controller that is
// connected but not in your hands (or the same one seen twice) never takes the controls away.
(function () {
  if (!navigator.getGamepads) return;
  const real = navigator.getGamepads.bind(navigator),
    // key → { id, index, raw buttons, axes, rumble, down: buttons pressed since the menus last looked }
    sdl = new Map(),
    used = new Map();
  let n = 0;
  const pub = p => {
    const gp = {
      id: p.id,
      index: p.index,
      connected: true,
      mapping: 'standard',
      timestamp: p.t,
      axes: p.axes.slice(),
      // (a press let go before the menus looked at the controller still counts once)
      buttons: p.raw.map((v, i) => {
        const on = v > 0.5 || p.down.has(i);
        return { pressed: on, touched: on || v > 0, value: on ? Math.max(v, 1) : v };
      }),
      _key: p.key,
    };
    if (p.rumble && window.api && api.sdlRumble)
      gp.vibrationActuator = {
        type: 'dual-rumble',
        playEffect: (t, o = {}) => (api.sdlRumble(p.key, o.duration || 200, o.strongMagnitude || 0, o.weakMagnitude || 0), Promise.resolve('complete')),
        reset: () => (api.sdlRumble(p.key, 0, 0, 0), Promise.resolve('complete')),
      };
    return gp;
  };
  const fire = (type, p) => {
    const e = new Event(type);
    e.gamepad = pub(p);
    dispatchEvent(e);
  };
  if (window.api && api.onSdlPads)
    api.onSdlPads(list => {
      const keys = new Set();
      for (const x of list || []) {
        keys.add(x.key);
        let p = sdl.get(x.key);
        const fresh = !p;
        if (fresh) sdl.set(x.key, (p = { key: x.key, index: 100 + n++, down: new Set() }));
        p.id = x.id;
        p.raw = x.buttons;
        p.axes = x.axes;
        p.rumble = x.rumble;
        p.t = performance.now();
        x.buttons.forEach((v, i) => v > 0.5 && p.down.add(i));
        if (fresh) fire('gamepadconnected', p);
      }
      for (const [k, p] of sdl)
        if (!keys.has(k)) {
          sdl.delete(k);
          fire('gamepaddisconnected', p);
        }
    });
  // when a controller was last in use: a button down or a stick pushed
  const busy = gp => gp.buttons.some(b => b && b.pressed) || gp.axes.some(a => Math.abs(a) > 0.5);
  const keyOf = gp => (gp._key !== undefined ? 's' + gp._key : 'w' + gp.index);
  navigator.getGamepads = () => {
    const l = [...real()].filter(Boolean);
    for (const p of sdl.values()) {
      l.push(pub(p));
      p.down.clear();
    }
    if (l.length < 2) return l;
    const now = performance.now();
    for (const gp of l) if (busy(gp)) used.set(keyOf(gp), now);
    return l.sort((a, b) => (used.get(keyOf(b)) || 0) - (used.get(keyOf(a)) || 0));
  };
})();
