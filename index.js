const puppeteer = require('puppeteer-core');

// MODE = gold | arena | battles | rewards  (set by the workflow)
const MODE = (process.env.MODE || 'gold').toLowerCase();
const USER = process.env.TIWAR_USER;
const PASS = process.env.TIWAR_PASS;
const BASE = 'https://tiwar.net';
const MAX_ARENA_FIGHTS = Number(process.env.MAX_ARENA_FIGHTS || 40);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = (a, b) => Math.floor(a + Math.random() * (b - a));
const pause = (a = 1200, b = 3500) => sleep(rand(a, b));
const log = (...args) => console.log(...args);

// Click the first link/button whose text matches `source`, but NEVER anything
// that could spend gold or items (buy, activate, bonus, gold, shop, refill...).
async function clickSafe(page, source) {
  const handle = await page.evaluateHandle((src) => {
    const re = new RegExp(src, 'i');
    const bad = /gold|buy|activate|purchase|bonus|shop|refill|restore|speed|donat|exchange/i;
    const els = Array.from(document.querySelectorAll('a, button, input[type=submit], input[type=button]'));
    return els.find((e) => {
      const t = (e.value || e.textContent || '').replace(/\s+/g, ' ').trim();
      const href = e.getAttribute('href') || '';
      const imgs = Array.from(e.querySelectorAll('img')).map((i) => (i.alt || '') + ' ' + (i.src || '')).join(' ');
      return re.test(t) && !bad.test(t) && !bad.test(href) && !bad.test(imgs);
    }) || null;
  }, source);
  const el = handle.asElement();
  if (!el) return false;
  await pause();
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'networkidle2', timeout: 20000 }).catch(() => {}),
    el.click(),
    ]);
  return true;
}

// Energy / mana counter shown in the top bar next to the "mp" icon.
async function readMp(page) {
  return page.evaluate(() => {
    const img = document.querySelector('img[alt="mp"]');
    if (!img) return null;
    let t = '';
    for (let n = img.nextSibling; n; n = n.nextSibling) t += n.textContent;
    const m = t.match(/\d+/);
    return m ? Number(m[0]) : null;
  });
}

async function login(page) {
  await page.goto(BASE + '/?sign_in=1', { waitUntil: 'networkidle2' });
  log('✅ Page loaded');
  await page.waitForSelector('#login');
  await page.type('#login', USER, { delay: rand(40, 110) });
  await page.waitForSelector('input[name="pass"]');
  await page.type('input[name="pass"]', PASS, { delay: rand(40, 110) });
  await page.waitForSelector('input[type="submit"]');
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'networkidle2', timeout: 20000 }).catch(() => {}),
    page.click('input[type="submit"]'),
    ]);
  try {
    await page.waitForSelector('.exp_bar', { timeout: 8000 });
    log('✅ Logged in (exp bar found)');
    return true;
  } catch (e) {
    log('❌ exp bar not found - login failed?');
    return false;
  }
}

// ---------- MODE: gold (the original logic) ----------
async function gold(page) {
  await page.goto(BASE + '/trade/exchange', { waitUntil: 'networkidle2' });
  try {
    await page.waitForSelector('span.small.grey', { timeout: 10000 });
    const text = await page.$eval('span.small.grey', (el) => el.textContent.trim());
    log('✅ Element found');
    log('📦 Text:', text);
    
    const noGoldMessage = await page.$('div.block_zero.grey.center');
    if (noGoldMessage) {
      const msg = await page.$eval('div.block_zero.grey.center', (el) => el.textContent.trim());
      if (msg.includes('No more gold for exchange')) {
        log('❌ Gold unavailable - skipping click');
      } else {
        log('✅ Message exists but different - clicking link');
        const link = await page.$('.menu-list a');
        if (link) await link.click();
      }
    } else {
      log('✅ No restriction detected - clicking link');
      const firstLink = await page.$('.menuList a');
      if (firstLink) {
        await firstLink.click();
        log('✅ First menu link clicked');
      } else {
        log('❌ No menu link found');
      }
    }
  } catch (error) {
    log('❌ Element not found within 10 seconds');
  }
}

// ---------- MODE: arena ----------
// Fight until the energy counter can't pay for another fight, so regenerated
// energy is spent every run and never sits at the cap.
async function arena(page) {
  await page.goto(BASE + '/arena/', { waitUntil: 'networkidle2' });
  const startMp = await readMp(page);
  log('⚡ Counter at start:', startMp);
  
  let fights = 0;
  let cost = null; // estimated counter cost of one fight
  while (fights < MAX_ARENA_FIGHTS) {
    await page.goto(BASE + '/arena/', { waitUntil: 'networkidle2' });
    const before = await readMp(page);
    if (cost && before !== null && before < cost) {
      log('🔋 Not enough energy for another fight (' + before + ' < ' + cost + ')');
      break;
    }
    const clicked = await clickSafe(page, '^\\s*attack\\s*$');
    if (!clicked) {
      log('⏹ No Attack button - out of energy or on cooldown');
      break;
    }
    fights++;
    await pause(2000, 4000);
    const after = await readMp(page);
    const text = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 160));
    log('⚔️ Fight ' + fights + ': counter ' + before + ' -> ' + after + ' | ' + text);
    if (before !== null && after !== null && before - after > 0) {
      const spent = before - after;
      cost = cost === null ? spent : Math.min(cost, spent);
    }
    if (/not enough|no energy|out of energy|no strength|rest/i.test(text)) {
      log('🔋 Game says out of energy');
      break;
    }
  }
  log('🏁 Arena done. Fights this run: ' + fights + ', counter now: ' + (await readMp(page)));
}

// ---------- MODE: battles ----------
// Sign up ("Apply") for the scheduled battles like a player would: open the
// battles list, open each battle, press Apply if it is there. Nothing else.
const BATTLES = [
  'Valley of the Immortals',
  'Clan tournament',
  'Ancient Altars',
  'Clan coliseum',
  'King of the Immortals',
  ];

async function battles(page) {
  await sleep(rand(0, 45000)); // don't hit the exact same second every time
  for (const name of BATTLES) {
    await page.goto(BASE + '/fights/', { waitUntil: 'networkidle2' });
    await pause();
    const opened = await clickSafe(page, '^\\s*' + name);
    if (!opened) {
      log('➖ ' + name + ': link not found');
      continue;
    }
    const applied = await clickSafe(page, '^\\s*(apply|join|sign up|register|take part)\\s*$');
    const text = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 200));
    log((applied ? '✅ ' : '➖ ') + name + (applied ? ': applied' : ': nothing to apply for') + ' | ' + text);
    await pause(2000, 5000);
  }
}

// ---------- MODE: rewards ----------
// Collect free rewards only: a button whose whole label is "FREE".
// Anything with gold / buy / activate in it is skipped by clickSafe.
const REWARD_PAGES = ['/career/', '/nytree21/snake/'];

async function rewards(page) {
  for (const path of REWARD_PAGES) {
    let claimed = 0;
    for (let i = 0; i < 8; i++) {
      await page.goto(BASE + path, { waitUntil: 'networkidle2' });
      const ok = await clickSafe(page, '^\\s*free\\s*$');
      if (!ok) break;
      claimed++;
      await pause(1500, 3000);
    }
    const text = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 200));
    log('🎁 ' + path + ': free rewards clicked: ' + claimed + ' | ' + text);
  }
}

(async () => {
  if (!USER || !PASS) {
    console.error('❌ Missing TIWAR_USER / TIWAR_PASS (add them as repository secrets)');
    process.exit(1);
  }
  log('🚀 Starting bot... mode: ' + MODE);
  
  const browser = await puppeteer.launch({
    executablePath: '/usr/bin/google-chrome',
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  });
  
  try {
    const page = await browser.newPage();
    const ua = (await browser.userAgent()).replace('HeadlessChrome', 'Chrome');
    await page.setUserAgent(ua);
    
    if (!(await login(page))) {
      process.exitCode = 1;
      return;
    }
    
    if (MODE === 'gold') await gold(page);
    else if (MODE === 'arena') await arena(page);
    else if (MODE === 'battles') await battles(page);
    else if (MODE === 'rewards') await rewards(page);
    else {
      console.error('❌ Unknown MODE: ' + MODE);
      process.exitCode = 1;
    }
    log('Current URL:', page.url());
    log('✅ Script finished');
  } finally {
    await browser.close();
  }
})();
const puppeteer = require('puppeteer-core');

// MODE = gold | arena | battles  (set by the workflow)
const MODE = (process.env.MODE || 'gold').toLowerCase();
const USER = process.env.TIWAR_USER;
const PASS = process.env.TIWAR_PASS;
const BASE = 'https://tiwar.net';
const MAX_ARENA_FIGHTS = Number(process.env.MAX_ARENA_FIGHTS || 40);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = (a, b) => Math.floor(a + Math.random() * (b - a));
const pause = (a = 1200, b = 3500) => sleep(rand(a, b));
const log = (...args) => console.log(...args);

// Click the first link/button whose text matches `source`, but NEVER anything
// that could spend gold or items (buy, activate, bonus, gold, shop, refill...).
async function clickSafe(page, source) {
  const handle = await page.evaluateHandle((src) => {
    const re = new RegExp(src, 'i');
    const bad = /gold|buy|activate|purchase|bonus|shop|refill|restore|speed|donat|exchange/i;
    const els = Array.from(document.querySelectorAll('a, button, input[type=submit], input[type=button]'));
    return els.find((e) => {
      const t = (e.value || e.textContent || '').replace(/\s+/g, ' ').trim();
      const href = e.getAttribute('href') || '';
      return re.test(t) && !bad.test(t) && !bad.test(href);
    }) || null;
  }, source);
  const el = handle.asElement();
  if (!el) return false;
  await pause();
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'networkidle2', timeout: 20000 }).catch(() => {}),
    el.click(),
    ]);
  return true;
}

// Energy / mana counter shown in the top bar next to the "mp" icon.
async function readMp(page) {
  return page.evaluate(() => {
    const img = document.querySelector('img[alt="mp"]');
    if (!img) return null;
    let t = '';
    for (let n = img.nextSibling; n; n = n.nextSibling) t += n.textContent;
    const m = t.match(/\d+/);
    return m ? Number(m[0]) : null;
  });
}

async function login(page) {
  await page.goto(BASE + '/?sign_in=1', { waitUntil: 'networkidle2' });
  log('✅ Page loaded');
  await page.waitForSelector('#login');
  await page.type('#login', USER, { delay: rand(40, 110) });
  await page.waitForSelector('input[name="pass"]');
  await page.type('input[name="pass"]', PASS, { delay: rand(40, 110) });
  await page.waitForSelector('input[type="submit"]');
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'networkidle2', timeout: 20000 }).catch(() => {}),
    page.click('input[type="submit"]'),
    ]);
  try {
    await page.waitForSelector('.exp_bar', { timeout: 8000 });
    log('✅ Logged in (exp bar found)');
    return true;
  } catch (e) {
    log('❌ exp bar not found - login failed?');
    return false;
  }
}

// ---------- MODE: gold (the original logic) ----------
async function gold(page) {
  await page.goto(BASE + '/trade/exchange', { waitUntil: 'networkidle2' });
  try {
    await page.waitForSelector('span.small.grey', { timeout: 10000 });
    const text = await page.$eval('span.small.grey', (el) => el.textContent.trim());
    log('✅ Element found');
    log('📦 Text:', text);

  const noGoldMessage = await page.$('div.block_zero.grey.center');
    if (noGoldMessage) {
      const msg = await page.$eval('div.block_zero.grey.center', (el) => el.textContent.trim());
      if (msg.includes('No more gold for exchange')) {
        log('❌ Gold unavailable - skipping click');
      } else {
        log('✅ Message exists but different - clicking link');
        const link = await page.$('.menu-list a');
        if (link) await link.click();
      }
    } else {
      log('✅ No restriction detected - clicking link');
      const firstLink = await page.$('.menuList a');
      if (firstLink) {
        await firstLink.click();
        log('✅ First menu link clicked');
      } else {
        log('❌ No menu link found');
      }
    }
  } catch (error) {
    log('❌ Element not found within 10 seconds');
  }
}

// ---------- MODE: arena ----------
// Fight until the energy counter can't pay for another fight, so regenerated
// energy is spent every run and never sits at the cap.
async function arena(page) {
  await page.goto(BASE + '/arena/', { waitUntil: 'networkidle2' });
  const startMp = await readMp(page);
  log('⚡ Counter at start:', startMp);

let fights = 0;
  let cost = null; // estimated counter cost of one fight
while (fights < MAX_ARENA_FIGHTS) {
  await page.goto(BASE + '/arena/', { waitUntil: 'networkidle2' });
  const before = await readMp(page);
  if (cost && before !== null && before < cost) {
    log('🔋 Not enough energy for another fight (' + before + ' < ' + cost + ')');
    break;
  }
  const clicked = await clickSafe(page, '^\\s*attack\\s*$');
  if (!clicked) {
    log('⏹ No Attack button - out of energy or on cooldown');
    break;
  }
  fights++;
  await pause(2000, 4000);
  const after = await readMp(page);
  const text = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 160));
  log('⚔️ Fight ' + fights + ': counter ' + before + ' -> ' + after + ' | ' + text);
  if (before !== null && after !== null && before - after > 0) {
    const spent = before - after;
    cost = cost === null ? spent : Math.min(cost, spent);
  }
  if (/not enough|no energy|out of energy|no strength|rest/i.test(text)) {
    log('🔋 Game says out of energy');
    break;
  }
}
  log('🏁 Arena done. Fights this run: ' + fights + ', counter now: ' + (await readMp(page)));
}

// ---------- MODE: battles ----------
// Sign up ("Apply") for the scheduled battles like a player would: open the
// battles list, open each battle, press Apply if it is there. Nothing else.
const BATTLES = [
  'Valley of the Immortals',
  'Clan tournament',
  'Ancient Altars',
  'Clan coliseum',
  'King of the Immortals',
  ];

async function battles(page) {
  await sleep(rand(0, 45000)); // don't hit the exact same second every time
for (const name of BATTLES) {
  await page.goto(BASE + '/fights/', { waitUntil: 'networkidle2' });
  await pause();
  const opened = await clickSafe(page, '^\\s*' + name);
  if (!opened) {
    log('➖ ' + name + ': link not found');
    continue;
  }
  const applied = await clickSafe(page, '^\\s*(apply|join|sign up|register|take part)\\s*$');
  const text = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 200));
  log((applied ? '✅ ' : '➖ ') + name + (applied ? ': applied' : ': nothing to apply for') + ' | ' + text);
  await pause(2000, 5000);
}
}

(async () => {
  if (!USER || !PASS) {
    console.error('❌ Missing TIWAR_USER / TIWAR_PASS (add them as repository secrets)');
    process.exit(1);
  }
  log('🚀 Starting bot... mode: ' + MODE);

 const browser = await puppeteer.launch({
   executablePath: '/usr/bin/google-chrome',
   headless: true,
   args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
 });

 try {
   const page = await browser.newPage();
   const ua = (await browser.userAgent()).replace('HeadlessChrome', 'Chrome');
   await page.setUserAgent(ua);

  if (!(await login(page))) {
    process.exitCode = 1;
    return;
  }

  if (MODE === 'gold') await gold(page);
   else if (MODE === 'arena') await arena(page);
   else if (MODE === 'battles') await battles(page);
   else {
     console.error('❌ Unknown MODE: ' + MODE);
     process.exitCode = 1;
   }
   log('Current URL:', page.url());
   log('✅ Script finished');
 } finally {
   await browser.close();
 }
})();
