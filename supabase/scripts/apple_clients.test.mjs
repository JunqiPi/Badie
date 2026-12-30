import test from 'node:test';
import assert from 'node:assert/strict';
import { clientIds, configure } from './apple_clients.mjs';

const env = { PROJECT_REF: 'test', SUPABASE_ACCESS_TOKEN: 'local-test' };
const existing = { external_apple_enabled: true, external_apple_client_id: 'com.badie.web',
  external_apple_additional_client_ids: 'com.badie.app,com.badie.beta' };

test('monthly rotation keeps other apps, trims and deduplicates', async () => {
  assert.equal(clientIds({}), 'com.badie.app,rsvp.badie.game');
  const ids = 'com.badie.app,com.badie.beta,rsvp.badie.game';
  const get = async (_, options) => {
    assert.equal(options.method, 'GET');
    return Response.json(existing);
  };
  assert.equal(await configure('--list', get, env), ids);
  assert.equal(clientIds({ ...existing, external_apple_additional_client_ids: ids + ', com.badie.app, ' }), ids);
});

test('repair writes only additional IDs, verifies and is idempotent', async () => {
  let state = { ...existing };
  const calls = [];
  const mock = async (url, { method, body }) => {
    assert.equal(url, 'https://api.supabase.com/v1/projects/test/config/auth');
    calls.push(method);
    if (method === 'PATCH') {
      const patch = JSON.parse(body);
      assert.deepEqual(patch, { external_apple_additional_client_ids: 'com.badie.app,com.badie.beta,rsvp.badie.game' });
      state = { ...state, ...patch };
    }
    return Response.json(state);
  };
  await configure('--repair', mock, env);
  await configure('--repair', mock, env);
  assert.deepEqual(calls, ['GET', 'PATCH', 'GET', 'GET']);
});

test('wrong provider, failed request or missing change never reports success', async () => {
  assert.throws(() => clientIds({ external_apple_client_id: 'another.web' }));
  await assert.rejects(configure('--repair', async () => Response.json({}), env), /provider/);
  await assert.rejects(configure('--list', async () => new Response('', { status: 403 }), env), /403/);
  await assert.rejects(configure('--repair', async () => Response.json(existing), env), /verification/);
});
