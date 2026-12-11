<div align="center">

# Regional Management Portal

Merchant Support operations for the Regional branches

<br>

[![Merchant Visit](https://img.shields.io/badge/Open-Merchant%20Visit-0B3D5C?style=for-the-badge)](https://merchant-visit-regional.pages.dev/)
&nbsp;
[![Regional Portal](https://img.shields.io/badge/Open-Regional%20Portal-0F766E?style=for-the-badge)](https://merchant-visit-regional-portal.pages.dev/)

<sub>Internal use only · Staff account required</sub>

</div>

<br>

<details>
<summary><b>Maintenance</b></summary>

<br>

- Built automatically from the `regional` branch of `POS-and-SB-Stock-Inventory` and published to Cloudflare Pages.
- Settings › Secrets and variables › Actions: secret `CLOUDFLARE_API_TOKEN` (renew yearly), variable `CLOUDFLARE_ACCOUNT_ID`.
- `app/`: Merchant Visit launcher. After any change, raise `VERSION` in `app/sw.js` by one.
- Never put tokens, PINs, staff lists or merchant data in this public repository.

</details>

<sub>Proprietary — Personal use. All rights reserved.</sub>
