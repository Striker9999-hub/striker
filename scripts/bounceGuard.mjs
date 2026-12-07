/**
 * Bounce tests send to addresses that don't exist, which hurts the sending
 * account's reputation. They must never run from the real sending account:
 * only from a sender deployed in a separate Google test account.
 */

/**
 * Why the bounce test may not run, or null when it may.
 * `main` and `test` are { url, secret, accountId } for the sender in
 * STRIKER_CONNECTION_CODE (the real account) and in
 * STRIKER_BOUNCE_CONNECTION_CODE (the test account). accountId comes from
 * getStatus (sender 1.5.0+): a short hash of each sender's Google account.
 */
export function bounceAccountProblem(main, test) {
  if (!test || !test.url || !test.secret) {
    return "the bounce test needs a separate test account: deploy a Striker sender in another Google account and put its connection code in .env.test as STRIKER_BOUNCE_CONNECTION_CODE";
  }
  if (main && (test.url === main.url || test.secret === main.secret)) {
    return "STRIKER_BOUNCE_CONNECTION_CODE points at the same sender as STRIKER_CONNECTION_CODE; use a sender in a separate Google account";
  }
  if (!test.accountId) return "the test-account sender doesn't report its account (needs sender 1.5.0 and the email permission); can't confirm it's a separate account";
  if (!main || !main.accountId) return "the main sender doesn't report its account (needs sender 1.5.0); can't confirm the test account is a different one";
  if (test.accountId === main.accountId) return "both senders run in the same Google account; the bounce test must use a separate test account";
  return null;
}
