import type {
  CaptureProvider,
  CapturedImage,
  CursorPoint,
  CursorProvider,
  TranscriptProvider,
} from '@workspace/session-core';

/**
 * Native macOS capture providers — the seam where the real implementations go.
 *
 * These are intentionally unimplemented: the actual capture requires native
 * modules that cannot be built or verified on Replit's Linux container:
 *   - Screen/screenshot  -> ScreenCaptureKit (SCStream / SCScreenshotManager)
 *   - Transcript         -> Speech.framework on-device recognition (SFSpeechRecognizer)
 *   - Cursor + clicks    -> Accessibility API / CGEventTap
 *
 * They implement the same interfaces as the mock providers so wiring the real
 * ones in is a single swap in main.ts. Until then main.ts uses the mock
 * providers. See desktop/README.md ("Native capture roadmap").
 */

function notImplemented(feature: string): Error {
  return new Error(
    `[native] ${feature} is not implemented yet. This is the seam for the real ` +
      `macOS native module. See desktop/README.md ("Native capture roadmap").`,
  );
}

export class MacScreenCaptureProvider implements CaptureProvider {
  readonly name = 'macos-screencapturekit';

  async startScreen(): Promise<void> {
    throw notImplemented('Screen capture (ScreenCaptureKit)');
  }
  async stopScreen(): Promise<void> {}
  async captureScreenshot(): Promise<CapturedImage> {
    throw notImplemented('Screenshot capture (ScreenCaptureKit)');
  }
  async captureCrop(): Promise<CapturedImage> {
    throw notImplemented('Crop capture (ScreenCaptureKit)');
  }
}

export class MacTranscriptProvider implements TranscriptProvider {
  readonly name = 'macos-speech';

  async start(): Promise<void> {
    throw notImplemented('On-device transcription (Speech.framework)');
  }
  async stop(): Promise<void> {}
}

export class MacCursorProvider implements CursorProvider {
  readonly name = 'macos-accessibility';

  async start(): Promise<void> {
    throw notImplemented('Cursor/click tracking (Accessibility API)');
  }
  async stop(): Promise<void> {}
  getCurrent(): CursorPoint | null {
    return null;
  }
}
