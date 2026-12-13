# Away We Go Site

Public website for Away We Go.

## Local development

```bash
pnpm install
pnpm dev
```

Open `http://localhost:3000`.

## Tests

```bash
pnpm test:e2e
```

## Production

The production site is intended to live at `https://awaywegoapp.com`.

## Email app entry

Use `https://awaywegoapp.com/open` for an email's **Open the app** link. Keep
that destination direct: email click-tracking redirects can prevent iOS from
recognizing the associated domain. The AASA route includes `/open` and preserves
`/invite/*`. The fallback page offers the registered `awaywego://open` app scheme
and the App Store without an automatic redirect.

After deployment, verify the production AASA response and Apple's CDN, then test
a direct link from Mail on an iPhone with the released app installed. Association
refresh, browser choice, and the user's previous opening preference affect
universal links; a browser test alone cannot prove the installed app opens.
This entry opens the app without selecting a draft or applying a promo code.

Apple references: [Supporting associated domains](https://developer.apple.com/documentation/xcode/supporting-associated-domains)
and [Debugging universal links](https://developer.apple.com/documentation/technotes/tn3155-debugging-universal-links).

## Guest photo invitations

The app shares `/photos#staging/<capability>` or `/photos#production/<capability>`.
The dedicated static page has no analytics, cookies, or referrer. Configure the
public AWG project references `AWG_PHOTO_PROJECT_STAGING` and
`AWG_PHOTO_PROJECT_PRODUCTION` on the site before enabling the corresponding
trip-photo-requests relay. Guests grant the named organizer a copy only when
they press Send. Uncollected uploads expire after 72 hours.

The shared form in `public/photos/invite.html`, upload controller, control styles,
JPEG and retry modules, and their unit tests come from
[`travel-stack-ios/packages/photo-requests-web`](https://github.com/Away-We-Go-App/travel-stack-ios/tree/main/packages/photo-requests-web).
Edit those files once in the package, run `node sync.mjs` there and check both
sites with `node sync.mjs --check`. The site build checks its own pinned digest
with `node scripts/check-photo-request.mjs invite.html`.

Keep the trip copy, date formatting and allowed service in `public/photos/brand.mjs`.
The page shell, `photos.css` and `postboy.mjs` own the travel artwork and silent
Magic Builder loop. The movie loads only during transfer. The poster stays
available when movement is reduced, data saving is requested or playback fails.
The page keeps unresolved files in memory for retry. Reloading clears them.

Run `node --test tests/photo-request-*.test.mjs` and
`CHROME_CHANNEL=chrome node --test tests/photo-request.browser.mjs` for the guest flow.
To test the production rewrite and security headers, run `pnpm build` and
`pnpm start`, then set `AWG_PHOTO_TEST_ORIGIN` to the local origin for the
browser command. The tests intercept the relay with synthetic responses.
