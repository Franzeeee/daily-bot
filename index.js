const puppeteer = require('puppeteer-core');

(async () => {
  console.log("Starting bot...");

  const browser = await puppeteer.launch({
    executablePath: '/usr/bin/google-chrome',
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  });

  const page = await browser.newPage();
  await page.goto('https://tiwar.net', { waitUntil: 'networkidle2' });

  console.log("Page loaded!");

  await browser.close();
})();