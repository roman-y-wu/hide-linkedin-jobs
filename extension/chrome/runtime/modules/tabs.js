import {
  getJobBoardById,
  getJobBoardByUrl,
  jobBoards,
  matchPatterns,
} from "./job-boards.js";
import { hasOriginPermissions } from "./permissions.js";

const getJobBoardTabs = async (filters = {}) => {
  const tabs = await chrome.tabs.query({
    url:
      filters.matchPatterns ||
      (filters.jobBoardId &&
        getJobBoardById(filters.jobBoardId)?.matchPatterns.listingPages) ||
      matchPatterns.listingPages,
    windowType: "normal",
  });

  return tabs.filter((tab) => getJobBoardByUrl(tab.url));
};

const getActiveTab = async () => {
  const [activeTab] = await chrome.tabs.query({
    active: true,
    currentWindow: true,
  });

  return activeTab;
};

const defaultTabStatus = {
  blockedJobsCount: 0,
  hasListings: false,
  jobBoard: false,
  health: "ok",
};

const getTabStatus = async (tab) => {
  try {
    const tabStatus = await chrome.tabs.sendMessage(tab.id, {
      request: "get tab status",
    });
    return tabStatus || defaultTabStatus;
  } catch {
    return defaultTabStatus;
  }
};

// The selectors stopped matching. Not "!", which asks for a permission.
const healthBadges = {
  listings:
    "Hide LinkedIn Jobs does not recognize the jobs on this page, so nothing is hidden. LinkedIn may have changed its layout.",
  company:
    "Hide LinkedIn Jobs cannot read the company names on this page, so blocked companies may still show. LinkedIn may have changed its layout.",
};

const updateBadge = async (
  tab,
  { title, text, backgroundColor, tabStatus } = {},
) => {
  try {
    tabStatus = tabStatus || (await getTabStatus(tab));

    if (healthBadges[tabStatus.health]) {
      title = title || healthBadges[tabStatus.health];
      text = text || "?";
      backgroundColor = backgroundColor || [255, 140, 0, 255];
    }

    title =
      title ||
      "Hide LinkedIn Jobs" +
        (tabStatus.hasListings
          ? `\n\n${tabStatus.blockedJobsCount} job${
              tabStatus.blockedJobsCount === 1 ? "" : "s"
            } blocked on this page\n`
          : "");
    text =
      text ||
      (tabStatus.hasListings ? tabStatus.blockedJobsCount.toString() : "");

    backgroundColor = backgroundColor || [220, 0, 0, 255];

    await Promise.all([
      chrome.action.setTitle({
        tabId: tab.id,
        title: title,
      }),
      chrome.action.setBadgeText({
        tabId: tab.id,
        text: text,
      }),
      chrome.action.setBadgeBackgroundColor({
        tabId: tab.id,
        color: backgroundColor,
      }),
    ]);
  } catch {}
};

// Settings that hide jobs, and so change the number on the badge
const hidingSettings = ["hideFrenchOnlyJobs", "hideAppliedJobs", "hideViewedJobs"];

const updateBadges = (changes) =>
  jobBoards
    .filter((jobBoard) =>
      Object.keys(changes).some(
        (key) =>
          hidingSettings.includes(key) ||
          (key.includes(jobBoard.id) &&
            key.includes("blocked") &&
            !key.endsWith(".backup")),
      ),
    )
    .map((jobBoard) => getJobBoardTabs({ jobBoardId: jobBoard.id }))
    .forEach(async (tabs) => (await tabs).forEach((tab) => updateBadge(tab)));

const reloadTabs = async (tabs) => {
  tabs = tabs || (await getJobBoardTabs());
  await Promise.all(
    tabs.map((tab) =>
      chrome.tabs.reload(tab.id, {
        bypassCache: true,
      }),
    ),
  );
  try {
    await chrome.runtime.sendMessage({
      request: "refresh popup",
    });
  } catch {}
};

// LinkedIn tabs that were open outside the job pages when the extension was
// installed, updated or allowed on the site have no working content script.
// Reload them when they reach a job page, not at once: they may hold a
// half-written message. One key per tab, so changes cannot overwrite others.
const getStaleTabKey = (tabId) => `staleTab.${tabId}`;

const rememberStaleTabs = async () => {
  const tabs = await chrome.tabs.query({ url: matchPatterns.origins });
  await chrome.storage.session.set(
    Object.fromEntries(
      tabs
        .filter((tab) => !getJobBoardByUrl(tab.url))
        .map((tab) => [getStaleTabKey(tab.id), true]),
    ),
  );
};

const forgetStaleTab = (tabId) =>
  chrome.storage.session.remove(getStaleTabKey(tabId));

const reloadingTabs = new Set();
const reloadStaleTab = async (tabId, changeInfo, tab) => {
  const jobBoard = getJobBoardByUrl(tab?.url);
  if (!jobBoard || reloadingTabs.has(tabId)) return;
  // One navigation sends several updates
  reloadingTabs.add(tabId);
  try {
    const key = getStaleTabKey(tabId);
    if (!(await chrome.storage.session.get(key))[key]) return;
    if (!(await hasOriginPermissions(jobBoard.matchPatterns.origins))) return;
    await forgetStaleTab(tabId);
    await chrome.tabs.reload(tabId);
  } finally {
    reloadingTabs.delete(tabId);
  }
};

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (!tab || !tab.url) return;
  const jobBoard = getJobBoardByUrl(tab.url);
  if (!jobBoard) return;
  const originPermissions = await hasOriginPermissions(
    jobBoard.matchPatterns.origins,
  );
  if (!originPermissions) {
    updateBadge(tab, {
      title: `Hide LinkedIn Jobs needs to be enabled on ${jobBoard.name}`,
      text: "!",
      backgroundColor: [255, 255, 0, 255],
    });
  } else {
    const jobBoardStatus = await getTabStatus(tab);
    if (!jobBoardStatus.hasListings) {
      updateBadge(tab, { tabStatus: jobBoardStatus });
    }
  }
});

export {
  getActiveTab,
  getJobBoardTabs,
  forgetStaleTab,
  getTabStatus,
  reloadStaleTab,
  rememberStaleTabs,
  updateBadge,
  updateBadges,
  reloadTabs,
};
