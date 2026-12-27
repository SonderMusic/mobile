const store = new Map();

module.exports = {
  createMMKV: jest.fn(() => ({
    set: jest.fn((key, value) => {
      store.set(key, value);
    }),
    getString: jest.fn(key => {
      const val = store.get(key);
      return typeof val === 'string' ? val : (val !== undefined ? String(val) : null);
    }),
    getNumber: jest.fn(key => {
      const val = store.get(key);
      return typeof val === 'number' ? val : 0;
    }),
    getBoolean: jest.fn(key => {
      const val = store.get(key);
      return typeof val === 'boolean' ? val : false;
    }),
    remove: jest.fn(key => {
      store.delete(key);
    }),
    delete: jest.fn(key => {
      store.delete(key);
    }),
    getAllKeys: jest.fn(() => Array.from(store.keys())),
    clearAll: jest.fn(() => {
      store.clear();
    }),
  })),
};
