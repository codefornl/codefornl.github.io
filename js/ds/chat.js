/*
 * Code for NL design system: molecule chat (_includes/ds/molecules/chat.html)
 *
 * Haalt bij het laden van de pagina één keer de openbare tijdlijn van een Mastodon-hashtag op
 * (GET https://<server>/api/v1/timelines/tag/<tag>; alleen openbare berichten, geen boosts,
 * geen login) en toont elk bericht als ballon met avatar, naam en tijd. Klik opent het bericht.
 * Veiligheid: berichten worden alleen als tekst gelezen (DOMParser + textContent).
 * Werkt per .ds-chat (geen vaste id's), dus het onderdeel mag vaker op een pagina.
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

  function plainText(html) {
    var doc = new DOMParser().parseFromString(html.replace(/<br\s*\/?>|<\/p>/gi, " $&"), "text/html");
    var t = doc.body.textContent.replace(/\s+/g, " ").trim();
    return t.length > MAX ? t.slice(0, MAX - 1).trim() + "…" : t;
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
  function colorFor(key) {
    var h = 2166136261;
    for (var i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
    h ^= h >>> 16; h = Math.imul(h, 2246822507); h ^= h >>> 13;
    return COLORS[(h >>> 0) % COLORS.length];
  }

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

  document.querySelectorAll("[data-ds-chat]").forEach(function (chat) {
    var log = chat.querySelector(".ds-chat__log");
    var status = chat.querySelector(".ds-chat__status");
    var server = chat.dataset.server, tag = chat.dataset.tag;

    fetch("https://" + server + "/api/v1/timelines/tag/" + encodeURIComponent(tag) +
          "?limit=" + Math.min(40, +chat.dataset.limit || 10))
      .then(function (r) { if (!r.ok) throw r; return r.json(); })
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
})();
