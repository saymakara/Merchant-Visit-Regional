# Merchant Visit Portal – Regional

This repository publishes the **Regional** edition of the Merchant Visit portal.

- The code comes from `saymakara/POS-and-SB-Stock-Inventory` (branch `main`); nothing is copied here.
- It is built with `VITE_EDITION=REGIONAL`: Merchant Deployment, Merchant History, Stock Inventory, SIM Cards, Stock Requests and Branch Codes are left out.
- It uses the Regional Supabase project, so Regional data is kept separate from Phnom Penh.
- Every 30 minutes the workflow checks for new source code and republishes. **Actions › Build and publish the Regional portal › Run workflow** publishes at once.

## One-time setup

1. **Settings › Pages › Source:** GitHub Actions.
2. **Settings › Secrets and variables › Actions › Variables:**
   - `REGIONAL_SUPABASE_URL`: the Regional project URL (`https://<project-ref>.supabase.co`).
   - `REGIONAL_SUPABASE_KEY`: the Regional **publishable** key (`sb_publishable_…`). Never use the secret or service_role key.
3. **Actions:** run the workflow once.
