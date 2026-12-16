import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The site is served under the path of PUBLIC_URL (https://dexvra.io/dexvote →
// "/dexvote/"), so every asset and API URL in the build must carry it. Read from
// the environment, else from ../server/.env (what the server itself uses), else
// the same default as server/src/config.js.
function publicUrl() {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL;
  try {
    const env = readFileSync(fileURLToPath(new URL("../server/.env", import.meta.url)), "utf8");
    const m = env.match(/^PUBLIC_URL=(.*)$/m);
    const v = m && m[1].trim().replace(/^["']|["']$/g, "");
    if (v) return v;
  } catch {
    /* no server/.env: use the default */
  }
  return "https://dexvra.io/dexvote";
}
function basePath(url) {
  let p = "/";
  try {
    p = new URL(url).pathname;
  } catch {
    return "/";
  }
  p = p.replace(/\/+$/, "");
  return /^(\/[A-Za-z0-9._~-]+)*$/.test(p) ? `${p}/` : "/";
}

const base = basePath(publicUrl());

export default defineConfig({
  base,
  plugins: [react()],
  server: { proxy: { [`${base}api`]: "http://localhost:8080" } },
  build: { outDir: "dist", sourcemap: false },
});
