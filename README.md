# LendLoop

Neighbours lend each other tools. List a tool, request one for some dates, and the owner approves,
declines or marks it returned. n8n sends the notifications and daily overdue reminders (mocked: logged,
not emailed).

Next.js 16 · Convex · Clerk · n8n 3.7 (Docker) · Tailwind 4 · Vitest

## 1. Setup

You need Node 20.9+, Docker Desktop and a free [Clerk](https://clerk.com) account. Convex runs on your
machine: no account needed.

```bash
git clone https://github.com/lsalim/lendloop.git && cd lendloop
npm install
cp .env.example .env.local
```

**Clerk.** Create an application (email sign-in), then in the Clerk Dashboard:
1. Activate the [Convex integration](https://dashboard.clerk.com/apps/setup/convex) and copy the *Frontend API URL*.
2. **Sessions → Customize session token**, add the claims Convex reads:
   `{"email": "{{user.primary_email_address}}", "given_name": "{{user.first_name}}"}`
3. **API keys**: put both keys in `.env.local`.

**Convex.** The first run sets up a local backend and writes its URLs to `.env.local` (if it asks
about logging in, choose to continue without an account). It then stops, because the env below isn't
set yet: that's expected.

```bash
npx convex dev --once
npx convex env set CLERK_JWT_ISSUER_DOMAIN https://<your-app>.clerk.accounts.dev
npx convex env set CONVEX_TO_N8N_SECRET "$(openssl rand -hex 32)"
npx convex env set N8N_TO_CONVEX_SECRET "$(openssl rand -hex 32)"
npx convex env set N8N_LOAN_EVENTS_URL http://localhost:5678/webhook/lendloop-loan-events
npx convex dev    # keep running
```

**App**, in a second terminal: `npm run dev`, then open http://localhost:3000.
To become admin, sign in once, then run
`npx convex run users:setRole '{"email":"you@example.com","role":"admin"}'`.

**n8n**, with Convex running:

```bash
docker compose up -d        # n8n on http://localhost:5678
./scripts/n8n-setup.sh      # copies the secrets into n8n credentials, imports and publishes the 3 workflows
```

Open http://localhost:5678 and create the n8n owner account to see the workflows and their runs.
`./scripts/n8n-force-failure.sh` sends a signed but broken event, to show the error workflow.
Checks: `npm test`, `npm run typecheck`, `npm run lint`.

## 2. Env variables

| Where | Name | What |
|---|---|---|
| `.env.local` | `CONVEX_DEPLOYMENT`, `NEXT_PUBLIC_CONVEX_URL`, `NEXT_PUBLIC_CONVEX_SITE_URL` | Written by `npx convex dev` |
| `.env.local` | `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | Clerk → API keys |
| Convex env | `CLERK_JWT_ISSUER_DOMAIN` | Clerk Frontend API URL |
| Convex env | `CONVEX_TO_N8N_SECRET` | HMAC secret: Convex signs, n8n checks |
| Convex env | `N8N_TO_CONVEX_SECRET` | HMAC secret: n8n signs, Convex checks |
| Convex env | `N8N_LOAN_EVENTS_URL` | n8n webhook for loan events |
| n8n credentials | *LendLoop: Convex to n8n secret*, *LendLoop: n8n to Convex secret* | The two secrets, copied in by `n8n-setup.sh` |

Convex env is set with `npx convex env set` and declared in `convex/convex.config.ts`, so a push fails
early if one is missing. No secret is in the repo; `.env*` files are gitignored except `.env.example`.

## 3. Architecture

1. Next.js renders the UI; Clerk signs people in; every read and write is a Convex function that gets the user from the Clerk session.
2. Convex stores users, tools, loans and reminders. Permission rules and the overlapping-dates check run inside mutations, which are transactions.
3. A loan change queues a Convex action that POSTs a signed event to n8n workflow 1, which logs the mock email. Up to 3 retries, then the failure is saved on the loan and shown on the admin page. n8n drops an event key it has seen, so a retry never notifies twice.
4. n8n workflow 2 runs daily: a signed GET for overdue loans, then per loan a signed POST to save the reminder (key: loanId + date), the mock email only if it was new, and a signed POST writing back that it was sent.
5. n8n workflow 3 is the error workflow: any failed run of 1 or 2 logs an alert with a link to that run.

## 4. Security and data minimization

- **Access is checked in Convex, never only in the UI.** The user comes from the Clerk session, never from an argument. Only a tool's owner can edit or delete it, or approve, decline or return its loans. Admin functions call `requireAdmin`.
- **Roles:** new users are always `user`. Admin is set only by an internal function run from the Convex CLI.
- **Signed out**, the public query returns `{ name, category }` and nothing else (a test checks the exact shape). Signed in, people see an owner's first name, never an email.
- **Loans:** overlapping dates are checked inside the approve mutation, so two approvals can't both win. A late tool stays unavailable and can't be deleted by its owner until it's marked returned.
- **Signed requests both ways:** HMAC-SHA256 over `timestamp.body` (or `timestamp.path` for the GET), one secret per direction, refused when older than 5 minutes. Convex compares in constant time. Bad, stale or unsigned requests get 401 on both sides, and n8n turns unreadable input into a 401 instead of a failed run.
- **n8n gets the minimum:** event, tool name, dates, and the recipient's first name and email, plus the keys it needs: `eventId` (loanId + event) to drop repeats, and loanId + date for reminders. Alerts carry no loan or user data.
- **Secrets** live in Convex env and n8n's encrypted credentials. The setup script moves them over stdin, so they're never in a file or on a command line. Workflow JSON only references credentials. n8n listens on 127.0.0.1 only.
- **No duplicates on retry:** a reminder is saved before it's sent, and Convex answers `created: false` if that loan + date exists, so a retry or a second run sends nothing. Writing back "sent" twice changes nothing. Each notification carries an `eventId` that stays the same across retries, and n8n's Remove Duplicates node sends each one once.
- **No silent failures:** a failed n8n run triggers the error workflow. If n8n is down, Convex saves the failure on the loan. The admin page's *Automation* column shows failed notifications and reminders that were saved but never confirmed sent.

## 5. What I'd change for production

- **Hosting:** `npx convex deploy` to Convex cloud, a Clerk production instance, and n8n on HTTPS (n8n Cloud or behind a TLS proxy) with Postgres, `N8N_SECURE_COOKIE=true` and a backed-up `N8N_ENCRYPTION_KEY`. Webhook and site URLs come from env.
- **Real delivery:** an email provider (e.g. Resend) in place of the mock nodes, and alerts to Slack or on-call instead of a log.
- **Stronger signatures in n8n:** n8n compares signatures with a plain string check; use `crypto.timingSafeEqual` in a Code node (needs external task runners). Add a nonce store against replays inside the 5-minute window, and accept old + new secrets while rotating.
- **Durable retries:** a Convex workpool with backoff instead of self-scheduled retries, and a resend button next to the failures the admin page shows. With real email, mark an event or reminder as handled only after the provider accepts it; with the mock, at most once is the safe choice.
- **Data retention:** n8n execution logs hold names and emails, so prune them (`EXECUTIONS_DATA_MAX_AGE`) or don't save successful runs.
- **Product gaps** left out on purpose: real emails, pagination, search, rate limits on requests, time zones (dates are UTC days).

## 6. AI use

I planned the app first (scope, rules, the 13 tasks and how to check each one). I then built it task by task
with Claude Code (Anthropic) as a coding agent. It wrote most of the code, tests and n8n workflow JSON from
that plan and checked each task against the version-matched docs in `node_modules`. Each task's check was run
before I committed it.
