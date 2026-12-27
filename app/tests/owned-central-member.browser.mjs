#!/usr/bin/env node

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { PinnedDirectories, readPinnedFile } from '../../../scripts/native-candidate-files.mjs';
import { verifyBridgeProcess, verifyOwnedBridgeRuntime } from '../../../scripts/launch-owned-native-modeldesign.mjs';
import {
  createCentralMemberPhysicalSnapshot, currentCentralReadRequest,
  validateCurrentCentralOrganization, currentCentralDenial,
} from '../../../scripts/owned-central-member-http.mjs';
import { verifyStagedCentralMemberModel } from '../../../scripts/owned-modeling-application-routes.mjs';
import { verifyModelingAppData } from '../../../scripts/run-owned-native-permission-http.mjs';
import { launchChromium } from '../../../scripts/browser-launch.mjs';
import {
  captureNativeLogin, inspectCentralNavigationRequest, inspectCentralNavigationService,
} from './native-model-contract.mjs';
import { configureNativeBrowserLanguage, submitNativeLogin, waitForNativeIndexReady } from './native-modeldesign.browser.mjs';
import {
  createBootstrapEvidenceTracker, finishBootstrapContext, retainBootstrapPageRoute,
  waitForBootstrapLoginReady,
} from './owned-modeling-bootstrap.browser.mjs';
import { serveCentralCandidate, verifyCentralCandidate } from '../scripts/native-central-candidate.mjs';

const workspace = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const appId = 'ibizmodeling__central';
const memberPath = `/api/${appId}/psdevslns/fetchcurdcslnuser`;
const viewPath = 'PSSYSAPPS/Central/PSAPPDEVIEWS/PSDevSlnGridView.json';
const indexPath = 'PSSYSAPPS/Central/PSAPPINDEXVIEWS/CentralIndexView.json';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const json = value => `${JSON.stringify(value, null, 2)}\n`;
const clean = value => String(value).replace(/(refresh_token\/)[^/"'\s?]+/gi, '$1[redacted]')
  .replace(/(Bearer\s+)[A-Za-z0-9_.-]+/gi, '$1[redacted]');
const inside = (root, value) => {
  assert.equal(typeof value, 'string');
  const path = resolve(workspace, value);
  const child = relative(root, path);
  assert.ok(child && child !== '..' && !child.startsWith('../') && !child.startsWith('/'));
  return path;
};

export function centralMemberBrowserMatrix(manifest) {
  assert.equal(manifest.users.length, 6);
  return manifest.users.flatMap(actor => ['zh-CN', 'en-US'].flatMap(locale =>
    ['desktop', 'mobile'].map(viewport => ({
      actor: actor.loginname, role: actor.role, centerId: actor.centerId, locale, viewport,
      expectedNonempty: actor.role !== 'no-access', status: 'NOT-EXECUTED-NOT-ACCEPTED',
    }))));
}

export function centralMemberEntry(entry, centerId) {
  const url = new URL(entry);
  assert.match(url.origin, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.equal(url.pathname, '/central/');
  assert.equal(url.username + url.password + url.search + url.hash, '');
  assert.match(centerId ?? '', /^nf_[a-f0-9]{12}_center_[ab]$/);
  url.hash = `/-/index/psdevcenterid=${centerId}/psdevcentercentraltreeexpview/` +
    'srfnav=root%3Asln%3Asln_all/psdevslngridview/' +
    'srfnavctx={"srfnavctrlid":"central.psdevcentercentraltreeexpview@central.psdevcenter.main"}';
  return url.href;
}

export function centralMemberRequestAllowed({ method, path }, { centerId }) {
  if (!/^nf_[a-f0-9]{12}_center_[ab]$/.test(centerId ?? '')) return false;
  if (method === 'POST') return [
    `/api/${appId}/v7/login`, memberPath,
    `/api/${appId}/extension/internal_messages/fetch_cur_receiver`,
    `/api/${appId}/work_items/count_my_todo`,
  ].includes(path);
  if (!['GET', 'HEAD'].includes(method)) return false;
  if (path === '/' || path.startsWith('/central/')) return true;
  const prefix = `/api/${appId}/`;
  if (!path.startsWith(prefix)) return false;
  const local = path.slice(prefix.length);
  return /^(?:remotemodel|jsonschema|dictionaries|configs)\//.test(local) ||
    ['appdata', 'uaa/getbydcsystem/ibizmodeling', 'uaa/oauth/userinfo'].includes(local) ||
    /^uaa\/refresh_token\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(local) ||
    local === `psdevcenters/${centerId}`;
}

export function verifyCentralMemberRows(records, actor, root) {
  assert.ok(Array.isArray(records), 'Central member response must be an actual record array');
  if (actor.role === 'no-access') assert.equal(records.length, 0, 'No-access actor received member rows');
  else assert.ok(records.length > 0, 'Authorized member UI requires nonempty rows');
  assert.equal(new Set(records.map(row => row.psdevslnid)).size, records.length);
  for (const row of records) {
    assert.ok(row && typeof row === 'object' && !Array.isArray(row));
    assert.equal(row.psdevcenterid, actor.centerId, 'Foreign center disclosed');
    assert.equal(row.psdevslnid, root.schemeId, 'Foreign scheme disclosed');
    assert.ok(typeof row.psdevslnname === 'string' && row.psdevslnname.trim());
  }
  return records.map(row => ({ id: row.psdevslnid, name: row.psdevslnname }));
}

export function verifyCentralMemberLane({ deployment, input, memberBinding, backendReport }) {
  assert.equal(Object.hasOwn(deployment, 'r05OwnedModelBinding'), false,
    'Central member lane requires an existing non-R05 deployment');
  assert.equal(Object.hasOwn(input.ownedBackend, 'r05OwnedModelBinding'), false,
    'Central member lane requires a non-R05 frontend binding');
  assert.equal(Object.hasOwn(backendReport.modelInput, 'r05OwnedModelBinding'), false,
    'Central member lane cannot omit a declared backend R05 binding');
  assert.equal(Object.hasOwn(memberBinding, 'r05OwnedModel'), false,
    'Central member lane cannot omit a declared member-stage R05 binding');
  return true;
}

export function collectCentralMenuTarget() {
  const visible = element => Boolean(element?.getClientRects().length &&
    getComputedStyle(element).visibility !== 'hidden' && getComputedStyle(element).display !== 'none');
  const roots = [...document.querySelectorAll('.ibiz-view-appindexview')].filter(visible)
    .map(element => ({ element, view: window.ibiz?.util?.viewStack?.getView?.(element.id) }))
    .filter(row => row.view?.model?.codeName?.toLowerCase() === 'centralindexview');
  if (roots.length !== 1) return { matchingIndexCount: roots.length, matches: [] };
  const { element, view } = roots[0];
  const menu = view.getController?.('appmenu');
  const appId = view.model.appId ?? view.context?.srfappid;
  const matches = (menu?.allAppMenuItems ?? menu?.model?.appMenuItems ?? []).flatMap(item => {
    const app = window.ibiz?.hub?.getApp?.(item.appId ?? appId);
    const func = item.appFuncId ? app?.getAppFunc?.(item.appFuncId) : null;
    if (func?.appFuncType !== 'APPVIEW' ||
        !func.appViewId?.toLowerCase().endsWith('psdevcentercentraltreeexpview')) return [];
    const elements = [...element.querySelectorAll('.el-menu-item, button')].filter(visible);
    const indexed = elements.filter(node => node.getAttribute('index') === item.id);
    const caption = String(item.caption ?? '').trim();
    const targets = indexed.length ? indexed : elements.filter(node =>
      !node.hasAttribute('index') && node.textContent.trim() === caption);
    const selector = node => {
      const parts = [];
      for (let current = node; current && current !== element; current = current.parentElement) {
        parts.unshift(`${current.tagName.toLowerCase()}:nth-child(${[...current.parentElement.children].indexOf(current) + 1})`);
      }
      return `#${CSS.escape(element.id)} > ${parts.join(' > ')}`;
    };
    const state = menu.state?.menuItemsState?.[item.id];
    return [{ id: item.id, appId, appFuncId: item.appFuncId, viewId: func.appViewId,
      controllerId: menu.id, visible: state?.visible ?? null, permitted: state?.permitted ?? null,
      dom: targets.map(node => ({ selector: selector(node), caption: node.textContent.trim(),
        disabled: node.matches(':disabled, [aria-disabled="true"], .is-disabled') })) }];
  });
  return { matchingIndexCount: roots.length, matches };
}

export function verifyCentralMenuTarget(evidence) {
  assert.equal(evidence?.matchingIndexCount, 1, 'Exactly one actual Central index is required');
  assert.equal(evidence.matches.length, 1, 'Central tree menu must resolve uniquely from native metadata');
  const item = evidence.matches[0];
  assert.equal(item.appId, appId);
  assert.ok(item.viewId?.toLowerCase().endsWith('psdevcentercentraltreeexpview'));
  assert.ok(typeof item.appFuncId === 'string' && item.appFuncId);
  assert.equal(item.visible, true);
  assert.equal(item.permitted, true);
  assert.equal(item.dom.length, 1);
  assert.equal(item.dom[0].disabled, false);
  assert.ok(typeof item.dom[0].selector === 'string' && item.dom[0].selector);
  return item.dom[0].selector;
}

export function collectCentralMemberDom() {
  const visible = element => Boolean(element?.getClientRects().length &&
    getComputedStyle(element).visibility !== 'hidden' && getComputedStyle(element).display !== 'none');
  const selector = element => {
    const parts = [];
    for (let node = element; node && node !== document.body; node = node.parentElement) {
      parts.unshift(`${node.tagName.toLowerCase()}:nth-child(${[...node.parentElement.children].indexOf(node) + 1})`);
    }
    return `body > ${parts.join(' > ')}`;
  };
  const views = [...document.querySelectorAll('.ibiz-view')].filter(visible).map(element => ({
    element, controller: window.ibiz?.util?.viewStack?.getView?.(element.id),
  }));
  const view = codeName => {
    const matches = views.filter(row => row.controller?.model?.codeName?.toLowerCase() === codeName.toLowerCase());
    if (matches.length !== 1) return null;
    const row = matches[0];
    const state = row.controller.state;
    return { ...row, proof: {
      matches: matches.length, id: row.controller.id, domId: row.element.id,
      codeName: row.controller.model.codeName, appId: row.controller.model.appId ?? row.controller.context?.srfappid,
      centerId: row.controller.context?.psdevcenterid ?? null, selector: selector(row.element),
      ready: state?.isCreated === true && state?.isMounted === true && state?.isLoading === false &&
        state?.isDestroyed === false && state?.hasError === false,
    } };
  };
  const treeView = view('PSDevCenterCentralTreeExpView');
  const tree = treeView?.controller.getController?.('treeexpbar')?.xDataController;
  const nodes = [];
  const visit = items => {
    for (const item of items ?? []) {
      nodes.push(item);
      visit(item._children);
    }
  };
  visit(tree?.state?.rootNodes ?? tree?.state?.items);
  const uniqueNodes = [...new Map(nodes.map(item => [item._id, item])).values()]
    .filter(item => item._nodeId?.toLowerCase() === 'sln_all');
  const labels = treeView ? [...treeView.element.querySelectorAll('.ibiz-control-treeview-node')]
    .filter(element => visible(element) && uniqueNodes.length === 1 &&
      element.getAttribute('title') === uniqueNodes[0]._text) : [];
  const gridView = view('PSDevSlnGridView');
  const grid = gridView?.controller.getController?.('grid');
  const rows = gridView ? [...gridView.element.querySelectorAll('.el-table__body-wrapper tr.el-table__row')]
    .filter(visible).map(element => ({
      selector: selector(element),
      cells: [...element.querySelectorAll('.cell')].map(cell => cell.textContent.trim()),
    })) : [];
  return {
    href: location.href,
    tree: treeView ? { ...treeView.proof, loaded: tree?.state?.isLoaded === true,
      allNodeCount: uniqueNodes.length, nodeMatches: labels.length,
      nodeSelector: labels.length === 1 ? selector(labels[0]) : null,
      selected: tree?.state?.selectedData?.some(item => item._nodeId?.toLowerCase() === 'sln_all') ?? false,
    } : null,
    grid: gridView ? { ...gridView.proof, loaded: grid?.state?.isLoaded === true,
      loading: grid?.state?.isLoading ?? null,
      items: (grid?.state?.items ?? []).map(item => ({
        id: item.psdevslnid, name: item.psdevslnname, centerId: item.psdevcenterid,
      })),
      selected: (grid?.state?.selectedData ?? []).map(item => item.psdevslnid),
      rows, emptyVisible: [...gridView.element.querySelectorAll('.ibiz-no-data')].some(visible),
    } : null,
  };
}

export function verifyCentralMemberDom(state, records, actor, { selected = false } = {}) {
  const { tree, grid } = state ?? {};
  for (const [name, view] of Object.entries({ tree, grid })) {
    assert.ok(view?.ready && view.loaded, `${name} controller is not ready and loaded`);
    assert.equal(view.appId, appId);
    assert.equal(view.id, view.domId);
    assert.equal(view.centerId, actor.centerId, `${name} route has the wrong center`);
  }
  assert.equal(tree.allNodeCount, 1);
  assert.equal(tree.nodeMatches, 1);
  assert.equal(tree.selected, true, 'All-schemes tree node was not selected by normal UI');
  assert.equal(grid.loading, false);
  assert.equal(grid.items.length, records.length);
  assert.equal(grid.rows.length, records.length);
  assert.equal(grid.emptyVisible, records.length === 0);
  for (const [index, record] of records.entries()) {
    assert.deepEqual(grid.items[index], { ...record, centerId: actor.centerId });
    assert.ok(grid.rows[index].cells.includes(record.name), 'Rendered member row does not match its HTTP response');
  }
  if (selected && records.length) assert.deepEqual(grid.selected, [records[0].id]);
  return true;
}

export function expectedCentralPreAuth401(response, lifecycle, origin) {
  return response.origin === origin && response.method === 'GET' && response.status === 401 &&
    [`/api/${appId}/appdata`, `/api/${appId}/uaa/getbydcsystem/ibizmodeling`].includes(response.path) &&
    response.authorizationPresent === false && response.phaseAtRequest === 'pre-auth' &&
    response.phaseAtResponse === 'pre-auth' &&
    Number.isSafeInteger(response.requestSequence) && Number.isSafeInteger(response.responseSequence) &&
    response.requestSequence < response.responseSequence &&
    Number.isSafeInteger(lifecycle.loginSubmittedSequence) &&
    response.responseSequence < lifecycle.loginSubmittedSequence;
}

export function summarizeCentralMemberCase(row, origin) {
  const blockers = [];
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin ?? '')) blockers.push('unbound-origin');
  for (const kind of ['errors', 'failedRequests', 'blocked']) {
    if (!Array.isArray(row[kind]) || row[kind].length) blockers.push(kind);
  }
  for (const stage of ['login', 'appdata', 'metadata', 'navigation', 'selection', 'reload', 'physicalSnapshot']) {
    if (row.stages?.[stage]?.status !== 'PASS') blockers.push(stage);
  }
  if (row.stages?.login?.evidence?.tokenIssued !== true ||
      row.stages?.login?.evidence?.tokenPersisted !== true) blockers.push('authentication');
  if (row.stages?.appdata?.naturallyAuthenticatedAppdata !== true ||
      row.stages?.appdata?.applicationContextVerified !== true) blockers.push('application-context');
  if (!/^[a-f0-9]{64}$/.test(row.stages?.physicalSnapshot?.beforeSha256 ?? '') ||
      row.stages.physicalSnapshot.beforeSha256 !== row.stages.physicalSnapshot.afterSha256) blockers.push('physical-invariance');
  if (!Array.isArray(row.memberResponses) || !row.memberResponses.length) blockers.push('member-response');
  if (!Array.isArray(row.responses)) blockers.push('response-evidence');
  const expectedResponses = [];
  for (const response of Array.isArray(row.responses) ? row.responses : []) {
    if (!Number.isInteger(response.status) || response.status < 100 || response.status > 599) {
      blockers.push('invalid-http-status'); continue;
    }
    if (response.status < 400) continue;
    if (expectedCentralPreAuth401(response, row.authenticationLifecycle ?? {}, origin)) expectedResponses.push(response);
    else blockers.push('unexpected-http-error');
  }
  if (!row.teardown?.networkQuietVerified || !row.teardown.contextClosed ||
      !row.teardown.evidenceDrainVerified || row.teardown.inflightRequestsAfterClose !== 0) blockers.push('teardown');
  if (row.error) blockers.push('runner-error');
  return {
    status: blockers.length ? 'FAILED' : 'OBSERVED-CENTRAL-MEMBER-UI-NOT-FULL-M01-ACCEPTANCE',
    blockers: [...new Set(blockers)], expectedPreAuthResponses: expectedResponses,
    nativeAcceptance: false, permissionAcceptance: false, fullM01Acceptance: false,
    adminCreateAcceptance: false, crossCenterNavigationAcceptance: false,
  };
}

export function currentSharedCentralEntry(entry) {
  const url = new URL(entry);
  assert.equal(url.origin, 'http://127.0.0.1:32008', 'Use only the observed existing Central origin');
  assert.equal(url.pathname, '/central/');
  assert.equal(url.username + url.password + url.hash + url.search, '');
  return url.href;
}

export function summarizeCurrentSharedCentral(report) {
  const denial = report.responses.find(row => row.status === 403 && row.path?.startsWith(`/api/${appId}/`));
  if (denial) return { status: 'BLOCKED-NATIVE-403-SAME-SESSION-STOP', denial: currentCentralDenial(denial),
    fullM01Acceptance: false, newSessionFallbackUsed: false };
  const required = ['login', 'organization', 'index', 'navigation', 'memberRows', 'reload'];
  const complete = required.every(stage => report.stages[stage]?.status === 'PASS') &&
    report.runtimeUnchanged === true && report.teardown?.contextClosed === true &&
    report.teardown?.browserClosed === true &&
    (!report.candidate || (report.candidate.servedFilesVerified === true &&
      report.teardown.privateServerClosed === true)) &&
    !report.error && !report.pageErrors.length && !report.failedRequests.length && !report.blockedRequests.length &&
    !report.captureErrors.length && report.responses.every(row => row.status < 400 || row.expectedPreAuth401 === true) &&
    !report.consoleErrors.some(row => !row.expectedPreAuth401);
  return { status: complete ? 'OBSERVED-CURRENT-CENTRAL-NAVIGATION-PARTIAL-M01' : 'FAILED-CURRENT-CENTRAL-NAVIGATION',
    fullM01Acceptance: false, permissionAcceptance: false, twoCentersNonemptyAccepted: false,
    adminCreateAccepted: false, newSessionFallbackUsed: false };
}

function currentSharedRuntime() {
  const names = ['compose-modelingweb-candidate-central-1', 'modelingservice', 'ibiz-ebsx-allinone', 'ibizlab-uaa-api'];
  const inspection = spawnSync('docker', ['inspect', ...names], {
    encoding: 'utf8', timeout: 15_000, maxBuffer: 8 * 1024 * 1024,
  });
  assert.equal(inspection.status, 0, 'Existing Central runtime inspection failed');
  return JSON.parse(inspection.stdout).map(container => {
    assert.equal(container.State.Status, 'running');
    const mounts = [...container.Mounts].sort((a, b) => a.Destination.localeCompare(b.Destination));
    return { name: container.Name, id: container.Id, image: container.Image,
      startedAt: container.State.StartedAt, restartCount: container.RestartCount, mounts,
      configurationSha256: sha(json({ config: container.Config, host: container.HostConfig })),
      mountedFiles: mounts.filter(item => item.Type === 'bind' && fs.statSync(item.Source).isFile())
        .map(item => ({ path: item.Source, destination: item.Destination, sha256: sha(fs.readFileSync(item.Source)) })) };
  }).sort((a, b) => a.name.localeCompare(b.name));
}

export async function runCurrentSharedCentralBrowser(options = {}) {
  assert.equal(options.runReadonlyBrowser, true, 'Explicit read-only browser execution is required');
  const candidate = options.candidate
    ? verifyCentralCandidate(options.candidate, options.candidateSha256) : undefined;
  assert.ok(!candidate || options.entry === undefined, 'A private candidate starts its own manifest-bound server');
  let entry = candidate ? undefined : currentSharedCentralEntry(options.entry);
  assert.ok(['zh-CN', 'en-US'].includes(options.locale));
  assert.ok(['desktop', 'mobile'].includes(options.viewport));
  const artifactRoot = fs.realpathSync(join(workspace, '.artifacts'));
  const output = resolve(options.output);
  assert.equal(fs.realpathSync(dirname(output)), artifactRoot);
  assert.equal(fs.existsSync(output), false, 'Evidence directory must be new');
  const credentialFile = resolve(options.credentials);
  assert.ok(credentialFile.startsWith(`${artifactRoot}/`));
  const descriptor = fs.openSync(credentialFile, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  let credentialBytes;
  try {
    const stat = fs.fstatSync(descriptor);
    assert.ok(stat.isFile() && stat.uid === process.geteuid() && (stat.mode & 0o077) === 0);
    credentialBytes = fs.readFileSync(descriptor);
  } finally { fs.closeSync(descriptor); }
  const credentials = JSON.parse(credentialBytes.toString());
  assert.ok(typeof credentials.username === 'string' && credentials.username);
  assert.ok(typeof credentials.password === 'string' && credentials.password);
  assert.ok(credentials.userId && credentials.personId, 'Use the retained native actor mapping');
  fs.mkdirSync(output, { mode: 0o700 });
  const write = (relative, value) => {
    const filename = join(output, relative);
    fs.mkdirSync(dirname(filename), { recursive: true, mode: 0o700 });
    const fd = fs.openSync(filename, 'wx', 0o600);
    try { fs.writeFileSync(fd, value); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    const directory = fs.openSync(dirname(filename), fs.constants.O_RDONLY | fs.constants.O_DIRECTORY);
    try { fs.fsyncSync(directory); } finally { fs.closeSync(directory); }
  };
  const sources = [
    fileURLToPath(import.meta.url), join(workspace, 'modelingweb/app/tests/owned-central-member.test.mjs'),
    join(workspace, 'scripts/owned-central-member-http.mjs'),
    join(workspace, 'scripts/tests/owned-central-member-http.test.mjs'),
  ].map(filename => {
    const bytes = fs.readFileSync(filename);
    const relativePath = relative(workspace, filename);
    write(`sources/${relativePath}`, bytes);
    return { path: relativePath, sha256: sha(bytes), bytes: bytes.length };
  });
  const redact = value => clean(value).split(credentials.password).join('[redacted-password]')
    .replace(/[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/g, '[redacted-token]');
  const report = { contract: candidate ? 'private-candidate-central-normal-navigation-v1' : 'current-shared-central-normal-navigation-v1', status: 'FAILED',
    startedAt: new Date().toISOString(), entry, locale: options.locale, viewport: options.viewport,
    ...(candidate ? { candidate: { directory: candidate.root, manifestSha256: candidate.sha256 } } : {}),
    account: { credentialPath: credentialFile, sha256: sha(credentialBytes), usernameSha256: sha(credentials.username),
      sourceApplicationUserIdSha256: sha(credentials.userId), nativePersonIdSha256: sha(credentials.personId),
      rolesNotReassigned: true, modelingCenterRoleAccepted: false },
    source: sources, runtimeBefore: currentSharedRuntime(), runtimeAfter: null,
    requests: [], responses: [], sourceResources: [], consoleErrors: [], pageErrors: [],
    failedRequests: [], captureErrors: [], blockedRequests: [], stages: {}, organizationChoices: [],
    memberResponses: [], modelWritesRequested: false, identityHeadersInjected: false,
    noDatabaseWritesOrTotalInvarianceClaimed: true, loginAttempts: 0, sessionCount: 1,
    fullM01Acceptance: false, noFallbackAfter403: true, teardown: { contextClosed: false, browserClosed: false } };
  let browser, context, page, privateServer;
  let phase = 'pre-auth', sequence = 0, failOn403, denialError;
  const denial = new Promise(resolveDenial => { failOn403 = resolveDenial; });
  const step = async promise => Promise.race([promise, denial.then(error => { throw error; })]);
  const pending = new Set();
  let authenticatedAppdata, latestHeaders, organizationChoices;
  const track = promise => {
    const task = promise.catch(error => report.captureErrors.push(redact(error.message)))
      .finally(() => pending.delete(task));
    pending.add(task);
  };
  let event = 0;
  const journal = (stage, value) => write(`event-${String(++event).padStart(3, '0')}-${stage}.private.json`,
    json({ stage, value, at: new Date().toISOString() }));
  const drain = async () => {
    let timer;
    try {
      await Promise.race([(async () => { while (pending.size) await Promise.all([...pending]); })(),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Evidence drain deadline')), 10_000); })]);
    } finally { clearTimeout(timer); }
  };
  try {
    if (candidate) {
      privateServer = await serveCentralCandidate(candidate.root, candidate.sha256, { evidenceOutput: output });
      entry = privateServer.entry;
      report.entry = entry;
    }
    const require = createRequire(join(workspace, 'ibiz-app-hub/package.json'));
    browser = await launchChromium(require('playwright').chromium, { executablePath: '/usr/bin/google-chrome' });
    context = await browser.newContext({ locale: options.locale, serviceWorkers: 'block',
      timezoneId: 'Asia/Singapore', viewport: options.viewport === 'mobile' ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      isMobile: options.viewport === 'mobile', hasTouch: options.viewport === 'mobile' });
    await configureNativeBrowserLanguage(context, options.locale);
    page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const origin = new URL(entry).origin;
    const requests = new WeakMap();
    await context.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url());
      const sealedAbsoluteAsset = candidate && url.origin === origin && ['GET', 'HEAD'].includes(request.method()) &&
        candidate.report.absoluteAssets?.some(asset => asset.urlPath === url.pathname);
      if (sealedAbsoluteAsset || currentCentralReadRequest({ origin: url.origin, method: request.method(), pathname: url.pathname }, origin)) {
        return route.continue();
      }
      report.blockedRequests.push({ path: url.pathname, origin: url.origin, method: request.method(), phase });
      return route.abort('blockedbyclient');
    });
    page.on('request', request => {
      const url = new URL(request.url()), headers = request.headers();
      const row = { sequence: ++sequence, method: request.method(), path: url.pathname, phase,
        authorizationPresent: Boolean(headers.authorization), srforgid: headers.srforgid ?? null,
        srfsystemid: headers.srfsystemid ?? null,
        prohibitedHeaderNames: ['srfuserid', 'srfpersonid', 'srfdcid', 'srfusername', 'x-user-id', 'x-principal']
          .filter(name => Object.hasOwn(headers, name)) };
      if (url.pathname.startsWith('/api/')) report.requests.push(row);
      if (url.pathname === memberPath) {
        journal('native-member-request', { path: url.pathname, method: request.method(),
          data: request.postDataJSON(), srforgid: row.srforgid, srfsystemid: row.srfsystemid });
      }
      requests.set(request, row);
    });
    page.on('response', response => {
      const request = response.request(), url = new URL(response.url()), headers = request.headers();
      const sent = requests.get(request);
      const observation = { sequence: ++sequence, path: url.pathname, method: request.method(),
        status: response.status(), phase, requestPhase: sent?.phase ?? null,
        authorizationPresent: Boolean(headers.authorization),
        expectedPreAuth401: phase === 'pre-auth' && sent?.phase === 'pre-auth' && !headers.authorization &&
          response.status() === 401 && ['/api/ibizmodeling__central/appdata',
          '/api/ibizmodeling__central/uaa/getbydcsystem/ibizmodeling'].includes(url.pathname) };
      report.responses.push(observation);
      if (response.status() === 403) {
        const native = url.pathname.startsWith(`/api/${appId}/`);
        journal(native ? 'native-403-stop' : 'static-403-stop', observation);
        denialError = new Error(`${native ? 'Native' : 'Static'} HTTP 403 at ${request.method()} ${url.pathname}; same session stopped`);
        failOn403(denialError);
      }
      track((async () => {
        if (response.status() >= 400 && url.origin === origin) {
          const body = await response.body();
          observation.bytes = body.length;
          observation.responseSha256 = sha(body);
          observation.bodyEvidence = `response-${observation.sequence}-http-${response.status()}.private.body`;
          write(observation.bodyEvidence, body);
          try {
            const value = JSON.parse(body.toString());
            observation.businessError = Object.fromEntries(['code', 'status', 'message']
              .filter(name => typeof value[name] === 'string' || typeof value[name] === 'number')
              .map(name => [name, redact(value[name]).slice(0, 500)]));
          } catch { observation.bodyKind = 'non-json'; }
        }
        if (response.status() !== 200 || url.origin !== origin) return;
        if (['script', 'stylesheet', 'document'].includes(request.resourceType())) {
          const bytes = await response.body();
          report.sourceResources.push({ path: url.pathname, bytes: bytes.length, sha256: sha(bytes) });
        }
        if (url.pathname === '/api/ibizmodeling__central/uaa/getbydcsystem/ibizmodeling' && headers.authorization) {
          organizationChoices = await response.json();
          journal('native-organization-response', { data: organizationChoices, path: url.pathname,
            status: response.status() });
          report.organizationChoices.push({ status: response.status(), sha256: sha(json(organizationChoices)),
            count: Array.isArray(organizationChoices) ? organizationChoices.length : null });
        }
        if (url.pathname === '/api/ibizmodeling__central/appdata' && headers.authorization) {
          const value = await response.json();
          authenticatedAppdata = value.context;
          latestHeaders = headers;
          journal('native-appdata-context', { context: authenticatedAppdata, path: url.pathname,
            status: response.status(), srforgid: headers.srforgid ?? null, srfsystemid: headers.srfsystemid ?? null });
        }
        if (url.pathname === memberPath) {
          const value = await response.json();
          assert.ok(Array.isArray(value));
          report.memberResponses.push({ status: response.status(), rows: value.map(item => ({
            id: item.psdevslnid, centerId: item.psdevcenterid, name: item.psdevslnname })),
          responseSha256: sha(json(value)), requestSequence: sent?.sequence });
        }
      })());
    });
    page.on('console', message => {
      if (message.type() === 'error') report.consoleErrors.push({ phase, message: redact(message.text()),
        path: message.location().url ? new URL(message.location().url).pathname : null });
    });
    page.on('pageerror', error => report.pageErrors.push({ phase, message: redact(error.message) }));
    page.on('requestfailed', request => report.failedRequests.push({ phase, path: new URL(request.url()).pathname,
      method: request.method(), error: redact(request.failure()?.errorText ?? 'unknown') }));
    await step(page.goto(entry, { waitUntil: 'domcontentloaded' }));
    await step(page.locator('input[type="password"]').first().waitFor({ state: 'visible' }));
    await step(page.waitForLoadState('networkidle'));
    await drain();
    await step(page.locator('input[type="text"]').first().fill(credentials.username));
    await step(page.locator('input[type="password"]').first().fill(credentials.password));
    const login = page.waitForResponse(response => new URL(response.url()).pathname === `/api/${appId}/v7/login` &&
      response.request().method() === 'POST');
    login.catch(() => {});
    const organizationRead = page.waitForResponse(response =>
      new URL(response.url()).pathname === `/api/${appId}/uaa/getbydcsystem/ibizmodeling` &&
      Boolean(response.request().headers().authorization), { timeout: 20_000 });
    const organizationAppData = page.waitForResponse(response =>
      new URL(response.url()).pathname === `/api/${appId}/appdata` &&
      Boolean(response.request().headers().srforgid), { timeout: 20_000 });
    organizationRead.catch(() => {});
    organizationAppData.catch(() => {});
    phase = 'login-submitted';
    report.loginAttempts++;
    await step(page.getByRole('button', { name: /^(?:登录|登陆|Log\s?in|Sign\s?in)$/i }).first().click());
    const loginResponse = await step(login);
    assert.equal(loginResponse.status(), 200);
    report.stages.login = { status: 'PASS', normalUI: true, injectedToken: false };
    await step(organizationRead);
    await drain();
    assert.ok(Array.isArray(organizationChoices) && organizationChoices.length,
      'Native organization choice response must be nonempty');
    await step(organizationAppData);
    await step(page.waitForFunction(() => Boolean(window.ibiz?.appData?.context?.srfuserid), undefined, { timeout: 20_000 }));
    await drain();
    report.stages.organization = { status: 'PASS', ...validateCurrentCentralOrganization({
      choices: organizationChoices, context: authenticatedAppdata, headers: latestHeaders, credential: credentials,
    }) };
    phase = 'authenticated';
    const indexEvidence = await step(waitForNativeIndexReady(page, {
      application: 'Central', applicationId: appId, indexPath,
    }));
    report.stages.index = { status: 'PASS', actualUrl: page.url(), evidence: indexEvidence };
    const menu = await step(page.evaluate(collectCentralMenuTarget));
    const target = page.locator(verifyCentralMenuTarget(menu));
    const memberRead = page.waitForResponse(response => new URL(response.url()).pathname === memberPath);
    memberRead.catch(() => {});
    if (options.viewport === 'mobile') await step(target.tap()); else await step(target.click());
    report.stages.navigation = { status: 'PASS', normalMenu: true, actualUrl: page.url() };
    await step(memberRead);
    await drain();
    report.memberViewContexts = await page.evaluate(() => [...document.querySelectorAll('.ibiz-view')]
      .map(element => window.ibiz?.util?.viewStack?.getView?.(element.id))
      .filter(view => view?.model?.codeName && /centralindex|psdevcentercentraltreeexp|psdevslngrid/i.test(view.model.codeName))
      .map(view => ({ viewId: view.model.id ?? view.model.codeName,
        context: Object.fromEntries(Object.entries(view.context ?? {}).filter(([key, value]) =>
          ['psdevcenter', 'psdevcenterid', 'psdevsln', 'psdevslnid', 'psdevslnsys', 'psdevslnsysid',
            'pssystemid', 'srfdcid', 'srforgid', 'srfsystemid'].includes(key) &&
          (typeof value === 'string' || typeof value === 'number' || value === null))) })));
    assert.ok(report.memberResponses.length && report.memberResponses.at(-1).rows.length,
      'Nonempty native center/scheme rows are required for positive M01 evidence');
    const memberResponse = report.memberResponses.at(-1);
    report.stages.memberRows = { status: 'PASS', rows: memberResponse.rows.length,
      displayed: await page.locator('.el-table__row').allTextContents() };
    for (const row of memberResponse.rows) {
      assert.ok(row.name && await page.getByText(row.name, { exact: true }).count() > 0);
    }
    const responseCount = report.memberResponses.length;
    await step(page.reload({ waitUntil: 'domcontentloaded' }));
    await step(page.waitForLoadState('networkidle'));
    await drain();
    assert.ok(report.memberResponses.length > responseCount);
    report.stages.reload = { status: 'PASS', freshMemberResponse: true };
  } catch (error) {
    report.error = redact(error.message);
    if (error.evidence) report.failureEvidence = error.evidence;
  } finally {
    if (page) {
      try { await page.screenshot({ path: join(output, 'current-central-final.private.png'), fullPage: true }); }
      catch (error) { report.captureErrors.push(redact(error.message)); }
    }
    try { await drain(); } catch (error) { report.captureErrors.push(redact(error.message)); }
    if (candidate) {
      try {
        const requiredFiles = candidate.report.files.filter(file =>
          /^assets\/index-legacy-[A-Za-z0-9_-]+\.js$/.test(file.path) ||
          /^extras\/js\/@ibiz-template\/(?:runtime|vue3-components)\/language-[a-f0-9]{16}\/index\.system\.min\.js$/.test(file.path) ||
          (/^extras\/js\/@ibiz-template\/vue3-components\/language-[a-f0-9]{16}\/index-[A-Za-z0-9_-]+\.js$/.test(file.path) && file.bytes > 1_000_000));
        assert.ok(requiredFiles.length >= 4, 'Host, runtime and component candidate bytes must be independently bound');
        report.candidate.servedFiles = requiredFiles.map(file => {
          const served = report.sourceResources.find(resource => resource.path === `/central/${file.path}`);
          assert.ok(served, `Candidate resource was not observed: ${file.path}`);
          assert.equal(served.sha256, file.sha256, `Candidate served bytes differ: ${file.path}`);
          return { path: file.path, sha256: file.sha256 };
        });
        report.candidate.servedFilesVerified = true;
      } catch (error) {
        report.candidate.servedFilesVerified = false;
        report.captureErrors.push(redact(error.message));
      }
    }
    try { await context?.close(); report.teardown.contextClosed = true; } catch (error) { report.captureErrors.push(redact(error.message)); }
    try { await browser?.close(); report.teardown.browserClosed = true; } catch (error) { report.captureErrors.push(redact(error.message)); }
    if (privateServer) {
      try { await privateServer.close(); report.teardown.privateServerClosed = true; }
      catch (error) { report.captureErrors.push(redact(error.message)); }
    }
    try { report.runtimeAfter = currentSharedRuntime(); assert.deepEqual(report.runtimeAfter, report.runtimeBefore); report.runtimeUnchanged = true; }
    catch (error) { report.runtimeUnchanged = false; report.captureErrors.push(redact(error.message)); }
    report.finishedAt = new Date().toISOString();
    for (const error of report.consoleErrors) error.expectedPreAuth401 = error.phase === 'pre-auth' &&
      /^Failed to load resource: the server responded with a status of 401(?:\s|\(|$)/.test(error.message) &&
      report.responses.some(row => row.path === error.path && row.expectedPreAuth401);
    report.summary = summarizeCurrentSharedCentral(report);
    if (denialError) {
      report.priorError = report.error;
      report.error = redact(denialError.message);
    }
    report.status = report.summary.status;
    write('report.private.json', json(report));
  }
  return report;
}

async function pollDom(page, records, actor, selected = false) {
  const deadline = Date.now() + 20_000;
  let evidence;
  while (true) {
    evidence = await page.evaluate(collectCentralMemberDom);
    try {
      verifyCentralMemberDom(evidence, records, actor, { selected });
      return evidence;
    } catch (error) {
      if (Date.now() >= deadline) { error.evidence = evidence; throw error; }
      await page.waitForTimeout(100);
    }
  }
}

export async function runOwnedCentralMemberBrowser(options = {}) {
  assert.equal(options.runReadonlyBrowser, true, 'Explicit read-only browser execution is required');
  for (const key of ['launchSha256', 'stateSha256', 'deploymentSha256']) assert.match(options[key] ?? '', /^[a-f0-9]{64}$/);
  assert.match(options.runId ?? '', /^[a-f0-9]{12}$/);
  const outputRoot = join(workspace, '.artifacts/owned-central-member-browser');
  const output = inside(outputRoot, options.output);
  assert.equal(dirname(output), outputRoot);
  assert.match(basename(output), /^[a-z0-9][a-z0-9-]{0,95}$/);
  const dirs = new PinnedDirectories();
  const bound = [];
  const read = (path, expected, privateInput = false) => {
    path = inside(workspace, path);
    const file = readPinnedFile(dirs, dirs.open(dirname(path)), basename(path));
    if (expected) assert.equal(sha(file.data), expected, 'Pinned Central input hash differs');
    if (privateInput) {
      assert.equal(file.identity.uid, process.geteuid());
      assert.equal(file.identity.mode & 0o077, 0);
    }
    bound.push({ path, sha256: sha(file.data), bytes: file.data.length });
    return JSON.parse(file.data);
  };
  const report = {
    contract: 'owned-central-member-browser-v1', status: 'FAILED', startedAt: new Date().toISOString(),
    nativeAcceptance: false, permissionAcceptance: false, fullM01Acceptance: false,
    identityOrHeaderInjection: false, modelWritesRequested: false, cases: [],
    source: { path: fileURLToPath(import.meta.url), sha256: sha(fs.readFileSync(fileURLToPath(import.meta.url))) },
  };
  let directory;
  let browser;
  try {
    directory = dirs.open(output, { create: true, exclusive: true });
    const launch = inside(join(workspace, '.artifacts/owned-native-modeldesign-launch'), options.launch);
    assert.equal(dirname(launch), join(workspace, '.artifacts/owned-native-modeldesign-launch'));
    const launchReport = read(join(launch, 'report.json'), options.launchSha256);
    assert.equal(launchReport.status, 'RUNNING-OWNED-FRONTEND-NOT-ACCEPTED');
    const state = read(join(launch, 'launch-state.private.json'), options.stateSha256, true);
    const input = read(launchReport.input.path, launchReport.input.sha256);
    assert.deepEqual(state.input, launchReport.input);
    assert.equal(input.ownedBackend.runId, options.runId);
    const deploymentPath = inside(join(workspace, '.artifacts/native-nonadmin-fixtures', options.runId), options.deployment);
    const deployment = read(deploymentPath, options.deploymentSha256, true);
    assert.equal(input.ownedBackend.deploymentInput.sha256, options.deploymentSha256);
    assert.equal(launchReport.deploymentInput.path, deploymentPath);
    assert.equal(deployment.runId, options.runId);
    const backendReport = read(join(dirname(deploymentPath), 'report.json'));
    assert.equal(backendReport.status, 'passed-owned-backend-http-transport-only');
    assert.equal(resolve(workspace, backendReport.deploymentInput.path), deploymentPath);
    assert.equal(backendReport.deploymentInput.sha256, options.deploymentSha256);
    const memberBinding = backendReport.modelInput?.centralMemberBinding;
    assert.equal(memberBinding?.contract, 'staged-native-central-member-binding-v1',
      'The complete backend member/session candidate is required');
    verifyCentralMemberLane({ deployment, input, memberBinding, backendReport });
    const stagedPath = resolve(workspace, backendReport.modelInput.stagedPath);
    assert.equal(stagedPath, join(dirname(deploymentPath), 'model-input'));
    const rebindMemberModel = () => verifyStagedCentralMemberModel({
      workspace, receiptPath: memberBinding.receipt.path, modelPath: stagedPath,
      modelContextOverlay: Boolean(memberBinding.modelContextOverlay),
    });
    assert.deepEqual(rebindMemberModel(), memberBinding);
    const memberReceipt = read(memberBinding.receipt.path, memberBinding.receipt.sha256);
    assert.equal(memberReceipt.contract, 'native-central-member-session-binding-candidate');
    const memberView = memberReceipt.outputs.filter(row => row.path === viewPath);
    assert.equal(memberView.length, 1);
    assert.equal(input.serviceCandidate?.file.sha256, memberView[0].sha256,
      'Frontend and backend must bind the same Central member GridView bytes');
    const manifest = read(input.ownedBackend.manifest.path, input.ownedBackend.manifest.sha256);
    const resources = read(input.ownedBackend.resources.path, input.ownedBackend.resources.sha256, true);
    const credentials = read(join(dirname(input.ownedBackend.manifest.path), 'credentials.private.json'), undefined, true);
    assert.equal(manifest.runId, options.runId);
    assert.equal(resources.runId, options.runId);
    const actor = manifest.users.find(user => user.loginname === options.actor);
    assert.ok(actor && ['editor', 'viewer', 'no-access'].includes(actor.role), 'A source-bound ordinary actor is required');
    const root = manifest.roots.find(value => value.rootId === actor.rootId);
    assert.ok(root && root.centerId === actor.centerId);
    report.runId = manifest.runId;
    report.actor = { loginname: actor.loginname, role: actor.role, centerId: actor.centerId };
    report.matrix = centralMemberBrowserMatrix(manifest);
    const specs = state.bridges.map(bridge => ({ bridge, spec: read(bridge.specPath, bridge.specSha256, true) }));
    const guard = fullMountedHash => {
      for (const file of bound) {
        const current = readPinnedFile(dirs, dirs.open(dirname(file.path)), basename(file.path));
        assert.equal(sha(current.data), file.sha256, 'Central browser input changed');
      }
      for (const { bridge, spec } of specs) {
        assert.equal(spec.runtime.deploymentPath, deploymentPath);
        verifyBridgeProcess(bridge.identity, bridge.specPath, bridge.specSha256);
        verifyOwnedBridgeRuntime({ workspace, directories: dirs, input,
          runtime: spec.runtime, frontendPins: spec.frontendPins, fullMountedHash });
      }
      if (fullMountedHash) assert.deepEqual(rebindMemberModel(), memberBinding);
      const inspection = spawnSync('docker', ['inspect', deployment.services.provider.containerId],
        { encoding: 'utf8', timeout: 30_000, maxBuffer: 4 * 1024 * 1024 });
      assert.equal(inspection.status, 0, 'Existing owned provider inspection failed');
      const containers = JSON.parse(inspection.stdout);
      assert.equal(containers.length, 1);
      const provider = containers[0];
      assert.equal(provider.Id, deployment.services.provider.containerId);
      assert.equal(provider.Config.Labels?.['aibiz.native-fixture.run'], options.runId);
      const mounts = provider.Mounts.filter(mount => mount.Destination === '/app/model');
      assert.equal(mounts.length, 1);
      assert.equal(mounts[0].Source, stagedPath);
      assert.equal(mounts[0].RW, false, 'Member backend model must be the exact read-only stage');
    };
    guard(true);
    const snapshot = createCentralMemberPhysicalSnapshot({
      manifest, resources, guard: () => guard(false),
    }, workspace);
    const app = input.applications.find(value => value.application === 'Central');
    assert.ok(app);
    const entry = centralMemberEntry(app.entry, actor.centerId);
    const origin = new URL(entry).origin;
    const require = createRequire(join(workspace, 'ibiz-app-hub/package.json'));
    browser = await launchChromium(require('playwright').chromium, { args: ['--no-sandbox'] });
    for (const locale of ['zh-CN', 'en-US']) for (const viewport of ['desktop', 'mobile']) {
      guard(false);
      const before = snapshot();
      const row = { locale, viewport, stages: {}, responses: [], errors: [], blocked: [], failedRequests: [],
        authenticationLifecycle: { loginSubmittedSequence: null }, memberResponses: [] };
      report.cases.push(row);
      const context = await browser.newContext({ locale, serviceWorkers: 'block',
        viewport: viewport === 'desktop' ? { width: 1440, height: 900 } : { width: 390, height: 844 } });
      const page = await context.newPage();
      page.setDefaultTimeout(20_000);
      await configureNativeBrowserLanguage(context, locale);
      let phase = 'pre-auth';
      let sequence = 0;
      const requests = new WeakMap();
      let appdata;
      const tracker = createBootstrapEvidenceTracker({ row, phase: () => phase, nextSequence: () => ++sequence });
      page.on('request', request => { requests.set(request, { phase, sequence: ++sequence }); tracker.requestStarted(request); });
      page.on('requestfinished', request => tracker.requestSettled(request));
      page.on('response', response => {
        const phaseAtResponse = phase;
        const responseSequence = ++sequence;
        tracker.track('response-evidence', async () => {
          const request = response.request();
          const url = new URL(response.url());
          const requested = requests.get(request);
          const headers = await request.allHeaders();
          const observation = { origin: url.origin, path: clean(url.pathname), status: response.status(),
            method: request.method(), phaseAtRequest: requested?.phase ?? 'unobserved', phaseAtResponse,
            requestSequence: requested?.sequence ?? null, responseSequence, authorizationPresent: Boolean(headers.authorization) };
          row.responses.push(observation);
          if (url.origin !== origin || response.status() !== 200) return;
          if ([`/api/${appId}/appdata`, memberPath].includes(url.pathname)) {
            const body = await response.body();
            const data = JSON.parse(body.toString('utf8'));
            observation.sha256 = sha(body);
            observation.applicationHeaders = { srforgid: headers.srforgid ?? null, srfsystemid: headers.srfsystemid ?? null,
              nativeIdentityHeaderNames: ['srfuserid', 'srfpersonid', 'srfdcid'].filter(key => Object.hasOwn(headers, key)) };
            if (url.pathname.endsWith('/appdata')) appdata = { status: 200, error: null, data, observation };
            else {
              assert.equal(request.method(), 'POST');
              assert.equal(observation.authorizationPresent, true);
              assert.equal(headers.srforgid, `${actor.centerId}_org`);
              assert.equal(headers.srfsystemid, 'ibizmodeling');
              row.memberResponses.push({ ...observation, records: verifyCentralMemberRows(data, actor, root) });
            }
          }
        });
      });
      page.on('pageerror', error => tracker.error('pageerror', error));
      page.on('console', message => { if (message.type() === 'error') tracker.error('console', new Error(message.text())); });
      page.on('requestfailed', request => {
        tracker.requestSettled(request);
        row.failedRequests.push({ path: clean(new URL(request.url()).pathname), method: request.method(),
          phase, failure: clean(request.failure()?.errorText ?? 'unknown') });
      });
      const screenshot = stage => page.screenshot({ path: join(output, `${locale}-${viewport}-${stage}.png`), fullPage: true });
      try {
        await context.route('**/*', route => tracker.route(route, async () => {
          const request = route.request();
          const url = new URL(request.url());
          if (phase !== 'closing' && url.origin === origin &&
              centralMemberRequestAllowed({ method: request.method(), path: url.pathname }, actor)) return route.continue();
          row.blocked.push({ origin: url.origin, path: clean(url.pathname), method: request.method(), phase });
          await route.abort('blockedbyclient');
        }));
        await retainBootstrapPageRoute({ page, tracker });
        await page.goto(entry, { waitUntil: 'domcontentloaded' });
        await page.locator('input[type="password"]').first().waitFor();
        await page.locator('input[type="text"]').first().fill(actor.loginname);
        await page.locator('input[type="password"]').first().fill(credentials.users[actor.loginname]);
        await waitForBootstrapLoginReady({ row, tracker });
        row.stages.login = { status: 'PASS', evidence: await captureNativeLogin(page, { entry: app.entry, applicationId: appId },
          () => { phase = 'login-submitted'; row.authenticationLifecycle.loginSubmittedSequence = ++sequence;
            return submitNativeLogin(page, locale); }) };
        phase = 'authenticated';
        await waitForNativeIndexReady(page, { application: 'Central', applicationId: appId, indexPath });
        await tracker.waitForQuiet();
        assert.ok(appdata, 'Normal browser login did not return application context');
        verifyModelingAppData(appdata, actor, { system: 'ibizmodeling', organization: `${actor.centerId}_org` });
        assert.equal(appdata.observation.authorizationPresent, true);
        row.stages.appdata = { status: 'PASS', sha256: appdata.observation.sha256,
          naturallyAuthenticatedAppdata: true, applicationContextVerified: true };
        const metadata = {};
        for (const [name, path] of Object.entries({ view: viewPath,
          entity: 'PSSYSAPPS/Central/PSAPPDATAENTITIES/PSDevSln.json', service: 'PSSYSSERVICEAPIS/ModelAPI.json' })) {
          const response = await context.request.get(`${origin}/api/${appId}/remotemodel/${path}`);
          assert.equal(response.status(), 200);
          assert.match(response.headers()['content-type'] ?? '', /^application\/json(?:;|$)/i);
          const bytes = await response.body();
          metadata[name] = JSON.parse(bytes);
          row.stages.metadata ??= { status: 'FAIL', files: [] };
          row.stages.metadata.files.push({ path, sha256: sha(bytes) });
          if (name === 'view') assert.equal(sha(bytes), memberView[0].sha256, 'Served Central GridView differs from both candidates');
        }
        const expected = inspectCentralNavigationRequest(metadata.entity, entry, metadata.view);
        assert.equal(expected.path, memberPath);
        assert.equal(expected.method, 'POST');
        row.stages.metadata.service = inspectCentralNavigationService(metadata.service, metadata.entity, expected);
        row.stages.metadata.status = 'PASS';
        const menu = await page.evaluate(collectCentralMenuTarget);
        await page.locator(verifyCentralMenuTarget(menu)).click();
        await page.waitForURL(/psdevcentercentraltreeexpview/);
        await tracker.waitForQuiet();
        let state = await page.evaluate(collectCentralMemberDom);
        assert.ok(state.tree?.nodeSelector, 'The native all-schemes tree node must resolve uniquely');
        await page.locator(state.tree.nodeSelector).click();
        await tracker.waitForQuiet();
        assert.ok(row.memberResponses.length, 'Normal UI did not issue the exact authenticated member dataset');
        const records = row.memberResponses.at(-1).records;
        state = await pollDom(page, records, actor);
        row.stages.navigation = { status: 'PASS', operation: 'ordinary-menu-and-all-schemes-tree-click', menu, evidence: state };
        if (records.length) {
          await page.locator(state.grid.rows[0].selector).getByText(records[0].name, { exact: true }).click();
          state = await pollDom(page, records, actor, true);
        }
        row.stages.selection = { status: 'PASS', operation: records.length ? 'ordinary-grid-row-click' : 'verified-no-access-empty-grid',
          evidence: state };
        await screenshot('selected');
        const responseCount = row.memberResponses.length;
        await page.reload({ waitUntil: 'domcontentloaded' });
        await waitForNativeIndexReady(page, { application: 'Central', applicationId: appId, indexPath });
        await tracker.waitForQuiet();
        assert.ok(row.memberResponses.length > responseCount, 'Reload did not perform a fresh member read');
        row.stages.reload = { status: 'PASS', evidence: await pollDom(page, row.memberResponses.at(-1).records, actor) };
        await screenshot('reloaded');
      } catch (error) {
        row.error = clean(error.message);
        if (error.evidence) row.failureEvidence = error.evidence;
        try { await screenshot('failure'); } catch (failure) { tracker.error('failure-screenshot', failure); }
      } finally {
        row.teardown = await finishBootstrapContext({ context, tracker, setPhase: value => { phase = value; } });
        try {
          const after = snapshot();
          row.stages.physicalSnapshot = { status: 'FAIL', beforeSha256: sha(json(before)), afterSha256: sha(json(after)) };
          assert.deepEqual(after, before, 'Central read-only UI changed physical model state');
          row.stages.physicalSnapshot.status = 'PASS';
        } catch (error) { row.errors.push({ type: 'physical-snapshot', message: clean(error.message) }); }
        row.summary = summarizeCentralMemberCase(row, origin);
        row.status = row.summary.status;
        report.matrix.find(cell => cell.actor === actor.loginname && cell.locale === locale && cell.viewport === viewport).status = row.status;
        dirs.write(directory, `${locale}-${viewport}.private.json`, json(row));
        console.log(JSON.stringify({ locale, viewport, status: row.status, blockers: row.summary.blockers }));
      }
    }
    guard(true);
    if (report.cases.length === 4 && report.cases.every(row => row.status.startsWith('OBSERVED'))) {
      report.status = 'OBSERVED-CENTRAL-MEMBER-UI-NOT-FULL-M01-ACCEPTANCE';
    }
  } catch (error) { report.error = clean(error.message); }
  finally {
    try { await browser?.close(); } catch (error) { report.error = clean(error.message); report.status = 'FAILED'; }
    report.finishedAt = new Date().toISOString();
    report.inputs = bound;
    if (directory) dirs.write(directory, 'report.private.json', json(report));
    dirs.close();
  }
  if (!report.status.startsWith('OBSERVED')) process.exitCode = 1;
  return report;
}

export async function main(argv = process.argv.slice(2)) {
  const { values } = parseArgs({ args: argv, options: {
    'run-readonly-browser': { type: 'boolean' }, launch: { type: 'string' },
    'launch-sha256': { type: 'string' }, 'state-sha256': { type: 'string' },
    deployment: { type: 'string' }, 'deployment-sha256': { type: 'string' },
    'run-id': { type: 'string' }, actor: { type: 'string' }, output: { type: 'string' },
    'current-shared': { type: 'boolean' }, entry: { type: 'string' }, credentials: { type: 'string' },
    'private-candidate': { type: 'string' }, 'candidate-sha256': { type: 'string' },
    locale: { type: 'string' }, viewport: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  } });
  if (values.help) {
    console.log('Owned Central member UI: --run-readonly-browser --launch DIR --launch-sha256 SHA ' +
      '--state-sha256 SHA --deployment PRIVATE_JSON --deployment-sha256 SHA --run-id ID --actor LOGIN --output NEW_DIR');
    console.log('Current Central: --current-shared --entry http://127.0.0.1:32008/central/ ' +
      '--run-readonly-browser --credentials PRIVATE_JSON --locale zh-CN --viewport desktop --output NEW_DIR');
    console.log('Private Central: --private-candidate DIR --candidate-sha256 SHA ' +
      '--run-readonly-browser --credentials PRIVATE_JSON --locale zh-CN --viewport desktop --output NEW_DIR');
    return 0;
  }
  if (values['current-shared'] || values['private-candidate']) {
    assert.ok(!(values['current-shared'] && values['private-candidate']), 'Select exactly one runtime lane');
    const report = await runCurrentSharedCentralBrowser({ runReadonlyBrowser: values['run-readonly-browser'],
      entry: values.entry, credentials: values.credentials, locale: values.locale,
      candidate: values['private-candidate'], candidateSha256: values['candidate-sha256'],
      viewport: values.viewport, output: values.output });
    console.log(JSON.stringify({ status: report.status, loginAttempts: report.loginAttempts,
      sessionCount: report.sessionCount, output: values.output, fullM01Acceptance: false }));
    return report.status.startsWith('OBSERVED') ? 0 : 1;
  }
  const report = await runOwnedCentralMemberBrowser({
    runReadonlyBrowser: values['run-readonly-browser'], launch: values.launch, launchSha256: values['launch-sha256'],
    stateSha256: values['state-sha256'], deployment: values.deployment, deploymentSha256: values['deployment-sha256'],
    runId: values['run-id'], actor: values.actor, output: values.output,
  });
  console.log(JSON.stringify({ status: report.status, cases: report.cases.length, output: values.output }));
  return report.status.startsWith('OBSERVED') ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(code => { process.exitCode = code; }).catch(error => {
    console.error(clean(error.message)); process.exitCode = 1;
  });
}
