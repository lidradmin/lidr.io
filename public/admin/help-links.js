/* Help links in the editor: the user guide and the SEO report.
   Decap 3.18 has no API for extra sidebar links (CMS.registerAdditionalLink is
   Sveltia/Static CMS only), so this adds a small panel outside Decap's own page.
   It's hidden while a post or setting is open, so it never covers the form. */
(function () {
  var LINKS = [
    { href: "/admin/guide/", text: "User guide" },
    { href: "/admin/seo/", text: "SEO report" },
  ];
  // #/collections/<name>/entries/<entry> or #/collections/<name>/new
  var EDITING = /^#\/collections\/[^/]+\/(?:entries\/|new)/;

  function add() {
    var css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = "/admin/help-links.css";
    document.head.appendChild(css);

    var nav = document.createElement("nav");
    nav.className = "lidr-help";
    nav.setAttribute("aria-label", "Help");
    var title = document.createElement("p");
    title.className = "lidr-help-title";
    title.textContent = "Help";
    nav.appendChild(title);
    var ul = document.createElement("ul");
    LINKS.forEach(function (l) {
      var li = document.createElement("li");
      var a = document.createElement("a");
      a.href = l.href;
      a.target = "_blank";
      a.rel = "noopener";
      a.textContent = l.text;
      var sr = document.createElement("span");
      sr.className = "lidr-help-sr";
      sr.textContent = " (opens in a new tab)";
      a.appendChild(sr);
      li.appendChild(a);
      ul.appendChild(li);
    });
    nav.appendChild(ul);
    document.body.appendChild(nav);

    function update() { nav.hidden = EDITING.test(location.hash); align(); }

    // Decap centres its layout, so line the panel up with the Collections
    // sidebar wherever it is (it moves with the window width).
    function sidebar() {
      var h = Array.prototype.filter.call(document.querySelectorAll("h2"), function (e) {
        return e.textContent.trim() === "Collections";
      })[0];
      return h ? h.closest("aside") || h.parentElement : null;
    }
    function align() {
      var side = sidebar();
      if (!side) return;
      var r = side.getBoundingClientRect();
      if (!r.width) return;
      nav.style.left = Math.round(r.left) + "px";
      nav.style.width = Math.round(r.width) + "px";
    }
    var queued = false;
    function later() {
      if (queued) return;
      queued = true;
      requestAnimationFrame(function () { queued = false; align(); });
    }
    window.addEventListener("hashchange", update);
    window.addEventListener("resize", later);
    // Decap draws the sidebar after login and redraws it on navigation.
    new MutationObserver(later).observe(document.body, { childList: true, subtree: true });
    update();
  }
  if (document.body) add();
  else document.addEventListener("DOMContentLoaded", add);
})();
