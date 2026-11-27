# Dealport for Airtable (`dealport_enrich.js`)

Production script for both the **Airtable Scripting Extension** and **Airtable Automations** that connects your Airtable base to **[Dealport](https://dealport.com)**:

1. **Free Batch Match (`$0.00`):** Sends up to **250 Airtable records per call** to `POST /api/v1/companies/match` by domain and fuzzy company name.
2. **Pre-Flight Cost Quote & Confirmation:** Checks your live plain-USD balance via `GET /api/v1/balance` (`$0.00`), calculates the exact ceiling for cited `Record` opens (`$0.01`) and verified owner lookups (`$0.09` per hit / `$0.00` on miss; `$0.00` for rows that already have a phone or email), and asks for explicit confirmation via `input.buttonsAsync` before spending a cent.
3. **Cited Field Writeback:** Updates Airtable in 50-record batches with `dealport_record_id`, `dealport_revenue_usd`, `dealport_employees`, `dealport_fact_basis` (`filed` / `observed` / `estimate`), `dealport_citation_url`, `dealport_owner_name`, `dealport_owner_phone`, `dealport_owner_email`, and `dealport_record_url`.

---

## Setup (Airtable Scripting Extension)

1. Create a workspace API key (`dp_live_...`) at [app.dealport.com/connect?tab=keys](https://app.dealport.com/connect?tab=keys) (includes a **$5.00 free starting balance**).
2. Add any of the following columns to your target Airtable table (the script automatically writes only to columns present on the table):
   - **Inputs:** `Name` (Single line text), `Domain` (URL or text), `City` (text), `State` (text)
   - **Outputs:**
     - `dealport_record_id` (Single line text)
     - `dealport_revenue_usd` (Currency or Number)
     - `dealport_employees` (Number)
     - `dealport_fact_basis` (Single line text)
     - `dealport_citation_url` (URL)
     - `dealport_owner_name` (Single line text)
     - `dealport_owner_phone` (Phone number)
     - `dealport_owner_email` (Email)
     - `dealport_record_url` (URL)
3. Open **Extensions -> Add an extension -> Scripting** and paste [`dealport_enrich.js`](./dealport_enrich.js).
4. In the Scripting left sidebar (**Settings / Input Config**), add a secret/text input named `dealportApiKey` (`dp_live_...`) and optional `tableName`.
5. Click **Run** -> inspect your `$0.00` match count and USD ceiling -> choose **Confirm Paid Enrichment** or **Save $0.00 Match IDs Only**.

---

## Running Unattended in Airtable Automations

To run inside an **Airtable Automation -> Run a script** action:
- Pass input variables `dealportApiKey` (from Airtable Secrets), `tableName`, and `autoConfirmPaid: true` (or `openRecords: false, findOwners: false` for `$0.00` match-only sync).
