/* =============================================================================
   Glücksrad – Layout `wheel` (#530)
   -----------------------------------------------------------------------------
   Gehört zu `wheel.css` und `templates/wheel.html`. Das Skriptorium lädt beides auf jeder
   Seite mit `layout: wheel` (extension.yml).

   DIE EINSTELLUNGEN STEHEN IM FRONT MATTER (schemas/wheel.schema.json), gelesen über
   `ctx.page.fields`:

     wheel:
       entries: [Anna, Ben, Clara]   die Einträge; mit `editable` der Anfangsstand
       shuffle: true                 zu Beginn und bei „Neu beginnen“ mischen
       remove: true                  true: der Gezogene fliegt raus · false: er bleibt ·
                                     ohne Angabe: nach jedem Zug fragen
       editable: true                Eingabefeld, eine Zeile je Eintrag

   DER ZUG STEHT VOR DER DREHUNG FEST: Erst wird zufällig ein Eintrag gewählt
   (`crypto.getRandomValues`), dann die Drehung so berechnet, dass der Zeiger rechts auf
   einer zufälligen Stelle in dessen Segment stehen bleibt – nie auf einer Kante. Das Ticken
   folgt dem Segment unter dem Zeiger, Bild für Bild.

   DER TON läuft über Web Audio: ein Klacken je Segment, im Browser gerechnet, und beim Ergebnis
   Applaus – eine Aufnahme unter CC0 (files/sounds/applause.mp3, Herkunft unten beim Ton). Ein
   Kompressor fängt die Spitzen ab; die Lautstärke stellt ein Schieber ein, und der Ton lässt sich
   abschalten. Beides gilt für alle Räder der Unterlage. Zum Ergebnis regnet Konfetti in
   den Farben des Themes (wheel.css), außer bei reduzierter Bewegung.

   DIE LISTE DER EINTRÄGE zeigt, wer schon gezogen ist: durchgestrichen und ausgegraut. Mit
   `editable` liegt sie als Spiegel hinter dem durchsichtigen Eingabefeld, Zeile für Zeile
   deckungsgleich, und scrollt mit ihm; sonst steht sie allein.

   DER ZUSTAND BLEIBT IM BROWSER – über `skr.storage` des Skriptoriums, unter dem Bereich der
   Unterlage, je Seite: Einträge in ihrer Reihenfolge und die entfernten. Ändert die Autorin
   die Einträge im Front Matter, beginnt das Rad neu (Prüfsumme).

   AM OBJEKT DES LAYOUTS (Client-API der Bühne): `skr.layout.spin()`, `shuffle()`,
   `restart()` – steuernd, also hinter `ctx.guard`.
   ============================================================================= */
(function () {
  "use strict";

  var ctx = null;
  /* Die Adresse dieses Skripts – daneben liegen die Klänge (files/sounds/). */
  var SCRIPT = (document.currentScript && document.currentScript.src) || location.href;
  var SVG = "http://www.w3.org/2000/svg";
  var KEY_PREFIX = "skr-didaktikon:wheel:";
  var KEY_SOUND = "skr-didaktikon:wheel-sound";
  var KEY_VOLUME = "skr-didaktikon:wheel-volume";
  var api = { spin: function () {}, shuffle: function () {}, restart: function () {} };

  function T(key, values) { return ctx ? ctx.text(key, values) : key; }

  function settings() {
    var f = ctx && ctx.page && ctx.page.fields;
    return (f && f.wheel) || {};
  }

  function clean(list) {
    return (Array.isArray(list) ? list : []).map(function (e) { return String(e).trim(); })
      .filter(function (e) { return e.length > 0; });
  }

  function checksum(text) {
    var h = 5381;
    for (var i = 0; i < text.length; i++) { h = ((h << 5) + h + text.charCodeAt(i)) | 0; }
    return (h >>> 0).toString(36);
  }

  /* Eine Zufallszahl in [0, 1) – aus der Kryptografie des Browsers, wo es sie gibt. */
  function random() {
    var c = window.crypto;
    if (c && typeof c.getRandomValues === "function") {
      var a = new Uint32Array(1);
      c.getRandomValues(a);
      return a[0] / 4294967296;
    }
    return Math.random();
  }

  function shuffled(list) {
    var a = list.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  /* Die Einträge im Rad: alle, abzüglich der entfernten – je Name so oft, wie er entfernt ist. */
  function remaining(entries, removed) {
    var left = {};
    removed.forEach(function (r) { left[r] = (left[r] || 0) + 1; });
    return entries.filter(function (e) {
      if (left[e]) { left[e]--; return false; }
      return true;
    });
  }

  /* Die entfernten, soweit es sie unter den Einträgen noch gibt. */
  function stillThere(entries, removed) {
    var count = {};
    entries.forEach(function (e) { count[e] = (count[e] || 0) + 1; });
    return removed.filter(function (r) {
      if (count[r]) { count[r]--; return true; }
      return false;
    });
  }

  function norm(deg) { return ((deg % 360) + 360) % 360; }

  /* Das Segment unter dem Zeiger (rechts, bei 0°) bei der Drehung `rotation`. */
  function segmentAt(rotation, count) {
    if (count < 1) { return -1; }
    return Math.min(count - 1, Math.floor(norm(-rotation) / (360 / count)));
  }

  /* Die Enddrehung: von `from` aus `turns` volle Runden, dann so weit, dass der Zeiger bei
     `offset` (0…1) im Segment `index` steht. */
  function target(from, index, count, offset, turns) {
    var seg = 360 / count;
    return from + turns * 360 + norm(-(index + offset) * seg - from);
  }

  function ease(t) { return 1 - Math.pow(1 - t, 3); }

  /* --- Ton ------------------------------------------------------------------ */
  /* Das Klacken wird einmal in einen Puffer gerechnet, der Applaus einmal geladen; danach werden
     sie nur noch abgespielt. Alles läuft über einen gemeinsamen Ausgang: ein sanfter Kompressor,
     danach die Lautstärke des Schiebers. */
  var audio = null, out = null, master = null, level = 0.8;
  function loudness(v) {
    level = Math.max(0, Math.min(1, v));
    if (master) { master.gain.value = 2.5 * level; }
  }
  function context() {
    var C = window.AudioContext || window.webkitAudioContext;
    if (!C) { return null; }
    try {
      if (!audio) {
        audio = new C();
        out = audio.destination;
        if (audio.createDynamicsCompressor) {
          var comp = audio.createDynamicsCompressor();
          comp.threshold.value = -14;
          comp.knee.value = 10;
          comp.ratio.value = 4;
          comp.attack.value = 0.005;
          comp.release.value = 0.25;
          master = audio.createGain();
          master.gain.value = 2.5 * level;
          comp.connect(master);
          master.connect(audio.destination);
          out = comp;
        }
      }
      if (audio.state === "suspended" && audio.resume) { audio.resume(); }
    } catch (e) { return null; }
    return audio;
  }

  function bandpass(sr, f0, Q) {
    var w0 = 2 * Math.PI * f0 / sr, alpha = Math.sin(w0) / (2 * Q), a0 = 1 + alpha;
    return { b0: alpha / a0, b2: -alpha / a0, a1: -2 * Math.cos(w0) / a0, a2: (1 - alpha) / a0 };
  }

  /* Auf einen Mittelwert bringen und weich begrenzen: laut, ohne harte Spitzen. */
  function loud(channels, rms) {
    var sum = 0, count = 0;
    channels.forEach(function (c) { for (var i = 0; i < c.length; i++) { sum += c[i] * c[i]; count++; } });
    var g = sum > 0 ? rms / Math.sqrt(sum / count) : 1;
    channels.forEach(function (c) { for (var i = 0; i < c.length; i++) { c[i] = Math.tanh(c[i] * g); } });
  }

  /* Das Klacken beim Weiterdrehen: ein kurzer, heller Anschlag an einem Holzstift und ein
     gedämpfter Körper darunter – kein Piepton. */
  function tickSamples(sr) {
    var length = Math.floor(sr * 0.05), data = new Float32Array(length);
    var f = bandpass(sr, 2400, 1.1), x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (var i = 0; i < length; i++) {
      var t = i / sr;
      var x = (Math.random() * 2 - 1) * Math.exp(-t / 0.0025);
      var y = f.b0 * x + f.b2 * x2 - f.a1 * y1 - f.a2 * y2;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      data[i] = 2.2 * y + 0.5 * Math.sin(2 * Math.PI * 520 * t) * Math.exp(-t / 0.012);
    }
    loud([data], 0.25);
    return data;
  }

  var buffers = {};
  function buffer(a, name, make) {
    if (!buffers[name]) {
      var channels = make(a.sampleRate);
      if (!(channels instanceof Array)) { channels = [channels]; }
      var b = a.createBuffer(channels.length, channels[0].length, a.sampleRate);
      channels.forEach(function (c, i) { b.getChannelData(i).set(c); });
      buffers[name] = b;
    }
    return buffers[name];
  }
  function play(name, make, volume, delay) {
    var a = context();
    if (!a || !a.createBuffer) { return; }
    try {
      var src = a.createBufferSource(), g = a.createGain();
      src.buffer = buffer(a, name, make);
      g.gain.value = volume;
      src.connect(g);
      g.connect(out);
      src.start(a.currentTime + (delay || 0));
    } catch (e) { /* ohne Ton weiter */ }
  }
  function tick() { play("tick", tickSamples, 0.7); }

  /* Der Applaus ist eine Aufnahme: rund 40 Menschen, von BigSoundBank (LaSonotheque), Nr. 3518
     „Applause from 40 people 2“, CC0 (https://bigsoundbank.com/applause-from-40-people-2-s3518.html),
     auf gut fünf Sekunden gekürzt, mit Ausklingen und normalisierter Lautheit. Sie liegt neben
     diesem Skript (files/sounds/applause.mp3) und wird vor der ersten Drehung geladen. */
  var APPLAUSE = (function () {
    try { return new URL("sounds/applause.mp3", SCRIPT).href; } catch (e) { return null; }
  })();
  var clapping = null, loading = null;
  function loadApplause(a) {
    if (clapping || loading || !APPLAUSE || typeof window.fetch !== "function") { return; }
    loading = window.fetch(APPLAUSE)
      .then(function (r) { if (!r.ok) { throw new Error(String(r.status)); } return r.arrayBuffer(); })
      .then(function (data) {
        // decodeAudioData gibt es als Promise und, in älteren Browsern, nur mit Rückruf.
        return new Promise(function (resolve, reject) {
          var p = a.decodeAudioData(data, resolve, reject);
          if (p && typeof p.then === "function") { p.then(resolve, reject); }
        });
      })
      .then(function (b) { clapping = b; }, function () { loading = null; });
  }
  function applause() {
    var a = context();
    if (!a) { return; }
    function go() {
      if (!clapping) { return; }
      try {
        var src = a.createBufferSource(), g = a.createGain();
        src.buffer = clapping;
        g.gain.value = 1;
        src.connect(g);
        g.connect(out);
        src.start(a.currentTime + 0.02);
      } catch (e) { /* ohne Ton weiter */ }
    }
    if (clapping) { go(); return; }
    loadApplause(a);
    if (loading) { loading.then(go); }
  }
  /* Vor der Drehung laden und rechnen, damit der Applaus pünktlich kommt. */
  function prepare() {
    var a = context();
    if (!a || !a.createBuffer) { return; }
    try { buffer(a, "tick", tickSamples); } catch (e) { /* ohne Ton */ }
    loadApplause(a);
  }

  /* --- Konfetti ------------------------------------------------------------------ */
  /* Ein Regen aus Schnipseln über die ganze Fläche: Elemente mit Farbklassen aus wheel.css,
     bewegt Bild für Bild, nach gut drei Sekunden wieder entfernt. */
  function confetti() {
    var body = document.body;
    if (!body) { return; }
    var layer = document.createElement("div");
    layer.className = "skr-didaktikon-wheel__confetti";
    layer.setAttribute("aria-hidden", "true");
    var w = window.innerWidth || 1200, h = window.innerHeight || 800;
    var bits = [];
    for (var i = 0; i < 160; i++) {
      var e = document.createElement("span");
      e.className = "skr-didaktikon-wheel__bit skr-didaktikon-wheel__bit--" + (1 + (i % 6)) + (i % 3 === 0 ? " skr-didaktikon-wheel__bit--round" : "");
      layer.appendChild(e);
      bits.push({
        e: e, x: random() * w, y: -20 - random() * h * 0.6,
        vx: (random() - 0.5) * 120, vy: 140 + random() * 220,
        r: random() * 360, vr: (random() - 0.5) * 720,
        sway: random() * Math.PI * 2, swing: 20 + random() * 40
      });
    }
    body.appendChild(layer);
    var last = null, age = 0, LIFE = 3400;
    function frame(now) {
      if (last === null) { last = now; }
      var dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      age += dt * 1000;
      var fade = age > LIFE - 600 ? Math.max(0, (LIFE - age) / 600) : 1;
      bits.forEach(function (b) {
        b.vy += 60 * dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.r += b.vr * dt;
        var x = b.x + Math.sin(b.sway + age / 300) * b.swing;
        b.e.style.transform = "translate(" + x.toFixed(1) + "px," + b.y.toFixed(1) + "px) rotate(" + b.r.toFixed(0) + "deg) rotateX(" + (age / 4 + b.sway * 57).toFixed(0) + "deg)";
        b.e.style.opacity = String(fade);
      });
      if (age < LIFE) { window.requestAnimationFrame(frame); return; }
      if (layer.parentNode) { layer.parentNode.removeChild(layer); }
    }
    window.requestAnimationFrame(frame);
  }

  /* --- Das Rad ---------------------------------------------------------------- */
  function start() {
    var root = document.querySelector("[data-skr-didaktikon-wheel]");
    if (!root) { return; }
    function q(name) { return root.querySelector("[data-skr-didaktikon-wheel-" + name + "]"); }

    var s = settings();
    var editable = s.editable === true;
    var mode = s.remove === true ? "remove" : s.remove === false ? "keep" : "ask";
    var preset = clean(s.entries);
    var store = window.skr.storage;
    var KEY = KEY_PREFIX + location.pathname;
    var H = checksum(JSON.stringify([preset, editable, s.shuffle === true]));

    var entries, removed;
    var saved = store.get(KEY);
    if (saved && saved.h === H && Array.isArray(saved.entries)) {
      entries = clean(saved.entries);
      removed = stillThere(entries, clean(saved.removed));
    } else {
      entries = s.shuffle === true ? shuffled(preset) : preset.slice();
      removed = [];
    }
    var sound = store.get(KEY_SOUND) !== false;
    var savedVolume = store.get(KEY_VOLUME);
    loudness(typeof savedVolume === "number" ? savedVolume : 0.8);

    var el = {
      disc: q("disc"), spin: q("spin"), result: q("result"), input: q("entries"),
      list: q("list"), tools: q("tools"), shuffle: q("shuffle"), restart: q("restart"),
      clear: q("clear"), sound: q("sound"), volumePanel: q("volume-panel"),
      volume: q("volume"), mute: q("mute")
    };
    /* Der Drehstand bleibt mit dem Zustand; ohne ihn steht der Zeiger mitten im ersten Segment. */
    var count0 = remaining(entries, removed).length;
    var rotation = saved && saved.h === H && typeof saved.rotation === "number" ? norm(saved.rotation) : (count0 ? norm(-180 / count0) : 0);
    var spinning = false, pending = null, highlight = null;

    function save() { store.set(KEY, { h: H, entries: entries, removed: removed, rotation: rotation }); }

    /* Das Rad als SVG: eine Scheibe, darauf der Rotor mit durchscheinenden Segmenten in Farben
       des Themes (wheel.css), darüber ein leuchtender Rand und ein Glanz, der nicht mitdreht;
       Nabe in der Mitte, Zeiger rechts außerhalb des Rotors. */
    function shape(tag, cls, attrs) {
      var e = document.createElementNS(SVG, tag);
      if (cls) { e.setAttribute("class", cls); }
      Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); });
      return e;
    }
    var svg = shape("svg", "skr-didaktikon-wheel__svg", { viewBox: "-112 -112 224 224", role: "img" });
    var defs = shape("defs");
    var shineId = "skr-didaktikon-wheel-shine";
    var gradient = shape("radialGradient", null, { id: shineId, cx: "0.3", cy: "0.22", r: "0.75" });
    gradient.appendChild(shape("stop", "skr-didaktikon-wheel__shine-stop--from", { offset: "0" }));
    gradient.appendChild(shape("stop", "skr-didaktikon-wheel__shine-stop--to", { offset: "0.6" }));
    defs.appendChild(gradient);
    /* Glow: die Form in ihrer eigenen Farbe weichgezeichnet darunter – gleich, wie das Theme
       seinen Akzent schreibt. */
    var glowId = "skr-didaktikon-wheel-glow";
    var glow = shape("filter", null, { id: glowId, x: "-50%", y: "-50%", width: "200%", height: "200%" });
    glow.appendChild(shape("feGaussianBlur", null, { "in": "SourceGraphic", stdDeviation: "2.4", result: "blur" }));
    var merge = shape("feMerge");
    ["blur", "blur", "SourceGraphic"].forEach(function (n) { merge.appendChild(shape("feMergeNode", null, { "in": n })); });
    glow.appendChild(merge);
    defs.appendChild(glow);
    var GLOW = "url(#" + glowId + ")";
    svg.appendChild(defs);
    svg.appendChild(shape("circle", "skr-didaktikon-wheel__base", { r: "100" }));
    /* Zwei Ebenen drehen mit: Segmente unter dem Glanz, Beschriftung darüber – so bleibt sie klar. */
    var rotor = shape("g", "skr-didaktikon-wheel__rotor");
    svg.appendChild(rotor);
    svg.appendChild(shape("circle", "skr-didaktikon-wheel__shine", { r: "100", fill: "url(#" + shineId + ")" }));
    var labels = shape("g", "skr-didaktikon-wheel__labels");
    svg.appendChild(labels);
    svg.appendChild(shape("circle", "skr-didaktikon-wheel__rim", { r: "101", filter: GLOW }));
    var hub = document.createElementNS(SVG, "circle");
    hub.setAttribute("class", "skr-didaktikon-wheel__hub");
    hub.setAttribute("r", "13");
    hub.setAttribute("filter", GLOW);
    svg.appendChild(hub);
    var pointer = shape("path", "skr-didaktikon-wheel__pointer", { d: "M 92 0 L 108 -9 L 108 9 Z", filter: GLOW });
    svg.appendChild(pointer);
    var message = document.createElementNS(SVG, "text");
    message.setAttribute("class", "skr-didaktikon-wheel__message");
    message.setAttribute("text-anchor", "middle");
    message.setAttribute("y", "-24");
    svg.appendChild(message);

    var fallback = q("fallback");
    if (fallback && fallback.parentNode) { fallback.parentNode.removeChild(fallback); }
    el.disc.appendChild(svg);

    function turn() {
      var t = "rotate(" + rotation.toFixed(3) + ")";
      rotor.setAttribute("transform", t);
      labels.setAttribute("transform", t);
    }

    function tone(i, count) {
      // Vier Töne im Wechsel; der letzte stößt nie mit demselben Ton an den ersten.
      if (count > 1 && i === count - 1 && count % 4 === 1) { return 2; }
      return (i % 4) + 1;
    }

    function point(deg, r) {
      var a = deg * Math.PI / 180;
      return (r * Math.cos(a)).toFixed(3) + " " + (r * Math.sin(a)).toFixed(3);
    }

    function label(text, max) {
      return text.length > max ? text.slice(0, max - 1) + "…" : text;
    }

    function draw() {
      var list = remaining(entries, removed);
      var n = list.length;
      while (rotor.firstChild) { rotor.removeChild(rotor.firstChild); }
      while (labels.firstChild) { labels.removeChild(labels.firstChild); }
      var seg = n ? 360 / n : 360;
      var chord = n > 1 ? 2 * 62 * Math.sin(Math.PI / n) : 60;
      var size = Math.max(3.2, Math.min(10, chord * 0.6));
      var max = Math.max(6, Math.round(72 / (size * 0.58)));
      var lit = highlight === null ? -1 : list.indexOf(highlight);
      var top = null;
      list.forEach(function (name, i) {
        var piece;
        if (n === 1) {
          piece = document.createElementNS(SVG, "circle");
          piece.setAttribute("r", "100");
        } else {
          piece = document.createElementNS(SVG, "path");
          var large = seg > 180 ? 1 : 0;
          piece.setAttribute("d", "M 0 0 L " + point(i * seg, 100) + " A 100 100 0 " + large + " 1 " + point((i + 1) * seg, 100) + " Z");
        }
        piece.setAttribute("class", "skr-didaktikon-wheel__segment skr-didaktikon-wheel__segment--" + tone(i, n) + (i === lit ? " skr-didaktikon-wheel__segment--winner" : ""));
        rotor.appendChild(piece);
        var text = document.createElementNS(SVG, "text");
        text.setAttribute("class", "skr-didaktikon-wheel__name" + (i === lit ? " skr-didaktikon-wheel__name--winner" : ""));
        text.setAttribute("transform", "rotate(" + ((i + 0.5) * seg).toFixed(3) + ")");
        text.setAttribute("x", "86");
        text.setAttribute("y", "0");
        text.setAttribute("text-anchor", "end");
        text.setAttribute("dominant-baseline", "central");
        text.setAttribute("font-size", size.toFixed(2));
        text.textContent = label(name, max);
        labels.appendChild(text);
        if (i === lit) { top = piece; piece.setAttribute("filter", GLOW); }
      });
      // Das leuchtende Segment zuletzt, damit sein Schein über den Nachbarn liegt.
      if (top) { rotor.appendChild(top); }
      if (!n) {
        // Ohne Einträge bleibt die Form des Rads als leere Scheibe.
        var empty = document.createElementNS(SVG, "circle");
        empty.setAttribute("class", "skr-didaktikon-wheel__segment skr-didaktikon-wheel__segment--empty");
        empty.setAttribute("r", "100");
        rotor.appendChild(empty);
      }
      turn();
      svg.setAttribute("aria-label", T("wheelLabel", { count: n }));
      message.textContent = n ? "" : (entries.length ? T("wheelAllDrawn") : T("wheelEmpty"));
      el.spin.disabled = n === 0 || spinning;
      el.shuffle.disabled = spinning || entries.length < 2;
      el.restart.disabled = spinning || removed.length === 0;
      if (el.clear) { el.clear.disabled = spinning || entries.length === 0; }
      lines();
      return list;
    }

    /* Die Liste der Einträge, die gezogenen durchgestrichen – je Name so oft, wie er entfernt
       ist, von oben nach unten. Mit Eingabefeld spiegelt sie dessen Text Zeile für Zeile, auch
       leere Zeilen und Leerzeichen, damit sie deckungsgleich darunter liegt. */
    function lines() {
      if (!el.list) { return; }
      var left = {};
      removed.forEach(function (r) { left[r] = (left[r] || 0) + 1; });
      function drawn(name) {
        if (!name || !left[name]) { return false; }
        left[name]--;
        return true;
      }
      while (el.list.firstChild) { el.list.removeChild(el.list.firstChild); }
      if (el.input) {
        var rows = el.input.value.split("\n");
        rows.forEach(function (row, i) {
          var span = document.createElement("span");
          span.className = "skr-didaktikon-wheel__line" + (drawn(row.trim()) ? " skr-didaktikon-wheel__line--drawn" : "");
          span.textContent = row;
          el.list.appendChild(span);
          // Ein Umbruch nach jeder Zeile; nach der letzten ein Leerzeichen, das ihn trägt.
          el.list.appendChild(document.createTextNode(i < rows.length - 1 ? "\n" : "\n "));
        });
        el.list.scrollTop = el.input.scrollTop;
        return;
      }
      var ol = document.createElement("ol");
      ol.className = "skr-didaktikon-wheel__items";
      entries.forEach(function (name) {
        var li = document.createElement("li");
        var gone = drawn(name);
        li.className = "skr-didaktikon-wheel__line" + (gone ? " skr-didaktikon-wheel__line--drawn" : "");
        li.textContent = name;
        if (gone) {
          // Für Screenreader: Durchstreichen allein sagt nichts.
          var mark = document.createElement("span");
          mark.className = "skr-visually-hidden";
          mark.textContent = " – " + T("wheelDrawnMark");
          li.appendChild(mark);
        }
        ol.appendChild(li);
      });
      el.list.appendChild(ol);
    }

    function showSound() {
      var audible = sound && level > 0;
      if (audible) { el.sound.setAttribute("data-skr-didaktikon-wheel-audible", ""); }
      else { el.sound.removeAttribute("data-skr-didaktikon-wheel-audible"); }
      el.sound.setAttribute("title", T("wheelSound") + " – " + (sound ? Math.round(level * 100) + " %" : T("wheelSoundOff")));
      if (el.mute) {
        el.mute.setAttribute("aria-pressed", sound ? "false" : "true");
        el.mute.textContent = sound ? T("wheelSoundOff") : T("wheelSoundOn");
      }
      if (el.volume) {
        el.volume.value = String(Math.round(level * 100));
        el.volume.disabled = !sound;
        el.volume.setAttribute("aria-valuetext", Math.round(level * 100) + " %");
      }
    }

    function clearResult() {
      stopFlash();
      pending = null;
      highlight = null;
      el.result.hidden = true;
      while (el.result.firstChild) { el.result.removeChild(el.result.firstChild); }
    }

    function remove(name) {
      removed.push(name);
      save();
      draw();
    }

    function button(text, primary, handler) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "skr-btn " + (primary ? "skr-btn--primary" : "skr-btn--ghost");
      b.textContent = text;
      b.addEventListener("click", handler);
      return b;
    }

    /* Ein Hinweis nach dem Zug („… bleibt im Rad“, „… ist aus dem Rad“): blendet weich ein und
       steht kurz; dann blendet die ganze Karte mit dem Namen zügig aus (wheel.css). Fragt das
       Rad nach, bleibt die Karte bis zur Antwort stehen. */
    var flashTimer = null, LEAVE = 350;
    function stopFlash() {
      if (flashTimer) { window.clearTimeout(flashTimer); flashTimer = null; }
      el.result.classList.remove("skr-didaktikon-wheel__result--leaving");
    }
    function flash(note, text) {
      if (!note) { return; }
      stopFlash();
      note.textContent = text;
      note.classList.remove("skr-didaktikon-wheel__note--flash");
      void note.offsetWidth; // die Animation von vorn
      note.classList.add("skr-didaktikon-wheel__note--flash");
      if (typeof window.setTimeout !== "function") { return; }
      flashTimer = window.setTimeout(function () {
        el.result.classList.add("skr-didaktikon-wheel__result--leaving");
        flashTimer = window.setTimeout(function () {
          flashTimer = null;
          el.result.classList.remove("skr-didaktikon-wheel__result--leaving");
          el.result.hidden = true;
          while (el.result.firstChild) { el.result.removeChild(el.result.firstChild); }
        }, REDUCED ? 0 : LEAVE);
      }, 2200);
    }

    function result(name) {
      clearResult();
      var title = document.createElement("p");
      title.className = "skr-didaktikon-wheel__winner";
      title.textContent = name;
      el.result.appendChild(title);
      var note = document.createElement("p");
      note.className = "skr-didaktikon-wheel__note";
      el.result.appendChild(note);
      if (mode === "remove") {
        remove(name);
        flash(note, T("wheelRemoved", { entry: name }));
      } else if (mode === "ask") {
        pending = name;
        var bar = document.createElement("div");
        bar.className = "skr-didaktikon-wheel__decide";
        var keep = button(T("wheelKeep"), false, function () { decide(false); });
        var drop = button(T("wheelRemove"), true, function () { decide(true); });
        bar.appendChild(drop);
        bar.appendChild(keep);
        el.result.appendChild(bar);
        note.textContent = T("wheelDecide");
      } else {
        flash(note, T("wheelResult", { entry: name }));
      }
      el.result.hidden = false;
      if (mode === "ask") { el.result.querySelector("button").focus(); }
    }

    function decide(drop) {
      if (pending === null) { return; }
      var name = pending;
      pending = null;
      var bar = el.result.querySelector(".skr-didaktikon-wheel__decide");
      if (bar && bar.parentNode) { bar.parentNode.removeChild(bar); }
      var note = el.result.querySelector(".skr-didaktikon-wheel__note");
      if (drop) {
        remove(name);
        flash(note, T("wheelRemoved", { entry: name }));
      } else {
        flash(note, T("wheelKept", { entry: name }));
      }
      el.spin.focus();
    }

    var REDUCED = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

    function spin() {
      if (spinning) { return; }
      if (pending !== null) { decide(false); }
      var list = remaining(entries, removed);
      if (!list.length) { return; }
      clearResult();
      var index = Math.floor(random() * list.length);
      var from = rotation;
      var to = target(from, index, list.length, 0.15 + random() * 0.7, REDUCED ? 1 : 5 + Math.floor(random() * 3));
      var duration = REDUCED ? 900 : 4200 + random() * 1600;
      var began = null;
      var last = segmentAt(from, list.length);
      spinning = true;
      root.setAttribute("data-skr-didaktikon-wheel-spinning", "");
      if (el.input) { el.input.readOnly = true; }
      draw();
      if (sound) { prepare(); }
      function frame(now) {
        if (began === null) { began = now; }
        var t = Math.min(1, (now - began) / duration);
        rotation = from + (to - from) * ease(t);
        turn();
        var at = segmentAt(rotation, list.length);
        if (at !== last) { last = at; if (sound) { tick(); } }
        if (t < 1) { window.requestAnimationFrame(frame); return; }
        rotation = norm(to);
        spinning = false;
        save();
        root.removeAttribute("data-skr-didaktikon-wheel-spinning");
        if (el.input) { el.input.readOnly = false; }
        var won = list[segmentAt(rotation, list.length)];
        if (sound) { applause(); }
        if (!REDUCED) { confetti(); }
        result(won);
        highlight = won;
        draw();
      }
      window.requestAnimationFrame(frame);
    }

    function shuffle() {
      if (spinning || entries.length < 2) { return; }
      entries = shuffled(entries);
      if (el.input) { el.input.value = entries.join("\n"); }
      save();
      draw();
    }

    function restart() {
      if (spinning) { return; }
      clearResult();
      removed = [];
      if (s.shuffle === true) { entries = shuffled(entries); }
      if (el.input) { el.input.value = entries.join("\n"); }
      save();
      draw();
    }

    function ask(title, text, yes) {
      var d = window.skr && window.skr.dialog;
      if (d && typeof d.choose === "function") {
        return d.choose({ title: title, text: text, choices: [{ label: yes, value: true, primary: true }] });
      }
      return Promise.resolve(typeof window.confirm === "function" ? window.confirm(title) : true);
    }

    /* Leeren: alle Einträge weg, nach Rückfrage – nur mit Eingabefeld. */
    function clear() {
      if (spinning || !el.input || entries.length === 0) { return Promise.resolve(false); }
      return ask(T("wheelClearTitle"), T("wheelClearText"), T("wheelClear")).then(function (yes) {
        if (yes !== true) { return false; }
        clearResult();
        entries = [];
        removed = [];
        el.input.value = "";
        save();
        draw();
        el.input.focus();
        return true;
      });
    }

    api.spin = spin;
    api.shuffle = shuffle;
    api.restart = restart;

    if (el.input) {
      el.input.value = entries.join("\n");
      el.input.addEventListener("input", function () {
        entries = clean(el.input.value.split("\n"));
        removed = stillThere(entries, removed);
        if (pending !== null && remaining(entries, removed).indexOf(pending) < 0) { clearResult(); }
        save();
        draw();
      });
      if (el.list && el.list.parentNode) { el.list.parentNode.classList.add("skr-didaktikon-wheel__field--mirrored"); }
      el.input.addEventListener("scroll", function () { if (el.list) { el.list.scrollTop = el.input.scrollTop; } });
    }
    el.spin.addEventListener("click", spin);
    el.disc.addEventListener("click", spin);
    el.shuffle.addEventListener("click", shuffle);
    el.restart.addEventListener("click", restart);
    if (el.clear) { el.clear.addEventListener("click", clear); }
    /* Der Lautsprecher öffnet den Schieber; Escape und ein Klick daneben schließen ihn. */
    function volumeOpen(on) {
      if (!el.volumePanel) { return; }
      el.volumePanel.hidden = !on;
      el.sound.setAttribute("aria-expanded", on ? "true" : "false");
    }
    el.sound.addEventListener("click", function () {
      if (!el.volumePanel) { sound = !sound; store.set(KEY_SOUND, sound); showSound(); return; }
      volumeOpen(el.volumePanel.hidden);
      if (!el.volumePanel.hidden && el.volume && !el.volume.disabled) { el.volume.focus(); }
    });
    if (el.mute) {
      el.mute.addEventListener("click", function () {
        sound = !sound;
        store.set(KEY_SOUND, sound);
        showSound();
      });
    }
    if (el.volume) {
      el.volume.addEventListener("input", function () {
        loudness(Number(el.volume.value) / 100);
        store.set(KEY_VOLUME, level);
        showSound();
      });
      // Zur Probe ein Klick in der neuen Lautstärke, wenn der Schieber losgelassen wird.
      el.volume.addEventListener("change", function () { if (sound) { tick(); } });
    }
    document.addEventListener("click", function (e) {
      if (!el.volumePanel || el.volumePanel.hidden) { return; }
      var t = e.target;
      if (t && t.closest && t.closest("[data-skr-didaktikon-wheel-sound], [data-skr-didaktikon-wheel-volume-panel]")) { return; }
      volumeOpen(false);
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && el.volumePanel && !el.volumePanel.hidden) { volumeOpen(false); el.sound.focus(); }
    });
    /* Die Leertaste dreht, solange der Fokus nicht in einem Feld oder auf einem Knopf steht. */
    document.addEventListener("keydown", function (e) {
      if (e.key !== " " || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) { return; }
      var t = e.target;
      if (t && t.closest && t.closest("input, textarea, select, button, a, [contenteditable], dialog")) { return; }
      e.preventDefault();
      spin();
    });

    el.spin.hidden = false;
    el.tools.hidden = false;
    showSound();
    draw();
  }

  window.skr.ext.register("didaktikon", function (c) {
    ctx = c;
    var methods = {};
    ["spin", "shuffle", "restart"].forEach(function (k) {
      methods[k] = ctx.guard("wheel." + k, function () { api[k](); });
    });
    window.skr.layouts.define("didaktikon.wheel", methods);
    return {};
  });

  if (document.readyState === "loading") { document.addEventListener("DOMContentLoaded", start); }
  else { start(); }
})();
