# Blue Meadow Rush

A bubble platformer: shoot bubbles, trap the bubble monsters, pop them, reach the goal.
Pink, royal blue and green bubble characters, 3D-style bubbles and sparkles, phone and computer controls.

**Play:** https://zayaiken21.github.io/Blue-Meadow-Rush/

It's all static files on GitHub Pages. Multiplayer runs through free public MQTT relays over secure
websockets (the same setup as Ninja Mouse), so there is no game server to run.

## Turn it on (GitHub Pages)
Repo **Settings → Pages → Build and deployment → Source: Deploy from a branch → `main` / `(root)`**.

## Play solo
Open the game and tap **Play solo**. No connection needed.

## Multiplayer
- **Host a game**: makes a room with a 5-letter code. Tick **public** to list it under **Browse public games**, or leave it off for a private game.
- **Join**: type the code, pick a public game, or open an invite link (`…/?join=CODE` or `join.html?r=CODE`).
- Up to 6 players. The host runs the game; everyone else gets the same world and moves their own bubble straight away.
- If the host leaves or drops off, the room closes for everyone.
- No chat or voice. Share a code or link with the friends you know.

## Rules
- Each player starts a stage with 3 tries (hearts). Lose them all and it's game over: tap or press R to start again from the first stage.
- Each stage has one 90-second clock, shown at the top right and shared by everyone. When it is down to 30 seconds, every enemy starts chasing the nearest player, across any platform.
- Power-up bubbles: **ice** slows the enemies for 6 seconds, **clock** adds 10 seconds to the shared clock, **heart** adds a try.
- Power-up bubbles come out of the holes in the floor, travel along the floor, then float up at random spots. A map can change how often they come out, how far they travel and which ones appear (a `bubbles` block in its JSON).
- Bubbles inflate as they appear, and their colours drift through pink, royal blue and green.
- Pac-Man style: falling down a hole pops you back out of the sky above the level. No life is lost. Enemies do the same.
- Pause with **P**, **Esc** or the ❚❚ button at the top right. In a room the host pauses for everyone. **Q** (or **Back to menu**) leaves.

## Controls

| Action | Keyboard | Phone |
|---|---|---|
| Move | ← → / A D | ◀ ▶ buttons |
| Jump | ↑ / W / Space | ▲ button |
| Shoot bubble | X / J / Z | ● button |
| Restart / next stage | R (or tap the screen) | tap the screen |

Turn a phone sideways to play. To play it like an app on a phone, use Share → Add to Home Screen.

## Folders

```
index.html        page, menus, controls bar
styles.css        look and layout
join.html         invite-link landing page (for chat previews)
js/audio.js       music and sound effects
js/net.js         multiplayer over public MQTT relays
js/game.js        game engine (solo, host, client)
maps/             one JSON file per map  (see maps/README.md)
music/            music files for maps   (see music/README.md)
.nojekyll         tells GitHub Pages to serve the files as they are
```

## Making a new map
Copy `maps/map1.json` to `maps/map2.json`, edit the `tiles`, set `"next": "map2"` on the map before it,
and drop a `map2.mp3` in `music/`. See `maps/README.md` for the tile symbols.
