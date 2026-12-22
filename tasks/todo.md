# Plan: LendLoop V1

Spec: [SPEC.md](../SPEC.md). Order follows dependencies. The riskiest part, the n8n integration, is proven before the UI is built on it.

- [ ] **1. Backend rules.** Schema, access helpers, users, tools, loans.
  - Accept: access control, transitions and date conflicts behave as in the spec.
  - Verify: `npm test`
- [ ] **2. Notification outbox and signed endpoints.** Dispatch with retries, claim, report, expiry.
  - Accept: bad, stale and cross-endpoint signatures get 401; repeats change nothing.
  - Verify: `npm test`
- [ ] **3. n8n.** docker-compose, credential setup, five workflows.
  - Accept: `docker compose up` gives a working instance with no manual import.
  - Verify: real events against local Convex, emails read back from the local inbox.
- [ ] **Checkpoint:** tests pass, and the failure cases (wrong secret, mail down, Convex down) are visible.
- [ ] **4. Public page and sign-in.**
  - Verify: page HTML contains tool names and categories, and no owner data.
- [ ] **5. Signed-in views.** Board, My listings, My requests, Incoming, Admin.
  - Verify: browser pass as lender, borrower and admin, at phone and desktop width.
- [ ] **6. README.** Setup, env vars, architecture, security, production notes.
  - Verify: the setup commands are the ones actually run.
- [ ] **Checkpoint:** lint, types, tests and build pass; no secrets in the tree.

## Risks

| Risk | Mitigation |
|---|---|
| n8n retries a node for all its items, re-sending emails | Deliver one item per execution |
| Webhook accepted but the response is lost, so Convex retries | n8n must claim the event; the second claim gets nothing |
| n8n accepts an event, then dies | Convex marks it failed or unconfirmed after 30 minutes |
