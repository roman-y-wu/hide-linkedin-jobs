/**
 * Default blocked values that come pre-configured with the extension.
 * Users can unblock these if they want to see jobs from these companies/keywords.
 *
 * The list lives in data/blocked-values.json, which the dev sync server
 * (scripts/sync-server.js) keeps up to date with the values you block.
 */

const DEFAULTS_PATH = "data/blocked-values.json";

const getDefaultBlockedValues = async () => {
  try {
    const response = await fetch(chrome.runtime.getURL(DEFAULTS_PATH));
    // The file can be edited by hand: only take lists of blocked values
    return Object.fromEntries(
      Object.entries((await response.json()) ?? {}).filter(
        ([key, values]) =>
          key.endsWith(".blocked") &&
          Array.isArray(values) &&
          values.every((value) => typeof value === "string"),
      ),
    );
  } catch (error) {
    console.error("[Defaults] Could not load default blocked values:", error);
    return {};
  }
};

export { getDefaultBlockedValues };
