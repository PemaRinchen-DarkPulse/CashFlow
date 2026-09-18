const fs = require('fs');
const path = require('path');

const skipNative = { platforms: { android: null, ios: null } };

// Match app.config.js: do not autolink Firebase until google-services.json exists.
const hasGoogleServices = fs.existsSync(path.join(__dirname, 'google-services.json'));

module.exports = {
  dependencies: hasGoogleServices
    ? {}
    : {
        '@react-native-firebase/app': skipNative,
        '@react-native-firebase/crashlytics': skipNative,
        '@react-native-firebase/analytics': skipNative,
      },
};
