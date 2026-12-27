module.exports = {
  preset: '@react-native/jest-preset',
  moduleNameMapper: {
    '^@react-native-async-storage/async-storage$': '<rootDir>/jest/asyncStorageMock.js',
    '^react-native-keychain$': '<rootDir>/jest/keychainMock.js',
  },
  transformIgnorePatterns: [
    'node_modules/(?!(jest-)?react-native|@react-native(-community)?|@react-native-async-storage|react-native-keychain|@noble|ethers)',
  ],
  testPathIgnorePatterns: ['/node_modules/', '<rootDir>/android/', '<rootDir>/ios/'],
  collectCoverageFrom: [
    'src/core/{chains,precision,validation,wallet,rpc,swap,tokens,vault,storage}.ts',
    '!src/core/**/__tests__/**',
  ],
};
