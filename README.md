<div align="center">

# Regional Management Portal

**Merchant Support operations for the Regional (provincial) branches**

Field-work review · KPI performance · Staff directory · Merchant Visit app launcher

[![Build and publish the Regional portal](https://github.com/saymakara/Merchant-Visit-Regional/actions/workflows/deploy.yml/badge.svg)](https://github.com/saymakara/Merchant-Visit-Regional/actions/workflows/deploy.yml)

</div>

---

## Live links

| | Main address (Cloudflare) | Backup address (GitHub) |
|---|---|---|
| **Merchant Visit app** (staff) | **[merchant-visit-regional.pages.dev](https://merchant-visit-regional.pages.dev/)** | [saymakara.github.io/Merchant-Visit-Regional/app](https://saymakara.github.io/Merchant-Visit-Regional/app/) |
| **Regional portal** (management) | **[merchant-visit-regional-portal.pages.dev](https://merchant-visit-regional-portal.pages.dev/)** | [saymakara.github.io/Merchant-Visit-Regional](https://saymakara.github.io/Merchant-Visit-Regional/) |
| Phnom Penh portal (separate) | [saymakara.github.io/POS-and-SB-Stock-Inventory](https://saymakara.github.io/POS-and-SB-Stock-Inventory/) | |

> Internal application. Access requires a staff account; every rule is enforced by the database.

## How it works

| | |
|---|---|
| **Source code** | [`saymakara/POS-and-SB-Stock-Inventory`](https://github.com/saymakara/POS-and-SB-Stock-Inventory), branch `regional`. Nothing is copied into this repository. |
| **Edition** | Built with `VITE_EDITION=REGIONAL`. Merchant Deployment, Merchant History, Stock Inventory, SIM Cards, Stock Requests and Branch Codes are left out. |
| **Database** | The Regional Supabase project. Regional data is fully separate from Phnom Penh. |
| **Publishing** | Every 30 minutes the workflow checks for new source code and republishes. To publish at once: **Actions › Build and publish the Regional portal › Run workflow**. |

## Cloudflare Pages (main addresses)

Every publish also goes to two free Cloudflare Pages projects: the **portal** to `CLOUDFLARE_PAGES_PROJECT` and the **staff Merchant Visit app** (`app/` on its own) to `CLOUDFLARE_APP_PROJECT`. One-time setup:

1. **Cloudflare › My Profile › API Tokens › Create Token › Custom token:** permission **Account › Cloudflare Pages › Edit**, for your account only. Copy the token.
2. **This repository › Settings › Secrets and variables › Actions:**
   - **Secrets** › `CLOUDFLARE_API_TOKEN`: the token from step 1.
   - **Variables** › `CLOUDFLARE_ACCOUNT_ID`: the Account ID (Cloudflare dashboard › Workers & Pages, right-hand side).
   - Optional **Variables** › `CLOUDFLARE_PAGES_PROJECT`: portal project name (default `merchant-visit-regional-portal`).
   - Optional **Variables** › `CLOUDFLARE_APP_PROJECT`: Merchant Visit app project name (default `merchant-visit-regional`).
3. **Actions › Build and publish the Regional portal › Run workflow.** The first run creates the Cloudflare projects.

Without the secret and variable, the Cloudflare step is skipped and GitHub Pages publishes as usual.

## Repository contents

```
.github/workflows/deploy.yml   Builds the portal from the `regional` branch and publishes it with app/
app/                           Regional Merchant Visit launcher (Telegram Mini App page, icons, KHQR reader)
cloudflare/_headers            Caching and security headers for the Cloudflare Pages site
```

## One-time setup

1. **Settings › Pages › Source:** GitHub Actions.
2. **Settings › Secrets and variables › Actions › Variables:**
   - `REGIONAL_SUPABASE_URL`: the Regional project URL (`https://<project-ref>.supabase.co`).
   - `REGIONAL_SUPABASE_KEY`: the Regional **publishable** key (`sb_publishable_…`). Never use the secret or service_role key.
3. **Actions:** run the workflow once.

## Merchant Visit launcher (`app/`)

The launcher opens the Regional Apps Script form without Google's banner, gives the phone a home-screen icon and holds
the KHQR reader. Set it as the Telegram Mini App link of the Regional bot.

- `app/config.js` holds the Regional Web app link (ends with `/exec`).
- After any change in `app/`, raise `VERSION` in `app/sw.js` by one so phones load the new files.

## Security

- Only the Supabase **publishable** key is used, stored as a repository variable.
- Never put tokens, PINs, staff lists or merchant data in this public repository.

## License

Proprietary — Personal use. All rights reserved.
