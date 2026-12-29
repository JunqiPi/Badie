// 端到端测试共用：注册、登录，验证码从本地 Supabase 的收件箱（Mailpit）里拿
const mailpit = process.env.MAILPIT_URL ?? 'http://127.0.0.1:54324';
export const base = process.env.BASE_URL ?? 'http://127.0.0.1:4321';

/** 发到这个邮箱的最新一封邮件里的 6 位码；already 是之前已经收到的封数，等新的一封到了再取 */
export async function emailedCode(email, already = 0) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const { messages = [] } = await (await fetch(`${mailpit}/api/v1/messages`)).json();
    const mine = messages.filter((m) => m.To?.some((to) => to.Address === email));
    const message = mine.length > already ? mine[0] : undefined;
    if (message) {
      const full = await (await fetch(`${mailpit}/api/v1/message/${message.ID}`)).json();
      const code = (full.Text || full.HTML).match(/\b\d{6,10}\b/)?.[0];
      if (code) return code;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`no sign-in email for ${email}`);
}

/** 发到这个邮箱的邮件数 */
export async function emailCount(email) {
  const { messages = [] } = await (await fetch(`${mailpit}/api/v1/messages`)).json();
  return messages.filter((m) => m.To?.some((to) => to.Address === email)).length;
}

export const password = 'shuttle rally court nine';

/** 不连真正的泄露密码库（测试不依赖外网）：默认当作没泄露，leaked 里的密码当作泄露过 */
export async function pwnedPasswords(page, leaked = []) {
  const { createHash } = await import('node:crypto');
  const lines = leaked.map((p) => `${createHash('sha1').update(p).digest('hex').toUpperCase().slice(5)}:42`);
  await page.route('https://api.pwnedpasswords.com/range/**', (route) => route.fulfill({
    body: lines.join('\r\n'),
    headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Add-Padding' },
  }));
}

/** 注册时的常去球馆：浏览器有定位时已经选好最近的一家，没有就按名字搜一家 */
export async function pickUsualCourt(page, name = 'Los Angeles Badminton Club') {
  if (await page.getByRole('button', { name: 'Change' }).isVisible()) return;
  await page.getByRole('combobox', { name: 'Search courts' }).fill(name.slice(0, 12));
  await page.getByRole('option', { name: new RegExp(name) }).first().click();
}

/** 快速匹配里选这家球馆：注册时选的常去球馆会默认带上（等它读出来），已经在就不再搜 */
export async function chooseMatchVenue(page, name = 'Los Angeles Badminton Club') {
  const already = await page.getByRole('button', { name: `Remove ${name}` }).waitFor({ timeout: 5000 }).then(() => true, () => false);
  if (already) return;
  await page.getByRole('combobox', { name: /^(Choose venue|Add or change venue)$/ }).fill(name.slice(0, 21));
  await page.getByRole('option', { name: new RegExp(name) }).first().click();
}

/** 用邮箱 + 密码注册（输入邮件里的确认码）并建好资料，停在定级问卷。
 *  新手引导默认记成看过（不然盖住发现页）；tour: true 时留着，测引导本身 */
export async function signUp(page, email, nickname, gender = 'Male', { tour = false } = {}) {
  page.on('pageerror', (error) => {
    throw error;
  });
  if (!tour) await page.addInitScript(() => localStorage.setItem('tour.done', '1'));
  await pwnedPasswords(page);
  await page.goto(`${base}/signin/?new`);
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByLabel('6-digit code').fill(await emailedCode(email));
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByLabel('Nickname').fill(nickname);
  await page.getByRole('radio', { name: gender, exact: true }).click();
  await pickUsualCourt(page);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByText('Level quiz').waitFor();
}

/** 代替 Supabase Realtime（测试环境里没有开）：同一个频道里，一个页面发的广播转给别的页面。每条晚 delay() 毫秒到 */
export function relay(delay = () => 40) {
  const rooms = new Map();
  return async (page) => {
    await page.routeWebSocket(/\/realtime\/v1\/websocket/, (ws) => {
      const pass = (topic, payload) => {
        for (const [other, tell] of rooms.get(topic) ?? []) if (other !== ws) setTimeout(() => tell(payload), delay());
      };
      const say = (topic, event, payload, ref = null, join = null) => ws.send(JSON.stringify([join, ref, topic, event, payload]));
      ws.onClose(() => rooms.forEach((room) => room.delete(ws)));
      ws.onMessage((raw) => {
        if (typeof raw !== 'string') {
          // 广播是二进制的：七个字节写各段多长，后面依次是 join_ref、ref、频道、事件、附加信息、内容
          const [, ...sizes] = raw.subarray(0, 6);
          let at = 7;
          const [, , topic, event] = sizes.map((n) => raw.subarray(at, (at += n)).toString());
          return pass(topic, { type: 'broadcast', event, payload: JSON.parse(raw.subarray(at).toString()) });
        }
        const [join, ref, topic, event, payload] = JSON.parse(raw);
        if (event === 'broadcast') return pass(topic, payload);
        if (event === 'phx_join') rooms.set(topic, (rooms.get(topic) ?? new Map()).set(ws, (p) => say(topic, 'broadcast', p)));
        if (event === 'phx_leave') rooms.get(topic)?.delete(ws);
        say(topic, 'phx_reply', { status: 'ok', response: event === 'phx_join' ? { postgres_changes: [] } : {} }, ref, join);
      });
    });
  };
}
