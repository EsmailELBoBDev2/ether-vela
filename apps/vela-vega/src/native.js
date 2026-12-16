const React = require('react');
const native = require('@amazon-devices/react-native-kepler');
const { onBackground } = require('./background');
const { createVegaKeyNormalizer } = require('./tv-input');

const listeners = new Set();
let sharedHandler = null;
let sharedNormalizer = null;
let detachBackground = null;

function handleKey(normalizer, event) {
  // A queued down must not start another hold after the background notification.
  const state = native.AppState.currentState;
  if (state == null || state === 'active') normalizer?.handle(event);
}

function ensureSharedTVHandler() {
  if (sharedHandler || !native.TVEventHandler) return;
  sharedNormalizer = createVegaKeyNormalizer({
    emit(event) {
      for (const listener of [...listeners]) {
        try {
          listener(event);
        } catch (error) {
          console.error('[VelaVega TVEventHandler]', error);
        }
      }
    },
  });
  detachBackground = onBackground(sharedNormalizer.background);
  const instance = new native.TVEventHandler();
  instance.enable(null, (_component, event) => {
    handleKey(sharedNormalizer, event);
  });
  sharedHandler = instance;
}

function teardownSharedTVHandler() {
  if (listeners.size > 0) return;
  if (sharedNormalizer) {
    detachBackground();
    detachBackground = null;
    sharedNormalizer.reset();
    sharedNormalizer = null;
  }
  if (sharedHandler) {
    sharedHandler.disable();
    sharedHandler = null;
  }
}

const BaseTVEventHandler = native.TVEventHandler;
const AdaptedTVEventHandler = BaseTVEventHandler
  ? Object.assign(
      function TVEventHandler(...args) {
        return new BaseTVEventHandler(...args);
      },
      BaseTVEventHandler,
      {
        prototype: BaseTVEventHandler.prototype,
        addListener(callback) {
          if (typeof callback !== 'function') return { remove() {} };
          listeners.add(callback);
          ensureSharedTVHandler();
          return {
            remove() {
              listeners.delete(callback);
              teardownSharedTVHandler();
            },
          };
        },
      },
    )
  : undefined;

function useAdaptedTVEventHandler(handler) {
  const latest = React.useRef(handler);
  latest.current = handler;
  const normalizer = React.useRef(null);
  if (!normalizer.current) {
    normalizer.current = createVegaKeyNormalizer({
      emit(event) {
        latest.current?.(event);
      },
    });
  }
  React.useEffect(() => {
    const detach = onBackground(normalizer.current.background);
    return () => {
      detach();
      normalizer.current.reset();
    };
  }, []);
  const onEvent = React.useCallback(event => {
    handleKey(normalizer.current, event);
  }, []);
  if (typeof native.useTVEventHandler === 'function') {
    native.useTVEventHandler(onEvent);
  }
}

module.exports = Object.create(native, {
  AccessibilityInfo: {
    enumerable: true,
    value: {
      ...native.AccessibilityInfo,
      // The spike uses static motion while the system animation runtime is qualified.
      isReduceMotionEnabled: async () => true,
    },
  },
  ...(AdaptedTVEventHandler
    ? {
        TVEventHandler: {
          enumerable: true,
          value: AdaptedTVEventHandler,
        },
      }
    : {}),
  useTVEventHandler: {
    enumerable: true,
    value: useAdaptedTVEventHandler,
  },
});
