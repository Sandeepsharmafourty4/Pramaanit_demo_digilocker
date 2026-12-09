#!/usr/bin/env node
/**
 * Pre-git-init / CI check: ensure .env is covered by .gitignore.
 * Does not initialize git. Does not print credential values.
 */
import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const gitignorePath = path.join(root, ".gitignore");
const envPath = path.join(root, ".env");

function fail(message) {
  console.error(`verify-env-gitignore: FAIL — ${message}`);
  process.exit(1);
}

function ok(message) {
  console.log(`verify-env-gitignore: OK — ${message}`);
}

if (!existsSync(gitignorePath)) {
  fail(".gitignore is missing");
}

const gitignore = readFileSync(gitignorePath, "utf8");
const lines = gitignore
  .split(/\r?\n/)
  .map((line) => line.trim())
  .filter((line) => line && !line.startsWith("#"));

const coversEnv = lines.some(
  (line) => line === ".env" || line === "/.env" || line === "**/.env",
);

if (!coversEnv) {
  fail(".gitignore does not list .env (required before any git init)");
}

ok(".gitignore lists .env");

const gitDir = path.join(root, ".git");
if (existsSync(gitDir)) {
  const check = spawnSync("git", ["check-ignore", "-v", ".env"], {
    cwd: root,
    encoding: "utf8",
  });
  if (check.status !== 0) {
    fail("git repository exists but .env is not ignored by git check-ignore");
  }
  ok("git check-ignore confirms .env is ignored");

  const tracked = spawnSync(
    "git",
    ["ls-files", "--error-unmatch", ".env"],
    { cwd: root, encoding: "utf8" },
  );
  if (tracked.status === 0) {
    fail(".env is tracked by git — remove it from the index before continuing");
  }
  ok(".env is not tracked");
} else {
  ok("no .git yet; .gitignore is ready for future git init");
}

if (existsSync(envPath)) {
  ok(".env exists locally (expected; must stay untracked)");
}

process.exit(0);
