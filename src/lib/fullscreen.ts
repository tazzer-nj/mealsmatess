type FullscreenElement = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

type FullscreenDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
};

export function getFullscreenElement(doc: Document = document): Element | null {
  const fullscreenDoc = doc as FullscreenDocument;
  return fullscreenDoc.fullscreenElement ?? fullscreenDoc.webkitFullscreenElement ?? null;
}

export function isFullscreenSupported(doc: Document = document): boolean {
  const element = doc.documentElement as FullscreenElement;
  return Boolean(element.requestFullscreen || element.webkitRequestFullscreen);
}

export async function enterFullscreen(doc: Document = document): Promise<boolean> {
  if (getFullscreenElement(doc)) return true;
  const element = doc.documentElement as FullscreenElement;
  const request = element.requestFullscreen ?? element.webkitRequestFullscreen;
  if (!request) return false;
  try {
    await request.call(element, { navigationUI: "hide" });
    return Boolean(getFullscreenElement(doc));
  } catch {
    return false;
  }
}

export async function exitFullscreen(doc: Document = document): Promise<boolean> {
  if (!getFullscreenElement(doc)) return false;
  const fullscreenDoc = doc as FullscreenDocument;
  const exit = fullscreenDoc.exitFullscreen ?? fullscreenDoc.webkitExitFullscreen;
  if (!exit) return false;
  try {
    await exit.call(fullscreenDoc);
    return !getFullscreenElement(doc);
  } catch {
    return false;
  }
}

export async function toggleFullscreen(doc: Document = document): Promise<boolean> {
  if (getFullscreenElement(doc)) {
    await exitFullscreen(doc);
  } else {
    await enterFullscreen(doc);
  }
  return Boolean(getFullscreenElement(doc));
}
