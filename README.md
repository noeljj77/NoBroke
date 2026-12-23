# NoBroke

An expense and subscription tracker for one person who spends in both Indian rupees and UAE dirhams. It answers one question first: what is safe to spend today?

**[Try the demo](https://nobroke-demo.pages.dev)**. It opens straight away with made-up data, and nothing you type leaves your device.

<p>
  <img src="docs/images/home.png" width="200" alt="Home: AED 115 is safe to spend today, with spending for the month below it">
  <img src="docs/images/import.png" width="200" alt="Importing a statement: what did you pay Meera Homes for? with a button for each category">
  <img src="docs/images/subscriptions.png" width="200" alt="Subscriptions: a trial to cancel by Sunday, and what everything costs in a year">
  <img src="docs/images/wrapped.png" width="200" alt="Wrapped: 2 no-spend days, shown on a calendar of December">
</p>

The people and amounts in these pictures are made up.

## What it does

- **Quick to log.** Type `18 shawarma` or `45 aed careem yesterday`, or tap one of your usual ones.
- **Safe to spend today**, in either currency, with bills still to come already taken off.
- **Statement import.** Choose a CSV or PDF from your bank and say what each shop was once. The file is read on your device and never uploaded.
- **Automatic payments.** An iPhone shortcut can send UPI texts and Apple Pay payments. Each waits for you to review it before it counts.
- **Subscriptions, bills and free trials**, logged on the day they charge, with a reminder 2 days before a charge, a trial ending or a cancel by date.
- **Refunds and friends** who owe you money, and big one-offs you can spread over the month or leave out.
- **Wrapped.** See any month as a story, and share a card that hides the amounts.
- **Works offline.** Install it on your Home Screen, add expenses with no signal, and they sync later.
- **Yours to keep.** Search, edit, undo, back up and restore.

Statement import has only been tested on made-up statements so far. Every bank lays them out differently, so check what it found before you add it.

## Run your own copy

It runs on Cloudflare's free plan, with your data in your own database. **[Follow the setup guide](docs/setup.md)**.

Each copy is for one person: there is one passcode and no accounts.

## Work on it

You need Node 22.13 or newer.

```
npm install
cp .dev.vars.example .dev.vars
npm run db:local
npm run dev
```

Set your own `APP_PASSCODE` in `.dev.vars`. It must be at least 10 characters.

Before sending a change, run the checks:

```
npm run typecheck
npm run lint
npm test
npm run build
npx playwright install webkit chromium
npm run test:e2e
```

The last one tests the built app at iPhone size, including accessibility, so run the build first.

| Folder | What is in it |
| --- | --- |
| `src` | The app: React, TypeScript and Tailwind |
| `worker` | The server: Hono on Cloudflare Workers, with a D1 database |
| `shared` | Money, dates, statements and other rules both sides use |
| `migrations` | The database's tables |
| `tests` | Unit, server and browser tests |

Exchange rates come from [Exchange Rate API](https://www.exchangerate-api.com).

## Licence

[MIT](LICENSE). You can use, change and share it, as long as you keep the notice.
