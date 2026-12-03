const { TurboModuleRegistry } = require('react-native');

/**
 * Returns the native VelaKeystore TurboModule when linked in the Vega runtime,
 * or null in test/host environments where the native library is absent.
 */
function getVelaKeystore() {
  try {
    return TurboModuleRegistry.get('VelaKeystore') ?? null;
  } catch {
    return null;
  }
}

module.exports = { getVelaKeystore };
