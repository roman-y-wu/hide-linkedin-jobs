// Tells screen reader users about changes that are otherwise only visible
const region = document.querySelector("#announcements");

let timeoutId;
const announce = (message) => {
  // Emptied first, so the same message twice in a row is read twice
  region.textContent = "";
  clearTimeout(timeoutId);
  timeoutId = setTimeout(() => (region.textContent = message), 50);
};

export { announce };
