#!/usr/bin/env node
/**
 * Keep the dev sync server running in the background on macOS (launchd),
 * so values blocked in the extension always reach data/blocked-values.json.
 *
 * Usage:
 *   npm run sync:install    # start now and at every login
 *   npm run sync:uninstall  # stop and remove
 *   npm run sync:status     # show whether it is running
 */

import fs from "fs";
import os from "os";
import path from "path";
import { execFileSync } from "child_process";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LABEL = "com.hide-linkedin-jobs.sync";
const PLIST = path.join(os.homedir(), "Library/LaunchAgents", `${LABEL}.plist`);
const LOG = path.join(os.homedir(), "Library/Logs", "hide-linkedin-jobs-sync.log");
const SERVER = path.join(__dirname, "sync-server.js");
const DOMAIN = `gui/${process.getuid()}`;

// Homebrew's versioned path (Cellar/node/26.14.0/...) disappears on the next
// upgrade. Use its fixed link instead when that is the Node running this script.
const stableNodePath = (
  execPath = process.execPath,
  links = ["/opt/homebrew/bin/node", "/usr/local/bin/node"]
) => {
  const isSameNode = (link) => {
    try {
      return fs.realpathSync(link) === fs.realpathSync(execPath);
    } catch {
      return false;
    }
  };
  return links.find(isSameNode) ?? execPath;
};

const escapeXml = (value) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const unescapeXml = (value) =>
  value.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

// ThrottleInterval: do not fill the log with restarts when the port is taken
const createPlist = () => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${escapeXml(stableNodePath())}</string>
    <string>${escapeXml(SERVER)}</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ThrottleInterval</key>
  <integer>60</integer>
  <key>StandardOutPath</key>
  <string>${escapeXml(LOG)}</string>
  <key>StandardErrorPath</key>
  <string>${escapeXml(LOG)}</string>
</dict>
</plist>
`;

const launchctl = (...args) =>
  execFileSync("launchctl", args, { stdio: "pipe" }).toString();

// What launchd knows about the job, or null when it is not loaded
const getJob = () => {
  let info;
  try {
    info = launchctl("print", `${DOMAIN}/${LABEL}`);
  } catch {
    return null;
  }
  const find = (name) =>
    info.match(new RegExp(`^\\s*${name} = (.+)$`, "m"))?.[1];
  return {
    state: find("state") ?? "unknown",
    pid: find("pid"),
    exitCode: find("last exit code"),
  };
};

const isLoaded = () => getJob() !== null;

// The node and server paths in the installed plist that no longer exist
const getMissingPaths = () => {
  if (!fs.existsSync(PLIST)) return [];
  const [, program = ""] =
    fs
      .readFileSync(PLIST, "utf8")
      .match(/<key>ProgramArguments<\/key>\s*<array>(.*?)<\/array>/s) ?? [];
  return [...program.matchAll(/<string>(.*?)<\/string>/g)]
    .map(([, value]) => unescapeXml(value))
    .filter((file) => !fs.existsSync(file));
};

const describeJob = ({ state, exitCode }) =>
  state === "running" || !exitCode
    ? state
    : `${state}, last exit code ${exitCode}`;

const getLogTail = () => {
  try {
    return fs.readFileSync(LOG, "utf8").trimEnd().split("\n").slice(-5).join("\n");
  } catch {
    return "";
  }
};

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// bootout returns before launchd has fully removed the job: wait for it
const unload = () => {
  if (!isLoaded()) return;
  launchctl("bootout", `${DOMAIN}/${LABEL}`);
  for (let i = 0; i < 50 && isLoaded(); i++) sleep(100);
};

// A server that cannot run (e.g. its port is taken) exits within a moment, so
// wait until the same process has been running for a second.
const waitUntilRunning = () => {
  let pid;
  let checks = 0;
  for (let i = 0; i < 25; i++) {
    const job = getJob();
    const isRunning = job?.state === "running" && job.pid;
    checks = isRunning && job.pid === pid ? checks + 1 : 0;
    pid = job?.pid;
    if (checks === 5) return true;
    sleep(200);
  }
  return false;
};

const commands = {
  install() {
    fs.mkdirSync(path.dirname(PLIST), { recursive: true });
    fs.mkdirSync(path.dirname(LOG), { recursive: true });
    unload();
    fs.writeFileSync(PLIST, createPlist());
    launchctl("bootstrap", DOMAIN, PLIST);
    if (waitUntilRunning()) {
      console.log(`Sync server installed and running (log: ${LOG})`);
      return;
    }
    const job = getJob();
    console.error(
      `Sync server installed but not running: ${job ? describeJob(job) : "not loaded"}`
    );
    console.error(`Last lines of ${LOG}:\n${getLogTail()}`);
    process.exitCode = 1;
  },
  uninstall() {
    unload();
    fs.rmSync(PLIST, { force: true });
    console.log("Sync server stopped and removed");
  },
  status() {
    const job = getJob();
    const isInstalled = fs.existsSync(PLIST);
    if (!job && !isInstalled) {
      console.log("Sync server: not installed");
      return;
    }
    console.log(
      `Sync server: ${job ? describeJob(job) : "installed but not loaded"} (log: ${LOG})`
    );
    const missing = getMissingPaths();
    for (const file of missing) console.log(`Missing file: ${file}`);
    if (missing.length || job?.state !== "running")
      console.log("To repair it, run: npm run sync:install");
  },
};

const isMain =
  process.argv[1] &&
  fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const command = commands[process.argv[2]];
  if (!command) {
    console.error("Usage: sync-agent.js install|uninstall|status");
    process.exit(1);
  }
  command();
}

export { stableNodePath };
