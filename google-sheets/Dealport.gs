/**
 * Dealport V4 Google Sheets Custom Functions & Menu (v0.1.5)
 *
 * Zero-dependency Google Apps Script integration for Dealport:
 * - Stores workspace API key (`dp_live_...`) privately in `PropertiesService.getUserProperties()`,
 *   never exposing secrets inside spreadsheet formulas.
 * - Caches API responses for 6 hours (21,600 seconds) in `CacheService.getScriptCache()` keyed by
 *   SHA-256 digest so sheet recalculations never double-bill.
 * - Supports both single-cell formulas and multi-row spill range / batch array formulas.
 */

var DEALPORT_DEFAULT_BASE_URL = 'https://app.dealport.com';
var DEALPORT_PROP_API_KEY = 'DEALPORT_API_KEY';
var DEALPORT_PROP_BASE_URL = 'DEALPORT_BASE_URL';
var DEALPORT_CACHE_TTL_SECONDS = 21600; // 6 hours (Apps Script maximum TTL)
var DEALPORT_MAX_CACHE_VALUE_BYTES = 95000;
var DEALPORT_MATCH_BATCH_LIMIT = 250;
var DEALPORT_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Adds the Dealport menu when the spreadsheet opens.
 */
function onOpen() {
  var ui = SpreadsheetApp.getUi();
  ui.createMenu('Dealport')
    .addItem('Set API Key', 'setDealportApiKey')
    .addItem('Check Balance ($0.00)', 'showDealportBalance')
    .addSeparator()
    .addItem('Clear 6-Hour Response Cache', 'clearDealportCacheNote')
    .addItem('Remove API Key', 'clearDealportApiKey')
    .addToUi();
}

/**
 * Prompts the current Google Sheets user for their Dealport workspace API key (`dp_live_...`),
 * verifies it against `GET /api/v1/balance` ($0.00), and stores it in `UserProperties`.
 */
function setDealportApiKey() {
  var ui = SpreadsheetApp.getUi();
  var response = ui.prompt(
    'Set Dealport API Key',
    'Paste your Dealport workspace API key (dp_live_...) from https://app.dealport.com/connect?tab=keys.\n' +
      'Your key is stored privately in UserProperties and never appears in sheet formulas.',
    ui.ButtonSet.OK_CANCEL
  );

  if (response.getSelectedButton() !== ui.Button.OK) {
    return;
  }

  var candidate = String(response.getResponseText() || '').trim();
  if (!candidate || candidate.indexOf('dp_') !== 0) {
    ui.alert('Invalid API key. Expected a Dealport workspace key starting with dp_live_.');
    return;
  }

  var baseUrl = getDealportBaseUrl_();
  var verify = dealportHttpRequest_('GET', '/api/v1/balance', null, {
    apiKey: candidate,
    baseUrl: baseUrl,
    bypassCache: true,
  });

  PropertiesService.getUserProperties().setProperty(DEALPORT_PROP_API_KEY, candidate);
  var data = (verify && verify.data) || {};
  ui.alert(
    'Dealport Connected',
    'API key verified ($0.00). Available USD balance: $' + formatUsd_(data.available_usd),
    ui.ButtonSet.OK
  );
}

/**
 * Displays the current workspace USD balance and monthly spend caps via `GET /api/v1/balance` ($0.00).
 */
function showDealportBalance() {
  var ui = SpreadsheetApp.getUi();
  var res = dealportHttpRequest_('GET', '/api/v1/balance', null, { bypassCache: true });
  var data = (res && res.data) || {};
  ui.alert(
    'Dealport Workspace Balance',
    'Available USD: $' +
      formatUsd_(data.available_usd) +
      '\nTotal Balance USD: $' +
      formatUsd_(data.balance_usd) +
      '\nBilling Mode: ' +
      (data.billing || 'pay_as_you_go') +
      '\nMonthly Workspace Cap: ' +
      (data.monthly_spend_cap_usd != null ? '$' + formatUsd_(data.monthly_spend_cap_usd) : 'None'),
    ui.ButtonSet.OK
  );
}

/**
 * Rotates a cache epoch salt in UserProperties so subsequent formula evaluations fetch fresh data.
 */
function clearDealportCacheNote() {
  PropertiesService.getUserProperties().setProperty('DEALPORT_CACHE_SALT', String(new Date().getTime()));
  SpreadsheetApp.getUi().alert('Dealport 6-hour response cache cleared for your user session.');
}

/**
 * Removes the saved Dealport API key from UserProperties.
 */
function clearDealportApiKey() {
  PropertiesService.getUserProperties().deleteProperty(DEALPORT_PROP_API_KEY);
  SpreadsheetApp.getUi().alert('Removed Dealport API key from UserProperties.');
}

/**
 * Programmatic helper for tests and setup scripts to store API key and optional base URL in UserProperties.
 *
 * @param {string} apiKey
 * @param {string=} baseUrl
 */
function configureDealportCredentials_(apiKey, baseUrl) {
  var cleanKey = String(apiKey || '').trim();
  if (!cleanKey) {
    throw new Error('apiKey is required.');
  }
  var props = PropertiesService.getUserProperties();
  props.setProperty(DEALPORT_PROP_API_KEY, cleanKey);
  if (baseUrl) {
    props.setProperty(DEALPORT_PROP_BASE_URL, String(baseUrl).trim().replace(/\/+$/, ''));
  }
}

/**
 * Reads your Dealport workspace plain-USD balance, billing mode, and spend caps ($0.00).
 * Returns: [available_usd, balance_usd, billing, monthly_spend_cap_usd, key_spend_cap_usd].
 *
 * @return {Array<Array<*>>} Workspace USD balance row.
 * @customfunction
 */
function DEALPORT_BALANCE() {
  assertNoSecretInArgs_(arguments);
  var res = dealportHttpRequest_('GET', '/api/v1/balance', null, {});
  var data = (res && res.data) || {};
  return [
    [
      data.available_usd != null ? Number(data.available_usd) : 0,
      data.balance_usd != null ? Number(data.balance_usd) : 0,
      data.billing || 'pay_as_you_go',
      data.monthly_spend_cap_usd != null ? Number(data.monthly_spend_cap_usd) : '',
      data.key_spend_cap_usd != null ? Number(data.key_spend_cap_usd) : '',
    ],
  ];
}

/**
 * Sizes a US private company market for $0.00 before opening any paid Records.
 * Supports single-row inputs or column ranges.
 * Returns: [matching_count, matching_count_more, sample_company_name, sample_company_id, board_url].
 *
 * @param {string|Array<Array<string>>} state Two-letter US state code (e.g. "OH").
 * @param {string|Array<Array<string>>=} naics Optional NAICS code(s), comma-separated (e.g. "238220").
 * @param {number|Array<Array<number>>=} minEmployees Optional minimum employee headcount.
 * @param {boolean|Array<Array<boolean>>=} independent Optional TRUE to restrict to privately held independent businesses.
 * @return {Array<Array<*>>} Market sizing count and top sample company.
 * @customfunction
 */
function DEALPORT_PREVIEW(state, naics, minEmployees, independent) {
  assertNoSecretInArgs_(arguments);
  var rowCount = maxRangeRows_([state, naics, minEmployees, independent]);
  var out = [];

  for (var i = 0; i < rowCount; i++) {
    var st = cleanCell_(cellAt_(state, i)).toUpperCase();
    var nc = cleanCell_(cellAt_(naics, i));
    var minEmpRaw = cellAt_(minEmployees, i);
    var indepRaw = cellAt_(independent, i);

    if (!st && !nc && (minEmpRaw === '' || minEmpRaw === null || minEmpRaw === undefined)) {
      out.push(['', '', '', '', '']);
      continue;
    }

    var body = {};
    if (st) body.state = st;
    if (nc) {
      body.naics = nc
        .split(/[\s,]+/)
        .map(function (s) {
          return s.trim();
        })
        .filter(Boolean);
    }
    if (minEmpRaw !== '' && minEmpRaw !== null && minEmpRaw !== undefined && !isNaN(Number(minEmpRaw))) {
      body.min_employees = Number(minEmpRaw);
    }
    if (toBool_(indepRaw)) {
      body.independent = true;
    }

    var res = dealportHttpRequest_('POST', '/api/v1/companies/preview', body, {});
    var topSample = res && Array.isArray(res.sample) && res.sample.length > 0 ? res.sample[0] : null;
    out.push([
      res && res.matching_count != null ? Number(res.matching_count) : 0,
      Boolean(res && res.matching_count_more),
      topSample ? topSample.name || '' : '',
      topSample ? topSample.id || '' : '',
      (res && res.board_url) || '',
    ]);
  }

  return out;
}

/**
 * Matches company names and domains against 28M+ US private companies for $0.00 (`POST /api/v1/companies/match`).
 * Supports single rows or multi-row array ranges (automatically batched up to 250 rows per request).
 * Returns: [company_id, company_name, domain, match_method, industry, cached_owner_name, record_url].
 *
 * @param {string|Array<Array<string>>} name Company name or range (e.g. A2:A100).
 * @param {string|Array<Array<string>>=} domain Website domain or range (e.g. B2:B100).
 * @param {string|Array<Array<string>>=} city Optional city or range.
 * @param {string|Array<Array<string>>=} state Optional two-letter US state or range.
 * @return {Array<Array<*>>} Matched Dealport company IDs and metadata.
 * @customfunction
 */
function DEALPORT_MATCH(name, domain, city, state) {
  assertNoSecretInArgs_(arguments);
  var rowCount = maxRangeRows_([name, domain, city, state]);
  var resultsByRow = new Array(rowCount);
  var uncached = [];
  var apiKey = getRequiredApiKey_();
  var baseUrl = getDealportBaseUrl_();

  for (var i = 0; i < rowCount; i++) {
    var rowName = cleanCell_(cellAt_(name, i));
    var rowDomain = normalizeDomain_(cleanCell_(cellAt_(domain, i)));
    var rowCity = cleanCell_(cellAt_(city, i));
    var rowState = cleanCell_(cellAt_(state, i)).toUpperCase();

    if (!rowName && !rowDomain) {
      resultsByRow[i] = ['', '', '', '', '', '', ''];
      continue;
    }

    var itemPayload = {
      name: rowName || null,
      domain: rowDomain || null,
      city: rowCity || null,
      state: rowState || null,
    };
    var rowCacheKey = buildCacheKey_(apiKey, baseUrl, 'match_row', itemPayload);
    var cachedRow = readCacheJson_(rowCacheKey);
    if (cachedRow) {
      resultsByRow[i] = formatMatchRow_(cachedRow);
    } else {
      uncached.push({
        rowIndex: i,
        cacheKey: rowCacheKey,
        item: {
          external_id: String(i),
          name: itemPayload.name,
          domain: itemPayload.domain,
          city: itemPayload.city,
          state: itemPayload.state,
        },
      });
    }
  }

  for (var offset = 0; offset < uncached.length; offset += DEALPORT_MATCH_BATCH_LIMIT) {
    var chunk = uncached.slice(offset, offset + DEALPORT_MATCH_BATCH_LIMIT);
    var batchBody = {
      items: chunk.map(function (entry) {
        return entry.item;
      }),
      watch: false,
    };
    var res = dealportHttpRequest_('POST', '/api/v1/companies/match', batchBody, {
      apiKey: apiKey,
      baseUrl: baseUrl,
      bypassCache: true,
    });
    var apiResults = (res && res.data && Array.isArray(res.data.results) ? res.data.results : []);
    var byExternalId = {};
    for (var r = 0; r < apiResults.length; r++) {
      var candidate = apiResults[r];
      var extKey =
        candidate.external_id != null
          ? String(candidate.external_id)
          : candidate.index != null && chunk[candidate.index]
            ? String(chunk[candidate.index].item.external_id)
            : '';
      if (extKey) {
        byExternalId[extKey] = candidate;
      }
    }

    for (var c = 0; c < chunk.length; c++) {
      var entry = chunk[c];
      var matchedObj = byExternalId[String(entry.rowIndex)] || apiResults[c] || { matched: false };
      writeCacheJson_(entry.cacheKey, matchedObj);
      resultsByRow[entry.rowIndex] = formatMatchRow_(matchedObj);
    }
  }

  return resultsByRow;
}

/**
 * Opens a cited Dealport company Record (UUID) or NYC building Record (10-digit BBL) ($0.01; $0.00 repeat within 30d).
 * Supports a single cell or a column range (`A2:A50`).
 * Returns: [name, kind, revenue_usd, revenue_basis, employees, primary_owner, primary_citation_url, record_url].
 *
 * @param {string|Array<Array<string>>} recordId Dealport company UUID or 10-digit NYC BBL.
 * @return {Array<Array<*>>} Cited Record facts and primary source URL.
 * @customfunction
 */
function DEALPORT_RECORD(recordId) {
  assertNoSecretInArgs_(arguments);
  var rowCount = maxRangeRows_([recordId]);
  var out = new Array(rowCount);
  var apiKey = getRequiredApiKey_();
  var baseUrl = getDealportBaseUrl_();
  var uncached = [];

  for (var i = 0; i < rowCount; i++) {
    var id = cleanCell_(cellAt_(recordId, i));
    if (!id) {
      out[i] = ['', '', '', '', '', '', '', ''];
      continue;
    }
    var cacheKey = buildCacheKey_(apiKey, baseUrl, 'record', { id: id });
    var cached = readCacheJson_(cacheKey);
    if (cached) {
      out[i] = formatRecordRow_(cached);
    } else {
      uncached.push({ rowIndex: i, id: id, cacheKey: cacheKey });
    }
  }

  if (uncached.length > 0) {
    var requests = uncached.map(function (u) {
      return buildFetchRequest_(
        baseUrl + '/api/v1/records/' + encodeURIComponent(u.id),
        'GET',
        null,
        apiKey
      );
    });
    var payloads = executeBatchRequests_(requests);
    for (var j = 0; j < uncached.length; j++) {
      var item = uncached[j];
      var payload = payloads[j];
      writeCacheJson_(item.cacheKey, payload);
      out[item.rowIndex] = formatRecordRow_(payload);
    }
  }

  return out;
}

/**
 * Resolves the verified human owner phone and email for a Dealport company UUID, domain, or LLC name ($0.09 hit / $0.00 miss).
 * Supports single cells or multi-row ranges.
 * Returns: [owner_name, role, phone, email, linkedin_url, cost_usd, record_url].
 *
 * @param {string|Array<Array<string>>} companyIdOrDomain Dealport company UUID, website domain, or US LLC name.
 * @param {string|Array<Array<string>>=} personName Optional specific principal full name.
 * @return {Array<Array<*>>} Verified human principal contact details.
 * @customfunction
 */
function DEALPORT_OWNER(companyIdOrDomain, personName) {
  assertNoSecretInArgs_(arguments);
  var rowCount = maxRangeRows_([companyIdOrDomain, personName]);
  var out = new Array(rowCount);
  var apiKey = getRequiredApiKey_();
  var baseUrl = getDealportBaseUrl_();

  for (var i = 0; i < rowCount; i++) {
    var rawTarget = cleanCell_(cellAt_(companyIdOrDomain, i));
    var person = cleanCell_(cellAt_(personName, i));
    if (!rawTarget) {
      out[i] = ['', '', '', '', '', '', ''];
      continue;
    }

    var cacheKey = buildCacheKey_(apiKey, baseUrl, 'owner', {
      target: rawTarget.toLowerCase(),
      person: person || null,
    });
    var cached = readCacheJson_(cacheKey);
    if (cached) {
      out[i] = formatOwnerRow_(cached);
      continue;
    }

    var resolvedCompanyId = null;
    if (DEALPORT_UUID_RE.test(rawTarget)) {
      resolvedCompanyId = rawTarget;
    } else if (rawTarget.indexOf('.') !== -1 && rawTarget.indexOf(' ') === -1) {
      var domainMatch = DEALPORT_MATCH(
        '',
        normalizeDomain_(rawTarget),
        '',
        ''
      );
      if (domainMatch && domainMatch[0] && domainMatch[0][0]) {
        resolvedCompanyId = String(domainMatch[0][0]);
      }
    }

    var ownerPayload;
    if (resolvedCompanyId) {
      var ownerBody = { company_id: resolvedCompanyId };
      if (person) ownerBody.person = person;
      ownerPayload = dealportHttpRequest_('POST', '/api/v1/owners', ownerBody, {
        apiKey: apiKey,
        baseUrl: baseUrl,
        bypassCache: true,
      });
    } else {
      var llcBody = { llc_name: rawTarget };
      if (person) llcBody.person = person;
      ownerPayload = dealportHttpRequest_('POST', '/api/v1/owners/resolve', llcBody, {
        apiKey: apiKey,
        baseUrl: baseUrl,
        bypassCache: true,
      });
    }

    writeCacheJson_(cacheKey, ownerPayload);
    out[i] = formatOwnerRow_(ownerPayload);
  }

  return out;
}

/**
 * Looks up a 50-state US property parcel and deed owner (`POST /api/v1/properties/lookup`, $0.03/parcel; $0.00 miss or 30d repeat).
 * Supports single cells or multi-row ranges.
 * Returns: [parcel_key, owner_name, owner_is_entity, apn, mailing_address, primary_citation_url, cost_usd].
 *
 * @param {string|Array<Array<string>>} address US street address or range.
 * @param {string|Array<Array<string>>=} city Optional city or range.
 * @param {string|Array<Array<string>>=} state Optional two-letter US state code or range.
 * @param {string|Array<Array<string>>=} zip Optional 5-digit ZIP code or range.
 * @return {Array<Array<*>>} Parcel deed owner, APN, mailing address, and citation URL.
 * @customfunction
 */
function DEALPORT_PROPERTY(address, city, state, zip) {
  assertNoSecretInArgs_(arguments);
  var rowCount = maxRangeRows_([address, city, state, zip]);
  var out = new Array(rowCount);
  var apiKey = getRequiredApiKey_();
  var baseUrl = getDealportBaseUrl_();
  var uncached = [];

  for (var i = 0; i < rowCount; i++) {
    var addr = cleanCell_(cellAt_(address, i));
    var ct = cleanCell_(cellAt_(city, i));
    var st = cleanCell_(cellAt_(state, i)).toUpperCase();
    var zp = cleanCell_(cellAt_(zip, i));

    if (!addr) {
      out[i] = ['', '', '', '', '', '', ''];
      continue;
    }

    var body = { address: addr };
    if (ct) body.city = ct;
    if (st) body.state = st;
    if (zp) body.zip = zp;

    var cacheKey = buildCacheKey_(apiKey, baseUrl, 'property', body);
    var cached = readCacheJson_(cacheKey);
    if (cached) {
      out[i] = formatPropertyRow_(cached);
    } else {
      uncached.push({ rowIndex: i, body: body, cacheKey: cacheKey });
    }
  }

  if (uncached.length > 0) {
    var requests = uncached.map(function (u) {
      return buildFetchRequest_(
        baseUrl + '/api/v1/properties/lookup',
        'POST',
        u.body,
        apiKey
      );
    });
    var payloads = executeBatchRequests_(requests);
    for (var j = 0; j < uncached.length; j++) {
      var item = uncached[j];
      var payload = payloads[j];
      writeCacheJson_(item.cacheKey, payload);
      out[item.rowIndex] = formatPropertyRow_(payload);
    }
  }

  return out;
}

// ---------------------------------------------------------------------------
// Internal Transport, Security Guards, SHA-256 Caching, and Row Formatters
// ---------------------------------------------------------------------------

function assertNoSecretInArgs_(argsLike) {
  for (var i = 0; i < argsLike.length; i++) {
    var arg = argsLike[i];
    if (Array.isArray(arg)) {
      assertNoSecretInArgs_(arg);
    } else if (typeof arg === 'string') {
      var trimmed = arg.trim();
      if (trimmed.indexOf('dp_live_') === 0 || trimmed.indexOf('dp_test_') === 0) {
        throw new Error(
          'Security error: Never place a Dealport API key (dp_live_...) inside a sheet formula. Use Dealport -> Set API Key instead.'
        );
      }
    }
  }
}

function getRequiredApiKey_() {
  var props = PropertiesService.getUserProperties();
  var key = props.getProperty(DEALPORT_PROP_API_KEY);
  if (!key || !String(key).trim()) {
    throw new Error(
      'Missing Dealport API key. Open Dealport -> Set API Key in the menu (create a key at https://app.dealport.com/connect?tab=keys).'
    );
  }
  return String(key).trim();
}

function getDealportBaseUrl_() {
  var props = PropertiesService.getUserProperties();
  var custom = props.getProperty(DEALPORT_PROP_BASE_URL);
  if (custom && String(custom).trim()) {
    return String(custom).trim().replace(/\/+$/, '');
  }
  return DEALPORT_DEFAULT_BASE_URL;
}

function sha256Hex_(input) {
  var bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(input),
    Utilities.Charset.UTF_8
  );
  var hex = '';
  for (var i = 0; i < bytes.length; i++) {
    var b = bytes[i];
    if (b < 0) b += 256;
    var s = b.toString(16);
    if (s.length === 1) hex += '0';
    hex += s;
  }
  return hex;
}

function buildCacheKey_(apiKey, baseUrl, namespace, payload) {
  var salt = PropertiesService.getUserProperties().getProperty('DEALPORT_CACHE_SALT') || 'v1';
  var raw = [salt, apiKey, baseUrl, namespace, JSON.stringify(payload || {})].join('|');
  return 'dp4_' + sha256Hex_(raw);
}

function readCacheJson_(cacheKey) {
  try {
    var cache = CacheService.getScriptCache();
    var hit = cache.get(cacheKey);
    if (!hit) return null;
    return JSON.parse(hit);
  } catch (e) {
    return null;
  }
}

function writeCacheJson_(cacheKey, payload) {
  if (!payload || typeof payload !== 'object') return;
  try {
    var serialized = JSON.stringify(payload);
    if (serialized.length <= DEALPORT_MAX_CACHE_VALUE_BYTES) {
      CacheService.getScriptCache().put(cacheKey, serialized, DEALPORT_CACHE_TTL_SECONDS);
    }
  } catch (e) {
    // Ignore transient quota errors in Apps Script CacheService.
  }
}

function buildFetchRequest_(url, method, body, apiKey) {
  var headers = {
    Authorization: 'Bearer ' + apiKey,
    Accept: 'application/json',
    'User-Agent': 'dealport-google-sheets/0.1.5',
  };
  var req = {
    url: url,
    method: method,
    headers: headers,
    muteHttpExceptions: true,
  };
  if (body !== null && body !== undefined) {
    req.contentType = 'application/json';
    req.payload = JSON.stringify(body);
  }
  return req;
}

function parseHttpResponse_(response) {
  var status = Number(response.getResponseCode());
  var rawText = String(response.getContentText() || '');
  var parsed = {};
  if (rawText) {
    try {
      parsed = JSON.parse(rawText);
    } catch (e) {
      parsed = { message: rawText };
    }
  }
  if (status < 200 || status >= 300) {
    var msg = (parsed && parsed.message) || ('Dealport HTTP ' + status);
    throw new Error(msg);
  }
  return parsed;
}

function executeBatchRequests_(requests) {
  if (typeof UrlFetchApp.fetchAll === 'function' && requests.length > 1) {
    var responses = UrlFetchApp.fetchAll(requests);
    return responses.map(parseHttpResponse_);
  }
  return requests.map(function (req) {
    var copy = {
      method: req.method,
      headers: req.headers,
      muteHttpExceptions: true,
    };
    if (req.contentType) copy.contentType = req.contentType;
    if (req.payload !== undefined) copy.payload = req.payload;
    return parseHttpResponse_(UrlFetchApp.fetch(req.url, copy));
  });
}

function dealportHttpRequest_(method, path, body, options) {
  var opts = options || {};
  var apiKey = opts.apiKey || getRequiredApiKey_();
  var baseUrl = opts.baseUrl || getDealportBaseUrl_();
  var cacheKey = buildCacheKey_(apiKey, baseUrl, method + ':' + path, body);

  if (!opts.bypassCache) {
    var cached = readCacheJson_(cacheKey);
    if (cached) return cached;
  }

  var req = buildFetchRequest_(baseUrl + path, method, body, apiKey);
  var payloads = executeBatchRequests_([req]);
  var result = payloads[0];

  if (!opts.bypassCache) {
    writeCacheJson_(cacheKey, result);
  }
  return result;
}

function formatMatchRow_(row) {
  if (!row || !row.matched) {
    return ['', '', '', 'unmatched', '', '', ''];
  }
  var cachedOwner = row.cached_owner && row.cached_owner.name ? row.cached_owner.name : '';
  return [
    row.company_id || '',
    row.company_name || '',
    row.domain || '',
    row.match_method || 'matched',
    row.industry || '',
    cachedOwner,
    row.record_url || '',
  ];
}

function formatRecordRow_(payload) {
  var data = (payload && payload.data) || {};
  var facts = Array.isArray(data.facts) ? data.facts : [];
  var revFact = findFactByKind_(facts, 'revenue');
  var empFact = findFactByKind_(facts, 'employees') || findFactByKind_(facts, 'headcount');
  var people = Array.isArray(data.people) ? data.people : [];
  var primaryPerson = people.length > 0 ? people[0] : null;
  var sources = Array.isArray(data.sources) ? data.sources : [];
  var primarySourceUrl = sources.length > 0 && sources[0].url ? sources[0].url : '';

  return [
    data.name || '',
    data.kind || 'company',
    revFact && revFact.value != null ? Number(revFact.value) : '',
    (revFact && revFact.basis) || '',
    empFact && empFact.value != null ? Number(empFact.value) : '',
    primaryPerson && primaryPerson.name ? primaryPerson.name : '',
    primarySourceUrl,
    (payload && payload.record_url) || '',
  ];
}

function formatOwnerRow_(payload) {
  var person = (payload && payload.person) || {};
  return [
    person.name || '',
    person.role || '',
    (payload && payload.phone) || '',
    (payload && payload.email) || '',
    person.linkedin_url || (payload && payload.profile && payload.profile.linkedin_url) || '',
    payload && payload.cost_usd != null ? Number(payload.cost_usd) : 0,
    (payload && payload.record_url) || '',
  ];
}

function formatPropertyRow_(payload) {
  if (!payload || payload.found === false) {
    return ['', '', false, '', '', '', 0];
  }
  var sources = Array.isArray(payload.sources) ? payload.sources : [];
  var primaryUrl = sources.length > 0 && sources[0].url ? sources[0].url : '';
  return [
    payload.parcel_key || '',
    payload.owner_name || '',
    Boolean(payload.owner_is_entity),
    payload.apn || '',
    payload.mailing_address || '',
    primaryUrl,
    payload.cost_usd != null ? Number(payload.cost_usd) : 0,
  ];
}

function findFactByKind_(facts, kind) {
  for (var i = 0; i < facts.length; i++) {
    if (facts[i] && facts[i].kind === kind) return facts[i];
  }
  return null;
}

function maxRangeRows_(inputs) {
  var maxRows = 1;
  for (var i = 0; i < inputs.length; i++) {
    var val = inputs[i];
    if (Array.isArray(val) && val.length > maxRows) {
      maxRows = val.length;
    }
  }
  return maxRows;
}

function cellAt_(input, rowIndex) {
  if (!Array.isArray(input)) {
    return input;
  }
  if (input.length === 0) return '';
  var row = rowIndex < input.length ? input[rowIndex] : (input.length === 1 ? input[0] : '');
  if (Array.isArray(row)) {
    return row.length > 0 ? row[0] : '';
  }
  return row;
}

function cleanCell_(value) {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function normalizeDomain_(raw) {
  if (!raw) return '';
  return String(raw)
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0];
}

function toBool_(value) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    var lower = value.trim().toLowerCase();
    return lower === 'true' || lower === '1' || lower === 'yes';
  }
  return false;
}

function formatUsd_(amount) {
  var num = Number(amount);
  if (isNaN(num)) return '0.00';
  return num.toFixed(2);
}
