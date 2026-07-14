import { shell, systemPreferences } from 'electron';
import type {
  PermissionKind,
  PermissionsState,
  PermissionStatus,
} from '@workspace/session-core';

/** Injected into the bridge so the engine stays free of Electron specifics. */
export interface PermissionsController {
  get(): Promise<PermissionsState>;
  request(kind: PermissionKind): Promise<PermissionStatus>;
}

function mapMediaStatus(status: string): PermissionStatus {
  switch (status) {
    case 'granted':
      return 'granted';
    case 'denied':
    case 'restricted':
      return 'denied';
    case 'not-determined':
      return 'not_determined';
    default:
      return 'not_determined';
  }
}

/**
 * Real macOS permission queries via Electron's systemPreferences.
 * Screen Recording and Accessibility cannot be granted programmatically on
 * macOS — we can only read status and deep-link the user to System Settings.
 */
export class MacPermissionsController implements PermissionsController {
  async get(): Promise<PermissionsState> {
    if (process.platform !== 'darwin') {
      return {
        screen: 'unsupported',
        microphone: 'unsupported',
        accessibility: 'unsupported',
      };
    }
    return {
      screen: mapMediaStatus(systemPreferences.getMediaAccessStatus('screen')),
      microphone: mapMediaStatus(
        systemPreferences.getMediaAccessStatus('microphone'),
      ),
      accessibility: systemPreferences.isTrustedAccessibilityClient(false)
        ? 'granted'
        : 'not_determined',
    };
  }

  async request(kind: PermissionKind): Promise<PermissionStatus> {
    if (process.platform !== 'darwin') return 'unsupported';

    if (kind === 'microphone') {
      const granted = await systemPreferences.askForMediaAccess('microphone');
      return granted ? 'granted' : 'denied';
    }

    if (kind === 'screen') {
      await shell.openExternal(
        'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture',
      );
      return mapMediaStatus(systemPreferences.getMediaAccessStatus('screen'));
    }

    // accessibility — prompt + deep-link to the settings pane.
    const trusted = systemPreferences.isTrustedAccessibilityClient(true);
    await shell.openExternal(
      'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility',
    );
    return trusted ? 'granted' : 'not_determined';
  }
}
