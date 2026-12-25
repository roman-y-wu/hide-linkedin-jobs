// Fork: expand the job description ("… more") and highlight the years of
// experience it asks for, coloured by how many years that is, plus any salary.
// Next to those it shows the company's industry and size, how many people it
// hired from the user's schools and employers, and LinkedIn's "who you know
// there" count, all read from what the page already shows (no extra requests).
const jobDescription = (() => {
  const numberWords = {
    one: 1,
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    six: 6,
    seven: 7,
    eight: 8,
    nine: 9,
    ten: 10,
    twelve: 12,
    fifteen: 15,
    twenty: 20,
  };
  const number = `\\d{1,2}(?:\\.\\d)?|${Object.keys(numberWords).join("|")}`;
  // "3 years", "3+ yrs", "3-5 years", "three to five years", "five (5) years"
  const yearsPattern = new RegExp(
    `(?<![\\d.$,])\\b(${number})\\b\\s*(?:\\(\\d{1,2}\\)\\s*)?\\+?\\s*` +
      `(?:(?:-|–|—|to|or)\\s*(?:${number})\\b\\s*(?:\\(\\d{1,2}\\)\\s*)?\\+?\\s*)?` +
      `(?:or\\s+more\\s*)?(?:years?|yrs?)\\b(?!\\s*(?:old|of\\s+age))`,
    "gi",
  );
  // Years that are not a requirement: "over the past 5 years", "for 150 years"
  const notARequirement =
    /\b(?:past|last|next|previous|recent|every|within|for\s+(?:over|more\s+than|nearly|almost)|in\s+business|since)\s*(?:the\s+)?$/i;

  // "two years in a row", "5 years ago", "a 2 year contract", "10 years of growth"
  const notExperienceAfter =
    /^\s*(?:in\s+a\s+row|ago|running|straight|consecutive|later|from\s+now|contract|term|program|plan|period|warranty|anniversary|of\s+(?:growth|history|operations?|service|success|innovation|excellence|age))\b/i;
  // Years only count when the sentence is about experience
  const experienceContext =
    /experience|background|track\s+record|expertise|hands[- ]on|\brole\b|\bposition\b|capacity|industry|professional|practical|post[- ]qualif|\bminimum\b|at\s+least|required|preferr?ed|\bworking\b|\bworked\b|tenure|seniority/i;
  const experienceFollows =
    /^\s*\+?\s*(?:(?:of|in|with|as|within|at)\b|[a-z]+ing\b)/i;
  // The company talking about itself: "We have a 25+ year track record",
  // "our 20 years of experience", "With 15 years of experience, we ..."
  const quantity =
    "(?:(?:an?|the|over|about|around|nearly|almost|approximately|more\\s+than|at\\s+least|up\\s+to)\\s+)*";
  const companyBefore = new RegExp(
    "(?:" +
      "\\b(?:we|our\\s+(?:company|firm|team|founders|leadership|business|organi[sz]ation)|(?:the|this)\\s+(?:company|firm))" +
      "(?:\\s+(?:have|has|had|bring|brings|boast|boasts|offer|offers)|['’]ve)" +
      "(?:\\s+(?:been|built|had|spent|earned|developed|established|proudly|also))*" +
      "|\\b(?:our|its)" +
      `)\\s+${quantity}$`,
    "i",
  );
  const companyAfter =
    /^\s*(?:(?:history|legacy|heritage|tradition|reputation)\b|(?:of\s+)?(?:combined|collective)\b)/i;
  // "With over 20 years of experience, we ..." / "..., Acme is a leader"
  const openingWith = new RegExp(`(?:^|\\n)\\s*with\\s+${quantity}$`, "i");
  const thenWe = /^[^.!?]*?,\s*(?:we|our)\b/i;
  const thenCompany = /^[^.!?]*?,\s*(?!you\b)[^,.!?]{1,40}?\s(?:is|has)\s/i;
  // "Acme has 20 years of experience" has no telltale subject, so it needs a
  // number too high for a requirement and nobody being described as a hire
  const hasBefore = new RegExp(`\\b(?:has|boasts|brings)\\s+${quantity}$`, "i");
  const aboutCandidate =
    /\b(?:candidates?|applicants?|you|your|who|someone|person|individual|hire|must)\b/i;
  const isCompanyHistory = (text, start, end, years) => {
    const after = text.slice(end, end + 160);
    const before = text
      .slice(Math.max(0, start - 160), start)
      .split(/[.!?]\s/)
      .pop();
    if (companyBefore.test(before) || companyAfter.test(after)) return true;
    if (openingWith.test(before) && thenWe.test(after)) return true;
    if (years < 15 || aboutCandidate.test(before)) return false;
    return (
      hasBefore.test(before) ||
      (openingWith.test(before) && thenCompany.test(after))
    );
  };
  const isExperience = (text, start, end, years) => {
    const after = text.slice(end, end + 90);
    if (notExperienceAfter.test(after)) return false;
    if (isCompanyHistory(text, start, end, years)) return false;
    if (experienceFollows.test(after)) return true;
    // Stay inside the sentence the match is in
    const before = text
      .slice(Math.max(0, start - 70), start)
      .split(/[.!?]\s/)
      .pop();
    return experienceContext.test(before + after.split(/[.!?]\s/)[0]);
  };

  // Under 4 years green, 4 yellow, 5 orange, 6 and up red
  const levels = ["green", "yellow", "orange", "red", "salary"];
  const getLevel = (years) =>
    years < 4 ? "green" : years < 5 ? "yellow" : years < 6 ? "orange" : "red";

  const findYears = (text) =>
    [...text.matchAll(yearsPattern)]
      .map((match) => ({
        start: match.index,
        end: match.index + match[0].length,
        text: match[0].replace(/\s+/g, " ").trim(),
        years: numberWords[match[1].toLowerCase()] ?? Number(match[1]),
      }))
      .filter(
        ({ start, end, years }) =>
          years > 0 &&
          years <= 25 &&
          !notARequirement.test(text.slice(Math.max(0, start - 40), start)) &&
          isExperience(text, start, end, years),
      )
      .map((match) => ({ ...match, level: getLevel(match.years) }));

  // "$90,000 - $110,000", "$45.50/hour", "75K CAD/yr - 100K CAD/yr"
  const amount = "(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?(?:\\s?k\\b)?";
  const code = "(?:CAD|USD)";
  const money =
    `(?:(?:${code}|CA|US|C)\\s?)?\\$\\s?${amount}(?:\\s?${code}\\b)?` +
    `|\\b${code}\\s?${amount}|\\b${amount}\\s?${code}\\b`;
  const payUnit =
    "(?:\\s*(?:\\/|per\\s|an?\\s)\\s*(?:yr|year|annum|hr|hour|h|month|mo|week|wk)\\b)";
  const salaryPattern = new RegExp(
    `(${money})(${payUnit})?` +
      `(\\s*(?:(?:-|–|—|to|and)\\s*(?:${money})|(?:-|–|—|to)\\s*(?:\\d{1,3}(?:,\\d{3})+|\\d{4,}|\\d+\\s?k\\b))(?:\\s?${code}\\b)?${payUnit}?)?`,
    "gi",
  );
  const payContext =
    /salary|salaries|compensation|\bpay\b|\bpaid\b|\bbase\b|wage|hourly|annual|per year|\bOTE\b|earn|remuneration|\brate\b|\brange\b/i;
  // "$5 billion in assets", "$2M budget"
  const notPay = /^\s?(?:\+\s?)?(?:billion|million|bn|mm|m|b)\b/i;
  const toNumber = (moneyText) => {
    const value = Number(
      moneyText.match(/\d[\d,]*(?:\.\d+)?/)[0].replace(/,/g, ""),
    );
    return /k\b/i.test(moneyText) ? value * 1000 : value;
  };

  const findSalaries = (text) =>
    [...text.matchAll(salaryPattern)]
      .filter((match) => {
        const [whole, first, unit, range] = match;
        const end = match.index + whole.length;
        if (notPay.test(text.slice(end, end + 10))) return false;
        if (unit || range) return true;
        const value = toNumber(first);
        if (value >= 20000 && value <= 1000000) return true;
        return (
          value >= 10 &&
          payContext.test(text.slice(Math.max(0, match.index - 80), end + 40))
        );
      })
      .map((match) => ({
        start: match.index,
        end: match.index + match[0].length,
        text: match[0].replace(/\s+/g, " ").trim(),
        level: "salary",
      }));

  // "501-1000 employees", "10,001+ employees"
  const sizePattern =
    /^\s*([\d,]+(?:\s*[-–]\s*[\d,]+|\+)?)\s+(employees?)\s*$/i;
  const parseSize = (text) => {
    const match = text.match(sizePattern);
    return match && `${match[1].replace(/\s+/g, "")} ${match[2].toLowerCase()}`;
  };
  // "18 school alumni work here", "1 company alumni works here",
  // "19 connections work here": LinkedIn shows one of them per job at most
  const insightPattern =
    /^\s*([\d,]+\+?)\s+(school\s+alumni|company\s+alumni|connections?)\s+works?\s+here\s*$/i;
  const parseInsight = (text) => {
    const match = text.match(insightPattern);
    return match && `${match[1]} ${match[2].replace(/\s+/g, " ").toLowerCase()}`;
  };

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
  const parseOnLinkedIn = (text) => {
    const match = text.match(/^\s*([\d,]+)\s+on\s+LinkedIn\s*$/i);
    if (!match) return null;
    const count = Number(match[1].replace(/,/g, ""));
    if (count >= 999500)
      return `${(count / 1e6).toFixed(1).replace(/\.0$/, "")}M`;
    return count >= 1000 ? `${Math.round(count / 1000)}K` : `${count}`;
  };
  const addOnLinkedIn = (row, size) => {
    const count = row
      .map((element) => parseOnLinkedIn(element.textContent))
      .find(Boolean);
    return count ? { ...size, text: `${size.text} (${count})` } : size;
  };

  // Both are in the "About the company" section of the job details
  const findCompany = () => {
    const heading = findHeading(/^\s*about the company\s*$/i);
    let section = heading?.parentElement;
    for (let depth = 0; section && depth < 5; depth++) {
      const size = findLeaf(section, parseSize);
      if (size && heading.compareDocumentPosition(size.element) & 4) {
        const row = findSizeRow(size.element);
        const industry = findIndustry(row, size.element);
        const sized = addOnLinkedIn(row, size);
        return [
          industry && {
            ...industry,
            key: "industry",
            group: "company",
            level: "info",
            title: "Industry",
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
        element: findHeading(/^\s*people you can reach out to\s*$/i),
      };
    }
  };
  // "goeasy Ltd. hired 22 people from University of Waterloo. See all": one
  // line per school and employer on the user's profile, in LinkedIn's
  // "hires candidates from some of these companies and schools" (Premium)
  const hirePattern =
    /\bhired\s+([\d,]+)\s+(?:people|person)\s+from\s+(.+?)\.?\s*(?:See all)?\s*$/i;
  const parseHire = (text) => {
    const match = text.replace(/\s+/g, " ").match(hirePattern);
    return match && `${match[1]} from ${match[2]}`;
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

  const findFacts = () => {
    const hires = findHires();
    const insight = findInsight();
    // The card's alumni count says the same thing less precisely
    const repeated = hires.length && /alumni/.test(insight?.text ?? "");
    return [...findCompany(), ...hires, !repeated && insight].filter(Boolean);
  };

  // New layout: a clamped text box under the "About the job" heading.
  // Old layout: #job-details with a "See more" footer button.
  const findDescription = () => {
    const heading = [...document.querySelectorAll("h2")].find((h2) =>
      /^\s*about the job\s*$/i.test(h2.textContent),
    );
    if (heading) {
      let section = heading.parentElement;
      for (let depth = 0; section && depth < 4; depth++) {
        const textBox = section.querySelector(
          "[data-testid='expandable-text-box']",
        );
        if (textBox)
          return {
            heading,
            textBox,
            moreButton: textBox.querySelector(
              "[data-testid='expandable-text-button']",
            ),
          };
        section = section.parentElement;
      }
    }
    const jobDetails = document.querySelector("#job-details");
    if (!jobDetails) return;
    const moreButton = jobDetails
      .closest(".jobs-description, article")
      ?.querySelector(
        ".jobs-description__footer-button[aria-expanded='false']",
      );
    return { heading, textBox: jobDetails, moreButton };
  };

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
  for (const type of ["wheel", "touchmove", "keydown"])
    addEventListener(type, () => jump++, { passive: true, capture: true });
  const scrollToRange = (getRange) => {
    const current = ++jump;
    const scroll = (triesLeft) => {
      const range = getRange();
      if (current !== jump || !range?.startContainer.isConnected) return;
      const { target, offset } = measure(range);
      if (Math.abs(offset) < 24) return;
      target.scrollBy({ top: offset, behavior: "smooth" });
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

  const summaries = new Set();
  const removeSummaries = () => {
    summaries.forEach((summary) => summary.remove());
    summaries.clear();
  };
  // One line per kind of fact, always in the same order and always all
  // there, so each answer is in the same place on every job
  const groups = [
    { id: "experience", label: "Experience" },
    { id: "pay", label: "Pay" },
    { id: "company", label: "Company" },
    { id: "people", label: "People" },
  ];
  const getGroup = ({ group, level }) =>
    group ?? (level === "salary" ? "pay" : "experience");
  const addChip = (row, { text, level, getRange, title }) => {
    const chip = document.createElement(getRange ? "button" : "span");
    chip.className = "hns-experience-chip";
    chip.setAttribute("data-hns-level", level);
    chip.textContent = text;
    chip.title = title ?? "Jump to this line";
    if (getRange) {
      chip.type = "button";
      chip.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        scrollToRange(getRange);
      });
    }
    row.append(chip);
  };
  const addSummary = (textBox, found) => {
    removeSummaries();
    const summary = document.createElement("div");
    summary.className = "hns-experience";
    for (const { id, label } of groups) {
      const row = document.createElement("div");
      row.className = "hns-experience-row";
      const name = document.createElement("span");
      name.className = "hns-experience-label";
      name.textContent = label;
      row.append(name);
      const chips = found.filter((match) => getGroup(match) === id);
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
    const pillRow = findPillRow(textBox);
    if (pillRow) {
      summary.setAttribute("data-hns-placement", "pills");
      pillRow.after(summary);
    } else (textBox.closest("p") ?? textBox).before(summary);
    summaries.add(summary);
  };

  const clearHighlights = () =>
    levels.forEach((level) => CSS.highlights?.delete(`hns-years-${level}`));

  let enabled = false;
  let processedTextBox;
  let processedText;
  let processedFacts;
  let processedRanges = [];

  const process = () => {
    if (!enabled) return;
    const description = findDescription();
    if (!description) return;
    const { heading, textBox, moreButton } = description;
    if (!textBox.offsetHeight) return;

    // The full text is already in the page; this only removes the clamp
    if (moreButton) {
      moreButton.click();
      // LinkedIn moves focus into the expanded text and draws a focus ring
      setTimeout(() => {
        if (textBox.contains(document.activeElement))
          document.activeElement.blur();
      }, 100);
    }

    const { text, locate } = readText(textBox);
    if (!text.trim()) return;
    const summaryMissing = ![...summaries].some((s) => s.isConnected);
    // The company section and the job's card can load after the description
    // LinkedIn re-renders that section, so a chip looks its place up again
    // when it is clicked
    const facts = findFacts().map((fact) => {
      if (!fact.element?.isConnected) return fact;
      const getRange = () => {
        const element = findFacts().find(({ key }) => key === fact.key)?.element;
        if (!element?.isConnected) return;
        const range = new Range();
        range.selectNode(element);
        return range;
      };
      return { ...fact, getRange };
    });
    const factsKey = facts
      .map(({ text, getRange }) => `${text}:${!!getRange}`)
      .join();
    // Same text in new nodes leaves the highlights pointing at nothing
    const rangesLost = processedRanges.some(
      (range) => !range.startContainer.isConnected,
    );
    if (
      textBox === processedTextBox &&
      text === processedText &&
      factsKey === processedFacts &&
      !summaryMissing &&
      !rangesLost
    )
      return;
    processedTextBox = textBox;
    processedText = text;
    processedFacts = factsKey;

    const found = [...findYears(text), ...findSalaries(text)].map((match) => {
      const range = new Range();
      range.setStart(...locate(match.start, false));
      range.setEnd(...locate(match.end, true));
      return { ...match, range, getRange: () => range };
    });
    processedRanges = found.map(({ range }) => range);

    clearHighlights();
    if (CSS.highlights)
      for (const level of levels) {
        const ranges = found
          .filter((match) => match.level === level)
          .map((match) => match.range);
        if (ranges.length)
          CSS.highlights.set(`hns-years-${level}`, new Highlight(...ranges));
      }
    addSummary(textBox, [...found, ...facts]);
  };

  let scheduled = false;
  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    setTimeout(() => {
      scheduled = false;
      try {
        process();
      } catch (error) {
        console.error("Hide LinkedIn Jobs: experience highlight failed", error);
      }
    }, 200);
  };
  const observer = new MutationObserver(schedule);

  // Runs only when the setting is on and the tab is on a job page
  let settingOn = false;
  let onJobPage = false;
  const setEnabled = () => {
    const value = settingOn && onJobPage;
    if (value === enabled) return;
    enabled = value;
    if (enabled) {
      observer.observe(document.body, { childList: true, subtree: true });
      schedule();
    } else {
      observer.disconnect();
      clearHighlights();
      removeSummaries();
      processedTextBox = processedText = processedFacts = undefined;
      processedRanges = [];
    }
  };

  let started = false;
  const start = async () => {
    onJobPage = true;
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

  return { findYears, findSalaries, parseSize, parseInsight, parseOnLinkedIn, parseHire, start, stop };
})();
