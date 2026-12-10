# Pincast mural walk example

A mural walk app where people collect a card at each mural by typing the code on the plaque beside it, or by scanning the plaque's QR code. This app's server checks the code against the one it keeps for that mural, Pincast records the card, and the [Placecard kit's](https://www.npmjs.com/package/@pincast/placecard-kit) card table shows it. Pincast doesn't check where a person is: your app decides.

The walk is Alder Street, a made-up street with eight made-up murals and painters. The page never asks for the phone's location.

## Run it

You need Node 20.12 or later.

```sh
git clone https://github.com/pincastFM/pincast-mural-walk-example
cd pincast-mural-walk-example
npm ci
npm run dev
```

Open http://localhost:5173. Four sample cards are on the table, and four more wait under the Missing chip. With no key, the app never calls Pincast: the plaque check still runs, and says what it would record.

To try the QR route, open the link from the first mural's plaque:

http://localhost:5173/found/heron-at-dawn?code=S2JWSU

To open it on a phone on the same Wi-Fi, start the dev server with `npx vite --host` and put the Network address it prints in place of `localhost`. The plaque check needs no location, so plain http works.

## Record real collects

```sh
npm run setup
```

With no `PINCAST_KEY` in `.env`, setup asks Pincast for a test app, with no account. It saves the app's key in `.env` without printing it (only your account can read the file, and git ignores it), writes the new app's id into `shared/app.js` and the goldens, and prints the link to claim the app and the date it ends unless you do. Then it registers the set `alder-street-murals` from `data/set.json`. Its `meta.listed` is `false`, which keeps it off the Placecard map and front page.

Run `npm run dev` again. The line at the top reads "Live from the Pincast API.", and each right code records that mural's card for the guest on this device.

Each request for a test app makes a new one, so setup asks only when `.env` has no key. With a key there, it sends the set again and nothing else. It refuses a key for another app than `APP.id` in `shared/app.js`, as the routes do. A test key writes only for test people, whose ids start `test_`, so under one the app sends `test_` and the guest's token.

Building on Pincast is free: keys, the card kit, sign-in, test apps and a listing cost nothing.

## How the check works

1. Each mural has a plaque with a six-character code (capital letters and digits, with no I, L, O, 0 or 1) and a QR code that opens `/found/<mural>?code=<code>`.
2. The page sends the mural and the code to `POST /api/found`, from the form or from the QR link. After a QR link, it takes the code out of the address bar.
3. The server reads the code as people type it: small letters count as capitals, and spaces and dashes are dropped.
4. It compares the code with the one it keeps for that mural in `server/plaques.js`, in constant time: both are hashed with SHA-256, then compared with `crypto.timingSafeEqual`.
5. A missing code answers 400, a wrong code 403 and an unknown mural 404, each with a sentence the page shows. None of them calls Pincast.
6. A right code sends `postCollect` for the guest in this device's cookie, with `at` from the server's clock, and the table loads the card.

## What the check can't stop

A plaque code works for anyone who has it, including someone who saw a photo of the plaque or got the link from a friend. It's a light check: it shows the person read a plaque, not where they stood. The tour stamps example (`pincast-tour-stamps-example`) has a stronger one: a code a guide or partner's staff hands out that lasts about ten minutes. The park trail example (`pincast-park-trail-example`) checks the phone's location instead.

The codes in `server/plaques.js` are public as soon as this repository is. Change them before you put up plaques, and keep a real app's codes out of the repository, in its environment or its database. A real app would also limit wrong guesses.

## Print the plaques

```sh
npm run plaques https://murals.example.org
```

This prints each mural's code and the link its QR code opens, on the address you give (with none, `http://localhost:5173`). Put each link in a QR code maker, and print the code and the QR code on the plaque.

## Where things are

| File | What it does |
| :- | :- |
| `shared/app.js` | The app's id, name and color, its set, its face and its rarity words. |
| `data/set.json` | The set and its cards: the exact body of `PUT /v1/sets/:set`. Titles, places, painters, rarity and a short story, and no codes. The API doesn't send a set's cards back, so the app keeps this copy. |
| `data/sample-collects.json` | A saved answer of `GET /v1/sets/:set/collects`, used when there's no key. |
| `server/plaques.js` | The plaque codes and the constant-time compare. Only the server reads it. |
| `server/found.js` | `POST /api/found`: the plaque check, then the collect. |
| `server/route.js` | `GET /api/collection`: this guest's cards and the murals for the picker. |
| `server/guest.js` | The guest cookie, and the actor id it gives under a test or live key. |
| `server/pincast.js` | Holds the key: the `@pincast/api` client, the check that the key is for this app, and the error sentences. |
| `server/collection.js` | Turns the set and one guest's collects into the kit's collection with `ttFromAppSet`. |
| `server/index.js` | The production server. In development, Vite mounts the same two routes. |
| `scripts/setup.js` | `npm run setup`. |
| `scripts/plaques.js` | `npm run plaques`. |
| `src/App.vue` | The plaque form, the QR route and the card table. |
| `src/tabletop.js` | The table's config for `createTabletop`, and the calls to the two routes. |
| `src/murals.css` | The theme, the form, and the app's own face under `.ttf[data-face="mural"]`. |

## Three rules this app follows

- **The key stays on the server.** Only `server/pincast.js` reads it. The page gets the finished collection.
- **The browser doesn't choose the person.** The server gives each device a guest: a random token in an `HttpOnly`, `SameSite=Lax` cookie, marked `Secure` over https. No route takes a person's id from the page, and a guest token is never a person's id.
- **Presence data stays in the app.** The plaque codes live in `server/plaques.js`, never in `data/set.json`, the page or a call to Pincast.

## Check it

```sh
npm test        # the routes, setup and plaques against local mocks, and the kit's conformance suite
npm run build   # builds the page into dist
npm start       # serves dist and the two routes on http://127.0.0.1:4173
```

The tests never reach Pincast. They cover a right, wrong, missing and other mural's code; that a test key always sends a `test_` id and a live key the token itself; that the browser can't set the person; that every collect sends `at`; that no key means no network call; that the key never shows up in an answer or a log line; and that setup asks for one test app, saves its key with mode 600 and never prints it.

A change to the theme or the face's markup changes the goldens in `test/goldens`. Read the difference, then write them again with `UPDATE_GOLDENS=1 npm test`.

## Next

- **Go live** with a live key: put it in `.env` as `PINCAST_KEY`, set `APP.id` in `shared/app.js` to your app's id (the part of the key between `pck_` and the next underscore), run `UPDATE_GOLDENS=1 npm test`, then `npm run setup`. A live key writes real data, and no API call deletes it. [Test and live](https://docs.pincast.fm/concepts/test-and-live) covers it.
- **Sign-in and claims:** when a guest signs in, a claim moves their cards to them. After sign-in, one Pincast account holds them, and Placecard shows them all. See https://docs.pincast.fm.
- Using a coding agent? `npx skills add pincastFM/skills`

## License

MIT. See [LICENSE](LICENSE).
