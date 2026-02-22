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
  await page.waitForSelector('.btn');
  await page.click('.btn');

  // Log if button was clicked
  console.log("✅ Button clicked");

  // Log current URL
  console.log("Current URL:", page.url());

  // Fill out a form (CHANGE selectors and values)
//   await page.waitForSelector('#name');
//   await page.type('#name', 'John Doe');

//   await page.waitForSelector('#email');
//   await page.type('#email', 'john.doe@example.com');

//   // Submit the form (CHANGE selector)
//     await page.click('#submit');

//   // Check if welcome message appears (CHANGE selector)
//   try {
//     await page.waitForSelector('.welcome-message', { timeout: 5000 });
//     console.log("✅ Welcome message found");
//   } catch (e) {
//     console.log("❌ Welcome message not found");
//   }

  console.log("✅ Script finished");

  await browser.close();
})();