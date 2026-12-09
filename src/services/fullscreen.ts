interface WebkitFullscreenDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
  webkitFullscreenEnabled?: boolean;
}

interface WebkitFullscreenElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

export function isBrowserFullscreen(): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as WebkitFullscreenDocument;
  return Boolean(doc.fullscreenElement ?? doc.webkitFullscreenElement);
}

export function canToggleFullscreen(): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as WebkitFullscreenDocument;
  const root = doc.documentElement as WebkitFullscreenElement | null;
  if (!root) return false;
  const hasRequest =
    typeof root.requestFullscreen === 'function' ||
    typeof root.webkitRequestFullscreen === 'function';
  if (!hasRequest) return false;
  if (typeof doc.fullscreenEnabled === 'boolean') return doc.fullscreenEnabled;
  if (typeof doc.webkitFullscreenEnabled === 'boolean') return doc.webkitFullscreenEnabled;
  return true;
}

export async function enterBrowserFullscreen(): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  if (isBrowserFullscreen()) return true;
  const root = document.documentElement as WebkitFullscreenElement | null;
  if (!root) return false;

  try {
    if (typeof root.requestFullscreen === 'function') {
      try {
        await root.requestFullscreen({ navigationUI: 'hide' });
      } catch {
        await root.requestFullscreen();
      }
      return isBrowserFullscreen();
    }
    if (typeof root.webkitRequestFullscreen === 'function') {
      await root.webkitRequestFullscreen();
      return isBrowserFullscreen();
    }
  } catch {
    return false;
  }
  return false;
}

export async function exitBrowserFullscreen(): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  if (!isBrowserFullscreen()) return true;
  const doc = document as WebkitFullscreenDocument;

  try {
    if (typeof doc.exitFullscreen === 'function') {
      await doc.exitFullscreen();
      return !isBrowserFullscreen();
    }
    if (typeof doc.webkitExitFullscreen === 'function') {
      await doc.webkitExitFullscreen();
      return !isBrowserFullscreen();
    }
  } catch {
    return false;
  }
  return false;
}

export function subscribeFullscreenChange(onChange: (active: boolean) => void): () => void {
  if (typeof document === 'undefined') {
    return () => {};
  }
  const handleChange = () => {
    onChange(isBrowserFullscreen());
  };
  document.addEventListener('fullscreenchange', handleChange);
  document.addEventListener('webkitfullscreenchange', handleChange);
  return () => {
    document.removeEventListener('fullscreenchange', handleChange);
    document.removeEventListener('webkitfullscreenchange', handleChange);
  };
}
