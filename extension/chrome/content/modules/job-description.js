// Fork: expand the job description ("… more") and highlight the years of
// experience it asks for, coloured by how many years that is, plus any salary.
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
  const isExperience = (text, start, end) => {
    const after = text.slice(end, end + 90);
    if (notExperienceAfter.test(after)) return false;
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
          isExperience(text, start, end),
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

  const scrollToRange = (range) => {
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
    (isPage ? window : scroller).scrollBy({
      top: rect.top - top - height / 3,
      behavior: "smooth",
    });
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
  const addSummary = (textBox, found) => {
    removeSummaries();
    const summary = document.createElement("div");
    summary.className = "hns-experience";
    // No stated requirement counts as the easiest case: green
    if (!found.some(({ level }) => level !== "salary")) {
      const empty = document.createElement("span");
      empty.className = "hns-experience-empty";
      empty.textContent = "No years of experience mentioned";
      summary.append(empty);
    }
    for (const { text, level, range } of found) {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "hns-experience-chip";
      chip.setAttribute("data-hns-level", level);
      chip.textContent = text;
      chip.title = "Jump to this line";
      chip.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        scrollToRange(range);
      });
      summary.append(chip);
    }
    // Next to LinkedIn's own pills under the job title when they exist,
    // otherwise on its own line above the description
    const pillRow = findPillRow(textBox);
    if (pillRow) {
      summary.setAttribute("data-hns-placement", "pills");
      pillRow.append(summary);
    } else (textBox.closest("p") ?? textBox).before(summary);
    summaries.add(summary);
  };

  const clearHighlights = () =>
    levels.forEach((level) => CSS.highlights?.delete(`hns-years-${level}`));

  let enabled = false;
  let processedTextBox;
  let processedText;
  let scrolledFor;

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
    if (
      textBox === processedTextBox &&
      text === processedText &&
      !summaryMissing
    )
      return;
    const isNewJob = text !== processedText;
    processedTextBox = textBox;
    processedText = text;

    const years = findYears(text);
    const found = [...years, ...findSalaries(text)].map((match) => {
      const range = new Range();
      range.setStart(...locate(match.start, false));
      range.setEnd(...locate(match.end, true));
      return { ...match, range };
    });

    clearHighlights();
    if (CSS.highlights)
      for (const level of levels) {
        const ranges = found
          .filter((match) => match.level === level)
          .map((match) => match.range);
        if (ranges.length)
          CSS.highlights.set(`hns-years-${level}`, new Highlight(...ranges));
      }
    addSummary(textBox, found);

    if (isNewJob && years.length && scrolledFor !== text) {
      scrolledFor = text;
      // Wait for the expanded text to lay out before measuring
      setTimeout(() => {
        if (enabled && processedText === text) scrollToRange(found[0].range);
      }, 250);
    }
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

  const setEnabled = (value) => {
    if (value === enabled) return;
    enabled = value;
    if (enabled) {
      observer.observe(document.body, { childList: true, subtree: true });
      schedule();
    } else {
      observer.disconnect();
      clearHighlights();
      removeSummaries();
      processedTextBox = processedText = scrolledFor = undefined;
    }
  };

  const start = async () => {
    const { highlightExperience } = await chrome.storage.local.get(
      "highlightExperience",
    );
    setEnabled(highlightExperience !== false);
    chrome.storage.local.onChanged.addListener((changes) => {
      if (Object.hasOwn(changes, "highlightExperience"))
        setEnabled(changes.highlightExperience.newValue !== false);
    });
  };

  return { findYears, findSalaries, start };
})();
