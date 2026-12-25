const jobListings = async (jobBoard, onChange = () => {}) => {
  const hnsMap = new Map();
  let blockButtonAttribute;

  const addHns = (jobListing) => {
    jobListing.setAttribute("data-hns-job-listing", "");
    const hns = ui.createComponent(
      "hns-container",
      jobBoard.id,
      attributeBlockers,
    );
    hns.jobListing = jobListing;
    hns.job = getJob(jobListing);
    hns.text = getOwnText(jobListing);
    hnsMap.set(jobListing, hns);
    for (const attributeBlocker of attributeBlockers) {
      // A failing blocker must not stop the others
      try {
        attributeBlocker.addToggles(hns);
      } catch (error) {
        console.error(error);
      }
    }
    hns.updateBlockButton(blockButtonAttribute);
    jobListing.append(hns.element);
    updateDismissedState(jobListing);
    updateFilters(hns);

    observeListing(jobListing);
    anchorObserver.observe(jobListing);
  };

  // Fork: put the block button directly under LinkedIn's own dismiss "x".
  // Its offsets differ per layout (4px from the edge in search results, 24px
  // on the jobs home page), so measure it instead of hard-coding a position.
  const BLOCK_BUTTON_SIZE = 32;
  const measureAnchor = (jobListing) => {
    const hnsElement = hnsMap.get(jobListing).element;
    const listingRect = jobListing.getBoundingClientRect();
    // Not displayed: keep the last position
    if (!listingRect.height) return;
    const isInDismissCorner = ({ width, height, left, top }) =>
      width >= 20 &&
      width <= 48 &&
      Math.abs(width - height) <= 8 &&
      left >= listingRect.left + listingRect.width / 2 &&
      top - listingRect.top <= listingRect.height / 2;
    const dismissRect = [...jobListing.querySelectorAll("button")]
      .filter((button) => !hnsElement.contains(button))
      .map((button) => button.getBoundingClientRect())
      .filter(isInDismissCorner)
      .sort((a, b) => b.right - a.right)[0];
    const hnsRect = hnsElement.getBoundingClientRect();
    // The container is not displayed while "Hide symbols" is on
    const { top, right } = hnsRect.width ? hnsRect : listingRect;
    // Never over the next job
    const maxTop = Math.max(0, listingRect.height - BLOCK_BUTTON_SIZE);
    return {
      jobListing,
      hnsElement,
      isTooSmall: listingRect.height < 60,
      // 40px is the position in content.css, for when there is no "x"
      top: Math.min(dismissRect ? dismissRect.bottom - top : 40, maxTop),
      right:
        dismissRect &&
        right -
          dismissRect.right +
          (dismissRect.width - BLOCK_BUTTON_SIZE) / 2,
    };
  };
  const updateAnchors = (jobListings) => {
    // All reads before all writes: one layout for the page, not one per card
    const anchors = jobListings
      .filter((jobListing) => hnsMap.has(jobListing))
      .map(measureAnchor)
      .filter(Boolean);
    for (const { jobListing, hnsElement, isTooSmall, top, right } of anchors) {
      jobListing.toggleAttribute("data-hns-too-small", isTooSmall);
      hnsElement.style.setProperty("--hns-anchor-top", `${Math.round(top)}px`);
      if (right === undefined)
        hnsElement.style.removeProperty("--hns-anchor-right");
      else
        hnsElement.style.setProperty(
          "--hns-anchor-right",
          `${Math.round(right)}px`,
        );
    }
  };
  const anchorObserver = new ResizeObserver((entries) =>
    updateAnchors(entries.map(({ target }) => target)),
  );

  // Fork: LinkedIn can fill a card after adding it, or use it for another job.
  // Look again at the cards that changed, at most once per frame.
  const listingObservers = new Map();
  const listingsToUpdate = new Set();
  const listingsWithOpenMenu = new Set();
  const scheduleUpdate = (jobListing) => {
    if (!listingsToUpdate.size)
      requestAnimationFrame(() => {
        const jobListings = [...listingsToUpdate];
        listingsToUpdate.clear();
        jobListings.forEach((jobListing) => {
          try {
            updateListing(jobListing);
          } catch (error) {
            console.error(error);
          }
        });
        updateAnchors(jobListings);
      });
    listingsToUpdate.add(jobListing);
  };

  const isMenuOpen = (hns) => Boolean(hns.element.querySelector(".hns-menu"));

  const observeListing = (jobListing) => {
    const hns = hnsMap.get(jobListing);
    const isOwnChange = ({ target }) => hns.element.contains(target);
    const observer = new MutationObserver((mutations) => {
      const menuWasClosed =
        listingsWithOpenMenu.has(jobListing) && !isMenuOpen(hns);
      if (menuWasClosed || !mutations.every(isOwnChange))
        scheduleUpdate(jobListing);
    });
    observer.observe(jobListing, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    listingObservers.set(jobListing, observer);
  };

  const updateListing = (jobListing) => {
    const hns = hnsMap.get(jobListing);
    if (!hns || !jobListing.isConnected) return;
    updateDismissedState(jobListing);
    // The dismissed message replaces the job
    if (jobListing.hasAttribute("data-hns-linkedin-dismissed")) return;
    const text = getOwnText(jobListing);
    // Emptied, probably to be filled again
    if (!text.trim()) return;
    const job = getJob(jobListing);
    // An update would remove the menu and what was typed in it
    if (isMenuOpen(hns)) {
      listingsWithOpenMenu.add(jobListing);
      return;
    }
    listingsWithOpenMenu.delete(jobListing);

    // With the same id it is the same job, however its title is written now
    const isSameTitle =
      !job.title ||
      job.title === hns.job.title ||
      (hns.job.title && job.id && job.id === hns.job.id);
    // "Remove hidden jobs" stops displaying a card, and then its words run
    // together. Start again when they change, which displays it to be read.
    const isDisplayed = jobListing.getClientRects().length > 0;
    const isSameJob = isDisplayed
      ? isSameTitle &&
        attributeBlockers.every((blocker) => blocker.isCurrent(hns))
      : text === hns.text;
    const isCurrent =
      hns.element.parentElement === jobListing &&
      (!job.id || !hns.job.id || job.id === hns.job.id) &&
      isSameJob;
    if (isCurrent) {
      // A card that is being emptied keeps the names it had
      const isRead =
        isDisplayed &&
        (job.title || !hns.job.title) &&
        (job.company || !hns.job.company);
      if (isRead) hns.job = job;
      hns.text = text;
      updateFilters(hns);
    } else {
      removeHns(jobListing);
      addHns(jobListing);
      onChange();
    }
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
    anchorObserver.unobserve(jobListing);
    listingObservers.get(jobListing)?.disconnect();
    listingObservers.delete(jobListing);
    listingsWithOpenMenu.delete(jobListing);
    // The listing may still be on the page (the extension stops when the tab
    // leaves the job pages): leave no trace on it
    hnsMap.get(jobListing)?.remove();
    for (const attribute of [
      "data-hns-job-listing",
      "data-hns-too-small",
      "data-hns-linkedin-dismissed",
    ])
      jobListing.removeAttribute(attribute);
    hnsMap.delete(jobListing);
  };

  // Fork: hide the Block button on jobs dismissed with LinkedIn's own "X"
  const updateDismissedState = (jobListing) => {
    const isDismissed = jobListing.textContent
      .replaceAll("\u2019", "'")
      .includes("won't show you this job");
    jobListing.toggleAttribute("data-hns-linkedin-dismissed", isDismissed);
  };

  // Which job a card shows. id is "" when the card does not say, and key ("" if
  // unknown) then falls back on the company and title.
  const jobIdPattern =
    /\/jobs\/view\/(?:[^/?#]*-)?(\d+)|[?&]currentJobId=(\d+)/;
  const getUrlJobId = (url) => {
    const match = jobIdPattern.exec(url ?? "");
    return match?.[1] ?? match?.[2];
  };
  const jobIdSelector =
    "[data-job-id], [data-occludable-job-id]," +
    "[componentkey^='job-card-component-ref-']";
  const getElementJobId = (element) =>
    ["data-job-id", "data-occludable-job-id", "componentkey"]
      .map((name) => element.getAttribute(name))
      .map((value) => /^(?:job-card-component-ref-)?(\d+)$/.exec(value ?? ""))
      .find(Boolean)?.[1];
  const getJobIds = (jobListing) => {
    const unique = (ids) => [...new Set(ids.filter(Boolean))];
    const ids = unique(
      [
        jobListing,
        ...jobListing.querySelectorAll(jobIdSelector),
        // The id can be on a wrapper of the part that is the listing
        jobListing.closest("[componentkey^='job-card-component-ref-']"),
      ].map((element) => element && getElementJobId(element)),
    );
    if (ids.length) return ids;
    return unique(
      [jobListing, ...jobListing.querySelectorAll("a[href]")].map((link) =>
        getUrlJobId(link.getAttribute("href")),
      ),
    );
  };
  const getJob = (jobListing) => {
    const ids = getJobIds(jobListing);
    const id = ids.length === 1 ? ids[0] : "";
    const title = getJobTitle(jobBoard, jobListing);
    const company = companyAttributeBlocker?.getValue(jobListing) ?? "";
    // Several ids: a wrapper around several jobs, not one job
    const key =
      ids.length > 1 || !(title || company)
        ? ""
        : id || AttributeBlocker.normalize(`${company}|${title}`);
    return { id, title, company, key };
  };

  // The job in the details pane, and all that were opened on this page
  let openJobId;
  let clickedJobKey;
  const openedJobKeys = new Set();
  const isOpen = ({ key }) => key === openJobId || key === clickedJobKey;
  const updateOpenJob = () => {
    const jobId = getUrlJobId(location.href);
    if (jobId === openJobId) return;
    openJobId = jobId;
    if (jobId) openedJobKeys.add(jobId);
    hnsMap.forEach((hns) => updateFilters(hns));
  };
  // LinkedIn can mark a job as viewed before it changes the URL, and some cards
  // have no job id to compare with the URL
  document.addEventListener(
    "click",
    ({ target }) => {
      const jobListing = target.closest?.("[data-hns-job-listing]");
      if (!hnsMap.has(jobListing) || target.closest(".hns-container")) return;
      const { key } = getJob(jobListing);
      if (!key) return;
      clickedJobKey = key;
      openedJobKeys.add(key);
    },
    true,
  );

  const getTextNodes = (node) => {
    if (node.nodeType === Node.TEXT_NODE) return [node];
    if (node.matches?.(".hns-container")) return [];
    return [...node.childNodes].flatMap(getTextNodes);
  };
  const getOwnText = (jobListing) =>
    getTextNodes(jobListing)
      .map((node) => node.textContent)
      .join("\n");
  // LinkedIn's own label on a card: an element with nothing but this text, so a
  // job like "Applied Scientist" does not count. The French texts are not
  // checked on LinkedIn.
  const appliedPattern =
    /^(?:applied|postulé|candidature envoyée)(?:\s(?:on\s.+|.+\sago|today|yesterday|le\s.+|il y a\s.+))?$/i;
  const viewedPattern = /^(?:viewed|vue?|consultée?)$/i;
  const hasLabel = ({ jobListing, title, company }, pattern) =>
    getTextNodes(jobListing).some((node) => {
      const text = node.textContent.trim();
      if (!text || text.length > 60) return false;
      const parts = text.split(/[·•]/).map((part) => part.trim());
      return (
        // "Vue · London" is the company Vue, not a viewed job
        !parts.includes(title) &&
        !parts.includes(company) &&
        text === node.parentElement.textContent.trim() &&
        parts.some((part) => pattern.test(part))
      );
    });

  const quebecPattern =
    /\b(QC|Qu[eé]bec|Montr[eé]al|Laval|Gatineau|Longueuil|Sherbrooke)\b/i;
  const isInQuebec = (jobListing) => {
    // Newer card layouts have no known location selector: use the card text
    const location =
      jobBoard.locationSelector &&
      jobListing.querySelector(jobBoard.locationSelector);
    const text = getOwnText(location || jobListing);
    return quebecPattern.test(text.normalize("NFC"));
  };

  // Fork: settings that hide jobs by what the card says, with a toggle to show
  // a job again. shownJobKeys: the jobs shown again that way.
  const filters = [
    {
      storageKey: "hideFrenchOnlyJobs",
      attribute: { id: "frenchOnly", name: "Language" },
      value: "French-only",
      matches: ({ jobListing, title }) =>
        title.length >= 3 && isInQuebec(jobListing) && isFrenchOnlyTitle(title),
    },
    {
      storageKey: "hideAppliedJobs",
      attribute: { id: "applied", name: "Status" },
      value: "Applied",
      matches: (job) => !isOpen(job) && hasLabel(job, appliedPattern),
    },
    {
      storageKey: "hideViewedJobs",
      attribute: { id: "viewed", name: "Status" },
      value: "Viewed",
      // Opening a job marks it as viewed: keep it until the page is reloaded
      matches: (job) =>
        !isOpen(job) &&
        !openedJobKeys.has(job.key) &&
        hasLabel(job, viewedPattern),
    },
  ].map((filter) => ({
    ...filter,
    attribute: {
      ...filter.attribute,
      removableValues: true,
      blockButton: false,
    },
    enabled: false,
    shownJobKeys: new Set(),
  }));

  const updateFilters = (hns) => {
    const isUsed = ({ enabled, attribute, value }) =>
      enabled || hns.getToggle(attribute.id, value);
    if (!filters.some(isUsed)) return;
    const { jobListing } = hns;
    const job = { ...hns.job, jobListing };
    let hasChanged = false;
    for (const filter of filters) {
      const { attribute, value, enabled, shownJobKeys } = filter;
      const toggle = hns.getToggle(attribute.id, value);
      const removeToggle = () => {
        hns.getToggle(attribute.id, value)?.toggleOff();
        hns.removeToggle(attribute.id, value);
      };
      const shouldHide =
        enabled &&
        job.key !== "" &&
        !shownJobKeys.has(job.key) &&
        filter.matches(job);
      if (shouldHide === Boolean(toggle)) continue;
      hasChanged = true;
      if (shouldHide)
        hns.addToggle(attribute, value, true, () => {
          shownJobKeys.add(job.key);
          removeToggle();
          onChange();
        });
      else removeToggle();
    }
    if (hasChanged) onChange();
  };

  const storage = await chrome.storage.local.get();
  for (const filter of filters)
    filter.enabled = storage[filter.storageKey] || false;
  blockButtonAttribute = storage.blockButtonAttribute;
  chrome.storage.local.onChanged.addListener((changes) => {
    if (Object.hasOwn(changes, "blockButtonAttribute")) {
      blockButtonAttribute = changes.blockButtonAttribute.newValue;
      hnsMap.forEach((hns) => hns.updateBlockButton(blockButtonAttribute));
    }
    const changedFilters = filters.filter(({ storageKey }) =>
      Object.hasOwn(changes, storageKey),
    );
    if (!changedFilters.length) return;
    for (const filter of changedFilters) {
      filter.enabled = changes[filter.storageKey].newValue || false;
      // Turning a setting on applies it to every job again
      filter.shownJobKeys.clear();
      if (filter.storageKey === "hideViewedJobs") {
        openedJobKeys.clear();
        for (const key of [openJobId, clickedJobKey])
          if (key) openedJobKeys.add(key);
      }
    }
    hnsMap.forEach((hns) => updateFilters(hns));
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
      if (!Object.hasOwn(changes, storageKey)) return;
      updateDisplay(attribute, changes[storageKey].newValue || defaultValue);
      if (storageKey === "hideSymbols")
        hnsMap.forEach((hns) => hns.updateVeil());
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

  const companyAttributeBlocker = attributeBlockers.find(
    ({ attribute }) => attribute.id === "company",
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

  // Fork: lets the job details block a company the way its card does
  const companyBlocker = {
    // null when no card of this job shows a company
    getForJob(jobId) {
      if (!jobId) return null;
      // Not read from the cards, which is slow: there can be hundreds
      for (const { job } of hnsMap.values()) {
        const { id, company } = job;
        if (company && id === String(jobId))
          return { name: company, blocked: companyBlocker.isBlocked(company) };
      }
      return null;
    },
    isBlocked: (name) => companyAttributeBlocker.valueIsBlocked(name),
    toggle(name) {
      if (name.trim()) companyAttributeBlocker.toggleValue(name.trim());
    },
    onChange(callback) {
      companyAttributeBlocker.onChanged.addListener(callback);
      return () => companyAttributeBlocker.onChanged.removeListener(callback);
    },
  };

  return { addHns, removeHns, updateOpenJob, companyBlocker };
};
