const baseConfig = require('./app.json');

const projectId = process.env.EXPO_PROJECT_ID;

module.exports = ({ config }) => {
  const expoConfig = config ?? baseConfig.expo;
  const eas = projectId ? { projectId } : undefined;

  return {
    ...expoConfig,
    plugins: [...(expoConfig.plugins ?? []), 'expo-updates'],
    updates: projectId
      ? {
          enabled: true,
          url: `https://u.expo.dev/${projectId}`,
          checkAutomatically: 'ON_LOAD',
          fallbackToCacheTimeout: 0,
          requestHeaders: {
            'expo-channel-name': process.env.EXPO_UPDATE_CHANNEL ?? 'preview',
          },
        }
      : { enabled: false },
    runtimeVersion: { policy: 'appVersion' },
    extra: {
      ...expoConfig.extra,
      ...(eas ? { eas } : {}),
    },
  };
};
