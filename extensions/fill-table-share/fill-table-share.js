/* =============================================================================
   Übergangslösung (ABWEICHUNGEN.md, A-023): Kopieren und Einfügen für die Tabelle zum
   Ausfüllen der Erweiterung Didaktikon (`skr-didaktikon-fill-table`), bis didaktikon#573 das
   im Baustein selbst anbietet.

   Das Skript arbeitet nur auf dem, was der Baustein des Didaktikons in die Seite setzt –
   Tabelle, Eingabefelder, Fuß –, nicht auf seinem Speicher: Ein eingefügter Wert geht als
   Eingabe (`input`) in das Feld, gespeichert wird er vom Baustein selbst.

   - KOPIEREN: Der Knopf mit dem Kopier-Symbol über der Tabelle (rechts oben, daneben der
     Papierkorb, der „Eingaben löschen“ des Bausteins) legt die ganze Tabelle – Spaltenköpfe,
     Zeilenbeschriftungen, Eingaben – als Markdown-Tabelle in die Zwischenablage. Ohne
     Zwischenablage steht der Text markiert zum Kopieren von Hand da.
   - EINFÜGEN: Enthält der eingefügte Text eine Markdown-Tabelle mit denselben Spaltenköpfen,
     füllt sie alle Zeilen, die sie nennt (über die Beschriftung bzw. Nummer der Zeile) – auch
     leere Zellen. Anderer Text landet wie gewohnt nur in dem einen Feld.
   ============================================================================= */
(function () {
  "use strict";

  var ctx = null;
  window.skr.ext.register("fillTableShare", function (c) { ctx = c; return {}; });
  function T(schluessel, werte) { return ctx.text(schluessel, werte); }

  var HUELLE = "skr-fill-table-share-tabelle";
  var TABELLE = "skr-didaktikon-fill-table";

  function element(tag, klasse, text) {
    var el = document.createElement(tag);
    if (klasse) { el.setAttribute("class", klasse); }
    if (text !== undefined) { el.textContent = String(text); }
    return el;
  }

  /* --- Markdown ----------------------------------------------------------------------- */

  /* Eine Zelle: `\` und `|` maskiert, Zeilenumbrüche als Leerzeichen. */
  function maskieren(text) {
    return String(text).replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\s*[\r\n]+\s*/g, " ").trim();
  }

  function markdownZeile(zellen) {
    return "| " + zellen.map(maskieren).join(" | ") + " |";
  }

  /* Die Zellen einer Zeile `| a | b |`, geteilt an jedem nicht maskierten `|` – oder null. */
  function zellenAus(zeile) {
    var text = zeile.trim();
    if (text.charAt(0) !== "|") { return null; }
    var zellen = [], aktuell = "";
    for (var i = 1; i < text.length; i++) {
      var c = text.charAt(i);
      if (c === "\\" && i + 1 < text.length) { aktuell += text.charAt(++i); continue; }
      if (c === "|") { zellen.push(aktuell.trim()); aktuell = ""; continue; }
      aktuell += c;
    }
    if (aktuell.trim()) { zellen.push(aktuell.trim()); }
    return zellen;
  }

  /* Kopf und Zeilen einer Markdown-Tabelle im Text, ohne die Trennzeile – oder null. */
  function markdownTabelle(text) {
    var zeilen = String(text || "").split(/\r?\n/).map(zellenAus).filter(Boolean);
    if (zeilen.length < 2) { return null; }
    var trenner = zeilen[1].every(function (z) { return /^:?-+:?$/.test(z); });
    return trenner ? { kopf: zeilen[0], zeilen: zeilen.slice(2) } : null;
  }

  /* --- Die Tabelle des Didaktikons ---------------------------------------------------- */

  /* Spaltenköpfe (mit der leeren Ecke bei nummerierten Zeilen) und je Zeile Beschriftung
     und Eingabefelder – gelesen aus der Seite, wie der Baustein sie gebaut hat. */
  function lesen(tabelle) {
    var kopf = Array.prototype.map.call(tabelle.querySelectorAll("thead th"), function (th) {
      return th.textContent.trim();
    });
    var zeilen = Array.prototype.map.call(tabelle.querySelectorAll("tbody tr"), function (tr) {
      var th = tr.querySelector("th");
      return {
        beschriftung: th ? th.textContent.trim() : "",
        felder: Array.prototype.slice.call(tr.querySelectorAll("input"))
      };
    });
    return { kopf: kopf, zeilen: zeilen };
  }

  function alsMarkdown(tabelle) {
    var t = lesen(tabelle);
    var text = [markdownZeile(t.kopf), "| " + t.kopf.map(function () { return "---"; }).join(" | ") + " |"];
    t.zeilen.forEach(function (z) {
      text.push(markdownZeile([z.beschriftung].concat(z.felder.map(function (f) { return f.value; }))));
    });
    return text.join("\n") + "\n";
  }

  function gleich(a, b) {
    return a.length === b.length && a.every(function (x, i) { return x === b[i]; });
  }

  /* Füllt die Tabelle aus einer passenden Markdown-Tabelle; gibt die Zahl der Zeilen zurück. */
  function uebernehmen(tabelle, text) {
    var md = markdownTabelle(text);
    var t = lesen(tabelle);
    if (!md || !gleich(md.kopf, t.kopf)) { return 0; }
    var treffer = 0;
    md.zeilen.forEach(function (zellen) {
      var zeile = t.zeilen.filter(function (z) { return z.beschriftung === zellen[0]; })[0];
      if (!zeile) { return; }
      treffer++;
      zeile.felder.forEach(function (feld, s) {
        var wert = zellen[s + 1] || "";
        if (feld.value === wert) { return; }
        feld.value = wert;
        feld.dispatchEvent(new Event("input", { bubbles: true }));
      });
    });
    return treffer;
  }

  /* --- Knöpfe über der Tabelle, Rückmeldung, Einfügen ---------------------------------- */

  var SVG = "http://www.w3.org/2000/svg";
  /* Umrisse wie bei Lucide (ISC): Kopieren, Haken, Papierkorb. */
  var ICONS = {
    copy: ["M8 4h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z", "M4 16a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2"],
    check: ["M20 6 9 17l-5-5"],
    trash: ["M3 6h18", "M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6", "M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2", "M10 11v6", "M14 11v6"]
  };

  function icon(name) {
    var svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    svg.setAttribute("class", HUELLE + "__icon");
    ICONS[name].forEach(function (d) {
      var path = document.createElementNS(SVG, "path");
      path.setAttribute("d", d);
      svg.appendChild(path);
    });
    return svg;
  }

  /* Ein Knopf nur mit Symbol: Name für Screenreader und Tooltip aus demselben Text. */
  function symbolKnopf(knopf, name, text) {
    knopf.type = "button";
    knopf.setAttribute("class", HUELLE + "__button");
    knopf.setAttribute("aria-label", text);
    knopf.setAttribute("title", text);
    knopf.textContent = "";
    knopf.appendChild(icon(name));
    return knopf;
  }

  function ausstatten(huelle) {
    var baustein = huelle.querySelector("." + TABELLE);
    var tabelle = baustein && baustein.querySelector("table");
    var fuss = baustein && baustein.querySelector("." + TABELLE + "__foot");
    if (!tabelle || !fuss) { return; }

    /* Die Leiste steht vor dem Kind des Bausteins, das die Tabelle enthält – der Kern legt um
       Tabellen eine eigene Hülle, die Tabelle ist also nicht unbedingt sein direktes Kind. */
    var anker = tabelle;
    while (anker.parentNode && anker.parentNode !== baustein) { anker = anker.parentNode; }
    var leiste = element("div", HUELLE + "__tools");
    baustein.insertBefore(leiste, anker);

    var kopieren = symbolKnopf(document.createElement("button"), "copy", T("copy"));
    leiste.appendChild(kopieren);

    /* „Eingaben löschen“ bleibt der Knopf des Didaktikons – samt seinem Verhalten –, nur als
       Papierkorb in der Leiste. */
    var leeren = fuss.querySelector("." + TABELLE + "__clear");
    if (leeren) {
      symbolKnopf(leeren, "trash", leeren.textContent.trim() || T("clear"));
      leiste.appendChild(leeren);
    }

    /* Rückmeldung nur für Screenreader; die Live-Region steht von Anfang an da, sonst liest
       ein Screenreader die erste Meldung nicht vor. */
    var status = element("p", HUELLE + "__status");
    status.setAttribute("role", "status");
    leiste.appendChild(status);
    function melden(text) { status.textContent = text; }

    var ausgabe = element("textarea", HUELLE + "__export");
    ausgabe.setAttribute("aria-label", T("export"));
    ausgabe.readOnly = true;
    ausgabe.hidden = true;
    fuss.appendChild(ausgabe);

    /* Kopiert: kurz ein grüner Haken statt des Symbols. */
    var zeitgeber = null;
    function haken() {
      kopieren.replaceChild(icon("check"), kopieren.firstChild);
      kopieren.classList.add(HUELLE + "__button--done");
      if (zeitgeber) { window.clearTimeout(zeitgeber); }
      zeitgeber = window.setTimeout(function () {
        zeitgeber = null;
        kopieren.replaceChild(icon("copy"), kopieren.firstChild);
        kopieren.classList.remove(HUELLE + "__button--done");
      }, 1800);
    }

    kopieren.addEventListener("click", function () {
      var text = alsMarkdown(tabelle);
      var ablage = window.navigator && window.navigator.clipboard;
      var kopiert = ablage && typeof ablage.writeText === "function"
        ? ablage.writeText(text)
        : Promise.reject(new Error("no clipboard"));
      kopiert.then(function () {
        ausgabe.hidden = true;
        haken();
        melden(T("copied"));
      }, function () {
        ausgabe.value = text;
        ausgabe.hidden = false;
        ausgabe.focus();
        ausgabe.select();
        melden(T("copyManual"));
      });
    });

    tabelle.addEventListener("paste", function (ereignis) {
      var ziel = ereignis.target;
      if (!ziel || ziel.tagName !== "INPUT") { return; }
      var daten = ereignis.clipboardData;
      var text = daten && typeof daten.getData === "function" ? daten.getData("text/plain") : "";
      var treffer = uebernehmen(tabelle, text);
      if (!treffer) { return; }
      ereignis.preventDefault();
      melden(T("pasted", { count: treffer }));
    });

    if (leeren) {
      leeren.addEventListener("click", function () { ausgabe.hidden = true; melden(""); });
    }
  }

  /* Nach dem Baustein des Didaktikons: Erst wenn er die Eingabefelder gesetzt hat, gibt es
     Felder und Fuß. */
  window.skr.ready(function () {
    document.querySelectorAll("." + HUELLE).forEach(ausstatten);
  });
})();
