// In-memory Android Keystore / Keychain test double. No secrets leave this process.
const entries = new Map();
let failNextSet = false;
let failAllSets = false;

const SECURITY_LEVEL = {
  ANY: 'ANY',
  SECURE_SOFTWARE: 'SECURE_SOFTWARE',
  SECURE_HARDWARE: 'SECURE_HARDWARE',
  VENDOR_ONE: 'VENDOR_ONE',
};

const ACCESSIBLE = {
  WHEN_UNLOCKED: 'AccessibleWhenUnlocked',
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'AccessibleWhenUnlockedThisDeviceOnly',
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 'AccessibleAfterFirstUnlockThisDeviceOnly',
};

const ACCESS_CONTROL = {
  BIOMETRY_ANY: 'BiometryAny',
  BIOMETRY_ANY_OR_DEVICE_PASSCODE: 'BiometryAnyOrDevicePasscode',
  BIOMETRY_CURRENT_SET_OR_DEVICE_PASSCODE: 'BiometryCurrentSetOrDevicePasscode',
  DEVICE_PASSCODE: 'DevicePasscode',
  USER_PRESENCE: 'UserPresence',
};

function reset() {
  entries.clear();
  failNextSet = false;
  failAllSets = false;
}

async function setGenericPassword(username, password, options = {}) {
  if (failAllSets) {
    return false;
  }
  if (failNextSet) {
    failNextSet = false;
    return false;
  }
  const service = options.service || 'default';
  entries.set(service, { username, password, options });
  return { service, storage: 'mock-keystore' };
}

async function getGenericPassword(options = {}) {
  if (options.service) {
    const item = entries.get(options.service);
    return item ? { ...item, service: options.service, storage: 'mock-keystore' } : false;
  }
  // Legacy: return the first active entry.
  const first = entries.entries().next();
  if (first.done) {
    return false;
  }
  return { ...first.value[1], service: first.value[0], storage: 'mock-keystore' };
}

async function resetGenericPassword(options = {}) {
  if (options.service) {
    return entries.delete(options.service);
  }
  entries.clear();
  return true;
}

async function hasGenericPassword(options = {}) {
  return Boolean(options.service && entries.has(options.service));
}

module.exports = {
  __esModule: true,
  SECURITY_LEVEL,
  ACCESSIBLE,
  ACCESS_CONTROL,
  setGenericPassword,
  getGenericPassword,
  resetGenericPassword,
  hasGenericPassword,
  __reset: reset,
  __failNextSet: () => {
    failNextSet = true;
  },
  __failAllSets: value => {
    failAllSets = Boolean(value);
  },
  __entries: () => entries,
};
