# Spec: LendLoop — V1

Source: the "LendLoop" take-home brief. This file records what is being built, the decisions the brief leaves open, and how we know it is done.

## Objective

Neighbors list tools, ask to borrow each other's, and get notified and reminded by n8n. A visitor sees only what is available. A signed-in user acts only on their own listings and loans. An admin moderates.

## Tech stack

Next.js 16 (App Router), Clerk, Convex, n8n 2.x (Docker), TypeScript, Tailwind 4. Tests: Vitest with `convex-test`.

## Commands

| Task | Command |
|---|---|
| App and backend | `npx convex dev` and `npm run dev` |
| n8n and local inbox | `cd n8n && docker compose up` |
| Tests | `npm test` |
| Lint, types, build | `npm run lint`, `npm run typecheck`, `npm run build` |

## Structure

```
app/            pages: / is public, (app)/ is signed-in
components/     client components shared by pages
convex/         schema, access control, functions, HTTP endpoints, tests
lib/            formatting shared by components
n8n/            docker-compose, setup script, exported workflows
```

## Decisions the brief leaves open

1. **Roles live in the Convex `users` table**, not in the Clerk token, so a change applies at once. The first admin is set from the CLI; no public function can change a role.
2. **A request and a loan are one record.** `requested → approved | declined | cancelled`, `approved → returned`. "Overdue" is derived (`approved` and past the end date), never stored.
3. **The lender marks a loan returned.** The borrower cannot close their own loan.
4. **A borrower can cancel a request** that has not been answered.
5. **An owner cannot delete a tool that is lent out; an admin can.** Loans keep the tool's name, so history survives. Open requests are declined and the borrowers notified.
6. **Webhooks carry an event ID and nothing personal.** n8n claims each notification from Convex and only then receives an address.
7. **At most one reminder per loan per day.** If a run dies between claiming and confirming, the notification is shown as unconfirmed, not sent twice.
8. **Dates are calendar days in UTC.**

## Success criteria

Public page
- [x] Signed-out visitors see the tagline, a Clerk sign-in button, and available tools with name and category only.

Access control, enforced in Convex and covered by tests
- [x] Every non-public function rejects anonymous callers.
- [x] Users can edit and delete only their own tools, and act only on loans they are part of, in the right role.
- [x] Only an admin can remove any listing, view all loans, or change Trusted Lender.
- [x] No public function returns an email address.

Lending
- [x] Request, approve, decline, cancel and return work. Overlapping approvals are rejected.
- [x] All tools (filter by category, availability), My listings, My requests, Incoming requests.

Automation
- [x] Creating a request or changing its status produces one email through n8n.
- [x] The daily workflow reminds each overdue borrower and writes the result back.
- [x] Bad, stale or cross-endpoint signatures are rejected in both directions.
- [x] Repeating a webhook, a claim or a write-back creates no second record or email.
- [x] A failed run is retried, then visible in the app's admin page and as an alert email.
- [x] Each loan shows recent activity such as "Reminder sent 2 days ago".
- [x] No secret appears in code or exported workflow JSON.

## Testing strategy

- `convex-test` for access control, state transitions, date conflicts, idempotency and signatures.
- One real end-to-end run against local Convex, real n8n and a local inbox, including failure cases.
- A browser pass over the signed-out and signed-in UI.

## Boundaries

- Always: check access in Convex; validate input there; keep secrets in env or n8n credentials.
- Ask first: pushing to GitHub, deploying, creating accounts.
- Never: commit secrets, return emails to clients, send personal data in a webhook.

## Out of scope (deferred)

Messaging between neighbors, photos, search, pagination, ratings, deposits, calendar sync, manual resend of a failed notification.
