// Fork: expand the job description ("… more") and highlight the years of
// experience it asks for, coloured by how many years that is, plus any salary
// and hard requirements (French, work status, clearance).
// Next to those it shows the company's industry and size, how many people it
// hired from the user's schools and employers, and LinkedIn's "who you know
// there" count, all read from what the page already shows (no extra requests).
const jobDescription = (() => {
  const {
    findYears,
    findSalaries,
    findRequirements,
    parseSize,
    parseInsight,
    parseOnLinkedIn,
    parseHire,
  } = jobText;

  const levels = [
    "green",
    "yellow",
    "orange",
    "red",
    "salary",
    "required",
    "preferred",
  ];

  // LinkedIn's section headings, in English and French. The French ones are
  // from memory, not checked on the live site.
  const headings = {
    job: /^\s*(?:about the job|à propos (?:de l['’](?:offre(?: d['’]emploi)?|emploi)|du poste))\s*$/i,
    company:
      /^\s*(?:about the company|à propos de (?:l['’]entreprise|la société))\s*$/i,
    people:
      /^\s*(?:people you can reach out to|(?:les )?personnes (?:que vous pouvez|à) contacter)\s*$/i,
  };
  const jobDetailsPane = "[data-sdui-screen*='JobDetails']";

  const findLeaf = (root, parse) => {
    for (const element of root.querySelectorAll("span, p, div, li, dd")) {
      if (element.childElementCount || element.closest(".hns-experience"))
        continue;
      const text = parse(element.textContent);
      if (text) return { element, text };
    }
  };
  const findHeading = (pattern) =>
    [...document.querySelectorAll("h2")].find((h2) =>
      pattern.test(h2.textContent),
    );

  // "Software Development • 501-1000 employees • 824 on LinkedIn": the
  // industry is whatever comes before the size on that line
  const separator = /^[\s•·|]*$/;
  const findSizeRow = (sizeElement) => {
    let row = sizeElement;
    for (let depth = 0; depth < 5 && !/[•·]/.test(row.textContent); depth++) {
      if (!row.parentElement) return [];
      row = row.parentElement;
    }
    return [...row.querySelectorAll("*")].filter(
      (element) =>
        !element.childElementCount && !separator.test(element.textContent),
    );
  };
  const findIndustry = (row, sizeElement) => {
    const industry = row[row.indexOf(sizeElement) - 1];
    const text = industry?.textContent.replace(/\s+/g, " ").trim();
    if (text && text.length <= 60 && !/\d/.test(text))
      return { element: industry, text };
  };
  // The bracket is self-reported and its top one has no upper end, so the
  // live "543,006 on LinkedIn" count goes next to it
  const addOnLinkedIn = (row, size) => {
    const count = row
      .map((element) => parseOnLinkedIn(element.textContent))
      .find(Boolean);
    return count ? { ...size, text: `${size.text} (${count})` } : size;
  };

  // An agency hides who the job is really for, so its industry stands out
  const staffingPattern =
    /\b(?:staffing|recruiting|recruitment|executive search|recrutement|dotation)\b/i;

  // Both are in the "About the company" section of the job details
  const findCompany = () => {
    const heading = findHeading(headings.company);
    let section = heading?.parentElement;
    for (let depth = 0; section && depth < 5; depth++) {
      const size = findLeaf(section, parseSize);
      if (size && heading.compareDocumentPosition(size.element) & 4) {
        const row = findSizeRow(size.element);
        const industry = findIndustry(row, size.element);
        const sized = addOnLinkedIn(row, size);
        const isStaffing = staffingPattern.test(industry?.text ?? "");
        return [
          industry && {
            ...industry,
            key: "industry",
            group: "company",
            level: isStaffing ? "warning" : "info",
            // The whole text too, because a long chip is cut off
            title: isStaffing
              ? `Staffing agency (industry: ${industry.text})`
              : `Industry: ${industry.text}`,
          },
          {
            ...sized,
            key: "size",
            group: "company",
            level: "info",
            title:
              sized === size
                ? "Company size"
                : "Company size (employees on LinkedIn)",
          },
        ];
      }
      section = section.parentElement;
    }
    return [];
  };

  // The count is only on the job's card in the list, not in its details
  const getJobId = () =>
    new URLSearchParams(location.search).get("currentJobId") ??
    location.pathname.match(/\/jobs\/view\/(\d+)/)?.[1];
  const findInsight = () => {
    const jobId = getJobId();
    if (!/^\d+$/.test(jobId ?? "")) return;
    const cards = document.querySelectorAll(
      `[componentkey="job-card-component-ref-${jobId}"],` +
        `[data-job-id="${jobId}"], [data-occludable-job-id="${jobId}"]`,
    );
    for (const card of cards) {
      const insight = findLeaf(card, parseInsight);
      if (!insight) continue;
      return {
        text: insight.text,
        key: "insight",
        group: "people",
        level: "info",
        title: insight.element.textContent.trim(),
        // Where LinkedIn lists those people, when the details have it
        element: findHeading(headings.people),
      };
    }
  };
  const findHires = () =>
    [...document.querySelectorAll("p")]
      .filter((p) => !p.querySelector("p") && !p.closest(".hns-experience"))
      .map((element) => ({ element, text: parseHire(element.textContent) }))
      .filter(({ text }) => text)
      .slice(0, 4)
      .map(({ element, text }, index) => ({
        element,
        text,
        key: `hire${index}`,
        group: "people",
        level: "info",
        title: element.textContent
          .replace(/\s+/g, " ")
          .replace(/\s*See all\s*$/i, "")
          .trim(),
      }));

  // The job's card names the company exactly as blocking compares it. Without
  // a card (/jobs/view/ pages) it is the first company link above the
  // description, tidied the same way.
  const findCompanyName = (textBox) => {
    const pane =
      textBox.closest(
        `${jobDetailsPane}, .jobs-search__job-details, .job-view-layout`,
      ) ??
      (location.pathname.startsWith("/jobs/view/") && textBox.closest("main"));
    if (!pane) return;
    for (const link of pane.querySelectorAll("a[href*='/company/']")) {
      if (!(link.compareDocumentPosition(textBox) & 4)) return;
      const name = link.textContent
        .replace(/\s+/g, " ")
        .replace(/\s*[·•].*$/, "")
        .trim();
      if (name) return name;
    }
  };
  let companyBlocker;
  const findBlockCompany = (textBox) => {
    if (!companyBlocker) return;
    const jobId = getJobId();
    const name =
      (jobId && companyBlocker.getForJob(jobId)?.name) ||
      findCompanyName(textBox);
    if (!name) return;
    const blocked = companyBlocker.isBlocked(name);
    return {
      text: blocked ? "Unblock company" : "Block company",
      key: "block",
      group: "company",
      title: blocked
        ? `Show jobs from ${name} again`
        : `Hide all jobs from ${name}`,
      onClick: () => {
        // The tab may have just moved on to another company's job
        if (!isOtherJob(shown?.jobId, getJobId())) companyBlocker.toggle(name);
        schedule();
      },
    };
  };

  const findFacts = () => {
    const hires = findHires();
    const insight = findInsight();
    // The card's alumni count says the same thing less precisely
    const repeated = hires.length && /alumni/.test(insight?.text ?? "");
    return [...findCompany(), ...hires, !repeated && insight].filter(Boolean);
  };

  // New layout: a clamped text box under the "About the job" heading.
  // Old layout: #job-details with a "See more" footer button.
  const findTextBox = () => {
    const heading = findHeading(headings.job);
    let section = heading?.parentElement;
    for (let depth = 0; section && depth < 4; depth++) {
      const textBox = section.querySelector(
        "[data-testid='expandable-text-box']",
      );
      if (textBox) return textBox;
      section = section.parentElement;
    }
    const jobDetails = document.querySelector("#job-details");
    if (jobDetails || heading) return jobDetails;

    // LinkedIn in another language: the longest text box of the job details,
    // leaving out the company's own description
    const allHeadings = [...document.querySelectorAll("h2")];
    return [
      ...document.querySelectorAll(
        `${jobDetailsPane} [data-testid='expandable-text-box']`,
      ),
    ]
      .filter((textBox) => {
        const above = allHeadings.findLast(
          (h2) => h2.compareDocumentPosition(textBox) & 4,
        );
        return !above || !headings.company.test(above.textContent);
      })
      .reduce(
        (longest, textBox) =>
          textBox.textContent.length > (longest?.textContent.length ?? 0)
            ? textBox
            : longest,
        undefined,
      );
  };
  const findMoreButton = (textBox) =>
    textBox.querySelector("[data-testid='expandable-text-button']") ??
    textBox
      .closest(".jobs-description, article")
      ?.querySelector(".jobs-description__footer-button[aria-expanded='false']");

  const readText = (textBox) => {
    const walker = document.createTreeWalker(textBox, NodeFilter.SHOW_TEXT);
    const textNodes = [];
    let text = "";
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.parentElement.closest("button, .hns-experience")) continue;
      textNodes.push({ node, start: text.length });
      // Separate nodes so words in adjacent blocks do not run together
      text += `${node.data}\n`;
    }
    const locate = (offset, isEnd) => {
      for (let i = textNodes.length - 1; i >= 0; i--) {
        const { node, start } = textNodes[i];
        if (offset > start || (!isEnd && offset === start))
          return [node, Math.min(offset - start, node.data.length)];
      }
      return [textNodes[0].node, 0];
    };
    return { text, locate };
  };

  // How far the range is from a third of the way down its scroller
  const measure = (range) => {
    const rect = range.getBoundingClientRect();
    let scroller = range.startContainer.parentElement;
    while (scroller && scroller !== document.documentElement) {
      const { overflowY } = getComputedStyle(scroller);
      if (
        /auto|scroll/.test(overflowY) &&
        scroller.scrollHeight > scroller.clientHeight + 1
      )
        break;
      scroller = scroller.parentElement;
    }
    const isPage = !scroller || scroller === document.documentElement;
    const top = isPage ? 0 : scroller.getBoundingClientRect().top;
    const height = isPage ? innerHeight : scroller.clientHeight;
    return {
      target: isPage ? window : scroller,
      offset: rect.top - top - height / 3,
    };
  };
  // LinkedIn loads and resizes sections of the job details as they scroll
  // into view, which moves the destination while the page is on its way
  // there: look again once it settles and close whatever gap is left.
  let jump = 0;
  // Scrolling by hand takes over from a jump that is still settling
  for (const type of ["wheel", "touchmove", "keydown", "pointerdown"])
    addEventListener(type, () => jump++, { passive: true, capture: true });
  const scrollToRange = (getRange) => {
    const current = ++jump;
    const scroll = (triesLeft) => {
      const range = getRange();
      if (current !== jump || !range?.startContainer.isConnected) return;
      const { target, offset } = measure(range);
      if (Math.abs(offset) < 24) return;
      const { matches: reduceMotion } = matchMedia(
        "(prefers-reduced-motion: reduce)",
      );
      target.scrollBy({
        top: offset,
        behavior: reduceMotion ? "instant" : "smooth",
      });
      if (triesLeft) setTimeout(() => scroll(triesLeft - 1), 700);
    };
    scroll(3);
  };

  // LinkedIn's own row of pills under the job title ("Remote", "Full-time").
  // It has no stable hook, so it is recognised by its shape: a wrapping flex
  // row above the description whose children are all rounded pills.
  const isPill = (element) => {
    const pill = element.querySelector("span") ?? element;
    const { height } = pill.getBoundingClientRect();
    return (
      height >= 24 &&
      height <= 40 &&
      parseFloat(getComputedStyle(pill).borderTopLeftRadius) >= 12
    );
  };
  const findPillRow = (textBox) => {
    let pane = textBox.parentElement;
    while (pane && pane !== document.body) {
      const { overflowY } = getComputedStyle(pane);
      if (/auto|scroll/.test(overflowY)) break;
      pane = pane.parentElement;
    }
    if (!pane) return;
    // The closest one above the description wins
    let pillRow;
    for (const candidate of pane.querySelectorAll("div")) {
      if (!(candidate.compareDocumentPosition(textBox) & 4)) break;
      if (candidate.closest(".hns-experience")) continue;
      const style = getComputedStyle(candidate);
      const children = [...candidate.children].filter(
        (child) => !child.classList.contains("hns-experience"),
      );
      if (
        style.display === "flex" &&
        style.flexDirection === "row" &&
        style.flexWrap === "wrap" &&
        children.length &&
        children.length <= 6 &&
        children.every(isPill)
      )
        pillRow = candidate;
    }
    return pillRow;
  };

  // Finding the row is slow, so it is remembered. The pills can load after the
  // description: until they are there, look again at most once a second.
  let pills;
  const getPillRow = (textBox) => {
    if (pills?.textBox === textBox) {
      if (pills.row?.isConnected && pills.row.childElementCount)
        return pills.row;
      const wait = pills.lookedAt + 1000 - Date.now();
      if (wait > 0) {
        schedule(wait);
        return;
      }
    }
    pills = { textBox, row: findPillRow(textBox), lookedAt: Date.now() };
    return pills.row;
  };
  // Only the first amount of a pill: hidden text after it can mention the
  // user's own pay preference
  const findListedPay = (pillRow) =>
    [...(pillRow?.children ?? [])]
      .filter((pill) => !pill.classList.contains("hns-experience"))
      .map((pill) => findSalaries(pill.textContent)[0])
      .filter(Boolean)
      .map(({ text }, index) => ({
        text,
        key: `pay${index}`,
        group: "pay",
        level: "salary",
        title: "Pay listed by LinkedIn",
      }));

  const summaries = new Set();
  const removeSummaries = () => {
    summaries.forEach((summary) => summary.remove());
    summaries.clear();
  };
  // One line per kind of fact, always in the same order and always all
  // there, so each answer is in the same place on every job. Requirements are
  // the exception: most jobs have none, so that line is a warning by itself.
  const groups = [
    { id: "experience", label: "Experience" },
    { id: "requirements", label: "Requirements", optional: true },
    { id: "pay", label: "Pay" },
    { id: "company", label: "Company" },
    { id: "people", label: "People" },
  ];
  const getGroup = ({ group, level }) =>
    group ?? (level === "salary" ? "pay" : "experience");
  const addChip = (row, { text, level, key, getRange, onClick, title }) => {
    const isButton = getRange || onClick;
    const chip = document.createElement(isButton ? "button" : "span");
    chip.className = onClick
      ? "hns-experience-chip hns-experience-action"
      : "hns-experience-chip";
    if (level) chip.setAttribute("data-hns-level", level);
    chip.setAttribute("data-hns-key", key);
    chip.textContent = text;
    chip.title = title ?? `Jump to this line: ${text}`;
    if (isButton) {
      chip.type = "button";
      chip.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (onClick) onClick();
        else scrollToRange(getRange);
      });
    }
    row.append(chip);
  };
  const addSummary = (textBox, pillRow, found) => {
    const { activeElement } = document;
    const focusedKey =
      activeElement?.closest(".hns-experience") &&
      activeElement.getAttribute("data-hns-key");
    removeSummaries();
    const summary = document.createElement("div");
    summary.className = "hns-experience";
    for (const { id, label, optional } of groups) {
      const chips = found.filter((match) => getGroup(match) === id);
      if (optional && !chips.length) continue;
      const row = document.createElement("div");
      row.className = "hns-experience-row";
      const name = document.createElement("span");
      name.className = "hns-experience-label";
      name.textContent = label;
      row.append(name);
      chips.forEach((chip) => addChip(row, chip));
      if (!chips.length) {
        const empty = document.createElement("span");
        // No stated requirement counts as the easiest case: green
        empty.className =
          id === "experience" ? "hns-experience-empty" : "hns-experience-none";
        empty.textContent = id === "experience" ? "None mentioned" : "—";
        row.append(empty);
      }
      summary.append(row);
    }
    // Under LinkedIn's own pills below the job title when they exist,
    // otherwise above the description
    if (pillRow) {
      summary.setAttribute("data-hns-placement", "pills");
      pillRow.after(summary);
    } else (textBox.closest("p") ?? textBox).before(summary);
    summaries.add(summary);
    // A keyboard user who just pressed a chip stays on it
    if (focusedKey)
      summary
        .querySelector(`[data-hns-key="${focusedKey}"]`)
        ?.focus({ preventScroll: true });
  };

  const clearHighlights = () =>
    levels.forEach((level) => CSS.highlights?.delete(`hns-years-${level}`));

  let enabled = false;
  // What the summary on the page was made from: { jobId, textBox, text,
  // factsKey, pillRow, ranges }
  let shown;
  // The previous job's description, while it is still there after the URL
  // moved on to the next job
  let stale;
  let missingSince;
  let expansion;

  // LinkedIn can add currentJobId to the URL a while after showing the job
  const isOtherJob = (a, b) => Boolean(a && b && a !== b);

  // Without this, the summary's own changes would schedule another pass
  const changePage = (change) => {
    if (observer.takeRecords().length) schedule();
    change();
    observer.takeRecords();
  };

  const reset = () => {
    jump++;
    shown = pills = missingSince = undefined;
    changePage(() => {
      clearHighlights();
      removeSummaries();
    });
  };

  // The full text is already in the page; this only removes the clamp. It
  // happens once per job, so "See less" keeps working, with a few more tries
  // for a click that came too early to do anything.
  const expand = (jobId, textBox, text) => {
    const moreButton = findMoreButton(textBox);
    if (
      expansion?.textBox !== textBox ||
      expansion.text !== text ||
      isOtherJob(expansion.jobId, jobId)
    )
      expansion = { textBox, text, tries: 0 };
    expansion.jobId ??= jobId;
    if (textBox.offsetHeight > expansion.height) expansion.done = true;
    if (!moreButton) {
      // Before the first click it may only be late
      if (expansion.tries) expansion.done = true;
      return;
    }
    if (expansion.done || expansion.tries >= 3) return;
    expansion.tries++;
    expansion.height = textBox.offsetHeight;

    const focused = document.activeElement;
    moreButton.click();
    // LinkedIn moves focus into the expanded text and draws a focus ring:
    // give it back, so keyboard users keep their place in the list
    setTimeout(() => {
      const { activeElement } = document;
      if (activeElement === focused || !textBox.contains(activeElement)) return;
      if (focused?.isConnected && focused !== document.body)
        focused.focus({ preventScroll: true });
      if (document.activeElement === activeElement) activeElement.blur();
    }, 100);
  };

  // LinkedIn re-renders its sections, so a chip looks its place up again when
  // it is clicked
  const addGetRange = (fact) => {
    if (!fact.element?.isConnected) return fact;
    const getRange = () => {
      const element = findFacts().find(({ key }) => key === fact.key)?.element;
      if (!element?.isConnected) return;
      const range = new Range();
      range.selectNode(element);
      return range;
    };
    return { ...fact, getRange };
  };

  const findInText = (text, locate) => {
    const chips = new Set();
    return [
      ...findYears(text),
      ...findRequirements(text),
      ...findSalaries(text),
    ].map((match, index) => {
      const range = new Range();
      range.setStart(...locate(match.start, false));
      range.setEnd(...locate(match.end, true));
      // A requirement that is repeated is highlighted twice but listed once
      const chip = `${match.level}:${match.text.toLowerCase()}`;
      const repeated = match.group === "requirements" && chips.has(chip);
      chips.add(chip);
      return {
        ...match,
        key: `text${index}`,
        range,
        repeated,
        getRange: () => range,
      };
    });
  };

  const process = () => {
    if (!enabled) return;
    const jobId = getJobId();
    if (shown && isOtherJob(shown.jobId, jobId)) {
      stale = shown;
      reset();
    }
    if (stale && stale.nextJobId !== jobId)
      stale = { ...stale, nextJobId: jobId, until: Date.now() + 1500 };

    const textBox = findTextBox();
    const { text, locate } = textBox?.offsetHeight ? readText(textBox) : {};
    if (!text?.trim()) {
      // Usually the same job rendering again: give it a moment
      if (!shown) return;
      missingSince ??= Date.now();
      const wait = missingSince + 1000 - Date.now();
      if (wait > 0) schedule(wait);
      else reset();
      return;
    }
    missingSince = undefined;

    if (stale) {
      const wait = stale.until - Date.now();
      if (
        wait > 0 &&
        textBox === stale.textBox &&
        text === stale.text &&
        isOtherJob(stale.jobId, jobId)
      )
        // Two jobs can have the same description, so do not wait forever
        return schedule(wait);
      stale = undefined;
    }

    expand(jobId, textBox, text);

    // The pills, the company section and the job's card can load after the
    // description
    const pillRow = getPillRow(textBox);
    const facts = [
      ...findListedPay(pillRow),
      ...findFacts().map(addGetRange),
      findBlockCompany(textBox),
    ].filter(Boolean);
    const factsKey = JSON.stringify(
      facts.map(({ text, title, level, getRange }) => [
        text,
        title,
        level,
        Boolean(getRange),
      ]),
    );
    if (
      shown?.textBox === textBox &&
      shown.text === text &&
      shown.factsKey === factsKey &&
      (!pillRow || shown.pillRow === pillRow) &&
      [...summaries].some((summary) => summary.isConnected) &&
      // Same text in new nodes leaves the highlights pointing at nothing
      shown.ranges.every(
        (range) => range.startContainer.isConnected && !range.collapsed,
      )
    ) {
      shown.jobId ??= jobId;
      return;
    }
    if (shown && shown.textBox !== textBox) jump++;

    const found = findInText(text, locate);
    const hasPay = found.some((match) => getGroup(match) === "pay");
    shown = {
      jobId: jobId ?? shown?.jobId,
      textBox,
      text,
      factsKey,
      pillRow,
      ranges: found.map(({ range }) => range),
    };

    changePage(() => {
      clearHighlights();
      if (CSS.highlights)
        for (const level of levels) {
          const ranges = found
            .filter((match) => match.level === level)
            .map((match) => match.range);
          if (ranges.length)
            CSS.highlights.set(`hns-years-${level}`, new Highlight(...ranges));
        }
      addSummary(textBox, pillRow, [
        ...found.filter(({ repeated }) => !repeated),
        ...facts.filter((fact) => !hasPay || getGroup(fact) !== "pay"),
      ]);
    });
  };

  // One timer: an earlier pass replaces a later one, and asks for it again
  // when it is still needed
  let timer;
  let due;
  const schedule = (delay = 200) => {
    const time = Date.now() + delay;
    if (timer && due <= time) return;
    clearTimeout(timer);
    due = time;
    timer = setTimeout(() => {
      timer = undefined;
      try {
        process();
      } catch (error) {
        console.error("Hide LinkedIn Jobs: experience highlight failed", error);
      }
    }, delay);
  };
  const observer = new MutationObserver(() => schedule());

  // Runs only when the setting is on and the tab is on a job page
  let settingOn = false;
  let onJobPage = false;
  const setEnabled = () => {
    const value = settingOn && onJobPage;
    if (value === enabled) return;
    enabled = value;
    if (enabled) {
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
      });
      schedule();
    } else {
      observer.disconnect();
      clearTimeout(timer);
      timer = undefined;
      reset();
      stale = expansion = undefined;
    }
  };

  let started = false;
  let stopListening;
  // blocker: what jobListings returns as companyBlocker. Without it there is
  // no "Block company" chip.
  const start = async (blocker) => {
    onJobPage = true;
    if (blocker && blocker !== companyBlocker) {
      stopListening?.();
      companyBlocker = blocker;
      stopListening = blocker.onChange?.(() => schedule());
    }
    if (started) return setEnabled();
    started = true;
    const { highlightExperience } = await chrome.storage.local.get(
      "highlightExperience",
    );
    settingOn = highlightExperience !== false;
    setEnabled();
    chrome.storage.local.onChanged.addListener((changes) => {
      if (!Object.hasOwn(changes, "highlightExperience")) return;
      settingOn = changes.highlightExperience.newValue !== false;
      setEnabled();
    });
  };
  const stop = () => {
    onJobPage = false;
    setEnabled();
  };

  return { start, stop };
})();
