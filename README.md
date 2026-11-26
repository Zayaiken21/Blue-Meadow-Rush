# Blue Meadow Rush

A bubble platformer: shoot bubbles, trap the bubble monsters, pop them, reach the goal.
Pink, royal blue and green bubble characters, 3D-style bubbles and sparkles, phone and computer controls.

## Play

**Quick local test (solo):**

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000. Solo play needs no server.

**Multiplayer:** start the lobby server once:

```bash
npm install
npm start          # listens on port 8787 (or set PORT)
```

Point the game at it. Either set `window.BMR_SERVER = 'wss://your-server.example.com'` in `index.html`
before the scripts, or leave the default (same host, port 8787).

## Multiplayer

- **Play solo**: one bubble, no server needed.
- **Host a game**: makes a room. Tick "public" to list it under **Browse public games**, or leave it off for a private game.
- **Join**: type the 6-character room code, or open an invite link `…/?join=CODE`.
- Up to 6 players. The host runs the game; everyone else sends inputs and watches.
- If the host leaves, the room closes.
- No chat or voice. Players add friends by sharing a code or link.

## Controls

| Action | Keyboard | Phone |
|---|---|---|
| Move | ← → / A D | ◀ ▶ buttons |
| Jump | ↑ / W / Space | ▲ button |
| Shoot bubble | X / J / Z | ● button |
| Restart / next stage | R (or tap the screen) | tap the screen |

Turn a phone sideways to play. The game fills the screen in landscape. The ⛶ button goes fullscreen.

## Folders

```
index.html        page, menus, touch controls
styles.css        look and layout
js/audio.js       music and sound effects
js/net.js         connection to the lobby server
js/game.js        game engine (solo, host, client)
server/server.js  lobbies, rooms, invite codes, relay
maps/             one JSON file per map  (see maps/README.md)
music/            music files for maps   (see music/README.md)
```

## Making a new map

Copy `maps/map1.json` to `maps/map2.json`, edit the `tiles`, set `"next": "map2"` on the map before it,
and drop a `map2.mp3` in `music/`. See `maps/README.md` for the tile symbols.

## Roadmap

- More maps and enemy types
- Friends list and invites inside the game
- Store and unlockable bubble skins
