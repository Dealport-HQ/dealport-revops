'use strict';

let platformVersion = '15.12.0';
try {
  platformVersion = require('zapier-platform-core').version;
} catch {
  // Allows offline unit test execution without requiring zapier-platform-core installation.
}

const { authentication, addApiKeyHeader, handleHttpError } = require('./authentication');
const newProjectWatchChange = require('./triggers/new_project_watch_change');
const previewCompanies = require('./searches/preview_companies');
const searchCompanies = require('./searches/search_companies');
const getRecord = require('./searches/get_record');
const matchCompany = require('./searches/match_company');
const findOwner = require('./creates/find_owner');
const annotateCompany = require('./creates/annotate_company');

module.exports = {
  version: require('./package.json').version,
  platformVersion,
  authentication,
  beforeRequest: [addApiKeyHeader],
  afterResponse: [handleHttpError],
  triggers: {
    [newProjectWatchChange.key]: newProjectWatchChange,
  },
  searches: {
    [previewCompanies.key]: previewCompanies,
    [searchCompanies.key]: searchCompanies,
    [getRecord.key]: getRecord,
    [matchCompany.key]: matchCompany,
  },
  creates: {
    [findOwner.key]: findOwner,
    [annotateCompany.key]: annotateCompany,
  },
};
