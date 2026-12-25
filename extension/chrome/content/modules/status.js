const hnsStatus = (jobBoard) => {
  const { checkHealth, getHealth } = hnsHealth(jobBoard);

  const tabStatus = () => ({
    jobBoard,
    hasListings: Boolean(
      document.querySelector(".hns-container:has(.hns-block-attribute-toggle)"),
    ),
    blockedJobsCount: document.querySelectorAll(
      ".hns-container:has([data-hns-blocked-attribute])",
    ).length,
    health: getHealth(),
  });

  // LinkedIn's in-app navigation can show a collection inside an iframe, which
  // a reload removes. If the iframe survives the reload, do not try again:
  // every load asks for the status, so the page would reload forever.
  const RELOAD_KEY = "hns-collection-reload";
  const reloadCollectionIframe = () => {
    if (jobBoard.id !== "linkedIn") return;
    const { path, at } = JSON.parse(sessionStorage.getItem(RELOAD_KEY)) ?? {};
    if (
      !location.pathname.startsWith("/jobs/collections") ||
      !document.querySelector("iframe[data-testid='interop-iframe']")
    ) {
      // Soon after a reload the iframe may only be late
      if (path && Date.now() - at > 30_000)
        sessionStorage.removeItem(RELOAD_KEY);
      return;
    }
    if (path === location.pathname) return;
    sessionStorage.setItem(
      RELOAD_KEY,
      JSON.stringify({ path: location.pathname, at: Date.now() }),
    );
    location.reload();
  };

  const getTabStatus = ({ sendResponse }) => {
    sendResponse(tabStatus());
    reloadCollectionIframe();
  };

  // Once per burst: a page adds 25 or more listings at a time
  let sendTimeout;
  const sendTabStatus = () => {
    clearTimeout(sendTimeout);
    sendTimeout = setTimeout(async () => {
      // Throws in a script left over from before an extension reload
      try {
        await chrome.runtime.sendMessage({
          request: "refresh popup",
          data: tabStatus(),
        });
      } catch {}
    }, 150);
  };

  const checkBfcache = (pageTransitionEvent) => {
    if (pageTransitionEvent.persisted) sendTabStatus();
  };

  const healthInterval = setInterval(() => {
    if (!chrome.runtime?.id) return clearInterval(healthInterval);
    if (!document.hidden && checkHealth()) sendTabStatus();
  }, 3000);

  return { checkBfcache, getTabStatus, sendTabStatus };
};

// Fork: notices when LinkedIn changed its markup and the selectors in
// job-boards.js no longer match. "listings": job cards are on the page but not
// recognized. "company": they are recognized, but not their company.
const hnsHealth = (jobBoard) => {
  const MIN_FAILURES = 3;
  const card = "[data-hns-job-listing]";
  // Signs of a job card that do not depend on the listing selector
  const marker =
    "[componentkey^='job-card-component-ref-']," +
    "[data-job-id]:not(button, a)," +
    "[data-occludable-job-id]," +
    "[data-view-name='job-card']," +
    "[data-view-name='job-search-job-card']";
  const detailsPane =
    "[data-sdui-screen*='JobDetails'], .jobs-details, #job-details," +
    ".jobs-search__job-details, .scaffold-layout__detail";
  const companySelector = jobBoard.attributes
    .find(({ id }) => id === "company")
    ?.valueComposition.map(({ selector }) => selector)
    .join();

  // Virtualized lists keep empty items for the cards that are out of view
  const hasOwnText = (element) =>
    [...element.children].some(
      (child) =>
        !child.matches(".hns-container") && child.textContent.trim() !== "",
    );

  const isListingPage = () =>
    jobBoard.listingPaths.some((path) => location.pathname.startsWith(path));

  const inspect = () => {
    if (!isListingPage()) return "ok";

    const cards = [...document.querySelectorAll(card)].filter(
      (element) =>
        !element.matches("[data-hns-linkedin-dismissed]") &&
        hasOwnText(element),
    );
    const missed = [...document.querySelectorAll(marker)].filter(
      (element) =>
        !element.closest(`${card}, ${detailsPane}`) &&
        !element.querySelector(card) &&
        // Count a card once when its markers are nested
        !element.parentElement?.closest(marker) &&
        hasOwnText(element),
    );
    const isIframePage =
      !cards.length &&
      location.pathname.startsWith("/jobs/collections") &&
      document.querySelector("iframe[data-testid='interop-iframe']");
    if (
      isIframePage ||
      (missed.length >= MIN_FAILURES && missed.length > cards.length)
    )
      return "listings";

    if (!companySelector) return "ok";
    const unnamed = cards.filter(
      (element) => !element.querySelector(companySelector)?.textContent.trim(),
    );
    return unnamed.length >= MIN_FAILURES && unnamed.length > cards.length / 2
      ? "company"
      : "ok";
  };

  let health = "ok";
  let previous = "ok";

  // Returns whether the health changed. A problem has to last for two checks,
  // because a loading page looks broken too.
  const checkHealth = () => {
    const current = inspect();
    const isSettled = current === "ok" || current === previous;
    previous = current;
    if (!isSettled || current === health) return false;
    health = current;
    return true;
  };

  const getHealth = () => (isListingPage() ? health : "ok");

  return { checkHealth, getHealth };
};
