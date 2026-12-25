const messaging = (() => {
  const listeners = new Map();

  const addMessageListener = (message, listener) => {
    if (listeners.has(message)) {
      listeners.get(message).add(listener);
    } else {
      listeners.set(message, new Set([listener]));
    }
  };

  const routeMessage = (message, sender, sendResponse) => {
    const responses = listeners.get(message.request);
    // Not started yet (a LinkedIn page that is not a listing page):
    // close the channel instead of leaving the sender waiting
    if (!responses) return false;
    // true keeps the channel open, for a listener that replies later
    return [...responses]
      .map((response) => response({ message, sender, sendResponse }))
      .includes(true);
  };

  chrome.runtime.onMessage.addListener(routeMessage);

  return { addMessageListener };
})();
