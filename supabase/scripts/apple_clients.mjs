// 每月换密钥与单独修复登录共用。只输出客户端标识，不输出后台配置、密钥或用户信息。
import { pathToFileURL } from 'node:url';

const web = 'com.badie.web';
const native = ['com.badie.app', 'rsvp.badie.game'];

export function clientIds(config) {
  const primary = config.external_apple_client_id ?? '';
  const extra = config.external_apple_additional_client_ids ?? '';
  if (typeof primary !== 'string' || typeof extra !== 'string') throw Error('Unexpected Apple client ID format');
  const ids = [primary, extra].flatMap(value => value.split(',')).map(id => id.trim()).filter(Boolean);
  if (ids.length && ids[0] !== web) throw Error('Check the primary Apple Services ID before updating');
  return [...new Set([...ids, ...native])].filter(id => id !== web).join(',');
}

export async function configure(mode, request = fetch, env = process.env) {
  const { PROJECT_REF: ref, SUPABASE_ACCESS_TOKEN: token } = env;
  if (!['--list', '--repair'].includes(mode) || !ref || !/^[a-z0-9]+$/.test(ref) || !token)
    throw Error('Set PROJECT_REF and SUPABASE_ACCESS_TOKEN and choose --list or --repair');
  const url = `https://api.supabase.com/v1/projects/${ref}/config/auth`;
  async function call(method, body) {
    const response = await request(url, {
      method, redirect: 'error', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    });
    if (!response.ok) throw Error(`Auth config ${method} failed (HTTP ${response.status})`);
    if (method === 'GET') return response.json();
  }
  const prior = await call('GET');
  const ids = clientIds(prior);
  if (mode === '--list') return ids;
  if (!prior.external_apple_enabled || prior.external_apple_client_id !== web)
    throw Error('Check the Apple provider and primary Services ID first');
  if (prior.external_apple_additional_client_ids !== ids) {
    await call('PATCH', { external_apple_additional_client_ids: ids });
    const saved = await call('GET');
    const actual = new Set((saved.external_apple_additional_client_ids ?? '').split(',').map(id => id.trim()));
    if (!saved.external_apple_enabled || saved.external_apple_client_id !== web || !ids.split(',').every(id => actual.has(id)))
      throw Error('Apple client ID verification failed');
  }
  return 'Apple client IDs verified';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { console.log(await configure(process.argv[2])); }
  catch (error) { console.error(error instanceof SyntaxError ? 'Invalid auth config response' : error.message); process.exitCode = 1; }
}
