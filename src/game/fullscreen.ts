type FullscreenDocument = Document & {
  webkitFullscreenEnabled?: boolean;
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
};

type FullscreenElement = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

type LockableOrientation = ScreenOrientation & {
  lock?: (orientation: 'landscape' | 'portrait' | 'any') => Promise<void>;
  unlock?: () => void;
};

export function isFullscreenSupported(doc: Document | undefined = typeof document !== 'undefined' ? document : undefined): boolean {
  if (!doc) return false;
  const fsDoc = doc as FullscreenDocument;
  const root = doc.documentElement as FullscreenElement | null;
  return Boolean(
    fsDoc.fullscreenEnabled ||
      fsDoc.webkitFullscreenEnabled ||
      typeof root?.requestFullscreen === 'function' ||
      typeof root?.webkitRequestFullscreen === 'function'
  );
}

export function isDocumentFullscreen(doc: Document | undefined = typeof document !== 'undefined' ? document : undefined): boolean {
  if (!doc) return false;
  const fsDoc = doc as FullscreenDocument;
  return Boolean(fsDoc.fullscreenElement || fsDoc.webkitFullscreenElement);
}

export function tryLockLandscapeOrientation(): void {
  if (typeof screen === 'undefined') return;
  const orientation = screen.orientation as LockableOrientation | undefined;
  if (typeof orientation?.lock === 'function') {
    orientation.lock('landscape').catch(() => {
      // Many browsers ignore or disallow orientation lock outside fullscreen; fail silently
    });
  }
}

export async function enterDocumentFullscreen(
  target?: HTMLElement | null,
  lockLandscape = true
): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  if (isDocumentFullscreen(document)) {
    if (lockLandscape) tryLockLandscapeOrientation();
    return true;
  }
  const el = (target ?? document.documentElement) as FullscreenElement;

  try {
    if (typeof el.requestFullscreen === 'function') {
      await el.requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions);
    } else if (typeof el.webkitRequestFullscreen === 'function') {
      await el.webkitRequestFullscreen();
    } else {
      return false;
    }

    if (lockLandscape) {
      tryLockLandscapeOrientation();
    }
    return true;
  } catch {
    return isDocumentFullscreen(document);
  }
}

export async function toggleDocumentFullscreen(
  target?: HTMLElement | null,
  lockLandscapeOnTouch = false
): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  const fsDoc = document as FullscreenDocument;

  try {
    if (isDocumentFullscreen(document)) {
      if (typeof fsDoc.exitFullscreen === 'function') {
        await fsDoc.exitFullscreen();
      } else if (typeof fsDoc.webkitExitFullscreen === 'function') {
        await fsDoc.webkitExitFullscreen();
      }
      return false;
    }

    return await enterDocumentFullscreen(target, lockLandscapeOnTouch);
  } catch {
    return isDocumentFullscreen(document);
  }
}

export function subscribeFullscreenChange(onChange: (isFullscreen: boolean) => void): () => void {
  if (typeof document === 'undefined') return () => {};
  const handler = () => onChange(isDocumentFullscreen(document));
  document.addEventListener('fullscreenchange', handler);
  document.addEventListener('webkitfullscreenchange', handler);
  return () => {
    document.removeEventListener('fullscreenchange', handler);
    document.removeEventListener('webkitfullscreenchange', handler);
  };
}
