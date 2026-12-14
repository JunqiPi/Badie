// 网页应用端到端测试：邮箱验证码登录 → 建资料（跳过定级）→ 附近球馆 → 收藏 → 重新打开仍保持登录 → 换语言 → 手机宽度不左右滑动 → 注销账号
// 需要本地 Supabase（supabase start）和已启动的网站（BASE_URL）
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { base, signUp } from './helpers.mjs';

const email = `player${Date.now()}@test.local`;

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 1280, height: 900 },
  geolocation: { latitude: 34.0765, longitude: -118.0462 },
  permissions: ['geolocation'],
});
// App 登录用的人机验证页：没配置 site key（本地、CI）时直接告诉 App 不需要验证
const probe = await context.newPage();
const messages = [];
await probe.exposeFunction('captchaMessage', (message) => messages.push(message));
await probe.addInitScript(() => {
  const app = /** @type {any} */ (window);
  app.webkit = { messageHandlers: { captcha: { postMessage: (message) => app.captchaMessage(message) } } };
});
await probe.goto(`${base}/captcha/`);
for (let i = 0; i < 50 && messages.length === 0; i++) await probe.waitForTimeout(100);
assert.deepEqual(messages, [{ token: '' }]);
await probe.close();

const page = await context.newPage();

await signUp(page, email, 'Alex', 'Male', { tour: true });
await page.getByRole('button', { name: 'Skip for now' }).click();
await page.getByRole('heading', { name: 'Discover', level: 1 }).waitFor();
// 新手引导：没看过就在发现页出现，亲手点一遍（示例卡用方向键滑；菜单里的行点了不跳转）
await page.getByRole('button', { name: 'Start' }).click();
await page.getByText('Try it on this sample card.', { exact: false }).waitFor();
await page.keyboard.press('ArrowRight');
await page.getByRole('button', { name: 'Set up a game' }).click();
await page.getByRole('button', { name: /^Quick Match/ }).click();
await page.getByRole('button', { name: /^Groups/ }).click();
await page.getByRole('button', { name: /^Match · round robin/ }).click();
await page.getByRole('button', { name: 'Find players' }).click();
assert.equal(await page.evaluate(() => localStorage.getItem('tour.done')), '1');
assert.equal(new URL(page.url()).pathname, '/', 'tour taps don’t navigate');
// 发现页左上角是附近范围（默认 10 公里），点开能换
await page.getByRole('button', { name: /Within 10 km/ }).click();
await page.getByRole('button', { name: 'Within 20 km' }).click();
await page.getByRole('button', { name: /Within 20 km/ }).waitFor();
await page.getByRole('button', { name: /Within 20 km/ }).click();
await page.getByRole('button', { name: 'Within 10 km' }).click();
// 顶栏的 tab 都是真正的页面：球馆是静态页面，整页打开（发现页右上角的球馆按钮也去这里）
await page.getByRole('link', { name: 'Courts' }).first().click();
await page.waitForURL('**/courts/');

await page.getByRole('button', { name: 'Use my location' }).click();
const courts = page.getByRole('list', { name: 'Courts' }).getByRole('button');
await courts.first().waitFor();
const names = (await courts.allInnerTexts()).map((text) => text.split('\n')[0]);
assert.equal(names[0], 'Los Angeles Badminton Club', 'nearest court first');
assert.ok(names.includes('San Gabriel Valley Badminton Club'));

await courts.nth(1).click();
await page.getByRole('button', { name: 'Add to my courts' }).click();
await page.getByRole('button', { name: 'In my courts' }).waitFor();

// 位置记在这个浏览器里：刷新后直接显示附近的球馆
await page.reload();
await page.getByRole('heading', { name: /Courts near/ }).waitFor();
await courts.first().waitFor();

// 语言切换在顶栏：换成中文，静态页面和顶栏都跟着变，刷新后仍记住；再换回英文
await page.getByRole('button', { name: /^Language/ }).click();
await page.getByRole('option', { name: '简体中文' }).click();
await page.getByRole('link', { name: '球馆' }).first().waitFor();
await page.getByRole('heading', { name: '按国家浏览' }).waitFor();
await page.reload();
// 键盘也能换：打开后焦点在当前语言上，上移一格回到英文，回车选中
await page.getByRole('button', { name: /^语言/ }).focus();
await page.keyboard.press('ArrowDown');
await page.getByRole('option', { name: '简体中文', selected: true }).waitFor();
await page.keyboard.press('ArrowUp');
await page.keyboard.press('Enter');
await page.getByRole('link', { name: 'Courts' }).first().waitFor();

// 最窄的手机（320 宽）上每个页面都不能左右滑动（长球馆名、不换行的标签、并排的控件都可能把页面撑宽）
await page.setViewportSize({ width: 320, height: 720 });
for (const path of ['/', '/play/', '/games/', '/courts/', '/messages/', '/me/', '/me/edit/', '/me/edit/?tab=preview', '/settings/', '/rankings/', '/challenges/', '/notifications/', '/groups/new/', '/rooms/new/', '/levels/', '/privacy/', '/terms/', '/contact/']) {
  await page.goto(`${base}${path}`);
  await page.getByRole('main').waitFor();
  await page.waitForTimeout(300);
  const { scroll, width, culprit } = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    // 最外层超出屏幕、又没被滚动容器裁掉的元素
    const clipped = (el) => { for (let a = el.parentElement; a; a = a.parentElement) if (getComputedStyle(a).overflowX !== 'visible') return true; return false; };
    const wide = [...document.querySelectorAll('main *')].find((el) => el.getBoundingClientRect().right > width + 1 && !clipped(el));
    return { scroll: document.documentElement.scrollWidth, width, culprit: wide && `${wide.tagName.toLowerCase()}.${wide.className} “${wide.textContent.slice(0, 40)}”` };
  });
  assert.ok(scroll <= width, `${path} is ${scroll}px wide on a ${width}px screen: ${culprit}`);
}
await page.setViewportSize({ width: 1280, height: 900 });

// 编辑资料：注册时选的性别（只用来定级和匹配）、常打（马上存）、预览；“我的”最上面是我的卡片和“资料 N/4”
await page.goto(`${base}/me/edit/`);
await page.getByRole('radio', { name: 'Male', exact: true, checked: true }).waitFor();
await page.getByRole('radio', { name: 'Doubles', exact: true }).click();
await page.getByRole('radio', { name: 'Doubles', exact: true, checked: true }).waitFor();
await page.getByRole('button', { name: 'Preview', exact: true }).click();
await page.getByText('This is the card others see on Discover').waitFor();
await page.goto(`${base}/me/`);
await page.getByRole('link', { name: 'My card' }).waitFor();
await page.getByRole('link', { name: /^Profile \d\/4/ }).waitFor();
await page.goto(`${base}/settings/`);

// 帮助与反馈：设置里能找到；登录了可以直接写反馈，也能写邮件给客服
await page.getByRole('main').getByRole('link', { name: /Help & feedback/ }).click();
await page.getByRole('heading', { name: 'Contact us' }).waitFor();
assert.match(await page.getByRole('link', { name: 'Write an email' }).getAttribute('href') ?? '', /^mailto:support@badie\.rsvp/);
await page.getByRole('textbox', { name: 'Something’s wrong' }).fill('The map on the courts page is blank.');
await page.getByRole('button', { name: 'Send' }).click();
await page.getByText('Got it. Thank you.').waitFor();

// 注销：要点两次；之后变回没登录，刷新也不会再登录
await page.goto(`${base}/settings/`);
await page.getByRole('button', { name: 'Delete account' }).click();
await page.getByRole('button', { name: 'Yes, delete my account' }).click();
await page.getByText('Sign in to continue').waitFor();
await page.reload();
await page.getByText('Sign in to continue').waitFor();

console.log(`ok: ${email} signed in, saw ${names.length} courts, favourited one, session kept, account deleted`);
await browser.close();
