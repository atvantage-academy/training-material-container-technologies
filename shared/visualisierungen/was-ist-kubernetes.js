/* Öffnen und Schließen der Erläuterungen im Cluster-Überblick.
   Die Texte stehen im Dokument und werden NICHT erzeugt – sonst fehlten sie im
   Druck. Ohne JavaScript bleibt das Bild lesbar; die Erläuterungen sind dann
   über den Druck erreichbar. */
(function () {
  var panels = document.querySelectorAll(".kc__detail");
  if (!panels.length) return;

  var backdrop = null;
  var openEl = null;
  var trigger = null;

  /* Die Adresse trägt den Zustand: `…#kc-etcd` lässt sich verschicken.
     `replaceState` legt keinen Verlaufseintrag je Klick an. */
  function setHash(id) {
    var target = id ? "#" + id : location.pathname + location.search;
    if (id && location.hash === "#" + id) return;
    if (!id && !location.hash) return;
    history.replaceState(null, "", target);
  }

  function closePanel() {
    if (!openEl) return;
    openEl.hidden = true;
    setHash(null);
    if (backdrop) { backdrop.remove(); backdrop = null; }
    if (trigger) { trigger.setAttribute("aria-expanded", "false"); trigger.focus(); }
    openEl = null;
    trigger = null;
  }

  function openPanel(id, button) {
    var target = document.getElementById(id);
    if (!target) return;
    closePanel();
    backdrop = document.createElement("div");
    backdrop.className = "kc__backdrop";
    backdrop.addEventListener("click", closePanel);
    target.parentNode.insertBefore(backdrop, target);
    target.hidden = false;
    openEl = target;
    trigger = button || null;
    if (trigger) trigger.setAttribute("aria-expanded", "true");
    target.scrollTop = 0;
    target.focus();
    setHash(id);
  }

  function applyHash() {
    var id = (location.hash || "").replace(/^#/, "");
    var target = id ? document.getElementById(id) : null;
    if (target && target.classList.contains("kc__detail")) {
      if (openEl !== target) openPanel(id, document.querySelector("[data-kc-target='" + id + "']"));
    } else if (openEl) {
      closePanel();
    }
  }

  document.querySelectorAll("[data-kc-target]").forEach(function (button) {
    button.setAttribute("aria-expanded", "false");
    button.setAttribute("aria-controls", button.getAttribute("data-kc-target"));
    button.addEventListener("click", function () {
      openPanel(button.getAttribute("data-kc-target"), button);
    });
  });

  /* Der ganze Kasten ist Hotspot. Ein Klick auf einen Knopf, einen Link oder
   einen inneren Kasten (die Runtime im Worker Node) hat Vorrang. */
  document.querySelectorAll("[data-kc-area]").forEach(function (area) {
    var id = area.getAttribute("data-kc-area");
    area.addEventListener("click", function (e) {
      if (e.target.closest("a, button")) return;
      if (e.target.closest("[data-kc-area]") !== area) return;
      openPanel(id, area.querySelector("[data-kc-target='" + id + "']"));
    });
  });

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") closePanel();
  });

  /* Der Fokus bleibt im geöffneten Kasten. */
  document.addEventListener("focusin", function (e) {
    if (openEl && !openEl.contains(e.target)) openEl.focus();
  });

  window.addEventListener("hashchange", applyHash);
  applyHash();

  /* Vor dem Drucken alles zu – darunter stehen ohnehin alle Texte. */
  window.addEventListener("beforeprint", closePanel);
})();

/* Die Linien zwischen den Bausteinen. Wer mit wem verbunden ist, steht im
   Dokument: Ein Element mit `data-kc-link="x"` bekommt eine Linie vom Element
   mit `data-kc-anchor="x"` – zuerst im selben Worker Node gesucht, sonst auf der
   ganzen Bühne. `data-kc-heads`: `end` (Vorgabe, Spitze am Element), `start`
   (Spitze am Anker), `both`, `none`. Gezeichnet wird nach dem Messen der
   Kästen und bei jeder Größenänderung neu. */
(function () {
  var stage = document.querySelector(".kc");
  if (!stage) return;
  var NS = "http://www.w3.org/2000/svg";

  var svg = document.createElementNS(NS, "svg");
  svg.setAttribute("class", "kc__lines");
  svg.setAttribute("aria-hidden", "true");
  stage.appendChild(svg);

  function findAnchor(el, name) {
    var node = el.closest(".kc__node");
    var sel = "[data-kc-anchor='" + name + "']";
    return (node && node.querySelector(sel)) || stage.querySelector(sel);
  }

  function head(x, y, dx, dy) {
    var len = Math.hypot(dx, dy) || 1;
    var ux = dx / len, uy = dy / len, s = 9;
    var p = document.createElementNS(NS, "path");
    p.setAttribute("class", "kc__line-head");
    p.setAttribute("d",
      "M" + x + " " + y +
      "L" + (x - ux * s * 1.4 - uy * s * 0.6) + " " + (y - uy * s * 1.4 + ux * s * 0.6) +
      "L" + (x - ux * s * 1.4 + uy * s * 0.6) + " " + (y - uy * s * 1.4 - ux * s * 0.6) + "Z");
    svg.appendChild(p);
  }

  /* `data-kc-align="x"` rückt ein Element senkrecht auf die Mitte des Ankers x –
     so steht die CLI auf Höhe des API Servers und die Linie läuft waagerecht. */
  function align() {
    stage.querySelectorAll("[data-kc-align]").forEach(function (el) {
      var anchor = findAnchor(el, el.getAttribute("data-kc-align"));
      if (!anchor || getComputedStyle(svg).display === "none") { el.style.marginTop = ""; return; }
      var a = anchor.getBoundingClientRect();
      var b = el.getBoundingClientRect();
      var shift = (a.top + a.height / 2) - (b.top + b.height / 2);
      if (Math.abs(shift) < 1) return;
      var current = parseFloat(el.style.marginTop) || 0;
      el.style.marginTop = Math.max(0, current + shift) + "px";
    });
  }

  function draw() {
    align();
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    var base = stage.getBoundingClientRect();
    stage.querySelectorAll("[data-kc-link]").forEach(function (el) {
      var anchor = findAnchor(el, el.getAttribute("data-kc-link"));
      if (!anchor) return;
      var a = anchor.getBoundingClientRect();
      var b = el.getBoundingClientRect();
      if (!a.width || !b.width) return;
      var x1, y1, x2, y2;
      if (a.bottom <= b.top || b.bottom <= a.top) {
        /* Übereinander: Unterkante des oberen mit Oberkante des unteren. */
        var aBelow = a.top > b.top;
        x1 = a.left + a.width / 2 - base.left;
        y1 = (aBelow ? a.top : a.bottom) - base.top;
        x2 = b.left + b.width / 2 - base.left;
        y2 = (aBelow ? b.bottom : b.top) - base.top;
        /* Liegt die Mitte des einen Kastens über dem anderen, senkrecht. */
        if (x1 >= b.left - base.left && x1 <= b.right - base.left) x2 = x1;
        else if (x2 >= a.left - base.left && x2 <= a.right - base.left) x1 = x2;
      } else {
        /* Nebeneinander: Seite an Seite, auf halber Höhe. */
        var aRight = a.left > b.left;
        x1 = (aRight ? a.left : a.right) - base.left;
        y1 = a.top + a.height / 2 - base.top;
        x2 = (aRight ? b.right : b.left) - base.left;
        y2 = b.top + b.height / 2 - base.top;
      }
      var line = document.createElementNS(NS, "line");
      line.setAttribute("class", "kc__line");
      line.setAttribute("x1", x1); line.setAttribute("y1", y1);
      line.setAttribute("x2", x2); line.setAttribute("y2", y2);
      svg.appendChild(line);
      var heads = el.getAttribute("data-kc-heads") || "end";
      if (heads === "end" || heads === "both") head(x2, y2, x2 - x1, y2 - y1);
      if (heads === "start" || heads === "both") head(x1, y1, x1 - x2, y1 - y2);
    });
  }

  draw();
  if ("ResizeObserver" in window) new ResizeObserver(draw).observe(stage);
  else window.addEventListener("resize", draw);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(draw);
})();
