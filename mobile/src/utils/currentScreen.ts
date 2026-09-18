/** Last expo-router path the signed-in app was showing, for feedback context. */
let currentScreen = '/';

export function setCurrentScreen(path: string): void {
  currentScreen = path || '/';
}

export function getCurrentScreen(): string {
  return currentScreen;
}
