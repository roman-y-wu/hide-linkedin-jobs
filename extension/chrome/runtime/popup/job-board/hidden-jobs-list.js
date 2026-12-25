import { prefersReducedMotion } from "../../modules/animation.js";
import { keywordPattern } from "../../modules/keyword-pattern.js";
import { announce } from "../announce.js";
import { blockValue, matchesFilter, unblockValue } from "./blocked-values.js";

class HiddenJobsListManager {
  jobAttributeValuesContainer = document.querySelector(".hidden-jobs-list");
  jobAttributeValueSelector = ".hidden-job-button";
  nothingHiddenElement = document.querySelector(".nothing-hidden-message");
  addKeywordInput = document.querySelector("input[name='add-keyword']");
  keywordHint = document.querySelector("#keyword-hint");
  keywordHintText = this.keywordHint.textContent;
  filterContainer = document.querySelector(".filter-container");
  filterInput = document.querySelector("input[name='filter-blocked']");
  countElement = document.querySelector(".list-count");

  constructor(jobBoard) {
    this.jobBoard = jobBoard;
    this.jobAttributes = jobBoard.attributes.map((attribute) => attribute.id);
    this.jobAttributeIdToName = Object.fromEntries(
      jobBoard.attributes.map((attribute) => [attribute.id, attribute.name]),
    );

    chrome.storage.local.onChanged.addListener((changes) => {
      const changesIncludesBlockedValues = Object.keys(changes).some(
        (key) => key.includes("blocked") && !key.endsWith(".backup"),
      );

      if (changesIncludesBlockedValues) this.updateJobsPopupList();
    });

    this.addKeywordInput.addEventListener("keydown", (keyboardEvent) => {
      if (keyboardEvent.key === "Enter" && !keyboardEvent.repeat)
        this.addKeyword();
    });
    this.addKeywordInput.addEventListener("input", () =>
      this.showKeywordError(""),
    );
    this.filterInput.addEventListener("input", () => {
      this.updateListState();
      announce(this.countElement.textContent);
    });

    // Not initialStorage: the list can be opened long after the popup
    this.updateJobsPopupList();
  }

  async addKeyword() {
    const keyword = this.addKeywordInput.value.trim();
    if (!keyword) return;

    const error = keywordPattern.validate(keyword);
    this.showKeywordError(error);
    if (error) return;

    this.addKeywordInput.value = "";
    this.filterInput.value = "";
    this.updateListState();

    this.scrollIntoView = {
      jobAttribute: "keyword",
      jobAttributeValue: keyword,
    };
    if (await blockValue(this.jobBoard.id, "keyword", keyword)) {
      announce(`Blocked ${keyword}`);
      return;
    }
    this.scrollIntoView = {};
    announce(`${keyword} is already blocked`);
    const alreadyAddedElement = this.findElement("keyword", keyword);
    alreadyAddedElement?.scrollIntoView({ block: "center" });
    alreadyAddedElement?.animate(
      ...this.getPopupListChangeAnimation("attention"),
    );
  }

  showKeywordError(error) {
    this.keywordHint.textContent = error || this.keywordHintText;
    this.keywordHint.toggleAttribute("data-error", Boolean(error));
    this.addKeywordInput.setAttribute("aria-invalid", Boolean(error));
    if (error) announce(error);
  }

  findElement(jobAttribute, jobAttributeValue) {
    return this.getJobAttributeValueElementsInPopupList().find(
      (element) =>
        element.getAttribute("data-job-attribute") === jobAttribute &&
        element.getAttribute("data-job-attribute-value") === jobAttributeValue,
    );
  }

  updateListState() {
    const elements = this.getJobAttributeValueElementsInPopupList();
    const filter = this.filterInput.value;
    let shown = 0;
    for (const element of elements) {
      const matches = matchesFilter(
        element.getAttribute("data-job-attribute-value"),
        filter,
      );
      element.classList.toggle("filtered-out", !matches);
      if (matches) shown++;
    }

    this.countElement.textContent = filter.trim()
      ? `${shown} of ${elements.length}`
      : elements.length || "";
    // Stays while it has text, or an active filter could not be removed
    this.filterContainer.hidden = !elements.length && !filter;
    this.nothingHiddenElement.textContent = elements.length
      ? "No match"
      : "Nothing blocked yet";
    this.nothingHiddenElement.toggleAttribute("data-list-is-empty", !shown);
  }

  getJobAttributeValuesFromStorage(jobAttribute, storage) {
    return Object.entries(storage)
      .filter(
        ([key]) =>
          key.includes(this.jobBoard.id) &&
          key.includes(jobAttribute) &&
          key.includes("blocked") &&
          !key.endsWith(".backup"),
      )
      .flatMap(([, value]) => value);
  }

  getJobAttributeValueElementsInPopupList() {
    return Array.from(
      document.querySelectorAll(
        `${this.jobAttributeValueSelector}:not(.removing)`,
      ),
    );
  }

  getElementJobAttributeValue(jobAttribute, elements) {
    return elements
      .filter(
        (element) =>
          element.getAttribute("data-job-attribute") === jobAttribute,
      )
      .map((element) => element.getAttribute("data-job-attribute-value"));
  }

  updatePopupListToReflectStorageForJobAttribute(
    jobAttribute,
    storageValues,
    popupListValues,
  ) {
    storageValues.forEach((storageValue) => {
      const valueIsInStorageButNotPopupList =
        !popupListValues.includes(storageValue);
      if (valueIsInStorageButNotPopupList)
        this.addJobAttributeValueToList(storageValue, jobAttribute);
    });

    popupListValues.forEach((popupListValue) => {
      const valueIsInPopupListButNotStorage =
        !storageValues.includes(popupListValue);
      if (valueIsInPopupListButNotStorage)
        this.removeJobAttributeValueFromList(popupListValue, jobAttribute);
    });
  }

  updateJobsPopupListForJobAttribute(
    jobAttribute,
    allJobAttributeValuesFromStorage,
    jobAttributeValueElementsFromPopupList,
  ) {
    const jobAttributeValuesFromStorage = this.getJobAttributeValuesFromStorage(
      jobAttribute,
      allJobAttributeValuesFromStorage,
    );

    const jobAttributeValuesFromPopupList = this.getElementJobAttributeValue(
      jobAttribute,
      jobAttributeValueElementsFromPopupList,
    );

    this.updatePopupListToReflectStorageForJobAttribute(
      jobAttribute,
      jobAttributeValuesFromStorage,
      jobAttributeValuesFromPopupList,
    );
  }

  async updateJobsPopupList(storage) {
    const jobAttributeValuesFromStorage =
      await this.getBlockedValuesFromStorage(storage);

    const jobAttributeValueElementsFromPopupList =
      this.getJobAttributeValueElementsInPopupList();

    this.jobAttributes.forEach((jobAttribute) =>
      this.updateJobsPopupListForJobAttribute(
        jobAttribute,
        jobAttributeValuesFromStorage,
        jobAttributeValueElementsFromPopupList,
      ),
    );
    this.updateListState();
  }

  async getBlockedValuesFromStorage(storage) {
    return Object.fromEntries(
      Object.entries(storage || (await chrome.storage.local.get())).filter(
        ([key]) =>
          key.includes(this.jobBoard.id) &&
          key.includes("blocked") &&
          !key.endsWith(".backup"),
      ),
    );
  }

  createElementForJobAttributeValue(jobAttribute, jobAttributeValue) {
    const button = document.createElement("button");
    button.classList.add("hidden-job-button");
    button.setAttribute("data-job-attribute", jobAttribute);
    button.setAttribute("data-job-attribute-value", jobAttributeValue);
    button.setAttribute(
      "aria-label",
      `Unblock: ${this.jobAttributeIdToName[jobAttribute]}: ${jobAttributeValue}`,
    );

    const jobAttributeValueElement = document.createElement("div");
    jobAttributeValueElement.classList.add("hidden-job-name");
    jobAttributeValueElement.textContent = jobAttributeValue;

    const removeIconSvg = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "svg",
    );
    removeIconSvg.ondragstart = (dragEvent) => dragEvent.preventDefault();
    const removeIconUse = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "use",
    );
    removeIconUse.setAttribute("href", "#remove-icon");
    removeIconSvg.insertAdjacentElement("beforeend", removeIconUse);

    [jobAttributeValueElement, removeIconSvg].forEach((element) =>
      button.insertAdjacentElement("beforeend", element),
    );

    return button;
  }

  getPopupListChangeAnimation(change) {
    const expanded = {
      height: "auto",
      marginBottom: "0",
      marginTop: "0",
      opacity: "1",
      paddingBottom: "0.5rem",
      paddingTop: "0.5rem",
    };

    const collapsed = {
      height: "0",
      marginBottom: "0",
      marginTop: "0",
      opacity: "0",
      paddingBottom: "0",
      paddingTop: "0",
    };

    const reducedMotion = prefersReducedMotion();
    const options = {
      duration: reducedMotion ? 0 : 200,
      easing: "ease-out",
      fill: "forwards",
    };

    if (change === "add") {
      return [[collapsed, expanded], options];
    } else if (change === "remove") {
      return [[expanded, collapsed], options];
    } else if (change === "attention" && reducedMotion) {
      const highlighted = { backgroundColor: "var(--surface-hover)" };
      return [[highlighted, highlighted], { duration: 1500 }];
    } else if (change === "attention") {
      return [
        [
          { transform: "rotate(0deg)" },
          { transform: "rotate(10.00deg)" },
          { transform: "rotate(0deg)" },
          { transform: "rotate(-7.94deg)" },
          { transform: "rotate(0deg)" },
          { transform: "rotate(6.31deg)" },
          { transform: "rotate(0deg)" },
          { transform: "rotate(-5.01deg)" },
          { transform: "rotate(0deg)" },
          { transform: "rotate(3.98deg)" },
          { transform: "rotate(0deg)" },
        ],
        {
          duration: 400,
          easing: "cubic-bezier(0.5, 0.0, 0.5, 1.0)",
          iterations: 1,
        },
      ];
    }
  }

  async addJobAttributeValueToList(jobAttributeValue, jobAttribute) {
    const listElements = this.getJobAttributeValueElementsInPopupList();

    const alreadyInList = listElements.some(
      (listElement) =>
        listElement.getAttribute("data-job-attribute") === jobAttribute &&
        listElement.getAttribute("data-job-attribute-value") ===
          jobAttributeValue,
    );
    if (alreadyInList) return;

    const jobAttributeValueElement = this.createElementForJobAttributeValue(
      jobAttribute,
      jobAttributeValue,
    );

    jobAttributeValueElement.addEventListener("click", async () => {
      await unblockValue(this.jobBoard.id, jobAttribute, jobAttributeValue);
      announce(`Unblocked ${jobAttributeValue}`);
    });

    const listElementsValues = listElements.map((listElement) =>
      listElement.getAttribute("data-job-attribute-value"),
    );
    const insertPosition = listElementsValues.length
      ? [...listElementsValues, jobAttributeValue]
          .sort((a, b) => a.localeCompare(b))
          .indexOf(jobAttributeValue)
      : 0;

    const isOnly = listElementsValues.length === 0;
    const isFirst = insertPosition === 0;
    const isLast = insertPosition === listElements.length;

    const insertionReferenceElement =
      isOnly || isFirst || isLast
        ? this.jobAttributeValuesContainer
        : listElements[insertPosition];

    const insertionPoint =
      isOnly || isFirst ? "afterbegin" : isLast ? "beforeend" : "beforebegin";

    insertionReferenceElement.insertAdjacentElement(
      insertionPoint,
      jobAttributeValueElement,
    );

    let scrolledIntoView;
    if (
      this.scrollIntoView &&
      this.scrollIntoView.jobAttribute === jobAttribute &&
      this.scrollIntoView.jobAttributeValue === jobAttributeValue
    ) {
      this.scrollIntoView = {};
      scrolledIntoView = true;
      jobAttributeValueElement.scrollIntoView({ block: "center" });
    }

    await jobAttributeValueElement.animate(
      ...this.getPopupListChangeAnimation("add"),
    ).finished;

    if (scrolledIntoView) {
      await jobAttributeValueElement.animate(
        ...this.getPopupListChangeAnimation("attention"),
      ).finished;
    }
  }

  async removeJobAttributeValueFromList(jobAttributeValue, jobAttribute) {
    const jobAttributeValueElementToRemove = this.findElement(
      jobAttribute,
      jobAttributeValue,
    );

    if (!jobAttributeValueElementToRemove) return;

    if (jobAttributeValueElementToRemove === document.activeElement)
      this.focusNeighbour(jobAttributeValueElementToRemove);
    jobAttributeValueElementToRemove.classList.add("removing");
    await jobAttributeValueElementToRemove.animate(
      ...this.getPopupListChangeAnimation("remove"),
    ).finished;

    jobAttributeValueElementToRemove.remove();
  }

  // Otherwise the keyboard focus would go back to the top of the popup
  focusNeighbour(element) {
    const elements = this.getJobAttributeValueElementsInPopupList().filter(
      (listElement) => !listElement.classList.contains("filtered-out"),
    );
    const index = elements.indexOf(element);
    const neighbour =
      elements[index + 1] ?? elements[index - 1] ?? this.addKeywordInput;
    neighbour.focus();
  }
}

export { HiddenJobsListManager };
