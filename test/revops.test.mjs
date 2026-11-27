import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { MessageChannel, receiveMessageOnPort, Worker } from 'node:worker_threads';

const require = createRequire(import.meta.url);
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const airtableModule = require('../airtable/dealport_enrich.js');
const zapierApp = require('../zapier/index.js');

const SAMPLE_UUID_1 = '11111111-2222-3333-4444-555555555555';
const SAMPLE_UUID_2 = '22222222-3333-4444-5555-666666666666';
const PROJECT_UUID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';

// Worker source running a real TCP `node:http` Dealport V4 mock server on an independent event loop.
const MOCK_SERVER_WORKER_CODE = `
const { createServer } = require('node:http');
const { parentPort } = require('node:worker_threads');

const SAMPLE_UUID_1 = '${SAMPLE_UUID_1}';
const SAMPLE_UUID_2 = '${SAMPLE_UUID_2}';
const PROJECT_UUID = '${PROJECT_UUID}';

let requests = [];

const server = createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const rawBody = Buffer.concat(chunks).toString('utf8');
  let parsedBody = null;
  if (rawBody) {
    try {
      parsedBody = JSON.parse(rawBody);
    } catch {
      parsedBody = rawBody;
    }
  }

  const url = new URL(req.url || '/', 'http://127.0.0.1');
  const send = (status, payload) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(payload));
  };

  if (url.pathname === '/__requests') {
    if (req.method === 'DELETE') {
      requests = [];
      return send(200, { ok: true });
    }
    return send(200, { requests });
  }

  requests.push({
    method: req.method,
    pathname: url.pathname,
    query: Object.fromEntries(url.searchParams.entries()),
    auth: req.headers.authorization || null,
    userAgent: req.headers['user-agent'] || null,
    body: parsedBody,
  });

  const auth = req.headers.authorization || '';
  if (!auth.startsWith('Bearer dp_')) {
    return send(401, { error: 'unauthorized', message: 'Missing or invalid Dealport API key.' });
  }
  if (auth === 'Bearer dp_depleted_test') {
    return send(402, {
      error: 'insufficient_balance',
      message: 'Top up your USD balance at https://app.dealport.com/settings/billing.',
      balance_usd: 0,
      needed_usd: 0.09,
    });
  }

  if (url.pathname === '/api/v1/balance' && req.method === 'GET') {
    return send(200, {
      data: {
        billing: 'pay_as_you_go',
        balance_usd: 5.0,
        available_usd: 4.85,
        monthly_spend_cap_usd: 100.0,
        key_spend_cap_usd: 25.0,
        key_scopes: ['read', 'watch', 'owners', 'avery', 'blocklist'],
        action_rates_usd: {
          preview_companies: 0,
          record: 0.01,
          owner_hit: 0.09,
          owner_miss: 0,
          research: 0.5,
          watch_monthly: 0.05,
          avery_email: 0.02,
          avery_warm_yes: 25.0,
        },
        billing_url: 'https://app.dealport.com/settings/billing',
      },
    });
  }

  if (url.pathname === '/api/v1/companies/preview' && req.method === 'POST') {
    return send(200, {
      matching_count: 1420,
      matching_count_more: false,
      sample: [
        {
          id: SAMPLE_UUID_1,
          name: 'Buckeye Climate Control LLC',
          city: 'Columbus',
          state: parsedBody?.state || 'OH',
          industry: 'HVAC contractor',
          employee_band: '35',
          revenue_band: '$6.2M (filed)',
          independent: true,
        },
      ],
      cost_usd: 0,
      remaining_balance_usd: 4.85,
      board_url: 'https://app.dealport.com/find?state=OH',
    });
  }

  if (url.pathname === '/api/v1/companies' && req.method === 'GET') {
    return send(200, {
      data: [
        {
          id: SAMPLE_UUID_1,
          name: 'Buckeye Climate Control LLC',
          city: 'Columbus',
          state: url.searchParams.get('state') || 'OH',
          zip: '43215',
          naics: ['238220'],
          industry: ['hvac_contractor'],
          phone: '+16145550100',
          website: 'buckeyeclimate.example',
          revenue: { value: 6200000, low: null, high: null, basis: 'filed' },
          employees: { value: 35, low: null, high: null, basis: 'observed' },
          owner: { name: 'Martin Kowalski', role: 'President' },
          sources: 4,
        },
      ],
      next_cursor: null,
    });
  }

  if (url.pathname === '/api/v1/buildings' && req.method === 'GET') {
    return send(200, {
      data: [
        {
          bbl: '3012340056',
          borough: url.searchParams.get('borough') || 'BK',
          address: '412 Atlantic Avenue',
          owner_of_record: 'ATLANTIC REALTY HOLDINGS LLC',
          residential_units: 36,
          building_class: 'C7',
          year_built: 1928,
          zoning: 'R7A',
          rent_stabilized_units: 28,
          loan: { holder_type: 'bank', estimated_due_year: 2027 },
        },
      ],
      next_cursor: null,
    });
  }

  if (url.pathname === '/api/v1/companies/match' && req.method === 'POST') {
    const items = Array.isArray(parsedBody?.items) ? parsedBody.items : [];
    const results = items.map((item, idx) => {
      const domain = String(item.domain || '').toLowerCase();
      const name = String(item.name || '');
      const isUnmatched = domain.includes('unmatched') || name.toLowerCase().includes('unmatched');
      if (isUnmatched) {
        return {
          index: idx,
          external_id: item.external_id ?? null,
          matched: false,
          match_method: null,
          company_id: null,
        };
      }
      const id = domain.includes('missowner') ? SAMPLE_UUID_2 : SAMPLE_UUID_1;
      return {
        index: idx,
        external_id: item.external_id ?? null,
        matched: true,
        match_method: domain ? 'domain_exact' : 'name_fuzzy',
        company_id: id,
        company_name: name || 'Buckeye Climate Control LLC',
        domain: domain || 'buckeyeclimate.example',
        city: item.city || 'Columbus',
        state: item.state || 'OH',
        naics: ['238220'],
        industry: 'HVAC contractor',
        cached_owner: { name: 'Martin Kowalski', role: 'President' },
        record_url: 'https://app.dealport.com/companies/' + id,
      };
    });
    const matchedIds = results.filter((r) => r.matched).map((r) => r.company_id);
    return send(200, {
      data: {
        total_input: items.length,
        matched_count: matchedIds.length,
        unmatched_count: items.length - matchedIds.length,
        domain_matched_count: matchedIds.length,
        fuzzy_matched_count: 0,
        cached_owners_count: matchedIds.length,
        matched_company_ids: matchedIds,
        results,
      },
      cost_usd: parsedBody?.watch ? Number((matchedIds.length * 0.05).toFixed(2)) : 0,
      remaining_balance_usd: 4.85,
    });
  }

  if (url.pathname.startsWith('/api/v1/records/') && req.method === 'GET') {
    const id = decodeURIComponent(url.pathname.slice('/api/v1/records/'.length));
    return send(200, {
      data: {
        id,
        kind: /^[1-5][0-9]{9}$/.test(id) ? 'property' : 'company',
        name: 'Buckeye Climate Control LLC',
        summary: 'Commercial HVAC contractor in Central Ohio.',
        website: 'https://buckeyeclimate.example',
        phone: '+16145550100',
        facts: [
          {
            kind: 'revenue',
            value: 6200000,
            basis: 'filed',
            source: { name: 'CMS / Public Filing', url: 'https://businesssearch.ohiosos.gov/example' },
          },
          {
            kind: 'employees',
            value: 35,
            basis: 'filed',
            source: { name: 'State Filing', url: 'https://businesssearch.ohiosos.gov/example' },
          },
        ],
        people: [{ name: 'Martin Kowalski', role: 'President', owner: true }],
        identifiers: [{ type: 'NAICS', values: ['238220'] }],
        sources: [{ name: 'Ohio Secretary of State', url: 'https://businesssearch.ohiosos.gov/example' }],
      },
      cost_usd: 0.01,
      remaining_balance_usd: 4.84,
      record_url: 'https://app.dealport.com/companies/' + id,
    });
  }

  if (url.pathname === '/api/v1/properties/lookup' && req.method === 'POST') {
    return send(200, {
      found: true,
      parcel_key: 'us:oh:franklin:010-123456',
      address: parsedBody?.address || '500 West Broad Street',
      city: parsedBody?.city || 'Columbus',
      state: parsedBody?.state || 'OH',
      zip: parsedBody?.zip || '43215',
      county: 'Franklin',
      apn: '010-123456-00',
      bbl: parsedBody?.bbl || null,
      owner_name: 'BROAD STREET INDUSTRIAL HOLDINGS LLC',
      owner2: null,
      owner_is_entity: true,
      care_of: 'C/O KOWALSKI MANAGEMENT',
      mailing_address: '500 W BROAD ST, COLUMBUS, OH 43215',
      parcel_data: { year_built: 1988, building_sqft: 42000 },
      sources: [{ url: 'https://property.franklincountyauditor.example/parcel/010-123456', title: 'County Assessor' }],
      cached: false,
      cost_usd: 0.03,
      remaining_balance_usd: 4.81,
    });
  }

  if (url.pathname === '/api/v1/owners' && req.method === 'POST') {
    if (parsedBody?.company_id === SAMPLE_UUID_2) {
      return send(200, {
        company: { id: SAMPLE_UUID_2, name: 'No Contact Holdings LLC' },
        person: { name: 'patricia example', role: 'Member', linkedin_url: null },
        phone: null,
        email: null,
        phones: [],
        emails: [],
        sources: [],
        cost_usd: 0,
        remaining_balance_usd: 4.84,
        record_url: 'https://app.dealport.com/companies/' + SAMPLE_UUID_2,
      });
    }
    return send(200, {
      company: { id: parsedBody?.company_id || SAMPLE_UUID_1, name: 'Buckeye Climate Control LLC' },
      person: {
        name: parsedBody?.person || 'Martin Kowalski',
        role: 'President',
        linkedin_url: 'https://www.linkedin.com/in/martin-kowalski-example',
      },
      phone: '+16145550199',
      email: 'mkowalski@buckeyeclimate.example',
      phones: [{ number: '+16145550199', kind: 'mobile' }],
      emails: [{ address: 'mkowalski@buckeyeclimate.example', kind: 'work', verified: true }],
      sources: [{ url: 'https://businesssearch.ohiosos.gov/example', title: 'Ohio Secretary of State' }],
      cost_usd: 0.09,
      remaining_balance_usd: 4.75,
      record_url: 'https://app.dealport.com/companies/' + (parsedBody?.company_id || SAMPLE_UUID_1),
    });
  }

  if (url.pathname === '/api/v1/owners/resolve' && req.method === 'POST') {
    return send(200, {
      found_owner: true,
      company: { id: SAMPLE_UUID_1, name: 'Buckeye Climate Control LLC' },
      entity: {
        name: parsedBody?.llc_name || 'BROAD STREET INDUSTRIAL HOLDINGS LLC',
        entity_key: 'llc:oh:broad-street-industrial-holdings',
        state: parsedBody?.state || 'OH',
        mailing_address: parsedBody?.mailing_address || null,
        care_of: parsedBody?.care_of || null,
        linked_company_id: SAMPLE_UUID_1,
        linked_company_name: 'Buckeye Climate Control LLC',
        parent_entities: [],
      },
      parcel: null,
      person: {
        name: 'Martin Kowalski',
        role: 'Managing Member',
        linkedin_url: 'https://www.linkedin.com/in/martin-kowalski-example',
        confidence: 0.96,
        resolution_path: 'deed_llc -> oh_sos_agent -> operating_company_officer',
      },
      alternates: [],
      phone: '+16145550199',
      phone_kind: 'mobile',
      email: 'mkowalski@buckeyeclimate.example',
      email_verified: 'verified',
      phones: [{ number: '+16145550199', kind: 'mobile' }],
      emails: [{ address: 'mkowalski@buckeyeclimate.example', kind: 'work', verified: true }],
      sources: [{ url: 'https://businesssearch.ohiosos.gov/example', title: 'Ohio SOS Filing' }],
      cost_usd: 0.09,
      remaining_balance_usd: 4.66,
      record_url: 'https://app.dealport.com/companies/' + SAMPLE_UUID_1,
    });
  }

  if (url.pathname === '/api/v1/annotations' && req.method === 'POST') {
    return send(200, {
      data: {
        updated_count: Array.isArray(parsedBody?.items) ? parsedBody.items.length : 1,
        board_url: 'https://app.dealport.com/projects/' + PROJECT_UUID,
      },
      cost_usd: 0,
      remaining_balance_usd: 4.66,
    });
  }

  if (url.pathname === '/api/v1/watch' && req.method === 'GET') {
    return send(200, {
      data: {
        days: Number(url.searchParams.get('days') || 7),
        project_id: url.searchParams.get('project_id') || null,
        changed_count: 1,
        changes: [
          {
            signal_id: 'sig_oh_hvac_001',
            project_id: PROJECT_UUID,
            project_name: 'Ohio Commercial HVAC',
            company_id: SAMPLE_UUID_1,
            company_name: 'Buckeye Climate Control LLC',
            category: 'change',
            kind: 'license_renewed',
            label: 'State license renewed',
            summary: 'Ohio commercial HVAC license renewed through 2027.',
            detected_at: '2026-11-26T12:00:00Z',
            record_url: 'https://app.dealport.com/companies/' + SAMPLE_UUID_1,
            board_url: 'https://app.dealport.com/projects/' + PROJECT_UUID,
          },
        ],
      },
    });
  }

  return send(404, { error: 'not_found', message: 'Unhandled mock route: ' + req.method + ' ' + url.pathname });
});

server.listen(0, '127.0.0.1', () => {
  parentPort.postMessage({ port: server.address().port });
});

parentPort.on('message', (msg) => {
  if (msg && msg.type === 'shutdown') {
    server.close(() => process.exit(0));
  }
});
`;

// Worker source for synchronous HTTP calls used inside Google Apps Script VM (`UrlFetchApp.fetch` / `fetchAll`).
const SYNC_HTTP_WORKER_CODE = `
const { parentPort } = require('node:worker_threads');

parentPort.on('message', async ({ port, signal, requests }) => {
  try {
    const results = await Promise.all(
      requests.map(async (req) => {
        const headers = { ...(req.headers || {}) };
        if (req.contentType) headers['Content-Type'] = req.contentType;
        const res = await fetch(req.url, {
          method: req.method || 'GET',
          headers,
          body: req.payload !== undefined ? req.payload : undefined,
        });
        const text = await res.text();
        return { status: res.status, text };
      })
    );
    port.postMessage({ ok: true, results });
  } catch (err) {
    port.postMessage({ ok: false, error: err instanceof Error ? err.message : String(err) });
  } finally {
    Atomics.store(signal, 0, 1);
    Atomics.notify(signal, 0, 1);
  }
});
`;

function createSyncHttpClient(syncWorker) {
  const invokeBatch = (requests) => {
    const sab = new SharedArrayBuffer(4);
    const signal = new Int32Array(sab);
    const { port1, port2 } = new MessageChannel();
    syncWorker.postMessage({ port: port2, signal, requests }, [port2]);
    Atomics.wait(signal, 0, 0, 10000);
    const received = receiveMessageOnPort(port1);
    port1.close();
    if (!received || !received.message?.ok) {
      throw new Error(received?.message?.error || 'Sync HTTP worker failed');
    }
    return received.message.results.map((r) => ({
      getResponseCode: () => r.status,
      getContentText: () => r.text,
    }));
  };

  return {
    fetch: (url, params = {}) => invokeBatch([{ url, ...params }])[0],
    fetchAll: (requests) => invokeBatch(requests),
  };
}

function getByPath(obj, expr) {
  const normalized = expr.replace(/\[(\d+)\]/g, '.$1');
  return normalized.split('.').reduce((acc, key) => (acc == null ? undefined : acc[key]), obj);
}

describe('Dealport RevOps Pack (Clay, Google Sheets, Airtable, Make.com & Zapier) E2E Suite', () => {
  let serverWorker;
  let syncWorker;
  let baseUrl;

  const getRecordedRequests = async () => {
    const res = await fetch(`${baseUrl}/__requests`);
    const json = await res.json();
    return json.requests;
  };

  const resetRecordedRequests = async () => {
    await fetch(`${baseUrl}/__requests`, { method: 'DELETE' });
  };

  before(async () => {
    serverWorker = new Worker(MOCK_SERVER_WORKER_CODE, { eval: true });
    const { port } = await new Promise((resolveReady, rejectReady) => {
      serverWorker.once('message', resolveReady);
      serverWorker.once('error', rejectReady);
    });
    baseUrl = `http://127.0.0.1:${port}`;
    syncWorker = new Worker(SYNC_HTTP_WORKER_CODE, { eval: true });
  });

  after(async () => {
    if (syncWorker) await syncWorker.terminate();
    if (serverWorker) {
      serverWorker.postMessage({ type: 'shutdown' });
      await serverWorker.terminate();
    }
  });

  it('validates Clay HTTP API JSON templates, conditional run formulas, OpenAPI parity, and live mappings', async () => {
    const clayDir = join(REPO_ROOT, 'clay');
    const templateFiles = [
      '01-match-company.json',
      '02-get-record.json',
      '03-lookup-property.json',
      '04a-find-company-owner.json',
      '04b-resolve-llc-owner.json',
      '05-annotate-project.json',
    ];

    const parsedTemplates = {};
    for (const file of templateFiles) {
      const fullPath = join(clayDir, file);
      assert.equal(existsSync(fullPath), true, `Missing Clay template ${file}`);
      const json = JSON.parse(readFileSync(fullPath, 'utf8'));
      assert.ok(json.url.startsWith('https://app.dealport.com/api/v1/'), `Invalid URL in ${file}`);
      assert.equal(json.headers.Authorization, 'Bearer {{clay.secret.DEALPORT_API_KEY}}');
      assert.ok(typeof json.conditional_run_formula === 'string' && json.conditional_run_formula.length > 5);
      assert.ok(json.output_mappings && Object.keys(json.output_mappings).length >= 2);
      parsedTemplates[file] = json;
    }

    // Owner lookup steps must guard on prior email & phone columns being empty
    assert.match(parsedTemplates['04a-find-company-owner.json'].conditional_run_formula, /!\{\{existing_owner_email\}\}/);
    assert.match(parsedTemplates['04a-find-company-owner.json'].conditional_run_formula, /!\{\{existing_owner_phone\}\}/);
    assert.equal(parsedTemplates['04a-find-company-owner.json'].rate_hit_usd, 0.09);
    assert.equal(parsedTemplates['04a-find-company-owner.json'].rate_miss_usd, 0);

    assert.match(parsedTemplates['04b-resolve-llc-owner.json'].conditional_run_formula, /!\{\{owner_email\}\}/);
    assert.match(parsedTemplates['04b-resolve-llc-owner.json'].conditional_run_formula, /!\{\{owner_phone\}\}/);
    assert.equal(parsedTemplates['04b-resolve-llc-owner.json'].url, 'https://app.dealport.com/api/v1/owners/resolve');
    assert.equal(parsedTemplates['04b-resolve-llc-owner.json'].rate_hit_usd, 0.09);

    const blueprint = JSON.parse(readFileSync(join(clayDir, 'table-blueprint.json'), 'utf8'));
    assert.equal(blueprint.enrichment_steps.length, 6);

    // Simulate Clay HTTP template execution against live mock server and verify output_mappings resolve
    await resetRecordedRequests();
    const step1 = parsedTemplates['01-match-company.json'];
    const matchRes = await fetch(step1.url.replace('https://app.dealport.com', baseUrl), {
      method: step1.method,
      headers: { Authorization: 'Bearer dp_test_clay', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: [{ external_id: 'row_1', name: 'Buckeye Climate Control', domain: 'buckeyeclimate.example', city: 'Columbus', state: 'OH' }],
        watch: false,
      }),
    }).then((r) => r.json());
    assert.equal(getByPath(matchRes, step1.output_mappings.dealport_company_id), SAMPLE_UUID_1);
    assert.equal(getByPath(matchRes, step1.output_mappings.dealport_cost_usd), 0);

    const step4b = parsedTemplates['04b-resolve-llc-owner.json'];
    const llcRes = await fetch(step4b.url.replace('https://app.dealport.com', baseUrl), {
      method: step4b.method,
      headers: { Authorization: 'Bearer dp_test_clay', 'Content-Type': 'application/json' },
      body: JSON.stringify({ llc_name: 'BROAD STREET INDUSTRIAL HOLDINGS LLC', state: 'OH' }),
    }).then((r) => r.json());
    assert.equal(getByPath(llcRes, step4b.output_mappings.unmasked_person_name), 'Martin Kowalski');
    assert.equal(getByPath(llcRes, step4b.output_mappings.unmasked_phone), '+16145550199');
  });

  it('executes Google Sheets Dealport.gs in a sandboxed VM with UserProperties auth, 6h SHA-256 cache, and 300-row batch array formulas', async () => {
    const gsSource = readFileSync(join(REPO_ROOT, 'google-sheets', 'Dealport.gs'), 'utf8');
    const userStore = new Map();
    const scriptCache = new Map();
    const menuItems = [];
    const alerts = [];
    let promptInput = 'dp_test_sheets_key';

    const urlFetchApp = createSyncHttpClient(syncWorker);

    const sandbox = {
      PropertiesService: {
        getUserProperties: () => ({
          getProperty: (k) => (userStore.has(k) ? userStore.get(k) : null),
          setProperty: (k, v) => userStore.set(k, String(v)),
          deleteProperty: (k) => userStore.delete(k),
        }),
      },
      CacheService: {
        getScriptCache: () => ({
          get: (k) => {
            const entry = scriptCache.get(k);
            if (!entry) return null;
            return entry.value;
          },
          put: (k, v, ttlSeconds) => {
            assert.equal(ttlSeconds, 21600, 'Cache TTL must be 6 hours (21,600 seconds)');
            scriptCache.set(k, { value: String(v), ttlSeconds });
          },
        }),
      },
      Utilities: {
        DigestAlgorithm: { SHA_256: 'SHA_256' },
        Charset: { UTF_8: 'UTF_8' },
        computeDigest: (_algo, text) => [...createHash('sha256').update(String(text), 'utf8').digest()],
      },
      UrlFetchApp: urlFetchApp,
      SpreadsheetApp: {
        getUi: () => {
          const menuBuilder = {
            addItem: (label, fnName) => {
              menuItems.push({ label, fnName });
              return menuBuilder;
            },
            addSeparator: () => menuBuilder,
            addToUi: () => menuBuilder,
          };
          return {
            Button: { OK: 'OK', CANCEL: 'CANCEL' },
            ButtonSet: { OK: 'OK', OK_CANCEL: 'OK_CANCEL' },
            createMenu: (title) => {
              assert.equal(title, 'Dealport');
              return menuBuilder;
            },
            prompt: () => ({
              getSelectedButton: () => 'OK',
              getResponseText: () => promptInput,
            }),
            alert: (...args) => alerts.push(args.join(' | ')),
          };
        },
      },
    };

    vm.createContext(sandbox);
    vm.runInContext(gsSource, sandbox, { filename: 'Dealport.gs' });

    // 1. onOpen registers Dealport -> Set API Key menu
    sandbox.onOpen();
    assert.equal(menuItems[0].label, 'Set API Key');
    assert.equal(menuItems[0].fnName, 'setDealportApiKey');

    // Configure mock baseUrl in UserProperties, then run interactive setDealportApiKey()
    userStore.set('DEALPORT_BASE_URL', baseUrl);
    await resetRecordedRequests();
    sandbox.setDealportApiKey();
    assert.equal(userStore.get('DEALPORT_API_KEY'), 'dp_test_sheets_key');
    let reqs = await getRecordedRequests();
    assert.equal(reqs.length, 1);
    assert.equal(reqs[0].pathname, '/api/v1/balance');

    // 2. Security guard: passing a dp_live_ key inside any sheet formula throws immediately
    const fakeFormulaSecret = ['dp_live', '_never_in_sheet_cell'].join('');
    assert.throws(
      () => sandbox.DEALPORT_MATCH(fakeFormulaSecret, 'buckeyeclimate.example', 'Columbus', 'OH'),
      /Never place a Dealport API key/
    );

    // 3. =DEALPORT_BALANCE() + 6h SHA-256 CacheService deduplication
    const fromVm = (val) => JSON.parse(JSON.stringify(val));
    await resetRecordedRequests();
    const bal1 = fromVm(sandbox.DEALPORT_BALANCE());
    const bal2 = fromVm(sandbox.DEALPORT_BALANCE());
    assert.deepEqual(bal1, [[4.85, 5, 'pay_as_you_go', 100, 25]]);
    assert.deepEqual(bal2, bal1);
    reqs = await getRecordedRequests();
    assert.equal(reqs.length, 1, 'Second DEALPORT_BALANCE evaluation must hit 6h SHA-256 cache');

    // 4. =DEALPORT_PREVIEW(state, naics, minEmployees, independent)
    await resetRecordedRequests();
    const preview = fromVm(sandbox.DEALPORT_PREVIEW('oh', '238220', 15, true));
    assert.equal(preview[0][0], 1420);
    assert.equal(preview[0][2], 'Buckeye Climate Control LLC');
    assert.equal(preview[0][3], SAMPLE_UUID_1);

    // 5. =DEALPORT_MATCH(name, domain, city, state) with 301-row array range (300 accounts + 1 blank row)
    await resetRecordedRequests();
    const namesRange = [];
    const domainsRange = [];
    const citiesRange = [];
    const statesRange = [];
    for (let i = 0; i < 300; i++) {
      namesRange.push([`Company ${i}`]);
      domainsRange.push([`co-${i}.example`]);
      citiesRange.push(['Columbus']);
      statesRange.push(['OH']);
    }
    namesRange.push(['']);
    domainsRange.push(['']);
    citiesRange.push(['']);
    statesRange.push(['']);

    const matchedGrid = fromVm(sandbox.DEALPORT_MATCH(namesRange, domainsRange, citiesRange, statesRange));
    assert.equal(matchedGrid.length, 301);
    assert.equal(matchedGrid[0][0], SAMPLE_UUID_1);
    assert.equal(matchedGrid[299][2], 'co-299.example');
    assert.deepEqual(matchedGrid[300], ['', '', '', '', '', '', '']);

    reqs = await getRecordedRequests();
    assert.equal(reqs.length, 2, '300 uncached rows must batch into 2 POST /api/v1/companies/match calls (250 + 50)');
    assert.equal(reqs[0].body.items.length, 250);
    assert.equal(reqs[1].body.items.length, 50);

    // Re-evaluating the 301-row array formula must make ZERO HTTP requests thanks to 6h SHA-256 cache
    await resetRecordedRequests();
    const cachedGrid = fromVm(sandbox.DEALPORT_MATCH(namesRange, domainsRange, citiesRange, statesRange));
    assert.deepEqual(cachedGrid, matchedGrid);
    reqs = await getRecordedRequests();
    assert.equal(reqs.length, 0, 'Recalculating 300 cached rows must make 0 HTTP calls');

    // 6. =DEALPORT_RECORD(recordId) batch range
    await resetRecordedRequests();
    const recRows = sandbox.DEALPORT_RECORD([[SAMPLE_UUID_1], ['3012340056']]);
    assert.equal(recRows.length, 2);
    assert.equal(recRows[0][0], 'Buckeye Climate Control LLC');
    assert.equal(recRows[0][1], 'company');
    assert.equal(recRows[0][2], 6200000);
    assert.equal(recRows[0][3], 'filed');
    assert.equal(recRows[0][4], 35);
    assert.equal(recRows[1][1], 'property');

    // 7. =DEALPORT_OWNER(companyIdOrDomain, personName) across UUID, domain, and LLC name + cache verification
    await resetRecordedRequests();
    const ownerRows = sandbox.DEALPORT_OWNER(
      [[SAMPLE_UUID_1], ['newdomain.example'], ['BROAD STREET INDUSTRIAL HOLDINGS LLC']],
      [['Martin Kowalski'], [''], ['']]
    );
    assert.equal(ownerRows.length, 3);
    assert.equal(ownerRows[0][0], 'Martin Kowalski');
    assert.equal(ownerRows[0][2], '+16145550199');
    assert.equal(ownerRows[0][5], 0.09);
    assert.equal(ownerRows[2][1], 'Managing Member');

    await resetRecordedRequests();
    sandbox.DEALPORT_OWNER([[SAMPLE_UUID_1]], [['Martin Kowalski']]);
    reqs = await getRecordedRequests();
    assert.equal(reqs.length, 0, 'Cached owner formula recalculation must never double-bill');

    // 8. =DEALPORT_PROPERTY(address, city, state, zip)
    await resetRecordedRequests();
    const propRows = sandbox.DEALPORT_PROPERTY('500 West Broad Street', 'Columbus', 'OH', '43215');
    assert.equal(propRows[0][0], 'us:oh:franklin:010-123456');
    assert.equal(propRows[0][1], 'BROAD STREET INDUSTRIAL HOLDINGS LLC');
    assert.equal(propRows[0][2], true);
    assert.equal(propRows[0][6], 0.03);
  });

  it('exercises Airtable 250-row batch matching, input.buttonsAsync USD quote confirmation, and 50-row writebacks', async () => {
    const createMockAirtableTable = (rows) => {
      const updateBatches = [];
      const fields = [
        'Name',
        'Domain',
        'City',
        'State',
        'dealport_record_id',
        'dealport_revenue_usd',
        'dealport_employees',
        'dealport_fact_basis',
        'dealport_citation_url',
        'dealport_owner_name',
        'dealport_owner_phone',
        'dealport_owner_email',
        'dealport_record_url',
      ].map((name) => ({ name }));

      const records = rows.map((r, idx) => ({
        id: r.id || `rec_${idx}`,
        getCellValueAsString: (fieldName) => String(r[fieldName] ?? ''),
      }));

      return {
        table: {
          fields,
          updateRecordsAsync: async (batch) => {
            assert.ok(batch.length <= 50, 'Airtable updateRecordsAsync batch cannot exceed 50 records');
            updateBatches.push(batch);
          },
        },
        records,
        updateBatches,
      };
    };

    // 1. 310-record table choosing `match_only` ($0.00): 2 match batches (250 + 60) and 7 Airtable update batches (6x50 + 10)
    const largeRows = Array.from({ length: 310 }, (_, i) => ({
      id: `rec_bulk_${i}`,
      Name: `Midwest Industrial ${i}`,
      Domain: `midwest-${i}.example`,
      City: 'Columbus',
      State: 'OH',
    }));
    const bulkSim = createMockAirtableTable(largeRows);
    let capturedPrompt = '';

    await resetRecordedRequests();
    const matchOnlyResult = await airtableModule.runDealportAirtableEnrichment({
      table: bulkSim.table,
      records: bulkSim.records,
      apiKey: 'dp_test_airtable',
      baseUrl,
      inputApi: {
        buttonsAsync: async (promptText) => {
          capturedPrompt = promptText;
          return 'match_only';
        },
      },
    });

    assert.equal(matchOnlyResult.status, 'matched_only');
    assert.equal(matchOnlyResult.matchedCount, 310);
    assert.equal(matchOnlyResult.updatedCount, 310);
    assert.equal(matchOnlyResult.spentUsd, 0);
    assert.match(capturedPrompt, /Estimated max spend: \$31\.00/);
    assert.equal(bulkSim.updateBatches.length, 7);

    let reqs = await getRecordedRequests();
    const matchCalls = reqs.filter((r) => r.pathname === '/api/v1/companies/match');
    assert.equal(matchCalls.length, 2);
    assert.equal(matchCalls[0].body.items.length, 250);
    assert.equal(matchCalls[1].body.items.length, 60);
    assert.equal(reqs.filter((r) => r.pathname === '/api/v1/owners').length, 0);

    // 2. Full paid enrichment across 3 rows (1 row with existing owner email skipped, 1 owner hit $0.09, 1 owner miss $0.00)
    const threeRows = [
      { id: 'rec_hit', Name: 'Buckeye Climate', Domain: 'buckeyeclimate.example', City: 'Columbus', State: 'OH' },
      { id: 'rec_miss', Name: 'No Contact Co', Domain: 'missowner.example', City: 'Columbus', State: 'OH' },
      {
        id: 'rec_existing',
        Name: 'Already Known Co',
        Domain: 'known.example',
        City: 'Columbus',
        State: 'OH',
        dealport_owner_email: 'existing@known.example',
      },
    ];
    const paidSim = createMockAirtableTable(threeRows);
    const mdLogs = [];

    await resetRecordedRequests();
    const paidResult = await airtableModule.runDealportAirtableEnrichment({
      table: paidSim.table,
      records: paidSim.records,
      apiKey: 'dp_test_airtable',
      baseUrl,
      inputApi: {
        buttonsAsync: async (promptText) => {
          // 3 Records @ $0.01 ($0.03) + only 2 owner candidates @ $0.09 ($0.18) = $0.21 max
          assert.match(promptText, /\$0\.21/);
          return 'enrich';
        },
      },
      outputApi: { markdown: (md) => mdLogs.push(md) },
    });

    assert.equal(paidResult.status, 'enriched');
    assert.equal(paidResult.updatedCount, 3);
    // Actual spend: 3 records * $0.01 + 1 hit * $0.09 + 1 miss * $0.00 = $0.12
    assert.equal(paidResult.spentUsd, 0.12);

    const writtenById = new Map(paidSim.updateBatches[0].map((u) => [u.id, u.fields]));
    const hitFields = writtenById.get('rec_hit');
    assert.equal(hitFields.dealport_record_id, SAMPLE_UUID_1);
    assert.equal(hitFields.dealport_revenue_usd, 6200000);
    assert.equal(hitFields.dealport_employees, 35);
    assert.equal(hitFields.dealport_fact_basis, 'filed');
    assert.equal(hitFields.dealport_citation_url, 'https://businesssearch.ohiosos.gov/example');
    assert.equal(hitFields.dealport_owner_phone, '+16145550199');
    assert.equal(hitFields.dealport_owner_email, 'mkowalski@buckeyeclimate.example');

    reqs = await getRecordedRequests();
    assert.equal(reqs.filter((r) => r.pathname === '/api/v1/owners').length, 2, 'Row with existing email must skip /owners');
  });

  it('validates Make.com Custom App manifest, connection, base, and all 8 module definitions', () => {
    const makeDir = join(REPO_ROOT, 'make');
    const appJson = JSON.parse(readFileSync(join(makeDir, 'app.json'), 'utf8'));
    const baseJson = JSON.parse(readFileSync(join(makeDir, 'base.imljson'), 'utf8'));
    const connJson = JSON.parse(readFileSync(join(makeDir, 'connection.imljson'), 'utf8'));

    assert.equal(appJson.name, 'dealport');
    assert.equal(appJson.version, '0.1.5');
    assert.ok(baseJson.baseUrl.includes('/api/v1'));
    assert.equal(baseJson.headers.Authorization, 'Bearer {{connection.apiKey}}');
    assert.ok(connJson.api.url.endsWith('/api/v1/balance'));
    assert.equal(connJson.api.method, 'GET');

    const expectedModules = [
      'previewCompanies',
      'searchCompanies',
      'searchBuildings',
      'lookupProperty',
      'getRecord',
      'matchCompanies',
      'findOwner',
      'annotateCompanies',
    ];
    assert.deepEqual(
      appJson.modules.map((m) => m.name),
      expectedModules
    );

    for (const modEntry of appJson.modules) {
      const modPath = join(makeDir, modEntry.definition);
      assert.equal(existsSync(modPath), true, `Missing Make module file ${modEntry.definition}`);
      const modDef = JSON.parse(readFileSync(modPath, 'utf8'));
      assert.ok(modDef.api && modDef.api.url && modDef.api.method);
      assert.ok(Array.isArray(modDef.parameters));
      assert.ok(Array.isArray(modDef.interface) && modDef.interface.length >= 1);
    }
  });

  it('executes Zapier Platform CLI authentication, trigger, searches, creates, and error middleware', async () => {
    assert.equal(zapierApp.version, '0.1.5');
    assert.ok(zapierApp.platformVersion);
    assert.deepEqual(Object.keys(zapierApp.triggers), ['newProjectWatchChange']);
    assert.deepEqual(Object.keys(zapierApp.searches), [
      'previewCompanies',
      'searchCompanies',
      'getRecord',
      'matchCompany',
    ]);
    assert.deepEqual(Object.keys(zapierApp.creates), ['findOwner', 'annotateCompany']);

    class ZapierError extends Error {
      constructor(message, code, status) {
        super(message);
        this.name = code || 'AppError';
        this.code = code;
        this.status = status;
      }
    }

    const createZapierRuntime = (authData) => ({
      errors: { Error: ZapierError },
      request: async (rawReq) => {
        let req = { ...rawReq, headers: { ...(rawReq.headers || {}) } };
        const bundle = { authData };
        for (const beforeFn of zapierApp.beforeRequest) {
          req = await beforeFn(req, { errors: { Error: ZapierError } }, bundle);
        }

        const urlObj = new URL(req.url);
        if (req.params && typeof req.params === 'object') {
          for (const [k, v] of Object.entries(req.params)) {
            if (v !== undefined && v !== null) {
              urlObj.searchParams.set(k, String(v));
            }
          }
        }

        const headers = { ...req.headers };
        let bodyStr;
        if (req.body !== undefined) {
          headers['Content-Type'] = 'application/json';
          bodyStr = JSON.stringify(req.body);
        }

        const httpRes = await fetch(urlObj, {
          method: req.method || 'GET',
          headers,
          body: bodyStr,
        });
        const text = await httpRes.text();
        let response = {
          status: httpRes.status,
          data: text ? JSON.parse(text) : {},
        };

        for (const afterFn of zapierApp.afterResponse) {
          response = await afterFn(response, { errors: { Error: ZapierError } }, bundle);
        }
        return response;
      },
    });

    const authData = { apiKey: 'dp_test_zapier', baseUrl };
    const z = createZapierRuntime(authData);

    // 1. Authentication test ($0.00 GET /api/v1/balance)
    const authRes = await zapierApp.authentication.test(z, { authData });
    assert.equal(authRes.available_usd, 4.85);
    const label = zapierApp.authentication.connectionLabel(z, { authData, inputData: authRes });
    assert.equal(label, 'Dealport Workspace ($4.85 available)');

    // 2. Trigger: newProjectWatchChange
    const watchSignals = await zapierApp.triggers.newProjectWatchChange.operation.perform(z, {
      authData,
      inputData: { project_id: PROJECT_UUID, days: 7, limit: 25 },
    });
    assert.equal(watchSignals.length, 1);
    assert.equal(watchSignals[0].id, 'sig_oh_hvac_001');
    assert.equal(watchSignals[0].company_id, SAMPLE_UUID_1);

    // 3. Searches: previewCompanies, searchCompanies, getRecord, matchCompany (hit & miss)
    const previewItems = await zapierApp.searches.previewCompanies.operation.perform(z, {
      authData,
      inputData: { state: 'oh', naics: '238220', min_employees: 15, independent: true },
    });
    assert.equal(previewItems.length, 1);
    assert.equal(previewItems[0].matching_count, 1420);

    const companyItems = await zapierApp.searches.searchCompanies.operation.perform(z, {
      authData,
      inputData: { state: 'OH', naics: '238220', independent: true, limit: 5 },
    });
    assert.equal(companyItems.length, 1);
    assert.equal(companyItems[0].id, SAMPLE_UUID_1);

    const recordItems = await zapierApp.searches.getRecord.operation.perform(z, {
      authData,
      inputData: { record_id: SAMPLE_UUID_1 },
    });
    assert.equal(recordItems.length, 1);
    assert.equal(recordItems[0].id, SAMPLE_UUID_1);
    assert.equal(recordItems[0].cost_usd, 0.01);

    const matchedCompany = await zapierApp.searches.matchCompany.operation.perform(z, {
      authData,
      inputData: { name: 'Buckeye Climate Control', domain: 'https://www.buckeyeclimate.example/about' },
    });
    assert.equal(matchedCompany.length, 1);
    assert.equal(matchedCompany[0].company_id, SAMPLE_UUID_1);

    const unmatchedCompany = await zapierApp.searches.matchCompany.operation.perform(z, {
      authData,
      inputData: { name: 'Unmatched Ghost Corp', domain: 'unmatched.example' },
    });
    assert.deepEqual(unmatchedCompany, []);

    // 4. Creates: findOwner (company_id + LLC unmasking) & annotateCompany
    const companyOwner = await zapierApp.creates.findOwner.operation.perform(z, {
      authData,
      inputData: { company_id: SAMPLE_UUID_1 },
    });
    assert.equal(companyOwner.phone, '+16145550199');
    assert.equal(companyOwner.cost_usd, 0.09);

    const unmaskedOwner = await zapierApp.creates.findOwner.operation.perform(z, {
      authData,
      inputData: { llc_name: 'BROAD STREET INDUSTRIAL HOLDINGS LLC', state: 'OH' },
    });
    assert.equal(unmaskedOwner.found_owner, true);
    assert.equal(unmaskedOwner.person.role, 'Managing Member');

    const annotated = await zapierApp.creates.annotateCompany.operation.perform(z, {
      authData,
      inputData: {
        company_id: SAMPLE_UUID_1,
        score: 93,
        verdict: 'priority',
        rationale: 'Licensed Ohio HVAC operator',
        project_name: 'Ohio HVAC Mandate',
        custom_fields: { service_trucks: 22 },
      },
    });
    assert.equal(annotated.data.updated_count, 1);

    // 5. HTTP 402 insufficient balance surfaces HaltedError via afterResponse
    const depletedZ = createZapierRuntime({ apiKey: 'dp_depleted_test', baseUrl });
    await assert.rejects(
      () =>
        zapierApp.creates.findOwner.operation.perform(depletedZ, {
          authData: { apiKey: 'dp_depleted_test', baseUrl },
          inputData: { company_id: SAMPLE_UUID_1 },
        }),
      (err) => err.status === 402 && err.code === 'HaltedError'
    );
  });

  it('enforces Dealport V4 vocabulary, zero em-dashes, and zero live secrets across every repository file', () => {
    const walkFiles = (dir) => {
      const out = [];
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === '.git' || entry.name === 'node_modules') continue;
        const full = join(dir, entry.name);
        if (entry.isDirectory()) out.push(...walkFiles(full));
        else out.push(full);
      }
      return out;
    };

    // Constructed dynamically so this test file itself contains zero literal forbidden strings.
    const exactForbidden = [['Deal', 'Port'].join(''), '\u2014'];
    const caseSensitiveWordForbidden = [new RegExp(['\\bLi', 'sts\\b'].join(''))];
    const regexForbidden = [
      ['\\bcred', 'its?\\b'].join(''),
      ['\\bwal', 'lets?\\b'].join(''),
      ['\\bwater', 'falls?\\b'].join(''),
      ['\\bwatch', 'lists?\\b'].join(''),
      ['\\bdoss', 'iers?\\b'].join(''),
      ['\\bsc', 'out\\b'].join(''),
      ['\\binstan', 'tly\\b'].join(''),
      ['\\binbox', 'kit\\b'].join(''),
      ['\\bpel', 'ham\\b'].join(''),
      ['\\bfounding\\s+part', 'ner\\b'].join(''),
      ['\\byour\\s+(?:personal\\s+)?ai\\s+ag', 'ent\\b'].join(''),
      ['\\bsales\\s+b', 'ot\\b'].join(''),
      ['\\bguaran', 'tee(?:d|s)?\\b'].join(''),
      ['/settings/', 'api\\b'].join(''),
      ['\\$0\\.', '25'].join(''),
      ['dp_live_[A-Za-z0-9]{12,}', ''].join(''),
      ['ghp_[A-Za-z0-9]{20,}', ''].join(''),
      ['sk-[A-Za-z0-9]{20,}', ''].join(''),
    ].map((pat) => new RegExp(pat, 'i'));

    const allFiles = walkFiles(REPO_ROOT);
    assert.ok(allFiles.length >= 25, 'Expected full repository file tree');

    for (const filePath of allFiles) {
      const rel = relative(REPO_ROOT, filePath).replaceAll('\\', '/');
      if (rel.endsWith('package-lock.json')) continue;
      const content = readFileSync(filePath, 'utf8');

      for (const exact of exactForbidden) {
        assert.equal(
          content.includes(exact),
          false,
          `Forbidden sequence "${exact === '\u2014' ? 'em-dash' : exact}" found in ${rel}`
        );
      }

      for (const csRegex of caseSensitiveWordForbidden) {
        assert.equal(csRegex.test(content), false, `Forbidden retired word (${csRegex}) in ${rel}`);
      }

      for (const regex of regexForbidden) {
        assert.equal(regex.test(content), false, `Forbidden retired V4 term or secret (${regex}) in ${rel}`);
      }
    }
  });
});
