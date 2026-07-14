// Prebuild step — writes public/sw.js with a unique cache version per build.
// The cache version is derived from a timestamp + 8 hex chars of randomness so
// every deploy automatically rotates cache keys and invalidates old SWs.
import { readFile, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const templatePath = resolve(root, "public/sw.template.js");
const outPath = resolve(root, "public/sw.js");

const buildHash = `${Date.now().toString(36)}-${randomBytes(4).toString("hex")}`;

const template = await readFile(templatePath, "utf8");
const out = template.replace(/__BUILD_HASH__/g, buildHash);

await writeFile(outPath, out, "utf8");
console.log(`[build-sw] wrote ${outPath} with cache version ${buildHash}`);
