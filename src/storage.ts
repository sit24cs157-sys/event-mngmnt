import type { AppState, CampusEvent, RegistrationRecord } from './types';

const STORAGE_KEY = 'campus_connect_chennai_v1';

const DEFAULT_STATE: AppState = {
  likedIds: ['evt-loyola-film', 'evt-mcc-acoustic'],
  savedIds: ['evt-mcc-acoustic'],
  registrations: [],
  customEvents: [],
};

export function loadAppState(): AppState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_STATE };
    const parsed = JSON.parse(raw) as Partial<AppState>;
    return {
      likedIds: Array.isArray(parsed.likedIds) ? parsed.likedIds : [],
      savedIds: Array.isArray(parsed.savedIds) ? parsed.savedIds : [],
      registrations: Array.isArray(parsed.registrations) ? parsed.registrations : [],
      customEvents: Array.isArray(parsed.customEvents) ? parsed.customEvents : [],
    };
  } catch {
    return { ...DEFAULT_STATE };
  }
}

export function saveAppState(state: AppState): boolean {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    // Fallback: retry saving without large base64 attachments if quota exceeded
    try {
      const compact: AppState = {
        ...state,
        registrations: state.registrations.map((r) => ({
          ...r,
          attachmentDataUrl: undefined,
        })),
        customEvents: state.customEvents.map((e) => ({
          ...e,
          attachmentDataUrl: undefined,
          imageUrl: e.isUserSubmitted ? undefined : e.imageUrl,
        })),
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(compact));
      return false;
    } catch {
      return false;
    }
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

export function upsertCustomEvent(state: AppState, event: CampusEvent): AppState {
  return {
    ...state,
    customEvents: [event, ...state.customEvents],
  };
}
