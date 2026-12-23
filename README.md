# NoBroke

A personal expense and subscription tracker for one person who spends in both Indian rupees and UAE dirhams. Built to be installed on an iPhone Home Screen.

What works so far:

- Type `18 shawarma` or `45 aed careem yesterday` to log an expense, or tap a usual one
- See what is safe to spend today, in either currency
- Record refunds, and money friends owe you
- Spread a big one-off over the month, or leave it out
- Search, edit, undo, back up and restore
- Install it on an iPhone, open it with no signal, and add expenses that sync later
- Send UPI texts and Apple Pay payments from an iPhone shortcut, then review each one before it counts
- Track subscriptions, bills and free trials, with each charge logged on its day and trials flagged before they end
- See any month as a story, and share a card that hides the amounts
- Get a reminder at 9am, 2 days before a charge, a trial ending or a cancel by date
- Import a bank statement as CSV or PDF, and answer what each shop was once instead of typing months of expenses
- Try it all with sample data from the sign-in screen

## Run it locally

You need Node 22.13 or newer.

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
npx playwright install webkit chromium
npm run test:e2e
```

The last one tests the built app in WebKit at iPhone size, so run the build first.
