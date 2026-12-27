#!/usr/bin/env node
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer, request as httpRequest } from 'node:http';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { spawnSync } from 'node:child_process';
import { currentCentralReadRequest } from '../../../scripts/owned-central-member-http.mjs';
import { languageSourceInventory } from '../../../scripts/prepare-plm-language-runtime-candidate.mjs';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workspace = path.resolve(app, '../..');
const artifacts = path.join(workspace, '.artifacts');
const require = createRequire(path.join(app, 'package.json'));
const vueRequire = createRequire(require.resolve('vue'));
const parseHtml = vueRequire('@vue/compiler-dom').parse;
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const json = value => `${JSON.stringify(value, null, 2)}\n`;
const upstream = 'http://127.0.0.1:32008';
const prefix = '/central/';
const appdataPath = '/api/ibizmodeling__central/appdata';
const nativeAuth = 'http://127.0.0.1:30000';

function exactAppdataBlock(source, application) {
  const location = `location = /api/${application}/appdata {`;
  assert.equal(source.split(location).length, 2, 'Exactly one native appdata location must exist');
  const block = source.slice(source.indexOf(location) + location.length).split('}')[0];
  assert.ok(!block.includes('{'));
  assert.ok(block.includes('rewrite ^ /appdata break;'));
  assert.ok(block.includes('proxy_set_header srfsystemid ibizmodeling;'));
  assert.ok(block.includes('proxy_set_header Authorization $http_authorization;'));
  assert.doesNotMatch(block, /proxy_set_header\s+(?:srfuserid|srfpersonid|srfdcid|srforgid)\s+/);
  return block;
}

export function centralAppdataRoutePlan({ live, mountedTemplate, template, startScript }) {
  assert.ok(live.includes('set $native_auth http://ibiz-ebsx-allinone:30000;'));
  assert.ok(live.includes('set $native_uaa http://ibizlab-uaa-api:32666;'));
  assert.ok(exactAppdataBlock(live, 'ibizmodeling__central').includes('proxy_pass $native_uaa;'));
  assert.equal(template.split('nativeappdataupstream').length, 2);
  assert.ok(exactAppdataBlock(template.replace('nativeappdataupstream', '$native_auth'), 'nativeapicode')
    .includes('proxy_pass $native_auth;'));
  assert.ok(exactAppdataBlock(template.replace('nativeappdataupstream', '$native_uaa'), 'nativeapicode')
    .includes('proxy_pass $native_uaa;'));
  assert.equal(live, mountedTemplate.replaceAll('nativeappcode', 'central')
    .replaceAll('nativeapicode', 'ibizmodeling__central').replaceAll('nativeappmodel', 'Central')
    .replaceAll('appcode', 'central'), 'Actual generated Nginx must match the mounted historical template');
  assert.ok(startScript.includes('cp /opt/aibiz/nginx-native.conf /etc/nginx/conf.d/nginx.conf'));
  assert.ok(startScript.includes("Central) native_appdata_upstream='$native_auth' ;;"));
  assert.ok(startScript.includes("ModelDesign) native_appdata_upstream='$native_uaa' ;;"));
  assert.ok(startScript.includes('-e "s#nativeappdataupstream#${native_appdata_upstream}#g"'));
  return { contract: 'native-central-exact-appdata-route-repair-v1',
    method: ['GET', 'HEAD'], browserPath: appdataPath, before: { variable: '$native_uaa',
      service: 'ibizlab-uaa-api:32666', path: '/appdata' },
    after: { variable: '$native_auth', origin: nativeAuth, service: 'ibiz-ebsx-allinone:30000', path: '/appdata' },
    srfsystemid: 'ibizmodeling', organizationSource: 'unchanged-normal-browser-header',
    modelDesignPolicy: 'preserve-existing-standalone-uaa-appdata-and-native-root-context-path',
    otherPaths: 'unchanged-shared-native-proxy', sharedDeploymentModified: false,
    recovery: 'Close the private server; no shared configuration was replaced. The original tracked template is sealed for review.' };
}

function captureAppdataRoutePlan(output) {
  const inspect = spawnSync('docker', ['inspect', 'compose-modelingweb-candidate-central-1'], {
    encoding: 'utf8', timeout: 15_000, maxBuffer: 2 * 1024 * 1024,
  });
  assert.equal(inspect.status, 0);
  const [container] = JSON.parse(inspect.stdout);
  const mount = container.Mounts.find(item => item.Destination === '/opt/aibiz/nginx-native.conf');
  assert.ok(mount && mount.Type === 'bind' && mount.RW === false);
  assert.ok(mount.Source.startsWith(`${artifacts}/native-ai-code-runtime-assets/`));
  const mountedTemplate = fs.readFileSync(mount.Source, 'utf8');
  const execute = args => {
    const result = spawnSync('docker', ['exec', container.Id, ...args], {
      encoding: 'utf8', timeout: 15_000, maxBuffer: 2 * 1024 * 1024,
    });
    assert.equal(result.status, 0, 'Read-only live Nginx witness failed');
    return result.stdout;
  };
  const live = execute(['cat', '/etc/nginx/conf.d/nginx.conf']);
  const dump = execute(['nginx', '-T']);
  assert.ok(dump.includes(live));
  const templateFile = path.resolve(app, '../nginx-native.conf');
  const startFile = path.resolve(app, '../start.sh');
  const template = fs.readFileSync(templateFile, 'utf8');
  const startScript = fs.readFileSync(startFile, 'utf8');
  const plan = centralAppdataRoutePlan({ live, mountedTemplate, template, startScript });
  const original = spawnSync('git', ['show', 'HEAD:nginx-native.conf'], { cwd: path.resolve(app, '..'), encoding: 'utf8' });
  assert.equal(original.status, 0);
  assert.equal(original.stdout.replace('proxy_pass $native_uaa;', 'proxy_pass nativeappdataupstream;'), template,
    'The tracked route repair must change only the existing appdata upstream placeholder');
  write(output, 'rollback/nginx-native.conf', original.stdout);
  const originalStart = spawnSync('git', ['show', 'HEAD:start.sh'], { cwd: path.resolve(app, '..'), encoding: 'utf8' });
  assert.equal(originalStart.status, 0);
  write(output, 'rollback/start.sh', originalStart.stdout);
  write(output, 'route-witness/live-generated-nginx.private.conf', live);
  write(output, 'route-witness/live-nginx-T.private.conf', dump);
  write(output, 'route-witness/mounted-nginx.private.conf', mountedTemplate);
  write(output, 'route-witness/repaired-nginx-source.private.conf', template);
  return { ...plan, containerId: container.Id, liveGeneratedSha256: sha(live), liveDumpSha256: sha(dump),
    mountedSource: { path: mount.Source, sha256: sha(mountedTemplate) },
    startSource: { path: startFile, sha256: sha(startScript) },
    repairedTemplate: { path: templateFile, sha256: sha(template) } };
}

function write(root, relative, bytes) {
  assert.ok(relative && !path.isAbsolute(relative) && !relative.split('/').includes('..'));
  const filename = path.join(root, relative);
  fs.mkdirSync(path.dirname(filename), { recursive: true, mode: 0o700 });
  const fd = fs.openSync(filename, 'wx', 0o600);
  try { fs.writeFileSync(fd, bytes); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  return { path: relative, bytes: Buffer.byteLength(bytes), sha256: sha(bytes) };
}

function inventory(root, prefix = '') {
  return fs.readdirSync(path.join(root, prefix), { withFileTypes: true }).flatMap(entry => {
    assert.ok(!entry.isSymbolicLink(), `Unexpected candidate symlink: ${entry.name}`);
    const relative = path.posix.join(prefix, entry.name);
    if (entry.isDirectory()) return inventory(root, relative);
    assert.ok(entry.isFile());
    const bytes = fs.readFileSync(path.join(root, relative));
    return [{ path: relative, bytes: bytes.length, sha256: sha(bytes) }];
  }).sort((left, right) => left.path.localeCompare(right.path));
}

export function candidateEntry(entry) {
  const value = new URL(entry);
  assert.match(value.origin, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.notEqual(value.origin, upstream, 'The unrepaired shared deployment is not a private candidate');
  assert.equal(value.pathname, prefix);
  assert.equal(value.username + value.password + value.search + value.hash, '');
  return value.href;
}

export function centralCandidateEnvironment(source) {
  assert.equal(typeof source, 'string');
  assert.ok(source.includes('"nativeModelApp": "Central"'), 'Only the actual native Central environment can be inherited');
  return `${source}\nObject.assign(window.Environment, { pluginBaseUrl: './plugins' });\n`;
}

export function centralCandidateHtml(html) {
  const replacements = [];
  let legacyEntries = 0;
  const visit = node => {
    let removed = false;
    if (node.type === 1 && node.tag === 'script') {
      const attribute = name => node.props.find(prop => prop.type === 6 && prop.name === name);
      if (attribute('id')?.value?.content === 'vite-legacy-entry') legacyEntries++;
      if (attribute('type')?.value?.content === 'module') {
        replacements.push({ start: node.loc.start.offset, end: node.loc.end.offset, value: '' });
        removed = true;
      } else if (attribute('nomodule')) {
        const location = attribute('nomodule').loc;
        replacements.push({ start: location.start.offset, end: location.end.offset, value: '' });
      }
    }
    if (node.type === 1 && !removed) {
      for (const prop of node.props.filter(prop => prop.type === 6 && ['src', 'href'].includes(prop.name))) {
        const value = prop.value?.content;
        if (value?.startsWith('/') && !value.startsWith('//')) {
          assert.ok(!value.split('/').includes('..'));
          replacements.push({ start: prop.value.loc.start.offset, end: prop.value.loc.end.offset,
            value: JSON.stringify(`.${value}`) });
        }
      }
    }
    for (const child of node.children ?? []) visit(child);
  };
  visit(parseHtml(html, { onError(error) {
    if (error.code === 11 && /^<!doctype/i.test(html.slice(error.loc.start.offset))) return;
    throw error;
  } }));
  assert.equal(legacyEntries, 1, 'The native candidate requires its actual Vite legacy entry');
  for (const replacement of replacements.sort((left, right) => right.start - left.start)) {
    html = html.slice(0, replacement.start) + replacement.value + html.slice(replacement.end);
  }
  return html;
}

export async function prepareCentralCandidate({ output, framework, frameworkSha256, repairAppdataRoute = false }) {
  assert.equal(typeof repairAppdataRoute, 'boolean');
  assert.equal(fs.realpathSync(path.dirname(output)), artifacts);
  assert.match(frameworkSha256 ?? '', /^[a-f0-9]{64}$/);
  framework = fs.realpathSync(framework);
  assert.ok(framework.startsWith(`${artifacts}/`));
  const frameworkFile = path.join(framework, 'language-runtime-candidate.private.json');
  const frameworkBytes = fs.readFileSync(frameworkFile);
  assert.equal(sha(frameworkBytes), frameworkSha256);
  const sourceFramework = JSON.parse(frameworkBytes);
  assert.equal(sourceFramework.status, 'PREPARED-NOT-PUBLISHED');
  assert.equal(sourceFramework.originalPackageDistsUnchanged, true);
  assert.equal(sourceFramework.sharedApplicationDistUnchanged, true);
  fs.mkdirSync(output, { mode: 0o700 });
  const appdataRoutePlan = repairAppdataRoute ? captureAppdataRoutePlan(output) : undefined;
  const before = languageSourceInventory(path.join(app, 'src'));
  const sharedDist = inventory(path.join(app, 'dist'));
  for (const record of before) {
    write(path.join(output, 'source'), record.path, fs.readFileSync(path.join(app, 'src', record.path)));
  }
  write(output, 'executed-preparer.private.mjs', fs.readFileSync(fileURLToPath(import.meta.url)));
  const vite = await import(pathToFileURL(path.join(path.dirname(require.resolve('vite/package.json')), 'dist/node/index.js')));
  const loaded = await vite.loadConfigFromFile({ command: 'build', mode: 'production' }, path.join(app, 'vite.config.ts'));
  assert.ok(loaded?.config);
  const plugins = loaded.config.plugins.flat(Infinity).filter(plugin =>
    plugin && !plugin.name?.startsWith('iBizSys:') && plugin.name !== 'ibiz:local-documentation');
  assert.ok(plugins.some(plugin => plugin.name?.startsWith('vite:legacy')));
  await vite.build({
    ...loaded.config, configFile: false, root: app, publicDir: false, plugins,
    cacheDir: path.join(output, 'cache'), logLevel: 'warn',
    build: { ...loaded.config.build, outDir: path.join(output, 'host'), emptyOutDir: false },
  });
  assert.deepEqual(languageSourceInventory(path.join(app, 'src')), before, 'Host source changed during build');
  assert.deepEqual(inventory(path.join(app, 'dist')), sharedDist, 'Shared Modeling application dist changed');
  const overlay = path.join(output, 'overlay');
  fs.mkdirSync(overlay, { mode: 0o700 });
  const files = [];
  for (const record of inventory(path.join(output, 'host'))) {
    const bytes = fs.readFileSync(path.join(output, 'host', record.path));
    files.push(write(overlay, record.path, record.path === 'index.html' ? centralCandidateHtml(bytes.toString()) : bytes));
  }
  for (const record of sourceFramework.files.filter(item => item.path.startsWith('extras/js/'))) {
    const bytes = fs.readFileSync(path.join(framework, 'overlay', record.path));
    assert.equal(sha(bytes), record.sha256);
    files.push(write(overlay, record.path, bytes));
  }
  const sealedUpstream = async relative => {
    const response = await fetch(`${upstream}${prefix}${relative}`, { signal: AbortSignal.timeout(20_000) });
    assert.equal(response.status, 200);
    const bytes = Buffer.from(await response.arrayBuffer());
    const record = write(path.join(output, 'inherited'), relative, bytes);
    return { bytes, record };
  };
  const environment = await sealedUpstream('environments/environment.js');
  files.push(write(overlay, 'environments/environment.js', centralCandidateEnvironment(environment.bytes.toString())));
  const originalMap = await sealedUpstream('extras/json/system-import.json');
  const map = JSON.parse(originalMap.bytes.toString());
  for (const name of ['runtime', 'vue3-components']) {
    map.imports[`@ibiz-template/${name}`] =
      `../js/@ibiz-template/${name}/language-${sourceFramework.revision}/index.system.min.js`;
  }
  map.styles['@ibiz-template/vue3-components'] =
    `../js/@ibiz-template/vue3-components/language-${sourceFramework.revision}/index.min.css`;
  files.push(write(overlay, 'extras/json/system-import.json', json(map)));
  const absoluteAssets = (sourceFramework.absoluteAssets ?? []).map(asset => {
    assert.ok(['/assets/images/login-header.png', '/assets/images/login-avatar.png'].includes(asset.urlPath));
    const bytes = fs.readFileSync(path.join(framework, asset.cachePath));
    assert.equal(sha(bytes), asset.sha256);
    const cached = write(output, asset.cachePath, bytes);
    return { ...asset, ...cached };
  });
  const report = {
    contract: 'native-central-private-candidate-v1', status: 'PREPARED-NOT-PUBLISHED',
    upstream, prefix, framework: { path: frameworkFile, sha256: frameworkSha256, revision: sourceFramework.revision },
    source: before, files, absoluteAssets, ...(appdataRoutePlan ? { appdataRoutePlan } : {}),
    inherited: [environment.record, originalMap.record],
    hostConfiguration: { path: 'modelingweb/app/vite.config.ts', sha256: sha(fs.readFileSync(path.join(app, 'vite.config.ts'))) },
    preparerSha256: sha(fs.readFileSync(fileURLToPath(import.meta.url))),
    sharedDistUnchanged: true, functionalAcceptance: false,
    preparedAt: new Date().toISOString(),
  };
  write(output, 'central-candidate.private.json', json(report));
  return report;
}

export function verifyCentralCandidate(directory, expectedSha256) {
  const root = fs.realpathSync(directory);
  assert.ok(root.startsWith(`${artifacts}/`));
  assert.match(expectedSha256 ?? '', /^[a-f0-9]{64}$/);
  const bytes = fs.readFileSync(path.join(root, 'central-candidate.private.json'));
  assert.equal(sha(bytes), expectedSha256);
  const report = JSON.parse(bytes);
  assert.equal(report.contract, 'native-central-private-candidate-v1');
  assert.equal(report.status, 'PREPARED-NOT-PUBLISHED');
  assert.equal(report.upstream, upstream);
  assert.equal(report.sharedDistUnchanged, true);
  assert.equal(report.functionalAcceptance, false);
  for (const record of report.files) {
    assert.ok(record.path && !path.isAbsolute(record.path) && !record.path.split('/').includes('..'));
    const filename = path.join(root, 'overlay', record.path);
    assert.equal(fs.realpathSync(filename), filename);
    assert.equal(sha(fs.readFileSync(filename)), record.sha256, `Candidate bytes changed: ${record.path}`);
  }
  for (const asset of report.absoluteAssets ?? []) {
    assert.ok(['/assets/images/login-header.png', '/assets/images/login-avatar.png'].includes(asset.urlPath));
    assert.equal(sha(fs.readFileSync(path.join(root, asset.cachePath))), asset.sha256);
  }
  if (report.appdataRoutePlan) {
    const plan = report.appdataRoutePlan;
    assert.equal(plan.contract, 'native-central-exact-appdata-route-repair-v1');
    assert.equal(plan.browserPath, appdataPath);
    assert.equal(plan.after.origin, nativeAuth);
    assert.equal(plan.after.path, '/appdata');
    assert.equal(plan.sharedDeploymentModified, false);
    for (const input of [plan.mountedSource, plan.startSource, plan.repairedTemplate]) {
      assert.equal(sha(fs.readFileSync(input.path)), input.sha256, 'An appdata route input changed');
    }
  }
  return { root, report, sha256: expectedSha256 };
}

export async function serveCentralCandidate(directory, expectedSha256, { evidenceOutput } = {}) {
  const { root, report } = verifyCentralCandidate(directory, expectedSha256);
  const evidenceRoot = evidenceOutput ? fs.realpathSync(evidenceOutput) : root;
  assert.ok(evidenceRoot.startsWith(`${artifacts}/`));
  const executedSource = fs.readFileSync(fileURLToPath(import.meta.url));
  write(evidenceRoot, 'central-candidate-server-source.private.mjs', executedSource);
  const files = new Map(report.files.map(record => [record.path, record]));
  const requests = [], errors = [];
  const materializing = new Map();
  let entry;
  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://private.invalid');
      assert.ok(request.url.startsWith('/') && !request.url.startsWith('//') && !/[%\\]/.test(url.pathname));
      assert.equal(request.headers.host, new URL(entry).host);
      if (request.headers.origin) assert.equal(request.headers.origin, new URL(entry).origin);
      if (url.pathname === '/__central_candidate') {
        assert.equal(request.method, 'GET');
        response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        return response.end(json({ contract: report.contract, manifestSha256: expectedSha256, entry }));
      }
      const absolute = report.absoluteAssets?.find(asset => asset.urlPath === url.pathname);
      if (absolute && ['GET', 'HEAD'].includes(request.method)) {
        const bytes = fs.readFileSync(path.join(root, absolute.cachePath));
        assert.equal(sha(bytes), absolute.sha256);
        response.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' });
        response.end(request.method === 'HEAD' ? undefined : bytes);
        requests.push({ path: url.pathname, status: 200, sha256: absolute.sha256, source: 'sealed-exact-absolute-asset' });
        return;
      }
      assert.ok(currentCentralReadRequest({ origin: upstream, method: request.method, pathname: url.pathname }, upstream),
        `Candidate rejects this request: ${request.method} ${url.pathname}`);
      if (url.pathname.startsWith('/api/ibizmodeling__central/')) {
        const repairedAppdata = report.appdataRoutePlan && url.pathname === appdataPath;
        const target = repairedAppdata ? `${nativeAuth}/appdata${url.search}` : `${upstream}${url.pathname}${url.search}`;
        if (repairedAppdata) assert.equal(request.headers.srfsystemid, 'ibizmodeling');
        const forwarded = httpRequest(target, {
          method: request.method, headers: { ...request.headers, host: new URL(target).host }, timeout: 30_000,
        }, incoming => {
          response.writeHead(incoming.statusCode, incoming.headers);
          incoming.pipe(response);
          requests.push({ source: repairedAppdata ? 'planned-exact-native-appdata-upstream-repair' : 'unchanged-native-api-proxy',
            method: request.method, path: url.pathname, upstreamOrigin: new URL(target).origin,
            upstreamPath: new URL(target).pathname, status: incoming.statusCode });
        });
        forwarded.on('timeout', () => forwarded.destroy(new Error('Native API timeout')));
        forwarded.on('error', error => {
          errors.push({ path: url.pathname, message: error.message });
          if (!response.headersSent) response.writeHead(502);
          response.end();
        });
        request.pipe(forwarded);
        return;
      }
      assert.ok(url.pathname.startsWith(prefix));
      const relative = url.pathname === prefix ? 'index.html' : url.pathname.slice(prefix.length);
      assert.ok(relative && !relative.split('/').includes('..'));
      let record = files.get(relative), bytes;
      if (record) {
        bytes = fs.readFileSync(path.join(root, 'overlay', relative));
        assert.equal(sha(bytes), record.sha256);
      } else {
        if (!materializing.has(relative)) materializing.set(relative, (async () => {
          const inherited = await fetch(`${upstream}${prefix}${relative}`, { signal: AbortSignal.timeout(20_000) });
          const contents = Buffer.from(await inherited.arrayBuffer());
          const record = write(path.join(evidenceRoot, 'runtime-inherited'), relative, contents);
          return { bytes: contents, record, status: inherited.status, type: inherited.headers.get('content-type') };
        })());
        const inherited = await materializing.get(relative);
        response.writeHead(inherited.status, { 'Content-Type': inherited.type ?? 'application/octet-stream',
          'Cache-Control': 'no-store' });
        response.end(request.method === 'HEAD' ? undefined : inherited.bytes);
        requests.push({ path: url.pathname, status: inherited.status, ...inherited.record, source: 'unchanged-live-static-bytes' });
        return;
      }
      const mime = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html',
        '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
      response.writeHead(200, { 'Content-Type': mime[path.extname(relative)] ?? 'application/octet-stream',
        'Cache-Control': 'no-store' });
      response.end(request.method === 'HEAD' ? undefined : bytes);
      requests.push({ path: url.pathname, status: 200, sha256: record.sha256, source: 'sealed-candidate-bytes' });
    } catch (error) {
      errors.push({ path: request.url?.split('?')[0], message: error.message });
      if (!response.headersSent) response.writeHead(error.code === 'ERR_ASSERTION' ? 403 : 500);
      response.end('Private Central candidate rejected the request');
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  entry = candidateEntry(`http://127.0.0.1:${server.address().port}${prefix}`);
  return { entry, server, close: async () => {
    await new Promise(resolve => server.close(resolve));
    write(evidenceRoot, 'central-candidate-server.private.json', json({
      entry, manifestSha256: expectedSha256, closed: true, requests, errors,
      serverSourceSha256: sha(executedSource),
    }));
  } };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: {
    output: { type: 'string' }, framework: { type: 'string' }, 'framework-sha256': { type: 'string' },
    'repair-appdata-route': { type: 'boolean' },
  } });
  prepareCentralCandidate({ output: values.output, framework: values.framework,
    frameworkSha256: values['framework-sha256'], repairAppdataRoute: values['repair-appdata-route'] === true })
    .then(report => console.log(json({ status: report.status, files: report.files.length, functionalAcceptance: false })))
    .catch(error => { console.error(error.stack); process.exitCode = 1; });
}
