import { isFirefox } from "../../modules/browser.js";
import { backup, restore } from "../../modules/backup.js";
import { animateButton } from "../../modules/animation.js";
import "./display-settings.js";
import "./sync-status.js";

const settingsContainers = document.querySelectorAll(".main-content > *");
const settingsToggle = document.querySelector("#settings-toggle");
settingsToggle.addEventListener("click", () => {
  settingsContainers.forEach((settingsContainer) =>
    settingsContainer.classList.toggle("invisible"),
  );
  settingsToggle.setAttribute(
    "aria-expanded",
    settingsToggle.getAttribute("aria-expanded") !== "true",
  );
});

const backupButton = document.querySelector("#backup-button");
backupButton.addEventListener("click", backup);

const restoreButton = document.querySelector("#restore-button");
const restoreResult = document.querySelector(".restore-result");
restoreButton.addEventListener("click", async () => {
  const restored = await restore(
    (error) => (restoreResult.textContent = error),
  );
  if (restored === null) return;
  if (restored) restoreResult.textContent = "Restored from file.";
  animateButton(restoreButton, restored ? "success" : "failure");
});

document.querySelectorAll("[data-hide-if-firefox]").forEach((element) => {
  if (isFirefox) element.style.display = "none";
});
document.querySelectorAll("[data-hide-if-not-firefox]").forEach((element) => {
  if (!isFirefox) element.style.display = "none";
});
