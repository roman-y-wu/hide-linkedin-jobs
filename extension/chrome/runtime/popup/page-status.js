import { getActiveTab, getTabStatus } from "../modules/tabs.js";
import { debounce } from "../modules/utilities.js";
import { announce } from "./announce.js";
import { getHealthMessage, getPageCountText } from "./health.js";

const healthElement = document.querySelector("#page-health");
const pageCountElement = document.querySelector(".page-count");

const showPageStatus = (tabStatus) => {
  const message = getHealthMessage(tabStatus.health);
  if (message && message !== healthElement.textContent) announce(message);
  healthElement.textContent = message;
  healthElement.hidden = !message;
  pageCountElement.textContent = getPageCountText(tabStatus);
};

// The page does not report blocks and unblocks: ask once it has applied them
const watchPageStatus = () =>
  chrome.storage.local.onChanged.addListener(
    debounce(async () => {
      const activeTab = await getActiveTab();
      if (activeTab) showPageStatus(await getTabStatus(activeTab));
    }, 500),
  );

export { showPageStatus, watchPageStatus };
