/**
 * Build a handover ZIP of the POC working tree.
 * Excludes secrets, dependencies, git metadata, and build caches.
 * Does not print file contents.
 */
import { spawnSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const stage = path.join(root, ".handover-stage");
const zipPath = path.join(root, "digilocker-document-poc-reema-handover.zip");

function skip(rel) {
  const norm = rel.replace(/\\/g, "/").replace(/^\.\//, "");
  const base = path.posix.basename(norm);
  if (/(^|\/)(\.git|node_modules|\.next|dist|coverage|\.handover-stage)(\/|$)/.test(norm)) {
    return true;
  }
  if (norm.startsWith("docs/readiness/local")) return true;
  if (base.endsWith(".zip") || base.endsWith(".log") || base.endsWith(".tsbuildinfo")) return true;
  if (base === ".env" || base === ".env.local" || base === ".env.production") return true;
  if (base.startsWith(".env.") && !base.endsWith(".example")) return true;
  return false;
}

function copyTree(from, rel) {
  const entries = readdirSync(from, { withFileTypes: true });
  for (const entry of entries) {
    const nextRel = rel ? `${rel}/${entry.name}` : entry.name;
    if (skip(nextRel)) continue;
    const src = path.join(from, entry.name);
    const dest = path.join(stage, nextRel);
    if (entry.isDirectory()) {
      mkdirSync(dest, { recursive: true });
      copyTree(src, nextRel);
    } else if (entry.isFile()) {
      mkdirSync(path.dirname(dest), { recursive: true });
      cpSync(src, dest);
    }
  }
}

rmSync(stage, { recursive: true, force: true });
rmSync(zipPath, { force: true });
mkdirSync(stage, { recursive: true });
copyTree(root, "");

const packed = spawnSync(
  "tar",
  ["-a", "-c", "-f", zipPath, "-C", stage, "."],
  { stdio: "inherit" },
);
if (packed.status !== 0) {
  process.exit(packed.status ?? 1);
}

const listing = spawnSync("tar", ["-tf", zipPath], { encoding: "utf8" });
if (listing.status !== 0) process.exit(listing.status ?? 1);
const names = listing.stdout.split(/\r?\n/).filter(Boolean);
const badNames = names.filter((name) => skip(name));
if (badNames.length > 0) {
  console.error(`handover zip rejected: ${badNames.length} forbidden paths`);
  process.exit(1);
}

const privateKeyMarker = ["BEGIN ", "PRIVATE ", "KEY"].join("");
const certificateMarker = ["BEGIN ", "CERTIFICATE"].join("");
for (const name of names) {
  if (!name || name.endsWith("/")) continue;
  const full = path.join(stage, name);
  let text = "";
  try {
    const info = statSync(full);
    if (!info.isFile() || info.size > 2_000_000) continue;
    text = readFileSync(full, "utf8");
  } catch {
    continue;
  }
  if (text.includes(privateKeyMarker) || text.includes(certificateMarker)) {
    console.error(`handover zip rejected: private key material in ${name}`);
    process.exit(1);
  }
}

rmSync(stage, { recursive: true, force: true });
console.log(
  `handover zip ok: ${names.length} entries, no env secrets or private keys detected`,
);
