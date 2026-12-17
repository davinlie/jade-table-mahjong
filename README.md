# Jade Table Mahjong

A 3D mahjong game in the browser. Up to four people can play together at one live table, and computer players fill any empty seats. It includes a table chat and shows who is online and who is offline.

## House rules
- **No chicken hand.** A hand only wins if it has at least one scoring pattern. Bonuses such as self-drawn or a concealed hand don't count on their own.
- **Sequences must match.** Every sequence must be in the same suit as the others, or use the same numbers. Circles 1-2-3 with Circles 4-5-6 is allowed, and so is Circles 1-2-3 with Bamboo 1-2-3. Circles 1-2-3 with Bamboo 4-5-6 is not allowed.

## Play online for free (GitHub Pages, no server)
The `docs/` folder is a static version that connects players through a free public relay (MQTT broker `broker.emqx.io`).
1. Repository Settings → Pages → Build and deployment: Source **Deploy from a branch**, Branch **main**, folder **/docs** → Save.
2. After a minute the game is live at `https://<user>.github.io/jade-table-mahjong/`.

After changing anything in `public/`, run `node build-pages.js` to refresh `docs/`. The public relay is shared and has no guarantees; game state there is visible to anyone who looks, which is fine for a casual game.

## Deploy on Render (needs a card on file, Free plan)
1. Open https://render.com/deploy?repo=REPO_URL, using this repository's URL in place of REPO_URL. You can also go to Render → New → Blueprint and pick this repository.
2. Accept the settings from `render.yaml` and click Apply.
3. Share the `https://….onrender.com` address. Anyone who opens it can join the table.

On the free plan the server sleeps after about 15 minutes without visitors. After that, the first visit takes up to a minute to load.

To open a separate table for another group, add `?table=name` to the address, for example `…onrender.com/?table=family`.

## Run locally
```
npm install
npm start   # http://localhost:3000
```

## How it works
- `server.js` serves the game and runs a small WebSocket relay. Each player shares their own state with the others.
- `public/engine.js` holds the rules, the scoring and the computer players.
- `public/app.js` handles the 3D table (three.js), the lobby, the chat and keeping the table in sync. The first player's browser runs the table. If that player leaves, another player's browser takes over automatically.
