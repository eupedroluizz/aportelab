'use client';

/**
 * Type-safe helpers for local user profile and session lock.
 * Data is stored 100% locally in localStorage/sessionStorage.
 */

export interface LocalProfile {
  displayName: string;
  walletName: string;
  email?: string;
  pinHashSha256?: string;
  hasLocalLock: boolean;
}

const PROFILE_KEY = 'aportelab_local_profile';
const UNLOCKED_KEY = 'aportelab_session_unlocked';

export function getLocalProfile(): LocalProfile | null {
  if (typeof window === 'undefined') return null;
  const stored = window.localStorage.getItem(PROFILE_KEY);
  if (!stored) return null;
  try {
    return JSON.parse(stored);
  } catch {
    return null;
  }
}

export function saveLocalProfile(profile: LocalProfile) {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
}

export function clearLocalProfile() {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(PROFILE_KEY);
  window.sessionStorage.removeItem(UNLOCKED_KEY);
}

/**
 * Hashes a PIN or password using SHA-256 for local storage comparison.
 */
export async function hashPinSha256(pin: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(pin);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function isSessionUnlocked(): boolean {
  if (typeof window === 'undefined') return true;
  return window.sessionStorage.getItem(UNLOCKED_KEY) === 'true';
}

export function unlockSession() {
  if (typeof window === 'undefined') return;
  window.sessionStorage.setItem(UNLOCKED_KEY, 'true');
}
