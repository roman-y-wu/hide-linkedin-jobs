const getAttributeValueGetter = (() => {
  const processorFor = {
    match(text, { pattern, flags }) {
      const match = text.match(new RegExp(pattern, flags));
      return match ? match[0] : "";
    },

    replace(text, { pattern, flags, replacement }) {
      return text.replace(new RegExp(pattern, flags), replacement);
    },

    subtract(text, { selector }, element) {
      const textToSubtract = element.querySelector(selector)?.innerText.trim();
      if (!textToSubtract) return text;
      // The last one: it comes after the listing's own text
      const start = text.lastIndexOf(textToSubtract);
      if (start === -1) return text;
      return text.slice(0, start) + text.slice(start + textToSubtract.length);
    },

    addText(text, { textToAdd }, element) {
      return text + textToAdd;
    },
  };

  return (attribute) => (jobListing) => {
    const valueComponents = [];
    for (const valueComposition of attribute.valueComposition) {
      const element = valueComposition.selector
        ? jobListing.querySelector(valueComposition.selector)
        : jobListing;
      if (!element) return "";
      const valueComponent = valueComposition.processors.reduce(
        (value, processor) =>
          processorFor[processor.process](value, processor, element),
        element.innerText,
      );
      valueComponents.push(valueComponent);
    }
    return valueComponents.join("");
  };
})();

// Fork: the job title, or "" when the layout has no known title. Only the first
// line, because LinkedIn repeats the title for screen readers.
const getJobTitle = (jobBoard, jobListing) => {
  if (!jobBoard.titleSelector) return "";
  const text = jobListing.querySelector(jobBoard.titleSelector)?.innerText;
  return (text ?? "").trim().split(/\s*\n/)[0].replace(/\s+/g, " ");
};
