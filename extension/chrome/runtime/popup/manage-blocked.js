import { getJobBoardById } from "../modules/job-boards.js";
import { JobBoardPopup } from "./job-board/job-board.js";

// The blocked list only needs storage, so it opens from any tab. Without this,
// a keyword could not be removed while the page shows no job cards.
const root = document.documentElement;
const backButton = document.querySelector("#back-button");
let openedFrom;

document.querySelectorAll(".manage-blocked-button").forEach((button) =>
  button.addEventListener("click", () => {
    openedFrom = button;
    root.setAttribute("data-can-go-back", "");
    JobBoardPopup.start(getJobBoardById("linkedIn"));
    document.querySelector("input[name='add-keyword']").focus();
  }),
);

backButton.addEventListener("click", () => {
  root.removeAttribute("data-can-go-back");
  root.removeAttribute("data-job-board-id");
  openedFrom.focus();
});
