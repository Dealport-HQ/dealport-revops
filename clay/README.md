# Dealport Clay HTTP API Templates

Ready-to-paste **Clay HTTP API** configurations for enriching accounts, commercial parcels, cited **Records**, verified human principals, and **Project** qualification scores from **[Dealport](https://dealport.com)** (28M+ US private companies and 160M+ US property parcels).

Every new Dealport workspace starts with a **$5.00 free USD balance** at [app.dealport.com/connect?tab=keys](https://app.dealport.com/connect?tab=keys) and pays per action in plain USD.

---

## 1. Save Your API Key in Clay

1. Sign in at [app.dealport.com/connect?tab=keys](https://app.dealport.com/connect?tab=keys) and create a scoped workspace API key (`dp_live_...`).
2. In Clay, open **Settings -> Connections -> HTTP API Headers / Secrets** (or select **Manage Accounts** inside any **HTTP API** column) and save your header:
   - **Header Name:** `Authorization`
   - **Header Value:** `Bearer dp_live_...`
   *(Never paste a raw `dp_live_...` key directly into visible sheet cells or public formulas.)*

---

## 2. Included Templates & Plain-USD Rates

| Template File | Step | Endpoint | Rate (USD) |
| --- | --- | --- | --- |
| [`01-match-company.json`](./01-match-company.json) | Domain & Fuzzy Company Match | `POST /api/v1/companies/match` | **$0.00** |
| [`02-get-record.json`](./02-get-record.json) | Open Cited Company or NYC Building Record | `GET /api/v1/records/{id}` | **$0.01** (`$0.00` 30d repeat) |
| [`03-lookup-property.json`](./03-lookup-property.json) | 50-State Property & Deed Lookup | `POST /api/v1/properties/lookup` | **$0.03**/parcel (`$0.00` miss or 30d repeat) |
| [`04a-find-company-owner.json`](./04a-find-company-owner.json) | Verified Human Company Owner | `POST /api/v1/owners` | **$0.09** hit / **$0.00** miss |
| [`04b-resolve-llc-owner.json`](./04b-resolve-llc-owner.json) | Unmask US LLC or Property Entity Owner | `POST /api/v1/owners/resolve` | **$0.09** hit / **$0.00** miss |
| [`05-annotate-project.json`](./05-annotate-project.json) | Save Score & Verdict to Dealport Project | `POST /api/v1/annotations` | **$0.00** |
| [`table-blueprint.json`](./table-blueprint.json) | End-to-End 6-Column Clay Table Blueprint | All 6 endpoints | Free match first, conditional paid steps |

---

## 3. Step-by-Step Clay Column Setup

### Step 1: `$0.00` Domain & Fuzzy Company Match (`01-match-company.json`)
Add an **HTTP API** column before any paid enrichment to resolve `dealport_company_id` and surface any cached owner already on file for **$0.00**:
- **Method:** `POST`
- **Endpoint:** `https://app.dealport.com/api/v1/companies/match`
- **Body:**
  ```json
  {
    "items": [
      {
        "external_id": "{{row_id}}",
        "name": "{{company_name}}",
        "domain": "{{company_domain}}",
        "city": "{{city}}",
        "state": "{{state}}"
      }
    ],
    "watch": false
  }
  ```
- **Run Settings -> Only run if:**
  ```javascript
  !!{{company_domain}} || !!{{company_name}}
  ```

### Step 2: Cited Company or NYC Building Record (`02-get-record.json`)
Pull primary public-filing revenue, headcount, `basis` (`filed`, `observed`, or `estimate`), named principals, licenses, and citation URLs:
- **Method:** `GET`
- **Endpoint:** `https://app.dealport.com/api/v1/records/{{dealport_record_id}}` *(accepts a Dealport company UUID or 10-digit NYC BBL)*
- **Rate:** `$0.01` per Record (`$0.00` on repeat reads in the same workspace within 30 days)
- **Only run if:**
  ```javascript
  !!{{dealport_record_id}}
  ```

### Step 3: 50-State Property & Deed Lookup (`03-lookup-property.json`)
Look up any commercial, industrial, or multifamily US parcel across all 50 states to extract the deed owner of record (`owner_name`), `owner_is_entity` flag, APN, and tax mailing address:
- **Method:** `POST`
- **Endpoint:** `https://app.dealport.com/api/v1/properties/lookup`
- **Rate:** `$0.03` per parcel (`$0.00` on miss or 30-day repeat)
- **Body:**
  ```json
  {
    "address": "{{street_address}}",
    "city": "{{city}}",
    "state": "{{state}}",
    "zip": "{{zip}}",
    "include_permits": false
  }
  ```

### Step 4: Conditional Verified Human Owner & LLC Unmasking (`04a` & `04b`)
Dealport charges **$0.09 strictly when a verified non-suppressed phone or email is returned** and **$0.00 on a miss or 30-day repeat**. Add Clay **Conditional Run Formulas** so Dealport only runs on rows where prior columns have not yet populated direct contact details:

1. **Company Principal (`POST https://app.dealport.com/api/v1/owners`):**
   - **Body:** `{"company_id": "{{dealport_company_id}}", "person": "{{target_person_name}}"}`
   - **Only run if:**
     ```javascript
     !!{{dealport_company_id}} && !{{existing_owner_email}} && !{{existing_owner_phone}}
     ```
2. **US LLC / Holding Entity Unmasking (`POST https://app.dealport.com/api/v1/owners/resolve`):**
   - Pierces registered agents, law/CPA firms, and parent holding entities behind a property deed or LLC name.
   - **Body:**
     ```json
     {
       "llc_name": "{{deed_owner_name}}",
       "state": "{{state}}",
       "city": "{{city}}",
       "mailing_address": "{{deed_mailing_address}}",
       "care_of": "{{deed_care_of}}",
       "property_address": "{{street_address}}"
     }
     ```
   - **Only run if:**
     ```javascript
     !{{existing_owner_email}} && !{{existing_owner_phone}} && !{{owner_email}} && !{{owner_phone}} && (!!{{deed_owner_name}} || !!{{street_address}})
     ```

### Step 5: `$0.00` Dealport `Project` Score Writeback (`05-annotate-project.json`)
Sync Clay AI qualification scores (`0..100`), verdicts (`priority`, `qualified`, `watch`, or `pass`), and rationales back into a living Dealport **Project** for **$0.00**:
- **Method:** `POST`
- **Endpoint:** `https://app.dealport.com/api/v1/annotations`
- **Body:**
  ```json
  {
    "company_id": "{{dealport_company_id}}",
    "project_name": "Clay Qualified Mandate",
    "score": {{clay_fit_score}},
    "verdict": "{{clay_verdict}}",
    "rationale": "{{clay_rationale}}",
    "agent_label": "clay-http-enrichment",
    "watch": false
  }
  ```
