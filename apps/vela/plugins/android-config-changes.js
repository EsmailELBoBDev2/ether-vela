// Keep the React tree and playback alive through DeX and display configuration changes.
const { AndroidConfig, withAndroidManifest } = require('expo/config-plugins');

const CONFIG_CHANGES = ['navigation', 'colorMode', 'density', 'keyboard', 'keyboardHidden', 'uiMode', 'fontScale'];

/** The activity's `android:configChanges` value with `changes` added, keeping existing entries and order. */
function withConfigChanges(value, changes = CONFIG_CHANGES) {
  const set = new Set((value ?? '').split('|').filter(Boolean));
  for (const change of changes) set.add(change);
  return [...set].join('|');
}

function withAndroidConfigChanges(config) {
  return withAndroidManifest(config, mod => {
    const application = mod.modResults.manifest.application?.[0];
    const activity = application?.activity?.find(item => item.$['android:name'] === '.MainActivity');
    if (!activity) throw new Error('Config changes need the .MainActivity declaration');
    activity.$['android:configChanges'] = withConfigChanges(activity.$['android:configChanges']);
    AndroidConfig.Manifest.addMetaDataItemToMainApplication(application, 'com.samsung.android.keepalive.density', 'true');
    return mod;
  });
}

module.exports = withAndroidConfigChanges;
module.exports.withConfigChanges = withConfigChanges;
