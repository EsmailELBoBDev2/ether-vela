const TV_OFFSET = 1_000_000;

/** @param {number | undefined} base @param {boolean} tv */
function playVersionCode(base, tv) {
  if (!Number.isInteger(base) || base < 1 || base >= TV_OFFSET) {
    throw new Error('Android base versionCode must be an integer between 1 and 999999');
  }
  return base + (tv ? TV_OFFSET : 0);
}

module.exports = { playVersionCode };
