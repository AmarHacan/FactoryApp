const appJson = require('./app.json');

const projectId = process.env.EXPO_PROJECT_ID || appJson.expo.extra?.eas?.projectId;
const updateChannel = process.env.EXPO_UPDATE_CHANNEL || 'production';

const expo = {
  ...appJson.expo,
  runtimeVersion: { policy: 'appVersion' },
  updates: {
    ...appJson.expo.updates,
    enabled: true,
    checkAutomatically: 'ON_LOAD',
    fallbackToCacheTimeout: 0,
    ...(projectId
      ? {
          url: `https://u.expo.dev/${projectId}`,
          requestHeaders: {
            ...appJson.expo.updates?.requestHeaders,
            'expo-channel-name': updateChannel,
          },
        }
      : {}),
  },
  ...(projectId
    ? {
        extra: {
          ...appJson.expo.extra,
          eas: { ...appJson.expo.extra?.eas, projectId },
        },
      }
    : {}),
};

module.exports = { ...appJson, expo };
