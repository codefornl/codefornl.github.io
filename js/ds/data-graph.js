/*
 * Code for NL design system: organism data-graph (_includes/ds/organisms/data-graph.html)
 *
 * Verkenner van de open data als bol, in de stijl van de netwerk-illustratie (atom network): platte
 * bolletjes in de merkkleuren met grijze staafjes ertussen. Haalt de JSON-exports op (data-sources op
 * het element) en bouwt daaruit alle dingen en verbindingen via de verwijzingen tussen datasets (zie
 * /data/model/). Alles staat tegelijk op een bol: wat met elkaar verbonden is, ligt dicht bij elkaar
 * (krachtenmodel op het boloppervlak, altijd dezelfde uitkomst). Klik op een bolletje en de bol draait
 * het naar voren; zijn buren trekken in een ring eromheen, hun
 * buren in een tweede ring (bij een kanaal dus de dienst of het netwerk), en de rest gaat naar achteren. Slepen of pijltjestoetsen draaien de bol, scrollen of
 * de knoppen zoomen. Het paneel ernaast toont hetzelfde als tekst en is het toegankelijke alternatief.
 * Adres: #<type>:<id>, bijvoorbeeld #community:code-for-nl. Met ?willekeurig in het adres opent de pagina
 * elke keer bij een ander ding, handig om de data langs te lopen en aan te vullen. Veiligheid: alle tekst uit de data gaat via
 * textContent.
 */
(function () {
  "use strict";

  var SVGNS = "http://www.w3.org/2000/svg";
  var REDUCED = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* Soorten dingen: dataset, naam (nl) en kleur (zoals de illustratie). */
  var TYPES = {
    community:    { set: "communities",   nl: "Community",   color: "primary" },
    channel:      { set: "channels",      nl: "Kanaal",      color: "highlight" },
    platform:     { set: "platforms",     nl: "Platform",    color: "secondary" },
    codebase:     { set: "codebases",     nl: "Codebase",    color: "text" },
    network:      { set: "networks",      nl: "Netwerk",     color: "open" },
    commons:      { set: "commons",       nl: "Digital commons", color: "open-text" },
    event:        { set: "events",        nl: "Event",       color: "open-primary" }
  };

  /* Verwijzingen: [van-soort, veld, naar-soort, zin vanaf van, zin vanaf naar]. Staat de soort in de
     verwijzing zelf (commons:x, community:y), dan gaat die voor. */
  var REFS = [
    ["community", "part_of", "community", "hoort bij", "heeft als onderdeel"],
    ["community", "member_of", "community", "lid van", "heeft als lid"],
    ["community", "follows", "community", "zet het werk voort van", "wordt voortgezet door"],
    ["community", "about", "platform", "community rond", "heeft community"],
    ["channel", "community", "community", "kanaal van", "heeft kanaal"],
    ["channel", "platform", "platform", "staat op", "heeft kanaal"],
    ["channel", "network", "network", "in", "heeft kanaal"],
    ["channel", "codebase", "codebase", "draait op", "heeft kanaal"],
    ["platform", "member_of", "community", "lid van", "heeft als lid"],
    ["platform", "codebase", "codebase", "instantie van", "heeft als instantie"],
    ["platform", "network", "network", "hoort bij", "heeft platform"],
    ["commons", "stewards", "community", "ligt bij", "zorgt voor"],
    ["commons", "translation_of", "commons", "vertaling van", "vertaald als"],
    ["commons", "based_on", "commons", "gebaseerd op", "basis voor"],
    ["event", "organisers", "community", "georganiseerd door", "organiseert"],
    ["event", "about", "topic", "gaat over", "onderwerp van"],
    ["event", "channel", "channel", "online via", "hier is"],
    ["event", "part_of", "event", "deel van de reeks", "heeft in de reeks"]
  ];

  function svg(tag, attrs) {
    var e = document.createElementNS(SVGNS, tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    return e;
  }
  function el(tag, cls, txt) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  }
  function list(v) { return v == null ? [] : (Array.isArray(v) ? v : [v]); }

  /* kleine vectorrekenkunde */
  function norm(v) { var l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function mul(m, v) {
    return [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
  }
  function mmul(a, b) {
    var r = [];
    for (var i = 0; i < 3; i++) for (var j = 0; j < 3; j++) r.push(a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]);
    return r;
  }
  function rot(axis, ang) {
    var a = norm(axis), c = Math.cos(ang), s = Math.sin(ang), t = 1 - c, x = a[0], y = a[1], z = a[2];
    return [t * x * x + c, t * x * y - s * z, t * x * z + s * y,
            t * x * y + s * z, t * y * y + c, t * y * z - s * x,
            t * x * z - s * y, t * y * z + s * x, t * z * z + c];
  }
  var IDENT = [1, 0, 0, 0, 1, 0, 0, 0, 1];

  function buildGraph(sets) {
    var nodes = {}, adj = {}, edges = [], seenEdge = {};
    Object.keys(TYPES).forEach(function (t) {
      (sets[TYPES[t].set] || []).forEach(function (item) {
        var key = t + ":" + item.id;
        nodes[key] = { key: key, type: t, item: item, name: item.name || item.id };
        if (t === "channel") nodes[key].context = item.community;
        adj[key] = [];
      });
    });
    REFS.forEach(function (r) {
      Object.keys(nodes).forEach(function (k) {
        var n = nodes[k];
        if (n.type !== r[0]) return;
        list(n.item[r[1]]).forEach(function (id) {
          var to = id.indexOf(":") > 0 ? id : r[2] + ":" + id;
          if (!nodes[to] || to === k) return;
          adj[k].push({ key: to, label: r[3] });
          adj[to].push({ key: k, label: r[4] });
          var ek = k < to ? k + "|" + to : to + "|" + k;
          if (!seenEdge[ek]) { seenEdge[ek] = true; edges.push([k, to]); }
        });
      });
    });
    /* bij een kanaal de naam van de groep erbij, want kanaalnamen zijn niet uniek */
    Object.keys(nodes).forEach(function (k) {
      var n = nodes[k];
      if (n.context && nodes["community:" + n.context]) n.context = nodes["community:" + n.context].name;
    });
    /* en de dienst waar het kanaal op staat, als de naam dat niet al laat zien */
    Object.keys(nodes).forEach(function (k) {
      var n = nodes[k], it = n.item;
      if (n.type !== "channel") return;
      var p = nodes["platform:" + it.platform] || nodes["codebase:" + it.codebase] ||
        (it.network !== "web" && it.network !== "email" && nodes["network:" + it.network]);
      if (p && n.name.toLowerCase().indexOf(p.name.toLowerCase()) < 0) n.place = p.name;
    });
    /* grootte van het bolletje: de oppervlakte groeit mee met het aantal verbindingen */
    var deg = {};
    edges.forEach(function (e) { deg[e[0]] = (deg[e[0]] || 0) + 1; deg[e[1]] = (deg[e[1]] || 0) + 1; });
    Object.keys(nodes).forEach(function (k) { 
      var d = deg[k] || 0;
      nodes[k].r = Math.min(22, 3 + 4 * Math.sqrt(d));
      /* op de achtergrond, zonder namen, meer verschil: daar is de grootte het enige wat je ziet */
      nodes[k].back = Math.min(34, 2 + 3 * Math.pow(d, 0.9));
    });
    return { nodes: nodes, adj: adj, edges: edges };
  }

  /* Plaatsing op de bol: buren trekken elkaar aan, alles stoot elkaar af, en na elke stap gaat alles
     terug naar het boloppervlak. Vaste beginwaarden, dus elke keer dezelfde bol. */
  function sphereLayout(graph) {
    var keys = Object.keys(graph.nodes), n = keys.length, idx = {}, P = [];
    keys.forEach(function (k, i) {
      idx[k] = i;
      var y = 1 - (i + 0.5) * 2 / n, r = Math.sqrt(1 - y * y), a = i * 2.399963;
      P.push([Math.cos(a) * r, y, Math.sin(a) * r]);
    });
    var E = graph.edges.map(function (e) { return [idx[e[0]], idx[e[1]]]; });
    var deg = keys.map(function (k) { return graph.adj[k].length; });
    var iters = 400, rep = 0.6 / n, att = 0.06;
    for (var it = 0; it < iters; it++) {
      var cool = 1 - it / iters, F = P.map(function () { return [0, 0, 0]; });
      for (var i = 0; i < n; i++) {
        for (var j = i + 1; j < n; j++) {
          var dx = P[i][0] - P[j][0], dy = P[i][1] - P[j][1], dz = P[i][2] - P[j][2];
          var d2 = dx * dx + dy * dy + dz * dz + 0.0004, f = rep / d2;
          F[i][0] += dx * f; F[i][1] += dy * f; F[i][2] += dz * f;
          F[j][0] -= dx * f; F[j][1] -= dy * f; F[j][2] -= dz * f;
        }
      }
      E.forEach(function (e) {
        var a = P[e[0]], b = P[e[1]];
        /* naar een knooppunt met veel buren trekt elke buur wat minder, anders klapt alles in elkaar */
        var wa = att / Math.sqrt(deg[e[0]]), wb = att / Math.sqrt(deg[e[1]]);
        for (var c = 0; c < 3; c++) { var d = b[c] - a[c]; F[e[0]][c] += d * wb; F[e[1]][c] -= d * wa; }
      });
      for (var m = 0; m < n; m++) {
        var s = Math.min(1, 0.08 / (Math.hypot(F[m][0], F[m][1], F[m][2]) || 1)) * cool;
        P[m] = norm([P[m][0] + F[m][0] * s * 10, P[m][1] + F[m][1] * s * 10, P[m][2] + F[m][2] * s * 10]);
      }
    }
    var pos = {};
    keys.forEach(function (k, i) { pos[k] = P[i]; });
    return pos;
  }

  /* Plaatsing rond het gekozen ding, gezien met draaiing M (waarin het vooraan staat): buren gelijk
     verdeeld in een ring, hun buren in een tweede ring zo dicht mogelijk bij wie ze verbinden, en al
     het andere naar de achterkant. */
  var RING = 0.5, RING2 = 1.05, REST = 1.6, TAU = 2 * Math.PI;
  function wrap(a) { return a - TAU * Math.round(a / TAU); }
  function meanAz(list) {
    var x = 0, y = 0;
    list.forEach(function (a) { x += Math.cos(a); y += Math.sin(a); });
    return Math.atan2(y, x);
  }
  function ringLayout(home, adj, key, near, far, M) {
    var T = [M[0], M[3], M[6], M[1], M[4], M[7], M[2], M[5], M[8]], out = {}, az = {};
    function at(ang, a) { return mul(T, [Math.sin(ang) * Math.cos(a), Math.sin(ang) * Math.sin(a), Math.cos(ang)]); }
    Object.keys(home).forEach(function (k) {
      if (k === key) { out[k] = home[k]; return; }
      var q = mul(M, home[k]);
      az[k] = Math.atan2(q[1], q[0]);
      if (near[k] || far[k]) return;
      out[k] = at(REST + Math.acos(Math.max(-1, Math.min(1, q[2]))) * (Math.PI - REST) / Math.PI, az[k]);
    });
    var one = Object.keys(near), two = Object.keys(far), n = one.length, links = {};
    one.concat(two).forEach(function (k) {
      var other = near[k] ? far : near;
      links[k] = adj[k].map(function (e) { return e.key; }).filter(function (o) { return other[o]; });
    });
    function slot(i) { return n === 1 ? 0 : -Math.PI / 2 + TAU / n * (i + 0.5); }
    /* eerste ring: op volgorde van richting, en de draaiing waarbij ze het minst hoeven te reizen */
    function placeOne(want) {
      var res = {}, order = one.slice().sort(function (a, b) { return wrap(want[a]) - wrap(want[b]) || (a < b ? -1 : 1); });
      var best = 0, bestCost = Infinity;
      for (var o = 0; o < n; o++) {
        var cost = 0;
        for (var i = 0; i < n; i++) cost += 1 - Math.cos(want[order[i]] - slot((i + o) % n));
        if (cost < bestCost) { bestCost = cost; best = o; }
      }
      order.forEach(function (k, i) { res[k] = slot((i + best) % n); });
      return res;
    }
    /* tweede ring: bij het gemiddelde van de buren, en uit elkaar geduwd tot iedereen ruimte heeft */
    function placeTwo(a1) {
      var res = {}, m = two.length, sep = Math.min(TAU / m, 0.4);
      var order = two.map(function (k) { return { k: k, a: meanAz(links[k].map(function (o) { return a1[o]; })) }; })
        .sort(function (a, b) { return a.a - b.a || (a.k < b.k ? -1 : 1); });
      for (var it = 0; m > 1 && it < 200; it++) {
        for (var i = 0; i < m; i++) {
          var x = order[i], y = order[(i + 1) % m], d = y.a - x.a + (i === m - 1 ? TAU : 0);
          if (d < sep) { x.a -= (sep - d) / 2; y.a += (sep - d) / 2; }
        }
      }
      order.forEach(function (x) { res[x.k] = x.a; });
      return res;
    }
    /* om en om ordenen, en de verdeling met de kortste verbindingen houden */
    var want = az, win = null, winCost = Infinity;
    for (var round = 0; round < 12; round++) {
      var a1 = placeOne(want), a2 = placeTwo(a1), cost = 0;
      two.forEach(function (k) { links[k].forEach(function (o) { cost += Math.abs(wrap(a2[k] - a1[o])); }); });
      if (cost < winCost - 1e-9) { winCost = cost; win = [a1, a2]; }
      want = {};
      one.forEach(function (k) { want[k] = links[k].length ? meanAz(links[k].map(function (o) { return a2[o]; })) : a1[k]; });
    }
    one.forEach(function (k) { out[k] = at(RING, win[0][k]); });
    two.forEach(function (k) { out[k] = at(RING2, win[1][k]); });
    return out;
  }

  /* boog over de bol tussen twee punten (voor de staafjes) */
  function arc(a, b, steps) {
    var om = Math.acos(Math.max(-1, Math.min(1, dot(a, b)))), so = Math.sin(om), pts = [];
    for (var i = 0; i <= steps; i++) {
      var t = i / steps;
      if (so < 1e-4) { pts.push(a); continue; }
      var wa = Math.sin((1 - t) * om) / so, wb = Math.sin(t * om) / so;
      pts.push([a[0] * wa + b[0] * wb, a[1] * wa + b[1] * wb, a[2] * wa + b[2] * wb]);
    }
    return pts;
  }

  function init(root) {
    var stage = root.querySelector(".ds-data-graph__stage");
    var panel = root.querySelector(".ds-data-graph__panel");
    var search = root.querySelector(".ds-data-graph__search");
    var sources = root.getAttribute("data-sources").split(",");
    var start = root.getAttribute("data-start") || "community:code-for-nl";

    var W = 900, H = 860, R0 = 350, CAM = 4;
    /* het vlak volgt de vorm van het scherm; de bol past altijd */
    function fit() {
      var b = stage.getBoundingClientRect(), a = b.width && b.height ? b.width / b.height : 1;
      W = a >= 1 ? 860 * a : 860; H = a >= 1 ? 860 : 860 / a;
      el_svg.setAttribute("viewBox", (-W / 2) + " " + (-H / 2) + " " + W + " " + H);
    }
    var el_svg = svg("svg", { viewBox: (-W / 2) + " " + (-H / 2) + " " + W + " " + H, class: "ds-data-graph__svg", "aria-hidden": "true" });
    var globe = svg("circle", { class: "ds-data-graph__globe", cx: 0, cy: 0, r: R0 });
    /* achterkant, dan een witte schil (de bol verbergt de achterkant een beetje), dan de voorkant */
    var g_back_edges = svg("g", { class: "ds-data-graph__edges" });
    var g_back_nodes = svg("g", { class: "ds-data-graph__nodes" });
    var veil = svg("circle", { class: "ds-data-graph__veil", cx: 0, cy: 0, r: R0 });
    var g_edges = svg("g", { class: "ds-data-graph__edges" });
    var g_nodes = svg("g", { class: "ds-data-graph__nodes" });
    [globe, g_back_edges, g_back_nodes, veil, g_edges, g_nodes].forEach(function (x) { el_svg.appendChild(x); });
    stage.appendChild(el_svg);
    fit();
    window.addEventListener("resize", function () { fit(); redraw(); });
    stage.setAttribute("tabindex", "0");
    stage.setAttribute("aria-label", "Bol met alle dingen. Pijltjestoetsen draaien, plus en min zoomen. De verbindingen staan als tekst in het paneel.");

    var graph, home, pos, turning = false, focus, near = {}, far = {}, M = IDENT.slice(), zoomK = 1, anim, queued, items = {}, edgeEls = [];

    function radius() { return R0 * zoomK; }
    function project(p) {
      var q = mul(M, p), f = CAM / (CAM - q[2]), S = radius();
      return { x: q[0] * S * f, y: q[1] * S * f, z: q[2], f: f };
    }

    /* naam op één regel, of op twee: na de laatste / of anders zo dicht mogelijk bij het midden */
    function breakAt(name) {
      var i = name.lastIndexOf("/");
      if (i > 0) return i;
      i = -1;
      [" -@", "."].forEach(function (marks) {
        if (i > 0) return;
        for (var c = 1; c < name.length - 1; c++) {
          if (marks.indexOf(name[c]) >= 0 && (i < 0 || Math.abs(c - name.length / 2) < Math.abs(i - name.length / 2))) i = c;
        }
      });
      return i;
    }
    /* two: false, true (twee regels) of 3 (drie regels, alleen op spaties) */
    function setLines(it, name, two) {
      if (it.two === two) return;
      it.two = two;
      it.t.textContent = two ? "" : name;
      if (!two) return;
      var i = breakAt(name), parts = [name.slice(0, i + 1), name.slice(i + 1)];
      if (two === 3) {
        parts = [""];
        name.split(" ").forEach(function (w) {
          var l = parts.length - 1, next = parts[l] ? parts[l] + " " + w : w;
          if (parts[l] && l < 2 && next.length > name.length / 3 + 3) parts.push(w); else parts[l] = next;
        });
      }
      parts.forEach(function (part, j) {
        var ts = svg("tspan", { dy: j ? "1.1em" : 0 });
        ts.textContent = part;
        it.t.appendChild(ts);
      });
    }

    function draw() {
      queued = false;
      if (!graph) return;
      var S = radius();
      globe.setAttribute("r", S.toFixed(1));
      veil.setAttribute("r", S.toFixed(1));
      /* staafjes: bogen over de bol; ligt het grootste deel achter, dan onder de schil */
      edgeEls.forEach(function (e) {
        var d = "", zs = 0;
        if (e.from !== pos[e.a] || e.to !== pos[e.b]) { e.from = pos[e.a]; e.to = pos[e.b]; e.pts = arc(e.from, e.to, 12); }
        e.pts.forEach(function (p, i) {
          var s = project(p); zs += s.z;
          d += (i ? "L" : "M") + s.x.toFixed(1) + " " + s.y.toFixed(1);
        });
        var z = zs / e.pts.length;
        e.el.setAttribute("d", d);
        var back = z < 0;
        if (e.back !== back) { e.back = back; (back ? g_back_edges : g_edges).appendChild(e.el); }
      });
      /* bolletjes: voor groter, achter kleiner en onder de schil; van achter naar voor tekenen */
      var order = Object.keys(items).map(function (k) {
        var it = items[k], s = project(pos[k]), n = graph.nodes[k];
        var r = (k === focus ? 14 + 1.2 * n.r : near[k] ? n.r * 1.2 : far[k] ? n.r * 1.1 : n.back) * s.f * Math.sqrt(zoomK);
        it.g.setAttribute("transform", "translate(" + s.x.toFixed(1) + " " + s.y.toFixed(1) + ")");
        if (it.icon) it.c.setAttribute("transform", "scale(" + r.toFixed(2) + ")");
        else it.c.setAttribute("r", r.toFixed(1));
        /* naam: bij het midden en de twee ringen; ingezoomd ook bij de rest, en altijd bij hover */
        var ring = k === focus || near[k] || far[k];
        var show = s.z > -0.15 && (ring || zoomK > 2.2 && s.z > 0.6);
        it.g.classList.toggle("is-labelled", !!show);
        it.g.classList.toggle("is-focus", k === focus);
        it.g.classList.toggle("is-near", !!near[k]);
        it.g.classList.toggle("is-far", !!far[k]);
        /* midden en eerste ring: boven of onder het bolletje, want ernaast ligt de tweede ring;
           de rest ernaast, naar buiten. Te lang voor de ruimte: over twee regels. */
        var middle = k === focus || near[k], right = s.x >= -4, up = near[k] && s.y < -4, two = false;
        if (ring && show) {
          var room = k === focus ? 240 : near[k] ? 130 : W / 2 - Math.abs(s.x) - r - 10;
          var role = k === focus ? "focus" : near[k] ? "near" : "far";
          if (it.role !== role) { it.role = role; setLines(it, n.name, false); it.w = it.t.getComputedTextLength(); }
          two = it.w > room && breakAt(n.name) > 0;
          if (two && role === "far" && it.w * 0.6 > room && n.name.split(" ").length > 2) two = 3;
        }
        setLines(it, n.name, two);
        /* boven en onder in de ring staan buren naast elkaar: daar loopt een lange naam naar buiten */
        var out = near[k] && Math.abs(s.x) > 4 && Math.abs(s.x) < 120 * zoomK && it.w > 130;
        var x = (out ? (right ? -36 : 36) : middle ? 0 : right ? r + 6 : -r - 6).toFixed(1), lead = k === focus ? 30 : 18;
        var y = !middle ? (two === 3 ? -12 : two ? -3 : 6) : up ? (two ? -r - 25 : -r - 8) : r + lead;
        it.t.setAttribute("x", x);
        it.t.setAttribute("y", y.toFixed(1));
        if (two) Array.prototype.forEach.call(it.t.childNodes, function (c) { c.setAttribute("x", x); });
        it.t.setAttribute("text-anchor", middle && !out ? "middle" : right ? "start" : "end");
        return [s.z + (k === focus ? 3 : near[k] ? 2 : far[k] ? 1.5 : 0), it.g, s.z < 0];
      });
      order.sort(function (a, b) { return a[0] - b[0]; });
      order.forEach(function (o) { (o[2] ? g_back_nodes : g_nodes).appendChild(o[1]); });
    }
    function redraw() { if (!queued) { queued = true; requestAnimationFrame(draw); } }

    /* zelf draaien of zoomen neemt het over; de bolletjes maken hun weg naar de ring wel af */
    function stopTurn() { turning = false; }

    /* draai de bol zodat key vooraan in het midden staat, en trek zijn buren in een ring eromheen */
    function turnTo(key) {
      if (anim) cancelAnimationFrame(anim);
      var v = mul(M, home[key]), front = [0, 0, 1];
      var ang = Math.acos(Math.max(-1, Math.min(1, dot(v, front))));
      var axis = cross(v, front);
      if (Math.hypot(axis[0], axis[1], axis[2]) < 1e-6) axis = [0, 1, 0];
      var M0 = M.slice(), k0 = zoomK, k1 = Math.max(zoomK, 1);
      var from = pos, to = ringLayout(home, graph.adj, key, near, far, mmul(rot(axis, ang), M0));
      var t0 = performance.now(), dur = REDUCED ? 0 : 600 + 400 * ang / Math.PI;
      turning = true;
      function frame(now) {
        var t = dur ? Math.max(0, Math.min(1, (now - t0) / dur)) : 1;
        var e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        if (turning) {
          M = mmul(rot(axis, ang * e), M0);
          zoomK = k0 + (k1 - k0) * e;
        }
        if (t < 1) {
          pos = {};
          Object.keys(to).forEach(function (k) {
            var a = from[k], b = to[k];
            pos[k] = norm([a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e, a[2] + (b[2] - a[2]) * e]);
          });
        } else pos = to;
        draw();
        if (t < 1) anim = requestAnimationFrame(frame); else { anim = null; turning = false; }
      }
      anim = requestAnimationFrame(frame);
    }

    function setZoom(k) { stopTurn(); zoomK = Math.max(0.6, Math.min(5, k)); redraw(); }

    /* Iconen in plaats van een bolletje, in de kleur van de soort, getekend rond 0,0 met straal 1 en
       geschaald zoals een bolletje. Alleen voor wat je direct moet herkennen:
       - kalender: een event, een kanaal dat een agenda is, een platform voor planning (zoals Meetup);
         met het dagnummer als het event een vaste datum heeft (een reeks heeft dat niet);
       - envelop: mail, dus een mailadres of nieuwsbrief, een nieuwsbriefplatform en het netwerk E-mail;
       - pionnetjes: een community, mensen die samenwerken;
       - </>: een plek voor code, dus een code-kanaal (repository, organisatie) of een code-platform;
       - tekstballon: chat, dus een chatplatform (Slack, Signal, LinkedIn, …), een kanaal daarop of in Matrix of IRC,
         in de Fediverse (accounts, hashtags) of op een Mastodon-server, en die netwerken zelf; ook discussies (zoals op GitHub);
       - browserscherm: het netwerk Web en de kanalen daarin (een blog, een forum, een website), en Pleio;
       - document: een digital commons dat een standaard is, zoals de Standaard voor Publieke Code;
       - camera: videobellen, dus een videoplatform (Jitsi) of een videoroom daarop;
       - pakketje: een codebase, een stuk software. */
    function iconOf(n) {
      var it = n.item || {};
      if (n.type === "community") return "people";
      if (n.type === "codebase") return "software";
      if (n.type === "commons" && it.kind === "standard") return "document";
      if (n.type === "channel" && it.kind === "video-call" || n.type === "platform" && it.category === "video-calls") return "video";
      if (n.type === "channel" && it.kind === "code" || n.type === "platform" && it.category === "code-hosting") return "code";
      if (n.type === "network" && it.id === "web") return "web";
      var on = n.type === "channel" && it.platform && graph.nodes["platform:" + it.platform];
      var net = n.type === "network" ? it.id : it.network || on && on.item.network;
      /* LinkedIn en Mastodon tellen ook als chat: daar praten we met elkaar (in de data is het social-media) */
      var chatty = function (p) { return p.category === "chat" || p.codebase === "linkedin" || p.codebase === "mastodon"; };
      if (n.type === "platform" && chatty(it) || on && chatty(on.item) || n.type === "channel" && it.kind === "discussions" ||
          n.type !== "platform" && (net === "matrix" || net === "irc" || net === "fediverse")) return "chat";
      /* Pleio is een website waar een community samenwerkt: ook een browserscherm */
      var webby = function (p) { return p.codebase === "pleio"; };
      if (n.type === "channel" && (net === "web" || on && webby(on.item)) || n.type === "platform" && webby(it)) return "web";
      if (n.type === "event" || n.type === "channel" && it.kind === "calendar" ||
          n.type === "platform" && it.category === "scheduling") return "calendar";
      if (n.type === "channel" && (it.kind === "email" || it.kind === "newsletter") ||
          n.type === "platform" && it.category === "newsletters" ||
          n.type === "network" && it.id === "email") return "mail";
      return null;
    }

    function icon(kind, item) {
      var g = svg("g", { class: "ds-data-graph__icon" });
      if (kind === "people") {
        /* twee pionnetjes achter, een voor; elk een hoofd en een romp */
        [[-0.52, -0.3, 0.27, 0.05, 0.42, 0.72], [0.52, -0.3, 0.27, 0.05, 0.42, 0.72], [0, -0.42, 0.34, 0, 0.6, 0.98]].forEach(function (p) {
          var x = p[0], y = p[1], h = p[2], top = p[3], w = p[4], bottom = p[5];
          var person = svg("g", { class: "ds-data-graph__icon-person" });
          person.appendChild(svg("path", { d: "M" + (x - w) + " " + bottom + "Q" + (x - w) + " " + top + " " + x + " " + top +
            "Q" + (x + w) + " " + top + " " + (x + w) + " " + bottom + "Z" }));
          person.appendChild(svg("circle", { cx: x, cy: y, r: h }));
          g.appendChild(person);
        });
        return g;
      }
      if (kind === "software") {
        /* een pakketje: een kubus met een gevulde bovenkant */
        g.appendChild(svg("path", { class: "ds-data-graph__icon-page", d: "M0 -1L0.87 -0.5V0.5L0 1L-0.87 0.5V-0.5Z" }));
        g.appendChild(svg("path", { class: "ds-data-graph__icon-fill", d: "M0 -1L0.87 -0.5L0 0L-0.87 -0.5Z" }));
        g.appendChild(svg("path", { class: "ds-data-graph__icon-line", d: "M0 0V1" }));
        return g;
      }
      if (kind === "video") {
        /* een camera: een kast met een lens ernaast */
        g.appendChild(svg("rect", { class: "ds-data-graph__icon-page", x: -1, y: -0.58, width: 1.32, height: 1.16, rx: 0.2 }));
        g.appendChild(svg("path", { class: "ds-data-graph__icon-fill", d: "M0.42 -0.14L1 -0.52V0.52L0.42 0.14Z" }));
        return g;
      }
      if (kind === "document") {
        /* een blad met een ezelsoor en regels tekst */
        g.appendChild(svg("path", { class: "ds-data-graph__icon-page", d: "M-0.72 -0.95H0.32L0.75 -0.52V0.95H-0.72Z" }));
        g.appendChild(svg("path", { class: "ds-data-graph__icon-fill", d: "M0.32 -0.95V-0.52H0.75Z" }));
        g.appendChild(svg("path", { class: "ds-data-graph__icon-glyph", d: "M-0.42 -0.2H0.45M-0.42 0.18H0.45M-0.42 0.56H0.15" }));
        return g;
      }
      if (kind === "web") {
        /* een browserscherm: balk met drie knopjes, en regels tekst op de pagina */
        g.appendChild(svg("rect", { class: "ds-data-graph__icon-page", x: -1, y: -0.8, width: 2, height: 1.6, rx: 0.2 }));
        g.appendChild(svg("path", { class: "ds-data-graph__icon-fill", d: "M-1 -0.4V-0.6A0.2 0.2 0 0 1 -0.8 -0.8H0.8A0.2 0.2 0 0 1 1 -0.6V-0.4Z" }));
        [-0.74, -0.52, -0.3].forEach(function (x) { g.appendChild(svg("circle", { class: "ds-data-graph__icon-knob", cx: x, cy: -0.6, r: 0.08 })); });
        g.appendChild(svg("path", { class: "ds-data-graph__icon-glyph", d: "M-0.6 -0.05H0.6M-0.6 0.35H0.2" }));
        return g;
      }
      if (kind === "chat") {
        g.appendChild(svg("path", { class: "ds-data-graph__icon-page", d: "M-0.75 -0.8H0.75Q1 -0.8 1 -0.55V0.3Q1 0.55 0.75 0.55H-0.05L-0.55 0.95V0.55H-0.75Q-1 0.55 -1 0.3V-0.55Q-1 -0.8 -0.75 -0.8Z" }));
        [-0.45, 0, 0.45].forEach(function (x) { g.appendChild(svg("circle", { class: "ds-data-graph__icon-fill", cx: x, cy: -0.12, r: 0.13 })); });
        return g;
      }
      if (kind === "code") {
        g.appendChild(svg("rect", { class: "ds-data-graph__icon-page", x: -1, y: -0.8, width: 2, height: 1.6, rx: 0.25 }));
        g.appendChild(svg("path", { class: "ds-data-graph__icon-glyph", d: "M-0.32 -0.38L-0.7 0L-0.32 0.38M0.32 -0.38L0.7 0L0.32 0.38M0.13 -0.5L-0.13 0.5" }));
        return g;
      }
      if (kind === "mail") {
        g.appendChild(svg("rect", { class: "ds-data-graph__icon-page", x: -1, y: -0.72, width: 2, height: 1.44, rx: 0.18 }));
        g.appendChild(svg("path", { class: "ds-data-graph__icon-fill", d: "M-0.92 -0.66H0.92L0 0.12Z" }));
        return g;
      }
      g.appendChild(svg("rect", { class: "ds-data-graph__icon-page", x: -0.95, y: -0.8, width: 1.9, height: 1.75, rx: 0.25 }));
      g.appendChild(svg("path", { class: "ds-data-graph__icon-fill", d: "M-0.95 -0.3V-0.55A0.25 0.25 0 0 1 -0.7 -0.8H0.7A0.25 0.25 0 0 1 0.95 -0.55V-0.3Z" }));
      g.appendChild(svg("path", { class: "ds-data-graph__icon-line", d: "M-0.45 -1V-0.6M0.45 -1V-0.6" }));
      var day = /^\d{4}-\d{2}-(\d{2})/.exec(item && item.start || "");
      if (day) {
        var t = svg("text", { class: "ds-data-graph__icon-day", x: 0, y: 0.68 });
        t.textContent = String(+day[1]);
        g.appendChild(t);
      }
      return g;
    }

    function build() {
      Object.keys(graph.nodes).forEach(function (key) {
        var n = graph.nodes[key];
        var g = svg("g", { class: "ds-data-graph__node ds-data-graph__node--" + TYPES[n.type].color, "data-key": key });
        var ic = iconOf(n);
        var c = ic ? icon(ic, n.item) : svg("circle", { r: 0 });
        var label = svg("text", { class: "ds-data-graph__label" });
        label.textContent = n.name;
        var title = svg("title", {});
        title.textContent = TYPES[n.type].nl + ": " + n.name + (n.place ? " op " + n.place : "") + (n.context ? " (" + n.context + ")" : "");
        g.appendChild(c); g.appendChild(label); g.appendChild(title);
        g_nodes.appendChild(g);
        items[key] = { g: g, c: c, t: label, icon: !!ic };
      });
      graph.edges.forEach(function (e) {
        var p = svg("path", { class: "ds-data-graph__edge" });
        g_edges.appendChild(p);
        edgeEls.push({ a: e[0], b: e[1], el: p, pts: [], hot: false });
      });
    }

    function renderPanel(key) {
      var n = graph.nodes[key], it = n.item;
      panel.textContent = "";
      panel.appendChild(el("p", "ds-data-graph__type ds-data-graph__type--" + TYPES[n.type].color, TYPES[n.type].nl));
      panel.appendChild(el("h2", "ds-data-graph__name ds-data-graph__name--" + n.type, n.name));
      if (n.context) panel.appendChild(el("p", "ds-data-graph__desc", "Kanaal van " + n.context + (n.place ? " op " + n.place : "")));
      if (it.description) panel.appendChild(el("p", "ds-data-graph__desc", it.description));
      /* bij een dienst: wie hem aanbiedt en host, en onder welk recht (eigenschappen, geen bolletjes) */
      if (n.type === "platform") {
        var facts = [];
        if (it.provider) facts.push("Aangeboden door " + it.provider);
        if (it.hosting) facts.push("gehost door " + it.hosting);
        if (it.jurisdiction) facts.push("recht: " + it.jurisdiction);
        if (it.eu_hosted != null) facts.push(it.eu_hosted ? "gehost in de EU" : "gehost buiten de EU");
        if (facts.length) {
          var f = facts.join(", ");
          panel.appendChild(el("p", "ds-data-graph__desc", f.charAt(0).toUpperCase() + f.slice(1) + "."));
        }
      }
      var links = el("p", "ds-data-graph__links");
      if (it.url) {
        var a = el("a", null, it.url.replace(/^(https?:|mailto:)\/*/, "").replace(/\/$/, ""));
        a.href = it.url; links.appendChild(a); links.appendChild(document.createTextNode(" "));
      }
      var d = el("a", null, "data");
      d.href = "/data/" + TYPES[n.type].set + ".json"; d.title = "In " + TYPES[n.type].set + ".json, id " + it.id;
      links.appendChild(d);
      panel.appendChild(links);
      /* verbindingen, per zin */
      var by = {}, order = [];
      graph.adj[key].forEach(function (e) {
        if (!by[e.label]) { by[e.label] = []; order.push(e.label); }
        if (by[e.label].indexOf(e.key) < 0) by[e.label].push(e.key);
      });
      if (!order.length) panel.appendChild(el("p", "ds-data-graph__desc", "Nog geen verbindingen in de data."));
      order.forEach(function (label) {
        panel.appendChild(el("h3", "ds-data-graph__rel", label));
        var ul = el("ul", "ds-data-graph__list");
        by[label].sort(function (a, b) { return graph.nodes[a].name.localeCompare(graph.nodes[b].name, "nl"); })
          .forEach(function (k) {
            var m = graph.nodes[k];
            var li = el("li"), b = el("button", "ds-data-graph__item ds-data-graph__item--" + TYPES[m.type].color), tx = el("span", null, m.name);
            /* bij een kanaal: van welke groep en op welke dienst, behalve als je daar net vandaan komt */
            var meta = [n.type === "community" || (m.context && m.name.indexOf(m.context) >= 0) ? null : m.context, n.name === m.place ? null : m.place].filter(Boolean).join(" · ");
            /* achter de naam het type (kanaal, platform, …), en dan de context */
            tx.appendChild(document.createTextNode(" "));
            tx.appendChild(el("small", null, TYPES[m.type].nl.toLowerCase() + (meta ? " · " + meta : "")));
            b.appendChild(tx);
            b.type = "button";
            b.addEventListener("click", function () { go(k); });
            li.appendChild(b); ul.appendChild(li);
          });
        panel.appendChild(ul);
      });
    }

    function go(key, fromHash) {
      if (!graph.nodes[key]) return;
      focus = key;
      near = {};
      far = {};
      graph.adj[key].forEach(function (e) { near[e.key] = true; });
      Object.keys(near).forEach(function (k) {
        graph.adj[k].forEach(function (e) { if (e.key !== key && !near[e.key]) far[e.key] = true; });
      });
      edgeEls.forEach(function (e) {
        e.hot = e.a === key || e.b === key;
        // Elke lijn tussen twee actieve nodes (binnenste en/of buitenste cirkel) licht mee op.
        e.warm = !e.hot && (near[e.a] || far[e.a]) && (near[e.b] || far[e.b]);
        e.el.classList.toggle("is-hot", e.hot);
        e.el.classList.toggle("is-warm", !!e.warm);
      });
      turnTo(key);
      renderPanel(key);
      if (search) search.value = key;
      if (!fromHash && location.hash.slice(1) !== key) history.replaceState(null, "", "#" + key);
    }

    /* draaien met slepen; een klik zonder slepen kiest een bolletje */
    var drag = null;
    function toSvg(evt) {
      var r = el_svg.getBoundingClientRect();
      return { x: (evt.clientX - r.left) / r.width * W, y: (evt.clientY - r.top) / r.height * H };
    }
    function spin(dx, dy) {
      var s = 1 / radius();
      stopTurn();
      M = mmul(mmul(rot([0, 1, 0], dx * s), rot([1, 0, 0], -dy * s)), M);
      redraw();
    }
    el_svg.addEventListener("pointerdown", function (evt) {
      stopTurn();
      var n = evt.target.closest(".ds-data-graph__node");
      drag = { p: toSvg(evt), last: toSvg(evt), key: n && n.getAttribute("data-key"), moved: false };
      el_svg.setPointerCapture(evt.pointerId);
    });
    el_svg.addEventListener("pointermove", function (evt) {
      if (!drag) return;
      var p = toSvg(evt);
      if (!drag.moved && Math.hypot(p.x - drag.p.x, p.y - drag.p.y) > 5) { drag.moved = true; el_svg.classList.add("is-dragging"); }
      if (drag.moved) spin(p.x - drag.last.x, p.y - drag.last.y);
      drag.last = p;
    });
    function endDrag(evt) {
      if (drag && !drag.moved && drag.key && evt.type === "pointerup") go(drag.key);
      drag = null; el_svg.classList.remove("is-dragging");
    }
    el_svg.addEventListener("pointerup", endDrag);
    el_svg.addEventListener("pointercancel", endDrag);
    el_svg.addEventListener("wheel", function (evt) {
      evt.preventDefault();
      setZoom(zoomK * (evt.deltaY < 0 ? 1.12 : 1 / 1.12));
    }, { passive: false });
    stage.addEventListener("keydown", function (evt) {
      var step = 40, k = evt.key;
      if (k === "ArrowLeft") spin(-step, 0); else if (k === "ArrowRight") spin(step, 0);
      else if (k === "ArrowUp") spin(0, -step); else if (k === "ArrowDown") spin(0, step);
      else if (k === "+" || k === "=") setZoom(zoomK * 1.25); else if (k === "-") setZoom(zoomK / 1.25);
      else return;
      evt.preventDefault();
    });
    /* een willekeurig ding, maar niet wat er al voor staat (of voor het verversen stond) */
    function random() {
      var not = focus || decodeURIComponent(location.hash.slice(1));
      var keys = Object.keys(graph.nodes).filter(function (k) { return k !== not; });
      return keys[Math.floor(Math.random() * keys.length)];
    }
    var dice = root.querySelector("[data-random]");
    if (dice) dice.addEventListener("click", function () { if (graph) go(random()); });

    root.querySelectorAll("[data-zoom]").forEach(function (b) {
      b.addEventListener("click", function () {
        var z = b.getAttribute("data-zoom");
        if (z === "reset") { setZoom(1); if (focus) turnTo(focus); } else setZoom(zoomK * (z === "in" ? 1.3 : 1 / 1.3));
      });
    });

    /* een dataset die niet laadt proberen we nog twee keer; daarna gaat de rest door, met een melding */
    var missing = [];
    function load(u, tries) {
      return fetch(u).then(function (r) { if (!r.ok) throw new Error(u + ": " + r.status); return r.json(); })
        .catch(function (err) {
          if (tries > 0) return new Promise(function (ok) { setTimeout(ok, 400); }).then(function () { return load(u, tries - 1); });
          if (window.console) console.error(err);
          missing.push(u.split("/").pop());
          return null;
        });
    }
    Promise.all(sources.map(function (u) { return load(u.trim(), 2); }))
      .then(function (docs) {
        docs = docs.filter(Boolean);
        if (!docs.length) throw new Error("geen data");
        var sets = {};
        docs.forEach(function (d) {
          Object.keys(TYPES).forEach(function (t) { var s = TYPES[t].set; if (d[s]) sets[s] = d[s]; });
        });
        graph = buildGraph(sets);
        pos = home = sphereLayout(graph);
        build();
        if (search) {
          Object.keys(TYPES).forEach(function (t) {
            var og = el("optgroup"); og.label = TYPES[t].nl;
            Object.keys(graph.nodes).filter(function (k) { return graph.nodes[k].type === t; })
              .sort(function (a, b) { return graph.nodes[a].name.localeCompare(graph.nodes[b].name, "nl"); })
              .forEach(function (k) { var c = graph.nodes[k].context, pl = graph.nodes[k].place, o = el("option", null, graph.nodes[k].name + (pl ? " op " + pl : "") + (c ? " (" + c + ")" : "")); o.value = k; og.appendChild(o); });
            search.appendChild(og);
          });
          search.addEventListener("change", function () { go(search.value); });
        }
        if (missing.length) {
          var note = el("p", "ds-data-graph__missing", "Niet alles is geladen: " + missing.join(", ") + " ontbreekt. Vernieuw de pagina om het opnieuw te proberen.");
          note.setAttribute("role", "status");
          stage.parentNode.parentNode.insertBefore(note, stage.parentNode);
        }
        root.classList.add("is-ready");
        var h = decodeURIComponent(location.hash.slice(1));
        if (/[?&]willekeurig\b/.test(location.search)) go(random());
        else go(graph.nodes[h] ? h : start, true);
        window.addEventListener("hashchange", function () {
          var k = decodeURIComponent(location.hash.slice(1));
          if (k !== focus) go(k, true);
        });
      })
      .catch(function (err) {
        if (window.console) console.error(err);
        panel.textContent = "";
        panel.appendChild(el("p", "ds-data-graph__desc", "De data kon niet worden geladen. Probeer het later opnieuw, of bekijk de data op /data/."));
      });
  }

  document.querySelectorAll(".ds-data-graph").forEach(init);
})();
