import { deChunkStorage, initializeStorage } from "./storage.js";
import { matchPatterns } from "./job-boards.js";
import { reloadTabs, rememberStaleTabs } from "./tabs.js";
import { getDefaultBlockedValues } from "./defaults.js";

const SCRIPT_ID = "hide-n-seek";
const getContentScript = () => ({
  id: SCRIPT_ID,
  // Every page of the board, not only its listing pages: LinkedIn moves
  // between pages without a page load, and content.js waits for one
  matches: matchPatterns.origins,
  css: ["/content/content.css"],
  // Loaded in this order: the first three are used by the scripts below
  js: [
    "/content/modules/keyword-pattern.js",
    "/content/modules/language.js",
    "/content/modules/job-text.js",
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
});

// One at a time: an update can start together with the browser, and
// registering the same id twice throws
let registration = Promise.resolve();
const registerContentScripts = ({ replace = true } = {}) => {
  const register = async () => {
    const filter = { ids: [SCRIPT_ID] };
    const registered =
      await chrome.scripting.getRegisteredContentScripts(filter);
    if (registered.length && !replace) return;
    if (registered.length)
      await chrome.scripting.unregisterContentScripts(filter);
    await chrome.scripting.registerContentScripts([getContentScript()]);
  };
  return (registration = registration.then(register, register));
};

const ensureContentScripts = () => registerContentScripts({ replace: false });

const install = async (details) => {
  const isInstall = details.reason === chrome.runtime.OnInstalledReason.INSTALL;
  const isUpdate = details.reason === chrome.runtime.OnInstalledReason.UPDATE;
  if (!isInstall && !isUpdate) return;

  let storage = {};
  try {
    storage = isInstall
      ? deChunkStorage(await chrome.storage.sync.get())
      : await chrome.storage.local.get();
    // New installs with nothing synced start from data/blocked-values.json
    if (isInstall && !Object.keys(storage).length)
      storage = await getDefaultBlockedValues();
    await initializeStorage(storage);
  } catch (error) {
    // Without content scripts nothing works at all, so go on without this
    console.error("[Install] Could not initialize storage:", error);
  }
  await registerContentScripts();
  rememberStaleTabs();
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

export { ensureContentScripts, install };
