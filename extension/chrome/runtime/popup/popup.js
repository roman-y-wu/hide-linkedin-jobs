import { addMessageListener } from "../modules/messaging.js";
import { refresh } from "./refresh.js";
import {
  hasOriginPermissions,
  requestOriginPermissions,
} from "../modules/permissions.js";
import { getActiveTab, getTabStatus } from "../modules/tabs.js";
import { getJobBoardByUrl } from "../modules/job-boards.js";
import "./settings/settings.js";
import { JobSearchPopup } from "./job-search/job-search.js";
import { JobBoardPopup } from "./job-board/job-board.js";
import { showPageStatus, watchPageStatus } from "./page-status.js";
import "./manage-blocked.js";

(async () => {
  addMessageListener("refresh popup", refresh);

  const activeTab = await getActiveTab();
  if (!activeTab) return JobSearchPopup.start(activeTab);
  const jobBoard = getJobBoardByUrl(activeTab.url);
  if (!jobBoard) return JobSearchPopup.start(activeTab);
  const originPermissions = await hasOriginPermissions(
    jobBoard.matchPatterns.origins,
  );
  if (originPermissions === true) {
    // A page that is busy or frozen must not keep the popup empty. It sends its
    // status itself when it changes.
    const tabStatus = await Promise.race([
      getTabStatus(activeTab),
      new Promise((resolve) => setTimeout(resolve, 1000, {})),
    ]);
    showPageStatus(tabStatus);
    watchPageStatus();
    if (!tabStatus.hasListings) {
      JobSearchPopup.start(activeTab);
    } else {
      JobBoardPopup.start(jobBoard);
    }
  } else if (originPermissions === false) {
    const permissionsButton = document.querySelector("#request-permissions");
    permissionsButton.setAttribute("data-permissions-needed", "");
    permissionsButton.textContent = `Enable Hide LinkedIn Jobs on ${jobBoard.name}`;
    permissionsButton.addEventListener("click", () =>
      requestOriginPermissions(jobBoard.matchPatterns.origins),
    );
  }
})();
