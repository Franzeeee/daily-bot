const puppeteer = require('puppeteer');

(async () => {
  console.log("Starting bot...");

  const browser = await puppeteer.launch({
    headless: "new",
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  });

  const page = await browser.newPage();

  await page.goto('tiwar.net', {
    waitUntil: 'networkidle2'
  });

  // Change this selector
  await page.waitForSelector('.btn');
  await page.click('.btn');

  console.log("Clicked successfully!");

  await browser.close();
})();