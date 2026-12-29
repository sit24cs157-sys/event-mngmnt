import type { RegistrationRecord, UiPreferences } from './types';

const PREFS_KEY = 'campus_connect_chennai_ui_prefs_v2';

const DEFAULT_PREFS: UiPreferences = {
  likedIds: ['evt-loyola-film', 'evt-mcc-acoustic'],
  savedIds: ['evt-mcc-acoustic'],
};

/** Loads strictly non-privileged UI preferences (likes & saved event IDs). */
export function loadUiPreferences(): UiPreferences {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<UiPreferences>;
    return {
      likedIds: Array.isArray(parsed.likedIds)
        ? parsed.likedIds.filter((x): x is string => typeof x === 'string')
        : [],
      savedIds: Array.isArray(parsed.savedIds)
        ? parsed.savedIds.filter((x): x is string => typeof x === 'string')
        : [],
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function saveUiPreferences(prefs: UiPreferences): void {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors for optional browser preferences
  }
}

export function generateUniqueConfirmationId(existing: RegistrationRecord[]): string {
  const existingSet = new Set(existing.map((r) => r.confirmationId));
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const year = new Date().getFullYear();

  for (let attempt = 0; attempt < 25; attempt++) {
    let token = '';
    const rand = new Uint8Array(6);
    if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
      window.crypto.getRandomValues(rand);
      for (let i = 0; i < 6; i++) {
        token += chars[rand[i] % chars.length];
      }
    } else {
      for (let i = 0; i < 6; i++) {
        token += chars[Math.floor(Math.random() * chars.length)];
      }
    }
    const candidate = `CC-CHN-${year}-${token}`;
    if (!existingSet.has(candidate)) {
      return candidate;
    }
  }
  return `CC-CHN-${year}-${Date.now().toString(36).toUpperCase().slice(-6)}`;
}
