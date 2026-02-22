const puppeteer = require('puppeteer-core');

(async () => {
  console.log("🚀 Starting bot...");

  const browser = await puppeteer.launch({
    executablePath: '/usr/bin/google-chrome',
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage'
    ]
  });

  const page = await browser.newPage();

  // 🔥 CHANGE THIS TO YOUR TARGET WEBSITE
  await page.goto('https://tiwar.net', {
    waitUntil: 'networkidle2'
  });

  console.log("✅ Page loaded");

  // 🔥 Example click (CHANGE selector)
  // await page.waitForSelector('#button');
  // await page.click('#button');

  console.log("✅ Script finished");

  await browser.close();
})();