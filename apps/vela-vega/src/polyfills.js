import { URL, URLSearchParams } from 'react-native-url-polyfill';

// Kepler 0.83's URL parser does not resolve relative HLS segments against a file URL.
const nativeURL = globalThis.URL;
URL.createObjectURL = nativeURL.createObjectURL?.bind(nativeURL);
URL.revokeObjectURL = nativeURL.revokeObjectURL?.bind(nativeURL);
globalThis.URL = URL;
globalThis.URLSearchParams = URLSearchParams;

// RN 0.83 on Vega ships abort-controller without the newer DOM convenience method.
const signalPrototype = Object.getPrototypeOf(new AbortController().signal);
if (!signalPrototype.throwIfAborted) {
  Object.defineProperty(signalPrototype, 'throwIfAborted', {
    configurable: true,
    value() {
      if (!this.aborted) return;
      if (this.reason !== undefined) throw this.reason;
      const error = new Error('The operation was aborted');
      error.name = 'AbortError';
      throw error;
    },
  });
}
