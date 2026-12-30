import { describe, expect, test } from "vitest";
import { currentGoogleText, SITE_DESCRIPTION, SITE_TITLE } from "./defaults";

describe("currentGoogleText (what Google shows with no SEO override)", () => {
  test("adds the title suffix except on the home page", () => {
    expect(currentGoogleText("about").title).toBe("About | Lidr.io");
    expect(currentGoogleText("home").title).toBe("Smart, Scalable Solutions to Simplify Your Workflow | LIDR.IO");
    expect(currentGoogleText("blog")).toEqual({ title: "Blog: Site Photo and Reporting Guides | Lidr.io", description: "Practical guides for construction teams on capturing, organising and reporting site photos." });
  });
  test("a page without its own text shows the site defaults", () => {
    expect(currentGoogleText("download")).toEqual({ title: SITE_TITLE, description: SITE_DESCRIPTION });
    expect(SITE_TITLE).toBe("Lidr.io — Construction Photo Documentation & Reporting");
  });
});
