// Applies the saved display settings before first paint, so nothing flashes. A file rather than an
// inline script, which the Content-Security-Policy (script-src 'self') would block. The lists match
// src/lib/display.ts; a default or an unknown value sets nothing.
(function () {
  var d = document.documentElement, s;
  try { s = window.localStorage; } catch (e) { return; }
  function g(k) { try { return s.getItem(k); } catch (e) { return null; } }
  var t = g("epa:theme"), h = g("epa:header"), n = g("epa:density"), z = g("epa:text-size"), b = g("epa:button-size");
  if (["light", "dark", "oled", "contrast", "terminal", "paper", "fluent"].indexOf(t) >= 0) d.setAttribute("data-theme", t);
  if (h === "compact") d.setAttribute("data-header", h);
  if (["compact", "cozy"].indexOf(n) >= 0) d.setAttribute("data-density", n);
  if (["75", "90", "115", "130"].indexOf(z) >= 0) d.setAttribute("data-text", z);
  if (["medium", "small"].indexOf(b) >= 0) d.setAttribute("data-buttons", b);
})();
