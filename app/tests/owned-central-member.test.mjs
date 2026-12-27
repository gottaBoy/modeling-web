import assert from 'node:assert/strict';
import test from 'node:test';
import {
  centralMemberBrowserMatrix, centralMemberEntry, centralMemberRequestAllowed,
  expectedCentralPreAuth401, runOwnedCentralMemberBrowser, summarizeCentralMemberCase,
  verifyCentralMemberDom, verifyCentralMemberRows, verifyCentralMemberLane, verifyCentralMenuTarget,
  currentSharedCentralEntry, summarizeCurrentSharedCentral, runCurrentSharedCentralBrowser,
} from './owned-central-member.browser.mjs';

const runId = '123456789abc';
const origin = 'http://127.0.0.1:32459';
const centerId = `nf_${runId}_center_a`;
const actor = { loginname: 'owned_a_editor', role: 'editor', centerId };
const root = { schemeId: `nf_${runId}_scheme_a` };
const records = [{ psdevslnid: root.schemeId, psdevslnname: 'Owned scheme', psdevcenterid: centerId }];
const rows = () => [{ id: root.schemeId, name: 'Owned scheme' }];
const state = () => ({
  tree: { ready: true, loaded: true, id: 'tree', domId: 'tree',
    appId: 'ibizmodeling__central', centerId, allNodeCount: 1, nodeMatches: 1, selected: true },
  grid: { ready: true, loaded: true, id: 'grid', domId: 'grid', appId: 'ibizmodeling__central',
    centerId, loading: false, items: [{ ...rows()[0], centerId }], selected: [root.schemeId],
    rows: [{ cells: ['Owned scheme'] }], emptyVisible: false },
});
const preAuth401 = () => ({
  origin, path: '/api/ibizmodeling__central/appdata', method: 'GET', status: 401,
  authorizationPresent: false, phaseAtRequest: 'pre-auth', phaseAtResponse: 'pre-auth',
  requestSequence: 1, responseSequence: 2,
});
const validCase = () => ({
  stages: Object.fromEntries(['login', 'appdata', 'metadata', 'navigation', 'selection', 'reload',
    'physicalSnapshot'].map(key => [key, { status: 'PASS',
    ...(key === 'login' ? { evidence: { tokenIssued: true, tokenPersisted: true } } : {}),
    ...(key === 'appdata' ? { naturallyAuthenticatedAppdata: true, applicationContextVerified: true } : {}),
    ...(key === 'physicalSnapshot' ? { beforeSha256: 'a'.repeat(64), afterSha256: 'a'.repeat(64) } : {}),
  }])),
  authenticationLifecycle: { loginSubmittedSequence: 10 },
  errors: [], failedRequests: [], blocked: [], responses: [],
  memberResponses: [{ status: 200, records: rows() }],
  teardown: { networkQuietVerified: true, contextClosed: true,
    evidenceDrainVerified: true, inflightRequestsAfterClose: 0 },
});

test('Central matrix covers every ordinary actor, both languages and stable viewports without promoting rows', () => {
  const manifest = { users: ['a', 'b'].flatMap(side => ['editor', 'viewer', 'no-access'].map(role => ({
    loginname: `owned_${side}_${role}`, role, centerId: `nf_${runId}_center_${side}`,
  }))) };
  const before = structuredClone(manifest);
  const matrix = centralMemberBrowserMatrix(manifest);
  assert.equal(matrix.length, 24);
  assert.equal(new Set(matrix.map(row => [row.actor, row.locale, row.viewport].join('|'))).size, 24);
  assert.ok(matrix.every(row => row.status === 'NOT-EXECUTED-NOT-ACCEPTED'));
  assert.equal(matrix.filter(row => !row.expectedNonempty).length, 8);
  assert.deepEqual(manifest, before);
});

test('Central entry is an ordinary exact own-center deep link, never a caller identity or shared URL', () => {
  const entry = new URL(centralMemberEntry(`${origin}/central/`, centerId));
  assert.equal(entry.origin, origin);
  assert.ok(entry.hash.includes(`/psdevcenterid=${centerId}/psdevcentercentraltreeexpview/`));
  assert.ok(entry.hash.includes('/psdevslngridview/'));
  for (const [url, center] of [
    ['http://127.0.0.1:32459/modeldesign/', centerId],
    ['http://user:password@127.0.0.1:32459/central/', centerId],
    [`${origin}/central/?srfuserid=other`, centerId],
    [`${origin}/central/#/unknown`, centerId],
    [`${origin}/central/`, '../other'],
    ['http://example.com/central/', centerId],
  ]) assert.throws(() => centralMemberEntry(url, center));
});

test('read-only Central route policy allows the exact member POST and rejects writes, aliases and foreign center reads', () => {
  const policy = { centerId };
  for (const [method, path] of [
    ['POST', '/api/ibizmodeling__central/psdevslns/fetchcurdcslnuser'],
    ['POST', '/api/ibizmodeling__central/v7/login'],
    ['GET', `/api/ibizmodeling__central/psdevcenters/${centerId}`],
    ['GET', '/api/ibizmodeling__central/remotemodel/PSSYSAPPS/Central/PSSYSAPP.json'],
    ['GET', '/central/assets/application.js'],
  ]) assert.equal(centralMemberRequestAllowed({ method, path }, policy), true);
  for (const [method, path] of [
    ['GET', '/api/ibizmodeling__central/psdevslns/fetchcurdcslnuser'],
    ['POST', '/api/ibizmodeling__central/psdevslns/fetchdefault'],
    ['POST', '/api/ibizmodeling__central/psdevslns'],
    ['PUT', `/api/ibizmodeling__central/psdevslns/${root.schemeId}`],
    ['DELETE', `/api/ibizmodeling__central/psdevslns/${root.schemeId}`],
    ['GET', `/api/ibizmodeling__central/psdevcenters/nf_${runId}_center_b`],
    ['GET', '/api/ibizmodeling__modeldesign/appdata'],
    ['GET', '/central-other/app.js'],
  ]) assert.equal(centralMemberRequestAllowed({ method, path }, policy), false, `${method} ${path}`);
  assert.equal(centralMemberRequestAllowed({ method: 'GET', path: '/' }, {}), false);
});

test('nonempty member rows require exact source-owned center and scheme identities', () => {
  assert.deepEqual(verifyCentralMemberRows(records, actor, root), rows());
  for (const value of [[], {}, [{ ...records[0], psdevcenterid: 'foreign' }],
    [{ ...records[0], psdevslnid: 'foreign' }], [records[0], records[0]],
    [{ ...records[0], psdevslnname: '' }]]) {
    assert.throws(() => verifyCentralMemberRows(value, actor, root));
  }
  assert.deepEqual(verifyCentralMemberRows([], { ...actor, role: 'no-access' }, root), []);
  assert.throws(() => verifyCentralMemberRows(records, { ...actor, role: 'no-access' }, root));
});

test('existing non-R05 lane rejects every real serialized R05 declaration, including null or deleted nested copies', () => {
  const fixture = () => ({
    deployment: {}, input: { ownedBackend: {} }, backendReport: { modelInput: {} }, memberBinding: {},
  });
  assert.equal(verifyCentralMemberLane(fixture()), true);
  for (const value of [null, {}, { contract: 'actual-r05-binding' }]) {
    for (const target of ['deployment', 'frontend', 'backend', 'member']) {
      const data = fixture();
      if (target === 'deployment') data.deployment.r05OwnedModelBinding = value;
      if (target === 'frontend') data.input.ownedBackend.r05OwnedModelBinding = value;
      if (target === 'backend') data.backendReport.modelInput.r05OwnedModelBinding = value;
      if (target === 'member') data.memberBinding.r05OwnedModel = value;
      assert.throws(() => verifyCentralMemberLane(data), /R05/);
    }
  }
});

test('navigation selector comes from a unique permitted native menu target and is independent of its translated caption', () => {
  const target = () => ({ matchingIndexCount: 1, matches: [{
    id: 'native-menu', appId: 'ibizmodeling__central', appFuncId: 'native-function',
    viewId: 'central.psdevcentercentraltreeexpview', visible: true, permitted: true,
    dom: [{ caption: '任意本地化标题', selector: '#actual-native-index > button:nth-child(1)', disabled: false }],
  }] });
  assert.equal(verifyCentralMenuTarget(target()), '#actual-native-index > button:nth-child(1)');
  for (const mutate of [
    value => { value.matchingIndexCount = 2; },
    value => { value.matches.push(structuredClone(value.matches[0])); },
    value => { value.matches[0].viewId = 'central.another-view'; },
    value => { value.matches[0].appId = 'ibizmodeling__modeldesign'; },
    value => { value.matches[0].permitted = false; },
    value => { value.matches[0].visible = false; },
    value => { value.matches[0].dom[0].disabled = true; },
    value => { value.matches[0].dom = []; },
    value => { value.matches[0].dom.push(structuredClone(value.matches[0].dom[0])); },
  ]) {
    const value = target();
    mutate(value);
    assert.throws(() => verifyCentralMenuTarget(value));
  }
});

test('actual grid rows, public controller items, all-schemes selection and row selection must agree', () => {
  const proof = state();
  assert.equal(verifyCentralMemberDom(proof, rows(), actor, { selected: true }), true);
  const before = structuredClone(proof);
  const mutations = [
    value => { value.tree.selected = false; },
    value => { value.tree.centerId = 'foreign'; },
    value => { value.tree.nodeMatches = 2; },
    value => { value.grid.ready = false; },
    value => { value.grid.id = 'another-controller'; },
    value => { value.grid.appId = 'ibizmodeling__modeldesign'; },
    value => { value.grid.items[0].id = 'foreign'; },
    value => { value.grid.rows[0].cells = ['unrelated']; },
    value => { value.grid.rows = []; },
    value => { value.grid.emptyVisible = true; },
    value => { value.grid.loading = true; },
    value => { value.grid.selected = []; },
  ];
  for (const mutate of mutations) {
    const value = state();
    mutate(value);
    assert.throws(() => verifyCentralMemberDom(value, rows(), actor, { selected: true }));
  }
  assert.deepEqual(proof, before);
});

test('no-access requires a loaded actual empty grid, never only a successful empty HTTP response', () => {
  const proof = state();
  Object.assign(proof.grid, { rows: [], items: [], selected: [], emptyVisible: true });
  assert.equal(verifyCentralMemberDom(proof, [], { ...actor, role: 'no-access' }), true);
  proof.grid.emptyVisible = false;
  assert.throws(() => verifyCentralMemberDom(proof, [], { ...actor, role: 'no-access' }));
});

test('only exact unauthenticated bootstrap 401 completed before login submission is expected', () => {
  const lifecycle = { loginSubmittedSequence: 10 };
  assert.equal(expectedCentralPreAuth401(preAuth401(), lifecycle, origin), true);
  for (const mutate of [
    value => { value.authorizationPresent = true; },
    value => { value.path = '/api/ibizmodeling__central/psdevslns/fetchcurdcslnuser'; },
    value => { value.phaseAtResponse = 'authenticated'; },
    value => { value.responseSequence = 11; },
    value => { value.requestSequence = 2; },
    value => { value.method = 'POST'; },
    value => { value.origin = 'http://127.0.0.1:30250'; },
    value => { value.status = 500; },
  ]) {
    const response = preAuth401();
    mutate(response);
    assert.equal(expectedCentralPreAuth401(response, lifecycle, origin), false);
  }
});

test('successful bounded UI evidence never promotes full native, cross-center or admin-create acceptance', () => {
  const value = validCase();
  value.responses.push(preAuth401());
  const before = structuredClone(value);
  const summary = summarizeCentralMemberCase(value, origin);
  assert.equal(summary.status, 'OBSERVED-CENTRAL-MEMBER-UI-NOT-FULL-M01-ACCEPTANCE');
  assert.deepEqual(summary.blockers, []);
  for (const field of ['nativeAcceptance', 'permissionAcceptance', 'fullM01Acceptance',
    'adminCreateAcceptance', 'crossCenterNavigationAcceptance']) assert.equal(summary[field], false);
  assert.deepEqual(value, before);
});

for (const [name, mutate] of [
  ['raw console error', value => { value.errors.push({ type: 'console', message: 'Failed to load resource: 401' }); }],
  ['unhandled page exception', value => { value.errors.push({ type: 'pageerror' }); }],
  ['failed request', value => { value.failedRequests.push({ method: 'GET' }); }],
  ['request blocked by read-only guard', value => { value.blocked.push({ method: 'PUT' }); }],
  ['missing member HTTP response', value => { value.memberResponses = []; }],
  ['missing response accounting', value => { value.responses = {}; }],
  ['post-login HTTP denial', value => { value.responses.push({ ...preAuth401(), phaseAtResponse: 'authenticated' }); }],
  ['HTTP failure', value => { value.responses.push({ ...preAuth401(), status: 500 }); }],
  ['invalid status', value => { value.responses.push({ status: 0 }); }],
  ['token not persisted', value => { value.stages.login.evidence.tokenPersisted = false; }],
  ['missing application context', value => { value.stages.appdata.applicationContextVerified = false; }],
  ['unverified physical state', value => { value.stages.physicalSnapshot.status = 'FAIL'; }],
  ['drifted physical state', value => { value.stages.physicalSnapshot.afterSha256 = 'b'.repeat(64); }],
  ['missing reload', value => { delete value.stages.reload; }],
  ['context still open', value => { value.teardown.contextClosed = false; }],
  ['unfinished request at close', value => { value.teardown.inflightRequestsAfterClose = 1; }],
  ['late evidence task', value => { value.teardown.evidenceDrainVerified = false; }],
  ['runner exception', value => { value.error = 'navigation did not finish'; }],
]) test(`${name} cannot be hidden by successful-looking Central stages`, () => {
  const value = validCase();
  mutate(value);
  assert.equal(summarizeCentralMemberCase(value, origin).status, 'FAILED');
});

test('unbound launch or absent execution flag fails before touching browser, Docker or private output', async () => {
  await assert.rejects(runOwnedCentralMemberBrowser(), /Explicit read-only/);
  await assert.rejects(runOwnedCentralMemberBrowser({ runReadonlyBrowser: true }), /match/);
  assert.equal(summarizeCentralMemberCase(validCase()).status, 'FAILED');
});

test('current shared Central starts from its observed bare entry without injected center or organization', () => {
  assert.equal(currentSharedCentralEntry('http://127.0.0.1:32008/central/'), 'http://127.0.0.1:32008/central/');
  for (const url of ['http://127.0.0.1:32009/central/', 'http://127.0.0.1:32008/modeldesign/',
    'http://127.0.0.1:32008/central/#/psdevcenterid=guessed', 'http://127.0.0.1:32008/central/?org=guessed',
    'http://user:secret@127.0.0.1:32008/central/']) assert.throws(() => currentSharedCentralEntry(url));
});

test('an actual 403 takes precedence over all successful-looking stages and retains a no-fallback blocker', () => {
  const report = { stages: Object.fromEntries(['login', 'organization', 'index', 'navigation', 'memberRows', 'reload']
    .map(stage => [stage, { status: 'PASS' }])),
  responses: [{ path: '/api/ibizmodeling__central/psdevslns/fetchcurdcslnuser', method: 'POST', status: 403 }],
  consoleErrors: [], failedRequests: [], blockedRequests: [], pageErrors: [], captureErrors: [] };
  const summary = summarizeCurrentSharedCentral(report);
  assert.equal(summary.status, 'BLOCKED-NATIVE-403-SAME-SESSION-STOP');
  assert.equal(summary.newSessionFallbackUsed, false);
  assert.equal(summary.fullM01Acceptance, false);
  assert.equal(summary.denial.path, report.responses[0].path);
});

test('a private static failure is retained without being relabeled as native API authorization', () => {
  const report = { stages: {}, responses: [{ path: '/central/assets/css/app-loading.css', status: 403 }],
    consoleErrors: [], failedRequests: [], blockedRequests: [], pageErrors: [], captureErrors: [] };
  const summary = summarizeCurrentSharedCentral(report);
  assert.equal(summary.status, 'FAILED-CURRENT-CENTRAL-NAVIGATION');
  assert.equal(summary.denial, undefined);
});

test('current normal UI cannot claim full M01 from only one actor and readonly navigation', () => {
  const report = { stages: Object.fromEntries(['login', 'organization', 'index', 'navigation', 'memberRows', 'reload']
    .map(stage => [stage, { status: 'PASS' }])),
  runtimeUnchanged: true, teardown: { contextClosed: true, browserClosed: true },
  responses: [{ status: 200 }], consoleErrors: [], failedRequests: [], blockedRequests: [], pageErrors: [], captureErrors: [] };
  assert.equal(summarizeCurrentSharedCentral(report).status, 'OBSERVED-CURRENT-CENTRAL-NAVIGATION-PARTIAL-M01');
  report.responses.push({ status: 500 });
  assert.equal(summarizeCurrentSharedCentral(report).status, 'FAILED-CURRENT-CENTRAL-NAVIGATION');
  assert.equal(summarizeCurrentSharedCentral(report).permissionAcceptance, false);
});

test('current navigation refuses incomplete teardown or an unverified candidate even with all UI stages passing', () => {
  const valid = { stages: Object.fromEntries(['login', 'organization', 'index', 'navigation', 'memberRows', 'reload']
    .map(stage => [stage, { status: 'PASS' }])),
  runtimeUnchanged: true, teardown: { contextClosed: true, browserClosed: true, privateServerClosed: true },
  candidate: { servedFilesVerified: true },
  responses: [{ status: 200 }], consoleErrors: [], failedRequests: [], blockedRequests: [], pageErrors: [], captureErrors: [] };
  for (const mutate of [
    row => { row.runtimeUnchanged = false; },
    row => { row.teardown.contextClosed = false; },
    row => { row.teardown.browserClosed = false; },
    row => { row.teardown.privateServerClosed = false; },
    row => { row.candidate.servedFilesVerified = false; },
  ]) {
    const report = structuredClone(valid);
    mutate(report);
    assert.equal(summarizeCurrentSharedCentral(report).status, 'FAILED-CURRENT-CENTRAL-NAVIGATION');
  }
});

test('current shared browser requires an explicit readonly operation before runtime or credential access', async () => {
  await assert.rejects(runCurrentSharedCentralBrowser(), /Explicit read-only/);
});
