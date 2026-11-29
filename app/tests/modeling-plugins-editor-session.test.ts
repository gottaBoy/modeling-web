import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Vue from 'vue';
import { createRenderer, nextTick, ssrContextKey } from 'vue';
import { compileScript, compileTemplate, parse } from 'vue/compiler-sfc';
import { transformWithEsbuild } from 'vite';
import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Workbench from '../src/modeling-plugins/Workbench.vue';
import { setLocale } from '../src/modeling-plugins/i18n';
import { modelingPluginApi } from '../modeling-server/api';
import { PluginStore } from '../modeling-server/store';
import type { PluginDocument } from '../src/modeling-plugins/types';

// The toolbar and session logic are real; canvas rendering is outside this test.
vi.mock('../src/modeling-plugins/graph/GraphEditor.vue', () => ({
  __esModule: true,
  default: { render: () => null },
}));

class HostNode {
  parent: HostNode | null = null;
  children: HostNode[] = [];
  props: Record<string, any> = {};
  value: unknown = '';
  listeners: Record<string, ((event: any) => void)[]> = {};
  constructor(readonly tag: string, public text = '') {}
  addEventListener(name: string, handler: (event: any) => void) {
    (this.listeners[name] ||= []).push(handler);
  }
  removeEventListener() {}
}
function detach(node: HostNode) {
  if (node.parent) node.parent.children = node.parent.children.filter(child => child !== node);
  node.parent = null;
}
function insert(node: HostNode, parent: HostNode, anchor: HostNode | null = null) {
  detach(node);
  const index = anchor ? parent.children.indexOf(anchor) : -1;
  parent.children.splice(index < 0 ? parent.children.length : index, 0, node);
  node.parent = parent;
}
const renderer = createRenderer<HostNode, HostNode>({
  createElement: tag => new HostNode(tag),
  createText: text => new HostNode('#text', text),
  createComment: text => new HostNode('#comment', text),
  insert, remove: detach,
  setText: (node, text) => { node.text = text; },
  setElementText: (node, text) => { node.text = text; node.children = []; },
  parentNode: node => node.parent,
  nextSibling: node => node.parent?.children[node.parent.children.indexOf(node) + 1] || null,
  patchProp: (node, key, _previous, value) => {
    node.props[key] = value;
    if (key === 'value') node.value = value;
  },
  insertStaticContent: (content, parent, anchor) => {
    const node = new HostNode('#static', content);
    insert(node, parent, anchor);
    return [node, node];
  },
});
const nodes = (node: HostNode): HostNode[] => [node, ...node.children.flatMap(nodes)];
const text = (node: HostNode): string =>
  (node.tag === '#comment' ? '' : node.text) + node.children.map(text).join('');
function control(root: HostNode, name: string, value: unknown) {
  const found = nodes(root).find(node => node.props[name] === value);
  expect(found, `Missing control ${name}=${value}`).toBeDefined();
  return found!;
}
async function fire(node: HostNode, name: string, value?: string) {
  expect(node.props.disabled).not.toBe(true);
  if (value !== undefined) node.value = value;
  await node.props[`on${name}`]?.({ target: node });
  await nextTick();
}

let directory: string;
let server: Server;
let origin: string;
let failList = false;
let traffic: { method: string; path: string; status: number }[];
const cleanups: (() => void)[] = [];
const nativeFetch = globalThis.fetch;

beforeAll(async () => {
  // Match the existing host-renderer tests: attach a client render function to
  // Vite's SSR SFC using the same source template and setup bindings.
  const filename = new URL('../src/modeling-plugins/Workbench.vue', import.meta.url).pathname;
  const { descriptor } = parse(readFileSync(filename, 'utf8'), { filename });
  const script = compileScript(descriptor, { id: 'Workbench' });
  const compiled = compileTemplate({
    source: descriptor.template!.content, filename, id: 'Workbench',
    compilerOptions: { mode: 'function', bindingMetadata: script.bindings, expressionPlugins: ['typescript'] },
  });
  expect(compiled.errors).toEqual([]);
  const { code } = await transformWithEsbuild(compiled.code, 'Workbench.ts', { loader: 'ts' });
  Workbench.render = new Function('Vue', code)(Vue);
});

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'modeling-editor-session-'));
  traffic = [];
  failList = false;
  const api = modelingPluginApi(new PluginStore(directory));
  server = createServer((req, res) => {
    const path = req.url || '';
    res.on('finish', () => traffic.push({ method: req.method!, path, status: res.statusCode }));
    if (failList && req.method === 'GET' && path.endsWith('/documents')) {
      failList = false;
      res.writeHead(503, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Injected collection read failure' }));
      return;
    }
    void api(req, res, () => { res.writeHead(404); res.end(); });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing test HTTP listener');
  origin = `http://127.0.0.1:${address.port}`;
  // Workbench uses relative browser URLs; all responses still cross real TCP
  // and the production middleware reads/writes the owned temporary directory.
  vi.stubGlobal('fetch', (url: string, options?: RequestInit) =>
    nativeFetch(new URL(url, origin), options));
});

afterEach(async () => {
  cleanups.splice(0).reverse().forEach(cleanup => cleanup());
  vi.unstubAllGlobals();
  setLocale('zh-CN');
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  await rm(directory, { recursive: true, force: true });
});

async function mountSession(language: 'zh-CN' | 'en', href = `${origin}/modeling-plugins.html#/logicdesign`) {
  const location = new URL(href);
  const listeners = new Map<string, (event: any) => void>();
  const document = { documentElement: { lang: '' }, title: '', activeElement: null };
  const browser = {
    document, location, confirm: vi.fn(() => false),
    localStorage: { setItem: vi.fn() },
    history: { replaceState: vi.fn((_state: unknown, _title: string, url: string | URL) => {
      location.href = new URL(url, location).href;
    }) },
    addEventListener: (name: string, listener: (event: any) => void) => listeners.set(name, listener),
    removeEventListener: (name: string) => listeners.delete(name),
  };
  vi.stubGlobal('document', document);
  vi.stubGlobal('window', browser);
  setLocale(language);
  const root = new HostNode('root');
  const app = renderer.createApp(Workbench);
  app.provide(ssrContextKey, {});
  app.mount(root);
  const unmount = () => app.unmount();
  cleanups.push(unmount);
  await nextTick();
  await vi.waitFor(() => expect(control(root, 'class', 'mp-workbench').props['aria-busy']).toBe(false));
  const labels = language === 'en'
    ? { title: 'Model name', save: 'Save model', saved: 'Saved', dirty: 'Unsaved', undo: 'Undo' }
    : { title: '\u6a21\u578b\u540d\u79f0', save: '\u4fdd\u5b58\u6a21\u578b', saved: '\u5df2\u4fdd\u5b58', dirty: '\u672a\u4fdd\u5b58', undo: '\u64a4\u9500' };
  return { root, browser, listeners, labels, unmount: () => {
    cleanups.splice(cleanups.indexOf(unmount), 1);
    unmount();
  } };
}

describe.each(['zh-CN', 'en'] as const)('editor session recovery (%s)', language => {
  it('restores an acknowledged file-backed save after its collection refresh fails', async () => {
    const session = await mountSession(language);
    const title = 'Draft \u4e2d\u6587 \u{1f680} e\u0301 "quoted" \\ path';
    await fire(control(session.root, 'aria-label', session.labels.title), 'Input', title);
    expect(text(control(session.root, 'data-testid', 'document-status'))).toBe(session.labels.dirty);
    failList = true;
    await fire(control(session.root, 'aria-label', session.labels.save), 'Click');
    expect(text(control(session.root, 'role', 'alert'))).toContain('Injected collection read failure');
    expect(traffic.filter(row => row.method === 'PUT').map(row => row.status)).toEqual([200]);
    expect(traffic.some(row => row.method === 'GET' && row.status === 503)).toBe(true);
    const [id] = await readdir(join(directory, 'logicdesign'));
    const persisted = JSON.parse(await readFile(join(directory, 'logicdesign', id), 'utf8')) as PluginDocument;
    expect(persisted).toMatchObject({ title, revision: 1 });
    expect(await new PluginStore(directory).get('logicdesign', persisted.id)).toEqual(persisted);
    expect(session.browser.location.hash).toBe(`#/logicdesign?document=${persisted.id}`);
    expect(text(control(session.root, 'data-testid', 'document-status'))).toBe(session.labels.saved);
    const href = session.browser.location.href;
    session.unmount();
    const restored = await mountSession(language, href);
    expect(control(restored.root, 'aria-label', restored.labels.title).value).toBe(title);
    expect(restored.browser.confirm).not.toHaveBeenCalled();
    expect(traffic.some(row => row.method === 'GET' && row.path.endsWith(`/${persisted.id}`) && row.status === 200)).toBe(true);
    expect(traffic.filter(row => row.method === 'PUT')).toHaveLength(1);
  });

  it('keeps dirty state and undo history when actual document validation rejects a save', async () => {
    const session = await mountSession(language);
    const initialTitle = control(session.root, 'aria-label', session.labels.title).value;
    await fire(control(session.root, 'aria-label', session.labels.title), 'Input', 'Owned valid model');
    await fire(control(session.root, 'aria-label', session.labels.save), 'Click');
    const saved = (await new PluginStore(directory).list('logicdesign'))[0];
    await fire(control(session.root, 'aria-label', session.labels.title), 'Input', '   ');
    await fire(control(session.root, 'aria-label', session.labels.save), 'Click');
    expect(traffic.filter(row => row.method === 'PUT').map(row => row.status)).toEqual([200, 400]);
    expect(text(control(session.root, 'data-testid', 'document-status'))).toBe(session.labels.dirty);
    expect(await new PluginStore(directory).get('logicdesign', saved.id)).toEqual(saved);
    const event = { preventDefault: vi.fn(), returnValue: undefined as string | undefined };
    session.listeners.get('beforeunload')!(event);
    expect(event.preventDefault).toHaveBeenCalledOnce();
    await fire(control(session.root, 'aria-label', session.labels.undo), 'Click');
    expect(control(session.root, 'aria-label', session.labels.title).value).toBe('Owned valid model');
    expect(control(session.root, 'aria-label', session.labels.title).value).not.toBe(initialTitle);
    expect(text(control(session.root, 'data-testid', 'document-status'))).toBe(session.labels.saved);
  });
});
