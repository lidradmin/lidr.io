// lib/seo/parse.test.ts
import { describe, expect, test } from "vitest";
import { parseSeoFiles } from "./parse";

describe("parseSeoFiles", () => {
  test("reads pages, redirects, site and authors", () => {
    const { content, issues } = parseSeoFiles({
      "seo/pages/pricing.yml": "title: Pricing for site teams\ndescription: Plans for every team.\nnoindex: false\n",
      "seo/redirects/old-features.yml": "from: /old-features/\nto: /features/\nnote: renamed\n",
      "seo/site.yml": "aiCrawlers: block\nprofiles:\n  linkedin: https://www.linkedin.com/company/lidr-io\nverification:\n  google: abc\n",
      "authors.yml": "authors:\n  - slug: eoin\n    name: Eoin Smith\n    role: Site manager\n",
    });
    expect(issues).toEqual([]);
    expect(content.pages.pricing).toEqual({ title: "Pricing for site teams", description: "Plans for every team." });
    expect(content.redirects).toEqual([{ id: "old-features", from: "/old-features/", to: "/features/", note: "renamed" }]);
    expect(content.site).toEqual({ aiCrawlers: "block", profiles: { linkedin: "https://www.linkedin.com/company/lidr-io" }, verification: { google: "abc" } });
    expect(content.authors).toEqual([{ slug: "eoin", name: "Eoin Smith", role: "Site manager" }]);
  });

  test("unreadable YAML is reported and skipped; unknown page files are warned", () => {
    const { content, issues } = parseSeoFiles({ "seo/pages/home.yml": "title: [oops", "seo/pages/careers.yml": "title: X" });
    expect(content.pages).toEqual({});
    expect(issues.map((i) => [i.severity, i.target.entry])).toEqual([
      ["warning", "careers"],
      ["error", "home"],
    ]);
  });

  test("empty files are fine", () => {
    expect(parseSeoFiles({ "seo/site.yml": "" }).issues).toEqual([]);
  });
  test("wrong-typed values are warned about instead of vanishing", () => {
    const { content, issues } = parseSeoFiles({
      "authors.yml": "authors:\n  - slug: eoin\n    name: Eoin\n    role: [a, b]\n",
      "seo/pages/gdpr.yml": "noindex: \"true\"\n",
      "seo/pages/terms.yml": "title: [a, b]\ndescription: {a: 1}\nnoindex: yes\n",
      "seo/redirects/x.yml": "from: /x/\nto: /about/\nnote: [a]\n",
      "seo/site.yml": "aiCrawlers: false\nprofiles: https://x.com/lidr\nverification:\n  google: [a]\n",
    });
    expect(content.pages).toEqual({});
    expect(content.authors).toEqual([{ slug: "eoin", name: "Eoin" }]);
    expect(content.redirects).toEqual([{ id: "x", from: "/x/", to: "/about/" }]);
    expect(content.site).toEqual({ aiCrawlers: "false" });
    expect(issues.map((i) => [i.severity, i.target.entry, i.target.field])).toEqual([
      ["warning", "authors", "eoin.role"],
      ["warning", "gdpr", "noindex"],
      ["warning", "terms", "title"],
      ["warning", "terms", "description"],
      ["warning", "terms", "noindex"],
      ["warning", "x", "note"],
      ["warning", "site", "profiles"],
      ["warning", "site", "verification.google"],
    ]);
  });

  test("verification that isn't a map is warned", () => {
    const { content, issues } = parseSeoFiles({ "seo/site.yml": "verification: abc\n" });
    expect(content.site).toEqual({});
    expect(issues.map((i) => i.target.field)).toEqual(["verification"]);
  });
});
