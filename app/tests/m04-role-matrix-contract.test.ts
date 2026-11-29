import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

type Role = 'editor' | 'viewer' | 'no-access' | 'admin';
interface Actor {
  loginname: string;
  personId: string;
  centerId: string;
  rootId: string;
  role: Role;
}
interface Root {
  rootId: string;
  centerId: string;
  organizationId: string;
}
interface Cell {
  actor: string;
  role: Role;
  rootId: string;
  locale: string;
  viewport: string;
  expectedRead: boolean;
  status: string;
}

// Execute selected existing pure declarations without importing live runners.
function sourceFunction<T>(path: string, name: string): T {
  const source = ts.createSourceFile(path, readFileSync(new URL(path, import.meta.url), 'utf8'),
    ts.ScriptTarget.Latest, true);
  const declarations = source.statements.filter((node): node is ts.FunctionDeclaration =>
    ts.isFunctionDeclaration(node) && node.name?.text === name);
  assert.equal(declarations.length, 1);
  const compiled = ts.transpileModule(declarations[0].getText(source), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const exports: Record<string, unknown> = {};
  vm.runInNewContext(compiled, { exports, assert });
  return exports[name] as T;
}

const browserReadMatrix = sourceFunction<(manifest: { roots: Root[]; users: Actor[] }) => Cell[]>(
  './owned-modeling-bootstrap.browser.mjs', 'browserReadMatrix',
);
const verifyUAAIdentity = sourceFunction<(data: unknown, actor: Actor) => void>(
  '../../../scripts/run-owned-native-permission-http.mjs', 'verifyUAAIdentity',
);
const verifyAppData = sourceFunction<(data: unknown, actor: Actor, context: unknown) => void>(
  '../../../scripts/run-owned-native-permission-http.mjs', 'verifyModelingAppData',
);
const verifyDenied = sourceFunction<(response: unknown, before: unknown, after: unknown) => void>(
  '../../../scripts/run-owned-native-permission-http.mjs', 'verifyDenied',
);

const roots: Root[] = ['a', 'b'].map(side => ({
  rootId: `owned-root-${side}`, centerId: `owned-center-${side}`,
  organizationId: `owned-center-${side}_org`,
}));
const users: Actor[] = roots.flatMap((root, index) =>
  (['editor', 'viewer', 'no-access'] as const).map(role => ({
    loginname: `owned-${index}-${role}`, personId: `person-${index}-${role}`,
    rootId: root.rootId, centerId: root.centerId, role,
  })));
const cells = browserReadMatrix({ roots, users });
const key = (cell: Cell) => [cell.actor, cell.rootId, cell.locale, cell.viewport].join('|');
const errorKinds = [
  'console', 'page', 'httpUnexpected', 'failedRequests', 'blockedRequests',
  'pendingRequests', 'unhandledPromises', 'evidenceErrors',
] as const;
const externalGates = [
  'freshOwnedRuntime', 'currentCommitAndSourceBytes', 'modelsConfigImagesMountsAndServedBytes',
  'nativeHostAndRouterGeneration', 'all48RealIdentityCells', 'viewerNonemptyNativeDataset',
  'adminPolicyAnd16AdditionalCells', 'sameOrganizationCrossRoot', 'crossOrganizationBothDirections',
  'directApiDeniedWrites', 'tamperedAssociationIds', 'bothRootPersistenceSnapshots',
  'allowedUiSaveFreshSessionReadbackRestore', 'roleRevocationExpiryAndRootSwitch',
  'bilingualResponsiveNavigationRefreshDeepLink', 'exactCleanupAndSharedInputsUnchanged',
] as const;
const witnessHash = 'a'.repeat(64);
const firstCell = cells[0];
const actor = users.find(user => user.loginname === firstCell.actor)!;

function identityFixture() {
  return {
    id: actor.personId, dc: actor.centerId, organization_id: `${actor.centerId}_org`,
    superuser: false,
    grants: [{
      system_id: 'ibizmodeling', deploy_system_id: `${actor.centerId}_deploy`,
      roles: [{ authority: 'ROLE_NATIVE_FIXTURE', role_id: `${actor.centerId}_ordinary_role` }],
    }],
  };
}

function appdataFixture() {
  return { status: 200, error: null, data: { context: {
    srfsystemid: 'ibizmodeling', srforgid: `${actor.centerId}_org`,
    srfuserid: actor.personId, srfpersonid: actor.personId, srfdcid: actor.centerId,
  } } };
}

interface Evidence {
  kind: string;
  status: string;
  sourceOnly: boolean;
  normalUiLogin: boolean;
  identityOrHeaderInjection: boolean;
  forcedClickOrControllerInjection: boolean;
  cells: Array<{ key: string; status: string; receiptSha256: string }>;
  gates: Record<string, { status: string; receiptSha256: string }>;
  errors: Record<string, number>;
}

function evidenceFixture(): Evidence {
  return {
    kind: 'owned-native-m04-private-receipt-index', status: 'PASS', sourceOnly: false,
    normalUiLogin: true, identityOrHeaderInjection: false, forcedClickOrControllerInjection: false,
    cells: cells.map(cell => ({ key: key(cell), status: 'PASS', receiptSha256: witnessHash })),
    gates: Object.fromEntries(externalGates.map(gate =>
      [gate, { status: 'PASS', receiptSha256: witnessHash }])),
    errors: Object.fromEntries(errorKinds.map(kind => [kind, 0])),
  };
}

function assessEvidence(value: unknown) {
  try {
    assert.ok(value && typeof value === 'object' && !Array.isArray(value));
    const input = value as Evidence;
    assert.equal(input.kind, 'owned-native-m04-private-receipt-index');
    assert.equal(input.status, 'PASS');
    assert.equal(input.sourceOnly, false);
    assert.equal(input.normalUiLogin, true);
    assert.equal(input.identityOrHeaderInjection, false);
    assert.equal(input.forcedClickOrControllerInjection, false);
    assert.ok(Array.isArray(input.cells));
    assert.equal(input.cells.length, 48);
    assert.deepEqual(input.cells.map(row => row.key).sort(), cells.map(key).sort());
    for (const row of input.cells) {
      assert.equal(row.status, 'PASS');
      assert.match(row.receiptSha256, /^[a-f0-9]{64}$/);
    }
    for (const gate of externalGates) {
      assert.equal(input.gates?.[gate]?.status, 'PASS');
      assert.match(input.gates[gate].receiptSha256, /^[a-f0-9]{64}$/);
    }
    for (const kind of errorKinds) assert.equal(input.errors?.[kind], 0);
    // A structural check cannot authenticate private receipts or issue acceptance.
    return { status: 'REQUIRES-EXTERNAL-RECEIPT-REVIEW', permissionAcceptance: false };
  } catch {
    return { status: 'BLOCKED', permissionAcceptance: false };
  }
}

describe('M04 required role/root/language/viewport coverage', () => {
  it('retains the actual 48-cell generator with 16 allowed reads and 32 denials', () => {
    expect(cells).toHaveLength(48);
    expect(new Set(cells.map(key)).size).toBe(48);
    expect(cells.filter(cell => cell.expectedRead)).toHaveLength(16);
    expect(cells.filter(cell => !cell.expectedRead)).toHaveLength(32);
    expect(cells.every(cell => cell.status === 'NOT-EXECUTED-NOT-ACCEPTED')).toBe(true);
    for (const user of users) {
      const rows = cells.filter(cell => cell.actor === user.loginname);
      expect(rows).toHaveLength(8);
      for (const row of rows) {
        expect(row.expectedRead).toBe(row.rootId === user.rootId && user.role !== 'no-access');
      }
    }
  });

  it('requires admin extension separately and gives no admin implicit access through the legacy generator', () => {
    const admins = roots.map((root, index): Actor => ({
      ...root, loginname: `admin-${index}`, personId: `admin-person-${index}`, role: 'admin',
    }));
    const extension = browserReadMatrix({ roots, users: admins });
    expect(extension).toHaveLength(16);
    expect(extension.every(cell => cell.expectedRead === false)).toBe(true);
    expect(externalGates).toContain('adminPolicyAnd16AdditionalCells');
    expect(externalGates).toContain('sameOrganizationCrossRoot');
    expect(externalGates).toContain('crossOrganizationBothDirections');
  });
});

describe('M04 uses native identity and physical refusal contracts', () => {
  it('checks real UAA person, center, non-reserved role and appdata identity fields', () => {
    expect(() => verifyUAAIdentity(identityFixture(), actor)).not.toThrow();
    expect(() => verifyAppData(appdataFixture(), actor,
      { system: 'ibizmodeling', organization: `${actor.centerId}_org` })).not.toThrow();
  });

  it.each(['id', 'dc', 'reserved-role', 'superuser'])('rejects mismatched UAA %s', field => {
    const identity = identityFixture();
    if (field === 'id') identity.id = 'foreign-person';
    if (field === 'dc') identity.dc = 'foreign-center';
    if (field === 'reserved-role') identity.grants[0].roles[0].authority = 'ROLE_SUPERADMIN';
    if (field === 'superuser') identity.superuser = true;
    expect(() => verifyUAAIdentity(identity, actor)).toThrow();
  });

  it.each(['srfuserid', 'srfpersonid', 'srfdcid', 'srforgid', 'srfsystemid'] as const)(
    'rejects foreign appdata %s instead of trusting UI role labels', field => {
      const appdata = appdataFixture();
      appdata.data.context[field] = 'foreign';
      expect(() => verifyAppData(appdata, actor,
        { system: 'ibizmodeling', organization: `${actor.centerId}_org` })).toThrow();
    },
  );

  it.each([200, 204, 401, 404, 405, 500])('HTTP %s cannot stand in for authenticated API refusal', status => {
    expect(() => verifyDenied({ status, error: null, data: {} }, {}, {})).toThrow();
  });

  it('requires both complete physical root snapshots to remain unchanged on refusal', () => {
    const before = { rootA: { tables: [{ name: 'module', rows: ['original'] }] },
      rootB: { tables: [{ name: 'module', rows: ['foreign-original'] }] } };
    expect(() => verifyDenied({ status: 403, error: null, data: {} }, before,
      structuredClone(before))).not.toThrow();
    for (const root of ['rootA', 'rootB'] as const) {
      const after = structuredClone(before);
      after[root].tables[0].rows.push('unauthorized');
      expect(() => verifyDenied({ status: 403, error: null, data: {} }, before, after)).toThrow();
    }
  });
});

describe('M04 evidence remains fail closed', () => {
  it('never signs runtime acceptance even for a structurally complete controlled fixture', () => {
    expect(assessEvidence(evidenceFixture())).toEqual({
      status: 'REQUIRES-EXTERNAL-RECEIPT-REVIEW', permissionAcceptance: false,
    });
    expect(assessEvidence(undefined)).toEqual({ status: 'BLOCKED', permissionAcceptance: false });
    expect(assessEvidence({ status: 'PASS', permitted: true, controllerReady: true }).status).toBe('BLOCKED');
  });

  it.each(externalGates)('missing, skipped, failed or unbound external gate %s blocks review', gate => {
    for (const status of ['NOT-RUN', 'PENDING', 'SKIP', 'FAIL', '']) {
      const input = evidenceFixture();
      input.gates[gate].status = status;
      expect(assessEvidence(input).status).toBe('BLOCKED');
    }
    const missing = evidenceFixture();
    delete missing.gates[gate];
    expect(assessEvidence(missing).status).toBe('BLOCKED');
    const unbound = evidenceFixture();
    unbound.gates[gate].receiptSha256 = '';
    expect(assessEvidence(unbound).status).toBe('BLOCKED');
  });

  it.each(errorKinds)('nonzero or missing %s errors cannot become zero by omission', kind => {
    const input = evidenceFixture();
    input.errors[kind] = 1;
    expect(assessEvidence(input).status).toBe('BLOCKED');
    delete input.errors[kind];
    expect(assessEvidence(input).status).toBe('BLOCKED');
  });

  it('rejects reduced coverage, duplicates and unexecuted cell statuses', () => {
    for (const mutate of [
      (input: Evidence) => { input.cells.pop(); },
      (input: Evidence) => { input.cells[1] = { ...input.cells[0] }; },
      (input: Evidence) => { input.cells[0].status = 'OBSERVED-READONLY-MATRIX-NOT-ACCEPTED'; },
      (input: Evidence) => { input.cells[0].receiptSha256 = ''; },
    ]) {
      const input = evidenceFixture();
      mutate(input);
      expect(assessEvidence(input).status).toBe('BLOCKED');
    }
  });

  it('rejects source guards, injected identity and forced interaction as runtime evidence', () => {
    for (const field of ['sourceOnly', 'identityOrHeaderInjection', 'forcedClickOrControllerInjection'] as const) {
      const input = evidenceFixture();
      input[field] = true;
      expect(assessEvidence(input).status).toBe('BLOCKED');
    }
    const input = evidenceFixture();
    input.normalUiLogin = false;
    expect(assessEvidence(input).status).toBe('BLOCKED');
  });
});
