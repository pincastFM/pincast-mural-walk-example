# Pincast mural walk example

A mural walk app where people collect a card at each mural by typing the code on the plaque beside it, or by scanning the plaque's QR code. Your server checks the code against the one it keeps for that mural, and Pincast records the card, which the [Placecard kit's](https://www.npmjs.com/package/@pincast/placecard-kit) card table then shows. Pincast doesn't check where a person is: your app decides.

The walk follows Alder Street, a made-up street with eight made-up murals and painters. The page never asks for the phone's location.

## Run it

You need Node 20.12 or later, and no key or account.

```sh
git clone https://github.com/pincastFM/pincast-mural-walk-example
cd pincast-mural-walk-example
npm ci
npm run dev
```

Open http://localhost:5173. Four sample cards sit on the table, and four more wait under the Missing chip. With no key, the app never calls Pincast: the check still runs and says what it would record.

To try the QR route, open the link from the first mural's plaque:

http://localhost:5173/found/heron-at-dawn?code=S2JWSU

### On a phone

Start the dev server with `npm run dev:phone` instead, then open the Network address it prints on a phone on the same Wi-Fi, in place of `localhost`. The plaque check needs no location, so plain http works.

## Record real collects

```sh
npm run setup
```

With no `PINCAST_KEY` in `.env`, setup asks Pincast for a test app, which needs no account. It saves the key in `.env` without printing it (only your account can read the file, and git ignores it), writes the test app's id into `shared/app.js` and the goldens, and prints the date the test app ends and a one-time link that keeps it past that date when you open it signed in to Pincast. Claiming the app accepts the Pincast developer terms (https://pincast.fm/developers/terms). Then it registers the set `alder-street-murals` from `data/set.json`. The set's `meta.listed` is `false`, which keeps it off the Placecard map and front page.

Each request for a test app makes a new one, so setup asks only when `.env` has no key. With a key there, it sends the set again and nothing else. It refuses a key for any app other than `APP.id` in `shared/app.js`, and says what to change.

Run `npm run dev` again. The line at the top reads "Live from the Pincast API.", and each right code records that mural's card for the guest on this phone. A test key writes only for test people, whose ids start `test_`, so the app sends `test_` plus the guest's token as the person's id.

Building on Pincast is free: keys, the card kit, sign-in, test apps and a listing cost nothing.

## How the check works

1. Each mural has a plaque with a six-character code (capital letters and digits, with no I, L, O, 0 or 1) and a QR code that opens `/found/<mural>?code=<code>`.
2. The page sends the mural and the code to `POST /api/found`, from the form or from the QR link. After a QR link, it takes the code out of the address bar.
3. The server reads the code the way people type it: it treats small letters as capitals and drops spaces and dashes.
4. It compares the code with the one it keeps for that mural in `server/plaques.js`, in constant time: it hashes both with SHA-256 and compares the hashes with `crypto.timingSafeEqual`.
5. A missing code answers 400, a wrong code 403 and an unknown mural 404, each with a sentence the page shows. None of them calls Pincast.
6. A right code sends `postCollect` for the guest in this phone's cookie, with `at` from the server's clock, and the table loads the card.

## What the check can't stop

A plaque code works for anyone who has it, including someone who saw a photo of the plaque or got the link from a friend. All the server learns is that the person has the code. For a stronger check, the [tour stamps example](https://github.com/pincastFM/pincast-tour-stamps-example) has a guide or a shop's staff show a code that lasts ten minutes. The [park trail example](https://github.com/pincastFM/pincast-park-trail-example) checks the phone's location instead.

Anyone can read the codes in `server/plaques.js`, since this repository is public. Change them before you put up plaques, and keep a real app's codes in its environment or its database, out of the repository. A real app would also limit wrong guesses.

## Print the plaques

```sh
npm run plaques https://murals.example.org
```

This prints each mural's code and the link its QR code opens, on the address you give (with none, `http://localhost:5173`). Put each link in a QR code maker, and print the code and the QR code on the plaque.

## Where things are

| File | What it does |
| :- | :- |
| `server/plaques.js` | The plaque codes and the constant-time compare. Only the server reads it. |
| `server/found.js` | `POST /api/found`: the plaque check, then the collect. |
| `server/route.js` | `GET /api/collection`: this guest's cards and the murals for the picker. |
| `server/guest.js` | The guest cookie, and the actor id the server sends Pincast for it. |
| `server/pincast.js` | The one file that reads the key: the `@pincast/api` client, the check that the key is for this app, and a sentence for each refusal. |
| `server/collection.js` | Turns the set and one guest's collects into the kit's collection with `ttFromAppSet`. |
| `server/index.js` | The production server. In development, Vite mounts the same two routes. |
| `scripts/setup.js` | `npm run setup`. |
| `scripts/plaques.js` | `npm run plaques`. |
| `shared/app.js` | The app's id, name and color, its set, its face and its rarity words. |
| `data/set.json` | The set and its cards: the exact body of `PUT /v1/sets/alder-street-murals`. Titles, places, painters, rarity and a short story, and no codes. The API doesn't send a set's cards back, so the app keeps this copy. |
| `data/sample-collects.json` | A saved answer of `GET /v1/sets/:set/collects`, which the app shows when there's no key. |
| `src/App.vue` | The plaque form, the QR route and the card table. |
| `src/tabletop.js` | The table's config for `createTabletop`, and the calls to the two routes. |
| `src/murals.css` | The theme, the form, and the app's own face under `.ttf[data-face="mural"]`. |
| `test/` | The tests. None of them reach Pincast. |

The settings live in `.env` (see `.env.example`): `PINCAST_KEY`, and `PINCAST_CLAIM_URL` after setup.

## Three rules this app follows

- **The key stays on the server.** In the running app, only `server/pincast.js` reads it, and `npm run setup` reads it from `.env`. The server sends the page the finished collection.
- **The browser never chooses the person.** The server makes a random guest token, keeps it in an `HttpOnly`, `SameSite=Lax` cookie (and marks it `Secure` over HTTPS) and reads it back. No route takes a person's id from the page: the server sets it from the guest cookie.
- **Presence data stays in the app.** The plaque codes live in `server/plaques.js`, never in `data/set.json`, the page's code or a call to Pincast.

## Check it

```sh
npm test        # 65 tests, none of which reach Pincast
npm run build   # builds the page into dist
npm start       # serves dist and the two routes on http://127.0.0.1:4173
```

The tests cover a right code, a wrong one, a missing one and another mural's code; a test key always sending a `test_` id and a live key the token itself; the browser unable to set the person; `at` sent with every collect; no network call with no key; the key in no answer and no log line; setup asking for one test app, saving its key with mode 600 and never printing it; and the kit's conformance suite.

A change to the theme or the face's markup changes the goldens in `test/goldens`. Read the difference, then write them again with `UPDATE_GOLDENS=1 npm test`.

## Next

- **A live key.** A live key writes real data, and no API call deletes it. [Test and live](https://docs.pincast.fm/concepts/test-and-live) covers taking an app live on the dashboard, which makes the key. Put it in `.env` as `PINCAST_KEY`, set `APP.id` in `shared/app.js` to your app's id (the part of the key between `pck_` and the next underscore), run `UPDATE_GOLDENS=1 npm test`, then `npm run setup`. Under a live key, the app sends the guest's token itself as the person's id.
- **Sign-in and claims.** A guest's cards belong to the cookie on one phone. When the guest signs in, a claim moves the cards to them. From then on one Pincast account holds them, and Placecard, where a person sees every card they've collected, shows them all. See [docs.pincast.fm](https://docs.pincast.fm).
- **Using a coding agent?** `npx skills add pincastFM/skills`

## License

MIT. See [LICENSE](LICENSE).
