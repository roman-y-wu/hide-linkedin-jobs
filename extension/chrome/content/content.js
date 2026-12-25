(async () => {
  const getJobBoard = () =>
    chrome.runtime.sendMessage({
      request: "get job board",
      data: { url: location.href },
    });

  // LinkedIn is a single-page app: a tab moves between the feed, profiles
  // and the job pages without loading a new document. The script therefore
  // runs on every LinkedIn page, but only works while the tab is on a
  // listing page: it starts when one is reached and stops when it is left.
  const onUrlChange = (callback) => {
    if (window.navigation) {
      navigation.addEventListener("currententrychange", callback);
      return;
    }
    let url = location.href;
    setInterval(() => {
      if (location.href === url) return;
      url = location.href;
      callback();
    }, 1000);
  };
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

  const isListingPage = () =>
    jobBoard.listingPaths.some((listingPath) =>
      location.pathname.startsWith(listingPath),
    );

  const { addMessageListener } = messaging;
  const { checkBfcache, getTabStatus, sendTabStatus } = hnsStatus(jobBoard);
  const { addHns, removeHns } = await jobListings(jobBoard);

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

  let running = false;
  const update = () => {
    const shouldRun = isListingPage();
    if (shouldRun === running) return;
    running = shouldRun;
    if (running) {
      jobDescription.start();
      listingCollector.collect(jobBoard.listingSelector);
    } else {
      jobDescription.stop();
      listingCollector.stop();
      sendTabStatus();
    }
  };
  onUrlChange(update);
  update();
})();
