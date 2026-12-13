import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

describe("Content-Security-Policy", () => {
  it("allows exactly the legacy page's inline script by hash", () => {
    const html = readFileSync("public/legacy/index.html", "utf8");
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!);
    expect(scripts).toHaveLength(1);
    const hash = "sha256-" + createHash("sha256").update(scripts[0]!).digest("base64");
    const toml = readFileSync("netlify.toml", "utf8");
    expect(toml).toContain(`'${hash}'`);
    expect(toml).not.toMatch(/script-src[^;]*'unsafe-inline'/);
  });

  it("new app has no inline scripts", () => {
    const html = readFileSync("index.html", "utf8");
    expect(html).not.toMatch(/<script>(?!\s*<\/script>)/);
  });
});
