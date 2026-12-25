// tabStatus.health: what the page's content script could not find
const healthMessages = {
  listings:
    "No job cards were found here. If you can see jobs, LinkedIn may have changed its layout, and they are not being hidden.",
  company:
    "Company names could not be read on this page, so jobs blocked by company may still show.",
};

const getHealthMessage = (health) => healthMessages[health] ?? "";

const getPageCountText = ({ hasListings, blockedJobsCount = 0 } = {}) =>
  hasListings
    ? `${blockedJobsCount} blocked on this page`
    : "";

export { getHealthMessage, getPageCountText };
