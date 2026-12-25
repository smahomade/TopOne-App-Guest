# Phone notifications: setup guide

Both apps can tell a phone about a new message while the app is closed: staff
hear about customers' messages and booking requests, and customers hear about
the salon's replies. The code is in place in both apps, and the Supabase part
(step 3) has been live since 25 December 2026. Steps 1 and 2 were done the same
day, so what's left is step 4 and the new versions. Until people have those, the
apps work as before.

You'll end up with:

- one Apple push key, added to both Expo projects
- one Firebase project with both Android apps in it, its key added to both Expo
  projects, and its `google-services.json` saved on Expo
- a small server function and a few database changes in Supabase

| | Customer app | Staff app |
| --- | --- | --- |
| iPhone bundle ID | `uk.co.topone.app` | `com.topone.admin` |
| Android package | `uk.co.topone.app` | `com.topone.admin` |
| Expo project | `@linax/aora` | `@linax/topone-admin` |

Sending is free: Expo, Apple and Google don't charge for it.

---

## 1. Apple: the push key

One key does for both apps. Apple lets you download it **once**, and an account
can only have two.

1. Go to <https://developer.apple.com/account/resources/authkeys/list> and
   click **+**.
2. Name it `TopOne notifications`, tick **Apple Push Notifications service
   (APNs)**, and click **Configure** next to it: environment **Sandbox &
   Production**, key restriction **Team Scoped (All Topics)**.
3. **Continue**, **Register**, then **Download**. Keep the `.p8` file somewhere
   private and note the **Key ID**. Never put it in this repo or in a message.
4. In each of the two Expo projects, open **Project settings > Credentials >
   iOS**, choose the app's bundle ID, and add the file under **Push key** with
   its Key ID and the Apple team ID.

The first iPhone build of each app after this has to be started in a terminal
without `--non-interactive`, so Expo can make a new provisioning profile that
allows notifications. With the old profile the build fails with a message about
the `aps-environment` entitlement.

## 2. Google: the Firebase project

Use the Google account that owns the Play Console, so the salon keeps it.

1. Go to <https://console.firebase.google.com/>, click **Create a project** and
   call it `TopOne`. Google Analytics isn't needed.
2. Click **Add app > Android** and enter `uk.co.topone.app`. Do the same again
   for `com.topone.admin`. Skip the steps about adding code.
3. In **Project settings > General**, download `google-services.json`. Do this
   after adding both apps: the one file then covers both.
4. In **Project settings > Service accounts**, click **Generate new private
   key**. This second file is a password: keep it private.
5. In each of the two Expo projects:
   - **Project settings > Credentials > Android**, choose the package, then
     **FCM V1 service account key > Add a service account key**, and upload the
     file from step 4.
   - **Project settings > Environment variables**, add `GOOGLE_SERVICES_JSON`:
     type **File**, visibility **Secret**, environment **production**, and
     upload `google-services.json` from step 3.
6. Delete the private key file from step 4 from your computer.

`app.config.js` in both apps reads `GOOGLE_SERVICES_JSON` during the build. An
Android build without it still succeeds, but its phones never get a
notification, so check that it's listed first:

```
npx eas-cli env:list --environment production
```

For a build on your own computer, put `google-services.json` in the app's folder
instead. Git ignores it there.

## 3. Supabase: the function and the database

Done on 25 December 2026, with the limits under **Good to know** added the same
day (`message_limits.sql` has one of them). If it ever has to be done again, do it in this order,
so nothing calls a function that isn't there yet:

1. Deploy `supabase/functions/send-phone-notifications` with JWT verification
   **off**. It checks a token of its own that only the database knows:

   ```
   supabase functions deploy send-phone-notifications --no-verify-jwt
   ```

2. Run `scripts/phone_notifications.sql` in the SQL editor. It's safe to run
   again.

Nothing is sent until a phone has a new version of the app and its owner has
said yes.

## 4. Before the new versions go out

- **Privacy page** on the website: say that if someone allows notifications, we
  keep their phone's notification address until they sign out or delete their
  account, and that notifications pass through Expo, Apple and Google without
  any names or message text.
- **Google Play > App content > Data safety**, both apps: add **Device or other
  IDs**, collected, not shared, for app functionality, required (Google's
  notification service gives an ID to every phone that opens the app).
- **App Store Connect > App Privacy**: add **Device ID**, linked to the person,
  not used for tracking, for app functionality.

## 5. Check it works

With the new version on a real iPhone and a real Android phone:

1. Staff app: sign in, say yes to notifications, and close the app. Send a
   booking request from the customer app. The phone should say "New booking
   request", and tapping it should open that request.
2. Customer app: say yes when it asks after the first message, and close the
   app. Reply from the staff app. The phone should say "The salon has replied",
   and tapping it should open that chat.
3. Sign out of the customer app and reply again. Nothing should arrive.

If nothing arrives, the Edge Function's replies are in `net._http_response`, and
the phones that will be told are in `push_tokens`. The end of
`scripts/phone_notifications.sql` has both queries.

## Good to know

- **If the live link is down,** an arriving notification also reloads the open
  conversation, because no banner drops down for the one on the screen.
- **Limits:** a staff phone goes quiet after 60 notifications in 10 minutes, so
  nobody can keep it ringing. The messages still arrive in the app. A staff login
  can have 50 phones, a customer's 10.
- **When people are asked:** staff on their first Home page after signing in,
  customers after their first message or booking request. Each is asked once.
  After that there's a **Notifications** row on Profile.
- **What it says:** never a name, a service, a date or any of the message,
  because it shows on a locked phone. The words are in `phone_notifications_for`
  in the SQL file.
- **Expo Go** can't receive them. It needs a real build.
- **Before moving an app to another Expo project,** clear its saved phones first,
  for example `delete from public.push_tokens where app = 'staff';`. Expo refuses
  a whole batch that mixes projects, so one old phone would silence all of them.
- **To turn it off** for everyone, run the two lines at the end of
  `scripts/phone_notifications.sql`.
