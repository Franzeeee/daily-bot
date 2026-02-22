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
  await page.goto('https://tiwar.net/?sign_in=1', {
    waitUntil: 'networkidle2'
  });

  console.log("✅ Page loaded");

  // Log current URL
  console.log("Current URL:", page.url());

  // Fill out a for input with login name
    await page.waitForSelector('#login');
    await page.type('#login', 'berliners son');

    await page.waitForSelector('input[name="pass"]');
    await page.type('input[name="pass"]', 'peter121881');

    // Wait for the submit input to appear
    await page.waitForSelector('input[type="submit"]');

    // Click the submit button
    await page.click('input[type="submit"]');

  // Check if welcome message appears (CHANGE selector)
  try {
    await page.waitForSelector('.exp_bar', { timeout: 5000 });
    console.log("✅ exp bar found");
  } catch (e) {
    console.log("❌ exp bar not found");
  }

    console.log("Current URL:", page.url());



  console.log("✅ Script finished");

  await browser.close();
})();