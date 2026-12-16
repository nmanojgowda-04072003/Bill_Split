// App-wide loading feedback, with no per-button wiring:
//  - a progress bar at the top while any request is running
//  - a spinner on the button that was just clicked, until its request finishes
//  - open "More" menus close on outside click or Escape
let pending = 0;
let lastClick: { el: HTMLElement; at: number } | null = null;
let barTimer: ReturnType<typeof setTimeout> | undefined;
const busyButtons = new Set<HTMLElement>();

function bar() {
  let el = document.getElementById("net-bar");
  if (!el) { el = document.createElement("div"); el.id = "net-bar"; el.setAttribute("role", "progressbar"); el.setAttribute("aria-label", "Loading"); document.body.appendChild(el); }
  return el;
}

function begin() {
  if (pending++ === 0) barTimer = setTimeout(() => bar().classList.add("on"), 150);
  if (lastClick && Date.now() - lastClick.at < 800) {
    lastClick.el.setAttribute("data-loading", "true");
    busyButtons.add(lastClick.el);
  }
}

function end() {
  if (--pending > 0) return;
  pending = 0;
  // wait a moment so chained requests don't make the spinner flicker
  setTimeout(() => {
    if (pending > 0) return;
    clearTimeout(barTimer);
    bar().classList.remove("on");
    busyButtons.forEach(b => b.removeAttribute("data-loading"));
    busyButtons.clear();
  }, 120);
}

export function installLoading() {
  const nativeFetch = window.fetch.bind(window);
  window.fetch = async (...args) => {
    begin();
    try { return await nativeFetch(...args); } finally { end(); }
  };
  document.addEventListener("click", e => {
    const target = e.target as HTMLElement;
    const button = target.closest<HTMLElement>("button");
    // tabs and navigation switch instantly; a spinner there would be noise
    if (button && !button.closest("nav,[role=tablist],.pad-grid") && !button.classList.contains("icon")) lastClick = { el: button, at: Date.now() };
    document.querySelectorAll<HTMLDetailsElement>("details.more-menu[open]").forEach(d => { if (!d.contains(target)) d.open = false; });
  }, true);
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") document.querySelectorAll<HTMLDetailsElement>("details.more-menu[open]").forEach(d => { d.open = false; });
  });
}
