const fs = require('fs');
const path = require('path');

const FIREBASE_PLUGINS = [
  '@react-native-firebase/app',
  '@react-native-firebase/crashlytics',
  '@react-native-firebase/analytics',
];

function pluginName(plugin) {
  return Array.isArray(plugin) ? plugin[0] : plugin;
}

/**
 * Crashlytics/Analytics need google-services.json. That file is gitignored and
 * is often missing, so EAS prebuild used to die on the Firebase plugin. Skip
 * the native wiring until the file is actually in this folder; JS telemetry
 * already no-ops when the native modules are absent.
 */
module.exports = ({ config }) => {
  const hasGoogleServices = fs.existsSync(path.join(__dirname, 'google-services.json'));
  const plugins = (config.plugins ?? []).filter(
    (plugin) => hasGoogleServices || !FIREBASE_PLUGINS.includes(pluginName(plugin))
  );

  if (!hasGoogleServices) {
    return {
      ...config,
      plugins,
      autolinking: {
        ...config.autolinking,
        exclude: [...(config.autolinking?.exclude ?? []), ...FIREBASE_PLUGINS],
      },
    };
  }

  return {
    ...config,
    android: {
      ...config.android,
      googleServicesFile: './google-services.json',
    },
    plugins,
  };
};
