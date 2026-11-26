/* Blue Meadow Rush — network client. Talks to server/server.js.
   The host runs the game; everyone else sends inputs and renders the host's snapshots.
   Set window.BMR_SERVER before this script to point at your server. */
(() => {
  'use strict';

  const DEFAULT_URL = (location.protocol === 'https:' ? 'wss://' : 'ws://') +
    (location.hostname || 'localhost') + ':8787';
  const URL_ = window.BMR_SERVER || DEFAULT_URL;

  let sock = null;
  let myId = null;
  const handlers = {};

  const Net = {
    get id() { return myId; },

    on(type, fn) { handlers[type] = fn; },

    connect() {
      if (sock && sock.readyState === WebSocket.OPEN) return Promise.resolve();
      return new Promise((resolve, reject) => {
        const s = new WebSocket(URL_);
        sock = s;
        let opened = false;
        s.onopen = () => { opened = true; resolve(); };
        s.onerror = () => { if (!opened) reject(new Error('Could not reach the game server.')); };
        s.onmessage = ev => {
          let m;
          try { m = JSON.parse(ev.data); } catch (e) { return; }
          if (m.t === 'welcome') myId = m.id;
          const h = handlers[m.t];
          if (h) h(m);
        };
        s.onclose = () => {
          if (sock === s) {
            sock = null;
            if (opened && handlers.disconnect) handlers.disconnect();
          }
        };
      });
    },

    send(m) {
      if (sock && sock.readyState === WebSocket.OPEN) sock.send(JSON.stringify(m));
    },

    close() {
      const s = sock;
      sock = null;
      if (s) s.close();
    },
  };

  window.Net = Net;
})();
