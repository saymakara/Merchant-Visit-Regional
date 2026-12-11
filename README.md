<div align="center">

# Regional Management Portal

Merchant Support operations for the Regional branches

<sub>Internal use only · Staff account required</sub>

</div>

<br>

<details>
<summary><b>Maintenance</b></summary>

<br>

- Built automatically from the `regional` branch of `POS-and-SB-Stock-Inventory` and published to Cloudflare Pages.
- Settings › Secrets and variables › Actions: secret `CLOUDFLARE_API_TOKEN` (renew yearly), variable `CLOUDFLARE_ACCOUNT_ID`.
- `merchant-visit/`: staff app. After any change, raise `VERSION` in `merchant-visit/sw.js` by one.
- `merchant-visit/reader/`: KHQR scanner (ZXing, see its LICENSE.txt). Do not rename or edit.
- Never put tokens, PINs, staff lists or merchant data in this public repository.

</details>

<sub>Proprietary — Personal use. All rights reserved.</sub>
