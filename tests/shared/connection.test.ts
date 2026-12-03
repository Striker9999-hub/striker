import { describe, expect, it } from "vitest";
import {
  CONNECTION_CODE_PREFIX,
  formatConnectionCode,
  isValidWebAppUrl,
  maskEmail,
  parseConnectionCode,
  webAppUrlProblem,
} from "@/shared/connection";

const URL = "https://script.google.com/macros/s/AKfycbTestDeployment0123456789abcdef/exec";
const WS_URL = "https://script.google.com/a/macros/example.com/s/AKfycbTestDeployment0123456789abcdef/exec";
const SECRET = "0123456789abcdef".repeat(4);
const b64url = (s: string) => Buffer.from(s, "utf8").toString("base64url");
const code = (obj: unknown) => CONNECTION_CODE_PREFIX + b64url(JSON.stringify(obj));

describe("web app URL", () => {
  it.each([
    [URL, true],
    [URL.replace("/exec", "/dev"), false],
    [`${URL}?x=1`, false],
    [`${URL}/`, false],
    ["http://script.google.com/macros/s/AKfycbTestDeployment0123456789abcdef/exec", false],
    ["https://script.google.com.evil.example/macros/s/AKfycbTestDeployment0123456789abcdef/exec", false],
    ["https://script.google.com/macros/s/short/exec", false],
    // Google Workspace accounts
    [WS_URL, true],
    ["https://script.google.com/a/macros/sub.Example-Corp.co.uk/s/AKfycbTestDeployment0123456789abcdef/exec", true],
    ["https://script.google.com/a/macros/example/s/AKfycbTestDeployment0123456789abcdef/exec", false], // one label
    ["https://script.google.com/a/macros/-bad.com/s/AKfycbTestDeployment0123456789abcdef/exec", false],
    ["https://script.google.com/a/macros/ex ample.com/s/AKfycbTestDeployment0123456789abcdef/exec", false],
    ["https://script.google.com/a/macros/evil.com/x/s/AKfycbTestDeployment0123456789abcdef/exec", false],
    ["https://script.google.com/a/macros/example.com/s/AKfycbTestDeployment0123456789abcdef/dev", false],
    ["https://script.google.com/a/example.com/macros/s/AKfycbTestDeployment0123456789abcdef/exec", false], // legacy form
    ["https://script.google.com/a/macros/example.com@evil.com/s/AKfycbTestDeployment0123456789abcdef/exec", false],
  ])("isValidWebAppUrl(%s) = %s", (url, ok) => {
    expect(isValidWebAppUrl(url)).toBe(ok);
  });

  it.each([
    [undefined, "empty"],
    ["   ", "empty"],
    [` ${URL}\n`, null],
    [URL.replace("/exec", "/dev"), "dev"],
    [WS_URL, null],
    [WS_URL.replace("/exec", "/dev"), "dev"],
    [`${URL.replace("/exec", "/dev")}?usp=x`, "dev"],
    ["https://script.google.com/macros/library/d/abc/1", "invalid"],
    ["not a url", "invalid"],
  ])("webAppUrlProblem(%j) = %s", (raw, problem) => {
    expect(webAppUrlProblem(raw)).toBe(problem);
  });
});

describe("connection code", () => {
  it("round-trips and matches standard base64url", () => {
    const c = formatConnectionCode(URL, SECRET);
    expect(c).toBe(code({ u: URL, s: SECRET }));
    expect(parseConnectionCode(c)).toEqual({ url: URL, secret: SECRET });
    expect(parseConnectionCode(`  ${c}\n`)).toEqual({ url: URL, secret: SECRET });
  });

  it("round-trips every padding length", () => {
    for (let n = 0; n < 3; n++) {
      const url = URL.replace("AKfycb", `AKfycb${"x".repeat(n)}`);
      expect(parseConnectionCode(formatConnectionCode(url, SECRET))).toEqual({ url, secret: SECRET });
    }
  });

  it("round-trips a Google Workspace URL", () => {
    expect(parseConnectionCode(formatConnectionCode(WS_URL, SECRET))).toEqual({ url: WS_URL, secret: SECRET });
  });

  it("refuses to format invalid values", () => {
    expect(() => formatConnectionCode(URL.replace("/exec", "/dev"), SECRET)).toThrow();
    expect(() => formatConnectionCode(URL, SECRET.slice(1))).toThrow();
  });

  it.each([
    ["not a string", 42],
    ["wrong prefix", `striker2.${b64url(JSON.stringify({ u: URL, s: SECRET }))}`],
    ["no prefix", b64url(JSON.stringify({ u: URL, s: SECRET }))],
    ["standard base64 characters", `${code({ u: URL, s: SECRET })}+/`],
    ["padding", `${code({ u: URL, s: SECRET })}==`],
    ["bad length", `${code({ u: URL, s: SECRET })}A`],
    ["not JSON", CONNECTION_CODE_PREFIX + b64url("hello")],
    ["array", code([URL, SECRET])],
    ["extra key", code({ u: URL, s: SECRET, x: 1 })],
    ["missing key", code({ u: URL })],
    ["/dev URL", code({ u: URL.replace("/exec", "/dev"), s: SECRET })],
    ["query string", code({ u: `${URL}?a=1`, s: SECRET })],
    ["other host", code({ u: URL.replace("script.google.com", "evil.example"), s: SECRET })],
    ["short secret", code({ u: URL, s: SECRET.slice(2) })],
    ["uppercase secret", code({ u: URL, s: SECRET.toUpperCase() })],
    ["numeric secret", code({ u: URL, s: 123 })],
  ])("rejects %s", (_label, value) => {
    expect(parseConnectionCode(value)).toBeNull();
  });

  it("rejects a non-canonical encoding of a valid code", () => {
    const c = formatConnectionCode(URL, SECRET);
    const body = c.slice(CONNECTION_CODE_PREFIX.length);
    if (body.length % 4 === 0) return; // no spare bits to flip
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    const last = alphabet.indexOf(body.at(-1)!);
    const tweaked = CONNECTION_CODE_PREFIX + body.slice(0, -1) + alphabet[last ^ 1];
    expect(parseConnectionCode(tweaked)).toBeNull();
  });
});

describe("maskEmail", () => {
  it.each([
    ["garena@gmail.com", "g•••@gmail.com"],
    ["a@b.co", "a•••@b.co"],
    ["", "•••"],
    ["@x.com", "•••"],
  ])("%s → %s", (email, masked) => {
    expect(maskEmail(email)).toBe(masked);
  });
});
