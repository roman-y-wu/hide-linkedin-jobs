import { deChunkStorage, initializeStorage } from "./storage.js";
import { matchPatterns } from "./job-boards.js";
import { reloadTabs } from "./tabs.js";
import { getDefaultBlockedValues } from "./defaults.js";

const install = async (details) => {
  const isInstall = details.reason === chrome.runtime.OnInstalledReason.INSTALL;
  const isUpdate = details.reason === chrome.runtime.OnInstalledReason.UPDATE;
  if (!isInstall && !isUpdate) return;

  let storage = isInstall
    ? deChunkStorage(await chrome.storage.sync.get())
    : await chrome.storage.local.get();
  // New installs with nothing synced start from data/blocked-values.json
  if (isInstall && !Object.keys(storage).length)
    storage = await getDefaultBlockedValues();
  await initializeStorage(storage);
  const registered = await chrome.scripting.getRegisteredContentScripts({
    ids: ["hide-n-seek"],
  });
  if (registered.length)
    await chrome.scripting.unregisterContentScripts({ ids: ["hide-n-seek"] });
  await chrome.scripting.registerContentScripts([
    {
      id: "hide-n-seek",
      // Every page of the board, not only its listing pages: LinkedIn moves
      // between pages without a page load, and content.js waits for one
      matches: matchPatterns.origins,
      css: ["/content/content.css"],
      js: [
        "/content/classes/event-dispatcher.js",
        "/content/classes/element-collector.js",
        "/content/classes/attribute-blocker.js",
        "/content/modules/ui/ui.js",
        "/content/modules/ui/hns-container.js",
        "/content/modules/ui/hns-block-attribute-toggle.js",
        "/content/modules/ui/hns-menu.js",
        "/content/modules/attribute-value-getter.js",
        "/content/modules/job-listings.js",
        "/content/modules/job-description.js",
        "/content/modules/messaging.js",
        "/content/modules/status.js",
        "/content/content.js",
      ],
    },
  ]);
  reloadTabs();
  const showReleaseNotes = (() => {
    const dontShowReleaseNotes = storage.showReleaseNotesAfterUpdate === false;
    if (dontShowReleaseNotes) return false;
    if (isInstall) {
      return true;
    } else if (isUpdate) {
      const toVersionParts = (version) => version.split(".").map(Number);
      const [newMajor, newMinor] = toVersionParts(
        chrome.runtime.getManifest().version,
      );
      const [oldMajor, oldMinor] = toVersionParts(details.previousVersion);
      const isMajorUpdate = newMajor > oldMajor;
      const isMinorUpdate = newMinor > oldMinor;
      return isMajorUpdate || isMinorUpdate;
    }
  })();
  if (showReleaseNotes) chrome.tabs.create({ url: "status.html" });
};

export { install };
