import { recoverOrSignOut } from "./session";
// App-wide loading feedback, with no per-button wiring:
//  - a progress bar at the top while any request is running
//  - a spinner on the button that was just clicked, until its request finishes
//  - open "More" menus close on outside click or Escape
let pending = 0;
let lastClick: { el: HTMLElement; at: number } | null = null;
let lastInput = Date.now();
let barTimer: ReturnType<typeof setTimeout> | undefined;
const busyButtons = new Set<HTMLElement>();

function bar() {
  let el = document.getElementById("net-bar");
  if (!el) { el = document.createElement("div"); el.id = "net-bar"; el.setAttribute("role", "progressbar"); el.setAttribute("aria-label", "Loading"); document.body.appendChild(el); }
  return el;
}

function begin() {
  // background checks stay quiet: the bar is only for something the person just did
  if (pending++ === 0 && Date.now() - lastInput < 3000) barTimer = setTimeout(() => bar().classList.add("on"), 150);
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
    try {
      const response = await nativeFetch(...args);
      // our own API says the token is no good: refresh it or sign out
      if (response.status === 401 && String(args[0]).startsWith("/api/")) void recoverOrSignOut();
      return response;
    } finally { end(); }
  };
  document.addEventListener("click", e => {
    const target = e.target as HTMLElement;
    const button = target.closest<HTMLElement>("button");
    // tabs and navigation switch instantly; a spinner there would be noise
    if (button && !button.closest("nav,[role=tablist],.pad-grid") && !button.classList.contains("icon")) lastClick = { el: button, at: Date.now() };
  }, true);
  // pointerdown also fires for taps on plain text and empty space, where some phones send no click
  document.addEventListener("pointerdown", e => {
    const target = e.target as Node;
    document.querySelectorAll<HTMLDetailsElement>("details.more-menu[open]").forEach(d => {
      if (d.contains(target)) return;
      d.open = false;
      // the tap that dismisses a menu should not also press whatever is underneath it
      const swallow = (click: Event) => { click.preventDefault(); click.stopPropagation(); };
      document.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => document.removeEventListener("click", swallow, true), 500);
    });
  }, true);
  for (const type of ["pointerdown", "keydown"]) document.addEventListener(type, () => { lastInput = Date.now(); }, true);
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") document.querySelectorAll<HTMLDetailsElement>("details.more-menu[open]").forEach(d => { d.open = false; });
  });
}
