# Set up your own NoBroke

You will end up with your own copy at your own address, on Cloudflare's free plan.

You need:

- a [Cloudflare account](https://dash.cloudflare.com/sign-up)
- [Node](https://nodejs.org) 22.13 or newer
- [Git](https://git-scm.com)

## 1. Get the code

In a terminal:

```
git clone https://github.com/noeljj77/NoBroke.git
cd NoBroke
npm install
npx wrangler login
```

The last one opens your browser so you can let Wrangler, Cloudflare's own tool, use your account.

## 2. Make a database

```
npx wrangler d1 create nobroke
```

If it offers to add the database to your settings file, say no. NoBroke already has a place for it.

It prints a `database_id`. Open `wrangler.jsonc` and put yours in place of the one there. It is only an address, not a password.

## 3. Choose a passcode

```
npx wrangler secret put APP_PASSCODE
```

Type a passcode of at least 10 characters. It is the only thing protecting your data, so make it long and don't reuse one. If you're asked whether to create a new Worker called `nobroke`, say yes.

Cloudflare keeps the passcode as a secret. Never put it in a file you commit.

## 4. Put it online

```
npm run deploy
```

This builds the app, sets up the database and publishes it. On a new Cloudflare account you may be asked to choose a `workers.dev` name first. When it finishes, it prints your address.

Open it, enter your passcode and answer the few questions. At the end you can import a bank statement, or skip that and do it later in Settings.

## 5. Install it on your iPhone

1. Open your address in Safari.
2. Tap Share, then **Add to Home Screen**.
3. Open NoBroke from its new icon and enter your passcode again.

Then, in NoBroke's Settings:

- **Reminders** asks to send notifications. iPhones only allow this from the Home Screen icon.
- **Automatic payments** gives you a key and the steps for the Shortcuts app.
- **Bank statement** imports a CSV or PDF.

## Update it later

```
git pull
npm install
npm run deploy
```

Your data stays where it is. NoBroke offers a Refresh the next time you open it.

If `git pull` complains about `wrangler.jsonc`, that is your database's address. Run `git stash`, then `git pull`, then `git stash pop`.

## Change your passcode

Run step 3 again. Every device has to sign in again with the new one.

## Publish a demo

You don't need this to use NoBroke. The demo is a separate build with made-up data, no server and no database.

```
npx wrangler pages project create my-demo --production-branch main
npm run build
node scripts/deploy-demo.mjs my-demo
```

Choose a name of your own in place of `my-demo`. If Wrangler offers to make a Worker instead, add `--force` to the first command. A Worker works too, but its address includes your account's `workers.dev` name, which is also in your real tracker's address.

## If something goes wrong

- **It says APP_PASSCODE is missing.** Do step 3, then run `npm run deploy` again.
- **It can't find the database.** Check that the `database_id` in `wrangler.jsonc` is the one from step 2.
- **You forgot the passcode.** Do step 3 with a new one. Your data is not lost.
- **An iPhone shortcut stopped working.** Make a new key in Settings and paste it into the shortcut.
