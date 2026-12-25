const hnsContainer = {
  name: "hns-container",

  html: `
    <div class="hns-container">
      <div class="hns-unblocked-job">
        <button class="hns-block-button" title="Block">
          <svg aria-hidden="true" viewBox="0 0 16 16">
            <circle cx="8" cy="8" r="6.2" />
            <path d="M3.7 12.3 12.3 3.7" />
          </svg>
        </button>
      </div>
      <div class="hns-blocked-job toggles"></div>
    </div>`,

  createComponent(element, jobBoardId, attributeBlockers) {
    element.setAttribute("data-hns-job-board-id", jobBoardId);
    element.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });

    const blockButton = element.querySelector(".hns-block-button");
    let blockButtonAssignedToggle;
    blockButton.addEventListener("click", (event) => {
      event.preventDefault();
      if (blockButtonAssignedToggle) {
        blockButtonAssignedToggle.click();
        blockButtonAssignedToggle.focus();
      } else {
        showBlockOptionsMenu();
      }
    });

    let menu;
    const showBlockOptionsMenu = () => {
      const cancelButton = document.createElement("button");
      cancelButton.textContent = "Cancel";
      cancelButton.classList.add("black-button");
      cancelButton.addEventListener("click", () => menu.close(true));

      const blockButtonToggles = element.querySelectorAll(
        "[data-hns-block-button-toggle]",
      );
      const blockAttributeButtons = [...blockButtonToggles].map(
        (blockButtonToggle) => {
          const blockAttributeButton = document.createElement("button");
          blockAttributeButton.textContent = `Block ${blockButtonToggle.getAttribute("data-hns-attribute-name")}`;
          blockAttributeButton.addEventListener("click", () => {
            menu.close();
            blockButtonToggle.click();
            blockButtonToggle.focus();
          });
          return blockAttributeButton;
        },
      );

      const keywordInput = document.createElement("input");
      keywordInput.type = "text";
      keywordInput.name = "hns-block-keyword";
      keywordInput.placeholder = "Block keyword";
      keywordInput.setAttribute("aria-label", keywordInput.placeholder);
      const keywordError = document.createElement("p");
      keywordError.id = "hns-keyword-error";
      keywordError.className = "hns-menu-error";
      keywordError.setAttribute("role", "alert");
      const showKeywordError = (message) => {
        keywordError.textContent = message;
        if (message) {
          keywordInput.setAttribute("aria-invalid", "true");
          keywordInput.setAttribute("aria-describedby", keywordError.id);
        } else {
          keywordInput.removeAttribute("aria-invalid");
          keywordInput.removeAttribute("aria-describedby");
        }
      };
      const keywordAttributeBlocker = attributeBlockers.find(
        (attributeBlocker) => attributeBlocker.attribute.id === "keyword",
      );
      keywordInput.addEventListener("input", () => showKeywordError(""));
      keywordInput.addEventListener("keydown", (event) => {
        // While composing, Enter only accepts an input method's suggestion
        if (event.key !== "Enter" || event.repeat || event.isComposing) return;
        event.preventDefault();
        const keyword = keywordInput.value.trim();
        if (!keyword) return;
        const error = keywordPattern.validate(keyword);
        if (error) {
          showKeywordError(error);
          return;
        }
        menu.close();
        keywordAttributeBlocker.blockValue(keyword);
        // No toggle when this job does not contain the keyword
        const toggle = getToggle(keywordAttributeBlocker.attribute.id, keyword);
        (toggle?.element ?? blockButton).focus();
      });

      const keywordField = document.createElement("div");
      keywordField.append(keywordInput, keywordError);
      menu = ui.createComponent(
        "hns-menu",
        [keywordField, ...blockAttributeButtons, cancelButton],
        "hns-menu",
        (returnFocus) => {
          menu = undefined;
          if (!blockButtonAssignedToggle)
            blockButton.setAttribute("aria-expanded", "false");
          // The button is not displayed while the menu is there
          if (returnFocus) blockButton.focus();
        },
      );
      menu.element.classList.add("hns-block-options");
      menu.element.setAttribute("aria-label", "Block options");

      blockButton.setAttribute("aria-expanded", "true");
      blockButton.insertAdjacentElement("afterend", menu.element);
      keywordInput.focus();
    };

    // attributeId: the blockButtonAttribute setting. It can be undefined, and
    // any value without a toggle on this card means "ask with the menu".
    // Call it once the card's toggles are added, and when the setting changes.
    const updateBlockButton = (attributeId) => {
      menu?.close();
      const getAttributeToggle = (id) =>
        element.querySelector(`[data-hns-attribute="${id}"]`);
      blockButtonAssignedToggle = getAttributeToggle(attributeId);
      if (blockButtonAssignedToggle) {
        blockButton.setAttribute(
          "aria-label",
          `Block: ${blockButtonAssignedToggle.getAttribute("data-hns-attribute-name")}: ${blockButtonAssignedToggle.getAttribute("data-hns-attribute-value")}`,
        );
        blockButton.removeAttribute("aria-haspopup");
        blockButton.removeAttribute("aria-controls");
        blockButton.removeAttribute("aria-expanded");
      } else {
        const job = getAttributeToggle("job")?.getAttribute(
          "data-hns-attribute-value",
        );
        blockButton.setAttribute(
          "aria-label",
          job ? `Block options for ${job}` : "Show block options",
        );
        blockButton.setAttribute("aria-haspopup", "dialog");
        blockButton.setAttribute("aria-controls", "hns-menu");
        blockButton.setAttribute("aria-expanded", "false");
      }
    };
    updateBlockButton();

    // The veil only stops the mouse. While it covers the card, inert takes the
    // card's own links and buttons away from the keyboard and screen readers.
    const inertElements = new Set();
    let linkTabIndex;
    const veilObserver = new MutationObserver(() => updateVeil());
    const clearVeil = () => {
      veilObserver.disconnect();
      inertElements.forEach((child) => child.removeAttribute("inert"));
      inertElements.clear();
      if (linkTabIndex === undefined) return;
      if (linkTabIndex === null) hns.jobListing.removeAttribute("tabindex");
      else hns.jobListing.setAttribute("tabindex", linkTabIndex);
      linkTabIndex = undefined;
    };
    // Runs by itself when a toggle changes or LinkedIn replaces the card's
    // children. Call it when data-hns-hide-symbols changes on <html>.
    const updateVeil = () => {
      const { jobListing } = hns;
      if (!jobListing) return;
      const veilShown =
        element.querySelector("[data-hns-blocked-attribute]") &&
        document.documentElement.getAttribute("data-hns-hide-symbols") !==
          "true";
      if (!veilShown) {
        clearVeil();
        return;
      }
      for (const child of jobListing.children) {
        if (child === element || child.hasAttribute("inert")) continue;
        child.setAttribute("inert", "");
        inertElements.add(child);
      }
      // Some cards are one big link, which must stay active for the toggles
      // inside it: only take the link itself out of the tab order
      if (jobListing.tagName === "A" && linkTabIndex === undefined) {
        linkTabIndex = jobListing.getAttribute("tabindex");
        jobListing.setAttribute("tabindex", "-1");
      }
      veilObserver.observe(jobListing, { childList: true });
    };

    const toggles = new Map();
    const togglesContainer = element.querySelector(".toggles");

    const getToggleId = (jobAttribute, jobAttributeValue) =>
      `${jobAttribute}__${jobAttributeValue}`;

    const getToggle = (jobAttribute, jobAttributeValue) =>
      toggles.get(getToggleId(jobAttribute, jobAttributeValue));

    const addToggle = (attribute, jobAttributeValue, toggledOn, onToggle) => {
      const toggleId = getToggleId(attribute.id, jobAttributeValue);
      if (toggles.has(toggleId) || (attribute.removableValues && !toggledOn))
        return;
      const originalOnToggle = onToggle;
      onToggle = (event) => {
        originalOnToggle();
        if (!element.querySelector("[data-hns-blocked-attribute]")) {
          event.preventDefault();
          blockButton.focus();
        }
      };

      const toggle = ui.createComponent(
        "hns-block-attribute-toggle",
        attribute.id,
        jobAttributeValue,
        attribute.name,
        attribute.removableValues,
        toggledOn,
        onToggle,
        attribute.blockButton,
      );

      for (const action of ["toggleOn", "toggleOff"]) {
        const setToggle = toggle[action];
        toggle[action] = () => {
          setToggle();
          updateVeil();
        };
      }

      togglesContainer.prepend(toggle.element);
      toggles.set(toggleId, toggle);
      updateVeil();
    };

    const removeToggle = (jobAttribute, jobAttributeValue) => {
      toggles.delete(getToggleId(jobAttribute, jobAttributeValue));
    };

    // Take everything off the card
    const remove = () => {
      menu?.close();
      clearVeil();
      element.remove();
    };

    // The listings code sets hns.jobListing before it adds toggles
    const hns = {
      element,
      addToggle,
      removeToggle,
      getToggle,
      updateBlockButton,
      updateVeil,
      remove,
    };
    return hns;
  },
};

ui.registerTemplate(
  hnsContainer.name,
  hnsContainer.html,
  hnsContainer.createComponent,
);
