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

const escapeXml = (value) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${escapeXml(process.execPath)}</string>
    <string>${escapeXml(SERVER)}</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${escapeXml(LOG)}</string>
  <key>StandardErrorPath</key>
  <string>${escapeXml(LOG)}</string>
</dict>
</plist>
`;

const launchctl = (...args) =>
  execFileSync("launchctl", args, { stdio: "pipe" }).toString();

const isLoaded = () => {
  try {
    launchctl("print", `${DOMAIN}/${LABEL}`);
    return true;
  } catch {
    return false;
  }
};

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// bootout returns before launchd has fully removed the job: wait for it
const unload = () => {
  if (!isLoaded()) return;
  launchctl("bootout", `${DOMAIN}/${LABEL}`);
  for (let i = 0; i < 50 && isLoaded(); i++) sleep(100);
};

const commands = {
  install() {
    fs.mkdirSync(path.dirname(PLIST), { recursive: true });
    fs.mkdirSync(path.dirname(LOG), { recursive: true });
    unload();
    fs.writeFileSync(PLIST, plist);
    launchctl("bootstrap", DOMAIN, PLIST);
    console.log(`Sync server installed and running (log: ${LOG})`);
  },
  uninstall() {
    unload();
    fs.rmSync(PLIST, { force: true });
    console.log("Sync server stopped and removed");
  },
  status() {
    try {
      const info = launchctl("print", `${DOMAIN}/${LABEL}`);
      const state = info.match(/state = (.+)/)?.[1] ?? "unknown";
      console.log(`Sync server: ${state} (log: ${LOG})`);
    } catch {
      console.log("Sync server: not installed");
    }
  },
};

const command = commands[process.argv[2]];
if (!command) {
  console.error("Usage: sync-agent.js install|uninstall|status");
  process.exit(1);
}
command();
