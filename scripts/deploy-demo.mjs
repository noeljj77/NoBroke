// Publishes the public demo with Cloudflare Pages. Pass another project name to use your own.
// The files are copied to an empty folder first. Wrangler looks for settings in the folders above it,
// and from inside this project it would pick up the real app's, database included.
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const project = process.argv[2] ?? "nobroke-demo";
const wrangler = resolve(createRequire(import.meta.url).resolve("wrangler/package.json"), "../bin/wrangler.js");
const away = mkdtempSync(join(tmpdir(), "nobroke-demo-"));
cpSync("dist/demo", join(away, "site"), { recursive: true });
// Without this, Pages answers every unknown address with the app itself.
writeFileSync(join(away, "site/404.html"), "<!doctype html><html lang=\"en\"><title>Not found</title><h1>Not found</h1><p><a href=\"/\">Open the demo</a></p></html>\n");
const { status } = spawnSync(process.execPath, [wrangler, "pages", "deploy", "site", "--project-name", project, "--branch", "main"], { stdio: "inherit", cwd: away });
rmSync(away, { recursive: true, force: true });
process.exit(status ?? 1);
