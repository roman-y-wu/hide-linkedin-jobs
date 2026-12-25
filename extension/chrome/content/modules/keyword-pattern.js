// Fork: what a blocked keyword means. Plain text is matched as whole words,
// ignoring case; /pattern/flags is a regex; "title:" before either one looks
// only at the job title.
//   matches(keyword, { text, title }) => boolean, never throws
//   validate(keyword) => "" or a message saying why it should not be blocked
// Content scripts cannot import modules: keep the code the same as in
// runtime/modules/keyword-pattern.js (test/keyword-pattern.test.js checks it).
const keywordPattern = (() => {
  const titlePrefix = /^title:\s*/i;
  const regexForm = /^\/(?<source>.+)\/(?<flags>[a-z]*)$/is;
  const regexSyntax = /[\\^$.*+?()[\]{}|]/;
  const wordCharacter = "[\\p{L}\\p{M}\\p{N}_]";

  // For plain text: "é" is one character or two, and a page can use
  // non-breaking or repeated spaces. Line breaks stay: they separate the
  // card's title from its company.
  const normalize = (text) =>
    text.normalize("NFC").replace(/[^\S\r\n]+/g, " ");

  // { titleOnly, patterns, literal, error }: a keyword matches when one of
  // its patterns or its literal text does
  const parse = (keyword) => {
    const titleOnly = titlePrefix.test(keyword);
    const text = keyword.replace(titlePrefix, "").trim();
    if (!text)
      return { titleOnly, patterns: [], error: "Type a word to look for" };

    const regex = regexForm.exec(text);
    if (regex) {
      try {
        const flags = [...new Set(regex.groups.flags)].join("");
        const pattern = new RegExp(regex.groups.source, flags);
        return { titleOnly, patterns: [pattern], error: "" };
      } catch (error) {
        // "Invalid regular expression: /(/: Unterminated group"
        const reason = error.message.split(": ").pop();
        return {
          titleOnly,
          patterns: [],
          error: `This pattern does not work: ${reason}`,
        };
      }
    }

    const patterns = [];
    // Keywords were always regex source between \b's, so one like "part.time"
    // keeps matching "part-time". "C++" does not compile and is only literal.
    if (regexSyntax.test(text)) {
      try {
        patterns.push(new RegExp(`\\b${text}\\b`, "i"));
      } catch {}
    }
    // Not \b, which needs an ASCII letter or digit at both ends of the keyword
    const escaped = normalize(text).replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");
    const literal = new RegExp(
      `(?<!${wordCharacter})${escaped}(?!${wordCharacter})`,
      "iu",
    );
    return { titleOnly, patterns, literal, error: "" };
  };

  // One card is tested against every keyword, so remember its text
  let lastSubject;
  let lastNormalized;
  const normalizeSubject = (subject) => {
    if (subject !== lastSubject) {
      lastSubject = subject;
      lastNormalized = normalize(subject);
    }
    return lastNormalized;
  };

  // Every listing is tested against every keyword: compile each one once
  const parsed = new Map();
  const getParsed = (keyword) => {
    if (!parsed.has(keyword)) parsed.set(keyword, parse(keyword));
    return parsed.get(keyword);
  };

  const matches = (keyword, { text = "", title = "" }) => {
    const { titleOnly, patterns, literal } = getParsed(keyword);
    const subject = titleOnly ? title : text;
    if (!subject) return false;
    if (literal?.test(normalizeSubject(subject))) return true;
    return patterns.some((pattern) => {
      // The g and y flags would continue from the previous match
      pattern.lastIndex = 0;
      return pattern.test(subject);
    });
  };

  // "(\w+ ?)+": each part of the text can be split in many ways, and a card
  // that does not match would try them all. Only a rough check of the source.
  const repeat = /[*+]|\{\d+,\}/;
  const isSlow = ({ source }) => {
    let rest = source.replace(/\\./g, "x").replace(/\[[^\]]*\]/g, "x");
    const innerGroup = /\((?:\?(?:[:=!]|<[=!]|<\w+>))?([^()]*)\)([*+]|\{\d+,\})?/;
    for (let group; (group = innerGroup.exec(rest)); ) {
      const hasRepeat = repeat.test(group[1]);
      if (hasRepeat && group[2]) return true;
      rest = rest.replace(group[0], () => (hasRepeat || group[2] ? "x+" : "x"));
    }
    return false;
  };
  // "Sales |" and "C*" also match nothing at all, so they match in any text.
  // "Everything without this word" can be meant: (?!...) is left alone.
  const unrelatedTexts = ["Nurse", "Qbk 47", "Jazz ".repeat(60)];
  const isMatchAll = (pattern) =>
    !/\(\?<?!/.test(pattern.source) &&
    unrelatedTexts.every((text) => text.search(pattern) !== -1);

  const validate = (keyword) => {
    const { patterns, error } = parse(keyword);
    if (error) return error;
    if (patterns.some(isSlow))
      return "This pattern can freeze the page: it repeats a group that repeats";
    if (patterns.some(isMatchAll)) return "This would hide every job";
    return "";
  };

  return { matches, validate };
})();
