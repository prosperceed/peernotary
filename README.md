# PeerNotary

Peer-to-peer USDC ⇄ fiat trading on Arc. A seller locks USDC in an on-chain escrow, the buyer pays
through Flutterwave, and the USDC is released **only after Flutterwave itself confirms the payment**.

- [How a payment is verified](#how-a-payment-is-verified)
- [Repository layout](#repository-layout)
- [Local development](#local-development)
- [Environment variables](#environment-variables)
- [Generating keys](#generating-keys)
- [Deploying](#deploying)
- [Testing a payment](#testing-a-payment)
- [Going to mainnet](#going-to-mainnet)
- [Troubleshooting](#troubleshooting)
- [Known limitations](#known-limitations)

---

## How a payment is verified

**Release rule (testnet and mainnet alike).** USDC moves to the buyer only when the order's payment
attempt has all of:

1. a Flutterwave transaction id,
2. confirmation from Flutterwave's verify API (a signed webhook is re-checked against the API),
3. the full expected amount in the expected currency, paid inside the payment window.

Nothing a browser sends, no TLSNotary proof and no "mark as paid" button can satisfy it. The seller
cannot release through the app without it either. Each payment maps to one proof id, and the
contract accepts a proof id once, so a payment can't be released twice.

**Who watches payments:**

| Trigger | When |
|---|---|
| Flutterwave webhook → `/api/payments/flutterwave/webhook` | the moment a charge changes |
| cron-job.org (or Vercel Cron) → `/api/payments/reconcile` | every minute |
| Payment page status check | while the buyer has the page open |
| In-process timer (`instrumentation.ts`) | long-running hosts only, not Vercel |
| Rust worker (optional) | every `RECONCILIATION_INTERVAL_SECONDS` |

The watcher releases successful payments, marks failed or cancelled ones, retries a release that
failed, and expires unpaid orders.

**Cancelling** asks Flutterwave first: a paid order is released instead, and a seller can't cancel
while the buyer's payment window is open.

Payments that arrive after the window go to `LATE_PAYMENT_REVIEW`. Under- or over-payments are held.

## Sign-in

A session exists only after the wallet signs a single-use challenge (`/api/auth/nonce`, then
`/api/auth/verify`). The `x-wallet-address` header only names the wallet a request expects; it is
never proof of identity. Set `WALLET_SESSION_SECRET` (production refuses to run sign-in without it or
`TLSN_WEBHOOK_SECRET`), and change it to sign everyone out.

## Records, compliance and disputes

Users see each order's creation time, payment time and payment reference under Orders.

Admins (`SUPER_ADMIN_WALLETS`) have **/dev/records**: search by order, wallet, payment reference or
transaction hash, filter by state, date or problems only, open the full history of an order, and
export the filtered list as CSV.

| Table | Holds |
|---|---|
| `trades` | parties, amounts, rate, bank (masked), states, deadline, release hash |
| `payment_attempts` | reference, Flutterwave transaction id, amounts, status, failure reason, verified time |
| `payment_events` | checkouts created or failed, webhooks (including rejected ones), verifications, failed charges |
| `escrow_operations` | every release attempt, with its transaction hash or failure reason |
| `trade_audit_events` | every state change; the database forbids editing or deleting them |
| `admin_action_log` | which admin viewed or exported records |
| `user_activity_log` | sign-ins (failed ones too), sign-outs, username changes; hashed IP |

Financial rows can't be deleted. Provider data is trimmed: no full card numbers, no IP addresses.
Set retention and access rules that meet your data protection obligations.

Apply **all** migrations in `supabase/migrations/` in filename order.
`20261129000007_user_tracking_and_records.sql` creates the admin and activity tables (including
those from `20261120000006`) and the `admin_user_directory` view, one row per wallet:

```sql
SELECT * FROM public.admin_user_directory ORDER BY last_authenticated_at DESC NULLS LAST;
```

## Repository layout

```text
frontend/     Next.js app, API routes, payment watcher, Hardhat escrow contract
  app/          pages and API routes (/docs is the integration guide)
  contracts/    ArcP2PEscrowService.sol
  lib/          payments/, trades/, oracle/, env/, web3/
rust/         TLSNotary verification service (optional for payments)
supabase/     PostgreSQL migrations and tests
```

## Local development

Needs Node 20+, an Arc Testnet wallet, a Supabase project and a Flutterwave test account. Rust is
only needed for the TLSNotary service.

```bash
cp frontend/.env.example frontend/.env
```

```bash
cd frontend && npm install && npm run dev
```

Apply the database migrations in filename order (`supabase/migrations/`), with `supabase db push` or
the SQL editor.

Optional Rust service:

```bash
cp rust/.env.example rust/.env
```

```bash
cd rust && cargo run
```

Checks:

```bash
cd frontend && npm run typecheck && npm run build
```

```bash
cd rust && cargo test
```

## Environment variables

`.env` files are git-ignored. Never commit them, and never put real values in `.env.example`.
Anything starting with `NEXT_PUBLIC_` is shipped to the browser, so **never put a secret or private
key in a `NEXT_PUBLIC_` variable**.

### Web app: required (Vercel)

| Variable | Secret | Description |
|---|---|---|
| `NEXT_PUBLIC_APP_NETWORK` | no | `testnet` (default) or `mainnet` |
| `NEXT_PUBLIC_ESCROW_ADDRESS` | no | escrow contract; testnet: `0xC51B83347f32451087196301c37455f4A9dA1114` |
| `ESCROW_ADDRESS` | no | same address, read server-side |
| `NEXT_PUBLIC_USDC_ADDRESS` / `USDC_ADDRESS` | no | `0x3600000000000000000000000000000000000000` on Arc Testnet |
| `NEXT_PUBLIC_ARC_RPC_URL` / `ARC_RPC_URL` | no | `https://rpc.testnet.arc.io` |
| `ORACLE_PRIVATE_KEY` | **yes** | wallet that submits releases; must be the contract's oracle and hold gas |
| `ORACLE_ADDRESS` | no | public address of that key |
| `ARC_PRIVATE_KEY` | **yes** | gas sponsor / deployer wallet |
| `FLW_SECRET_KEY` | **yes** | `FLWSECK_TEST-…` on testnet |
| `FLW_SECRET_HASH` | **yes** | webhook secret hash, identical to the Flutterwave dashboard |
| `SUPABASE_URL` | no | project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | **yes** | server only; payment records are written with it |
| `WALLET_SESSION_SECRET` | **yes** | signs session cookies (a built-in fallback exists; always set your own) |
| `PAYMENT_RECONCILE_SECRET` | **yes** | protects `/api/payments/reconcile` (`CRON_SECRET` also works) |
| `PAYMENT_WATCHER_INTERVAL_MS` | no | `0` on Vercel; default `30000` on long-running hosts |
| `TREASURY_WALLET` / `NEXT_PUBLIC_ARC_TREASURY_WALLET` | no | platform fee wallet |
| `SUPER_ADMIN_WALLETS` | no | comma-separated admin wallets for `/dev` |

### Web app: optional

| Variable | Description |
|---|---|
| `NEXT_PUBLIC_APP_URL` | public URL; defaults to the request origin |
| `FLW_BASE_URL` | default `https://api.flutterwave.com/v3` |
| `FLW_ALLOW_SIMULATED_PAYMENTS` | local testnet only, with no Flutterwave key; ignored in production |
| `MONIERATE_KEY` | live market rate |
| `RUST_API_BASE_URL`, `TLSN_SERVICE_API_KEY`, `TLSN_WEBHOOK_SECRET`, `RUST_API_TIMEOUT_MS` | Rust service; the key must match Rust's (set your own, don't rely on the built-in default) |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | client realtime updates |
| `NEXT_PUBLIC_POSTHOG_KEY`, `NEXT_PUBLIC_POSTHOG_HOST`, `POSTHOG_PROJECT_ID`, `POSTHOG_PERSONAL_API_KEY`, `POSTHOG_API_HOST` | analytics |

### Rust service

| Variable | Description |
|---|---|
| `HOST`, `PORT` | bind address |
| `TLSN_SERVICE_API_KEY`, `TLSN_WEBHOOK_SECRET` | shared with the web app |
| `NOTARY_SIGNING_KEY_HEX` | 32-byte hex secp256k1 key |
| `ARC_CHAIN_ID`, `ESCROW_ADDRESS` | `5042002` and the escrow address |
| `PAYMENT_RECONCILE_URL` | `https://<your-app>/api/payments/reconcile` |
| `PAYMENT_RECONCILE_SECRET` | same value as the web app |
| `RECONCILIATION_INTERVAL_SECONDS` | default `30` |
| `ALLOW_SYNTHETIC_TLSN_PROOFS` | **leave unset** when deployed; local testnet debugging only |

See `rust/.env.example` for the rest.

## Generating keys

Shared secrets (`PAYMENT_RECONCILE_SECRET`, `WALLET_SESSION_SECRET`, `TLSN_SERVICE_API_KEY`,
`TLSN_WEBHOOK_SECRET`, `FLW_SECRET_HASH`). Run once per value and never reuse one for another:

```bash
openssl rand -hex 32
```

`NOTARY_SIGNING_KEY_HEX` (32 bytes):

```bash
openssl rand -hex 32
```

Wallet keys (`ORACLE_PRIVATE_KEY`, `ARC_PRIVATE_KEY`) should come from a wallet you control. Never
use the public Hardhat test keys.

## Deploying

### 1. Contract (only when the Solidity changes)

```bash
cd frontend && npx hardhat run scripts/deploy.ts --network arcTestnet
```

The script refuses public test keys, checks gas, and prints the variables to update.

### 2. Vercel

Import the repository with **Root Directory** `frontend`, add the required variables above
(Production), then deploy. `NEXT_PUBLIC_*` values are fixed at build time, so **redeploy after
changing any variable**.

### 3. Flutterwave

Settings → Webhooks, in **Test mode** (live mode is configured separately):

- URL: `https://<your-app>/api/payments/flutterwave/webhook` (exactly one slash after the domain;
  a double slash answers `308` and webhooks are lost)
- Secret hash: the value of `FLW_SECRET_HASH`
- Enable retries and successful/failed charge events if offered

### 4. cron-job.org

Create cronjob:

- URL: `https://<your-app>/api/payments/reconcile`
- Schedule: every 1 minute
- Advanced → Request method `POST`
- Advanced → Headers: `Authorization` = `Bearer <PAYMENT_RECONCILE_SECRET>`
- Turn on failure notifications, press **Test run**

| Response | Meaning |
|---|---|
| `200 {"ok":true,…}` | working |
| `503 RECONCILE_NOT_CONFIGURED` | secret missing on the server, or not redeployed |
| `401 UNAUTHORIZED` | secrets differ, or the header lacks `Bearer ` |
| `308` | wrong URL |

### 5. Rust on Render (optional)

Set the Rust variables above. cron-job.org already covers payment watching; free Render services
sleep when idle, so don't rely on the Rust worker alone.

## Testing a payment

1. `https://<your-app>/api/health` shows the current escrow address. (`degraded` only means the
   optional Rust service isn't answering.)
2. Take a small offer and click **Pay**. A row appears in Supabase `payment_attempts`.
3. Close Flutterwave without paying, then **Check payment**: it must refuse, and USDC stays locked.
4. Cancel on Flutterwave: you return to "Payment was cancelled".
5. Pay with the test card `5531 8866 5214 2950`, CVV `564`, expiry `09/32`, PIN `3310`, OTP `12345`,
   then close the tab before returning. Within about a minute the USDC is released.

Look at Flutterwave → webhook delivery logs, cron-job.org → job history, and Vercel → Logs.

## Going to mainnet

- `NEXT_PUBLIC_APP_NETWORK=mainnet`
- `NEXT_PUBLIC_ARC_MAINNET_CHAIN_ID`, `NEXT_PUBLIC_ARC_MAINNET_RPC_URL`,
  `NEXT_PUBLIC_ARC_MAINNET_EXPLORER_URL`, `NEXT_PUBLIC_MAINNET_ESCROW_ADDRESS`,
  `NEXT_PUBLIC_MAINNET_USDC_ADDRESS`
- `ORACLE_PRIVATE_KEY_MAINNET`, `ARC_PRIVATE_KEY_MAINNET`, `FLW_SECRET_KEY_LIVE`, `FLW_SECRET_HASH_LIVE`
- Configure the webhook again in Flutterwave **Live mode**, and use a new reconcile secret.
- Resolve the first two known limitations below before accepting real money.

Mainnet has no fallbacks to testnet values, and the app refuses a test key on mainnet or a live key
on testnet.

## Troubleshooting

| Symptom | Check |
|---|---|
| Health shows an old escrow address | set `NEXT_PUBLIC_ESCROW_ADDRESS` (not only `ESCROW_ADDRESS`) and redeploy |
| "We couldn't record this payment safely" | Supabase keys; Vercel logs for `supabase upsert` |
| Paid but not released | webhook delivery log, cron job history, oracle wallet gas |
| `PAYMENT_NOT_CONFIRMED_BY_PROVIDER` | Flutterwave hasn't reported the charge as successful |
| "The payment provider is taking too long" | retry; Flutterwave test mode can be slow |

## Known limitations

1. **Sellers are not paid out automatically.** Buyers pay into the platform's Flutterwave account.
   No bank transfer to the seller is implemented; the "payout" states are bookkeeping only. Pay
   sellers manually or add Flutterwave Transfers before live use.
2. **Some trade status changes are rejected by database rules** when written in quick succession, so a
   stored status can lag behind the chain. Releases are still limited to once per payment.
3. The scheduled watcher looks at payments opened in the last 24 hours.
4. The TLSNotary browser flow has no real prover; proofs are evidence only and never release funds.
5. A seller can always release from their own wallet directly on the contract, outside the app.
