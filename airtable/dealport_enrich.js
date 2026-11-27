/**
 * Dealport V4 Airtable Scripting Extension & Automation Script (v0.1.5)
 *
 * - Batch-matches up to 250 Airtable records per call for $0.00 via `POST /api/v1/companies/match`.
 * - Checks workspace USD balance (`GET /api/v1/balance`, $0.00) and previews estimated USD cost
 *   before running paid `GET /api/v1/records/{id}` ($0.01) and `POST /api/v1/owners` ($0.09 hit / $0.00 miss),
 *   requiring interactive `input.buttonsAsync` confirmation in the Airtable Scripting Extension.
 * - Writes `dealport_record_id`, filed revenue/headcount, fact basis, primary citation URL, and
 *   verified human owner phone/email back to Airtable in 50-record batches.
 */

'use strict';

const DEALPORT_DEFAULT_BASE_URL = 'https://app.dealport.com';
const DEALPORT_MATCH_BATCH_SIZE = 250;
const AIRTABLE_UPDATE_BATCH_SIZE = 50;
const RATE_RECORD_USD = 0.01;
const RATE_OWNER_HIT_USD = 0.09;

function chunkArray(items, size) {
  const out = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

function normalizeDomain(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0];
  return cleaned || null;
}

function extractRecordMetrics(recordEnvelope) {
  const data = recordEnvelope?.data ?? {};
  const facts = Array.isArray(data.facts) ? data.facts : [];
  const revenueFact = facts.find((f) => f && f.kind === 'revenue') ?? null;
  const employeesFact =
    facts.find((f) => f && (f.kind === 'employees' || f.kind === 'headcount')) ?? null;
  const sources = Array.isArray(data.sources) ? data.sources : [];
  const primaryCitationUrl =
    sources.find((s) => s && typeof s.url === 'string' && s.url.trim())?.url ??
    revenueFact?.source?.url ??
    null;
  const people = Array.isArray(data.people) ? data.people : [];
  const primaryPerson = people.find((p) => p && p.owner) ?? people[0] ?? null;

  return {
    revenueUsd: typeof revenueFact?.value === 'number' ? revenueFact.value : null,
    employees: typeof employeesFact?.value === 'number' ? employeesFact.value : null,
    basis: revenueFact?.basis ?? employeesFact?.basis ?? null,
    citationUrl: primaryCitationUrl,
    principalName: primaryPerson?.name ?? null,
    recordUrl: recordEnvelope?.record_url ?? null,
  };
}

function createDealportRequester({ apiKey, baseUrl, fetchImpl }) {
  const cleanBase = String(baseUrl || DEALPORT_DEFAULT_BASE_URL).trim().replace(/\/+$/, '');
  const cleanKey = String(apiKey || '').trim();
  if (!cleanKey) {
    throw new Error(
      'Missing Dealport API key. Generate a workspace key at https://app.dealport.com/connect?tab=keys.'
    );
  }

  return async function dealportRequest(method, path, body) {
    const headers = {
      Authorization: `Bearer ${cleanKey}`,
      Accept: 'application/json',
      'User-Agent': 'dealport-airtable/0.1.5',
    };
    const init = { method, headers };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }

    const res = await fetchImpl(`${cleanBase}${path}`, init);
    const text = typeof res.text === 'function' ? await res.text() : '';
    let payload = {};
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = { message: text };
      }
    } else if (typeof res.json === 'function') {
      payload = await res.json();
    }

    if (!res.ok) {
      const err = new Error(payload?.message || `Dealport HTTP ${res.status}`);
      err.status = res.status;
      err.payload = payload;
      throw err;
    }
    return payload;
  };
}

function buildFieldPatch(availableFieldNames, candidateFields) {
  const patch = {};
  for (const [fieldName, value] of Object.entries(candidateFields)) {
    if (value === undefined || value === null || value === '') continue;
    if (!availableFieldNames || availableFieldNames.has(fieldName)) {
      patch[fieldName] = value;
    }
  }
  return patch;
}

async function applyAirtableUpdates(table, updates) {
  const nonEmpty = updates.filter((u) => u && Object.keys(u.fields).length > 0);
  const batches = chunkArray(nonEmpty, AIRTABLE_UPDATE_BATCH_SIZE);
  for (const batch of batches) {
    await table.updateRecordsAsync(batch);
  }
  return nonEmpty.length;
}

/**
 * Runs the end-to-end Airtable batch match ($0.00), cost preview + confirmation, and optional
 * cited Record ($0.01) + verified human owner ($0.09 hit / $0.00 miss) enrichment.
 */
async function runDealportAirtableEnrichment({
  table,
  records,
  apiKey,
  baseUrl = DEALPORT_DEFAULT_BASE_URL,
  fieldMapping = {},
  openRecords = true,
  findOwners = true,
  autoConfirmPaid = false,
  inputApi = null,
  outputApi = null,
  fetchImpl = null,
}) {
  const resolvedFetch =
    fetchImpl ||
    (typeof remoteFetchAsync === 'function' ? remoteFetchAsync : globalThis.fetch);
  if (typeof resolvedFetch !== 'function') {
    throw new Error('No fetch implementation available in this Airtable runtime.');
  }

  const fields = {
    name: fieldMapping.name || 'Name',
    domain: fieldMapping.domain || 'Domain',
    city: fieldMapping.city || 'City',
    state: fieldMapping.state || 'State',
    recordId: fieldMapping.recordId || 'dealport_record_id',
    revenue: fieldMapping.revenue || 'dealport_revenue_usd',
    employees: fieldMapping.employees || 'dealport_employees',
    basis: fieldMapping.basis || 'dealport_fact_basis',
    citationUrl: fieldMapping.citationUrl || 'dealport_citation_url',
    ownerName: fieldMapping.ownerName || 'dealport_owner_name',
    ownerPhone: fieldMapping.ownerPhone || 'dealport_owner_phone',
    ownerEmail: fieldMapping.ownerEmail || 'dealport_owner_email',
    recordUrl: fieldMapping.recordUrl || 'dealport_record_url',
  };

  const availableFieldNames = Array.isArray(table?.fields)
    ? new Set(table.fields.map((f) => f.name))
    : null;

  const logMarkdown = (md) => {
    if (outputApi && typeof outputApi.markdown === 'function') {
      outputApi.markdown(md);
    }
  };

  const request = createDealportRequester({
    apiKey,
    baseUrl,
    fetchImpl: resolvedFetch,
  });

  // 1. Check workspace USD balance ($0.00)
  const balanceEnvelope = await request('GET', '/api/v1/balance');
  const availableUsd = Number(balanceEnvelope?.data?.available_usd ?? 0);

  // 2. Collect candidate rows and batch-match up to 250 records per call ($0.00)
  const sourceRows = [];
  for (const rec of records) {
    const existingId = String(rec.getCellValueAsString(fields.recordId) || '').trim();
    const companyName = String(rec.getCellValueAsString(fields.name) || '').trim();
    const domain = normalizeDomain(rec.getCellValueAsString(fields.domain));
    const city = String(rec.getCellValueAsString(fields.city) || '').trim();
    const state = String(rec.getCellValueAsString(fields.state) || '').trim().toUpperCase();

    if (!existingId && !companyName && !domain) continue;
    sourceRows.push({
      record: rec,
      existingId,
      companyName,
      domain,
      city,
      state,
      existingPhone: String(rec.getCellValueAsString(fields.ownerPhone) || '').trim(),
      existingEmail: String(rec.getCellValueAsString(fields.ownerEmail) || '').trim(),
    });
  }

  const needMatch = sourceRows.filter((r) => !r.existingId);
  const matchBatches = chunkArray(needMatch, DEALPORT_MATCH_BATCH_SIZE);
  const matchedByAirtableId = new Map();

  for (const batch of matchBatches) {
    const matchRes = await request('POST', '/api/v1/companies/match', {
      items: batch.map((row) => ({
        external_id: row.record.id,
        name: row.companyName || null,
        domain: row.domain,
        city: row.city || null,
        state: row.state || null,
      })),
      watch: false,
    });

    const results = Array.isArray(matchRes?.data?.results) ? matchRes.data.results : [];
    results.forEach((resItem, idx) => {
      const airtableId = resItem.external_id || batch[idx]?.record?.id;
      if (airtableId && resItem.matched && resItem.company_id) {
        matchedByAirtableId.set(airtableId, resItem);
      }
    });
  }

  // Prepare free ($0.00) match patches
  const resolvedRows = [];
  const freeUpdates = [];
  for (const row of sourceRows) {
    const matchInfo = matchedByAirtableId.get(row.record.id) || null;
    const dealportId = row.existingId || matchInfo?.company_id || null;
    if (!dealportId) continue;

    resolvedRows.push({
      ...row,
      dealportId,
      matchInfo,
    });

    freeUpdates.push({
      id: row.record.id,
      fields: buildFieldPatch(availableFieldNames, {
        [fields.recordId]: dealportId,
        [fields.ownerName]: matchInfo?.cached_owner?.name || null,
        [fields.recordUrl]: matchInfo?.record_url || null,
      }),
    });
  }

  logMarkdown(
    `### Dealport Batch Match Complete ($0.00)\n` +
      `- **Scanned rows:** ${sourceRows.length}\n` +
      `- **Matched Dealport Records:** ${resolvedRows.length} (${matchBatches.length} batch call(s))\n` +
      `- **Available Workspace Balance:** $${availableUsd.toFixed(2)}`
  );

  const recordCandidates = openRecords ? resolvedRows : [];
  const ownerCandidates = findOwners
    ? resolvedRows.filter((r) => !r.existingPhone && !r.existingEmail)
    : [];

  const maxRecordUsd = Number((recordCandidates.length * RATE_RECORD_USD).toFixed(2));
  const maxOwnerUsd = Number((ownerCandidates.length * RATE_OWNER_HIT_USD).toFixed(2));
  const estimatedMaxUsd = Number((maxRecordUsd + maxOwnerUsd).toFixed(2));

  let proceedWithPaid = autoConfirmPaid;
  if (!autoConfirmPaid && estimatedMaxUsd > 0 && inputApi && typeof inputApi.buttonsAsync === 'function') {
    const choice = await inputApi.buttonsAsync(
      `Estimated max spend: $${estimatedMaxUsd.toFixed(2)} ` +
        `(${recordCandidates.length} Record(s) @ $0.01 + up to ${ownerCandidates.length} owner lookup(s) @ $0.09 hit / $0.00 miss; 30-day repeats are $0.00).`,
      [
        { label: `Confirm Paid Enrichment (up to $${estimatedMaxUsd.toFixed(2)})`, value: 'enrich', variant: 'primary' },
        { label: 'Save $0.00 Match IDs Only', value: 'match_only' },
        { label: 'Cancel', value: 'cancel', variant: 'danger' },
      ]
    );

    if (choice === 'cancel') {
      logMarkdown('Cancelled without modifying Airtable records.');
      return {
        status: 'cancelled',
        matchedCount: resolvedRows.length,
        updatedCount: 0,
        spentUsd: 0,
        estimatedMaxUsd,
      };
    }
    proceedWithPaid = choice === 'enrich';
  }

  if (!proceedWithPaid || estimatedMaxUsd === 0) {
    const updatedCount = await applyAirtableUpdates(table, freeUpdates);
    return {
      status: 'matched_only',
      matchedCount: resolvedRows.length,
      updatedCount,
      spentUsd: 0,
      estimatedMaxUsd,
    };
  }

  // 3. Execute confirmed cited Record + verified human owner enrichment
  let actualSpentUsd = 0;
  const enrichedUpdates = [];

  for (const row of resolvedRows) {
    let metrics = null;
    if (openRecords) {
      const recordRes = await request(
        'GET',
        `/api/v1/records/${encodeURIComponent(row.dealportId)}`
      );
      actualSpentUsd += Number(recordRes?.cost_usd ?? 0);
      metrics = extractRecordMetrics(recordRes);
    }

    let ownerRes = null;
    if (findOwners && !row.existingPhone && !row.existingEmail) {
      const ownerBody = { company_id: row.dealportId };
      const targetPerson = metrics?.principalName || row.matchInfo?.cached_owner?.name;
      if (targetPerson) {
        ownerBody.person = targetPerson;
      }
      ownerRes = await request('POST', '/api/v1/owners', ownerBody);
      actualSpentUsd += Number(ownerRes?.cost_usd ?? 0);
    }

    enrichedUpdates.push({
      id: row.record.id,
      fields: buildFieldPatch(availableFieldNames, {
        [fields.recordId]: row.dealportId,
        [fields.revenue]: metrics?.revenueUsd,
        [fields.employees]: metrics?.employees,
        [fields.basis]: metrics?.basis,
        [fields.citationUrl]: metrics?.citationUrl ?? ownerRes?.sources?.[0]?.url ?? null,
        [fields.ownerName]:
          ownerRes?.person?.name ??
          metrics?.principalName ??
          row.matchInfo?.cached_owner?.name ??
          null,
        [fields.ownerPhone]: ownerRes?.phone ?? null,
        [fields.ownerEmail]: ownerRes?.email ?? null,
        [fields.recordUrl]:
          ownerRes?.record_url ?? metrics?.recordUrl ?? row.matchInfo?.record_url ?? null,
      }),
    });
  }

  const updatedCount = await applyAirtableUpdates(table, enrichedUpdates);
  actualSpentUsd = Number(actualSpentUsd.toFixed(2));

  logMarkdown(
    `### Dealport Enrichment Complete\n` +
      `- **Updated Airtable Records:** ${updatedCount}\n` +
      `- **Total Plain-USD Spend:** $${actualSpentUsd.toFixed(2)}`
  );

  return {
    status: 'enriched',
    matchedCount: resolvedRows.length,
    updatedCount,
    spentUsd: actualSpentUsd,
    estimatedMaxUsd,
  };
}

// Entrypoint when executed directly inside Airtable Scripting Extension or Airtable Automations
if (typeof base !== 'undefined' && typeof input !== 'undefined') {
  (async () => {
    const cfg = typeof input.config === 'function' ? input.config() : {};
    const tableName = cfg.tableName || base.tables[0]?.name;
    const table = base.getTable(tableName);
    const query = await table.selectRecordsAsync();

    await runDealportAirtableEnrichment({
      table,
      records: query.records,
      apiKey: cfg.dealportApiKey,
      baseUrl: cfg.baseUrl || DEALPORT_DEFAULT_BASE_URL,
      openRecords: cfg.openRecords !== false,
      findOwners: cfg.findOwners !== false,
      autoConfirmPaid: Boolean(cfg.autoConfirmPaid),
      inputApi: input,
      outputApi: typeof output !== 'undefined' ? output : null,
    });
  })();
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    AIRTABLE_UPDATE_BATCH_SIZE,
    DEALPORT_MATCH_BATCH_SIZE,
    chunkArray,
    extractRecordMetrics,
    normalizeDomain,
    runDealportAirtableEnrichment,
  };
}
