'use strict';

const { resolveBaseUrl } = require('../authentication');

const perform = async (z, bundle) => {
  const input = bundle.inputData || {};
  const companyId = String(input.company_id || '').trim();
  if (!companyId) {
    throw new Error('company_id is required.');
  }

  let customFields;
  if (input.custom_fields && typeof input.custom_fields === 'object') {
    customFields = input.custom_fields;
  } else if (typeof input.custom_fields_json === 'string' && input.custom_fields_json.trim()) {
    customFields = JSON.parse(input.custom_fields_json);
  }

  const body = {
    company_id: companyId,
    ...(input.score !== undefined && input.score !== null && input.score !== ''
      ? { score: Number(input.score) }
      : {}),
    ...(input.verdict ? { verdict: String(input.verdict).trim() } : {}),
    ...(input.rationale ? { rationale: String(input.rationale).trim() } : {}),
    ...(input.project_name ? { project_name: String(input.project_name).trim() } : {}),
    ...(input.project_id ? { project_id: String(input.project_id).trim() } : {}),
    ...(input.agent_label ? { agent_label: String(input.agent_label).trim() } : { agent_label: 'zapier' }),
    ...(customFields ? { custom_fields: customFields } : {}),
    watch: input.watch === true || input.watch === 'true',
  };

  const response = await z.request({
    method: 'POST',
    url: `${resolveBaseUrl(bundle)}/api/v1/annotations`,
    body,
  });

  return response.data;
};

module.exports = {
  key: 'annotateCompany',
  noun: 'Project Annotation',
  display: {
    label: 'Save Qualification Score to Project ($0.00)',
    description:
      'Saves a 0-100 rubric score, verdict (`priority`, `qualified`, `watch`, or `pass`), rationale, and custom fields into a Dealport Project for $0.00.',
  },
  operation: {
    inputFields: [
      { key: 'company_id', label: 'Dealport Company UUID', type: 'string', required: true },
      { key: 'score', label: 'Qualification Score (0 to 100)', type: 'integer', required: false },
      {
        key: 'verdict',
        label: 'Qualification Verdict',
        type: 'string',
        choices: ['priority', 'qualified', 'watch', 'pass'],
        required: false,
      },
      { key: 'rationale', label: 'Evidence-Backed Rationale', type: 'text', required: false },
      { key: 'project_name', label: 'Target Project Name', type: 'string', required: false },
      { key: 'project_id', label: 'Target Project UUID', type: 'string', required: false },
      { key: 'custom_fields', label: 'Custom Fields', dict: true, required: false },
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
      data: {
        updated_count: 1,
        board_url: 'https://app.dealport.com/projects',
      },
    },
    outputFields: [
      { key: 'data__updated_count', label: 'Updated Count', type: 'integer' },
      { key: 'data__board_url', label: 'Dealport Project URL' },
    ],
  },
};
