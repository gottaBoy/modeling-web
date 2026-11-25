import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import {
  nativeCentralStartupUrl,
  resolveNativeDevelopmentCenter,
} from '../src/native-development-center';

const entry = 'http://127.0.0.1:32478/central/?language=en&retained=value';

describe('native Central development-center configuration', () => {
  it.each([undefined, ''])('leaves the native default navigation available without a configured center: %j', center => {
    expect(resolveNativeDevelopmentCenter(center)).toBeUndefined();
    expect(nativeCentralStartupUrl(entry, center)).toBeUndefined();
  });

  it.each([
    'nf_5d3585516a77_center_a',
    'nf_5d3585516a77_center_b',
    'Center-A',
    'demo',
    'A'.repeat(100),
  ])('preserves the explicit center %s without choosing another tenant', center => {
    expect(resolveNativeDevelopmentCenter(center)).toBe(center);
    const target = new URL(nativeCentralStartupUrl(entry, center)!);
    const original = new URL(entry);
    expect(target.origin).toBe(original.origin);
    expect(target.pathname).toBe(original.pathname);
    expect(target.search).toBe(original.search);
    expect(target.hash).toContain(`/psdevcenterid=${center}/`);
    expect(target.hash).toContain('/psdevcentercentraltreeexpview/');
    expect(target.hash).toContain('/psdevslngridview/');
    expect(target.hash).not.toContain('/psdevslnsys=');
  });

  it.each([
    null, false, true, 0, 123, [], {}, ' ', ' center', 'center ',
    '../center', 'center/child', '%63enter', 'center?admin=true',
    'center#fragment', 'center=value', 'center\\child', 'center\nadmin',
    'center\u0000', 'A'.repeat(101),
  ])('rejects invalid explicit configuration %# without falling back', center => {
    expect(() => resolveNativeDevelopmentCenter(center)).toThrow('Invalid native development center ID');
    expect(() => nativeCentralStartupUrl(entry, center)).toThrow('Invalid native development center ID');
  });

  it.each([
    '/-/index/psdevcenterid=existing/custom_view/-',
    '/psdevslnsys=nf_5d3585516a77_root_a/modelingindex/-',
    '/custom/deep/link?selected=a',
  ])('does not replace an existing deep link %s', hash => {
    const target = new URL(entry);
    target.hash = hash;
    expect(nativeCentralStartupUrl(target.href, 'nf_5d3585516a77_center_b')).toBeUndefined();
    expect(nativeCentralStartupUrl(target.href, 'invalid/override')).toBeUndefined();
  });

  it('maps the explicit center environment separately from the ModelDesign root', () => {
    const mapping = readFileSync(new URL('../../environment.config', import.meta.url), 'utf8');
    expect(mapping.split('\n').filter(line =>
      line === 'nativeDevelopmentCenterId:NATIVE_DEVELOPMENT_CENTER_ID')).toHaveLength(1);
    expect(mapping).toContain('nativeModelingSystemId:NATIVE_MODELING_SYSTEM_ID');
    expect(mapping.split('\n').filter(line =>
      line === 'requireOrganizationContext:REQUIRE_ORGANIZATION_CONTEXT')).toHaveLength(1);
    const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
    expect(main).toContain("if (nativeModelApp === 'Central' && !window.location.hash)");
    expect(main).toContain('nativeEnvironment?.nativeDevelopmentCenterId');
    expect(main).toContain("if (nativeModelApp === 'ModelDesign' && !window.location.hash)");
    expect(main).toContain('resolveNativeModelingRoot(nativeEnvironment?.nativeModelingSystemId)');
  });
});

function startHost(environment: Record<string, unknown>, hash = '') {
  const source = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
  }).outputText;
  const snapshots: Record<string, unknown>[] = [];
  const runApp = vi.fn(async () => {
    snapshots.push({ ...environment });
  });
  const replace = vi.fn();
  const dependencies: Record<string, unknown> = {
    '@ibiz-template/vue3-components': { runApp },
    '@ibiz-template/vue3-util': {
      AppHooks: { appResorceInited: { tap: vi.fn() } },
    },
    'vue-text-format': {},
    'vue-grid-layout': {},
    './user-register': {},
    './native-modeling-root': {},
    './native-development-center': { nativeCentralStartupUrl },
  };
  new Function('require', 'window', 'exports', compiled)(
    (name: string) => {
      if (!Object.hasOwn(dependencies, name)) {
        throw new Error(`Unexpected native host import: ${name}`);
      }
      return dependencies[name];
    },
    {
      Environment: environment,
      location: {
        href: `${entry}${hash}`,
        hash,
        replace,
      },
    },
    {},
  );
  return { runApp, replace, snapshots };
}

describe('native Central organization bootstrap', () => {
  it.each([undefined, false, true])(
    'requires the native organization catalog before runApp with existing flag=%j',
    requireOrganizationContext => {
      const fixture = startHost({
        nativeModelApp: 'Central',
        isLocalModel: true,
        isSaaSMode: false,
        requireOrganizationContext,
      });
      expect(fixture.runApp).toHaveBeenCalledOnce();
      expect(fixture.snapshots).toEqual([{
        nativeModelApp: 'Central',
        isLocalModel: true,
        isSaaSMode: false,
        requireOrganizationContext: true,
      }]);
      expect(fixture.replace).not.toHaveBeenCalled();
    },
  );

  it('retains a configured center while requiring the same native organization catalog', () => {
    const fixture = startHost({
      nativeModelApp: 'Central',
      nativeDevelopmentCenterId: 'owned-center',
    });
    expect(fixture.snapshots[0].requireOrganizationContext).toBe(true);
    expect(fixture.replace).toHaveBeenCalledWith(
      nativeCentralStartupUrl(entry, 'owned-center'),
    );
  });

  it.each([undefined, '', 'PLM', 'Other'])(
    'does not change organization policy for a non-native host: %j',
    nativeModelApp => {
      const fixture = startHost({ nativeModelApp });
      expect(fixture.snapshots).toEqual([{ nativeModelApp }]);
      expect(fixture.replace).not.toHaveBeenCalled();
    },
  );

  it.each([undefined, false, true])(
    'preserves the configured ModelDesign organization policy: %j',
    requireOrganizationContext => {
      const fixture = startHost(
        { nativeModelApp: 'ModelDesign', requireOrganizationContext },
        '#/existing/deep/link',
      );
      expect(fixture.snapshots).toEqual([{
        nativeModelApp: 'ModelDesign',
        requireOrganizationContext,
      }]);
      expect(fixture.replace).not.toHaveBeenCalled();
    },
  );
});
