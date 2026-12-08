/**
 * Provider error classes (docs/ai-providers-design.md §16.1). Every adapter
 * maps a failure to one class; each class has one action and one plain
 * message, with a fix button where one helps. Provider replies are only
 * matched against patterns here, never shown or logged (NFR12).
 */

export type AiErrorClass =
  | "bad_key"
  | "quota_today"
  | "rate_limited"
  | "payment"
  | "model_gone"
  | "outage"
  | "timeout"
  | "blocked"
  | "offline"
  | "unreadable";

/** What the router does for each class. */
export type AiAction =
  /** Turn the provider off until the user fixes it; next provider. */
  | "disable"
  /** Skip the provider until its daily reset; next provider. */
  | "hold_today"
  /** Wait the provider's Retry-After once (≤ 60 s), then hold for today. */
  | "wait_once"
  /** List the provider's models, switch to the closest, retry once. */
  | "switch_model"
  /** Retry later with backoff (1, 5, 15, 60 min); next provider meanwhile. */
  | "backoff"
  /** Try the next provider now. */
  | "next"
  /** Retry once on the same provider, then the next one. */
  | "retry_then_next"
  /** Every provider is affected: stop the run's AI part. */
  | "stop";

export const ERROR_ACTIONS: Record<AiErrorClass, AiAction> = {
  bad_key: "disable",
  payment: "disable",
  quota_today: "hold_today",
  rate_limited: "wait_once",
  model_gone: "switch_model",
  outage: "backoff",
  // A timeout usually means the request was too big for the time: the caller splits or shortens it, so only move on.
  timeout: "next",
  blocked: "next",
  offline: "stop",
  // The caller retries an unreadable answer smaller or stricter (single companies, strict prompt).
  unreadable: "next",
};

export type FixKind = "check_key" | "open_billing" | "choose_model" | "allow_access" | "try_again";

export const FIX_BUTTONS: Record<AiErrorClass, { kind: FixKind; label: string } | null> = {
  bad_key: { kind: "check_key", label: "Check key" },
  payment: { kind: "open_billing", label: "Open billing" },
  model_gone: { kind: "choose_model", label: "Choose model" },
  blocked: { kind: "allow_access", label: "How to unblock" },
  offline: { kind: "try_again", label: "Try again" },
  quota_today: null,
  rate_limited: null,
  outage: null,
  timeout: null,
  unreadable: null,
};

/** The plain message for a class, naming the provider. */
export function errorMessage(cls: AiErrorClass, provider: string, extra: { host?: string; model?: string } = {}): string {
  switch (cls) {
    case "bad_key":
      return `${provider} didn't accept your key (it may be wrong or expired). ${provider} is turned off until you fix it.`;
    case "payment":
      return `${provider} needs payment or credit now (its free plan may have ended or run out). It's turned off until you add credit.`;
    case "quota_today":
      return `${provider}'s limit for today is used up. It's back tomorrow; other providers take over.`;
    case "rate_limited":
      return `${provider} is limiting requests right now (its per-minute limit); other providers take over meanwhile.`;
    case "model_gone":
      return `${provider} no longer offers ${extra.model ?? "this model"}.`;
    case "outage":
      return `${provider} is having problems right now. Striker tries it again later; other providers take over.`;
    case "timeout":
      return `${provider} didn't answer in time.`;
    case "blocked":
      return `The browser blocked replies from ${extra.host ?? provider} (an ad or privacy blocker or a network filter may be stopping it). Allow ${extra.host ?? "it"} there; other providers take over meanwhile.`;
    case "offline":
      return "You seem to be offline. Check your connection and try again.";
    case "unreadable":
      return `${provider}'s answer couldn't be read.`;
  }
}

export interface Classified {
  cls: AiErrorClass;
  /** From Retry-After or x-ratelimit-reset-*; milliseconds to wait. */
  retryAfterMs?: number;
}

const PAYMENT = /insufficient[_ ](?:quota|credits?|balance|funds)|payment required|billing|credit balance is too low|requires? (?:more )?credits|out of credits|free (?:tier|plan|trial)[^.]{0,40}(?:ended|expired|exhausted|over)|trial (?:has )?(?:ended|expired)/i;
const DAILY = /per[ _-]?day|daily|tokens per day|requests per day|\bTPD\b|\bRPD\b/i;
const MODEL_GONE = /model[^\n]{0,80}?(?:not found|does not exist|doesn't exist|decommissioned|deprecated|retired|no longer (?:supported|available)|not available)|model_not_found|model_decommissioned|unknown model|invalid model|no such model|NOT_FOUND/i;
/** A limit message (Groq's 429/413 bodies also link the billing page: "Need more tokens? Upgrade…"). */
const RATE = /rate limit|too many requests|try again in|tokens per (?:minute|day)|requests per (?:minute|day)|\b[TR]P[MD]\b|request too large/i;
const PAID_MODEL = /\b5035\b|requires? (?:the )?Workers Paid|paid (?:plan|billing method) (?:is )?required for this model/i;
const BAD_KEY = /API_KEY_INVALID|API key not valid|invalid[_ ]api[_ ]key|incorrect api key|invalid x-api-key|authentication|unauthori[sz]ed|expired/i;

/** Milliseconds from a Retry-After header (seconds or an HTTP date) or Groq's "2m59.5s" reset headers. */
export function retryAfterMs(headers: Pick<Headers, "get"> | undefined, now = Date.now()): number | undefined {
  if (!headers) return undefined;
  const ra = headers.get("retry-after");
  if (ra) {
    const secs = Number(ra);
    if (Number.isFinite(secs) && secs >= 0) return Math.round(secs * 1000);
    const at = Date.parse(ra);
    if (!Number.isNaN(at)) return Math.max(0, at - now);
  }
  const reset = headers.get("x-ratelimit-reset-requests") ?? headers.get("x-ratelimit-reset-tokens");
  if (reset) {
    const m = /^(?:(\d+)h)?(?:(\d+)m(?!s))?(?:([\d.]+)s)?(?:(\d+)ms)?$/.exec(reset.trim());
    if (m && m[0]) return Math.round(((+(m[1] ?? 0) * 60 + +(m[2] ?? 0)) * 60 + +(m[3] ?? 0)) * 1000 + +(m[4] ?? 0));
  }
  return undefined;
}

/** Maps an HTTP failure (status and reply text, never shown) to a class. */
export function classifyHttp(status: number, body: string, headers?: Pick<Headers, "get">): Classified {
  const wait = retryAfterMs(headers);
  const withWait = (cls: AiErrorClass): Classified => (wait === undefined ? { cls } : { cls, retryAfterMs: wait });
  if (status === 402) return { cls: "payment" };
  // A request bigger than the provider's per-minute token limit never fits: next provider (or a smaller request).
  if (status === 413) return { cls: "unreadable" };
  if (status === 429 && RATE.test(body)) return DAILY.test(body) ? withWait("quota_today") : withWait("rate_limited");
  // Cloudflare: a model that needs the paid plan answers 403 (internal error 5035) on the free plan; switch model, keep the provider.
  if (status === 403 && PAID_MODEL.test(body)) return { cls: "model_gone" };
  if ([400, 403, 429].includes(status) && PAYMENT.test(body)) return { cls: "payment" };
  if (status === 401) return { cls: "bad_key" };
  if (status === 403) return MODEL_GONE.test(body) && !BAD_KEY.test(body) ? { cls: "model_gone" } : { cls: "bad_key" };
  if (status === 429) return DAILY.test(body) ? withWait("quota_today") : withWait("rate_limited");
  if (status === 404) return { cls: "model_gone" };
  if (status === 408) return { cls: "timeout" };
  if (status >= 500) return withWait("outage");
  if (status === 400 && BAD_KEY.test(body)) return { cls: "bad_key" };
  if (status === 400 && MODEL_GONE.test(body)) return { cls: "model_gone" };
  return { cls: "unreadable" };
}
