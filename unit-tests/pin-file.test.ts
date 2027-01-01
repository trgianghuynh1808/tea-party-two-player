// PINs over JSON files, and the PIN API of a real server.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { PIN_PATH, isPin } from "../shared/src/pin.ts";
import { clientAddress } from "../server/src/auth/address.ts";
import { PinService } from "../server/src/auth/PinService.ts";
import { pinSuite, newKey } from "./pinSuite.ts";

const data = mkdtempSync(join(tmpdir(), "boba-pin-"));
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.UPSTASH_REDIS_REST_TOKEN;
process.env.DATA_DIR = data;
// Imported after the env above is set: the storage backend is picked when the module loads.
let pinStorage: typeof import("../server/src/persistence/ShopStore.ts")["pinStorage"];
let userIdOf: typeof import("../server/src/persistence/ShopStore.ts")["userIdOf"];
before(async () => void ({ pinStorage, userIdOf } = await import("../server/src/persistence/ShopStore.ts")));
after(() => rm(data, { recursive: true, force: true }));

pinSuite(() => pinStorage);

test("files hold no PIN, token or leftovers", async () => {
  const pins = new PinService(pinStorage);
  const key = newKey();
  const set = await pins.set(key, "7391", "a");
  const text = await readFile(join(data, "pins", `${userIdOf(key)}.json`), "utf8");
  assert.deepEqual(Object.keys(JSON.parse(text)).sort(), ["createdAt", "generation", "hash", "key", "salt", "version"]);
  assert.equal(set.ok && text.includes(set.token), false);
  for (const dir of ["pins", "secrets"]) assert.deepEqual((await readdir(join(data, dir))).filter((f) => !f.endsWith(".json")), []);
});

test("a PIN record that can't be parsed is not a free name, and an admin reset clears it", async () => {
  const pins = new PinService(pinStorage);
  for (const text of ["{", "null", "{}"]) {
    const key = newKey();
    await mkdir(join(data, "pins"), { recursive: true });
    await writeFile(join(data, "pins", `${userIdOf(key)}.json`), text);
    await assert.rejects(pins.set(key, "1234", "a"));
    await assert.rejects(pins.status(key, undefined));
    await pins.reset(key);
    assert.equal((await pins.set(key, "1234", "a")).ok, true);
  }
});

test("only 4 plain digits are a PIN", () => {
  for (const pin of ["0000", "0042", "9999"]) assert.equal(isPin(pin), true);
  for (const pin of ["", "123", "12345", "12a4", " 123", "123\n", "1.23", "-123", "١٢٣٤", 1234, null, ["1", "2", "3", "4"]]) assert.equal(isPin(pin), false, JSON.stringify(pin));
});

test("the address behind Render's proxy can't be chosen by the visitor", () => {
  const from = (headers: Record<string, string>, behindRender: boolean, remoteAddress = "::ffff:10.0.0.7") =>
    clientAddress({ headers, socket: { remoteAddress } } as unknown as Parameters<typeof clientAddress>[0], behindRender);
  const spoofed = { "x-forwarded-for": "1.2.3.4, 203.0.113.9, 10.1.2.3" };
  assert.equal(from(spoofed, true), "203.0.113.9");
  assert.equal(from({ ...spoofed, "cf-connecting-ip": "198.51.100.5" }, true), "198.51.100.5");
  assert.equal(from({ "cf-connecting-ip": "nonsense", "x-forwarded-for": "junk, 10.1.2.3" }, true), "10.0.0.7");
  assert.equal(from({ ...spoofed, "cf-connecting-ip": "198.51.100.5" }, false, "::ffff:192.0.2.1"), "192.0.2.1");
  assert.equal(from({ "cf-connecting-ip": "2001:db8:0:1::5" }, true), from({ "cf-connecting-ip": "2001:DB8::1:aaaa:bbbb:cccc:dddd" }, true));
  assert.notEqual(from({ "cf-connecting-ip": "2001:db8:0:1::5" }, true), from({ "cf-connecting-ip": "2001:db8:0:2::5" }, true));
});

test("the PIN API of a real server", { timeout: 90_000 }, async () => {
  const port = await new Promise<number>((resolve) => {
    const probe = createServer().listen(0, () => {
      const { port: free } = probe.address() as { port: number };
      probe.close(() => resolve(free));
    });
  });
  const { NODE_TEST_CONTEXT: _runner, RENDER: _render, ...env } = process.env;
  const server = spawn(process.execPath, ["--import", "tsx", join("server", "src", "index.ts")], {
    env: { ...env, TSX_TSCONFIG_PATH: join("server", "tsconfig.json"), PORT: String(port), DATA_DIR: join(data, "server"), ADMIN_TOKEN: "t" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  server.stdout.on("data", (d) => (log += d));
  server.stderr.on("data", (d) => (log += d));
  const url = `http://127.0.0.1:${port}`;
  const origin = { Origin: "https://client.example" };
  const post = async (path: string, body: unknown) => {
    const res = await fetch(url + path, { method: "POST", headers: { "Content-Type": "application/json", ...origin }, body: typeof body === "string" ? body : JSON.stringify(body) });
    assert.ok(["*", origin.Origin].includes(res.headers.get("access-control-allow-origin") ?? ""), `CORS on ${path} ${res.status}`);
    return { status: res.status, body: res.headers.get("content-type")?.includes("json") ? await res.json() : undefined };
  };
  const admin = async (method: string, token = "t") => {
    const res = await fetch(`${url}/admin/users/PIN%20Api/pin`, { method, headers: { Authorization: `Bearer ${token}` } });
    return { status: res.status, body: await res.json() };
  };
  try {
    for (const end = Date.now() + 40_000; !(await fetch(`${url}/health`).then((r) => r.ok, () => false)); await new Promise((r) => setTimeout(r, 50)))
      assert.ok(Date.now() < end, `server start: ${log}`);
    const preflight = await fetch(url + PIN_PATH.login, { method: "OPTIONS", headers: { ...origin, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type" } });
    assert.equal(preflight.status, 204);
    assert.match(preflight.headers.get("access-control-allow-headers") ?? "", /content-type/i);
    // What a client gets from a server without this API: a 404 it can read.
    assert.equal((await post("/player-pin/unknown", {})).status, 404);

    const username = "Pin api";
    assert.deepEqual(await post(PIN_PATH.status, { username }), { status: 200, body: { hasPin: false, authorized: true } });
    assert.deepEqual(await post(PIN_PATH.login, { username, pin: "4826" }), { status: 409, body: { error: "no_pin" } });
    assert.deepEqual(await post(PIN_PATH.set, { username, pin: 4826 }), { status: 400, body: { error: "bad_pin" } });
    assert.deepEqual(await post(PIN_PATH.set, { username: "?", pin: "4826" }), { status: 400, body: { error: "bad_name" } });
    for (const broken of ['{"username":"Pin api","pin":4826', "[]", "null"]) assert.equal((await post(PIN_PATH.set, broken)).status, 400);
    const set = await post(PIN_PATH.set, { username, pin: "4826" });
    assert.equal(set.status, 200);
    const { pinToken } = set.body;
    assert.deepEqual(await post(PIN_PATH.set, { username, pin: "4826" }), { status: 409, body: { error: "already_set" } });
    assert.deepEqual(await post(PIN_PATH.status, { username: " PIN  API ", pinToken }), { status: 200, body: { hasPin: true, authorized: true } });
    assert.deepEqual(await post(PIN_PATH.login, { username, pin: "1111" }), { status: 401, body: { error: "wrong_pin", triesLeft: 4, retryAfterMs: 0 } });
    assert.equal((await post(PIN_PATH.login, { username, pin: "4826" })).status, 200);

    for (const method of ["GET", "DELETE"]) assert.equal((await admin(method, "wrong")).status, 401);
    const state = await admin("GET");
    assert.deepEqual([state.status, state.body.name, state.body.hasPin, state.body.lockedMs], [200, "PIN Api", true, 0]);
    assert.deepEqual(await admin("DELETE"), { status: 200, body: { ok: true, name: "PIN Api" } });
    assert.deepEqual(await post(PIN_PATH.status, { username, pinToken }), { status: 200, body: { hasPin: false, authorized: true } });
    assert.equal((await post(PIN_PATH.set, { username, pin: "4826" })).status, 200);
    assert.deepEqual(await post(PIN_PATH.status, { username, pinToken }), { status: 200, body: { hasPin: true, authorized: false } });

    const { value: secret } = JSON.parse(await readFile(join(data, "server", "secrets", "pin.json"), "utf8"));
    for (const hidden of ["4826", pinToken, secret]) assert.equal(log.includes(hidden), false, "logged");
  } finally {
    server.kill("SIGKILL");
  }
});
