# Supabase Remote Functions Inventory

Last checked: 2026-09-02
Target project ref: `euvxqnabgvbmbnofefqt`

The fre.market Auth endpoint is reachable with the client publishable key. The
new project does not yet expose the application tables, and no function in this
repository has been claimed as deployed or verified in the target project.

## Local function sources awaiting reviewed deployment

- check-membership
- create-btc-deposit
- create-checkout-session
- create-lightning-invoice
- lightning-webhook
- mint-vnft
- monitor-btc-deposits
- process-wallet-settlement
- stripe-identity-session
- stripe-webhook
- sync-kyc-status
- transfer-vnft
- withdraw-custody-balance

The previous EARLCo project inventory is intentionally not deployment input for
fre.market. Migrations, Vault entries, edge-function secrets, and webhook URLs
must all target the fre.market project explicitly.

## Required runtime secret/env families

- PROJECT_URL
- PROJECT_SECRET_KEY
- STRIPE_SECRET_KEY
- STRIPE_WEBHOOK_SECRET
- VNFT_ADMIN_MNEMONIC
- ALGOD_URL
- INDEXER_URL
- CRON_SECRET

Do not print raw secret values in logs, chat, commits, or memory files.
