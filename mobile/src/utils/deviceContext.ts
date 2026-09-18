import Constants from 'expo-constants';
import { Platform } from 'react-native';

import { getCurrentScreen } from '@/src/utils/currentScreen';

/** What a feedback row auto-includes so a report can be reproduced. */
export type DeviceContext = {
  appVersion: string;
  os: string;
  screen: string;
};

export function deviceContext(): DeviceContext {
  const version = Constants.expoConfig?.version || '2.0.0';
  return {
    appVersion: version,
    os: `${Platform.OS} ${String(Platform.Version)}`,
    screen: getCurrentScreen(),
  };
}
