import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const projectRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const workerPath = resolve(projectRoot, "dist/server/index.js");
const manifestPath = resolve(projectRoot, "dist/.openai/hosting.json");

const [source, manifest] = await Promise.all([
  readFile(workerPath, "utf8"),
  readFile(manifestPath, "utf8"),
]);
JSON.parse(manifest);

assert.ok(source.length);
const workerModule = await import(pathToFileURL(workerPath).href);
assert.equal(
  typeof workerModule.default?.fetch,
  "function",
  `${pathToFileURL(workerPath)} must export default.fetch`,
);

const page=await workerModule.default.fetch(new Request("https://knh.test/"),{});
const html=await page.text();
for(const match of html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)){
  const res=await workerModule.default.fetch(new Request("https://knh.test"+match[1]),{});
  assert.equal(res.status,200,match[1]);
}
console.log("Validated Worker entry, homepage and asset paths");
