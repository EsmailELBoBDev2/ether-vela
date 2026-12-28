import { AppRegistry } from 'react-native';
import './src/polyfills';
import { App } from './src/App';
import { config } from './src/config';
import { name } from './app.json';

if (config.guideDiagnostics) console.info('VelaVega phase bundleReady');
AppRegistry.registerComponent(name, () => App);
