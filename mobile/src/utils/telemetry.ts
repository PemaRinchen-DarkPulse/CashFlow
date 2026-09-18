import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import { NativeModules } from 'react-native';

import { readSecret, writeSecret } from '@/src/store/authStorage';

const INSTALL_KEY = 'cashflow.telemetry.install.v1';

/**
 * Coarse usage events. The helper only accepts these names, and never takes a
 * payload, so a future caller cannot attach an amount, category, or balance.
 */
export const ANALYTICS_EVENTS = [
  'transaction_added',
  'transaction_deleted',
  'goal_created',
  'debt_created',
  'debt_repaid',
  'budget_saved',
  'export_completed',
  'feedback_sent',
] as const;

export type AnalyticsEvent = (typeof ANALYTICS_EVENTS)[number];

type Crashlytics = {
  setUserId: (id: string) => Promise<void>;
  recordError: (error: Error) => void;
};

type Analytics = {
  setAnalyticsCollectionEnabled: (enabled: boolean) => Promise<void>;
  logEvent: (name: string) => Promise<void>;
};

function inExpoGo(): boolean {
  return Constants.appOwnership === 'expo';
}

function hasFirebaseNative(): boolean {
  return Boolean(
    NativeModules.RNFBAppModule ||
      NativeModules.NativeRNFBTurboApp ||
      NativeModules.RNFBCrashlyticsModule
  );
}

function loadCrashlytics(): Crashlytics | null {
  if (inExpoGo() || !hasFirebaseNative()) return null;
  try {
    // Native module — missing inside Expo Go, and until an EAS build with
    // google-services.json exists.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('@react-native-firebase/crashlytics');
    return typeof mod.default === 'function' ? mod.default() : null;
  } catch {
    return null;
  }
}

function loadAnalytics(): Analytics | null {
  if (inExpoGo() || !hasFirebaseNative()) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('@react-native-firebase/analytics');
    return typeof mod.default === 'function' ? mod.default() : null;
  } catch {
    return null;
  }
}

let analyticsEnabled = false;

/**
 * Crashlytics always-on, identified by a random install UUID — never a name
 * or email. Safe to call from Expo Go: it becomes a no-op.
 */
export async function initTelemetry(): Promise<void> {
  const crash = loadCrashlytics();
  if (!crash) return;

  let id = await readSecret(INSTALL_KEY);
  if (!id) {
    id = Crypto.randomUUID();
    await writeSecret(INSTALL_KEY, id);
  }
  await crash.setUserId(id);
}

export async function setAnalyticsOptIn(enabled: boolean): Promise<void> {
  analyticsEnabled = enabled;
  const analytics = loadAnalytics();
  if (!analytics) return;
  await analytics.setAnalyticsCollectionEnabled(enabled);
}

/** Fire a named event with no properties. Extra arguments are ignored. */
export function track(name: AnalyticsEvent, ..._ignored: unknown[]): void {
  if (!analyticsEnabled) return;
  const analytics = loadAnalytics();
  if (!analytics) return;
  analytics.logEvent(name).catch(() => {});
}

export function recordError(error: unknown): void {
  const crash = loadCrashlytics();
  if (!crash || !(error instanceof Error)) return;
  crash.recordError(error);
}
