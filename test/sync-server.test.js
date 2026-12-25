import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { root } from "./helpers/index.js";

const COMPANY = "linkedIn.company.blocked";
const ORIGIN = "chrome-extension://abcdefghijklmnop";

// A server on a random free port, with its data and backups in a temp folder.
// data: what the file holds (an object, or a string written as is)
const startServer = async (t, data = {}, env = {}) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "sync-server-"));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const file = path.join(folder, "values.json");
  const backups = path.join(folder, "backups");
  fs.writeFileSync(file, typeof data === "string" ? data : JSON.stringify(data));

  const child = spawn(
    process.execPath,
    [path.join(root, "scripts/sync-server.js")],
    {
      env: {
        ...process.env,
        SYNC_DATA_FILE: file,
        SYNC_BACKUP_DIR: backups,
        SYNC_PORT: "0",
        ...env,
      },
    },
  );
  t.after(() => child.kill());
  let output = "";
  child.stdout.on("data", (chunk) => (output += chunk));
  child.stderr.on("data", (chunk) => (output += chunk));
  const exited = once(child, "close");
  // A reply can arrive before the log lines written ahead of it
  const waitForOutput = async (text) => {
    while (!output.includes(text)) await once(child.stdout, "data");
    return output;
  };
  await Promise.race([waitForOutput("Saving to"), exited]);
  const port = Number(output.match(/127\.0\.0\.1:(\d+)/)?.[1]);

  // chunks are sent one by one
  const send = async (chunks, { method = "POST", headers = {} } = {}) => {
    const request = http.request({
      host: "127.0.0.1",
      port,
      path: "/sync",
      method,
      agent: false,
      headers: {
        Origin: ORIGIN,
        "Content-Type": "application/json",
        ...headers,
      },
    });
    const responded = once(request, "response");
    for (const chunk of chunks) {
      request.write(chunk);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    request.end();
    const [response] = await responded;
    let text = "";
    for await (const chunk of response) text += chunk;
    return { status: response.statusCode, headers: response.headers, text };
  };

  return {
    file,
    port,
    exited,
    send,
    post: async (body, options) => {
      const response = await send([JSON.stringify(body)], options);
      return { ...response, body: JSON.parse(response.text) };
    },
    read: () => JSON.parse(fs.readFileSync(file, "utf8")),
    backups: () => (fs.existsSync(backups) ? fs.readdirSync(backups).sort() : []),
    readBackup: (name) =>
      JSON.parse(fs.readFileSync(path.join(backups, name), "utf8")),
    output: () => output,
    waitForOutput,
  };
};

test("adds blocked values and drops only unblocked ones", async (t) => {
  const server = await startServer(t, { [COMPANY]: ["Acme", "Only in file"] });
  const { status, headers, body } = await server.post({
    values: { [COMPANY]: ["New"], "linkedIn.job.blocked.backup": ["x"] },
    removed: { [COMPANY]: ["Acme"] },
  });
  assert.equal(status, 200);
  // The installed extension checks response.ok and schema
  assert.deepEqual(body, { success: true, schema: 2, added: 1, removed: 1 });
  assert.equal(headers["access-control-allow-origin"], ORIGIN);
  assert.deepEqual(server.read(), { [COMPANY]: ["New", "Only in file"] });
  assert.deepEqual(server.backups(), []);
});

test("still accepts the old body format and key names", async (t) => {
  const server = await startServer(t);
  await server.post({
    "JobAttributeManager.linkedIn.companyName.blockedJobAttributeValues": ["A"],
    hideSymbols: true,
  });
  assert.deepEqual(server.read(), { [COMPANY]: ["A"] });
});

for (const [name, data] of [
  ["a merge conflict", `<<<<<<< HEAD\n{"${COMPANY}": ["A", "B"]}\n`],
  ["an empty file", ""],
  ["a list", '["A"]'],
  ["a value that is not a list", `{"${COMPANY}": "A"}`],
])
  test(`never overwrites an unreadable file: ${name}`, async (t) => {
    const server = await startServer(t, data);
    const { status, body } = await server.post({ values: { [COMPANY]: ["Z"] } });
    assert.equal(status, 500);
    assert.equal(body.success, false);
    assert.equal(fs.readFileSync(server.file, "utf8"), data);
    await server.waitForOutput(`${server.file} is unreadable`);
  });

test("starts again when the file was deleted", async (t) => {
  const server = await startServer(t);
  fs.rmSync(server.file);
  await server.post({ values: { [COMPANY]: ["A"] } });
  assert.deepEqual(server.read(), { [COMPANY]: ["A"] });
});

test("refuses everything that does not come from an extension", async (t) => {
  const data = { [COMPANY]: ["A"] };
  const server = await startServer(t, data);
  const attack = { values: {}, removed: data };
  for (const headers of [
    { Origin: "https://evil.example" },
    { Origin: "http://127.0.0.1:8080" },
    { Origin: "null" },
    { Origin: "" },
    { Origin: "https://chrome-extension.example" },
    { Host: "evil.example" },
  ])
    for (const method of ["POST", "OPTIONS"]) {
      const response = await server.post(attack, { method, headers });
      assert.equal(response.status, 403, JSON.stringify(headers));
      assert.equal(response.headers["access-control-allow-origin"], undefined);
    }
  const text = await server.post(attack, {
    headers: { "Content-Type": "text/plain" },
  });
  assert.equal(text.status, 415);
  assert.deepEqual(server.read(), data);
});

test("answers an extension's preflight", async (t) => {
  const server = await startServer(t);
  const { status, headers } = await server.send([], { method: "OPTIONS" });
  assert.equal(status, 200);
  assert.equal(headers["access-control-allow-origin"], ORIGIN);
  assert.equal(headers["access-control-allow-headers"], "Content-Type");
});

test("refuses bodies that are too large or not JSON", async (t) => {
  const data = { [COMPANY]: ["A"] };
  const server = await startServer(t, data);
  const chunk = Buffer.alloc(1024 * 1024, " ");
  assert.equal((await server.send(Array(6).fill(chunk))).status, 413);
  assert.equal((await server.send(["{"])).status, 400);
  assert.equal((await server.send(["null"])).status, 400);
  assert.deepEqual(server.read(), data);
  // and keeps working
  assert.equal((await server.post({ values: {} })).status, 200);
});

test("keeps accents that are split between chunks, and only strings", async (t) => {
  const server = await startServer(t);
  const body = Buffer.from(
    JSON.stringify({ values: { [COMPANY]: ["Société", 5, { x: 1 }, "", null] } }),
  );
  const middle = body.indexOf("é") + 1;
  await server.send([body.subarray(0, middle), body.subarray(middle)]);
  assert.deepEqual(server.read(), { [COMPANY]: ["Société"] });
});

test("copies the file before a bulk removal and logs what went", async (t) => {
  const names = Array.from({ length: 11 }, (_, i) => `Company ${i}`);
  const data = { [COMPANY]: names };
  const server = await startServer(t, data);
  await server.post({ values: { [COMPANY]: [] }, removed: data });
  assert.deepEqual(server.read(), { [COMPANY]: [] });
  const [backup, ...others] = server.backups();
  assert.deepEqual(others, []);
  assert.deepEqual(server.readBackup(backup), data);
  const output = await server.waitForOutput(`- ${COMPANY}: [`);
  assert.match(output, /^\d{4}-\d\d-\d\dT.+Z Synced: \+0 -11/m);
  for (const name of names) assert.ok(output.includes(`"${name}"`));
});

test("keeps the newest 20 backups", async (t) => {
  const names = Array.from({ length: 11 }, (_, i) => `Company ${i}`);
  const data = { [COMPANY]: names };
  const server = await startServer(t, data);
  for (let i = 0; i < 22; i++) {
    await server.post({ values: data });
    await server.post({ values: {}, removed: data });
  }
  assert.equal(server.backups().length, 20);
});

test("does not log a sync that changes nothing", async (t) => {
  const data = { [COMPANY]: ["A"] };
  const server = await startServer(t, data);
  assert.equal((await server.post({ values: data })).body.success, true);
  await server.post({ values: { [COMPANY]: ["B"] } });
  const output = await server.waitForOutput(`+ ${COMPANY}: ["B"]`);
  assert.equal(output.match(/Synced/g).length, 1);
});

test("says so in one line when the port is taken", async (t) => {
  const { port } = await startServer(t);
  const second = await startServer(t, {}, { SYNC_PORT: String(port) });
  assert.deepEqual(await second.exited, [1, null]);
  assert.match(second.output(), /^\S+ Port \d+ is already in use.*\n$/);
});
