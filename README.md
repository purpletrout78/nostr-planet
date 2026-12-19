# Nostr Planet

A browser survival-sandbox on a tiny round planet, for one to four players. Every Nostr public key grows its own planet. The planet turns, so half of it is always dark. Gather and build in the sunlight, hold back the Static when night reaches your relays, and light all six to win.

Built for OpenGame Game Jam #1.

## Run it

Needs Node 20.19 or newer.

```bash
npm install
npm run dev      # play locally
npm test         # a bot plays whole runs without graphics
npm run build    # static files in dist/
```

## How Nostr is used

[Nostr](https://nostr.org/) is an open social network that no single company runs. People publish small signed messages, called events, to servers called relays. Every event has a **kind**, a number that says what it is. A Nostr key works like an account name.

The game connects to three public relays: `relay.damus.io`, `nos.lol` and `relay.primal.net`.

### Your key and your planet

- **Planet.** A public key seeds the terrain, colours, relay positions and planet trait, so the same key always grows the same planet. Paste any `npub` to visit that planet. This uses only the key and fetches nothing from Nostr.
- **Identity.** The game creates a key in your browser on first launch, with no sign-in. It is encrypted in IndexedDB with a WebCrypto key that scripts cannot export. Code running on the same page could still use it, so treat it as a game identity.

### Event kinds the game reads

The host, or a solo player, listens for new public events and turns them into weather.

| Kind | On Nostr | In the game |
| --- | --- | --- |
| `1` | A short post | Queues one falling star. Reach it to collect 3 or more shards |
| `6` | A repost | Queues two falling stars |
| `7` | A reaction, such as a like | Adds one point to the aurora bar. At 30 points the aurora heals players, buildings and lit relays, and everyone fires 50% faster for 14 seconds |
| `5` | A deletion request | From night 2, can spawn an echo: a tougher enemy that hunts players and pays 6 shards |

Some limits keep this fair, however busy the network is:

- Stars normally fall at least 11 seconds apart. Upgrades and the Magnetic trait shorten that.
- Auroras are at least 55 seconds apart, and echoes at least 50.
- The game checks the signature of every event it uses, and takes at most four a second.
- An author who was just counted is skipped until 12 others have been.
- Post text is never shown, because it is unmoderated. The activity list shows only a shortened `npub`.

With no connection, or with live activity turned off in Settings, a local simulation sends the same four kinds so the rules still work.

### Event kinds the game publishes

| Kind | When | What it contains |
| --- | --- | --- |
| `27420` | Only when you host or join co-op | The introduction between two browsers, described below. This number was picked for this game and is not a Nostr standard. It is in the ephemeral range (20000 to 29999), which relays are not expected to store |
| `1` | Only if you press **Post to Nostr** after a run, then confirm | A public note with your result. It is tagged `nostrplanet` and mentions the key the planet grew from |

## How co-op works

The game does not use PeerJS. It uses WebRTC, the browser feature PeerJS is built on, directly. PeerJS needs a signalling server to introduce players to each other, and here Nostr relays do that job. The game needs no server of its own.

### Connecting

All three messages are kind `27420` events with a `t` tag of `nostrplanet-` plus the room code. Open planets also listen on the shared code `OPENWORLD`.

1. **`hello`**: the guest asks to join, and repeats this every 3 seconds until someone answers. It is not encrypted, and holds only a random session id.
2. **`offer`**: the host replies with its WebRTC connection details.
3. **`answer`**: the guest replies with its own.

The offer and answer contain network addresses, so they are encrypted with NIP-44 for the other player only. After that the browsers talk directly, and no game traffic passes through Nostr.

### Playing

One browser hosts and runs the game rules for up to three guests. Messages are JSON on one ordered, reliable WebRTC data channel.

| Message | Direction | Purpose |
| --- | --- | --- |
| `hello` | Host to guest | The whole planet, sent once on joining |
| `s` | Host to guests | A snapshot of players, enemies, resources and effects, about 15 times a second. Buildings are added when one changes, or about every 1.6 seconds |
| `p` | Guest to host | Position, aim and trigger, about 15 times a second |
| `a` | Guest to host | An action: build, upgrade, salvage, light a relay, pick an upgrade, call the night early or ping |
| `no` | Host to guest | Why an action was refused |

Guests move their own character instantly, and the host decides everything else, including damage and resources. If the host leaves, each guest keeps a copy of the planet and plays on alone.

Public STUN servers from Google and Cloudflare help the browsers find a route to each other. There is no TURN relay, so players on some strict networks cannot connect. Players in the same game can see each other's IP address, and the Nostr relays see the address of everyone who connects. The main menu says so.

## Technologies used

| Technology | Used for |
| --- | --- |
| [TypeScript](https://www.typescriptlang.org/) | All game code |
| [Three.js](https://threejs.org/) | 3D rendering over WebGL 2, with custom shaders and instanced models |
| [nostr-tools](https://github.com/nbd-wtf/nostr-tools) | Keys, signing, signature checks, `npub` encoding and NIP-44 encryption |
| WebSocket | Connections to Nostr relays, through a small client in `src/nostr.ts` |
| WebRTC | Direct co-op connections between browsers |
| Web Audio | Sound effects and music, synthesised while you play |
| IndexedDB and Web Crypto | Storing the player's key, encrypted |
| localStorage | Saved game, settings and best score |
| [OpenGame SDK](https://docs.opengame.io/reference/sdk) | Leaderboard, achievements, invite links, pause and mute |
| [Vite](https://vite.dev/) | Development server and static build |
| [Playwright](https://playwright.dev/) | Browser tests, including two-browser co-op |
| Unbounded and Rubik, from [Fontsource](https://fontsource.org/) | Fonts |

The menus and HUD are plain HTML and CSS with no UI framework. Walking, gravity and collisions on the sphere are custom code, with no physics engine.

The game was built with Claude Code.

## Code map

| File | What it does |
| --- | --- |
| `src/sim.ts` | Game rules, with no graphics. Also saves and network snapshots |
| `src/planet.ts` | Turns a key into a planet |
| `src/defs.ts` | Balance: buildings, enemies, upgrades |
| `src/view.ts`, `src/models.ts` | Three.js rendering and generated models |
| `src/nostr.ts`, `src/net.ts` | Keys, relays, live activity, co-op |
| `src/audio.ts` | Synthesised sound and music |
| `tools/` | Bot runs and browser tests |

## Assets

All models, textures, sounds and music are generated by the code in this repository. Fonts and libraries are listed in `public/licenses.txt`.
