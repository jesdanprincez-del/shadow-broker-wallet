// In-memory AsyncStorage test double (no native module involved).
const store = new Map();

const api = {
  getItem: async key => (store.has(key) ? store.get(key) : null),
  setItem: async (key, value) => {
    store.set(key, String(value));
  },
  removeItem: async key => {
    store.delete(key);
  },
  mergeItem: async (key, value) => {
    const prev = store.has(key) ? JSON.parse(store.get(key)) : {};
    store.set(key, JSON.stringify({ ...prev, ...JSON.parse(value) }));
  },
  clear: async () => {
    store.clear();
  },
  getAllKeys: async () => Array.from(store.keys()),
  multiGet: async keys => keys.map(key => [key, store.has(key) ? store.get(key) : null]),
  multiSet: async pairs => {
    for (const [key, value] of pairs) {
      store.set(key, String(value));
    }
  },
  multiRemove: async keys => {
    for (const key of keys) {
      store.delete(key);
    }
  },
  __reset: () => store.clear(),
  __dump: () => Object.fromEntries(store.entries()),
};

module.exports = { __esModule: true, default: api, ...api };
