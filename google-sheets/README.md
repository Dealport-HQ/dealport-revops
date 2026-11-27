# Dealport for Google Sheets (`Dealport.gs`)

Zero-dependency Google Apps Script custom functions and menu for **[Dealport](https://dealport.com)**: match company names and domains for **$0.00**, size markets, open cited company and NYC building **Records**, look up 50-state US property deeds, and resolve verified human owner phones and emails directly inside Google Sheets.

- **Private key storage:** `Dealport -> Set API Key` saves your `dp_live_...` key in `PropertiesService.getUserProperties()`. Keys never appear in cell formulas (passing a `dp_live_...` key inside a formula throws an immediate security error).
- **Zero double-billing on recalculation:** Every response is cached for 6 hours (`21,600` seconds) in `CacheService.getScriptCache()` keyed by a SHA-256 digest (`Utilities.computeDigest`).
- **Batch array formula support:** Pass single cells (`A2`) or entire column ranges (`A2:A500`); `=DEALPORT_MATCH` automatically batches up to 250 rows per `$0.00` request.

---

## 2-Minute Setup

1. Open your Google Sheet and click **Extensions -> Apps Script**.
2. Replace `Code.gs` with the contents of [`Dealport.gs`](./Dealport.gs) (and optionally copy [`appsscript.json`](./appsscript.json) if manifest view is enabled).
3. Click **Save** and reload your Google Sheet.
4. Click **Dealport -> Set API Key** in the top menu bar and paste your workspace key from [app.dealport.com/connect?tab=keys](https://app.dealport.com/connect?tab=keys) (every new account starts with a **$5.00 free USD balance**).

---

## Custom Functions & Output Columns

| Formula | Rate (USD) | Returned Spill Columns |
| --- | --- | --- |
| `=DEALPORT_BALANCE()` | **$0.00** | `available_usd`, `balance_usd`, `billing`, `monthly_spend_cap_usd`, `key_spend_cap_usd` |
| `=DEALPORT_PREVIEW(state, naics, minEmployees, independent)` | **$0.00** | `matching_count`, `matching_count_more`, `sample_company_name`, `sample_company_id`, `board_url` |
| `=DEALPORT_MATCH(name, domain, city, state)` | **$0.00** | `company_id`, `company_name`, `domain`, `match_method`, `industry`, `cached_owner_name`, `record_url` |
| `=DEALPORT_RECORD(recordId)` | **$0.01** (`$0.00` 30d repeat) | `name`, `kind`, `revenue_usd`, `revenue_basis`, `employees`, `primary_owner`, `primary_citation_url`, `record_url` |
| `=DEALPORT_OWNER(companyIdOrDomain, personName)` | **$0.09** hit / **$0.00** miss | `owner_name`, `role`, `phone`, `email`, `linkedin_url`, `cost_usd`, `record_url` |
| `=DEALPORT_PROPERTY(address, city, state, zip)` | **$0.03**/parcel (`$0.00` miss) | `parcel_key`, `owner_name`, `owner_is_entity`, `apn`, `mailing_address`, `primary_citation_url`, `cost_usd` |

---

## Example Sheet Formulas

```excel
=DEALPORT_BALANCE()

=DEALPORT_PREVIEW("OH", "238220", 15, TRUE)

=DEALPORT_MATCH(A2:A250, B2:B250, C2:C250, D2:D250)

=DEALPORT_RECORD(E2:E50)

=DEALPORT_OWNER(E2:E50, J2:J50)

=DEALPORT_PROPERTY(A2:A50, C2:C50, D2:D50, K2:K50)
```
