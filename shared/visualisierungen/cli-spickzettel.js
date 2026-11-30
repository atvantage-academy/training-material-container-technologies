/* Schalter „Kubernetes | OpenShift“ des CLI Cheatsheets.
   - Tauscht in den Befehlen unter `.cs-befehle` das Wort `kubectl` gegen `oc`
     und zurück; die Texte bleiben im Dokument (Druck, Suche: kubectl).
   - Setzt `data-cs-aktiv` am Container; das CSS blendet damit die Zeilen der
     anderen Plattform aus.
   - Merkt sich die Wahl im Browser, wenn das geht. */
(function () {
  var container = document.querySelector(".cs-befehle");
  var schalter = container && container.querySelector(".cs-schalter");
  if (!container || !schalter) return;

  var SCHLUESSEL = "k8s-cli-spickzettel.plattform";
  var buttons = schalter.querySelectorAll("[data-cs-plattform]");

  /* Alle Textknoten in Codes, die `kubectl` enthalten, mit ihrem Original. */
  var stellen = [];
  /* Nur Befehle – Tabellenzellen und Codeblöcke –, nicht der Fließtext. */
  container.querySelectorAll("td code, pre code").forEach(function (code) {
    var walker = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
    var node;
    while ((node = walker.nextNode())) {
      if (/\bkubectl\b/.test(node.nodeValue)) {
        stellen.push({ node: node, original: node.nodeValue });
      }
    }
  });

  function setze(plattform) {
    container.setAttribute("data-cs-aktiv", plattform);
    stellen.forEach(function (s) {
      s.node.nodeValue = plattform === "openshift"
        ? s.original.replace(/\bkubectl\b/g, "oc")
        : s.original;
    });
    buttons.forEach(function (b) {
      var aktiv = b.getAttribute("data-cs-plattform") === plattform;
      b.setAttribute("aria-pressed", aktiv ? "true" : "false");
      b.classList.toggle("skr-btn--primary", aktiv);
      b.classList.toggle("skr-btn--ghost", !aktiv);
    });
  }

  function gemerkt() {
    try { return localStorage.getItem(SCHLUESSEL); } catch (e) { return null; }
  }

  function merke(plattform) {
    try { localStorage.setItem(SCHLUESSEL, plattform); } catch (e) { /* egal */ }
  }

  buttons.forEach(function (b) {
    b.addEventListener("click", function () {
      var plattform = b.getAttribute("data-cs-plattform");
      setze(plattform);
      merke(plattform);
    });
  });

  setze(gemerkt() === "openshift" ? "openshift" : "kubernetes");
  schalter.hidden = false;
})();
