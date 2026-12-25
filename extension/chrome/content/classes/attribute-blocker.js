class AttributeBlocker {
  // Blocked and unblocked here, not in storage yet
  #changes = new Map();
  #isSaving = false;
  #blockedKeys;
  // The value each hns was made for. An hns lives as long as its job.
  #values = new WeakMap();

  // The same company can be written with other spaces or capitals. Stored values
  // stay as they are, only comparisons use this.
  static normalize(value) {
    return value.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();
  }

  constructor(jobBoard, attribute, storage, hnsMap) {
    this.jobBoard = jobBoard;
    this.attribute = attribute;
    this.hnsMap = hnsMap;
    this.onChanged = new EventDispatcher();
    this.getValue = getAttributeValueGetter(attribute);
    this.storageKey = attribute.storageKey;
    this.blockedValues = new Set(storage[this.storageKey]);
    this.valueIsBlocked = (() => {
      if (attribute.valueMatch === "exact") {
        return (value) => {
          this.#blockedKeys ??= new Set(
            [...this.blockedValues].map(AttributeBlocker.normalize),
          );
          return this.#blockedKeys.has(AttributeBlocker.normalize(value));
        };
      } else if (attribute.valueMatch === "pattern") {
        return (text, keyword, title) =>
          keywordPattern.matches(keyword, { text, title });
      }
    })();
  }

  handleStorageChanges(changes) {
    const stored = new Set(changes.newValue);
    this.#changes.forEach((action, value) =>
      action === "block" ? stored.add(value) : stored.delete(value),
    );
    this.#update({
      add: [...stored].filter((value) => !this.blockedValues.has(value)),
      remove: [...this.blockedValues].filter((value) => !stored.has(value)),
    });
  }

  // All values at once: a restored backup can add hundreds
  #update({ add = [], remove = [] }) {
    if (!add.length && !remove.length) return;
    add.forEach((value) => this.blockedValues.add(value));
    remove.forEach((value) => this.blockedValues.delete(value));
    this.#blockedKeys = undefined;
    this.updateHnss(add, remove);
    this.onChanged.dispatchEvent();
  }

  // blockedValues: which ones to look for, for an attribute with several values
  addToggles(hns, blockedValues = this.blockedValues) {
    const value = this.getValue(hns.jobListing);
    this.#values.set(hns, value);
    if (!value) return;

    if (this.attribute.removableValues) {
      const title = getJobTitle(this.jobBoard, hns.jobListing);
      for (const blockedValue of blockedValues) {
        hns.addToggle(
          this.attribute,
          blockedValue,
          this.valueIsBlocked(value, blockedValue, title),
          () => this.unblockValue(blockedValue),
        );
      }
    } else {
      hns.addToggle(this.attribute, value, this.valueIsBlocked(value), () =>
        this.toggleValue(value),
      );
    }
  }

  // Whether the toggles still fit what the listing shows now. Only for a listing
  // that is displayed: the text of others has no line breaks, so words run
  // together.
  isCurrent(hns) {
    const { jobListing } = hns;
    const value = this.getValue(jobListing);
    if (!this.attribute.removableValues) {
      // Without spaces: the value can be from when it was not displayed
      const toKey = (text) =>
        AttributeBlocker.normalize(text).replaceAll(" ", "");
      return !value || toKey(value) === toKey(this.#values.get(hns) ?? "");
    }
    if (!value) return true;
    const title = getJobTitle(this.jobBoard, jobListing);
    return [...this.blockedValues].every(
      (blockedValue) =>
        this.valueIsBlocked(value, blockedValue, title) ===
        Boolean(hns.getToggle(this.attribute.id, blockedValue)),
    );
  }

  toggleValue(value) {
    if (this.valueIsBlocked(value)) this.unblockValue(value);
    else this.blockValue(value);
  }

  blockValue(value) {
    if (this.blockedValues.has(value)) return;
    this.#update({ add: [value] });
    this.#changes.set(value, "block");
    this.updateLocalStorage();
  }

  unblockValue(value) {
    // For the user a company is every spelling of it
    const isSame =
      this.attribute.valueMatch === "exact"
        ? (blockedValue) =>
            AttributeBlocker.normalize(blockedValue) ===
            AttributeBlocker.normalize(value)
        : (blockedValue) => blockedValue === value;
    const values = [...this.blockedValues].filter(isSame);
    if (!values.length) return;
    this.#update({ remove: values });
    values.forEach((value) => this.#changes.set(value, "unblock"));
    this.updateLocalStorage();
  }

  updateHnss(added, removed) {
    const { id, removableValues } = this.attribute;
    if (removableValues) {
      for (const hns of this.hnsMap.values()) {
        for (const value of removed) {
          hns.getToggle(id, value)?.toggleOff();
          hns.removeToggle(id, value);
        }
        if (added.length) this.addToggles(hns, added);
      }
      return;
    }
    const changed = new Set(
      [...added, ...removed].map(AttributeBlocker.normalize),
    );
    for (const hns of this.hnsMap.values()) {
      const value = this.#values.get(hns);
      if (!value || !changed.has(AttributeBlocker.normalize(value))) continue;
      const toggle = hns.getToggle(id, value);
      // Another spelling of the value can still be blocked
      if (this.valueIsBlocked(value)) toggle?.toggleOn();
      else toggle?.toggleOff();
    }
  }

  // The service worker applies the changes to what is stored now. This tab's
  // list can miss a value that another tab or device has just blocked.
  async updateLocalStorage() {
    if (this.#isSaving) return;
    this.#isSaving = true;
    try {
      while (this.#changes.size) {
        const changes = new Map(this.#changes);
        const getValues = (wanted) =>
          [...changes].flatMap(([value, action]) =>
            action === wanted ? [value] : [],
          );
        const reply = await chrome.runtime.sendMessage({
          request: "change blocked",
          data: {
            key: this.storageKey,
            add: getValues("block"),
            remove: getValues("unblock"),
          },
        });
        if (!reply?.saved)
          throw new Error(`Could not save the change: ${reply?.error}`);
        changes.forEach((action, value) => {
          if (this.#changes.get(value) === action) this.#changes.delete(value);
        });
      }
    } finally {
      this.#isSaving = false;
    }
  }
}
