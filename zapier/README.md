# Dealport for Zapier (`zapier/`)

Official **Zapier Platform CLI** (`zapier-platform-core` compatible) integration for **[Dealport](https://dealport.com)**: poll weekly **Project** change signals, match CRM leads by domain and fuzzy name for **$0.00**, size markets, search 28M+ US private companies, open cited **Records**, resolve verified human owners, and write qualification scores back to Dealport **Projects**.

---

## Triggers, Searches & Actions

| Type | Key | Endpoint | Rate (USD) |
| --- | --- | --- | --- |
| **Auth Test** | `authentication` | `GET /api/v1/balance` | **$0.00** |
| **Trigger** | `newProjectWatchChange` | `GET /api/v1/watch` | **$0.00** |
| **Search** | `previewCompanies` | `POST /api/v1/companies/preview` | **$0.00** |
| **Search** | `matchCompany` | `POST /api/v1/companies/match` | **$0.00** |
| **Search** | `searchCompanies` | `GET /api/v1/companies` | **$0.01**/Record (`$0.00` 30d repeat) |
| **Search** | `getRecord` | `GET /api/v1/records/{id}` | **$0.01** (`$0.00` 30d repeat) |
| **Create** | `findOwner` | `POST /api/v1/owners` or `/owners/resolve` | **$0.09** hit / **$0.00** miss |
| **Create** | `annotateCompany` | `POST /api/v1/annotations` | **$0.00** |

---

## Deploying to Your Zapier Account via CLI

```bash
cd zapier
npm install
npx zapier-platform-cli login
npx zapier-platform-cli register "Dealport"
npx zapier-platform-cli validate
npx zapier-platform-cli push
```

Then connect your Dealport workspace API key (`dp_live_...` from [app.dealport.com/connect?tab=keys](https://app.dealport.com/connect?tab=keys)) inside any Zap.
