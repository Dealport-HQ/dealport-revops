# Dealport RevOps Pack

Official **Clay**, **Google Sheets**, **Airtable**, **Make.com**, and **Zapier** integrations and templates for **[Dealport](https://dealport.com)**: the SMB knowledge layer for agents and humans across **28M+ US private companies**, **160M+ US property parcels**, and the verified human principals behind them, with primary public-filing citations.

Every new Dealport account starts with a **$5.00 free USD balance** at [app.dealport.com/connect?tab=keys](https://app.dealport.com/connect?tab=keys) and pays per action in plain USD.

- **n8n Community Node (`usableAsTool: true`):** [github.com/Dealport-HQ/n8n-nodes-dealport](https://github.com/Dealport-HQ/n8n-nodes-dealport)
- **CLI, SDKs & Remote MCP:** [github.com/Dealport-HQ/dealport](https://github.com/Dealport-HQ/dealport)
- **API & MCP Documentation:** [dealport.com/docs](https://dealport.com/docs)
- **OpenAPI 3.1 Specification:** [app.dealport.com/openapi/v1.json](https://app.dealport.com/openapi/v1.json)

---

## Included Integrations

| Surface | Directory | Highlights |
| --- | --- | --- |
| **Clay** | [`clay/`](./clay) | Copy-paste HTTP API JSON configs + 6-column table blueprint for `$0.00` domain/fuzzy match, cited `Record` opens, 50-state parcel lookup, conditional `$0.09`-per-hit owner & LLC unmasking, and `$0.00` `Project` score writeback. |
| **Google Sheets** | [`google-sheets/Dealport.gs`](./google-sheets/Dealport.gs) | Zero-dependency Apps Script with `Dealport -> Set API Key` (`UserProperties` storage so keys never appear in formulas), 6-hour SHA-256 `CacheService` response cache, and batch array formula support across all 6 custom functions. |
| **Airtable** | [`airtable/dealport_enrich.js`](./airtable/dealport_enrich.js) | Scripting Extension & Automation script that batch-matches up to 250 Airtable rows per `$0.00` call, previews maximum USD spend via `input.buttonsAsync` before paid owner lookups, and writes cited facts + owner contacts back in 50-row chunks. |
| **Make.com** | [`make/`](./make) | Complete Custom App blueprint (`app.json`, `base.imljson`, `connection.imljson` testing `GET /api/v1/balance`, and 8 native modules) for 2-minute import in **Make -> Custom Apps**. |
| **Zapier** | [`zapier/`](./zapier) | Official `zapier-platform-core` CLI app with `GET /api/v1/balance` auth, `newProjectWatchChange` polling trigger, 4 searches (`previewCompanies`, `searchCompanies`, `getRecord`, `matchCompany`), and 2 actions (`findOwner`, `annotateCompany`). |

---

## Dealport V4 Plain-USD Rate Card

### 1. API (Pro) - Pay as you go
No subscription. New accounts start with a **$5.00 free USD balance**. Repeat reads within 30 days in the same workspace are **$0.00**.

| Endpoint | Operation | Rate (USD) |
| --- | --- | --- |
| `GET /api/v1/balance` | Read available USD balance, spend caps, scopes, and rates | **$0.00** |
| `POST /api/v1/companies/preview` | Size a US company buy-box and inspect 5 sample companies | **$0.00** |
| `POST /api/v1/companies/match` | Match 1 to 250 company names/domains (`$0.05`/mo each if `watch: true`) | **$0.00** |
| `GET /api/v1/companies` | Search 28M+ US private companies (`$0.00` repeat within 30 days) | **$0.01** / Record |
| `GET /api/v1/buildings` | Search NYC commercial and multifamily buildings (`$0.00` 30d repeat) | **$0.01** / Record |
| `GET /api/v1/records/{id}` | Open a cited company (UUID) or NYC building (BBL) `Record` (`$0.00` 30d repeat) | **$0.01** |
| `POST /api/v1/properties/lookup` | 50-state US property parcel & deed owner lookup (`$0.00` miss or 30d repeat) | **$0.03** / parcel |
| `POST /api/v1/owners` | Verified human company owner phone & email (`$0.00` on miss or 30d repeat) | **$0.09** / hit |
| `POST /api/v1/owners/resolve` | Unmask US LLC or property entity to verified human principal (`$0.00` on miss) | **$0.09** / hit |
| `POST /api/v1/annotations` | Save 0-100 score, verdict, rationale, and custom fields to a `Project` | **$0.00** |
| `GET /api/v1/watch` | Poll weekly cited leadership, license, and filing changes across watched companies | **$0.00** |

### 2. Enterprise - Dealport runs it for you
Dealport's team runs origination end-to-end: searches, Playbooks, custom domains, campaigns, pipeline, and CRM sync. Talk to Dealport at [dealport.com](https://dealport.com).

---

## Testing & Verification

Requires **Node.js 20+** and **zero npm install** to run the full end-to-end simulation and invariant suite:

```bash
npm test
```

## License

[MIT](./LICENSE)
