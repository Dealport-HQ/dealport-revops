'use strict';

const { resolveBaseUrl } = require('../authentication');

const perform = async (z, bundle) => {
  const input = bundle.inputData || {};
  const name = input.name ? String(input.name).trim() : null;
  const domain = input.domain
    ? String(input.domain)
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, '')
        .replace(/^www\./, '')
        .split('/')[0]
    : null;

  if (!name && !domain) {
    throw new Error('Provide at least a company name or website domain to match.');
  }

  const item = {
    ...(input.external_id ? { external_id: String(input.external_id).trim() } : {}),
    ...(name ? { name } : {}),
    ...(domain ? { domain } : {}),
    ...(input.city ? { city: String(input.city).trim() } : {}),
    ...(input.state ? { state: String(input.state).trim().toUpperCase() } : {}),
  };

  const body = {
    items: [item],
    watch: input.watch === true || input.watch === 'true',
    ...(input.project_name ? { project_name: String(input.project_name).trim() } : {}),
    ...(input.project_id ? { project_id: String(input.project_id).trim() } : {}),
  };

  const response = await z.request({
    method: 'POST',
    url: `${resolveBaseUrl(bundle)}/api/v1/companies/match`,
    body,
  });

  const first = response.data?.data?.results?.[0];
  if (!first || !first.matched) {
    return [];
  }

  return [
    {
      id: first.company_id,
      ...first,
      cost_usd: response.data?.cost_usd ?? 0,
      remaining_balance_usd: response.data?.remaining_balance_usd ?? 0,
    },
  ];
};

module.exports = {
  key: 'matchCompany',
  noun: 'Matched Company',
  display: {
    label: 'Match Company by Domain or Name ($0.00)',
    description:
      'Matches an external CRM or inbound lead by website domain and fuzzy entity name against 28M+ US private companies for $0.00.',
  },
  operation: {
    inputFields: [
      { key: 'name', label: 'Company Name', type: 'string', required: false },
      { key: 'domain', label: 'Website Domain', type: 'string', required: false },
      { key: 'city', label: 'City', type: 'string', required: false },
      { key: 'state', label: 'US State (2-Letter)', type: 'string', required: false },
      { key: 'external_id', label: 'External / CRM ID', type: 'string', required: false },
      { key: 'project_name', label: 'Target Project Name', type: 'string', required: false },
      { key: 'project_id', label: 'Target Project UUID', type: 'string', required: false },
      {
        key: 'watch',
        label: 'Enable Weekly Project Monitoring ($0.05/mo)',
        type: 'boolean',
        required: false,
        default: 'false',
      },
    ],
    perform,
    sample: {
      id: '11111111-2222-3333-4444-555555555555',
      company_id: '11111111-2222-3333-4444-555555555555',
      company_name: 'Buckeye Climate Control LLC',
      domain: 'buckeyeclimate.example',
      matched: true,
      match_method: 'domain_exact',
      city: 'Columbus',
      state: 'OH',
      industry: 'HVAC contractor',
      cost_usd: 0,
      record_url: 'https://app.dealport.com/companies/11111111-2222-3333-4444-555555555555',
    },
    outputFields: [
      { key: 'company_id', label: 'Dealport Company UUID' },
      { key: 'company_name', label: 'Company Name' },
      { key: 'domain', label: 'Matched Domain' },
      { key: 'match_method', label: 'Match Method' },
      { key: 'industry', label: 'Industry' },
      { key: 'record_url', label: 'Dealport Record URL' },
      { key: 'cost_usd', label: 'Cost (USD)', type: 'number' },
    ],
  },
};
