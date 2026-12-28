// supabase.rpc(…)、supabase.from(…) 只有接了 await 或 then 才会真的发出去。
// 只写 void supabase.rpc(…) 看着像发了，其实什么也没发生（滑过的人、已读的通知都这样丢过）
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const app = new URL('../src/app/', import.meta.url);
/** 从 at 起的一条语句：到同一层的分号或者多出来的右括号为止 */
function statement(code: string, at: number) {
  let depth = 0;
  for (let i = at; i < code.length; i++) {
    if ('([{'.includes(code[i])) depth++;
    else if (')]}'.includes(code[i]) && --depth < 0) return code.slice(at, i);
    else if (code[i] === ';' && depth === 0) return code.slice(at, i);
  }
  return code.slice(at);
}
const silent = (code: string) =>
  [...code.matchAll(/(?:^|[;{}]|\belse|\)|=>)\s*(?:void\s+)?(?:supabase|client)[!?]*\.(?:rpc|from)\(/gm)]
    .filter((m) => !/=>\s*(?!void)/.test(m[0]) || /void/.test(m[0]))
    .map((m) => statement(code, m.index + m[0].search(/(?:void\s+)?(?:supabase|client)[!?]*\./)))
    .filter((s) => !/\.then\(/.test(s));

test('发给服务器的请求都真的发出去了', () => {
  assert.equal(silent("if (a) void supabase!.rpc('x', { b: 1 });").length, 1);
  assert.equal(silent("  supabase!.rpc('x');").length, 1);
  assert.equal(silent("() => { void supabase?.rpc('x').then(() => {}); }").length, 0);
  assert.equal(silent("const { data } = await supabase.rpc('x');").length, 0);
  for (const file of readdirSync(app).filter((f) => /\.tsx?$/.test(f))) assert.deepEqual(silent(readFileSync(new URL(file, app), 'utf8')), [], file);
});
