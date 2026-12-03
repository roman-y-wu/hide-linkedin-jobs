const jobListings = async (jobBoard) => {
  const hnsMap = new Map();

  const addHns = (jobListing) => {
    jobListing.setAttribute("data-hns-job-listing", "");
    const hns = ui.createComponent(
      "hns-container",
      jobBoard.id,
      attributeBlockers,
    );
    hns.jobListing = jobListing;
    hnsMap.set(jobListing, hns);
    for (const attributeBlocker of attributeBlockers)
      attributeBlocker.addToggles(hns);
    jobListing.append(hns.element);

    if (jobBoard.id === "linkedIn") {
      observeDismissedState(jobListing);
      checkFrenchOnlyJob(jobListing, hns);
    }
  };

  const removeHns = (jobListing) => {
    dismissedObservers.get(jobListing)?.disconnect();
    dismissedObservers.delete(jobListing);
    hnsMap.delete(jobListing);
  };

  // Fork: hide the Block button on jobs dismissed with LinkedIn's own "X"
  const dismissedObservers = new Map();
  const observeDismissedState = (jobListing) => {
    const checkDismissed = () => {
      const isDismissed = jobListing.textContent.includes(
        "won't show you this job",
      );
      if (isDismissed)
        jobListing.setAttribute("data-hns-linkedin-dismissed", "");
      else jobListing.removeAttribute("data-hns-linkedin-dismissed");
    };
    checkDismissed();
    const observer = new MutationObserver(checkDismissed);
    observer.observe(jobListing, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    dismissedObservers.set(jobListing, observer);
  };

  // Fork: "Hide French-only jobs (Quebec)" setting
  const frenchOnlyAttribute = {
    id: "frenchOnly",
    name: "Language",
    removableValues: true,
    blockButton: false,
  };
  const frenchOnlyValue = "French-only";
  const quebecPattern =
    /\b(QC|Qu[eé]bec|Montr[eé]al|Laval|Gatineau|Longueuil|Sherbrooke)\b/i;
  let hideFrenchOnlyJobs = false;

  const removeFrenchOnlyToggle = (hns) => {
    const toggle = hns.getToggle(frenchOnlyAttribute.id, frenchOnlyValue);
    if (!toggle) return;
    toggle.toggleOff();
    hns.removeToggle(frenchOnlyAttribute.id, frenchOnlyValue);
  };

  const checkFrenchOnlyJob = async (jobListing, hns) => {
    if (!hideFrenchOnlyJobs) return;
    if (!jobBoard.locationSelector || !jobBoard.titleSelector) return;
    // Newer card layouts have no known location selector: use the card text
    const location =
      jobListing.querySelector(jobBoard.locationSelector) ?? jobListing;
    if (!quebecPattern.test(location.textContent)) return;
    const title = jobListing
      .querySelector(jobBoard.titleSelector)
      ?.textContent.trim();
    if (!title || title.length < 3) return;

    const { languages = [] } = await chrome.i18n.detectLanguage(title);
    if (!languages.length) return;
    const primaryLanguage = languages.reduce((a, b) =>
      (a.percentage || 0) >= (b.percentage || 0) ? a : b,
    );
    if (primaryLanguage.language !== "fr") return;
    if (!hideFrenchOnlyJobs || !hnsMap.has(jobListing)) return;

    hns.addToggle(frenchOnlyAttribute, frenchOnlyValue, true, () =>
      removeFrenchOnlyToggle(hns),
    );
  };

  const storage = await chrome.storage.local.get();
  hideFrenchOnlyJobs = storage.hideFrenchOnlyJobs || false;
  chrome.storage.local.onChanged.addListener((changes) => {
    if (!Object.hasOwn(changes, "hideFrenchOnlyJobs")) return;
    hideFrenchOnlyJobs = changes.hideFrenchOnlyJobs.newValue || false;
    for (const [jobListing, hns] of hnsMap) {
      if (hideFrenchOnlyJobs) checkFrenchOnlyJob(jobListing, hns);
      else removeFrenchOnlyToggle(hns);
    }
  });
  const updateDisplay = (attribute, value) => {
    document.documentElement.setAttribute(attribute, value);
  };
  const displaySettings = [
    {
      storageKey: "removeHiddenJobs",
      attribute: "data-hns-remove-hidden-jobs",
      defaultValue: false,
    },
    {
      storageKey: "removeBlockButtons",
      attribute: "data-hns-remove-block-buttons",
      defaultValue: false,
    },
    {
      storageKey: "hideSymbols",
      attribute: "data-hns-hide-symbols",
      defaultValue: false,
    },
  ];
  for (const { storageKey, attribute, defaultValue } of displaySettings) {
    updateDisplay(attribute, storage[storageKey] || defaultValue);
    chrome.storage.local.onChanged.addListener((changes) => {
      if (Object.hasOwn(changes, storageKey))
        updateDisplay(attribute, changes[storageKey].newValue || defaultValue);
    });
  }
  const displaySettingByAttribute = Object.fromEntries(
    displaySettings.map((displaySetting) => [
      displaySetting.attribute,
      displaySetting,
    ]),
  );
  const displaySettingsObserver = new MutationObserver(async (mutations) => {
    for (const mutation of mutations) {
      if (mutation.target.getAttribute(mutation.attributeName) !== null) return;
      const displaySetting = displaySettingByAttribute[mutation.attributeName];
      const localStorage = await chrome.storage.local.get();
      mutation.target.setAttribute(
        displaySetting.attribute,
        localStorage[displaySetting.storageKey] || displaySetting.defaultValue,
      );
    }
  });
  displaySettingsObserver.observe(document.documentElement, {
    attributeFilter: displaySettings.map(
      (displaySetting) => displaySetting.attribute,
    ),
  });

  const attributeBlockers = jobBoard.attributes.map(
    (attribute) => new AttributeBlocker(jobBoard, attribute, storage, hnsMap),
  );

  const attributeBlockerMap = new Map(
    attributeBlockers.map((attributeBlocker) => [
      attributeBlocker.storageKey,
      attributeBlocker,
    ]),
  );

  chrome.storage.local.onChanged.addListener((changes) =>
    Object.entries(changes).forEach(([storageKey, changes]) =>
      attributeBlockerMap.get(storageKey)?.handleStorageChanges(changes),
    ),
  );

  return { addHns, removeHns };
};
