/**
 * Installing the site as an app: an icon on the home screen and in the app drawer that opens
 * without the browser's address bar.
 *
 * Chrome, Edge and Samsung Internet say a page can be installed by firing `beforeinstallprompt`,
 * often before React has mounted anything, so the inline script below keeps the event on
 * `window` until Settings asks for it. Keeping it also stops Chrome's automatic install banner:
 * the offer lives in Settings instead. Browsers that never fire the event (Firefox, Safari, or
 * Chrome before its engagement check passes) get written steps for their own menu.
 */

export const INSTALL_EVENT = "installpromptchange";

/** The event Chromium fires; not in the DOM typings. */
export interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform?: string }>;
}

export interface InstallWindow {
  __installPrompt?: InstallPromptEvent | null;
  __appInstalled?: boolean;
}

/** Inline in <head>, before any other script that might be slow to load. */
export const INSTALL_CAPTURE_SCRIPT = [
  "(function(){var w=window;",
  `function f(){try{w.dispatchEvent(new Event(${JSON.stringify(INSTALL_EVENT)}))}catch(e){}}`,
  "w.addEventListener('beforeinstallprompt',function(e){e.preventDefault();w.__installPrompt=e;f()});",
  "w.addEventListener('appinstalled',function(){w.__installPrompt=null;w.__appInstalled=true;f()})",
  "})()",
].join("");

/**
 * True when the page is already running as the installed app. `fullscreen` is left out on
 * purpose: it also matches a browser tab put into full screen, which is not an install.
 */
export function isStandalone(win: Pick<Window, "matchMedia" | "navigator">): boolean {
  const modes = ["standalone", "minimal-ui", "window-controls-overlay"];
  if (modes.some((m) => win.matchMedia?.(`(display-mode: ${m})`).matches)) return true;
  return (win.navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/** Where to find "install" by hand, for the browser reading this. */
export function installHelp(userAgent: string): string {
  if (/SamsungBrowser/i.test(userAgent)) return "Open the menu (☰), tap Add page to, then Home screen.";
  if (/Android/i.test(userAgent) && /Firefox/i.test(userAgent)) return "Open Firefox's menu (⋮) and tap Add to Home screen.";
  if (/Android/i.test(userAgent)) return "Open Chrome's menu (⋮), tap Add to Home screen, then Install.";
  if (/iPhone|iPad|iPod/i.test(userAgent)) return "Tap Share, then Add to Home Screen.";
  if (/Edg\//.test(userAgent)) return "Open Edge's menu (…), choose Apps, then Install this site as an app.";
  if (/Chrome\//.test(userAgent)) return "Use the install icon at the right of the address bar, or Chrome's menu (⋮): Cast, save, and share, then Install page as app.";
  return "Open this page in Chrome or Edge to install it as an app.";
}

export type InstallStatus = "installed" | "available" | "done" | "manual";

export function readInstallStatus(win: Window & InstallWindow): InstallStatus {
  if (isStandalone(win)) return "installed";
  if (win.__appInstalled) return "done";
  if (win.__installPrompt) return "available";
  return "manual";
}

/**
 * Shows the browser's own install dialog. A prompt can be used once, so it is cleared first;
 * if the person declines, Chrome offers a fresh one on a later visit.
 */
export async function promptInstall(win: Window & InstallWindow): Promise<InstallStatus> {
  const event = win.__installPrompt;
  if (!event) return readInstallStatus(win);
  win.__installPrompt = null;
  try {
    await event.prompt();
    const choice = await event.userChoice;
    if (choice.outcome === "accepted") win.__appInstalled = true;
  } catch {
    // A prompt that throws (already used, or the page lost focus) leaves the manual steps.
  }
  return readInstallStatus(win);
}
