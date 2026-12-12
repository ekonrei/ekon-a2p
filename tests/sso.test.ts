// HighLevel's signed sign-in note (lib/ghlSso.ts): only a note sealed with EKON's secret is read, and it names one sub-account.
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { openSso } from "../lib/ghlSso.ts";

/** Seals like CryptoJS.AES.encrypt(text, passphrase) (OpenSSL "Salted__", EVP_BytesToKey MD5, AES-256-CBC). */
function seal(text: string, pass: string): string {
  const salt = crypto.randomBytes(8);
  let prev = Buffer.alloc(0); const parts: Buffer[] = [];
  while (Buffer.concat(parts).length < 48) { prev = crypto.createHash("md5").update(Buffer.concat([prev, Buffer.from(pass), salt])).digest(); parts.push(prev); }
  const kiv = Buffer.concat(parts);
  const c = crypto.createCipheriv("aes-256-cbc", kiv.subarray(0, 32), kiv.subarray(32, 48));
  return Buffer.concat([Buffer.from("Salted__"), salt, c.update(text, "utf8"), c.final()]).toString("base64");
}

test("a note sealed with the secret names its sub-account and user", () => {
  const n = seal(JSON.stringify({ userId: "u1", activeLocation: "LocA1234567", companyId: "c1", type: "location", newField: 1 }), "secret-1");
  assert.deepEqual(openSso(n, "secret-1"), { locationId: "LocA1234567", userId: "u1", companyId: "c1", type: "location" });
});

test("a note sealed with another secret, junk, or no secret is worth nothing", () => {
  const n = seal(JSON.stringify({ userId: "u1", activeLocation: "LocA1234567" }), "guess");
  assert.equal(openSso(n, "secret-1"), null);
  assert.equal(openSso("not a note", "secret-1"), null);
  assert.equal(openSso(n, ""), null);
  assert.equal(openSso(seal(JSON.stringify({ activeLocation: "LocA1234567" }), "secret-1"), "secret-1"), null, "every real note names a user");
});
