'use strict';

const DEFAULT_BASE_URL = 'https://app.dealport.com';

function resolveBaseUrl(bundle) {
  const raw = bundle?.authData?.baseUrl || DEFAULT_BASE_URL;
  return String(raw).trim().replace(/\/+$/, '') || DEFAULT_BASE_URL;
}

const testAuth = async (z, bundle) => {
  const response = await z.request({
    method: 'GET',
    url: `${resolveBaseUrl(bundle)}/api/v1/balance`,
  });
  const data = response.data?.data ?? {};
  return {
    billing: data.billing || 'pay_as_you_go',
    available_usd: data.available_usd ?? 0,
    balance_usd: data.balance_usd ?? 0,
    billing_url: data.billing_url || 'https://app.dealport.com/settings/billing',
  };
};

const addApiKeyHeader = (request, z, bundle) => {
  request.headers = request.headers || {};
  request.headers.Accept = 'application/json';
  request.headers['User-Agent'] = 'dealport-zapier/0.1.5';
  if (bundle?.authData?.apiKey) {
    request.headers.Authorization = `Bearer ${String(bundle.authData.apiKey).trim()}`;
  }
  return request;
};

const handleHttpError = (response, z) => {
  if (response.status >= 400) {
    const payload = response.data && typeof response.data === 'object' ? response.data : {};
    const message =
      payload.message || payload.error || `Dealport API request failed (${response.status})`;
    if (z?.errors?.Error) {
      const code =
        response.status === 401
          ? 'AuthenticationError'
          : response.status === 429
            ? 'ThrottledError'
            : 'HaltedError';
      throw new z.errors.Error(message, code, response.status);
    }
    const err = new Error(message);
    err.status = response.status;
    throw err;
  }
  return response;
};

const authentication = {
  type: 'custom',
  fields: [
    {
      key: 'apiKey',
      label: 'Workspace API Key',
      type: 'password',
      required: true,
      helpText:
        'Create a workspace API key (`dp_live_...`) at https://app.dealport.com/connect?tab=keys. New accounts start with a $5.00 free USD balance.',
    },
    {
      key: 'baseUrl',
      label: 'Base URL',
      type: 'string',
      required: false,
      default: DEFAULT_BASE_URL,
      helpText: 'Leave set to https://app.dealport.com unless targeting a private test endpoint.',
    },
  ],
  test: testAuth,
  connectionLabel: (z, bundle) => {
    const avail = Number(bundle?.inputData?.available_usd ?? 0).toFixed(2);
    return `Dealport Workspace ($${avail} available)`;
  },
};

module.exports = {
  DEFAULT_BASE_URL,
  authentication,
  addApiKeyHeader,
  handleHttpError,
  resolveBaseUrl,
};
