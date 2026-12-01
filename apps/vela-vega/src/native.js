const native = require('@amazon-devices/react-native-kepler');

module.exports = Object.create(native, {
  AccessibilityInfo: {
    enumerable: true,
    value: {
      ...native.AccessibilityInfo,
      // The spike uses static motion while the system animation runtime is qualified.
      isReduceMotionEnabled: async () => true,
    },
  },
});
