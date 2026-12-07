// Expo's installed-web entry. Local documents cannot use path-based browser history.
import { ExpoRoot } from 'expo-router';
import { ctx } from 'expo-router/_ctx';

export function App() {
  return <ExpoRoot context={ctx} location="/" />;
}
