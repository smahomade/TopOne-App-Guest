// Everything else lives in app.json; this file only adds two things from Google
// that aren't kept in this public repo.
//
// 1. The Google sign-in config plugin, which needs the iOS OAuth client ID.
//
// The plugin registers the reversed iOS client ID as a URL scheme, which the
// Google sign-in screen on iOS returns to. The ID comes from the environment
// (.env locally, EAS environment variables for cloud builds), like the
// Supabase keys. Without it the plugin is left out, and the app hides the
// Google button on iOS (see lib/googleSignIn.ts). Android needs no plugin
// options: Google matches the app by package name and signing certificate.
//
// 2. google-services.json, which lets Google deliver phone notifications to
// Android. On Expo's servers it's the file variable GOOGLE_SERVICES_JSON (see
// docs/phone-notifications-setup.md); on this computer, the file itself.
// Without it the app still builds and works, but Android gets no notifications.

const { existsSync } = require('fs');
const { join } = require('path');

const GOOGLE_SERVICES_FILE = 'google-services.json';
const GOOGLE_SIGNIN_PLUGIN = '@react-native-google-signin/google-signin';
const IOS_CLIENT_ID_SUFFIX = '.apps.googleusercontent.com';

module.exports = ({ config }) => {
  const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID?.trim();
  const plugins = (config.plugins ?? []).filter(
    (plugin) => (Array.isArray(plugin) ? plugin[0] : plugin) !== GOOGLE_SIGNIN_PLUGIN,
  );

  if (iosClientId) {
    if (!iosClientId.endsWith(IOS_CLIENT_ID_SUFFIX)) {
      throw new Error(
        `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID should end with "${IOS_CLIENT_ID_SUFFIX}" (it's the iOS client ID from Google Cloud, not the web one).`,
      );
    }

    plugins.push([
      GOOGLE_SIGNIN_PLUGIN,
      { iosUrlScheme: `com.googleusercontent.apps.${iosClientId.slice(0, -IOS_CLIENT_ID_SUFFIX.length)}` },
    ]);
  }

  const googleServicesFile =
    process.env.GOOGLE_SERVICES_JSON ||
    (existsSync(join(__dirname, GOOGLE_SERVICES_FILE)) ? `./${GOOGLE_SERVICES_FILE}` : undefined);

  return {
    ...config,
    android: { ...config.android, ...(googleServicesFile ? { googleServicesFile } : {}) },
    plugins,
  };
};
