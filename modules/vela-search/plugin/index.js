// The in-app search intent (intent/VelaSearchIntent.swift), added to the app target at an Apple TV
// prebuild (EXPO_TV=1) and nowhere else. It must be compiled into the app itself: the system finds
// app intents in the app's own extracted metadata, which code in a pod does not reach. iPhone, iPad
// and Android prebuilds are left exactly as they were.
const fs = require('fs');
const path = require('path');
const { IOSConfig, withDangerousMod, withXcodeProject } = require('expo/config-plugins');

const FILE = 'VelaSearchIntent.swift';
const SOURCE = path.join(__dirname, '..', 'intent', FILE);

const isTV = () => /^(1|true|yes|on)$/i.test(process.env.EXPO_TV ?? '');

/** The intent's source in the app target's group and Sources phase. Adding it twice does nothing. */
function addIntentSource(project, projectName) {
  const filepath = `${projectName}/${FILE}`;
  if (project.hasFile(filepath)) return false;
  IOSConfig.XcodeUtils.addBuildSourceFileToGroup({ filepath, groupName: projectName, project });
  return true;
}

function withSearchIntent(config) {
  if (!isTV()) return config;
  config = withDangerousMod(config, ['ios', mod => {
    const folder = path.join(mod.modRequest.platformProjectRoot, mod.modRequest.projectName);
    fs.mkdirSync(folder, { recursive: true });
    fs.copyFileSync(SOURCE, path.join(folder, FILE));
    return mod;
  }]);
  return withXcodeProject(config, mod => {
    addIntentSource(mod.modResults, mod.modRequest.projectName);
    return mod;
  });
}

module.exports = withSearchIntent;
module.exports.addIntentSource = addIntentSource;
module.exports.FILE = FILE;
