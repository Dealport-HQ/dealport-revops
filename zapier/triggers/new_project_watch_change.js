'use strict';

const { resolveBaseUrl } = require('../authentication');

const perform = async (z, bundle) => {
  const params = {
    days: bundle.inputData?.days ? Number(bundle.inputData.days) : 7,
    limit: bundle.inputData?.limit ? Number(bundle.inputData.limit) : 50,
  };
  if (bundle.inputData?.project_id) {
    params.project_id = String(bundle.inputData.project_id).trim();
  }

  const response = await z.request({
    method: 'GET',
    url: `${resolveBaseUrl(bundle)}/api/v1/watch`,
    params,
  });

  const changes = Array.isArray(response.data?.data?.changes)
    ? response.data.data.changes
    : [];

  return changes.map((item, idx) => ({
    id:
      item.id ||
      item.signal_id ||
      `${item.company_id || 'company'}:${item.kind || 'signal'}:${item.detected_at || idx}`,
    ...item,
  }));
};

module.exports = {
  key: 'newProjectWatchChange',
  noun: 'Project Watch Signal',
  display: {
    label: 'New Project Watch Change ($0.00 Poll)',
    description:
      'Triggers when a watched company in a Dealport Project reports a cited leadership, license, headcount, or filing change ($0.00 to poll).',
  },
  operation: {
    type: 'polling',
    inputFields: [
      {
        key: 'project_id',
        label: 'Project UUID',
        type: 'string',
        required: false,
        helpText: 'Optional Dealport Project UUID to filter signals to a single Project.',
      },
      {
        key: 'days',
        label: 'Lookback Window (Days)',
        type: 'integer',
        required: false,
        default: '7',
        helpText: 'Days to inspect (1 to 90, default 7).',
      },
      {
        key: 'limit',
        label: 'Max Signals',
        type: 'integer',
        required: false,
        default: '50',
      },
    ],
    perform,
    sample: {
      id: 'sig_11111111_leadership_2026_11_25',
      signal_id: 'sig_11111111_leadership_2026_11_25',
      project_id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      project_name: 'Ohio Commercial HVAC',
      company_id: '11111111-2222-3333-4444-555555555555',
      company_name: 'Buckeye Climate Control LLC',
      category: 'change',
      kind: 'license_renewed',
      label: 'State license updated',
      summary: 'Active Ohio HV contractor license renewed through 2027.',
      detected_at: '2026-11-25T14:00:00Z',
      record_url: 'https://app.dealport.com/companies/11111111-2222-3333-4444-555555555555',
      board_url: 'https://app.dealport.com/projects/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
    },
    outputFields: [
      { key: 'id', label: 'Signal ID' },
      { key: 'project_id', label: 'Project UUID' },
      { key: 'project_name', label: 'Project Name' },
      { key: 'company_id', label: 'Company UUID' },
      { key: 'company_name', label: 'Company Name' },
      { key: 'kind', label: 'Signal Kind' },
      { key: 'label', label: 'Signal Label' },
      { key: 'summary', label: 'Summary' },
      { key: 'detected_at', label: 'Detected At', type: 'datetime' },
      { key: 'record_url', label: 'Record URL' },
    ],
  },
};
