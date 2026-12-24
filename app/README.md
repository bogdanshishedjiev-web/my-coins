# My Coins app

A money tracker where you drag coins to record spending. One web app for phone and computer.
Records live on the device and in one Google Sheet in the owner's Drive. No server of our own.

- `public/` is the whole app. It has no build step and is published as it is.
- `public/config.js` holds the Google sign-in number (client ID). Empty means "this device only".
- `test/` has the tests. They use made-up data and an imitation of Google.

```
npm start               # then open http://localhost:8080/?demo for made-up data
npm run stamp           # after every edit in public/, so phones notice the new version
npm test                # rules, import and Google Sheet sync
npm run test:browser    # the real app in a browser, needs Playwright
```

Never put real records, passwords or keys in this repository.

SQL runs on [sql.js](https://github.com/sql-js/sql.js) 1.17.0 (MIT licence, in `public/vendor/`).
The original first version of the app is in the folder above and is kept unchanged.
