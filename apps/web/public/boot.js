// Applies the saved display settings before first paint, so nothing flashes. A file rather than an
// inline script, which the Content-Security-Policy (script-src 'self') would block. The lists match
// src/lib/display.ts; a default or an unknown value sets nothing.
(function () {
  var d = document.documentElement, s;
  try { s = window.localStorage; } catch (e) { return; }
  function g(k) { try { return s.getItem(k); } catch (e) { return null; } }
  var t = g("epa:theme"), n = g("epa:density"), z = g("epa:text-size"), b = g("epa:button-size"),
    h = g("epa:header"), i = g("epa:hints");
  if (["light", "dark", "oled", "contrast", "terminal", "paper", "fluent"].indexOf(t) >= 0) d.setAttribute("data-theme", t);
  if (["compact", "cozy"].indexOf(n) >= 0) d.setAttribute("data-density", n);
  if (["75", "90", "115", "130"].indexOf(z) >= 0) d.setAttribute("data-text", z);
  if (["medium", "small"].indexOf(b) >= 0) d.setAttribute("data-buttons", b);
  if (h === "compact") d.setAttribute("data-header", h);
  if (i === "off") d.setAttribute("data-hints", i);
})();

// Keeps Chromium's install offer, often made before the page has rendered, for Display settings. This is
// INSTALL_CAPTURE_SCRIPT from shell/install.ts.
if (window.addEventListener) (function(){var w=window;function f(){try{w.dispatchEvent(new Event("installpromptchange"))}catch(e){}}w.addEventListener('beforeinstallprompt',function(e){e.preventDefault();w.__installPrompt=e;f()});w.addEventListener('appinstalled',function(){w.__installPrompt=null;w.__appInstalled=true;f()})})();
