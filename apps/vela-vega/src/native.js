const React = require('react');
const native = require('@amazon-devices/react-native-kepler');
const { createVegaKeyNormalizer } = require('./tv-input');

const listeners = new Set();
let sharedHandler = null;
let sharedNormalizer = null;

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
  const instance = new native.TVEventHandler();
  instance.enable(null, (_component, event) => {
    if (sharedNormalizer) sharedNormalizer.handle(event);
  });
  sharedHandler = instance;
}

function teardownSharedTVHandler() {
  if (listeners.size > 0) return;
  if (sharedNormalizer) {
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
  React.useEffect(() => () => {
    normalizer.current?.reset();
  }, []);
  const onEvent = React.useCallback(event => {
    normalizer.current?.handle(event);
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
