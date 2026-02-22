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

    await page.goto('https://tiwar.net/trade/exchange', {
        waitUntil: 'networkidle2'
    });

    try {
        await page.waitForSelector('span.small.grey', { timeout: 10000 });

        const text = await page.$eval(
            'span.small.grey',
            el => el.textContent.trim()
        );

        console.log("✅ Element found");
        console.log("📦 Text:", text);

        const firstLink = await page.$('.menuList a');

        if (firstLink) {
        await firstLink.click();
        console.log("✅ First menu link clicked");
        } else {
        console.log("❌ No menu link found");
        }

        console.log("✅ Gold collected");

    } catch (error) {
    console.log("❌ Element not found within 10 seconds");
    }
    
  } catch (e) {
    console.log("❌ exp bar not found");
  }

    console.log("Current URL:", page.url());



  console.log("✅ Script finished");

  await browser.close();
})();