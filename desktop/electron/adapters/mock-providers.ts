import {
  createId,
  detectCommand,
  generateScreenshot,
  PRICING_SCENARIO,
  type CaptureProvider,
  type CapturedImage,
  type ClickEvent,
  type CursorPoint,
  type CursorProvider,
  type CursorSample,
  type TranscriptProvider,
  type TranscriptSegment,
  type TriggerReason,
} from '@workspace/session-core';

/**
 * Mock capture/transcript/cursor providers used as the DEFAULT desktop capture
 * mode. They let the full Electron app (storage, IPC, tray, hotkey, review
 * pipeline) run and be demoed on a real Mac without any native modules or
 * permissions. The native equivalents live in `macos-native.ts` and share the
 * exact same interfaces, so swapping them in is a one-line change in main.ts
 * once the native modules are implemented.
 */

export class MockCaptureProvider implements CaptureProvider {
  readonly name = 'mock-capture';

  async startScreen(): Promise<void> {}
  async stopScreen(): Promise<void> {}

  async captureScreenshot(opts: {
    cursor?: CursorPoint;
    reason: TriggerReason;
  }): Promise<CapturedImage> {
    const shot = generateScreenshot('pricing', {
      cursor: opts.cursor,
      badge: 'REC ●',
    });
    return { dataUrl: shot.dataUrl, width: shot.width, height: shot.height };
  }

  async captureCrop(opts: {
    cursor: CursorPoint;
    reason: TriggerReason;
  }): Promise<CapturedImage> {
    return this.captureScreenshot(opts);
  }
}

export class MockTranscriptProvider implements TranscriptProvider {
  readonly name = 'mock-transcript';
  private timers: ReturnType<typeof setTimeout>[] = [];

  async start(
    sessionId: string,
    onSegment: (segment: TranscriptSegment) => void,
  ): Promise<void> {
    // Replay the scripted pricing scenario as if it were live STT output. The
    // bridge runs moment detection on each segment to decide captures/notes.
    for (const beat of PRICING_SCENARIO) {
      const timer = setTimeout(() => {
        const command = beat.forceCommand
          ? { kind: beat.forceCommand, phrase: beat.text, confidence: 0.9 }
          : detectCommand(beat.text);
        onSegment({
          id: createId('seg'),
          sessionId,
          timestampMs: beat.atMs,
          endMs: beat.atMs + 2000,
          text: beat.text,
          confidence: beat.uncertain ? 0.55 : 0.92,
          uncertain: !!beat.uncertain,
          isCommand: command != null,
          command: command ?? undefined,
        });
      }, beat.atMs);
      this.timers.push(timer);
    }
  }

  async stop(): Promise<void> {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers = [];
  }
}

export class MockCursorProvider implements CursorProvider {
  readonly name = 'mock-cursor';
  private interval: ReturnType<typeof setInterval> | null = null;
  private last: CursorPoint | null = null;

  async start(
    onSample: (sample: CursorSample) => void,
    _onClick: (click: ClickEvent) => void,
  ): Promise<void> {
    let tick = 0;
    this.interval = setInterval(() => {
      tick += 1;
      const normalizedX = 0.5 + Math.sin(tick / 6) * 0.18;
      const normalizedY = 0.42 + Math.cos(tick / 9) * 0.12;
      const x = Math.round(normalizedX * 1280);
      const y = Math.round(normalizedY * 800);
      this.last = { x, y, normalizedX, normalizedY };
      onSample({ timestampMs: tick * 500, x, y, normalizedX, normalizedY });
    }, 500);
  }

  async stop(): Promise<void> {
    if (this.interval) clearInterval(this.interval);
    this.interval = null;
  }

  getCurrent(): CursorPoint | null {
    return this.last;
  }
}
