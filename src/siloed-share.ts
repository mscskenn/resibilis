export const PDF_MIME_TYPE = 'application/pdf';

export interface ShareNavigator {
  share?: (data: ShareData) => Promise<void>;
  canShare?: (data?: ShareData) => boolean;
  userAgent?: string;
  userAgentData?: { platform?: string; mobile?: boolean };
}

export type SiloedShareOutcome = 'shared' | 'cancelled' | 'fallback';

export interface SharePdfToSiloedOptions {
  pdfBlob: Blob;
  fileName: string;
  metadata: string;
  fallbackDownload: (blob: Blob, fileName: string) => void;
  navigator?: ShareNavigator;
}

export interface SiloedButtonLike {
  hidden: boolean;
  disabled: boolean;
  onclick: (() => void | Promise<void>) | null;
}

export interface BindSiloedShareButtonOptions {
  button: SiloedButtonLike;
  getPdfBlob: () => Blob | Promise<Blob>;
  fileName: string;
  metadata: string;
  fallbackDownload: (blob: Blob, fileName: string) => void;
  navigator?: ShareNavigator;
  isCurrent?: () => boolean;
  beforeShare?: (file: File, blob: Blob) => void | Promise<void>;
  onPendingChange?: (pending: boolean) => void;
  onOutcome?: (outcome: SiloedShareOutcome) => void;
  onError?: (error: unknown) => void;
}

function defaultNavigator(): ShareNavigator | undefined {
  return typeof navigator === 'undefined' ? undefined : navigator as ShareNavigator;
}

function isAbortError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error
    && (error as { name?: unknown }).name === 'AbortError';
}

export function isAndroidBrowser(nav: ShareNavigator | undefined = defaultNavigator()): boolean {
  if (!nav) return false;
  const platform = nav.userAgentData?.platform;
  if (typeof platform === 'string' && platform.trim().length > 0) {
    return platform.trim().toLowerCase() === 'android';
  }
  return typeof nav.userAgent === 'string' && /android/i.test(nav.userAgent);
}

export function ensurePdfFileName(fileName: string): string {
  const trimmed = fileName.trim();
  if (!trimmed) return 'receipt.pdf';
  return /\.pdf$/i.test(trimmed) ? `${trimmed.slice(0, -4)}.pdf` : `${trimmed}.pdf`;
}

export function createShareablePdfFile(pdfBlob: BlobPart | Blob, fileName: string): File {
  return new File([pdfBlob], ensurePdfFileName(fileName), { type: PDF_MIME_TYPE });
}

export function canSharePdfFiles(nav: ShareNavigator | undefined = defaultNavigator()): boolean {
  if (!isAndroidBrowser(nav) || !nav || typeof nav.share !== 'function' || typeof nav.canShare !== 'function' || typeof File !== 'function') {
    return false;
  }
  try {
    const probe = new File(['%PDF-1.4\n'], 'receipt.pdf', { type: PDF_MIME_TYPE });
    return nav.canShare({ files: [probe] });
  } catch {
    return false;
  }
}

export async function sharePdfToSiloed(options: SharePdfToSiloedOptions): Promise<SiloedShareOutcome> {
  const nav = options.navigator ?? defaultNavigator();
  const file = createShareablePdfFile(options.pdfBlob, options.fileName);

  if (!nav || typeof nav.share !== 'function' || typeof nav.canShare !== 'function') {
    options.fallbackDownload(file, file.name);
    return 'fallback';
  }

  let canShareFile = false;
  try {
    canShareFile = nav.canShare({ files: [file] });
  } catch {
    canShareFile = false;
  }

  if (!canShareFile) {
    options.fallbackDownload(file, file.name);
    return 'fallback';
  }

  try {
    await nav.share({ files: [file], title: file.name, text: options.metadata });
    return 'shared';
  } catch (error) {
    if (isAbortError(error)) return 'cancelled';
    options.fallbackDownload(file, file.name);
    return 'fallback';
  }
}

export function bindSiloedShareButton(options: BindSiloedShareButtonOptions): boolean {
  const nav = options.navigator ?? defaultNavigator();
  const supported = canSharePdfFiles(nav);
  options.button.hidden = !supported;
  if (!supported) {
    options.button.disabled = true;
    options.button.onclick = null;
    return false;
  }

  const isCurrent = options.isCurrent ?? (() => true);
  options.button.disabled = false;
  options.button.onclick = async () => {
    if (!isCurrent() || options.button.disabled) return;
    options.button.disabled = true;
    options.onPendingChange?.(true);
    try {
      const maybeBlob = options.getPdfBlob();
      const blob = maybeBlob instanceof Blob ? maybeBlob : await maybeBlob;
      if (!isCurrent()) return;
      const file = createShareablePdfFile(blob, options.fileName);
      await options.beforeShare?.(file, blob);
      const outcome = await sharePdfToSiloed({
        pdfBlob: blob,
        fileName: file.name,
        metadata: options.metadata,
        fallbackDownload: options.fallbackDownload,
        navigator: nav,
      });
      options.onOutcome?.(outcome);
    } catch (error) {
      if (!isCurrent()) return;
      options.onError?.(error);
    } finally {
      if (isCurrent()) {
        options.button.disabled = false;
        options.onPendingChange?.(false);
      }
    }
  };
  return true;
}
