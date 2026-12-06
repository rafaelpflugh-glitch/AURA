export type UiScale = 'compact' | 'comfortable' | 'large';

const STORAGE_KEY = 'aura_ui_scale';

const SCALE_PX: Record<UiScale, string> = {
  compact: '16px',
  comfortable: '18px',
  large: '20px',
};

export function getSavedUiScale(): UiScale {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === 'compact' || raw === 'comfortable' || raw === 'large') {
      return raw;
    }
  } catch {
    // ignore storage access issues
  }
  return 'comfortable';
}

export function applyUiScale(scale: UiScale): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, scale);
  } catch {
    // ignore
  }
  if (typeof document !== 'undefined') {
    document.documentElement.style.fontSize = SCALE_PX[scale];
  }
}
