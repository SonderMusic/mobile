// .env values are inlined at build time. Restart Metro after changing them.
module.exports = api => {
  api.cache(false);

  return {
    presets: [
      ['module:@react-native/babel-preset', { enableBabelRuntime: '^7.25.0' }],
    ],
    plugins: [
      [
        'module:react-native-dotenv',
        {
          moduleName: '@env',
          path: '.env',
          safe: false,
          allowUndefined: true,
        },
      ],
      [
        'babel-plugin-react-compiler',
        {
          compilationMode: 'infer',
          target: '19',
        },
      ],
      [
        'module-resolver',
        {
          alias: {
            crypto: 'react-native-quick-crypto',
            stream: 'readable-stream',
            buffer: 'react-native-quick-crypto',
          },
        },
      ],
      'react-native-worklets/plugin',
    ],
  };
};
