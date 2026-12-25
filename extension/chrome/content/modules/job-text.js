// Fork: the pure parsers behind the job description summary. They take text
// and return matches ({ start, end, text, level, ... }) or a short label, and
// never touch the page, so they can be tested without one.
const jobText = (() => {
  // The sentence around a match. Text is joined with "\n" between bullets but
  // also around bold words, so a line break followed by a small letter, or
  // next to a space, does not end the sentence.
  const sentenceBreak =
    /[.!?](?=\s)|[;•]|\n\s*\n|(?<![ \u00a0])\n(?=[^\s\p{Ll}(,:'’])/u;
  const getSentence = (text, start, end) => ({
    before: text
      .slice(Math.max(0, start - 200), start)
      .split(sentenceBreak)
      .pop(),
    after: text.slice(end, end + 200).split(sentenceBreak)[0],
  });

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
    eleven: 11,
    twelve: 12,
    thirteen: 13,
    fourteen: 14,
    fifteen: 15,
    eighteen: 18,
    twenty: 20,
  };
  const frenchNumberWords = {
    un: 1,
    une: 1,
    deux: 2,
    trois: 3,
    quatre: 4,
    cinq: 5,
    six: 6,
    sept: 7,
    huit: 8,
    neuf: 9,
    dix: 10,
    douze: 12,
    quinze: 15,
    vingt: 20,
  };
  // Not unlimited: a long run of spaces could be split between several of these
  // in so many ways that the page would freeze
  const space = "\\s{0,5}";
  // Pasted text can have zero-width characters around a dash
  const gap = "[\\s\\u200b-\\u200d\\u2060]{0,5}";
  const dash = "[-‐‑‒–—−~]";
  const toNumberPattern = (words) =>
    `(?:\\d{1,2}(?:[.,]\\d)?(?!\\d)|(?:${Object.keys(words).join("|")})(?![\\p{L}\\d]))`;
  const number = toNumberPattern(numberWords);
  // "3 years", "3+ yrs", "3-5 years", "three to five years", "five (5) years",
  // "between 3 and 5 years", "5 plus years", "4+ total years"
  const more = `(?:\\(${space}${number}${space}\\+?${space}\\)${space})?(?:\\+|plus\\b)?`;
  const yearsPattern = new RegExp(
    `(?<![\\d.$,\\p{L}])(${number})${space}${more}` +
      `(${gap}(?:${dash}|(?:up\\s+)?to\\b|or\\b|(?<=\\bbetween\\s[^.\\n]{1,20})and\\b)${gap}${number}${space}${more})?` +
      `${space}(?:or\\s+more${space})?(?:(?:full|total|solid|consecutive|continuous)\\s+)?` +
      "(?:years?|yrs?)\\b(?!\\s*(?:old|of\\s+age))",
    "giu",
  );
  // Years that are not a requirement: "over the past 5 years", "for 150 years"
  const notARequirement =
    /\b(?:past|last|next|previous|recent|every|within|after|first|for\s+(?:over|more\s+than|nearly|almost)|in\s+business|since)\s*(?:the\s+)?$/i;
  // "Duration: 2 years", "a fixed term of 2 years"
  const durationBefore =
    /\b(?:duration|term|length|period|contract|mandate|assignment)\s*(?:(?:is|of|for|up\s+to|[-–:])\s*)*$/i;
  // Perks, screening and residency rules, in the same part of the same line:
  // not "a background check and have 5 years in accounting"
  const otherSubjectBefore =
    /\b(?:vest(?:s|ed|ing)?|vacation|paid\s+time\s+off|PTO|sabbatical|resid(?:e|ed|ing|ency)|lived|background\s+checks?|driving\s+(?:record|abstract)|driver['’]?s\s+abstract|work\s+authori[sz]ation)\b(?:(?!\band\s+(?:have|bring|you)\b)[^\n,;])*$/i;
  const experienceSoon = /^\s*(?:[^\s.!?,;]+\s+){0,4}exp(?:erience)?\b/i;

  // "two years in a row", "5 years ago", "10 years profitable"
  const notExperienceAfter =
    /^\s*(?:in\s+a\s+row|in\s+business|ago|straight|consecutive|later|from\s+now|warranty|anniversary|profitable|remaining|left|of\s+(?:tenure|history|success|innovation|excellence|age|employment)|with\s+(?:the|our)\s+(?:company|firm|organi[sz]ation)|(?:or|and)\s+(?:older|over)|forecasts?)\b/i;
  const running = /^\s*running\s*(?:[.,;:!?)\n]|$)/i;
  const education =
    /^\s*(?:of\s+)?(?:(?:university|college|undergraduate|bachelor['’]?s?|post[- ]?secondary)\s+)*(?:degree|diploma|education|post[- ]?secondary|schooling)\b/i;
  // "5 years of education experience", not "4 year degree and experience"
  const educationExperience =
    /^\s*(?:(?!(?:and|or|with|plus|in|degree|diploma)\b)[^\s.!?,;]+\s+){1,5}exp(?:erience)?\b/i;
  // "a 2 year contract", "10 years of growth", unless it goes on to name a
  // kind of experience: "5 years contract management experience"
  const maybeExperienceAfter =
    /^\s*(?:(?:(?:maternity|parental)\s+leave\s+)?contract|term|program|plan|period|of\s+(?:growth|operations?|service))\b/i;
  const namesExperience =
    /^\s*(?:of\s+)?[\w-]+(?:[ \t]+(?!position|role|with|for|to\b|that|requir|renew|no\b)[\w&/-]+){0,4}[ \t]+exp(?:erience)?\b/i;
  // Years only count when the sentence is about experience
  const experienceContext =
    /experience|\bexp\b|background|track\s+record|expertise|hands[- ]on|\brole\b|\bposition\b|capacity|industry|professional|practical|post[- ]qualif|\bminimum\b|at\s+least|required|preferr?ed|\bworking\b|\bworked\b|tenure|seniority|must\s+have|looking\s+for|someone\s+with|\bideally\b/i;
  const experienceFollows =
    /^\s*\+?\s*(?:(?:of|in|with|as|within|at)\b|[a-z]+ing\b)/i;
  // "3+ years SQL": the plus is enough at the start of a line or after a cue
  const requirementStart =
    /(?:^|\n)[\s•·*▪●-]*$|(?:must\s+have|looking\s+for|someone\s+with|\bideally|you(?:['’]ll)?\s+(?:have|bring|possess)|:)\s*:?\s*$/i;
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
    /^\s*(?:history|legacy|heritage|tradition|reputation)\b/i;
  const combinedAfter = /^\s*(?:of\s+)?(?:combined|collective)\b/i;
  const candidateCue = /\b(?:minimum|at\s+least|must|requires?|required)\b/i;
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
    if (combinedAfter.test(after) && !candidateCue.test(before)) return true;
    if (openingWith.test(before) && thenWe.test(after)) return true;
    if (years < 15 || aboutCandidate.test(before)) return false;
    return (
      hasBefore.test(before) ||
      (openingWith.test(before) && thenCompany.test(after))
    );
  };
  const isExperience = (text, start, end, years) => {
    const after = text.slice(end, end + 90);
    if (notExperienceAfter.test(after) || running.test(after)) return false;
    if (education.test(after) && !educationExperience.test(after)) return false;
    if (maybeExperienceAfter.test(after) && !namesExperience.test(after))
      return false;
    const line = text.slice(Math.max(0, start - 60), start).split("\n").pop();
    const isElsewhere = durationBefore.test(line) || otherSubjectBefore.test(line);
    if (isElsewhere && !experienceSoon.test(after.split(sentenceBreak)[0]))
      return false;
    if (isCompanyHistory(text, start, end, years)) return false;
    if (experienceFollows.test(after)) return true;
    // Stay inside the sentence the match is in
    const before = text
      .slice(Math.max(0, start - 70), start)
      .split(/[.!?]\s/)
      .pop();
    if (
      years < 15 &&
      /\+|\bplus\b/i.test(text.slice(start, end)) &&
      requirementStart.test(before)
    )
      return true;
    return experienceContext.test(before + after.split(/[.!?]\s/)[0]);
  };

  // "Years of experience: 5+", "Minimum years of relevant experience - 3-5"
  const reversedPattern = new RegExp(
    "\\b(?:years?|yrs?)\\s+(?:of\\s+)?(?:[\\w-]+\\s+){0,3}exp(?:erience)?\\b[^\\n.:\\d]{0,30}?\\s*[:–—-]\\s*" +
      `(?:(?:minimum|min\\.?|at\\s+least)\\s+)?(${number})\\s*\\+?(${gap}(?:${dash}|to\\b)${gap}${number}\\s*\\+?)?` +
      "(?=\\s*(?:$|[\\n.,;)(•|]|(?:years?|yrs?)\\b))",
    "giu",
  );

  // "3 à 5 ans d'expérience", "Cinq (5) années", "5 ans et plus"
  const frenchNumber = toNumberPattern(frenchNumberWords);
  const frenchMore = `(?:\\(${space}${frenchNumber}${space}\\+?${space}\\)${space})?\\+?`;
  const frenchYearsPattern = new RegExp(
    `(?<![\\d.$,\\p{L}])(${frenchNumber})${space}${frenchMore}` +
      `(${gap}(?:${dash}|à|ou|(?<=\\bentre\\s[^.\\n]{1,20})et)(?!\\p{L})${gap}${frenchNumber}${space}${frenchMore})?` +
      `${space}(?:(?:et|ou)\\s+plus\\s+)?(?:ans|années?|an)(?!\\p{L})(?:\\s+(?:et|ou)\\s+plus(?!\\p{L}))?`,
    "giu",
  );
  const frenchExperience = /expérience/i;
  const frenchExperienceFollows =
    /^\s*(?:minimum\s+)?(?:d['’]\s*)?(?:\p{L}+\s+){0,2}expérience/iu;
  const frenchNotBefore =
    /(?:il\s+y\s+a|depuis|derni[eè]re?s|prochaine?s|apr[eè]s|âgée?s?\s+de|contrat|mandat|durée|période|programme|diplôme|formation|baccalauréat)\s*(?::|de|d['’]une\s+durée\s+de)?\s*(?:plus\s+de\s+)?$/iu;
  const frenchNotAfter =
    /^\s*(?:derni[eè]res|de\s+(?:croissance|service|scolarité)|d['’]\s*(?:existence|histoire|études|ancienneté)|d['’]expérience\s+(?:combinée|collective))/iu;
  const frenchCompanyBefore =
    /(?:\bnous\s+(?:avons|comptons|cumulons|possédons)|\bfort(?:e|s|es)?\s+de|\b(?:nos|ses)|\bnotre\s+(?:équipe|entreprise|firme|société)\s+(?:a|compte|cumule|possède))\s+(?:(?:plus|près)\s+de\s+)?$/iu;
  const frenchOpeningAvec = /(?:^|\n)\s*avec\s+(?:(?:plus|près)\s+de\s+)?$/i;
  const thenNous = /^[^.!?]*?,\s*(?:nous|notre|nos)(?!\p{L})/iu;
  const isFrenchExperience = (text, start, end, years) => {
    const { before, after } = getSentence(text, start, end);
    if (frenchNotBefore.test(before) || frenchNotAfter.test(after))
      return false;
    if (frenchCompanyBefore.test(before)) return false;
    if (frenchOpeningAvec.test(before) && thenNous.test(after)) return false;
    if (frenchExperienceFollows.test(after)) return true;
    return years < 18 && frenchExperience.test(before + after);
  };

  // Under 4 years green, 4 yellow, 5 orange, 6 and up red
  const getLevel = (years) =>
    years < 4 ? "green" : years < 5 ? "yellow" : years < 6 ? "orange" : "red";

  const matchYears = (text, pattern, words, isRequirement) =>
    [...text.matchAll(pattern)]
      .map((match) => ({
        start: match.index,
        end: match.index + match[0].length,
        text: match[0].replace(/\s+/g, " ").trim(),
        years:
          words[match[1].toLowerCase()] ?? Number(match[1].replace(",", ".")),
        isRange: !!match[2],
      }))
      .filter(
        ({ start, end, years, isRange }) =>
          // "0-2 years" is an entry-level range, "0 years" says nothing
          (years > 0 || isRange) &&
          years <= 25 &&
          isRequirement(text, start, end, years),
      );

  const findYears = (text) => {
    const found = [
      ...matchYears(
        text,
        yearsPattern,
        numberWords,
        (text, start, end, years) =>
          !notARequirement.test(text.slice(Math.max(0, start - 40), start)) &&
          isExperience(text, start, end, years),
      ),
      ...matchYears(
        text,
        frenchYearsPattern,
        frenchNumberWords,
        isFrenchExperience,
      ),
    ];
    // "5+ years of experience - 3 openings" is already found above
    const reversed = matchYears(
      text,
      reversedPattern,
      numberWords,
      () => true,
    ).filter(
      ({ start, end }) =>
        !found.some((match) => match.start < end && start < match.end),
    );
    return [...found, ...reversed]
      .sort((a, b) => a.start - b.start)
      .map(({ isRange, ...match }) => ({
        ...match,
        level: getLevel(match.years),
      }));
  };

  // "$90,000 - $110,000", "$45.50/hour", "75K CAD/yr - 100K CAD/yr",
  // "90 000 $ à 110 000 $"
  // With spaces, "$45 416 (" can be the start of a phone number
  const thousands =
    "\\d{1,3}(?:(?:,\\d{3})+(?!\\d)|(?:[ \\u00a0\\u202f\\u2009]\\d{3})+(?![\\d(]))";
  const amount = `(?:${thousands}|\\d+)(?:\\.\\d+|,\\d{1,2}(?!\\d))?(?:\\s?k\\b)?`;
  const code = "(?:CAD|USD)";
  const notInNumber = "(?<![\\d.,$])";
  // Not the $ of the next amount: "90,000 $110,000"
  const trailingDollar = "\\s?\\$(?!\\s?\\d)";
  const money =
    `(?:(?<![a-z])(?:${code}|CA|US|C)\\s?)?\\$\\s?${amount}(?:\\s?${code}\\b)?` +
    `|\\b${code}\\s?${amount}|${notInNumber}\\b${amount}\\s?${code}\\b` +
    `|${notInNumber}\\b${amount}${trailingDollar}(?:\\s?${code}\\b)?`;
  const payUnit =
    "(?:\\s*(?:\\/|per\\s|par\\s|an?\\s)\\s*(?:yr|year|annum|hr|hour|h|month|mo|week|wk|day|an|année|heure|mois|semaine|sem|jour)\\b|\\s*(?:de\\s)?l['’]heure\\b)";
  // Kept apart from payUnit: "$50 monthly phone allowance" is no salary
  const payAdverb =
    "(?:\\s*\\/?\\s*(?:hourly|daily|weekly|monthly|annually|yearly|annuellement)\\b)";
  const to = `\\s*(?:${dash}|to\\b|à)\\s*`;
  const and = "\\s*(?<=\\b(?:between|entre)\\s[^\\n]{1,20})(?:and|et)\\s+";
  const salaryPattern = new RegExp(
    // The currency can be on the upper amount only: "90,000 - 110,000 CAD"
    `(?<low>${notInNumber}\\b(?<lowAmount>${amount})(?:${to}|${and})(?=${amount}(?:\\s?${code}\\b|${trailingDollar})))?` +
      `(?<first>${money})(?<unit>${payUnit})?` +
      `(?<range>(?:\\s*(?:${dash}|to|and|à|et)\\s*(?:${money})|${to}(?:${thousands}|\\d{4,}|\\d+\\s?k\\b|\\d{2,3}(?:\\.\\d+)?(?=${payUnit}|${payAdverb})))(?:\\s?${code}\\b)?${payUnit}?)?` +
      `(?<adverb>${payAdverb})?`,
    "gi",
  );
  const payContext =
    /salary|salaries|compensation|\bpay\b|\bpaid\b|\bbase\b|wage|hourly|annual|per year|\bOTE\b|earn|remuneration|\brate\b|\brange\b|salaire|rémunération|taux\s+horaire/i;
  // "$5 billion in assets", "$2M budget"
  const notPay = /^\s?(?:\+\s?)?(?:billion|million|milliard|bn|mm|m|b)s?\b/i;
  // Only wording right next to the amount counts: hiding a real salary is
  // worse than an extra chip
  const perk =
    "(?:reimbursement|stipend|allowance|referral(?:\\s+(?:bonus|program))?|tuition|spending\\s+account|matching)";
  const notPayBefore = new RegExp(
    "(?<!\\b(?:salary|base|compensation|pay)\\s)" +
      `\\b(?:raised|spen[dt]s?|saved?|(?:budgets?|quotas?|revenues?|sales|deals|assets|funding|portfolio)\\s+(?:of|from|between|:)|worth|${perk}\\s*(?:of|is|:|-|–)?)` +
      "\\s*(?:(?:up\\s+to|over|about|around|more\\s+than|approximately)\\s+)?$",
    "i",
  );
  const notPayAfter = new RegExp(
    "^\\+?\\s*(?:(?:in\\s+(?:[\\w-]+\\s+){0,2}(?:funding|revenue|sales|financing)|ARR|MRR|quota)\\b" +
      `|(?:(?!and\\b|plus\\b|with\\b|to\\b|or\\b)[\\w-]+\\s+){0,2}(?:${perk}|gym)\\b)`,
    "i",
  );
  const payWord = /\b(?:salary|base|compensation|wages?|pay)\b/i;
  const isOtherMoney = (text, start, end) => {
    const { before, after } = getSentence(text, start, end);
    return (
      notPayBefore.test(before) ||
      (notPayAfter.test(after) && !payWord.test(before.slice(-40)))
    );
  };
  const toNumber = (moneyText) => {
    const digits = moneyText.match(/\d(?:[\d.,\s]*\d)?/)[0].replace(/\s/g, "");
    // "90,000" and "25,50"
    const value = Number(
      digits.replace(/,(?=\d{3}(?!\d))/g, "").replace(",", "."),
    );
    return /k\s?\$?(?:\s?(?:CAD|USD))?$/i.test(moneyText.trim())
      ? value * 1000
      : value;
  };

  const findSalaries = (text) =>
    [...text.matchAll(salaryPattern)]
      .map((match) => {
        const { low, lowAmount, first, unit, range } = match.groups;
        const end = match.index + match[0].length;
        const value = toNumber(first);
        // "From 2024 to 100,000 USD" and "Level 3 - 90,000 CAD" are no ranges
        const lowValue = low ? toNumber(lowAmount) : 0;
        const isLow = [lowValue, lowValue * 1000].some(
          (from) => from <= value && from * 20 >= value,
        );
        const start = match.index + (low && !isLow ? low.length : 0);
        return { start, end, value, isStated: !!(unit || range) };
      })
      .filter(({ start, end, value, isStated }) => {
        if (notPay.test(text.slice(end, end + 10))) return false;
        if (isOtherMoney(text, start, end)) return false;
        if (isStated) return true;
        if (value >= 20000 && value <= 1000000) return true;
        return (
          value >= 10 &&
          payContext.test(text.slice(Math.max(0, start - 80), end + 40))
        );
      })
      .map(({ start, end }) => ({
        start,
        end,
        text: text.slice(start, end).replace(/\s+/g, " ").trim(),
        level: "salary",
      }));

  // "501-1000 employees", "10,001+ employees"
  // The French "1 001-5 000 employés" is not checked on LinkedIn
  const sizePattern =
    /^\s*((?:\d{1,3}(?:[,\s]\d{3})+|\d+)(?:\s*[-–]\s*(?:\d{1,3}(?:[,\s]\d{3})+|\d+)|\+)?)\s+(employees?|employés?)\s*$/i;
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

  // "543,006 on LinkedIn", "543 006 sur LinkedIn"
  const parseOnLinkedIn = (text) => {
    const match = text.match(/^\s*(\d[\d,\s]*)\s+(?:on|sur)\s+LinkedIn\s*$/i);
    if (!match) return null;
    const count = Number(match[1].replace(/[,\s]/g, ""));
    if (count >= 999500)
      return `${(count / 1e6).toFixed(1).replace(/\.0$/, "")}M`;
    return count >= 1000 ? `${Math.round(count / 1000)}K` : `${count}`;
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

  // Deal-breakers other than years: French, citizenship, security clearance
  // and a driver's licence. The chip says what it is; the highlight and the
  // jump go to the first place that asks for it.
  const preferredCue =
    /\b(?:assets?|preferred|preferably|preference|priority|a\s+(?:strong\s+|big\s+|definite\s+)?plus|nice\s+to\s+have|bonus|desir(?:ed|able)|advantage(?:ous)?|beneficial|ideally|helpful|atouts?|un\s+plus|souhaitée?s?|souhaitable|idéalement)(?!\p{L})/giu;
  const requiredCue =
    /\b(?:must|required?|requires|requirement|mandatory|essential|necessary|needed|need|only|requise?s?|exigée?s?|obligatoire|essentielle?|doit|devez)(?!\p{L})/giu;
  const negated =
    /\b(?:not|n['’]est\s+pas|non|isn['’]t)\s+(?:\p{L}+\s+){0,2}(?:required|necessary|mandatory|needed|essential|requirement|requise?|nécessaire|obligatoire|exigée?)(?!\p{L})|\bno\s+(?:\p{L}+\s+){0,3}(?:required|needed|necessary)\b/iu;
  const preferredHeading =
    /^\W*(?:nice[- ]to[- ]haves?|assets?|bonus(?:\s+points)?|preferred|desired|atouts?)\b/i;
  // The nearest line above that ends in a colon or reads like a heading
  const isUnderPreferred = (text, start) => {
    const lines = text.slice(Math.max(0, start - 800), start).split("\n");
    const heading = lines.findLast(
      (line, index) =>
        index < lines.length - 1 &&
        line.trim().length < 60 &&
        (/:\s*$/.test(line) ||
          /^\W*(?:requirements?|(?:\w+\s+)?qualifications|must[- ]haves?|responsibilities|nice[- ]to[- ]haves?|assets?|preferred\s+\w+|atouts?|exigences)\W*$/i.test(
            line,
          )),
    );
    return !!heading && preferredHeading.test(heading);
  };
  // The cue nearest to the match decides, and one after it goes first:
  // "English is required and French is an asset"
  const getRequirementLevel = (text, start, { before, after }) => {
    const cues = (part) =>
      [
        ...[...part.matchAll(preferredCue)].map((match) => [match, "preferred"]),
        ...[...part.matchAll(requiredCue)].map((match) => [match, "required"]),
      ].sort(([a], [b]) => a.index - b.index);
    const level = cues(after)[0]?.[1] ?? cues(before).at(-1)?.[1];
    if (level) return level;
    return isUnderPreferred(text, start) ? "preferred" : "required";
  };

  const languageCue =
    /(?<!\p{L})(?:fluen\w*|proficien\w*|command|mastery|knowledge|speak\w*|spoken|written|verbal|oral|skills?|communicat\w*|converse|conversational|ability|bilingual\w*|maîtris\w*|connaissance|parlée?|écrite?|bilingu\w*|languages?|langues?)(?!\p{L})/iu;
  const notALanguageSkill =
    /^\s*(?:version|posting|translation|lessons?|courses?|classes|training|compan(?:y|ies)|multinational|cuisine|national|bakery|restaurant|teacher)/i;
  const publishedInFrench =
    /\b(?:posting|version|description|documents?|website|services?)\b[^.]*\b(?:available|offered|provided|written|published)\b|\b(?:offer|provide)\w*\s+(?:\w+\s+){0,2}(?:services?|lessons|courses|classes|training)\b/i;
  const notABilingualPerson =
    /^\s*(?:team|compan(?:y|ies)|clients?|clientele|customers?|environment|communit|workplace|services?|content|documents?|website|education|schools?|version|posting|support)/i;
  const onlyLanguages =
    /^\W*(?:(?:languages?|langues?)\W*)?(?:(?:English|anglais)\W+(?:(?:and|et)\W+)?)?$/i;
  const isLanguage = (match, { before, after }) => {
    const sentence = before + match + after;
    if (/^biling/i.test(match)) return !notABilingualPerson.test(after);
    if (notALanguageSkill.test(after) || publishedInFrench.test(sentence))
      return false;
    if (onlyLanguages.test(before) && /^\W*$/.test(after)) return true;
    return [languageCue, preferredCue, requiredCue].some(
      (cue) => sentence.search(cue) >= 0,
    );
  };

  const personCue =
    /(?<!\p{L})(?:must|required?|requires|requirement|eligib\w*|eligible|only|applicants?|candidates?|be\s+an?|open\s+to|limited\s+to|preference|priority|preferred|proof|need|être|doit|devez|requise?|exigée?)(?!\p{L})/iu;
  const equalOpportunity =
    /regardless|without\s+regard|discriminat|on\s+the\s+basis|equal\s+opportunit|protected|\brace\b|religion|national\s+origin|welcome|encouraged|sans\s+égard/i;
  // Open to anyone allowed to work: not a citizenship requirement
  const orWorkPermit =
    /\b(?:or|ou)\b[^.]{0,60}(?:work\s+(?:permit|visa|authori)|authori[sz]ed\s+to\s+work|(?:eligible|entitled)\s+to\s+work|permis\s+de\s+travail)/i;
  const isCitizenship = (match, { before, after }) => {
    const sentence = before + match + after;
    if (equalOpportunity.test(sentence) || orWorkPermit.test(sentence))
      return false;
    return personCue.test(sentence) || /^\W*$/.test(before);
  };

  const clearancePaperwork =
    /\b(?:process|manage|administer|coordinate)\w*\s+(?:\w+\s+){0,2}$/i;
  const isClearance = (match, { before, after }) =>
    !clearancePaperwork.test(before) &&
    !/^\s*(?:applications?|requests?|process|procedures?|program|files?)\b/i.test(
      after,
    );

  const licenceCue =
    /\b(?:must|required?|requires|mandatory|necessary|essential|requise?|exigée?|obligatoire|doit|devez)(?!\p{L})/iu;
  const isLicence = (match, { before, after }) =>
    !/\bID\b|identification|such\s+as/i.test(before) &&
    (licenceCue.test(before + after) ||
      /^\W*(?:(?:have|possess|hold)\s+)?(?:an?\s+)?valid\b[^,]*$|\b(?:détenir|posséder)\s+(?:un\s+)?$/i.test(before));

  const requirementKinds = [
    {
      pattern: /\b(?:French|français|bilingual(?:ism)?|bilingue|bilinguisme)(?!\p{L})/giu,
      isRequirement: isLanguage,
      getLabel: (sentence) =>
        /french|français/i.test(sentence) ? "French" : "Bilingual",
    },
    {
      pattern:
        /\b(?:(?:Canadian|U\.?S\.?|American)\s+citizen(?:s(?:hip)?)?|permanent\s+residen(?:ts?|ce|cy)|citoyen(?:ne)?s?\s+canadien(?:ne)?s?|citoyenneté\s+canadienne|résidente?s?\s+permanente?s?)(?!\p{L})/giu,
      isRequirement: isCitizenship,
      getLabel: (sentence) =>
        /permanent|green\s+card/i.test(sentence)
          ? "Citizenship or PR"
          : "Citizenship",
    },
    {
      pattern:
        /\b(?:(?:top\s+secret|secret|reliability|security|government)(?:[\s(/)-]+(?:level|status|security|SCI|II|2)){0,3}[\s)]+clearance|reliability\s+status|clearance(?:\s+at\s+the\s+(?:\w+\s+)?|\s*:\s*(?:top\s+)?)(?:secret|reliability)|TS\/SCI|(?:cote|habilitation)\s+de\s+(?:sécurité|fiabilité))(?!\p{L})/giu,
      isRequirement: isClearance,
      getLabel: () => "Security clearance",
    },
    {
      pattern:
        /\b(?:(?:driver['’]?s?['’]?|driving)\s+licen[cs]e|permis\s+de\s+conduire)(?!\p{L})/giu,
      isRequirement: isLicence,
      getLabel: () => "Driver's licence",
      requiredOnly: true,
    },
  ];
  const findRequirement = (
    text,
    { pattern, isRequirement, getLabel, requiredOnly },
  ) => {
    const found = [...text.matchAll(pattern)].flatMap((match) => {
      const start = match.index;
      const end = start + match[0].length;
      const sentence = getSentence(text, start, end);
      const whole = sentence.before + match[0] + sentence.after;
      if (negated.test(whole) || !isRequirement(match[0], sentence)) return [];
      const level = getRequirementLevel(text, start, sentence);
      if (requiredOnly && level !== "required") return [];
      const suffix = level === "preferred" ? " (preferred)" : "";
      return {
        start,
        end,
        text: getLabel(whole) + suffix,
        level,
        group: "requirements",
      };
    });
    return found.find(({ level }) => level === "required") ?? found[0];
  };
  const findRequirements = (text) =>
    requirementKinds
      .map((kind) => findRequirement(text, kind))
      .filter(Boolean)
      .sort((a, b) => a.start - b.start);

  return {
    findYears,
    findSalaries,
    findRequirements,
    parseSize,
    parseInsight,
    parseOnLinkedIn,
    parseHire,
  };
})();
