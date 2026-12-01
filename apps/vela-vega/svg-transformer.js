const upstream = require('@react-native/metro-babel-transformer');

exports.transform = function transform({ src, filename, options }) {
  const source = filename.endsWith('.svg')
    ? `module.exports = ${JSON.stringify(`data:image/svg+xml;base64,${Buffer.from(src).toString('base64')}`)};`
    : src;
  return upstream.transform({ src: source, filename, options });
};
