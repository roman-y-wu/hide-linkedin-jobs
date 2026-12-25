import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { stableNodePath } from "../scripts/sync-agent.js";
import { root } from "./helpers/index.js";

const makeFolder = (t) => {
  const folder = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "sync-agent-")),
  );
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  return folder;
};

test("uses the fixed node link only when it is the same node", (t) => {
  const folder = makeFolder(t);
  const node = path.join(folder, "node-1");
  const other = path.join(folder, "node-2");
  const link = path.join(folder, "link");
  const otherLink = path.join(folder, "other-link");
  const missing = path.join(folder, "missing");
  fs.writeFileSync(node, "");
  fs.writeFileSync(other, "");
  fs.symlinkSync(node, link);
  fs.symlinkSync(other, otherLink);
  assert.equal(stableNodePath(node, [missing, otherLink, link]), link);
  assert.equal(stableNodePath(node, [missing, otherLink]), node);
});

// Runs the agent with a temp home folder and a launchctl that only prints
// `job`. PATH holds nothing else, so the real launchctl can never be reached.
const makeAgent = (t) => {
  const home = makeFolder(t);
  const bin = path.join(home, "bin");
  const jobFile = path.join(home, "job");
  const plist = path.join(
    home,
    "Library/LaunchAgents/com.hide-linkedin-jobs.sync.plist",
  );
  fs.mkdirSync(bin);
  fs.writeFileSync(
    path.join(bin, "launchctl"),
    `#!/bin/sh
case "$1" in
  print) [ -f "${jobFile}.loaded" ] && /bin/cat "${jobFile}" ;;
  bootstrap) /usr/bin/touch "${jobFile}.loaded" ;;
  bootout) /bin/rm "${jobFile}.loaded" ;;
esac
`,
    { mode: 0o755 },
  );
  return {
    plist,
    run(command, job) {
      fs.writeFileSync(jobFile, job);
      const { status, stdout, stderr } = spawnSync(
        process.execPath,
        [path.join(root, "scripts/sync-agent.js"), command],
        { env: { HOME: home, PATH: bin }, encoding: "utf8" },
      );
      return { status, stdout, stderr };
    },
  };
};

const RUNNING = "job = {\n\tstate = running\n\tpid = 42\n\tjob state = running\n}";
const FAILED =
  "job = {\n\tstate = spawn scheduled\n\tlast exit code = 78: EX_CONFIG\n\tjob state = spawn failed\n}";
const skip = process.platform !== "darwin" && "launchd is macOS only";

test("install, status and uninstall", { skip }, (t) => {
  const agent = makeAgent(t);
  assert.match(agent.run("status", "").stdout, /not installed/);

  const installed = agent.run("install", RUNNING);
  assert.equal(installed.status, 0, installed.stderr);
  assert.match(installed.stdout, /installed and running/);
  assert.ok(
    fs
      .readFileSync(agent.plist, "utf8")
      .includes(`<string>${stableNodePath()}</string>`),
  );
  const { stdout } = agent.run("status", RUNNING);
  assert.match(stdout, /Sync server: running/);
  assert.doesNotMatch(stdout, /repair/);

  assert.equal(agent.run("uninstall", RUNNING).status, 0);
  assert.equal(fs.existsSync(agent.plist), false);
});

test("reports a server that does not run", { skip }, (t) => {
  const agent = makeAgent(t);
  const installed = agent.run("install", FAILED);
  assert.equal(installed.status, 1);
  assert.match(installed.stderr, /not running: spawn scheduled.+78: EX_CONFIG/);

  const plist = fs.readFileSync(agent.plist, "utf8");
  fs.writeFileSync(
    agent.plist,
    plist.replace(`<string>${stableNodePath()}<`, "<string>/gone/a&amp;b/node<"),
  );
  const { stdout } = agent.run("status", FAILED);
  assert.match(stdout, /spawn scheduled, last exit code 78: EX_CONFIG/);
  assert.match(stdout, /Missing file: \/gone\/a&b\/node/);
  assert.match(stdout, /npm run sync:install/);
});
