import "../../modules/ui/info-box.js";
import { createComponent } from "../../modules/ui/ui.js";
import { initialStorage } from "../initial-storage.js";

let warningElement;

// error: storage.js only stores it when sync storage is full
const updateStatus = (error) => {
  warningElement?.remove();
  warningElement = undefined;
  if (!error) return;
  warningElement = createComponent(
    "info-box",
    "warning",
    "Your blocked list is larger than Chrome can sync. It still works on this device, but changes no longer reach your other devices. You can back it up to a file.",
  );
  document
    .querySelector("#data-settings h2")
    .insertAdjacentElement("afterend", warningElement);
};

updateStatus(initialStorage.syncError);
chrome.storage.local.onChanged.addListener((changes) => {
  if (!changes.syncError) return;
  updateStatus(changes.syncError.newValue);
});
