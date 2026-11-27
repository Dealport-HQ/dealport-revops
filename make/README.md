# Dealport Custom App for Make.com (`make/`)

Complete Make.com Custom App specification for **[Dealport](https://dealport.com)** across 28M+ US private companies, NYC buildings, 50-state US property parcels, cited **Records**, **Projects**, and verified human owners.

- **Zero-cost connection check:** [`connection.imljson`](./connection.imljson) validates your `dp_live_...` key via `GET /api/v1/balance` for **$0.00** and redacts `Authorization` headers in Make execution logs.
- **8 native modules:** `previewCompanies`, `searchCompanies`, `searchBuildings`, `lookupProperty`, `getRecord`, `matchCompanies`, `findOwner`, and `annotateCompanies`.

---

## 2-Minute Import in Make -> Custom Apps

### Option A: Make Apps SDK for VS Code (Fastest)
1. Install the official **Make Apps Editor** extension in VS Code and authenticate with your Make API key.
2. Create a new Custom App named **Dealport** (`label: Dealport`, `theme: #1D4ED8`).
3. Copy [`base.imljson`](./base.imljson), [`connection.imljson`](./connection.imljson), and each module in [`modules/`](./modules) (indexed in [`app.json`](./app.json)) directly into your Custom App workspace.

### Option B: Make Web UI (`Custom Apps -> Create a new app`)
1. Open Make and go to **Custom Apps -> Create a new app** (`Name: dealport`, `Label: Dealport`, `Theme: #1D4ED8`).
2. **Base tab:** Paste the `baseUrl`, `headers`, `response`, and `log` sections from [`base.imljson`](./base.imljson).
3. **Connections -> Create a connection:** Paste `api` into **Communication** and `parameters` into **Parameters** from [`connection.imljson`](./connection.imljson).
4. **Modules -> Create a module:** For each file in [`modules/`](./modules), paste `api` into **Communication**, `parameters` into **Mappable parameters**, and `interface` into **Interface**:

| Module | File | Endpoint | Rate (USD) |
| --- | --- | --- | --- |
| `previewCompanies` | [`modules/previewCompanies.imljson`](./modules/previewCompanies.imljson) | `POST /api/v1/companies/preview` | **$0.00** |
| `searchCompanies` | [`modules/searchCompanies.imljson`](./modules/searchCompanies.imljson) | `GET /api/v1/companies` | **$0.01**/Record (`$0.00` 30d repeat) |
| `searchBuildings` | [`modules/searchBuildings.imljson`](./modules/searchBuildings.imljson) | `GET /api/v1/buildings` | **$0.01**/Record (`$0.00` 30d repeat) |
| `lookupProperty` | [`modules/lookupProperty.imljson`](./modules/lookupProperty.imljson) | `POST /api/v1/properties/lookup` | **$0.03**/parcel (`$0.00` miss) |
| `getRecord` | [`modules/getRecord.imljson`](./modules/getRecord.imljson) | `GET /api/v1/records/{id}` | **$0.01** (`$0.00` 30d repeat) |
| `matchCompanies` | [`modules/matchCompanies.imljson`](./modules/matchCompanies.imljson) | `POST /api/v1/companies/match` | **$0.00** |
| `findOwner` | [`modules/findOwner.imljson`](./modules/findOwner.imljson) | `POST /api/v1/owners` or `/owners/resolve` | **$0.09** hit / **$0.00** miss |
| `annotateCompanies` | [`modules/annotateCompanies.imljson`](./modules/annotateCompanies.imljson) | `POST /api/v1/annotations` | **$0.00** |

5. Connect your workspace API key (`dp_live_...` from [app.dealport.com/connect?tab=keys](https://app.dealport.com/connect?tab=keys)) in any Scenario.
