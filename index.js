const puppeteer = require('puppeteer-core');

// MODE = gold | arena | battles | rewards  (set by the workflow)
const MODE = (process.env.MODE || 'gold').toLowerCase();
const USER = process.env.TIWAR_USER;
const PASS = process.env.TIWAR_PASS;
const BASE = 'https://tiwar.net';
const MAX_ARENA_FIGHTS = Number(process.env.MAX_ARENA_FIGHTS || 45);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = (a, b) => Math.floor(a + Math.random() * (b - a));
const pause = (a = 1200, b = 3500) => sleep(rand(a, b));
const log = (...args) => console.log(...args);

// Click the first link/button whose text matches `source`, but NEVER anything
// that could spend gold or items (buy, activate, bonus, gold, shop, refill...)
// or touch the Christmas market / tree boxes (open, market, toy, fair, nytree).
async function clickSafe(page, source, fast = false) {
  const handle = await page.evaluateHandle((src) => {
    const re = new RegExp(src, 'i');
    const bad = /gold|buy|activate|purchase|bonus|shop|refill|restore|speed|donat|exchange|open|market|toy|fair|nytree/i;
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
  await (fast ? pause(500, 1200) : pause());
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
    log('URL: ' + page.url());
    const msg = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 200));
    log('Page says: ' + msg);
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
// energy is spent every run and never sits at the cap. Every 150 fights = +1 snowball.
// Energy regenerates ~0.7/s and a fight costs ~50, so ~2000 energy = ~40 fights.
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
  const clicked = await clickSafe(page, '^\\s*attack\\s*$', true);
  if (!clicked) {
    log('⏹ No Attack button - out of energy or on cooldown');
    break;
  }
  fights++;
  await pause(800, 1800);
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
  'Ancient Altars',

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
const REWARD_PAGES = ['/career/']; // Christmas market / tree boxes are deliberately NOT touched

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

// ---------- chests: Sage's hut daily chests + clan quest chests (dust) ----------
// Only clicks chest / open / take / collect / claim links. Anything mentioning gold, buy,
// market, tree etc. is skipped, and no query strings (tokens) are ever logged.
const CHEST_GOOD = 'chest|^\\s*(open|take|collect|claim|receive)\\b';
const CHEST_BAD = 'gold|buy|activate|purchase|bonus|shop|refill|restore|speed|donat|exchange|market|toy|fair|nytree|statschest|rating|go there|to the arena';

async function collectChests(page, path) {
  let clicked = 0;
  for (let i = 0; i < 10; i++) {
    await page.goto(BASE + path, { waitUntil: 'networkidle2' });
    const found = await page.evaluate((good, bad) => {
      const G = new RegExp(good, 'i');
      const B = new RegExp(bad, 'i');
      document.querySelectorAll('[data-pick]').forEach((e) => e.removeAttribute('data-pick'));
      for (const el of document.querySelectorAll('a, button, input[type=submit]')) {
        const href = el.getAttribute('href') || '';
        const imgs = [...el.querySelectorAll('img')].map((m) => (m.alt || '') + ' ' + (m.getAttribute('src') || '')).join(' ');
        const label = ((el.innerText || el.value || '') + ' ' + imgs).trim();
        if (B.test(label + ' ' + href)) continue;
        // clan quests: only take arena quests (we fight there anyway); skip league / career ones
        if (/^\s*take quest/i.test(label)) continue; // never take clan quests
        if (false) {
          let blk = el;
          for (let k = 0; k < 6 && blk.parentElement; k++) {
            if (blk.parentElement.innerText.length > 260) break;
            blk = blk.parentElement;
          }
          if (!/arena/i.test(blk.innerText) || /league|tournament|career/i.test(blk.innerText)) continue;
        }
        if (G.test(href) || G.test(label)) {
          el.setAttribute('data-pick', '1');
          return label.slice(0, 60) + ' -> ' + href.split('?')[0];
        }
      }
      return null;
    }, CHEST_GOOD, CHEST_BAD);
    if (!found) break;
    log('📦 ' + path + ': clicking ' + found);
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'networkidle2', timeout: 15000 }).catch(() => {}),
      page.click('[data-pick="1"]').catch(() => {}),
    ]);
    clicked++;
    await pause(1200, 2500);
  }
  await page.goto(BASE + path, { waitUntil: 'networkidle2' });
  const text = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 260));
  const links = await page.evaluate(() => [...document.querySelectorAll('a')].map((a) => (a.innerText || '').trim().slice(0, 18) + '>' + (a.getAttribute('href') || '').split('?')[0]).slice(0, 14).join(' ; '));
  log('📦 ' + path + ': chests clicked ' + clicked + ' | ' + text);
  log('🔗 ' + path + ': ' + links);
}

async function chests(page) {
  try {
    await page.goto(BASE + '/clan/', { waitUntil: 'networkidle2' });
    const clanQuest = await page.evaluate(() => {
      const hrefs = [...document.querySelectorAll('a')].map((x) => x.getAttribute('href') || '');
      return hrefs.find((h) => /^\/clan\/\d+\/quest\/?$/.test(h)) || null;
    });
    await quests(page);
    await collectChests(page, '/quest/');
    if (clanQuest) await collectChests(page, clanQuest);
  } catch (e) {
    log('⚠️ chests failed: ' + e.message);
  }
}

// ---------- quests: free daily quest work (no gold, no restore buttons) ----------
async function leagueFights(page) {
  await page.goto(BASE + '/league/', { waitUntil: 'networkidle2' });
  const left = await page.evaluate(() => {
    const m = document.body.innerText.match(/Fights left:\s*(\d+)/i);
    return m ? Number(m[1]) : 0;
  });
  if (!left) {
    log('🥊 League: no fights left');
    return;
  }
  const mp0 = await readMp(page);
  for (let i = 0; i < Math.min(left, 12); i++) {
    await page.goto(BASE + '/league/', { waitUntil: 'networkidle2' });
    // pick the Attack link whose opponent has the lowest Strength; never touch restore/buy links
    const picked = await page.evaluate(() => {
      document.querySelectorAll('[data-pick]').forEach((e) => e.removeAttribute('data-pick'));
      let best = null;
      for (const a of document.querySelectorAll('a')) {
        const t = (a.innerText || '').trim();
        const h = a.getAttribute('href') || '';
        if (!/^attack\b/i.test(t) || /gold|buy|restore|refill/i.test(t + ' ' + h)) continue;
        let el = a;
        let str = null;
        for (let k = 0; k < 6 && el && str === null; k++) {
          el = el.parentElement;
          const m = el && el.innerText.match(/Strength:\s*(\d+)/);
          if (m) str = Number(m[1]);
        }
        if (str !== null && (!best || str < best.str)) best = { a, str };
      }
      if (!best) return null;
      best.a.setAttribute('data-pick', '1');
      return best.str;
    });
    if (picked === null) {
      log('🥊 League: no attackable opponent');
      break;
    }
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'networkidle2', timeout: 15000 }).catch(() => {}),
      page.click('[data-pick="1"]').catch(() => {}),
    ]);
    const mp = await readMp(page);
    const txt = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 160));
    log('🥊 League fight ' + (i + 1) + ' vs strength ' + picked + ' | counter ' + mp + ' | ' + txt);
    await pause(1500, 3000);
    // league fights must not eat arena energy: stop if the counter dropped a lot
    if (mp0 && mp && mp0 - mp > 20) {
      log('⚠️ League fights cost energy (' + (mp0 - mp) + '), stopping them');
      break;
    }
  }
}

async function caveSearch(page) {
  await page.goto(BASE + '/quest/', { waitUntil: 'networkidle2' });
  const todo = await page.evaluate(() => {
    const m = document.body.innerText.match(/Search for resources[\s\S]{0,160}?Progress:\s*(\d+)\s*of\s*(\d+)/i);
    return m ? Number(m[1]) < Number(m[2]) : false;
  });
  if (!todo) return;
  await page.goto(BASE + '/cave/', { waitUntil: 'networkidle2' });
  const ok = await clickSafe(page, '^\\s*new search\\s*$');
  const text = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 260));
  const links = await page.evaluate(() => [...document.querySelectorAll('a, button, input[type=submit]')].map((a) => ((a.innerText || a.value || '').trim().slice(0, 20)) + '>' + (a.getAttribute('href') || '').split('?')[0]).slice(0, 14).join(' ; '));
  log('⛏️ Cave: new search clicked=' + ok + ' | ' + text);
  log('🔗 cave: ' + links);
  if (ok) {
    const go = await clickSafe(page, '^\\s*(search|start|begin|dig|extract|go)\\b');
    if (go) log('⛏️ Cave: search started');
  }
}

async function quests(page) {
  await extraQuests(page);
  try {
    await leagueFights(page);
  } catch (e) {
    log('⚠️ league failed: ' + e.message);
  }
  try {
    await caveSearch(page);
  } catch (e) {
    log('⚠️ cave failed: ' + e.message);
  }
}

// ---------- arena loop: one long run that fights every 34-46 min on its own ----------
// GitHub's cron is often late or skipped, so the job keeps itself alive and starts its own successor.
async function arenaLoop(page) {
  const LOOP_MS = Number(process.env.LOOP_MINUTES || 320) * 60000;
  const end = Date.now() + LOOP_MS;
  let n = 0;
  for (;;) {
    const start = Date.now();
    n++;
    log('🔁 Arena cycle ' + n);
    try {
      await arena(page);
      await chests(page);
      { const h = new Date().getUTCHours(); if (h === 13 || h === 20) await battles(page); } // altars quest battle (14:00 and 21:00 UTC)
    } catch (e) {
      log('⚠️ cycle failed: ' + e.message);
    }
    const next = start + rand(34, 46) * 60000; // random 34-46 min between cycle starts
    if (next >= end) break;
    log('⏳ Next cycle in ' + Math.round((next - Date.now()) / 60000) + ' min');
    await sleep(Math.max(0, next - Date.now()));
    await page.goto(BASE + '/', { waitUntil: 'networkidle2' }).catch(() => {});
    if (!(await page.$('.exp_bar'))) {
      log('🔑 Session lost, logging in again');
      if (!(await login(page))) throw new Error('re-login failed');
    }
  }
  log('🏁 Loop finished after ' + n + ' cycles');
}

// ---------- extra quests: coliseum + campaign (free attempts, energy-guarded) ----------
// Only tried while the matching quest is unfinished. If a try costs arena energy, it is switched off.
const extras = { coliseum: true, campaign: true };

async function tryExtra(page, key, url, btn, questRe) {
  if (!extras[key]) return;
  await page.goto(BASE + '/quest/', { waitUntil: 'networkidle2' });
  const prog = await page.evaluate((src) => {
    const m = document.body.innerText.match(new RegExp(src, 'i'));
    return m ? [Number(m[1]), Number(m[2])] : null;
  }, questRe);
  if (!prog || prog[0] >= prog[1]) return;
  for (let i = 0; i < prog[1] - prog[0]; i++) {
    await page.goto(BASE + url, { waitUntil: 'networkidle2' });
    const mp0 = await readMp(page);
    const ok = (await clickSafe(page, btn)) || (key === 'campaign' && (await clickSafe(page, '^\\s*fight!?\\s*$')));
    if (!ok) {
      log('➖ ' + key + ': button not found');
      break;
    }
    if (key === 'coliseum') {
      // live coliseum fight: only press Attack (never dodge / tincture / stone / herb / escape)
      const t0 = Date.now(); const until = t0 + 6 * 60000; let hits = 0, miss = 0;
      while (Date.now() < until) {
        await sleep(rand(2500, 4500));
        const hit = await clickSafe(page, '^\\s*attack(\\s+another player)?\\s*$');
        if (hit) { hits++; miss = 0; } else { miss++; await page.goto(BASE + url, { waitUntil: 'networkidle2' }).catch(() => {}); }
        if (!hit && ((hits > 0 && miss >= 4) || Date.now() > t0 + 120000 && hits === 0)) break;
      }
      log('🗡️ coliseum attacks: ' + hits);
    } else if (key === 'campaign') {
      // campaign: press Fight! on each enemy (the Buy more button is never touched)
      for (let r = 0; r < 3; r++) {
        await sleep(rand(1500, 3000));
        const f = await clickSafe(page, '^\\s*fight!?\\s*$');
        log('🗡️ campaign fight ' + (r + 1) + ': ' + f);
        if (!f) break;
        for (let h = 0; h < 16; h++) {
          await sleep(rand(1200, 2200));
          const a = await clickSafe(page, '^\\s*attack monster\\s*$');
          if (!a) break;
        }
        await sleep(rand(3000, 5000));
        await page.goto(BASE + url, { waitUntil: 'networkidle2' }).catch(() => {});
        await clickSafe(page, btn);
      }
    } else await sleep(rand(15000, 25000));
    await page.goto(BASE + url, { waitUntil: 'networkidle2' });
    const mp1 = await readMp(page);
    const txt = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 220));
    log('🎯 ' + key + ' try ' + (i + 1) + ' | counter ' + mp0 + ' -> ' + mp1 + ' | ' + txt);
    if (mp0 && mp1 && mp0 - mp1 > 20) {
      extras[key] = false;
      log('⚠️ ' + key + ' costs energy, switched off');
      break;
    }
  }
}

async function extraQuests(page) {
  try {
    await tryExtra(page, 'coliseum', '/coliseum/', '^\\s*to queue\\s*$', 'Take part in 3 coliseum battles\\s*Progress:\\s*(\\d+)\\s*of\\s*(\\d+)');
  } catch (e) {
    log('⚠️ coliseum failed: ' + e.message);
  }
  try {
    await tryExtra(page, 'campaign', '/campaign/', '^\\s*go camp', 'Fight 3 times in the campaign\\s*Progress:\\s*(\\d+)\\s*of\\s*(\\d+)');
  } catch (e) {
    log('⚠️ campaign failed: ' + e.message);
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
    else if (MODE === 'arena') await arenaLoop(page);
   else if (MODE === 'battles') await battles(page);
    else if (MODE === 'rewards') { await rewards(page); await chests(page); }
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
