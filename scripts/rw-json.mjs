#!/usr/bin/env node
/**
 * Tiny JSON helper for setup-railway.bat (batch files can't parse JSON).
 * Reads Railway CLI `--json` output on stdin.
 *
 *   project-id <name>      print the id of the project called <name>  (exit 1 if none)
 *   has-service <name>     exit 0 if a service called <name> exists
 *   has-key <KEY>          exit 0 if a variable KEY exists
 *   get-key <KEY>          print the value of variable KEY            (exit 1 if none)
 *   railway-domain         print the *.up.railway.app domain          (exit 1 if none)
 *   latest-status          print status of the newest deployment (exit 1 if none)
 *   latest-id              print id of the newest deployment     (exit 1 if none)
 *   hash-password          print a scrypt hash of $SNAX_PW            (no stdin)
 *   gen-secret             print a random 32-byte base64url secret     (no stdin)
 *   version-ok <min> <v>   exit 0 if version v >= min                  (no stdin)
 *
 * Names are compared case-insensitively. The output shape of the CLI is
 * searched recursively, so small format changes don't break the script.
 */
import { randomBytes, scryptSync } from "node:crypto";

const [cmd, arg = "", arg2 = ""] = process.argv.slice(2);

// Commands that don't read stdin.
if (cmd === "gen-secret") {
  process.stdout.write(randomBytes(32).toString("base64url"));
  process.exit(0);
}
if (cmd === "hash-password") {
  const pw = process.env.SNAX_PW ?? "";
  if (pw.length < 8) {
    process.stderr.write("rw-json: password must be at least 8 characters\n");
    process.exit(1);
  }
  const salt = randomBytes(16);
  const hash = scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 });
  process.stdout.write(`scrypt:16384:8:1:${salt.toString("base64url")}:${hash.toString("base64url")}`);
  process.exit(0);
}
if (cmd === "version-ok") {
  const parse = (v) => String(v).replace(/^v/, "").split(".").map((n) => parseInt(n, 10) || 0);
  const [a, b] = [parse(arg2), parse(arg)];
  for (let i = 0; i < 3; i++) {
    if ((a[i] ?? 0) > (b[i] ?? 0)) process.exit(0);
    if ((a[i] ?? 0) < (b[i] ?? 0)) process.exit(1);
  }
  process.exit(0);
}

let raw = "";
for await (const chunk of process.stdin) raw += chunk;

let data;
try {
  data = JSON.parse(raw.trim() || "null");
} catch {
  // Some CLI versions print one JSON object per line.
  try {
    data = raw.trim().split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
  } catch {
    process.stderr.write("rw-json: could not parse Railway CLI output\n");
    process.exit(3);
  }
}

/** Every object anywhere in the value, plus every string. */
function walk(v, objs = [], strs = []) {
  if (Array.isArray(v)) v.forEach((x) => walk(x, objs, strs));
  else if (v && typeof v === "object") {
    objs.push(v);
    Object.values(v).forEach((x) => walk(x, objs, strs));
  } else if (typeof v === "string") strs.push(v);
  return { objs, strs };
}

const { objs, strs } = walk(data);
const same = (a, b) => String(a ?? "").toLowerCase() === String(b ?? "").toLowerCase();

switch (cmd) {
  case "project-id": {
    // Only top-level entries are projects; nested ones are services/environments.
    const top = Array.isArray(data)
      ? data
      : data?.projects?.edges ?? data?.projects ?? data?.data?.projects?.edges ?? [];
    const list = (Array.isArray(top) ? top : []).map((x) => x?.node ?? x);
    const p = list.find((o) => o && same(o.name, arg) && typeof o.id === "string");
    if (!p) process.exit(1);
    process.stdout.write(p.id);
    break;
  }
  case "has-service": {
    const named = (o) => same(o.name, arg) || same(o.serviceName, arg);
    process.exit(objs.some(named) ? 0 : 1);
    break;
  }
  case "has-key": {
    const found =
      objs.some((o) => Object.prototype.hasOwnProperty.call(o, arg)) ||
      objs.some((o) => same(o.name, arg) || same(o.key, arg));
    process.exit(found ? 0 : 1);
    break;
  }
  case "get-key": {
    const direct = objs.find((o) => typeof o[arg] === "string");
    const named = objs.find((o) => (same(o.name, arg) || same(o.key, arg)) && typeof o.value === "string");
    const v = direct ? direct[arg] : named?.value;
    if (!v) process.exit(1);
    process.stdout.write(v);
    break;
  }
  case "railway-domain": {
    const d = strs.find((s) => /\.up\.railway\.app$/i.test(s.replace(/^https?:\/\//, "").replace(/\/$/, "")));
    if (!d) process.exit(1);
    process.stdout.write(d.replace(/^https?:\/\//, "").replace(/\/$/, ""));
    break;
  }
  case "latest-status":
  case "latest-id": {
    const STATUSES = /^(SUCCESS|FAILED|CRASHED|REMOVED|REMOVING|BUILDING|DEPLOYING|INITIALIZING|QUEUED|WAITING|SLEEPING|SKIPPED|NEEDS_APPROVAL)$/;
    const deps = objs.filter((o) => typeof o.status === "string" && STATUSES.test(o.status.toUpperCase()) && typeof o.id === "string");
    if (deps.length === 0) process.exit(1);
    const time = (o) => Date.parse(o.createdAt ?? o.created_at ?? o.updatedAt ?? "") || 0;
    deps.sort((a, b) => time(b) - time(a));
    process.stdout.write(cmd === "latest-id" ? deps[0].id : deps[0].status.toUpperCase());
    break;
  }
  default:
    process.stderr.write(`rw-json: unknown command ${cmd}\n`);
    process.exit(2);
}
