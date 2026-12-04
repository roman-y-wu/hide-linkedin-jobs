(async () => {
  const getJobBoard = () =>
    chrome.runtime.sendMessage({
      request: "get job board",
      data: { url: location.href },
    });

  // LinkedIn is a single-page app: a tab opened on another page (the feed,
  // a notification) reaches the job pages without loading a new document,
  // so the script runs on every LinkedIn page and waits for a listing page.
  const waitForUrlChange = () =>
    new Promise((resolve) => {
      if (window.navigation) {
        navigation.addEventListener("currententrychange", resolve, {
          once: true,
        });
        return;
      }
      const url = location.href;
      const interval = setInterval(() => {
        if (location.href === url) return;
        clearInterval(interval);
        resolve();
      }, 1000);
    });

  let jobBoard = await getJobBoard();
  while (!jobBoard) {
    await waitForUrlChange();
    jobBoard = await getJobBoard();
  }

  const { addMessageListener } = messaging;
  const { checkBfcache, getTabStatus, sendTabStatus } = hnsStatus(jobBoard);
  const { addHns, removeHns } = await jobListings(jobBoard);
  jobDescription.start();

  addMessageListener("get tab status", getTabStatus);
  window.addEventListener("pageshow", checkBfcache);

  const listingCollector = new ElementCollector();
  listingCollector.onAdded.addListener((jobListing) => {
    addHns(jobListing);
    sendTabStatus();
  });
  listingCollector.onRemoved.addListener(removeHns);
  listingCollector.onNotEmpty.addListener(sendTabStatus);
  listingCollector.onEmpty.addListener(sendTabStatus);
  listingCollector.collect(jobBoard.listingSelector);
})();
