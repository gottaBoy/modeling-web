import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import {
  candidateEntry, centralCandidateEnvironment, centralCandidateHtml,
  centralAppdataRoutePlan, serveCentralCandidate, verifyCentralCandidate,
} from '../scripts/native-central-candidate.mjs';

const artifacts = path.resolve(import.meta.dirname, '../../../.artifacts');
const sha = value => createHash('sha256').update(value).digest('hex');

test('private Central entries require a separate loopback origin and a bare native path', () => {
  assert.equal(candidateEntry('http://127.0.0.1:43218/central/'), 'http://127.0.0.1:43218/central/');
  for (const entry of [
    'http://127.0.0.1:32008/central/', 'https://127.0.0.1:43218/central/',
    'http://localhost:43218/central/', 'http://127.0.0.1:43218/central/#/psdevcenterid=demo',
    'http://127.0.0.1:43218/central/?orgid=guessed', 'http://user:secret@127.0.0.1:43218/central/',
  ]) assert.throws(() => candidateEntry(entry));
});

test('inherited environment retains native settings and makes only the plugin base relative', () => {
  const source = 'window.Environment = { "nativeModelApp": "Central", "isLocalModel": true };';
  const result = centralCandidateEnvironment(source);
  assert.ok(result.startsWith(source));
  assert.ok(result.endsWith("Object.assign(window.Environment, { pluginBaseUrl: './plugins' });\n"));
  assert.doesNotMatch(result, /srfuserid|srforgid|anonymousUser|anonymousPwd|requireOrganizationContext/);
  assert.throws(() => centralCandidateEnvironment('window.Environment = {}'));
});

test('native HTML executes its real SystemJS entry while preserving the actual import map', () => {
  const html = '<!doctype html><html><head>' +
    '<link rel="stylesheet" href="/assets/css/app-loading.css">' +
    '<script type="systemjs-importmap" src="./extras/json/system-import.json"></script>' +
    '<script type="module" src="./assets/index-modern.js"></script>' +
    '</head><body><script nomodule src="./assets/polyfills.js"></script>' +
    '<script nomodule id="vite-legacy-entry" data-src="./assets/index-legacy.js">System.import("real")</script>' +
    '</body></html>';
  const result = centralCandidateHtml(html);
  assert.doesNotMatch(result, /type="module"|nomodule|index-modern/);
  assert.match(result, /systemjs-importmap/);
  assert.match(result, /data-src="\.\/assets\/index-legacy\.js"/);
  assert.match(result, /System.import\("real"\)/);
  assert.match(result, /href="\.\/assets\/css\/app-loading\.css"/);
  assert.throws(() => centralCandidateHtml('<html><head></head></html>'));
});

test('native appdata route repair requires a witnessed standalone route and preserves native browser identity', () => {
  const template = fs.readFileSync(new URL('../../nginx-native.conf', import.meta.url), 'utf8');
  const startScript = fs.readFileSync(new URL('../../start.sh', import.meta.url), 'utf8');
  const mountedTemplate = template.replace(
    'rewrite ^ /appdata break;\n        proxy_pass nativeappdataupstream;',
    'rewrite ^ /appdata break;\n        proxy_pass $native_uaa;',
  );
  assert.notEqual(mountedTemplate, template);
  const live = mountedTemplate.replaceAll('nativeappcode', 'central')
    .replaceAll('nativeapicode', 'ibizmodeling__central').replaceAll('nativeappmodel', 'Central');
  const plan = centralAppdataRoutePlan({ live, mountedTemplate, template, startScript });
  assert.equal(plan.browserPath, '/api/ibizmodeling__central/appdata');
  assert.deepEqual(plan.after, { variable: '$native_auth', origin: 'http://127.0.0.1:30000',
    service: 'ibiz-ebsx-allinone:30000', path: '/appdata' });
  assert.equal(plan.organizationSource, 'unchanged-normal-browser-header');
  assert.equal(plan.sharedDeploymentModified, false);
  assert.equal(plan.otherPaths, 'unchanged-shared-native-proxy');
  for (const changed of [
    { live: live.replace('proxy_pass $native_uaa;', 'proxy_pass $native_auth;') },
    { live: `${live}\nlocation = /api/ibizmodeling__central/appdata {}` },
    { template: template.replace(
      'rewrite ^ /appdata break;', 'proxy_set_header srfuserid guessed;\n        rewrite ^ /appdata break;') },
    { mountedTemplate: `${mountedTemplate}\n# unbound-input` },
    { startScript: '' },
  ]) assert.throws(() => centralAppdataRoutePlan({ live, mountedTemplate, template, startScript, ...changed }));
  const choice = [...startScript.matchAll(/  case "\$NATIVE_MODEL_APP" in\n[\s\S]*?\n  esac/g)]
    .map(match => match[0]).find(source => source.includes('native_appdata_upstream='));
  assert.ok(choice);
  for (const [application, expected] of [['Central', '$native_auth'], ['ModelDesign', '$native_uaa']]) {
    const selected = execFileSync('sh', ['-eu', '-c', `${choice}\nprintf '%s' "$native_appdata_upstream"`], {
      env: { ...process.env, NATIVE_MODEL_APP: application }, encoding: 'utf8',
    });
    assert.equal(selected, expected);
  }
  assert.equal(plan.modelDesignPolicy, 'preserve-existing-standalone-uaa-appdata-and-native-root-context-path');
});

test('sealed candidate rejects changed files and serves static bytes without accepting business writes', async () => {
  const root = fs.mkdtempSync(path.join(artifacts, 'm01-candidate-unit-'));
  const html = '<html>Private native candidate</html>';
  fs.mkdirSync(path.join(root, 'overlay'));
  fs.writeFileSync(path.join(root, 'overlay/index.html'), html);
  const manifest = JSON.stringify({
    contract: 'native-central-private-candidate-v1', status: 'PREPARED-NOT-PUBLISHED',
    upstream: 'http://127.0.0.1:32008', sharedDistUnchanged: true, functionalAcceptance: false,
    files: [{ path: 'index.html', sha256: sha(html) }],
  });
  fs.writeFileSync(path.join(root, 'central-candidate.private.json'), manifest);
  let server;
  try {
    assert.throws(() => verifyCentralCandidate(root, '0'.repeat(64)));
    assert.equal(verifyCentralCandidate(root, sha(manifest)).sha256, sha(manifest));
    server = await serveCentralCandidate(root, sha(manifest));
    const response = await fetch(server.entry);
    assert.equal(response.status, 200);
    assert.equal(await response.text(), html);
    const health = await (await fetch(new URL('/__central_candidate', server.entry))).json();
    assert.equal(health.manifestSha256, sha(manifest));
    const rejected = await fetch(new URL('/api/ibizmodeling__central/psdevslns', server.entry), {
      method: 'POST', body: '{"role":"admin"}',
    });
    assert.equal(rejected.status, 403);
    fs.writeFileSync(path.join(root, 'overlay/index.html'), 'changed');
    assert.throws(() => verifyCentralCandidate(root, sha(manifest)));
    const changed = await fetch(server.entry);
    assert.equal(changed.status, 403);
  } finally {
    await server?.close();
    const receipt = JSON.parse(fs.readFileSync(path.join(root, 'central-candidate-server.private.json')));
    assert.equal(receipt.closed, true);
    assert.equal(receipt.requests.some(row => row.source === 'unchanged-native-api-proxy'), false);
    fs.rmSync(root, { recursive: true });
  }
});
