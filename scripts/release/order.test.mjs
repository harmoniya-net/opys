import assert from 'node:assert/strict';
import { test } from 'node:test';
import { npmPublishLayers, npmPublishOrder, publishOrder } from './order.mjs';

const crate = (name, deps = [], extra = {}) => ({
  name,
  publish: true,
  deps: deps.map((d) =>
    typeof d === 'string' ? { name: d, kind: 'normal' } : d,
  ),
  ...extra,
});

test('a crate comes after everything it depends on', () => {
  const order = publishOrder([
    crate('link', ['core', 'modrinth']),
    crate('modrinth', ['core', 'modpack']),
    crate('modpack', ['core']),
    crate('core', ['rules']),
    crate('rules'),
  ]);
  assert.deepEqual(order, ['rules', 'core', 'modpack', 'modrinth', 'link']);
});

test('crates with nothing between them go alphabetically, whatever order they arrive in', () => {
  const crates = [crate('b', ['z']), crate('a', ['z']), crate('z'), crate('c')];
  const expected = ['z', 'a', 'b', 'c'];
  assert.deepEqual(publishOrder(crates), expected);
  assert.deepEqual(publishOrder([...crates].reverse()), expected);
});

test('a crate that is not published is left out', () => {
  const order = publishOrder([
    crate('core'),
    crate('core-napi', ['core'], { publish: false }),
  ]);
  assert.deepEqual(order, ['core']);
});

test('a dev-dependency does not order anything, even pointing back up', () => {
  const order = publishOrder([
    crate('core', [{ name: 'testkit', kind: 'dev' }]),
    crate('testkit', ['core']),
  ]);
  assert.deepEqual(order, ['core', 'testkit']);
});

test('a build-dependency orders like a normal one', () => {
  const order = publishOrder([
    crate('a', [{ name: 'codegen', kind: 'build' }]),
    crate('codegen'),
  ]);
  assert.deepEqual(order, ['codegen', 'a']);
});

test('a published crate depending on an unpublished one is an error', () => {
  assert.throws(
    () =>
      publishOrder([
        crate('link', ['internal']),
        crate('internal', [], { publish: false }),
      ]),
    /link is published but depends on internal, which is not/,
  );
});

test('a cycle is reported, not looped on', () => {
  assert.throws(
    () => publishOrder([crate('a', ['b']), crate('b', ['a'])]),
    /dependency cycle: a → b → a/,
  );
});

// ── npm ──────────────────────────────────────────────────────────────────

test('the binding goes after its platform packages and before what depends on it, wherever the workspaces list it', () => {
  const order = npmPublishOrder([
    { name: '@opys/cli', dependencies: { '@opys/core': '^0.9.4' } },
    {
      name: '@opys/core',
      dependencies: { '@opys/binding': '^0.9.4', zod: '^3' },
    },
    {
      name: '@opys/binding',
      optionalDependencies: {
        '@opys/binding-linux-x64-gnu': '0.9.4',
        '@opys/binding-darwin-x64': '0.9.4',
      },
    },
    { name: '@opys/binding-darwin-x64' },
    { name: '@opys/binding-linux-x64-gnu' },
  ]);
  assert.deepEqual(order, [
    '@opys/binding-darwin-x64',
    '@opys/binding-linux-x64-gnu',
    '@opys/binding',
    '@opys/core',
    '@opys/cli',
  ]);
});

test('a package from outside the tree orders nothing, and a private one is left out', () => {
  const order = npmPublishOrder([
    { name: 'root', private: true, devDependencies: { '@opys/a': '*' } },
    { name: '@opys/a', peerDependencies: { react: '*' } },
    { name: '@opys/b', devDependencies: { '@opys/a': '*' } },
  ]);
  assert.deepEqual(order, ['@opys/a', '@opys/b']);
});

test('npm packages go in layers: nothing in a layer depends on anything in it or after it', () => {
  const pkg = (name, deps = {}, extra = {}) => ({ name, ...deps, ...extra });
  const layers = npmPublishLayers([
    pkg('@opys/core', { dependencies: { '@opys/binding': '1', lodash: '4' } }),
    pkg('@opys/binding', {
      optionalDependencies: {
        '@opys/binding-linux': '1',
        '@opys/binding-win': '1',
      },
    }),
    pkg('@opys/binding-win'),
    pkg('@opys/binding-linux'),
    pkg('@opys/cli', { dependencies: { '@opys/core': '1' } }),
    pkg('@opys/fabric', { peerDependencies: { '@opys/binding': '1' } }),
    pkg('@opys/dev', { devDependencies: { '@opys/cli': '1' } }),
    pkg('@opys/private', {}, { private: true }),
  ]);
  assert.deepEqual(layers, [
    ['@opys/binding-linux', '@opys/binding-win', '@opys/dev'],
    ['@opys/binding'],
    ['@opys/core', '@opys/fabric'],
    ['@opys/cli'],
  ]);
});
