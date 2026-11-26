# Blue Meadow Rush — game server

This is the server that connects the host and the players. The game itself stays on GitHub Pages;
the server only keeps the rooms and passes messages along. It does not run the game.

## Run it on your computer (for testing)

```
cd server
npm install
npm start
```

It listens on port 8080. In `js/net.js`, set `SERVER_URL` to `ws://localhost:8080` while testing
locally. Only browsers on the same computer can reach that address.

## Put it online (so friends can join)

GitHub Pages can't run a server, so host this folder on any Node.js host that supports websockets.
Render is one example (it has a free plan, but it sleeps when idle, so the first connect can be slow):

1. Create a new **Web Service** and connect this repository.
2. Set **Root Directory** to `server`.
3. **Build command:** `npm install`  **Start command:** `npm start`
4. When it is live, copy its address and set it in `js/net.js`:

```js
const SERVER_URL = 'wss://your-service-name.onrender.com';
```

Use `wss://` (secure) for the address on GitHub Pages. Commit and push, and the game uses the new server.

## What it does

- Makes rooms with a 5-letter code. Public rooms are listed to players who press **Browse public games**.
- Passes messages from the host to each player, and from each player to the host.
- Tells everyone when someone joins or leaves. If the host leaves, the room closes for everyone.
- Drops players whose connection stops answering.
- Up to 6 players per room.
