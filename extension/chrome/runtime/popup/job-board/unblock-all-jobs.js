import { clearBlocked, undoClear } from "../../modules/storage.js";
import { announce } from "../announce.js";
import { countBlocked, countUndoable } from "./blocked-values.js";

const CONFIRM_DURATION = 5000;

class UnblockAllJobsManager {
  jobBoardLogo = document.querySelector(
    ".options-container-job-board .job-board-name",
  );
  unblockButton = document.querySelector("#unhide-all-jobs");
  undoButton = document.querySelector("#undo-unhide-all-jobs");
  unblockButtonLabel = this.unblockButton.textContent;
  undoButtonLabel = this.undoButton.textContent;

  constructor(jobBoard) {
    this.jobBoard = jobBoard;
    this.unblockButton.addEventListener("click", (event) => {
      if (!this.confirmTimeoutId) this.askToConfirm();
      // The second half of a double click is not a confirmation
      else if (event.detail <= 1) this.unblock();
    });
    // Nor is holding Enter down
    this.unblockButton.addEventListener("keydown", (keyboardEvent) => {
      if (keyboardEvent.repeat) keyboardEvent.preventDefault();
    });
    this.unblockButton.addEventListener("blur", () => this.stopConfirming());
    this.undoButton.addEventListener("click", () => this.undoUnblock());
    this.jobBoardLogo.setAttribute("src", jobBoard.logo.src);
    this.jobBoardLogo.setAttribute("alt", jobBoard.logo.alt);
    this.jobBoardLogo.style.setProperty("background", jobBoard.logo.brandColor);
    this.updateButtons();

    chrome.storage.local.onChanged.addListener((changes) => {
      const syncIdIsTheOnlyChange =
        Object.hasOwn(changes, "syncId") && Object.keys(changes).length === 1;
      if (syncIdIsTheOnlyChange) return;
      this.updateButtons();
    });
  }

  async updateButtons() {
    const storage = await chrome.storage.local.get();
    const count = countBlocked(this.jobBoard.id, storage);
    if (count !== this.count) this.stopConfirming();
    this.count = count;
    this.unblockButton.disabled = !count;
    // Can be more than was unhidden last: it includes earlier times
    const undoable = countUndoable(this.jobBoard.id, storage);
    this.undoButton.disabled = !undoable;
    this.undoButton.textContent = undoable
      ? `${this.undoButtonLabel.trim()} (${undoable})`
      : this.undoButtonLabel;

    // The button that was pressed is disabled now: move on to the other one
    if (this.focusNext && !this.focusNext.disabled) {
      this.focusNext.focus();
      this.focusNext = undefined;
    }
  }

  askToConfirm() {
    this.unblockButton.textContent = `Unhide all ${this.count}? Click again`;
    announce(`Press again to unhide all ${this.count}`);
    this.confirmTimeoutId = setTimeout(
      () => this.stopConfirming(),
      CONFIRM_DURATION,
    );
  }

  stopConfirming() {
    clearTimeout(this.confirmTimeoutId);
    this.confirmTimeoutId = undefined;
    this.unblockButton.textContent = this.unblockButtonLabel;
  }

  async unblock() {
    const { count } = this;
    this.stopConfirming();
    this.unblockButton.disabled = true;
    this.focusNext = this.undoButton;
    try {
      await clearBlocked(this.jobBoard.id);
      announce(`Unhid all ${count}. You can undo this.`);
    } finally {
      this.updateButtons();
    }
  }

  async undoUnblock() {
    this.undoButton.disabled = true;
    this.focusNext = this.unblockButton;
    try {
      await undoClear(this.jobBoard.id);
      announce("Blocked list restored");
    } finally {
      this.updateButtons();
    }
  }
}

export { UnblockAllJobsManager };
