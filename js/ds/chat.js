/*
 * Code for NL design system: molecule chat (_includes/ds/molecules/chat.html)
 *
 * Haalt bij het laden van de pagina één keer de openbare tijdlijn van een Mastodon-hashtag op
 * (GET https://<server>/api/v1/timelines/tag/<tag>; alleen openbare berichten, geen boosts,
 * geen login) en toont elk bericht als ballon met avatar, naam en tijd. Klik opent het bericht.
 * Ook de molecule irc (_includes/ds/molecules/irc.html): de berichten van een lijst Mastodon-accounts
 * en -hashtags samen, als IRC-room. Accounts via /api/v1/accounts/lookup en /statuses op hun eigen
 * server (eigen berichten, zonder antwoorden en boosts), hashtags via /api/v1/timelines/tag; per feed
 * per community de nieuwste paar, zodat niet één community de rest wegdrukt. De room "streamt" zodra
 * hij in beeld komt: bericht voor bericht helemaal getypt, bovenaan beginnend, en pas als hij vol is
 * scrollt hij mee, zodat hij live lijkt (niet bij prefers-reduced-motion: dan meteen alles).
 */
(function () {
  "use strict";

  var MAX = 280;  /* tekens per bericht */
  var COLORS = ["primary", "highlight", "secondary", "grey"];
  var rtf = new Intl.RelativeTimeFormat("nl", { numeric: "auto" });

  function el(tag, cls, txt) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  }

  function plainText(html, max) {
    max = max || MAX;
    var doc = new DOMParser().parseFromString(html.replace(/<br\s*\/?>|<\/p>/gi, " $&"), "text/html");
    var t = doc.body.textContent.replace(/\s+/g, " ").trim();
    return t.length > max ? t.slice(0, max - 1).trim() + "…" : t;
  }

  /* "zojuist", "5 minuten geleden", "gisteren", ... en na een week de datum */
  function ago(iso) {
    var d = new Date(iso), s = (Date.now() - d) / 1000;
    if (s < 60) return "zojuist";
    if (s < 3600) return rtf.format(-Math.round(s / 60), "minute");
    if (s < 86400) return rtf.format(-Math.round(s / 3600), "hour");
    if (s < 604800) return rtf.format(-Math.round(s / 86400), "day");
    return d.toLocaleDateString("nl-NL", d.getFullYear() === new Date().getFullYear()
      ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" });
  }

  /* Vaste merkkleur per persoon (FNV-1a met eindmenging, voor een goede spreiding) */
  function colorIndex(key, n) {
    var h = 2166136261;
    for (var i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
    h ^= h >>> 16; h = Math.imul(h, 2246822507); h ^= h >>> 13;
    return (h >>> 0) % n;
  }
  function colorFor(key) { return COLORS[colorIndex(key, COLORS.length)]; }

  /* Hashtags en @namen in een eigen span */
  function richText(target, text) {
    text.split(/([#@][\wÀ-ɏ]+(?:@[\w.-]+)?)/).forEach(function (part, i) {
      if (i % 2) target.append(el("span", part[0] === "#" ? "ds-chat__tag" : "ds-chat__mention", part));
      else if (part) target.append(part);
    });
  }

  function message(s) {
    var acc = s.account;
    var name = acc.display_name.replace(/:\w+:/g, "").trim() || acc.username;  /* zonder :emoji: */

    var a = el("a", "ds-chat__message");
    a.href = s.url || s.uri;
    a.target = "_blank";
    a.rel = "noopener";

    /* Avatar: profielfoto door het portretfilter; zonder foto de eerste letter */
    var avatar = el("span", "ds-chat__avatar ds-chat__avatar--" + colorFor(acc.acct));
    avatar.setAttribute("aria-hidden", "true");
    function letter() {
      avatar.textContent = name.charAt(0).toUpperCase();
      avatar.classList.add("ds-chat__avatar--letter");
    }
    if (/missing\.png$/.test(acc.avatar_static)) letter();
    else {
      var img = el("img");
      img.src = acc.avatar_static;
      img.alt = "";
      img.referrerPolicy = "no-referrer";
      img.onerror = letter;
      avatar.append(img);
    }

    var head = el("span", "ds-chat__head");
    var t = el("time", "ds-chat__time", ago(s.created_at));
    t.dateTime = s.created_at;
    head.append(el("span", "ds-chat__name", name), t);

    var bubble = el("span", "ds-chat__bubble");
    if (s.spoiler_text) bubble.append(el("span", "ds-chat__cw", "Let op: " + s.spoiler_text));
    else richText(bubble, plainText(s.content));

    a.append(head, avatar, bubble);  /* raster: naam/tijd boven de ballon, avatar ernaast */
    var li = el("li", "ds-chat__item");
    li.append(a);
    return li;
  }

  function getJSON(url) {
    return fetch(url).then(function (r) { if (!r.ok) throw r; return r.json(); });
  }

  /* Berichten van een hashtag op een server */
  function tagPosts(server, tag, limit) {
    return getJSON("https://" + server + "/api/v1/timelines/tag/" + encodeURIComponent(tag) + "?limit=" + limit);
  }

  /* Eigen berichten van een account op zijn eigen server: zonder antwoorden en boosts */
  function accountPosts(server, acct, limit) {
    return getJSON("https://" + server + "/api/v1/accounts/lookup?acct=" + encodeURIComponent(acct))
      .then(function (a) {
        return getJSON("https://" + server + "/api/v1/accounts/" + encodeURIComponent(a.id) +
          "/statuses?exclude_replies=true&exclude_reblogs=true&limit=" + limit);
      });
  }

  /* Een feed-URL (https://server/@naam of https://server/tags/Tag) naar zijn berichten */
  function feedPosts(url, limit) {
    var u = new URL(url), m;
    if ((m = u.pathname.match(/^\/@([^/]+)\/?$/))) return accountPosts(u.host, m[1], limit);
    if ((m = u.pathname.match(/^\/tags\/([^/]+)\/?$/))) return tagPosts(u.host, decodeURIComponent(m[1]), limit);
    return Promise.reject(new Error("onbekende feed: " + url));
  }

  /* Molecule chat: één hashtag */
  document.querySelectorAll("[data-ds-chat]").forEach(function (chat) {
    var log = chat.querySelector(".ds-chat__log");
    var status = chat.querySelector(".ds-chat__status");
    var server = chat.dataset.server, tag = chat.dataset.tag;

    tagPosts(server, tag, Math.min(40, +chat.dataset.limit || 10))
      .then(function (posts) {
        log.replaceChildren.apply(log, posts.reverse().map(message));  /* oudste boven */
        status.hidden = posts.length > 0;
        if (!posts.length) status.textContent = "Nog geen berichten. Wees de eerste!";
      })
      .catch(function () {
        var a = el("a", null, "De berichten konden niet worden opgehaald. Bekijk #" + tag + " op " + server);
        a.href = "https://" + server + "/tags/" + encodeURIComponent(tag);
        status.replaceChildren(a);
      });
  });

  /* Molecule irc: een regel per bericht (helemaal, doorlopend), met dagregels ertussen */
  var NICK_COLORS = ["primary", "highlight", "secondary", "green"];
  var IRC_MAX = 500;  /* tekens per bericht: in de praktijk het hele bericht */
  var dayFmt = new Intl.DateTimeFormat("nl-NL", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  var timeFmt = new Intl.DateTimeFormat("nl-NL", { hour: "2-digit", minute: "2-digit" });
  var REDUCED = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var TYPE_TICK = 22, TYPE_CHARS = 3;   /* typen: 3 tekens per 22 ms, ongeveer 135 tekens per seconde */
  var PAUSE = [450, 1100];              /* pauze tussen twee berichten (ms): van ... tot ... */

  function ircLine(s) {
    var acc = s.account, d = new Date(s.created_at);
    var a = el("a", "ds-irc__line");
    a.href = s.url || s.uri;
    a.target = "_blank";
    a.rel = "noopener";
    var t = el("time", "ds-irc__time", "[" + timeFmt.format(d) + "]");
    t.dateTime = s.created_at;
    var nick = el("span", "ds-irc__nick ds-irc__nick--" + NICK_COLORS[colorIndex(acc.acct, NICK_COLORS.length)], "<" + acc.username + ">");
    var msg = el("span", "ds-irc__msg");
    if (s.spoiler_text) msg.append(el("span", "ds-irc__cw", "Let op: " + s.spoiler_text));
    else richText(msg, plainText(s.content, IRC_MAX));
    a.append(t, " ", nick, " ", msg);
    var li = el("li", "ds-irc__item");
    li.append(a);
    return li;
  }

  function dayLine(d) {
    return el("li", "ds-irc__item ds-irc__item--day", "-!- Dag veranderd: " + dayFmt.format(d));
  }

  /* Typ de tekst van een element (met zijn spans, zoals hashtags) teken voor teken uit; step na elke tik */
  function typeOut(node, step, done) {
    var walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT), texts = [], n;
    while ((n = walker.nextNode())) { texts.push([n, n.data]); n.data = ""; }
    var i = 0, pos = 0;
    (function tick() {
      var left = TYPE_CHARS;
      while (left > 0 && i < texts.length) {
        var full = texts[i][1], take = Math.min(left, full.length - pos);
        pos += take; left -= take;
        texts[i][0].data = full.slice(0, pos);
        if (pos >= full.length) { i++; pos = 0; }
      }
      step();
      if (i < texts.length) setTimeout(tick, TYPE_TICK); else done();
    })();
  }

  document.querySelectorAll("[data-ds-irc]").forEach(function (irc) {
    var log = irc.querySelector(".ds-irc__log");
    var status = irc.querySelector(".ds-irc__status");
    var nicks = irc.querySelector(".ds-irc__nicks");
    var feeds = JSON.parse(irc.querySelector(".ds-irc__feeds").textContent);
    var limit = Math.min(40, +irc.dataset.limit || 16);
    var perCommunity = +irc.dataset.perCommunity || 3;
    var channel = irc.dataset.channel;
    var FETCH = perCommunity + 2;  /* per feed één keer opgehaald */

    /* Communities in volgorde van naam, met hun feeds; in de nicklist (alleen namen, niet klikbaar) */
    var groups = {}, order = [];
    feeds.forEach(function (f) {
      var k = f.community || f.url;
      if (!groups[k]) { groups[k] = { name: f.name || k, feeds: [] }; order.push(k); }
      groups[k].feeds.push(f);
    });
    order.sort(function (x, y) { return groups[x].name.localeCompare(groups[y].name, "nl"); });
    if (nicks) {
      var room = el("li", "ds-irc__nicks-room", channel);
      nicks.replaceChildren.apply(nicks, [room].concat(order.map(function (k) {
        return el("li", "ds-irc__nicks-name", groups[k].name);
      })));
    }

    /* Berichten van een community: al haar feeds samen, zonder dubbele, nieuwste eerst */
    function postsOf(k) {
      var seen = {}, posts = [];
      groups[k].feeds.forEach(function (f) {
        f.posts.forEach(function (s) { if (!seen[s.uri]) { seen[s.uri] = true; posts.push(s); } });
      });
      return posts.sort(function (x, y) { return new Date(y.created_at) - new Date(x.created_at); });
    }

    /* Altijd de nieuwste regels in beeld: pas scrollen als het log vol is */
    function follow() {
      var over = log.scrollHeight > log.clientHeight;
      irc.classList.toggle("ds-irc--full", over);
      if (over) log.scrollTop = log.scrollHeight;
    }

    /* Regels een voor een erbij, bovenaan beginnend; berichten helemaal getypt */
    function stream(items) {
      var i = 0;
      log.replaceChildren();
      (function next() {
        if (i >= items.length) { log.removeAttribute("aria-busy"); return; }
        var li = items[i++], msg = li.querySelector(".ds-irc__msg");
        log.setAttribute("aria-busy", "true");
        log.append(li);
        follow();
        var pause = function () { setTimeout(next, PAUSE[0] + Math.random() * (PAUSE[1] - PAUSE[0])); };
        if (msg) typeOut(msg, follow, pause); else setTimeout(next, PAUSE[0] / 2);
      })();
    }

    /* Pas beginnen als de room in beeld komt */
    function whenInView(go) {
      if (!("IntersectionObserver" in window)) return go();
      var io = new IntersectionObserver(function (entries) {
        if (!entries.some(function (e) { return e.isIntersecting; })) return;
        io.disconnect();
        go();
      }, { threshold: 0.25 });
      io.observe(irc);
    }

    Promise.allSettled(feeds.map(function (f) { return feedPosts(f.url, FETCH); }))
      .then(function (results) {
        if (results.every(function (r) { return r.status !== "fulfilled"; })) throw new Error("geen feed");
        feeds.forEach(function (f, i) { f.posts = results[i].status === "fulfilled" ? results[i].value : []; });
        /* per community de nieuwste perCommunity, zodat niet één community de rest wegdrukt; oudste boven */
        var posts = [].concat.apply([], order.map(function (k) { return postsOf(k).slice(0, perCommunity); }));
        posts.sort(function (x, y) { return new Date(x.created_at) - new Date(y.created_at); });
        posts = posts.slice(-limit);
        var items = [], last = "";
        posts.forEach(function (s) {
          var d = new Date(s.created_at), day = d.toDateString();
          if (day !== last) { items.push(dayLine(d)); last = day; }
          items.push(ircLine(s));
        });
        status.hidden = posts.length > 0;
        if (!posts.length) { status.textContent = "* Nog geen berichten."; return; }
        if (REDUCED) { log.replaceChildren.apply(log, items); follow(); }
        else whenInView(function () { stream(items); });
      })
      .catch(function () {
        status.textContent = "* De berichten konden niet worden opgehaald.";
      });
  });
})();
