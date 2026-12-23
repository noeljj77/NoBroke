# NoBroke

A personal expense and subscription tracker for one person who spends in both Indian rupees and UAE dirhams. Built to be installed on an iPhone Home Screen.

It is in early development. The money logic and the API come first, then the app screens.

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
```
