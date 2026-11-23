// Windows 11 x64 detection, Visual C++ runtime detection and install-location
// warnings. Inputs are injectable so every branch can be unit-tested.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EXIT, LauncherError } from './context.mjs';

// Windows 11 reports itself as NT 10.0; the build number is what tells it apart.
export const WINDOWS_11_FIRST_BUILD = 22000;
export const VC_RUNTIME_DLLS = ['vcruntime140.dll', 'vcruntime140_1.dll', 'msvcp140.dll', 'msvcp140_1.dll'];
export const VC_RUNTIME_DOWNLOAD = 'https://learn.microsoft.com/cpp/windows/latest-supported-vc-redist';
// Direct x64 installer link, as published on the Microsoft page above. Not in the application ZIP: redistribution rights
// are unconfirmed. MongoDB's official archive contains Microsoft's signed installer, which the launcher extracts and names.
export const VC_RUNTIME_INSTALLER = 'https://aka.ms/vc14/vc_redist.x64.exe';

/**
 * Real Windows 11 x64 check: platform, NT build number (not the marketing
 * version string) and the machine architecture. PROCESSOR_ARCHITEW6432 /
 * PROCESSOR_ARCHITECTURE describe the machine, so an x64 binary emulated on an
 * ARM64 PC is detected as ARM64.
 */
export function detectWindows({ platform = process.platform, release = os.release(), env = process.env } = {}) {
  if (platform !== 'win32') {
    return { supported: false, reason: `This package runs on Windows 11 x64 only (this computer runs ${platform}).` };
  }
  const [major, minor, build] = String(release).split('.').map(Number);
  const machine = String(env.PROCESSOR_ARCHITEW6432 || env.PROCESSOR_ARCHITECTURE || '').toUpperCase();
  const info = { major, minor, build, machine };
  if (machine !== 'AMD64') {
    return { ...info, supported: false, reason: `This package needs a 64-bit Intel or AMD (x64) PC. This PC reports "${machine || 'unknown'}".` };
  }
  if (major !== 10 || !Number.isInteger(build) || build < WINDOWS_11_FIRST_BUILD) {
    return {
      ...info,
      supported: false,
      reason: `This package targets Windows 11 x64 (build ${WINDOWS_11_FIRST_BUILD} or later). This PC runs Windows build ${build || release}, which is not supported. Windows 10 is not supported.`,
    };
  }
  return { ...info, supported: true };
}

export function assertWindows11(detection = detectWindows()) {
  if (!detection.supported) {
    throw new LauncherError('UNSUPPORTED_SYSTEM', detection.reason, {
      exitCode: EXIT.UNSUPPORTED_SYSTEM,
      hint: 'Run the application on a Windows 11 x64 computer.',
    });
  }
  return detection;
}

/** MongoDB needs the Microsoft Visual C++ 2015-2022 (x64) runtime, installed system-wide. */
export function detectVcRuntime({ systemRoot = process.env.SystemRoot || 'C:\\Windows', exists = fs.existsSync } = {}) {
  const system32 = path.join(systemRoot, 'System32');
  const missing = VC_RUNTIME_DLLS.filter((dll) => !exists(path.join(system32, dll)));
  return { installed: missing.length === 0, missing };
}

export function vcRuntimeError(missing, localInstaller) {
  const local = localInstaller && fs.existsSync(localInstaller)
    ? `Run the Microsoft installer that came with MongoDB's download: "${localInstaller}" (it may need an administrator), or download it directly: `
    : 'Download it directly: ';
  return new LauncherError('VC_RUNTIME_MISSING',
    `The Microsoft Visual C++ Redistributable (x64) is not installed${missing?.length ? ` (missing: ${missing.join(', ')})` : ''}. The database component needs it.`, {
      exitCode: EXIT.VC_RUNTIME_MISSING,
      hint: `Install "Microsoft Visual C++ 2015-2022 Redistributable (x64)" from Microsoft. ${local}${VC_RUNTIME_INSTALLER} (details: ${VC_RUNTIME_DOWNLOAD} ). Then run START-HERE.bat again.`,
    });
}

/** Warnings (never blockers) about where the application folder was extracted. */
export function installLocationWarnings(appRoot, env = process.env) {
  const warnings = [];
  const norm = (value) => path.resolve(value).toLowerCase();
  const inside = (dir) => dir && (norm(appRoot) === norm(dir) || norm(appRoot).startsWith(`${norm(dir)}${path.sep}`));
  for (const key of ['OneDrive', 'OneDriveCommercial', 'OneDriveConsumer']) {
    if (inside(env[key])) {
      warnings.push('The application folder is inside OneDrive. Syncing can lock files while the app runs. Move the folder to a normal local folder such as C:\\SmartMeterPlatform. (Your data is stored outside OneDrive either way.)');
      break;
    }
  }
  if (inside(env.ProgramFiles) || inside(env['ProgramFiles(x86)'])) {
    warnings.push('The application folder is inside Program Files. That works, but updating it needs administrator rights; a folder like C:\\SmartMeterPlatform is easier.');
  }
  if (appRoot.length > 120) {
    warnings.push(`The application folder path is long (${appRoot.length} characters). Move it to a shorter path such as C:\\SmartMeterPlatform to avoid Windows path-length problems.`);
  }
  return warnings;
}
