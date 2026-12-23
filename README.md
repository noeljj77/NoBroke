# NoBroke

A personal expense and subscription tracker for one person who spends in both Indian rupees and UAE dirhams. Built to be installed on an iPhone Home Screen.

What works so far:

- Type `18 shawarma` or `45 aed careem yesterday` to log an expense, or tap a usual one
- See what is safe to spend today, in either currency
- Record refunds, and money friends owe you
- Spread a big one-off over the month, or leave it out
- Search, edit, undo, back up and restore
- Try it all with sample data from the sign-in screen

Installing on iPhone, offline use and subscriptions come next.

## Run it locally

You need Node 22.12 or newer.

```
npm install
cp .dev.vars.example .dev.vars
npm run db:local
npm run dev
```

Set your own `APP_PASSCODE` in `.dev.vars`. It must be at least 10 characters.

## Checks

```
npm run typecheck
npm run lint
npm test
npm run build
npx playwright install webkit
npm run test:e2e
```

The last one tests the built app in WebKit at iPhone size, so run the build first.
