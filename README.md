# LendLoop

<!--toc:start-->

- [LendLoop](#lendloop)
  - [Run it locally](#run-it-locally)
    - [Try it](#try-it)
    - [Checks](#checks)
  - [Environment variables](#environment-variables)
  - [Architecture](#architecture)
  - [Automation](#automation)
  - [Security](#security)
  - [Data minimization](#data-minimization)
  - [What I would change for production](#what-i-would-change-for-production)

<!--toc:end-->

**Borrow what you need. Lend what you don’t.**

A neighborhood tool-lending board. Neighbors list tools and ask to borrow each other's. n8n emails people when a request changes and reminds borrowers who are late.

Next.js (App Router) · Clerk · Convex · n8n · TypeScript

## Run it locally

You need Node 22+, Docker, and a free [Clerk](https://clerk.com) app. Convex runs on your machine, so it needs no account.

**1. Clerk.** In the Clerk dashboard:

- Copy the publishable key, the secret key and the Frontend API URL from "API keys".
- Under "JWT templates", create a template named exactly `convex` with these claims:

  ```json
  {
    "aud": "convex",
    "name": "{{user.full_name}}",
    "email": "{{user.primary_email_address}}",
    "email_verified": "{{user.email_verified}}"
  }
  ```

- Optional: turn on first and last name for sign-up. Without a name, people appear as "Neighbor".

**2. Install and create the env files.**

```sh
npm install
cp .env.example .env.local        # then paste the two Clerk keys into it
cp n8n/.env.example n8n/.env
for key in N8N_ENCRYPTION_KEY N8N_WEBHOOK_SECRET N8N_CALLBACK_SECRET; do
  sed -i.bak "s/^$key=.*/$key=$(openssl rand -hex 32)/" n8n/.env
done; rm n8n/.env.bak
```

**3. Configure Convex.** If asked, choose to run locally without an account.

```sh
npx convex init
. n8n/.env
npx convex env set CLERK_JWT_ISSUER_DOMAIN https://your-app.clerk.accounts.dev   # the Frontend API URL
npx convex env set N8N_WEBHOOK_URL http://localhost:5678/webhook/lendloop-events
npx convex env set N8N_WEBHOOK_SECRET "$N8N_WEBHOOK_SECRET"
npx convex env set N8N_CALLBACK_SECRET "$N8N_CALLBACK_SECRET"
```

**4. Start everything**, each in its own terminal.

```sh
npx convex dev
npm run dev
cd n8n && docker compose up
```

|                                                              |                       |
| ------------------------------------------------------------ | --------------------- |
| App                                                          | <http://localhost:3000> |
| Emails (local inbox, nothing leaves your machine)            | <http://localhost:8025> |
| n8n editor (asks you to create a local owner on first visit) | <http://localhost:5678> |

`docker compose up` loads the credentials and publishes the workflows for you. The repository is the source of truth: changes made in the n8n editor are overwritten the next time you run it.

**If something is off**

- "Something went wrong" on the home page: Convex is not running. Start `npx convex dev`.
- You switched to another Clerk app: create the `convex` JWT template there too, and set `CLERK_JWT_ISSUER_DOMAIN` again (step 3).

Using a cloud Convex deployment instead? It cannot reach `localhost`, so expose n8n through a tunnel, set `N8N_WEBHOOK_URL` to that address, and set `CONVEX_SITE_URL` in `n8n/.env` to your `.convex.site` URL.

### Try it

1. Sign in, then add demo neighbors, tools and an overdue loan of your own:
   `npx convex run seed:demo '{"email":"you@example.com"}'`
2. Request a tool. The lender's email arrives in the local inbox and the loan shows "Request email sent just now".
3. In n8n, open "LendLoop: overdue reminders" and click **Execute workflow**. You get a reminder. Run it again: no second email.
4. Make yourself admin: `npx convex run users:setRole '{"email":"you@example.com","role":"admin"}'`

### Checks

`npm test` · `npm run lint` · `npm run typecheck` · `npm run build`

## Environment variables

| Variable                                                                     | Where                 | Purpose                                                 |
| ---------------------------------------------------------------------------- | --------------------- | ------------------------------------------------------- |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`                      | `.env.local`          | Clerk                                                   |
| `CONVEX_DEPLOYMENT`, `NEXT_PUBLIC_CONVEX_URL`, `NEXT_PUBLIC_CONVEX_SITE_URL` | `.env.local`          | Written by the Convex CLI                               |
| `CLERK_JWT_ISSUER_DOMAIN`                                                    | Convex                | Whose sign-in tokens to accept                          |
| `N8N_WEBHOOK_URL`                                                            | Convex                | Where to send events                                    |
| `N8N_WEBHOOK_SECRET`                                                         | Convex and `n8n/.env` | Convex signs, n8n verifies                              |
| `N8N_CALLBACK_SECRET`                                                        | Convex and `n8n/.env` | n8n signs, Convex verifies                              |
| `N8N_ENCRYPTION_KEY`                                                         | `n8n/.env`            | Encrypts credentials inside n8n                         |
| `CONVEX_SITE_URL`, `ALERT_EMAIL`                                             | `n8n/.env`            | Where n8n calls Convex, and who hears about failed runs |

The Convex variables are declared in `convex/convex.config.ts`, so a deploy fails if one is missing.

## Architecture

```mermaid
flowchart LR
  Browser -->|Clerk session| Next[Next.js]
  Browser <-->|live queries, Clerk JWT| Convex[(Convex)]
  Next -->|public tool list| Convex
  Convex -->|1. signed event: ID only| N8N[n8n]
  N8N -->|2. signed claim: gets one address and the message details| Convex
  N8N -->|3. email| Mail[Mail server]
  N8N -->|4. signed result: sent or failed| Convex
```

| Path                                      | What is there                                                       |
| ----------------------------------------- | ------------------------------------------------------------------- |
| `convex/access.ts`                        | `requireUser` and `requireAdmin`, used by every non-public function |
| `convex/tools.ts`, `loans.ts`, `users.ts` | The app's rules                                                     |
| `convex/notifications.ts`                 | Outbox: send, retry, claim, record results                          |
| `convex/signing.ts`, `http.ts`            | HMAC, and the three endpoints n8n calls                             |
| `n8n/workflows/`                          | Two main workflows and three they share                             |
| `components/`                             | The UI, one file per view                                           |

**One record per loan.** A request and the loan it becomes are the same document: `requested → approved → returned`, or `declined` / `cancelled`. "Overdue" is worked out from the end date, never stored, so it cannot be wrong. Convex mutations are transactions, so two approvals for the same days cannot both succeed.

**One table for notifications.** It is n8n's queue, the record that prevents duplicates, and the activity shown on each loan.

## Automation

| Workflow                 | Starts                     | Does                                                         |
| ------------------------ | -------------------------- | ------------------------------------------------------------ |
| Request notification     | Signed webhook from Convex | Verifies it, answers 202, delivers it                        |
| Overdue reminders        | Daily at 09:00 UTC         | Fetches the IDs of today's unsent reminders, delivers each   |
| Deliver one notification | Called by both             | Claims it, writes the message, emails it, reports the result |
| Call Convex (signed)     | Called by the others       | The only place that signs and calls Convex                   |
| Failure alert            | Any failed run             | Emails the operator a link to the run                        |

**Why n8n claims before sending.** Convex retries a webhook when it gets no answer, even if n8n did receive it. So a run must first claim the notification, and only one run can. Repeated webhooks, a second reminder run, a restarted run and repeated results all change nothing. A claim is also refused when the email no longer makes sense, such as a request that was cancelled in the meantime.

One case remains: if the mail server accepts a message but the connection drops before it says so, n8n tries again and the person gets it twice.

**When something breaks**

| Failure          | What happens                                                                                                                                          |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| n8n is down      | The loan change is already saved. Convex retries for about 10 minutes, then marks the notification failed. A missed 09:00 run starts when n8n is back |
| Email fails      | 3 tries, then marked failed and an alert is sent. Other reminders in the batch are not affected                                                       |
| Convex is down   | n8n tries 5 times, then the run fails and an alert is sent                                                                                            |
| n8n dies halfway | An alert is sent when n8n restarts. After 30 minutes Convex marks it "not confirmed". It may have been sent, so it is not sent again                  |

Failed and unconfirmed notifications are listed on the admin page. That matters when the mail server is the problem, because then the alert email fails too.

## Security

**Access is enforced in Convex.** The UI hides buttons, but every function checks the caller itself.

|                                                       | Visitor | User | Admin |
| ----------------------------------------------------- | :-----: | :--: | :---: |
| See available tools (name, category)                  |    ✓    |  ✓   |   ✓   |
| List tools; edit and delete their own                 |         |  ✓   |   ✓   |
| Request tools; act on loans they are part of          |         |  ✓   |   ✓   |
| Remove any listing, see all loans, set Trusted Lender |         |      |   ✓   |

- Only the lender can approve, decline or mark a loan returned. An admin cannot act on other people's loans.
- Roles are stored in Convex, not in the sign-in token, so a change applies at once. No public function can change a role.
- Someone else's loan and a loan that does not exist give the same error.
- An account needs a verified email address, because notifications go to it and roles are granted by it.

**Signed in both directions.** Each request carries an HMAC-SHA256 of its exact body. The body includes the time it was sent, and requests older than 5 minutes are refused. Calls to Convex also include the endpoint's path, so a request cannot be reused on another endpoint. Each direction has its own secret, and signatures are compared in constant time.

**Secrets** live in environment variables and n8n's encrypted credentials. The workflow files refer to credentials by name only.

**Headers.** The app sets a Content-Security-Policy, blocks framing, and turns off content sniffing.

## Data minimization

- From Clerk, LendLoop keeps an email address and a short name ("Priya S."), nothing else.
- No function returns an email address to a browser, including to admins.
- The webhook carries an ID only. n8n gets one address, for one message, when it claims it.
- Signed-in neighbors see which days a tool is booked, not who has it. Visitors do not see booked tools at all.
- n8n discards successful runs and keeps failed ones for 7 days. Alert emails link to the run instead of quoting it.

## What I would change for production

- **Hosting.** n8n on HTTPS with Postgres, its editor behind SSO, and separate instances per environment.
- **Email.** A real provider with SPF, DKIM and DMARC, plus an unsubscribe link for reminders.
- **Alerts.** Send workflow failures to a pager or Slack, so they do not depend on email. Send Convex and Next.js errors to Sentry or Datadog.
- **Abuse.** Rate limits on listing and requesting, per user.
- **Privacy.** Account deletion through Clerk's `user.deleted` webhook, data export, and a retention limit for old loans and notifications.
- **Audit.** A log of admin actions: who removed a listing or changed Trusted Lender, and when.
- **Secrets.** A secret manager, and a key ID in each signature so secrets can be rotated without downtime.
- **CSP.** Use nonces. Clerk's default policy still allows inline scripts.
- **Scale and dates.** Pagination, and the neighborhood's own time zone. Days currently change at midnight UTC. The places to change are marked `shortcut:` in the code.
- **Recovery.** A "send again" button for failed notifications.
- **CI.** Run the checks above on every pull request.

Decisions the brief left open are recorded in [SPEC.md](SPEC.md).
