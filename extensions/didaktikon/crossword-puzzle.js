/* =============================================================================
   Kreuzworträtsel zum Selbstbauen – Layout `crossword-puzzle` (#531)
   -----------------------------------------------------------------------------
   Gehört zu `crossword-puzzle.css` und `templates/crossword-puzzle.html`; lädt nach
   `crossword.js`, dessen Logik es nutzt: `skr.ext.didaktikon.crossword.render()` baut Gitter,
   Hinweise, Lösungswort, Bedienung und Fortschritt – genau wie im Baustein. Ein vorgegebenes
   Rätsel ist der Baustein; dieses Layout hat keine Felder im Front Matter.

   ZWEI MODI: Der Stift oben rechts in der Spalte führt zum Bearbeiten, „Speichern“ in dessen
   Fußleiste zurück zum Rätsel.
   - Editiermodus: Begriffe und Hinweise in Zeilen, ein Lösungswort; das Rätsel und die Spalte
     sind verborgen, unten eine feste Fußleiste mit Alle löschen, Exportieren, Änderungen
     verwerfen (nach Rückfrage zurück zum Stand beim Öffnen) und Speichern.
     Ins Rätsel kommt jede Zeile mit Begriff aus mindestens zwei Buchstaben und Hinweis, jeder
     Begriff einmal; was fehlt, steht unter dem Editor. Die Hinweise gelten als Text, nie als
     HTML – auch aus einem Code.
   - Rätselmodus: das Gitter in der Mitte, in einer Fläche, die zoomt (+, −, Einpassen; Strg
     bzw. Kneifen auf dem Trackpad) und sich mit gedrückter Maustaste oder zwei Fingern auf dem
     Trackpad verschieben lässt; ein Feld misst höchstens CELL_MAX Pixel. Das Lösungswort
     darunter, die Hinweise rechts, darüber als Symbole Hilfe (ein Menü mit den Tipps und
     Auflösen), Neu beginnen, Code importieren, Alle löschen und Bearbeiten; Hilfe und Neu
     beginnen lösen die verborgenen Knöpfe des Bausteins aus. Ohne Rätsel zeigt die Mitte die
     beiden Wege dazu, und die Spalte ist verborgen. Ein Splitter verbreitert die Spalte.

   AUSTAUSCH PER CODE: Exportieren legt das Rätsel als base64-kodiertes JSON (UTF-8) in die
   Zwischenablage – `{solution, questions: [{clue, answer}]}`, dasselbe Format wie der
   Kreuzworträtsel-Generator der Academy. Im Chat geteilt, verrät der Code die Antworten nicht
   auf den ersten Blick. Im Rätselmodus lädt Importieren einen solchen Code – nach einer
   Rückfrage, dass die aktuellen Fragen verfallen, in einem kleinen Fenster – geprüft auf Form
   und Größe; Codes mit `terms: [{term, clue}]` und reines JSON nimmt er auch.

   DER ZUSTAND BLEIBT IM BROWSER – über `skr.storage`, unter dem Bereich der Unterlage, je
   Seite: die Zeilen des Editors und der Modus (`skr-didaktikon:crossword-puzzle:«pfad»`) und,
   wie im Baustein, der Stand der Lösung (`skr-didaktikon:crossword:«pfad»:puzzle`). Ändern
   sich die Begriffe, beginnt die Lösung neu.

   AM OBJEKT DES LAYOUTS: `skr.layout.exportCode()` liefert den Code,
   `skr.layout.importCode(text)` lädt einen – steuernd, also hinter `ctx.guard`.
   ============================================================================= */
(function () {
  "use strict";

  var ctx = null;
  var KEY_PREFIX = "skr-didaktikon:crossword-puzzle:";
  var KEY_WIDTH = "skr-didaktikon:crossword-puzzle-width";
  var MAX_TERMS = 100, MAX_TEXT = 300, MAX_CODE = 200000;
  /* Zoom: nicht kleiner als ein Fünftel; ein Feld nie größer als CELL_MAX Pixel auf dem Schirm. */
  var ZOOM_MIN = 0.2, ZOOM_MAX = 4, CELL_MAX = 64;
  var api = { exportCode: function () { return null; }, importCode: function () { return false; } };

  function T(key, values) { return ctx ? ctx.text(key, values) : key; }

  /* Ein Begriff im Gitter – wie in crossword.js: Großbuchstaben, ohne Leer- und Satzzeichen. */
  function letters(text) {
    return String(text).toLocaleUpperCase("de-DE").replace(/[^\p{L}\p{N}]/gu, "");
  }

  function str(v) { return typeof v === "string" ? v.slice(0, MAX_TEXT) : ""; }

  function rowsOf(list) {
    return (Array.isArray(list) ? list : []).slice(0, MAX_TERMS)
      .filter(function (t) { return t && typeof t === "object"; })
      .map(function (t) { return { term: str(t.term), clue: str(t.clue) }; });
  }

  /* Was ins Rätsel kommt und was zu melden ist. */
  function usable(rows) {
    var seen = {}, terms = [], problems = [];
    rows.forEach(function (r) {
      var term = r.term.trim(), clue = r.clue.trim();
      if (!term && !clue) { return; }
      var word = letters(term);
      if (word.length < 2) { problems.push(T("puzzleShort", { term: term || "…" })); return; }
      if (!clue) { problems.push(T("puzzleNoClue", { term: term })); return; }
      if (seen[word]) { problems.push(T("puzzleDuplicate", { term: term })); return; }
      seen[word] = true;
      terms.push({ term: term, clue: clue });
    });
    return { terms: terms, problems: problems };
  }

  /* --- Code: base64 über UTF-8 ------------------------------------------------------ */
  function toBase64(text) {
    var bytes = new TextEncoder().encode(text), bin = "";
    for (var i = 0; i < bytes.length; i++) { bin += String.fromCharCode(bytes[i]); }
    return window.btoa(bin);
  }
  function fromBase64(code) {
    var bin = window.atob(code), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) { bytes[i] = bin.charCodeAt(i); }
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  }

  /* Einen Code lesen: base64-kodiertes JSON – oder JSON selbst – mit `questions` als Liste von
     {clue, answer} (oder `terms` als Liste von {term, clue}), optional `solution`. */
  function parse(text) {
    var raw = String(text || "").trim();
    if (!raw || raw.length > MAX_CODE) { return null; }
    var json = raw;
    if (raw.charAt(0) !== "{") {
      try { json = fromBase64(raw.replace(/\s+/g, "")); } catch (e) { return null; }
    }
    var data;
    try { data = JSON.parse(json); } catch (e) { return null; }
    if (!data || typeof data !== "object") { return null; }
    var list;
    if (Array.isArray(data.questions)) {
      if (!data.questions.every(function (q) { return q && typeof q.answer === "string" && typeof q.clue === "string"; })) { return null; }
      list = data.questions.map(function (q) { return { term: q.answer, clue: q.clue }; });
    } else if (Array.isArray(data.terms)) {
      if (!data.terms.every(function (t) { return t && typeof t.term === "string" && typeof t.clue === "string"; })) { return null; }
      list = data.terms;
    } else { return null; }
    if (list.length > MAX_TERMS) { return null; }
    var rows = rowsOf(list);
    if (usable(rows).terms.length < 2) { return null; }
    return { terms: rows, solution: str(data.solution) };
  }

  function start() {
    var root = document.querySelector("[data-skr-didaktikon-crossword-puzzle]");
    if (!root) { return; }
    function q(name) { return root.querySelector("[data-skr-didaktikon-crossword-puzzle-" + name + "]"); }
    var ext = window.skr.ext.didaktikon;
    var render = ext && ext.crossword && ext.crossword.render;
    if (typeof render !== "function") { return; }

    var store = window.skr.storage;
    var KEY = KEY_PREFIX + location.pathname;
    var PROGRESS = "skr-didaktikon:crossword:" + location.pathname + ":puzzle";

    var data = { terms: [], solution: "" };
    var mode = null;
    var saved = store.get(KEY);
    if (saved && Array.isArray(saved.terms)) {
      data = { terms: rowsOf(saved.terms), solution: str(saved.solution) };
      if (saved.mode === "edit" || saved.mode === "play") { mode = saved.mode; }
    }

    var el = {
      board: q("board"), empty: q("empty"), play: q("play"), viewport: q("viewport"),
      canvas: q("canvas"), footer: q("footer"), zoomIn: q("zoom-in"), zoomOut: q("zoom-out"),
      zoomFit: q("zoom-fit"), editor: q("editor"), rows: q("rows"),
      solution: q("solution"), problems: q("problems"), tools: q("tools"),
      playTools: q("play-tools"), editBar: q("edit-bar"), editMessage: q("edit-message"), help: q("help"),
      helpMenu: q("help-menu"), hintLetter: q("hint-letter"), hintWord: q("hint-word"),
      reveal: q("reveal"), restart: q("restart"), imp: q("import"), edit: q("edit"),
      exp: q("export"), clear: q("clear"), toPlay: q("to-play"),
      importDialog: q("import-dialog"), importForm: q("import-form"), importText: q("import-code"),
      importError: q("import-error"), importCancel: q("import-cancel"), exportBox: q("export-box"),
      splitter: q("splitter"), discard: q("discard"), playClear: q("play-clear"), start: q("start"), startEdit: q("start-edit"), startImport: q("start-import"),
      exportCode: q("export-code"), message: q("message"), clues: q("clues")
    };
    var puzzle = null, built = null, observer = null;

    function save() { store.set(KEY, { terms: data.terms, solution: data.solution, mode: mode }); }

    function list(target, items) {
      if (!target) { return; }
      while (target.firstChild) { target.removeChild(target.firstChild); }
      items.forEach(function (text) {
        var li = document.createElement("li");
        li.textContent = text;
        target.appendChild(li);
      });
    }

    function empty(node) { while (node && node.firstChild) { node.removeChild(node.firstChild); } }

    /* Meldungen stehen beim Bearbeiten in der Fußleiste, sonst in der Spalte. */
    function say(text) {
      [el.message, el.editMessage].forEach(function (m) { if (m) { m.textContent = ""; } });
      var target = mode === "edit" ? el.editMessage : el.message;
      if (target) { target.textContent = text; }
    }

    function ask(title, text, yes) {
      var d = window.skr && window.skr.dialog;
      if (d && typeof d.choose === "function") {
        return d.choose({ title: title, text: text, choices: [{ label: yes, value: true, primary: true }] });
      }
      return Promise.resolve(typeof window.confirm === "function" ? window.confirm(title) : true);
    }

    /* --- Das Rätsel ------------------------------------------------------------------ */
    /* Die Probleme der Eingabe – mit einem Probebau, ob sich das Lösungswort legen lässt. Der
       Probebau bleibt außerhalb der Seite und schreibt nichts. */
    function check() {
      var u = usable(data.terms);
      var problems = u.problems.slice();
      if (u.terms.length >= 2 && data.solution.trim()) {
        var probe = document.createElement("div");
        var info = render(probe, { terms: u.terms, solution: data.solution }, { key: PROGRESS, plain: true });
        if (info && info.solution === false) { problems.push(T("puzzleNoSolution")); }
      }
      list(el.problems, problems);
      return u;
    }

    /* Das Rätsel bauen – mit der Logik des Bausteins, die Hinweise als Text – und seine Teile
       verteilen: das Gitter in die Fläche, Lösungswort, Meldung und Bedienung darunter, die
       Hinweise in die Spalte. Gebaut wird nur, wenn sich die Begriffe geändert haben. */
    function build() {
      var u = usable(data.terms);
      var sig = JSON.stringify([u.terms, data.solution]);
      if (built === sig && puzzle) { return u; }
      built = sig;
      if (observer) { observer.disconnect(); observer = null; }
      empty(el.canvas);
      empty(el.footer);
      empty(el.clues);
      puzzle = null;
      root.classList.remove("skr-didaktikon-crossword-puzzle--solved");
      if (u.terms.length < 2) { return u; }
      puzzle = document.createElement("div");
      puzzle.className = "skr-didaktikon-crossword skr-didaktikon-crossword-puzzle__crossword";
      el.footer.appendChild(puzzle);
      render(puzzle, { terms: u.terms, solution: data.solution }, { key: PROGRESS, plain: true });
      function move(selector, target) {
        var part = puzzle.querySelector(selector);
        if (part && target) { target.appendChild(part); }
      }
      move(".skr-didaktikon-crossword__scroll", el.canvas);
      move(".skr-didaktikon-crossword__clues", el.clues);
      // Die Bedienung des Bausteins bleibt verborgen; Hilfe und Neu beginnen oben rechts lösen
      // ihre Knöpfe aus.
      var actions = puzzle.querySelector(".skr-didaktikon-crossword__actions");
      if (actions) { actions.hidden = true; }
      arrows();
      // Gelöst: der Baustein setzt die Marke an seiner Wurzel – die Fläche leuchtet mit.
      var mark = function () {
        root.classList.toggle("skr-didaktikon-crossword-puzzle--solved", puzzle.classList.contains("skr-didaktikon-crossword--solved"));
      };
      if (typeof window.MutationObserver === "function") {
        observer = new window.MutationObserver(mark);
        observer.observe(puzzle, { attributes: true, attributeFilter: ["class"] });
      }
      mark();
      return u;
    }

    /* Waagerecht und Senkrecht bekommen einen Pfeil vor den Titel. */
    var ARROW = { across: "M4 12h15m-5-5 5 5-5 5", down: "M12 4v15m-5-5 5 5 5-5" };
    function arrows() {
      Array.prototype.forEach.call(el.clues.querySelectorAll("[data-skr-didaktikon-crossword-clues]"), function (ol) {
        var kind = ol.getAttribute("data-skr-didaktikon-crossword-clues");
        var title = ol.parentNode && ol.parentNode.querySelector(".skr-didaktikon-crossword__clue-title");
        if (!title || !ARROW[kind]) { return; }
        var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.setAttribute("aria-hidden", "true");
        svg.setAttribute("class", "skr-didaktikon-crossword-puzzle__arrow");
        var path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute("d", ARROW[kind]);
        svg.appendChild(path);
        title.insertBefore ? title.insertBefore(svg, title.firstChild) : title.appendChild(svg);
      });
    }

    /* Einen Knopf der Bedienung des Bausteins auslösen – `hint` mit Wert oder `reveal`, `reset`. */
    function press(hook, value) {
      if (!puzzle) { return; }
      var b = Array.prototype.filter.call(puzzle.querySelectorAll("[data-skr-didaktikon-crossword-" + hook + "]"), function (x) {
        return value === undefined || x.getAttribute("data-skr-didaktikon-crossword-" + hook) === value;
      })[0];
      if (b) { b.click(); }
    }

    /* --- Zoomen und Verschieben ------------------------------------------------------- */
    var view = { s: 1, x: 0, y: 0, fitted: true };

    function apply() {
      if (!el.canvas) { return; }
      el.canvas.style.transform = "translate(" + view.x.toFixed(1) + "px, " + view.y.toFixed(1) + "px) scale(" + view.s.toFixed(3) + ")";
      if (el.zoomIn) { el.zoomIn.disabled = view.s >= most() - 0.001; }
      if (el.zoomOut) { el.zoomOut.disabled = view.s <= ZOOM_MIN + 0.001; }
    }
    /* Der größte Zoom: so weit, dass ein Feld CELL_MAX Pixel misst. */
    function most() {
      var cell = el.canvas && el.canvas.querySelector(".skr-didaktikon-crossword__cell");
      var w = cell && cell.offsetWidth;
      return w ? Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, CELL_MAX / w)) : ZOOM_MAX;
    }
    function content() {
      var grid = el.canvas && el.canvas.firstChild;
      return { w: (grid && grid.offsetWidth) || 0, h: (grid && grid.offsetHeight) || 0 };
    }
    function frame() {
      return { w: (el.viewport && el.viewport.clientWidth) || 0, h: (el.viewport && el.viewport.clientHeight) || 0 };
    }
    /* Ist das Rätsel kleiner als die Fläche, steht es in der Mitte; sonst bleibt es im Bild. */
    function bound() {
      var c = content(), f = frame(), m = 24;
      var w = c.w * view.s, h = c.h * view.s;
      view.x = w <= f.w ? (f.w - w) / 2 : Math.min(m, Math.max(f.w - w - m, view.x));
      view.y = h <= f.h ? (f.h - h) / 2 : Math.min(m, Math.max(f.h - h - m, view.y));
    }
    function fit() {
      var c = content(), f = frame(), m = 32;
      if (!c.w || !c.h || !f.w || !f.h) { view.s = 1; view.x = 0; view.y = 0; apply(); return; }
      view.s = Math.max(ZOOM_MIN, Math.min(most(), Math.min((f.w - m) / c.w, (f.h - m) / c.h)));
      view.fitted = true;
      bound();
      apply();
    }
    function zoomAt(factor, cx, cy) {
      var f = frame();
      if (cx === undefined) { cx = f.w / 2; cy = f.h / 2; }
      var s = Math.max(ZOOM_MIN, Math.min(most(), view.s * factor));
      view.x = cx - (cx - view.x) * (s / view.s);
      view.y = cy - (cy - view.y) * (s / view.s);
      view.s = s;
      view.fitted = false;
      bound();
      apply();
    }
    function pan(dx, dy) {
      view.x += dx;
      view.y += dy;
      view.fitted = false;
      bound();
      apply();
    }

    if (el.viewport) {
      // Trackpad: zwei Finger verschieben, Kneifen (als Strg + Rad gemeldet) zoomt; das Mausrad
      // verschiebt, mit Strg zoomt es.
      el.viewport.addEventListener("wheel", function (e) {
        if (!puzzle) { return; }
        e.preventDefault();
        if (e.ctrlKey || e.metaKey) {
          var r = el.viewport.getBoundingClientRect();
          zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top);
        } else {
          pan(-e.deltaX, -e.deltaY);
        }
      }, { passive: false });

      // Maus (linke Taste) und Finger: Ziehen verschiebt. Erst ab ein paar Pixeln, damit ein
      // Klick ins Feld ein Klick bleibt; nach dem Ziehen fällt der Klick aus.
      var drag = null, swallow = false;
      el.viewport.addEventListener("pointerdown", function (e) {
        if (!puzzle || e.button !== 0) { return; }
        if (e.target && e.target.closest && e.target.closest(".skr-didaktikon-crossword-puzzle__zoom")) { return; }
        drag = { id: e.pointerId, x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moving: false };
      });
      el.viewport.addEventListener("pointermove", function (e) {
        if (!drag || e.pointerId !== drag.id) { return; }
        var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (!drag.moving) {
          if (Math.abs(dx) + Math.abs(dy) < 5) { return; }
          drag.moving = true;
          root.setAttribute("data-skr-didaktikon-crossword-puzzle-dragging", "");
          if (el.viewport.setPointerCapture) { try { el.viewport.setPointerCapture(e.pointerId); } catch (x) { /* gleich */ } }
        }
        e.preventDefault();
        view.x = drag.vx + dx;
        view.y = drag.vy + dy;
        view.fitted = false;
        bound();
        apply();
      });
      var end = function (e) {
        if (!drag || (e && e.pointerId !== drag.id)) { return; }
        swallow = drag.moving;
        drag = null;
        root.removeAttribute("data-skr-didaktikon-crossword-puzzle-dragging");
      };
      el.viewport.addEventListener("pointerup", end);
      el.viewport.addEventListener("pointercancel", end);
      el.viewport.addEventListener("click", function (e) {
        if (swallow) { swallow = false; e.preventDefault(); e.stopPropagation(); }
      }, true);

      // Ein Feld mit Fokus außerhalb des Bilds rückt herein – etwa beim Tippen am Rand.
      el.viewport.addEventListener("focusin", function (e) {
        var t = e.target;
        if (!t || !t.getBoundingClientRect || !el.viewport.getBoundingClientRect) { return; }
        var r = t.getBoundingClientRect(), v = el.viewport.getBoundingClientRect(), m = 16;
        var dx = 0, dy = 0;
        if (r.left < v.left + m) { dx = v.left + m - r.left; } else if (r.right > v.right - m) { dx = v.right - m - r.right; }
        if (r.top < v.top + m) { dy = v.top + m - r.top; } else if (r.bottom > v.bottom - m) { dy = v.bottom - m - r.bottom; }
        if (dx || dy) { pan(dx, dy); }
      });
    }
    if (el.zoomIn) { el.zoomIn.addEventListener("click", function () { zoomAt(1.25); }); }
    if (el.zoomOut) { el.zoomOut.addEventListener("click", function () { zoomAt(0.8); }); }
    if (el.zoomFit) { el.zoomFit.addEventListener("click", fit); }
    window.addEventListener && window.addEventListener("resize", function () {
      if (mode !== "play" || !puzzle) { return; }
      if (view.fitted) { fit(); } else { bound(); apply(); }
    });

    /* --- Splitter: die Spalte rechts breiter oder schmaler ----------------------------- */
    /* Ziehen mit Maus oder Finger, Pfeiltasten in Schritten von 24 px, Pos1/Ende für die
       Grenzen. Die Breite gilt für alle Kreuzworträtsel der Unterlage und bleibt im Browser. */
    var main = el.splitter && el.splitter.parentNode;
    function limits() {
      var w = (main && main.clientWidth) || 1200;
      return { min: 256, max: Math.max(256, Math.round(w * 0.6)) };
    }
    function width(px, keep) {
      if (!main || !main.style) { return; }
      var l = limits(), v = Math.round(Math.max(l.min, Math.min(l.max, px)));
      main.style.setProperty("--skr-didaktikon-crossword-puzzle-panel", v + "px");
      el.splitter.setAttribute("aria-valuemin", String(l.min));
      el.splitter.setAttribute("aria-valuemax", String(l.max));
      el.splitter.setAttribute("aria-valuenow", String(v));
      if (keep !== false) { store.set(KEY_WIDTH, v); }
      if (mode === "play" && puzzle) { if (view.fitted) { fit(); } else { bound(); apply(); } }
    }
    function current() {
      var panel = root.querySelector(".skr-didaktikon-crossword-puzzle__panel");
      return (panel && panel.offsetWidth) || 0;
    }
    if (el.splitter && main) {
      var savedWidth = store.get(KEY_WIDTH);
      if (typeof savedWidth === "number") { width(savedWidth, false); }
      var resize = null;
      el.splitter.addEventListener("pointerdown", function (e) {
        if (e.button !== 0) { return; }
        e.preventDefault();
        resize = { id: e.pointerId };
        root.setAttribute("data-skr-didaktikon-crossword-puzzle-resizing", "");
        if (el.splitter.setPointerCapture) { try { el.splitter.setPointerCapture(e.pointerId); } catch (x) { /* gleich */ } }
      });
      el.splitter.addEventListener("pointermove", function (e) {
        if (!resize || e.pointerId !== resize.id) { return; }
        var r = main.getBoundingClientRect();
        width(r.right - e.clientX);
      });
      var stop = function (e) {
        if (!resize || (e && e.pointerId !== resize.id)) { return; }
        resize = null;
        root.removeAttribute("data-skr-didaktikon-crossword-puzzle-resizing");
      };
      el.splitter.addEventListener("pointerup", stop);
      el.splitter.addEventListener("pointercancel", stop);
      el.splitter.addEventListener("keydown", function (e) {
        var l = limits(), w = current();
        if (e.key === "ArrowLeft") { width(w + 24); }
        else if (e.key === "ArrowRight") { width(w - 24); }
        else if (e.key === "Home") { width(l.max); }
        else if (e.key === "End") { width(l.min); }
        else { return; }
        e.preventDefault();
      });
      // Doppelklick: zurück zur Vorgabe.
      el.splitter.addEventListener("dblclick", function () {
        main.style.removeProperty && main.style.removeProperty("--skr-didaktikon-crossword-puzzle-panel");
        store.remove(KEY_WIDTH);
        if (mode === "play" && puzzle && view.fitted) { fit(); }
      });
    }

    /* --- Editor ------------------------------------------------------------------------ */
    function read() {
      spare();
      data.terms = Array.prototype.map.call(el.rows.querySelectorAll("[data-skr-didaktikon-crossword-puzzle-row]"), function (li) {
        return { term: li.querySelector("[data-skr-didaktikon-crossword-puzzle-term]").value, clue: li.querySelector("[data-skr-didaktikon-crossword-puzzle-clue]").value };
      });
      data.solution = el.solution.value;
      save();
      check();
    }

    function field(cls, hook, value, label, placeholder) {
      var input = document.createElement("input");
      input.type = "text";
      input.className = "skr-didaktikon-crossword-puzzle__field " + cls;
      input.setAttribute("data-skr-didaktikon-crossword-puzzle-" + hook, "");
      input.setAttribute("autocomplete", "off");
      input.setAttribute("spellcheck", "false");
      input.setAttribute("maxlength", String(MAX_TEXT));
      input.setAttribute("aria-label", label);
      input.setAttribute("placeholder", placeholder);
      input.value = value;
      input.addEventListener("input", read);
      return input;
    }

    function row(r, i) {
      var li = document.createElement("li");
      li.className = "skr-didaktikon-crossword-puzzle__row";
      li.setAttribute("data-skr-didaktikon-crossword-puzzle-row", "");
      li.appendChild(field("skr-didaktikon-crossword-puzzle__term", "term", r.term, T("puzzleTermAria", { number: i + 1 }), T("puzzleTerm")));
      li.appendChild(field("skr-didaktikon-crossword-puzzle__clue", "clue", r.clue, T("puzzleClueAria", { number: i + 1 }), T("puzzleClue")));
      var drop = document.createElement("button");
      drop.type = "button";
      drop.className = "skr-didaktikon-crossword-puzzle__drop";
      drop.textContent = "✕";
      drop.setAttribute("aria-label", T("puzzleRemoveAria", { number: i + 1 }));
      drop.setAttribute("title", T("puzzleRemoveAria", { number: i + 1 }));
      drop.addEventListener("click", function () {
        li.parentNode.removeChild(li);
        read();
        rows();
      });
      li.appendChild(drop);
      return li;
    }

    /* Die Zeilen aus den Daten – mindestens zwei, die letzte immer leer zum Weiterschreiben. */
    function rows() {
      if (!el.rows) { return; }
      empty(el.rows);
      var all = data.terms.slice();
      while (all.length < 2) { all.push({ term: "", clue: "" }); }
      all.forEach(function (r, i) { el.rows.appendChild(row(r, i)); });
      spare();
      el.solution.value = data.solution;
    }

    /* Steht in der letzten Zeile etwas, kommt eine neue leere dazu – einen Knopf dafür gibt es
       nicht. */
    function spare() {
      var all = el.rows.querySelectorAll("[data-skr-didaktikon-crossword-puzzle-row]");
      var last = all[all.length - 1];
      var filled = last && Array.prototype.some.call(last.querySelectorAll("input"), function (i) { return i.value.trim() !== ""; });
      if (!last || filled) { el.rows.appendChild(row({ term: "", clue: "" }, all.length)); }
    }

    /* --- Modi -------------------------------------------------------------------------- */
    /* Der Stand beim Öffnen des Editors – „Änderungen verwerfen“ kehrt zu ihm zurück. */
    var before = null;
    function copy(d) { return { terms: d.terms.map(function (t) { return { term: t.term, clue: t.clue }; }), solution: d.solution }; }
    function sig(d) { return JSON.stringify(usable(d.terms).terms) + "|" + d.solution.trim(); }

    function show(next) {
      if (next === "edit" && mode !== "edit") { before = copy(data); }
      mode = next;
      var play = mode === "play";
      var u = play ? build() : check();
      var ready = play && u.terms.length >= 2;
      el.editor.hidden = play;
      el.play.hidden = !ready;
      el.empty.hidden = true;
      el.start.hidden = !play || ready;
      el.clues.hidden = !ready;
      // Für die Gestaltung: ohne Rätsel ist die Spalte so verborgen wie beim Bearbeiten.
      root.setAttribute("data-skr-didaktikon-crossword-puzzle-mode", play && !ready ? "start" : mode);
      el.playTools.hidden = !play;
      el.editBar.hidden = play;
      if (el.splitter) { el.splitter.hidden = !ready; }
      [el.help, el.restart].forEach(function (b) { b.disabled = !ready; });
      menu(false);
      el.exportBox.hidden = true;
      if (ready) { fit(); }
      save();
      return u;
    }

    /* --- Teilen und Importieren ------------------------------------------------------- */
    function exportCode() {
      var u = usable(data.terms);
      if (u.terms.length < 2) { return null; }
      var out = { solution: data.solution.trim() || undefined, questions: u.terms.map(function (t) { return { clue: t.clue, answer: t.term }; }) };
      return toBase64(JSON.stringify(out));
    }

    /* Kopiert: Der Knopf zeigt kurz „Kopiert!“ mit grünem Haken, dann wieder seine Aufschrift. */
    var copiedTimer = null, exportLabel = null;
    function copiedMark() {
      if (exportLabel === null) { exportLabel = el.exp.textContent; }
      while (el.exp.firstChild) { el.exp.removeChild(el.exp.firstChild); }
      var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("aria-hidden", "true");
      svg.setAttribute("class", "skr-didaktikon-crossword-puzzle__check");
      var path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", "M20 6 9 17l-5-5");
      svg.appendChild(path);
      el.exp.appendChild(svg);
      el.exp.appendChild(document.createTextNode(" " + T("puzzleCopied")));
      el.exp.classList.add("skr-didaktikon-crossword-puzzle__copied");
      if (copiedTimer) { window.clearTimeout(copiedTimer); }
      if (typeof window.setTimeout !== "function") { return; }
      copiedTimer = window.setTimeout(function () {
        copiedTimer = null;
        el.exp.textContent = exportLabel;
        el.exp.classList.remove("skr-didaktikon-crossword-puzzle__copied");
      }, 1800);
    }

    function share() {
      var code = exportCode();
      if (!code) { say(T("puzzleStartTitle")); return Promise.resolve(false); }
      var clip = navigator.clipboard;
      var copied = clip && typeof clip.writeText === "function" ? clip.writeText(code) : Promise.reject(new Error("no clipboard"));
      return copied.then(function () {
        el.exportBox.hidden = true;
        say("");
        copiedMark();
        return true;
      }, function () {
        // Ohne Zwischenablage steht der Code zum Kopieren von Hand da.
        el.exportCode.value = code;
        el.exportBox.hidden = false;
        if (el.exportCode.select) { el.exportCode.focus(); el.exportCode.select(); }
        say(T("puzzleExportManual"));
        return false;
      });
    }

    function importCode(text) {
      var parsed = parse(text);
      if (!parsed) { say(T("puzzleInvalid")); return false; }
      data = parsed;
      built = null;
      rows();
      show("play");
      say(T("puzzleImported", { count: usable(data.terms).terms.length }));
      return true;
    }

    api.exportCode = exportCode;
    api.importCode = importCode;

    rows();
    el.solution.addEventListener("input", read);
    el.edit.addEventListener("click", function () { say(""); show("edit"); });
    el.toPlay.addEventListener("click", function () { say(""); show("play"); });
    el.exp.addEventListener("click", share);

    /* Hilfe: ein kleines Menü mit den Tipps und Auflösen. */
    function menu(on) {
      el.helpMenu.hidden = !on;
      el.help.setAttribute("aria-expanded", on ? "true" : "false");
      if (on) { var first = el.helpMenu.querySelector("button"); if (first) { first.focus(); } }
    }
    el.help.addEventListener("click", function () { menu(el.helpMenu.hidden); });
    [[el.hintLetter, "hint", "letter"], [el.hintWord, "hint", "word"], [el.reveal, "reveal"]].forEach(function (x) {
      x[0].addEventListener("click", function () { menu(false); press(x[1], x[2]); });
    });
    document.addEventListener("click", function (e) {
      if (el.helpMenu.hidden) { return; }
      var t = e.target;
      if (t && t.closest && t.closest("[data-skr-didaktikon-crossword-puzzle-help], [data-skr-didaktikon-crossword-puzzle-help-menu]")) { return; }
      menu(false);
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !el.helpMenu.hidden) { menu(false); el.help.focus(); }
    });
    el.restart.addEventListener("click", function () { press("reset"); });

    /* Code importieren: erst die Rückfrage, dass die aktuellen Fragen verfallen, dann ein kleines
       Fenster mit Eingabefeld. Ein ungültiger Code lässt das Fenster offen. */
    function dialog(on) {
      var d = el.importDialog;
      if (on) {
        el.importText.value = "";
        el.importError.textContent = "";
        if (typeof d.showModal === "function") { d.showModal(); } else { d.setAttribute("open", ""); }
        el.importText.focus();
      } else if (typeof d.close === "function") { d.close(); } else { d.removeAttribute("open"); }
    }
    el.imp.addEventListener("click", function () {
      var sure = usable(data.terms).terms.length
        ? ask(T("puzzleImportTitle"), T("puzzleImportText"), T("puzzleImportContinue"))
        : Promise.resolve(true);
      return sure.then(function (yes) { if (yes === true) { dialog(true); } });
    });
    el.discard.addEventListener("click", function () {
      var changed = before && sig(before) !== sig(data);
      var sure = changed ? ask(T("puzzleDiscardTitle"), T("puzzleDiscardText"), T("puzzleDiscardConfirm")) : Promise.resolve(true);
      return sure.then(function (yes) {
        if (yes !== true) { return; }
        if (changed) { data = copy(before); rows(); }
        say("");
        show("play");
      });
    });
    el.startEdit.addEventListener("click", function () { say(""); show("edit"); });
    el.startImport.addEventListener("click", function () { el.imp.click(); });
    el.importCancel.addEventListener("click", function () { dialog(false); el.imp.focus(); });
    el.importForm.addEventListener("submit", function (e) {
      e.preventDefault();
      var text = el.importText.value;
      if (!parse(text)) { el.importError.textContent = T("puzzleInvalid"); el.importText.focus(); return; }
      dialog(false);
      importCode(text);
    });
    /* Alle Begriffe löschen – beim Bearbeiten in der Fußleiste, im Rätsel als Papierkorb; nach
       der Rückfrage bleibt der Modus, das Rätsel zeigt dann seinen Start. */
    function clearAll() {
      return ask(T("puzzleClearTitle"), T("puzzleClearText"), T("puzzleClear")).then(function (yes) {
        if (yes !== true) { return; }
        data = { terms: [], solution: "" };
        built = null;
        store.remove(PROGRESS);
        rows();
        show(mode);
        say("");
      });
    }
    el.clear.addEventListener("click", clearAll);
    el.playClear.addEventListener("click", clearAll);

    el.tools.hidden = false;
    show(mode || (usable(data.terms).terms.length >= 2 ? "play" : "edit"));
  }

  window.skr.ext.register("didaktikon", function (c) {
    ctx = c;
    window.skr.layouts.define("didaktikon.crossword-puzzle", {
      exportCode: ctx.guard("crossword-puzzle.exportCode", function () { return api.exportCode(); }),
      importCode: ctx.guard("crossword-puzzle.importCode", function (text) { return api.importCode(text); })
    });
    return {};
  });

  if (document.readyState === "loading") { document.addEventListener("DOMContentLoaded", start); }
  else { start(); }
})();
