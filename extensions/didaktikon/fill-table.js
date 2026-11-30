/* =============================================================================
   Tabelle zum Ausfüllen – Baustein `skr-didaktikon-fill-table` (#544)
   -----------------------------------------------------------------------------
   Gehört zu `fill-table.css`. Das Skriptorium lädt beides auf jeder Seite, deren Inhalt
   das Merkmal `skr-didaktikon-fill-table` enthält (extension.yml) – in jedem Layout, auch
   in einer Übung.

   DER AUTOR SCHREIBT YAML (schemas/fill-table.schema.json):

     ```skr-didaktikon-fill-table {#messung}
     caption: Laufzeit je Anzahl Threads
     columns: [Threads, Plattform-Threads (ms), Virtuelle Threads (ms)]
     rows: ["1.000", "10.000", "100.000"]
     ```

   `rows` ist eine Liste von Beschriftungen – dann trägt die erste Spalte sie – oder die
   Zahl leerer, nummerierter Zeilen. Jede übrige Zelle wird ein Eingabefeld, beschriftet mit
   Zeile und Spalte.

   DIE DATEN BLEIBEN AM ELEMENT (`skr.componentData`) – nichts daran ist vertraulich. Nach
   dem Bau steht daneben eine leere Tabelle für den Druck und die Ansicht ohne JavaScript
   (build/fill-table.mjs); dieses Skript ersetzt sie durch die Tabelle mit Eingabefeldern.

   DIE EINGABEN BLEIBEN IM BROWSER, je Seite und Tabelle – über `skr.storage` des
   Skriptoriums, unter dem Bereich der Unterlage. Ohne dauerhaften Speicher (privates
   Fenster, gesperrte Website-Daten) arbeitet die Tabelle weiter und sagt es.
   ============================================================================= */
(function () {
  "use strict";

  /* DIE TEXTE KOMMEN AUS DER ERWEITERUNG (texts/«sprache».yml) – über `ctx.text` in der
     Sprache der Seite; ein Theme darf sie ändern. */
  var ctx = null;
  window.skr.ext.register("didaktikon", function (c) { ctx = c; return {}; });
  function T(schluessel, werte) { return ctx.text(schluessel, werte); }

  var KLASSE = "skr-didaktikon-fill-table";

  function element(tag, klasse, text) {
    var el = document.createElement(tag);
    if (klasse) { el.setAttribute("class", klasse); }
    if (text !== undefined) { el.textContent = String(text); }
    return el;
  }

  /* Die Beschriftung jeder Zeile: die des Autors oder ihre Nummer. */
  function zeilen(daten) {
    if (Array.isArray(daten.rows)) { return daten.rows.map(String); }
    var liste = [];
    for (var i = 1; i <= Number(daten.rows); i++) { liste.push(String(i)); }
    return liste;
  }

  function aufbauen(wurzel, daten, schluessel) {
    var speicher = window.skr.storage;
    var beschriftet = Array.isArray(daten.rows);
    var spalten = daten.columns.map(String);
    var eingabeSpalten = beschriftet ? spalten.slice(1) : spalten;
    var stand = (speicher.get(schluessel) || {}).cells || {};
    var felder = [];

    function sichern() {
      if (Object.keys(stand).length) { speicher.set(schluessel, { cells: stand }); }
      else { speicher.remove(schluessel); }
    }

    /* Der Rückfall nach dem Bau weicht der Tabelle mit Eingabefeldern. */
    wurzel.querySelectorAll("." + KLASSE + "__table").forEach(function (alt) { alt.parentNode.removeChild(alt); });

    var tabelle = element("table", KLASSE + "__table");
    if (daten.caption) { tabelle.appendChild(element("caption", null, daten.caption)); }
    var kopf = element("tr");
    if (!beschriftet) { kopf.appendChild(element("th", KLASSE + "__corner")); }
    spalten.forEach(function (s) {
      var th = element("th", null, s);
      th.setAttribute("scope", "col");
      kopf.appendChild(th);
    });
    var thead = element("thead");
    thead.appendChild(kopf);
    tabelle.appendChild(thead);

    var tbody = element("tbody");
    zeilen(daten).forEach(function (zeile, z) {
      var tr = element("tr");
      var th = element("th", null, zeile);
      th.setAttribute("scope", "row");
      tr.appendChild(th);
      eingabeSpalten.forEach(function (spalte, s) {
        var name = z + "-" + s;
        var feld = element("input", KLASSE + "__input");
        feld.type = "text";
        feld.setAttribute("aria-label", T("fillTableCell", { row: zeile, column: spalte }));
        feld.value = stand[name] || "";
        feld.addEventListener("input", function () {
          if (feld.value) { stand[name] = feld.value; } else { delete stand[name]; }
          sichern();
        });
        felder.push(feld);
        var td = element("td");
        td.appendChild(feld);
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    tabelle.appendChild(tbody);
    wurzel.appendChild(tabelle);

    var fuss = element("div", KLASSE + "__foot");
    var leeren = element("button", KLASSE + "__clear", T("fillTableClear"));
    leeren.type = "button";
    leeren.addEventListener("click", function () {
      stand = {};
      felder.forEach(function (f) { f.value = ""; });
      speicher.remove(schluessel);
    });
    fuss.appendChild(leeren);
    if (speicher.available === false) { fuss.appendChild(element("p", KLASSE + "__note", T("fillTableNoStorage"))); }
    wurzel.appendChild(fuss);
  }

  document.querySelectorAll("." + KLASSE).forEach(function (wurzel, index) {
    var daten = window.skr.componentData ? window.skr.componentData(wurzel) : null;
    if (!daten || !Array.isArray(daten.columns)) { return; }
    aufbauen(wurzel, daten, "skr-didaktikon:fill-table:" + location.pathname + ":" + (wurzel.getAttribute("id") || index));
  });
})();
