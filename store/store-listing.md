# Store listing: TopOne customer app

Text and answers to paste into Google Play Console and App Store Connect for
the customer app (`uk.co.topone.app`). The data-collection answers are in
[data-disclosure.md](data-disclosure.md), and the staff app has its own file in
the TopOne-App-Admin repo.

Character limits are shown in brackets after each field. Every field below fits
its limit.

## Shared details

| Field | Value |
| --- | --- |
| Developer / seller | Top One Class Limited (shown as "TopOne Hair & Beauty" on Google Play) |
| Privacy policy URL | https://topone.co.uk/privacy/ |
| Account deletion URL | https://topone.co.uk/app-delete-account/ |
| Support / contact page | https://topone.co.uk/contact-us/ |
| Website | https://topone.co.uk |
| Support email | enquiriesrichmond@top1one.co.uk |
| Price | Free, no in-app purchases, no ads |
| Countries | United Kingdom to start (more can be added later) |
| Copyright (Apple) | © 2026 Top One Class Limited |

---

## Google Play

**App name** (30)

```text
TopOne Hair & Beauty
```

**Short description** (80)

```text
Browse the TopOne menu, request appointments and message the salon in one place.
```

**Full description** (4,000)

```text
TopOne Hair & Beauty is the official app for TopOne, the hair and beauty salon in London.

Browse the full service menu, pick the services you want, choose the dates and times that suit you, and send your booking request straight to the salon. The team replies in the app to arrange your appointment.

What you can do:
• See every service on the menu, with prices and how long each one takes
• Put together a booking request with one or more services and your preferred dates
• Message the salon, and get a notification when it replies
• See the salon's address and opening hours
• Catch up on what's on: the latest offers and news from the salon
• Browse the Collection, a gallery of recent looks by our stylists
• Look around as a guest, or sign in with your email or Google account
• Delete your account at any time from your profile

The app doesn't take payments. You pay at the salon as usual.
```

**Category:** Beauty

**Contact details:** email `enquiriesrichmond@top1one.co.uk`, website
`https://topone.co.uk`, phone: the business number you verified (or the salon
landline as this app's support phone).

### Graphics

| Asset | Size | Source |
| --- | --- | --- |
| App icon | 512 × 512 PNG | `graphics/play-icon-512.png`, scaled down from `assets/icon.png` |
| Feature graphic | 1024 × 500 PNG or JPG | `graphics/play-feature-1024x500.png`, the logo on the cream background |
| Phone screenshots | 2 to 8, exactly 9:16, e.g. 1080 × 1920 (1080 × 2400 is refused) | `graphics/play-screenshots/`, six made from the real app. Home is left out because its offers have end dates. Android version 10 still has the half-hour buttons in the fourth: use `graphics/next-android-version/4-dates.png` once a version with the time wheel is out |

Suggested screenshots, in order:

1. Home, showing the What's on banner and the latest Collection
2. Services menu with prices
3. Choosing dates and an exact time for a booking request
4. Messages, showing a conversation with the salon
5. Choose a salon, showing addresses and opening hours
6. Collection gallery

### App content forms (Policy → App content)

| Form | Answer |
| --- | --- |
| Privacy policy | https://topone.co.uk/privacy/ |
| Ads | No, the app doesn't contain ads |
| App access | Some features need a sign-in. Give the review account (see below) |
| Content rating | See "Content rating" below |
| Target audience | 18 and over (adults booking salon services) |
| News app | No |
| COVID-19 apps | No |
| Data safety | See [data-disclosure.md](data-disclosure.md) |
| Government app | No |
| Financial features | None |
| Health | None (laser treatments are cosmetic, and the app only takes booking requests) |
| Advertising ID | No, the app doesn't use it. Check the release build's manifest has no `AD_ID` permission |

### Content rating (IARC questionnaire)

- **Category:** All other app types (not a game, not a reference or news app).
- **Violence, sexual content, bad language, drugs, alcohol, tobacco,
  gambling:** No to all.
- **Can users interact or exchange content?** Yes. Customers send text
  messages to the salon. This only adds a "Users interact" note; it doesn't
  raise the age rating.
- **Shares the user's location with others?** No.
- **Digital purchases?** No.

Expected result: PEGI 3 / Everyone.

---

## App Store

**Name** (30)

```text
TopOne Hair & Beauty
```

**Subtitle** (30)

```text
Salon menu, bookings and chat
```

**Promotional text** (170). This can be changed at any time without a new
review.

```text
See what's on at TopOne: browse the latest offers, explore our stylists' newest looks and send a booking request in a few taps.
```

**Description** (4,000). Same as Google Play, except it doesn't mention
Google sign-in, because the iPhone app is email-only for now.

```text
TopOne Hair & Beauty is the official app for TopOne, the hair and beauty salon in Richmond, London.

Browse the full service menu, pick the services you want, choose the dates and times that suit you, and send your booking request straight to the salon. The team replies in the app to arrange your appointment.

What you can do:
• See every service on the menu, with prices and how long each one takes
• Put together a booking request with one or more services and your preferred dates
• Message the salon, and get a notification when it replies
• See the salon's address and opening hours
• Catch up on what's on: the latest offers and news from the salon
• Browse the Collection, a gallery of recent looks by our stylists
• Look around as a guest, or create an account with your email
• Delete your account at any time from your profile

The app doesn't take payments. You pay at the salon as usual.
```

**Keywords** (100). These are comma-separated with no spaces. The words in the
app name are left out because Apple already searches those.

```text
salon,hairdresser,haircut,colour,balayage,blow dry,booking,appointment,richmond,london,laser
```

**Categories:** Primary: Lifestyle. Apple has no Beauty category.

**URLs:** Support `https://topone.co.uk/contact-us/`, Marketing
`https://topone.co.uk`, Privacy policy `https://topone.co.uk/privacy/`.

### Screenshots

- **iPhone, 6.9-inch, 1320 × 2868** (required). Six in
  `graphics/appstore-screenshots/iphone-6.9/`, the same screens and captions
  as the Google Play set, made from the iPhone 17 Pro Max pictures the iPhone
  check on GitHub takes (exactly this size).
- **iPad, 13-inch, 2064 × 2752** (required). The app supports iPad
  (`ios.supportsTablet: true`), so Apple wants iPad screenshots too. Six in
  `graphics/appstore-screenshots/ipad-13/`, made from the check's 13-inch
  iPad Pro pictures. iPadOS 26 draws a window-resize handle in the
  bottom-right corner; it's painted over in these.

**On iPad the app turns sideways.** `"orientation": "portrait"` only applies
to iPhone. For iPad, Expo adds all four orientations, because App Store
Connect rejects iPad apps without them. iPadOS also lets people resize the
app's window. Apple reviewers often test on an iPad, so the iPhone check on
GitHub also runs the largest and smallest iPads, upright and sideways
(`.maestro/ipad-sideways.yaml`).

### Age rating

Answer **None / No** to everything. Answer **Yes** to messaging, because
customers message the salon. Apple works out the rating from the answers.

### App Privacy

See [data-disclosure.md](data-disclosure.md), "Apple App Store — Privacy
nutrition label".

### Export compliance

The app uses only standard HTTPS. Answer that it uses encryption that's
**exempt** (standard encryption only). `app.json` already says so
(`ITSAppUsesNonExemptEncryption: false`), so App Store Connect shouldn't ask.

---

## App review details (both stores)

**Review account:** to be created before the first submission. Use a dedicated
customer account with a confirmed email and a real-looking name, and nobody's
personal details. Put its email and password in both stores' review forms.

**Notes for the reviewer** (paste into App Store Connect "Notes" and the Play
"App access" instructions):

```text
TopOne Hair & Beauty is the booking app for a hair and beauty salon in London.

You can browse the app as a guest. To try booking requests and messages, sign in with the test account above.

How booking works: choose services on the Services tab, pick preferred dates and times, and send the request. Salon staff reply in the Messages tab. The app does not take payments.

Account deletion: Profile → Delete Account.
```

---

## To do before submitting

- [ ] Create the review account and confirm its email.
- [ ] Decide on the Google profile picture link (see [data-disclosure.md](data-disclosure.md)). The sign-up trigger still copies it into `profiles.avatar_url`, and 2 profiles have one.
- [x] Check every screen on an iPad, upright and sideways. All load and fit on the 13-inch iPad Pro (22 December 2026).
- [x] Make the feature graphic and take the screenshots.
- [x] Check the App Store icon has no transparent areas. Every pixel of `assets/icon.png` is solid.
- [ ] Sign in with Apple, if Google sign-in is turned on for iPhone (Apple guideline 4.8).
