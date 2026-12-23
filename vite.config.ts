import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

/** Writes sw.js with the exact files of this build. Any change to them makes a new version. */
function serviceWorker(): Plugin {
  return {
    name: "nobroke-service-worker",
    apply: "build",
    enforce: "post",
    applyToEnvironment: (environment) => environment.name === "client",
    generateBundle: {
      order: "post",
      handler(_, bundle) {
        const source = readFileSync("src/sw.js", "utf8");
        const hash = createHash("sha256").update(source);
        // Vietnamese letters ship with the font, but the app never shows them.
        // The PDF reader is large and rarely needed, so it is fetched only when a PDF is chosen.
        const built = Object.values(bundle).filter((file) => !/vietnamese|\/pdf[.-]|\.map$/.test(file.fileName));
        const files = ["/"];
        for (const file of built.sort((a, b) => a.fileName.localeCompare(b.fileName))) {
          hash.update(file.type === "chunk" ? file.code : file.source);
          if (file.fileName !== "index.html" && !file.fileName.startsWith(".")) files.push(`/${file.fileName}`);
        }
        for (const name of readdirSync("public").sort()) {
          hash.update(readFileSync(`public/${name}`));
          if (name !== "_headers") files.push(`/${name}`);
        }
        this.emitFile({
          type: "asset",
          fileName: "sw.js",
          source: source.replace("__VERSION__", hash.digest("hex").slice(0, 12)).replace('["__FILES__"]', JSON.stringify(files)),
        });
      },
    },
  };
}

// `--mode demo` builds only the pages, with made-up data and no server, for the public demo.
export default defineConfig(({ mode }) =>
  mode === "demo"
    ? { plugins: [react(), tailwindcss()], build: { outDir: "dist/demo" } }
    : { plugins: [react(), tailwindcss(), cloudflare(), serviceWorker()] },
);
