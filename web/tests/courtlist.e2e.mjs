// 球馆名单端到端：没登录的人在静态球馆页写上名字（人机验证那一步本机不跑函数，照它那样写库）→ 再写第二家 → 划掉；
// 注册用户写上名字 → 别人在名单上加球友 → 认领这台设备上写过的名字。需要本地 Supabase 和已启动的网站
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
import { base, signUp } from './helpers.mjs';

const db = process.env.DB_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const sql = (query) => execFileSync('psql', [db, '-qtAc', query]).toString().trim();
const stamp = Date.now();
const venue = 'v-us-ca-21-badminton-club-21bc';
const first = `${base}/courts/us/fremont-ca/21-badminton-club-21bc/`;
const second = `${base}/courts/us/fremont-ca/bintang-badminton-fremont/`;
sql(`delete from court_names; delete from court_guests`);

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
// guest-signup 函数的替身：和函数一样用服务端权限写库
await context.route('**/functions/v1/guest-signup', async (route) => {
  const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
  if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 200, headers });
  const { court, name, level } = route.request().postDataJSON();
  await route.fulfill({ headers, json: JSON.parse(sql(`select court_guest_join('${court}', '${name}', ${level}, '192.0.2.${stamp % 250}')`)) });
});
const visitor = await context.newPage();
const list = (page) => page.getByRole('region', { name: 'Who plays here' });
const openList = async (page, url) => {
  await page.goto(url);
  await list(page).scrollIntoViewIfNeeded();
};

// 空名单：第一条空行就能填；没填名字、没选等级会说
await openList(visitor, first);
await list(visitor).getByText('No one’s on the list yet').waitFor();
await list(visitor).getByRole('button', { name: 'Put my name down' }).click();
await list(visitor).getByRole('button', { name: 'Put my name down' }).click();
await list(visitor).getByText('Enter your name (2–20 characters).').waitFor();
await list(visitor).getByLabel('Your name').fill('Tina');
await list(visitor).getByLabel('Your name').press('Enter');
await list(visitor).getByText('Pick your level.').waitFor();
await list(visitor).getByRole('button', { name: '4 Intermediate' }).click();
await list(visitor).getByRole('button', { name: 'Put my name down' }).click();
await list(visitor).getByRole('listitem').filter({ hasText: 'Tina' }).getByText('You', { exact: true }).waitFor();
await list(visitor).getByText('1 name', { exact: true }).waitFor();

// 第二家：知道是谁了，按一下就写上，列出写过的另一家；再划掉
await openList(visitor, second);
await list(visitor).getByRole('button', { name: 'Put my name down' }).click();
await list(visitor).getByText('You', { exact: true }).waitFor();
await list(visitor).getByRole('link', { name: '21 Badminton Club (21BC)' }).waitFor();
await list(visitor).getByRole('button', { name: 'Take my name off' }).click();
await list(visitor).getByText('No one’s on the list yet').waitFor();

// 注册用户：在“附近的球馆”里写上名字
const alex = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
await signUp(alex, `listalex${stamp}@test.local`, 'Alex');
await alex.goto(`${base}/courts/?venue=${venue}&at=37.514849,-121.986485#near`);
await list(alex).getByText('Tina').waitFor();
await list(alex).getByRole('button', { name: 'Put my name down' }).click();
await list(alex).getByRole('listitem').filter({ hasText: 'Alex' }).getByText('You', { exact: true }).waitFor();

// 没登录的人看得到 Alex，点加球友先去登录，登录完回到这家球馆
await openList(visitor, first);
await list(visitor).getByRole('button', { name: 'Add Alex as a friend' }).click();
await visitor.waitForURL(/\/signin\/\?next=%2Fcourts%2Fus%2Ffremont-ca%2F21-badminton-club-21bc%2F/);

// 注册后：这台设备上写的“Tina”变成自己的，球馆进了常去球馆；在名单上加 Alex
await signUp(visitor, `listblake${stamp}@test.local`, 'Blake');
assert.equal(sql(`select count(*) from court_guests`), '0');
assert.equal(sql(`select count(*) from favorite_venues f join auth.users u on u.id = f.user_id where u.email = 'listblake${stamp}@test.local' and f.venue_id = '${venue}'`), '1');
await openList(visitor, first);
await list(visitor).getByRole('listitem').filter({ hasText: 'Blake' }).getByText('You', { exact: true }).waitFor();
await list(visitor).getByRole('button', { name: 'Add Alex as a friend' }).click();
await visitor.getByText('Friend request sent').waitFor();

await browser.close();
console.log('courtlist: ok');
