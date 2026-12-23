// Runs the built app with its own empty database, a test passcode and a fixed exchange rate.
import { execSync, spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { resolve } from "node:path";

const store = resolve(".wrangler/e2e");
rmSync(store, { recursive: true, force: true });
const env = { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false" };
const run = (command) => execSync(command, { stdio: "inherit", env });
const database = `npx wrangler d1`;
run(`${database} migrations apply DB --local --persist-to "${store}"`);
const now = Date.now();
const seed = `INSERT INTO market_rates VALUES ('2026-01-01', 25, ${now}); UPDATE rate_check SET at = ${now};`;
run(`${database} execute DB --local --persist-to "${store}" --command "${seed}"`);
const server = spawn(
  `npx wrangler dev --config dist/nobroke/wrangler.json --persist-to "${store}" --port 4180 --var APP_PASSCODE:e2e-test-passcode`,
  { stdio: "inherit", env, shell: true },
);
server.on("exit", (code) => process.exit(code ?? 0));
