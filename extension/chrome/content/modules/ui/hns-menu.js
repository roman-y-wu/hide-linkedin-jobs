const hnsMenu = {
  name: "hns-menu",

  html: `
    <div class="hns-menu" role="dialog">
      <ul></ul>
    </div>`,

  // Closes the menu that is open, on any card
  closeOpenMenu: undefined,

  // close(returnFocus) also runs on Escape, on a press outside the menu and
  // when another menu opens. It removes the menu, then calls onClose.
  createComponent(element, items = [], id = "hns-menu", onClose = () => {}) {
    hnsMenu.closeOpenMenu?.();
    element.id = id;
    const list = element.querySelector("ul");
    for (const item of items) {
      const listItem = document.createElement("li");
      listItem.append(item);
      list.append(listItem);
    }

    const close = (returnFocus = false) => {
      if (hnsMenu.closeOpenMenu !== close) return;
      hnsMenu.closeOpenMenu = undefined;
      document.removeEventListener("keydown", handleKeydown, true);
      document.removeEventListener("pointerdown", handlePointerdown, true);
      element.remove();
      onClose(returnFocus);
    };
    const handleKeydown = (event) => {
      // Escape can also cancel an input method's suggestions
      if (event.key !== "Escape" || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      close(true);
    };
    const handlePointerdown = (event) => {
      if (!event.composedPath().includes(element)) close();
    };
    document.addEventListener("keydown", handleKeydown, true);
    document.addEventListener("pointerdown", handlePointerdown, true);
    hnsMenu.closeOpenMenu = close;

    return { element, close };
  },
};

ui.registerTemplate(hnsMenu.name, hnsMenu.html, hnsMenu.createComponent);
