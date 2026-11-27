'use strict';

const { resolveBaseUrl } = require('../authentication');

const perform = async (z, bundle) => {
  const input = bundle.inputData || {};
  const companyId = input.company_id ? String(input.company_id).trim() : '';
  const llcName = input.llc_name ? String(input.llc_name).trim() : '';
  const propertyAddress = input.property_address ? String(input.property_address).trim() : '';

  if (!companyId && !llcName && !propertyAddress) {
    throw new Error('Provide company_id, llc_name, or property_address.');
  }

  if (companyId && !llcName && !propertyAddress) {
    const body = {
      company_id: companyId,
      ...(input.person ? { person: String(input.person).trim() } : {}),
    };
    const response = await z.request({
      method: 'POST',
      url: `${resolveBaseUrl(bundle)}/api/v1/owners`,
      body,
    });
    return response.data;
  }

  const resolveBody = {
    ...(llcName ? { llc_name: llcName } : {}),
    ...(propertyAddress ? { property_address: propertyAddress } : {}),
    ...(companyId ? { company_id: companyId } : {}),
    ...(input.state ? { state: String(input.state).trim().toUpperCase() } : {}),
    ...(input.city ? { city: String(input.city).trim() } : {}),
    ...(input.mailing_address ? { mailing_address: String(input.mailing_address).trim() } : {}),
    ...(input.care_of ? { care_of: String(input.care_of).trim() } : {}),
    ...(input.person ? { person: String(input.person).trim() } : {}),
  };

  const response = await z.request({
    method: 'POST',
    url: `${resolveBaseUrl(bundle)}/api/v1/owners/resolve`,
    body: resolveBody,
  });
  return response.data;
};

module.exports = {
  key: 'findOwner',
  noun: 'Verified Owner',
  display: {
    label: 'Find Verified Human Owner ($0.09 Hit / $0.00 Miss)',
    description:
      'Resolves the verified human principal behind a Dealport company UUID or unmasks a US LLC / property address, returning direct phones and emails ($0.09 strictly on verified hit; $0.00 on miss or 30-day repeat).',
  },
  operation: {
    inputFields: [
      {
        key: 'company_id',
        label: 'Dealport Company UUID',
        type: 'string',
        required: false,
        helpText: 'Provide company_id for a matched company, or supply llc_name / property_address to unmask an LLC.',
      },
      { key: 'person', label: 'Specific Principal Name', type: 'string', required: false },
      { key: 'llc_name', label: 'US LLC or Holding Entity Name', type: 'string', required: false },
      { key: 'property_address', label: 'US Property Street Address', type: 'string', required: false },
      { key: 'city', label: 'City', type: 'string', required: false },
      { key: 'state', label: 'US State (2-Letter)', type: 'string', required: false },
      { key: 'mailing_address', label: 'Tax Mailing Address', type: 'string', required: false },
      { key: 'care_of', label: 'Deed Care-Of Name', type: 'string', required: false },
    ],
    perform,
    sample: {
      company: {
        id: '11111111-2222-3333-4444-555555555555',
        name: 'Buckeye Climate Control LLC',
      },
      person: {
        name: 'Martin Kowalski',
        role: 'President',
        linkedin_url: 'https://www.linkedin.com/in/martin-kowalski-example',
      },
      phone: '+16145550199',
      email: 'mkowalski@buckeyeclimate.example',
      cost_usd: 0.09,
      remaining_balance_usd: 4.75,
      record_url: 'https://app.dealport.com/companies/11111111-2222-3333-4444-555555555555',
    },
    outputFields: [
      { key: 'person__name', label: 'Principal Name' },
      { key: 'person__role', label: 'Principal Role' },
      { key: 'person__linkedin_url', label: 'LinkedIn URL' },
      { key: 'phone', label: 'Verified Phone' },
      { key: 'email', label: 'Verified Email' },
      { key: 'cost_usd', label: 'Cost (USD)', type: 'number' },
      { key: 'remaining_balance_usd', label: 'Remaining Balance (USD)', type: 'number' },
      { key: 'record_url', label: 'Dealport Record URL' },
    ],
  },
};
