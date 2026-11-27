'use strict';

const { resolveBaseUrl } = require('../authentication');

const perform = async (z, bundle) => {
  const input = bundle.inputData || {};
  const params = {};
  if (input.q) params.q = String(input.q).trim();
  if (input.state) params.state = String(input.state).trim().toUpperCase();
  if (input.domain) params.domain = String(input.domain).trim();
  if (input.naics) {
    params.naics = String(input.naics)
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .join(',');
  }
  if (input.min_employees !== undefined && input.min_employees !== null && input.min_employees !== '') {
    params.min_employees = String(input.min_employees);
  }
  if (input.max_employees !== undefined && input.max_employees !== null && input.max_employees !== '') {
    params.max_employees = String(input.max_employees);
  }
  if (input.min_revenue !== undefined && input.min_revenue !== null && input.min_revenue !== '') {
    params.min_revenue = String(input.min_revenue);
  }
  if (input.max_revenue !== undefined && input.max_revenue !== null && input.max_revenue !== '') {
    params.max_revenue = String(input.max_revenue);
  }
  if (input.independent === true || input.independent === 'true') params.independent = '1';
  if (input.licensed === true || input.licensed === 'true') params.licensed = '1';
  if (input.owner_contact === true || input.owner_contact === 'true') params.owner_contact = '1';
  params.limit = input.limit ? String(input.limit) : '10';
  if (input.cursor) params.cursor = String(input.cursor).trim();

  const response = await z.request({
    method: 'GET',
    url: `${resolveBaseUrl(bundle)}/api/v1/companies`,
    params,
  });

  return Array.isArray(response.data?.data) ? response.data.data : [];
};

module.exports = {
  key: 'searchCompanies',
  noun: 'Company',
  display: {
    label: 'Search Companies ($0.01/Record)',
    description:
      'Searches 28M+ US private companies across state, NAICS, headcount, revenue, and independence ($0.01/Record; $0.00 repeat within 30 days).',
  },
  operation: {
    inputFields: [
      { key: 'state', label: 'US State (2-Letter)', type: 'string', required: false },
      { key: 'naics', label: 'NAICS Codes (Comma-Separated)', type: 'string', required: false },
      { key: 'q', label: 'Company Name Prefix', type: 'string', required: false },
      { key: 'domain', label: 'Website Domain', type: 'string', required: false },
      { key: 'min_employees', label: 'Minimum Employees', type: 'integer', required: false },
      { key: 'max_employees', label: 'Maximum Employees', type: 'integer', required: false },
      { key: 'min_revenue', label: 'Minimum Annual Revenue (USD)', type: 'number', required: false },
      { key: 'max_revenue', label: 'Maximum Annual Revenue (USD)', type: 'number', required: false },
      { key: 'independent', label: 'Independent Only', type: 'boolean', required: false, default: 'true' },
      { key: 'licensed', label: 'Active State Health License', type: 'boolean', required: false },
      { key: 'owner_contact', label: 'Owner Contact on File', type: 'boolean', required: false },
      { key: 'limit', label: 'Page Size (1 to 50)', type: 'integer', required: false, default: '10' },
      { key: 'cursor', label: 'Pagination Cursor', type: 'string', required: false },
    ],
    perform,
    sample: {
      id: '11111111-2222-3333-4444-555555555555',
      name: 'Buckeye Climate Control LLC',
      city: 'Columbus',
      state: 'OH',
      zip: '43215',
      naics: ['238220'],
      industry: ['hvac_contractor'],
      phone: '+16145550100',
      website: 'buckeyeclimate.example',
      sources: 4,
    },
    outputFields: [
      { key: 'id', label: 'Dealport Company UUID' },
      { key: 'name', label: 'Company Name' },
      { key: 'city', label: 'City' },
      { key: 'state', label: 'State' },
      { key: 'website', label: 'Website' },
      { key: 'phone', label: 'Phone' },
    ],
  },
};
