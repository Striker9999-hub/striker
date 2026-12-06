/** A fake website for siteReader tests: url → response. */
export interface FakeRoute {
  status?: number;
  body?: string;
  type?: string;
  /** Final URL after redirects (Response.url). */
  redirectTo?: string;
  /** Throw like a network failure. */
  fail?: true;
  headers?: Record<string, string>;
}

export function fakeSiteFetch(routes: Record<string, FakeRoute>) {
  const calls: string[] = [];
  const fetch = async (input: string, init?: RequestInit): Promise<Response> => {
    calls.push(input);
    if (init?.credentials !== "omit") throw new Error("credentials must be omitted");
    const r = routes[input];
    if (!r) {
      const res = new Response("not found", { status: 404, headers: { "content-type": "text/html" } });
      Object.defineProperty(res, "url", { value: input });
      return res;
    }
    if (r.fail) throw new TypeError("Failed to fetch");
    const res = new Response(r.body ?? "", { status: r.status ?? 200, headers: { "content-type": r.type ?? "text/html; charset=utf-8", ...r.headers } });
    Object.defineProperty(res, "url", { value: r.redirectTo ?? input });
    return res;
  };
  return { fetch, calls };
}
