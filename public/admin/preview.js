/* Live preview for blog posts in the editor. Mirrors the post page closely
   enough for authors to judge layout; the real page is built by Next.js. */
/* global CMS, createClass, h */
(function () {
  CMS.registerPreviewStyle("/admin/preview.css");
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function formatDate(v) {
    if (!v) return "";
    var p = String(v).slice(0, 10).split("-");
    var m = MONTHS[Number(p[1]) - 1];
    return m ? Number(p[2]) + " " + m + " " + p[0] : String(v);
  }
  // Posts store photos by their public address (/images/blog/<slug>/<file>),
  // but the editor keeps photos uploaded in this session under their place in
  // the content repo (images/<slug>/<file>). Looking a photo up by its public
  // address misses that copy, so the preview showed a broken image until the
  // post was published. Look photos up by their repo path instead.
  var PUBLIC_IMAGE = /^(?:https?:\/\/[^/]+)?\/images\/blog\/([a-z0-9-]+)\/([^?#]+)$/;
  function repoPath(src) {
    var m = PUBLIC_IMAGE.exec(src || "");
    return m ? "images/" + m[1] + "/" + m[2] : null;
  }
  function localSrc(getAsset, src) {
    var path = repoPath(src);
    if (!path) return null;
    var url = String(getAsset(path) || "");
    return url.indexOf("blob:") === 0 ? url : null;
  }
  // The small thumbnail in the form is drawn by the editor, outside this
  // preview, so it can't be given the right address up front. When it fails
  // to load, swap in the uploaded copy using the lookup the preview last had.
  var latestGetAsset = null;
  document.addEventListener("error", function (e) {
    var img = e.target;
    if (!latestGetAsset || !img || img.tagName !== "IMG") return;
    var local = localSrc(latestGetAsset, img.getAttribute("src"));
    if (local) img.setAttribute("src", local);
  }, true);
  // SEO rules and checks shared with the build (lib/seo/browser.ts, bundled to
  // /admin/seo-lib.js by prepare.ts). If it failed to load, posts still preview.
  var Seo = window.LidrSeo;
  function googleCard(title, path, description) {
    var crumbs = path.split("/").filter(Boolean);
    return h("div", { className: "serp" },
      h("p", { className: "serp-url" }, ["lidr.io"].concat(crumbs).join(" \u203a ")),
      h("p", { className: "serp-title" }, title),
      h("p", { className: "serp-desc" }, description || "Google will pick text from the page.")
    );
  }
  // The author's name and role for the byline, from what the Author field
  // (a relation to Settings → Authors) hands the preview: Decap passes the
  // whole authors file as metadata under fieldsMetaData.author.settings.<slug>.
  // Not known yet (or no author) → null, and the preview shows no byline.
  function authorFor(fieldsMetaData, slug) {
    if (!slug || !fieldsMetaData || !fieldsMetaData.getIn) return null;
    var file = fieldsMetaData.getIn(["author", "settings", slug]);
    var list = file && file.get && file.get("authors");
    if (!list || !list.find) return null;
    var a = list.find(function (x) { return x && x.get && x.get("slug") === slug; });
    return a && a.get("name") ? { name: a.get("name"), role: a.get("role") || "" } : null;
  }
  function problems(list) {
    return list.length
      ? h("ul", { className: "problems" }, list.map(function (p, i) { return h("li", { key: i }, p.message); }))
      : h("p", { className: "ok" }, "No problems found.");
  }
  var PostPreview = createClass({
    // Photos inside the post text are rendered by the editor itself, so swap
    // their addresses after each render.
    componentDidMount: function () { this.fixImages(); },
    componentDidUpdate: function () { this.fixImages(); },
    setRoot: function (el) { this.root = el; },
    fixImages: function () {
      if (!this.root) return;
      var getAsset = this.props.getAsset;
      var imgs = this.root.querySelectorAll(".prose img");
      for (var i = 0; i < imgs.length; i++) {
        var local = localSrc(getAsset, imgs[i].getAttribute("src"));
        if (local && imgs[i].getAttribute("src") !== local) imgs[i].setAttribute("src", local);
      }
    },
    render: function () {
      latestGetAsset = this.props.getAsset;
      var entry = this.props.entry;
      var get = function (k) { return entry.getIn(["data", k]); };
      var cover = get("cover");
      var coverUrl = cover ? localSrc(this.props.getAsset, cover) || String(this.props.getAsset(cover) || "") : null;
      var updated = get("updated");
      var author = authorFor(this.props.fieldsMetaData, get("author"));
      return h(
        "article",
        { className: "post", ref: this.setRoot },
        get("draft") ? h("p", { className: "notice" }, "Hidden: this post won't appear on lidr.io while 'Hide this post' is on.") : null,
        get("redirectTo") ? h("p", { className: "notice" }, "Retired: visitors will be sent to " + get("redirectTo")) : null,
        get("noindex") ? h("p", { className: "notice" }, "Hidden from Google: the post stays on the blog, but Google won't list it.") : null,
        // How the post looks in Google, above the page mirror so the title block stays as on lidr.io.
        Seo ? h("div", { className: "post-seo" },
          googleCard(get("title") ? Seo.displayedTitle(get("title"), false) : "Untitled post", "/blog/" + (entry.get("slug") || "") + "/", get("description")),
          h("p", { className: "address" }, "Web address: lidr.io/blog/" + (entry.get("slug") || "\u2026") + "/ (to change it on a live post, ask Claude to move the post, or a developer)")
        ) : null,
        h("p", { className: "crumb" }, "Blog"),
        h("h1", { className: "title" }, get("title") || "Untitled post"),
        h("div", { className: "bar" }),
        // Same text as the live page (components/Blog/PostArticle.tsx).
        author ? h("p", { className: "byline" }, "By " + author.name + (author.role ? ", " + author.role : "")) : null,
        h("p", { className: "meta" }, formatDate(get("date")), updated ? h("span", null, "Updated " + formatDate(updated)) : null),
        coverUrl ? h("img", { className: "cover", src: coverUrl, alt: get("coverAlt") || "" }) : null,
        h("div", { className: "prose" }, this.props.widgetFor("body"))
      );
    },
  });
  if (!Seo) {
    CMS.registerPreviewTemplate("blog", PostPreview);
    return;
  }
  function count(n) {
    var t = Seo.SEO_RULES.title;
    return h("p", { className: n < t.min || n > t.max ? "count over" : "count" }, n + " of " + t.max + " characters as Google shows it");
  }
  function pagePreview(key) {
    return createClass({
      render: function () {
        var e = this.props.entry;
        var get = function (k) { var v = e.getIn(["data", k]); return v === undefined || v === null || v === "" ? undefined : v; };
        var o = { title: get("title"), description: get("description"), shareImage: get("shareImage"), shareImageAlt: get("shareImageAlt"), noindex: get("noindex") === true };
        // Empty fields keep the page's current text, so show that (as Google shows it).
        var current = Seo.currentGoogleText(key);
        var shown = o.title ? Seo.displayedTitle(o.title, key === "home") : current.title;
        return h("div", { className: "seo-preview" },
          h("h2", null, "How " + Seo.PAGE_LABELS[key] + " looks in Google"),
          googleCard(shown, Seo.PAGE_PATHS[key], o.description || current.description),
          o.title ? count(Seo.charCount(shown)) : null,
          o.noindex ? h("p", { className: "notice" }, "Hidden from Google: this page won't appear in search results.") : null,
          problems(Seo.pageFieldIssues(key, o))
        );
      },
    });
  }
  // Decap picks a file collection's preview by FILE name and a folder collection's by
  // collection name, in one shared list. The SEO: Pages file "blog" (Blog home) has the
  // same name as the posts collection, so each page template checks which collection
  // it is drawing for and hands posts to PostPreview.
  var PAGES_COLLECTION = "seo-pages";
  Seo.PAGE_KEYS.forEach(function (key) {
    var Page = pagePreview(key);
    var Other = key === "blog" ? PostPreview : null;
    CMS.registerPreviewTemplate(key, createClass({
      render: function () {
        var c = this.props.collection;
        if (c && c.get("name") === PAGES_COLLECTION) return h(Page, this.props);
        return Other ? h(Other, this.props) : null;
      },
    }));
  });
  CMS.registerPreviewTemplate("seo-redirects", createClass({
    render: function () {
      var e = this.props.entry;
      var from = String(e.getIn(["data", "from"]) || "");
      var to = String(e.getIn(["data", "to"]) || "");
      var shownFrom = from.trim() ? Seo.normaliseFrom(from) : "/old-page/";
      var shownTo = to.trim() ? Seo.normaliseTarget(to) || to : "/new-page/";
      return h("div", { className: "seo-preview" },
        h("h2", null, "Redirect"),
        h("p", { className: "redirect-row" }, shownFrom + "  \u2192  " + shownTo),
        from.trim() && to.trim() ? problems(Seo.redirectRowIssues(from, to)) : h("p", { className: "hint" }, "Fill in both addresses to check them."),
        h("p", { className: "hint" }, "Chains, loops and clashes with live pages are checked when the site builds; see lidr.io/admin/seo/.")
      );
    },
  }));
})();
