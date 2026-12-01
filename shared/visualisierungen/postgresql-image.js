/* Öffnen und Schließen der Erläuterungen an der Skizze des PostgreSQL-Images.
   Die Texte stehen im Dokument und werden NICHT erzeugt – sonst fehlten sie im
   Druck. Ohne JavaScript bleibt das Bild lesbar; die Erläuterungen sind dann
   über den Druck erreichbar. */
(function () {
  var panels = document.querySelectorAll(".pg__detail");
  if (!panels.length) return;

  var backdrop = null;
  var openEl = null;
  var trigger = null;

  /* Die Adresse trägt den Zustand: `…#pg-pgdata` lässt sich verschicken.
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
    backdrop.className = "pg__backdrop";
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
    if (target && target.classList.contains("pg__detail")) {
      if (openEl !== target) openPanel(id, document.querySelector("[data-pg-target='" + id + "']"));
    } else if (openEl) {
      closePanel();
    }
  }

  document.querySelectorAll("[data-pg-target]").forEach(function (button) {
    button.setAttribute("aria-expanded", "false");
    button.setAttribute("aria-controls", button.getAttribute("data-pg-target"));
    button.addEventListener("click", function () {
      openPanel(button.getAttribute("data-pg-target"), button);
    });
  });

  /* Der ganze Kasten ist Hotspot. Ein Klick auf einen Knopf, einen Link oder
   einen inneren Kasten hat Vorrang. */
  document.querySelectorAll("[data-pg-area]").forEach(function (area) {
    var id = area.getAttribute("data-pg-area");
    area.addEventListener("click", function (e) {
      if (e.target.closest("a, button")) return;
      if (e.target.closest("[data-pg-area]") !== area) return;
      openPanel(id, area.querySelector("[data-pg-target='" + id + "']"));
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
