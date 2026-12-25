class ElementCollector {
  #scanRequest;
  #scanTimeout;

  constructor() {
    this.collection = new Set();
    this.onAdded = new EventDispatcher();
    this.onRemoved = new EventDispatcher();
    this.onEmpty = new EventDispatcher();
    this.onNotEmpty = new EventDispatcher();
  }

  collect(selector) {
    if (this.started) return this.collection;
    this.started = true;

    const add = (element) => {
      if (this.collection.has(element)) return;
      this.collection.add(element);
      this.onAdded.dispatchEvent(element);
      if (this.collection.size === 1) this.onNotEmpty.dispatchEvent();
    };

    const remove = (element) => {
      if (!this.collection.has(element)) return;
      this.collection.delete(element);
      this.onRemoved.dispatchEvent(element);
      if (this.collection.size === 0) this.onEmpty.dispatchEvent();
    };

    // The whole page, not only the changed nodes: the selector depends on
    // siblings and ancestors, so an element can start to match when its
    // neighbour arrives, and a removed one no longer matches at all
    const scan = () => {
      this.#cancelScan();
      for (const element of this.collection)
        if (!element.isConnected) remove(element);
      document.querySelectorAll(selector).forEach(add);
    };

    const isElement = (node) => node.nodeType === Node.ELEMENT_NODE;
    const ownUi = ".hns-container, .hns-experience";
    const isOwnChange = ({ target, addedNodes, removedNodes }) =>
      (isElement(target) && target.closest(ownUi)) ||
      [...addedNodes, ...removedNodes].every(
        (node) => isElement(node) && node.matches(ownUi),
      );
    // Every listing has a link or picture, and LazyColumn ones start to match
    // when the hr after them arrives
    const listingPart = "a, img, figure, li, hr";
    const canAddListing = ({ addedNodes }) =>
      [...addedNodes].some(
        (node) =>
          isElement(node) &&
          (node.matches(listingPart) || node.querySelector(listingPart)),
      );

    this.observer = new MutationObserver((mutationRecords) => {
      if (this.#scanRequest) return;
      const changes = mutationRecords.filter((record) => !isOwnChange(record));
      if (!changes.length) return;
      // Before the next paint, so a blocked job does not flash
      if (changes.some(canAddListing))
        this.#scanRequest = requestAnimationFrame(scan);
      // A scan of a long list is slow, so other changes wait and share one
      else this.#scanTimeout ??= setTimeout(scan, 200);
    });
    this.observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
    });

    scan();
  }

  #cancelScan() {
    if (this.#scanRequest) cancelAnimationFrame(this.#scanRequest);
    clearTimeout(this.#scanTimeout);
    this.#scanRequest = this.#scanTimeout = undefined;
  }

  // Stop watching and release every element; collect() can start again
  stop() {
    if (!this.started) return;
    this.started = false;
    this.observer.disconnect();
    this.#cancelScan();
    const elements = [...this.collection];
    this.collection.clear();
    elements.forEach((element) => this.onRemoved.dispatchEvent(element));
    if (elements.length) this.onEmpty.dispatchEvent();
  }
}
