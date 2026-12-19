import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { hashPassword, verifyPassword } from "./password";

test("hash and verify", () => {
  const h = hashPassword("correct-horse-42");
  assert.ok(verifyPassword("correct-horse-42", h));
  assert.ok(!verifyPassword("correct-horse-4", h));
  assert.ok(!verifyPassword("x", "garbage"));
  assert.ok(!verifyPassword("x", undefined));
});

test("hash from the setup helper verifies in the app", () => {
  const h = execFileSync("node", ["scripts/rw-json.mjs", "hash-password"], {
    env: { ...process.env, SNAX_PW: "correct-horse-42" },
  }).toString();
  assert.match(h, /^scrypt:16384:8:1:/);
  assert.ok(verifyPassword("correct-horse-42", h));
  assert.ok(!verifyPassword("wrong", h));
});
