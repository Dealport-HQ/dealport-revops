'use strict';

const { resolveBaseUrl } = require('../authentication');

const perform = async (z, bundle) => {
  const recordId = String(bundle.inputData?.record_id || '').trim();
  if (!recordId) {
    throw new Error('record_id is required.');
  }

  const response = await z.request({
    method: 'GET',
    url: `${resolveBaseUrl(bundle)}/api/v1/records/${encodeURIComponent(recordId)}`,
  });

  const envelope = response.data || {};
  const data = envelope.data || {};
  if (!data.id) return [];

  return [
    {
      ...data,
      cost_usd: envelope.cost_usd ?? 0,
      remaining_balance_usd: envelope.remaining_balance_usd ?? 0,
      record_url: envelope.record_url || null,
    },
  ];
};

module.exports = {
  key: 'getRecord',
  noun: 'Record',
  display: {
    label: 'Get Cited Record ($0.01)',
    description:
      'Opens a cited Dealport company Record (UUID) or NYC building Record (10-digit BBL) with primary public-filing citations ($0.01; $0.00 repeat within 30 days).',
  },
  operation: {
    inputFields: [
      {
        key: 'record_id',
        label: 'Dealport Company UUID or 10-Digit NYC BBL',
        type: 'string',
        required: true,
      },
    ],
    perform,
    sample: {
      id: '11111111-2222-3333-4444-555555555555',
      kind: 'company',
      name: 'Buckeye Climate Control LLC',
      summary: 'Commercial HVAC installation and preventative maintenance contractor in Central Ohio.',
      website: 'https://buckeyeclimate.example',
      phone: '+16145550100',
      cost_usd: 0.01,
      remaining_balance_usd: 4.84,
      record_url: 'https://app.dealport.com/companies/11111111-2222-3333-4444-555555555555',
    },
    outputFields: [
      { key: 'id', label: 'Record ID' },
      { key: 'kind', label: 'Record Kind' },
      { key: 'name', label: 'Name' },
      { key: 'summary', label: 'Summary' },
      { key: 'website', label: 'Website' },
      { key: 'phone', label: 'Phone' },
      { key: 'cost_usd', label: 'Cost (USD)', type: 'number' },
      { key: 'record_url', label: 'Dealport Record URL' },
    ],
  },
};
