import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const packagePaths = [
  path.join(root, "package.json"),
  path.join(root, "apps/api/package.json"),
  path.join(root, "apps/web/package.json"),
];

const forbidden = ["express", "fastify", "hono", "@types/express"];
const failures = [];

for (const packagePath of packagePaths) {
  if (!fs.existsSync(packagePath)) {
    failures.push(`Missing package.json: ${packagePath}`);
    continue;
  }
  const pkg = JSON.parse(fs.readFileSync(packagePath, "utf8"));
  for (const section of ["dependencies", "devDependencies", "optionalDependencies"]) {
    const deps = pkg[section] || {};
    for (const name of forbidden) {
      if (deps[name]) {
        failures.push(`${path.relative(root, packagePath)} still declares ${name}`);
      }
    }
  }
}

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (
      entry.name === "node_modules" ||
      entry.name === ".next" ||
      entry.name === "dist" ||
      entry.name === ".git"
    ) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
      continue;
    }
    if (!/\.(ts|tsx|js|mjs|cjs)$/.test(entry.name)) continue;
    const text = fs.readFileSync(full, "utf8");
    if (
      /\bfrom\s+["']express["']/.test(text) ||
      /\brequire\(["']express["']\)/.test(text) ||
      /\bfrom\s+["']fastify["']/.test(text) ||
      /\bfrom\s+["']hono["']/.test(text)
    ) {
      failures.push(`Forbidden framework import in ${path.relative(root, full)}`);
    }
  }
}

walk(path.join(root, "apps"));
walk(path.join(root, "tests"));

if (failures.length > 0) {
  console.error("verify-no-express failed:");
  for (const failure of failures) console.error(` - ${failure}`);
  process.exit(1);
}

console.log("verify-no-express: ok (no Express/Fastify/Hono)");
