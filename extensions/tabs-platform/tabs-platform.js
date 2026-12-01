/* =============================================================================
   Repo-eigen (ABWEICHUNGEN.md, A-024): Wählt in einem Reiterstreifen
   `skr-tabs skr-tabs-platform-reiter` den Reiter, dessen `data-skr-platform` zum
   Betriebssystem des Browsers passt.

   Das Skript öffnet nur das passende `<details>`; Leiste, `aria-selected` und Tastatur
   zieht der Reiterbaustein des Skriptoriums selbst nach (er hört auf `toggle`). Gemerkt wird
   nichts – wer einen anderen Reiter wählt, wählt ihn für diesen Besuch.
   ============================================================================= */
(function () {
  "use strict";

  var HUELLE = "skr-tabs-platform-reiter";

  /* windows | macos | linux | "" – aus den Client Hints, sonst aus navigator.platform
     und zuletzt aus dem User-Agent. iPhone und iPad zählen zu macOS, Android und
     ChromeOS zu Linux: Näher kommt für eine Shell nichts. */
  function betriebssystem() {
    var n = window.navigator || {};
    var hinweis = (n.userAgentData && n.userAgentData.platform) || n.platform || n.userAgent || "";
    if (/win/i.test(hinweis)) { return "windows"; }
    if (/mac|iphone|ipad|ipod|ios/i.test(hinweis)) { return "macos"; }
    if (/linux|x11|android|cros|chrome os|bsd/i.test(hinweis)) { return "linux"; }
    return "";
  }

  /* Steht ein Reiter dieses Streifens schon in der Adresse, hat jemand ihn bewusst gewählt. */
  function inDerAdresse(panels) {
    var adresse = decodeURIComponent(window.location.hash || "");
    return panels.some(function (p) { return p.id && adresse.indexOf(p.id) !== -1; });
  }

  window.skr.ready(function () {
    var os = betriebssystem();
    if (!os) { return; }
    document.querySelectorAll(".skr-tabs." + HUELLE).forEach(function (box) {
      var panels = Array.prototype.slice.call(box.querySelectorAll(":scope > details.skr-tabs__panel"));
      if (inDerAdresse(panels)) { return; }
      var ziel = panels.filter(function (p) { return p.getAttribute("data-skr-platform") === os; })[0];
      if (ziel && !ziel.open) { ziel.open = true; }
    });
  });
})();
