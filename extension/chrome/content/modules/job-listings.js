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
    anchorBlockButton(jobListing, hns.element);

    if (jobBoard.id === "linkedIn") {
      observeDismissedState(jobListing);
      checkFrenchOnlyJob(jobListing, hns);
    }
  };

  // Fork: put the block button directly under LinkedIn's own dismiss "x".
  // Its offsets differ per layout (4px from the edge in search results, 24px
  // on the jobs home page), so measure it instead of hard-coding a position.
  const anchorObservers = new Map();
  const anchorBlockButton = (jobListing, hnsElement) => {
    const updateAnchor = () => {
      const listingRect = jobListing.getBoundingClientRect();
      jobListing.toggleAttribute("data-hns-too-small", listingRect.height < 60);
      const dismissButton = [...jobListing.querySelectorAll("button")].find(
        (button) => !hnsElement.contains(button) && button.offsetWidth > 0,
      );
      if (!dismissButton) {
        hnsElement.style.removeProperty("--hns-anchor-top");
        hnsElement.style.removeProperty("--hns-anchor-right");
        return;
      }
      const hnsRect = hnsElement.getBoundingClientRect();
      const dismissRect = dismissButton.getBoundingClientRect();
      const top = Math.round(dismissRect.bottom - hnsRect.top);
      const right = Math.round(
        hnsRect.right - dismissRect.right + (dismissRect.width - 32) / 2,
      );
      hnsElement.style.setProperty("--hns-anchor-top", `${top}px`);
      hnsElement.style.setProperty("--hns-anchor-right", `${right}px`);
    };
    updateAnchor();
    const observer = new ResizeObserver(updateAnchor);
    observer.observe(jobListing);
    anchorObservers.set(jobListing, observer);
  };

  // Fork: match the overlay to the page's real theme (LinkedIn's own dark
  // mode can differ from the OS setting).
  const updateTheme = () => {
    const [r, g, b, alpha = 1] = getComputedStyle(document.body)
      .backgroundColor.match(/[\d.]+/g)
      .map(Number);
    // A transparent body says nothing: fall back to the OS setting
    const isDark =
      alpha === 0
        ? matchMedia("(prefers-color-scheme: dark)").matches
        : 0.2126 * r + 0.7152 * g + 0.0722 * b < 128;
    document.documentElement.setAttribute(
      "data-hns-theme",
      isDark ? "dark" : "light",
    );
  };
  updateTheme();
  new MutationObserver(updateTheme).observe(document.documentElement, {
    attributeFilter: ["class", "style"],
  });
  matchMedia("(prefers-color-scheme: dark)").addEventListener(
    "change",
    updateTheme,
  );

  const removeHns = (jobListing) => {
    anchorObservers.get(jobListing)?.disconnect();
    anchorObservers.delete(jobListing);
    dismissedObservers.get(jobListing)?.disconnect();
    dismissedObservers.delete(jobListing);
    // The listing may still be on the page (the extension stops when the tab
    // leaves the job pages): leave no trace on it
    hnsMap.get(jobListing)?.element.remove();
    for (const attribute of [
      "data-hns-job-listing",
      "data-hns-too-small",
      "data-hns-linkedin-dismissed",
    ])
      jobListing.removeAttribute(attribute);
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
