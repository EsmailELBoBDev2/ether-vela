// Leanback uses a landscape banner. Match the native launch window to the JS splash.
const fs = require('node:fs/promises');
const path = require('node:path');
const { AndroidConfig, withAndroidColors, withAndroidManifest, withAndroidStyles, withDangerousMod } = require('expo/config-plugins');

const banner = 'vela_tv_banner';
const background = 'splashscreen_background';

module.exports = function withAndroidTVShell(config) {
  if (process.env.EXPO_TV !== '1') return config;
  const color = config.android?.backgroundColor ?? config.backgroundColor ?? '#090b0e';

  config = withDangerousMod(config, ['android', async mod => {
    const drawable = path.join(mod.modRequest.platformProjectRoot, 'app/src/main/res/drawable-xhdpi');
    await fs.mkdir(drawable, { recursive: true });
    await fs.copyFile(
      path.join(__dirname, 'assets/vela-tv-banner.png'),
      path.join(drawable, `${banner}.png`),
    );
    return mod;
  }]);
  config = withAndroidManifest(config, mod => {
    AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults).$['android:banner'] = `@drawable/${banner}`;
    return mod;
  });
  config = withAndroidColors(config, mod => {
    mod.modResults = AndroidConfig.Colors.assignColorValue(mod.modResults, { name: background, value: color });
    return mod;
  });
  return withAndroidStyles(config, mod => {
    const splash = mod.modResults.resources.style.find(style => style.$.name === 'Theme.App.SplashScreen');
    if (!splash) throw new Error('Android TV requires Expo’s launch theme');
    for (const name of ['android:windowBackground', 'android:windowSplashScreenBackground']) {
      const items = splash.item ?? [];
      splash.item = [...items.filter(item => item.$.name !== name), { $: { name }, _: `@color/${background}` }];
    }
    return mod;
  });
};
