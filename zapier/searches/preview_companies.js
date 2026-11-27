'use strict';

const { resolveBaseUrl } = require('../authentication');

const perform = async (z, bundle) => {
  const input = bundle.inputData || {};
  const body = {};
  if (input.q) body.q = String(input.q).trim();
  if (input.state) body.state = String(input.state).trim().toUpperCase();
  if (input.naics) {
    body.naics = String(input.naics)
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  if (input.min_employees !== undefined && input.min_employees !== null && input.min_employees !== '') {
    body.min_employees = Number(input.min_employees);
  }
  if (input.max_employees !== undefined && input.max_employees !== null && input.max_employees !== '') {
    body.max_employees = Number(input.max_employees);
  }
  if (input.min_revenue !== undefined && input.min_revenue !== null && input.min_revenue !== '') {
    body.min_revenue = Number(input.min_revenue);
  }
  if (input.max_revenue !== undefined && input.max_revenue !== null && input.max_revenue !== '') {
    body.max_revenue = Number(input.max_revenue);
  }
  if (input.independent === true || input.independent === 'true') body.independent = true;
  if (input.licensed === true || input.licensed === 'true') body.licensed = true;
  if (input.owner_contact === true || input.owner_contact === 'true') body.owner_contact = true;

  const response = await z.request({
    method: 'POST',
    url: `${resolveBaseUrl(bundle)}/api/v1/companies/preview`,
    body,
  });

  return [response.data];
};

module.exports = {
  key: 'previewCompanies',
  noun: 'Market Preview',
  display: {
    label: 'Preview Company Market ($0.00)',
    description:
      'Sizes a US private company buy-box for $0.00 and returns matching_count plus up to 5 sample companies before opening paid Records.',
  },
  operation: {
    inputFields: [
      { key: 'state', label: 'US State (2-Letter)', type: 'string', required: false },
      { key: 'naics', label: 'NAICS Codes (Comma-Separated)', type: 'string', required: false },
      { key: 'q', label: 'Company Name Prefix', type: 'string', required: false },
      { key: 'min_employees', label: 'Minimum Employees', type: 'integer', required: false },
      { key: 'max_employees', label: 'Maximum Employees', type: 'integer', required: false },
      { key: 'min_revenue', label: 'Minimum Annual Revenue (USD)', type: 'number', required: false },
      { key: 'max_revenue', label: 'Maximum Annual Revenue (USD)', type: 'number', required: false },
      { key: 'independent', label: 'Independent Privately Held Only', type: 'boolean', required: false, default: 'true' },
      { key: 'licensed', label: 'Active State Health License Required', type: 'boolean', required: false },
      { key: 'owner_contact', label: 'Owner Phone or Email on File', type: 'boolean', required: false },
    ],
    perform,
    sample: {
      matching_count: 1420,
      matching_count_more: false,
      sample: [
        {
          id: '11111111-2222-3333-4444-555555555555',
          name: 'Buckeye Climate Control LLC',
          city: 'Columbus',
          state: 'OH',
          independent: true,
        },
      ],
      cost_usd: 0,
      remaining_balance_usd: 4.85,
      board_url: 'https://app.dealport.com/find?state=OH',
    },
    outputFields: [
      { key: 'matching_count', label: 'Matching Companies', type: 'integer' },
      { key: 'matching_count_more', label: 'More Than Count Ceiling', type: 'boolean' },
      { key: 'cost_usd', label: 'Cost (USD)', type: 'number' },
      { key: 'remaining_balance_usd', label: 'Remaining Balance (USD)', type: 'number' },
      { key: 'board_url', label: 'Dealport Search URL' },
    ],
  },
};
