import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const webSrc = path.join(root, "apps/web/src");
const failures = [];

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".next") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
      continue;
    }
    if (!/\.(ts|tsx|js|mjs|cjs)$/.test(entry.name)) continue;
    const text = fs.readFileSync(full, "utf8");
    if (text.includes("NEXT_PUBLIC_POC_API_ACCESS_TOKEN")) {
      failures.push(path.relative(root, full));
    }
  }
}

walk(webSrc);

const apiClient = path.join(webSrc, "lib/api-client.ts");
if (fs.existsSync(apiClient)) {
  const text = fs.readFileSync(apiClient, "utf8");
  if (/Authorization\s*:\s*`Bearer/.test(text) || /authorization.*Bearer/i.test(text)) {
    failures.push("apps/web/src/lib/api-client.ts still sets Authorization Bearer");
  }
}

if (failures.length > 0) {
  console.error("verify-no-public-poc-token failed:");
  for (const failure of failures) console.error(` - ${failure}`);
  process.exit(1);
}

console.log(
  "verify-no-public-poc-token: ok (no NEXT_PUBLIC POC token; browser client has no Bearer)",
);
