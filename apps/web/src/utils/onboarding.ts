/**
 * Has this user seen the first-start screens? Kept per user and in the account,
 * so a new device does not show them again and a second account still gets them.
 */
import { cloudSave, onboardingKey } from '../sync/cloudMirror';

const LEGACY_KEY = 'onboarding-completed'; // older versions: one flag per device, not per user

export function hasOnboarded(uid: string): boolean {
  try {
    if (localStorage.getItem(onboardingKey(uid)) === 'true') return true;
    if (localStorage.getItem(LEGACY_KEY) === 'true') {
      markOnboarded(uid); // take the old device flag over for whoever is signed in now
      return true;
    }
  } catch {
    /* storage blocked: treat as new */
  }
  return false;
}

export function markOnboarded(uid: string) {
  try {
    localStorage.setItem(onboardingKey(uid), 'true');
    localStorage.removeItem(LEGACY_KEY);
  } catch {
    /* storage blocked */
  }
  cloudSave('onboarding');
}
