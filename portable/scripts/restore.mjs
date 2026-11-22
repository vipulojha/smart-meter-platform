// RESTORE.bat entry point.
//
// Order of operations, chosen so that no step can lose data:
//   1. verify the backup (every file's SHA-256), its format and compatibility
//   2. check free disk space
//   3. stop the application if it is running
//   4. copy the backup into a new staging folder and verify that copy
//   5. move the current data into recovery\pre-restore-<time> (kept, never deleted)
//   6. move the staged copy into place
//   7. start the database and the application server and check they are healthy
//   8. on any failure: set the restored copy aside and move the previous data back
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { DATA_FORMAT_VERSION, EXIT, LauncherError, createLog, timestamp } from './context.mjs';
import { readMongodVersion } from './integrity.mjs';
import { prepareSecrets } from './firstRun.mjs';
import { readState } from './processManager.mjs';
import { BACKUP_PARTS, assertFreeSpace, ensureDatabaseClosed, listBackups, listFiles, verifyBackup } from './backup.mjs';

const SCRIPT = fileURLToPath(import.meta.url);

const minorVersion = (version) => String(version || '').split('.').slice(0, 2).join('.');

/** Reasons a verified backup cannot be used by this application version. */
export function compatibilityProblems(manifest, { bundledDatabaseVersion }) {
  const problems = [];
  if (!manifest) return ['the backup has no readable manifest'];
  if (manifest.dataFormatVersion > DATA_FORMAT_VERSION) {
    problems.push(`the backup was made by a newer application (data format ${manifest.dataFormatVersion}; this version understands ${DATA_FORMAT_VERSION})`);
  }
  if (minorVersion(manifest.databaseVersion) !== minorVersion(bundledDatabaseVersion)) {
    problems.push(`the backup's database version ${manifest.databaseVersion} does not match the bundled database ${bundledDatabaseVersion}`);
  }
  for (const part of ['database', 'secrets']) {
    if (!manifest.files.some((entry) => entry.path.startsWith(`${part}/`))) problems.push(`the backup has no ${part} files`);
  }
  return problems;
}

async function moveParts(fromRoot, toRoot, parts) {
  await fsp.mkdir(toRoot, { recursive: true });
  const moved = [];
  for (const part of parts) {
    const from = path.join(fromRoot, part);
    if (!fs.existsSync(from)) continue;
    await fsp.rename(from, path.join(toRoot, part));
    moved.push(part);
  }
  return moved;
}

/**
 * Restores `backupDir` over the current data. Returns { recoveryDir } where
 * the previous data was kept. Throws a LauncherError after rolling back.
 */
export async function restoreBackup(ctx, backupDir, { log, startServices, stopServices }) {
  const { layout } = ctx;
  log.info(`Checking backup ${backupDir} ...`);
  const check = await verifyBackup(backupDir);
  if (!check.ok) {
    throw new LauncherError('BACKUP_DAMAGED', `The backup is damaged and was not restored: ${check.problems.slice(0, 5).join('; ')}`, {
      exitCode: EXIT.RESTORE_FAILED, hint: 'Choose another backup. Your current data was not changed.',
    });
  }
  const problems = compatibilityProblems(check.manifest, { bundledDatabaseVersion: await readMongodVersion(ctx.paths.mongod) });
  if (problems.length) {
    throw new LauncherError('BACKUP_INCOMPATIBLE', `This backup cannot be restored by this version: ${problems.join('; ')}.`, {
      exitCode: EXIT.INCOMPATIBLE_DATA, hint: 'Use the application version that created the backup. Your current data was not changed.',
    });
  }
  // Staging copy plus room for the database to start.
  await assertFreeSpace(layout.root, check.manifest.totalBytes, 'restore the backup');

  if (readState(layout)) {
    const { stopApplication } = await import('./stop.mjs');
    log.info('Stopping the application before restoring...');
    await stopApplication(ctx, { log });
  }
  // The current database must be closed cleanly so the copy kept in recovery is itself usable.
  await ensureDatabaseClosed(ctx, { log });

  const stamp = timestamp();
  const staging = path.join(layout.root, `.restore-staging-${stamp}`);
  log.info('Copying the backup into a new working folder...');
  for (const part of BACKUP_PARTS) {
    await fsp.mkdir(path.join(staging, part), { recursive: true });
    if (fs.existsSync(path.join(backupDir, part))) {
      await fsp.cp(path.join(backupDir, part), path.join(staging, part), { recursive: true, errorOnExist: true });
    }
  }
  await fsp.copyFile(path.join(backupDir, 'manifest.json'), path.join(staging, 'manifest.json'));
  const stagedCheck = await verifyBackup(staging);
  if (!stagedCheck.ok) {
    throw new LauncherError('RESTORE_COPY', `The copied backup did not verify: ${stagedCheck.problems.slice(0, 5).join('; ')}`, {
      exitCode: EXIT.RESTORE_FAILED, hint: `Check the disk. Your current data was not changed. The copy is in ${staging}.`,
    });
  }

  const recoveryDir = path.join(layout.recovery, `pre-restore-${stamp}`);
  log.info(`Keeping your current data in ${recoveryDir}`);
  const movedAside = await moveParts(layout.root, recoveryDir, BACKUP_PARTS);
  let restoredMoved = [];
  try {
    restoredMoved = await moveParts(staging, layout.root, BACKUP_PARTS);
    for (const part of BACKUP_PARTS) await fsp.mkdir(layout[part], { recursive: true });
    await fsp.rm(path.join(staging, 'manifest.json'), { force: true });
    await fsp.rmdir(staging).catch(() => {});

    log.info('Starting the restored data to check it...');
    ctx.secrets = (await prepareSecrets(layout, ctx.runtime)).secrets;
    const started = await startServices(ctx, { log, interactive: false, requireAdmin: false });
    const stopped = await stopServices(ctx, started, { log });
    if (!stopped.cleanDatabase) throw new Error('the restored database did not shut down cleanly');
    const uploads = await listFiles(layout.uploads);
    log.info(`Restore verified: database signed in, application healthy, ${uploads.length} uploaded files present.`);
    return { recoveryDir, manifest: check.manifest };
  } catch (error) {
    log.error(`The restored data failed its check (${error.message}). Putting your previous data back...`);
    const failedDir = path.join(layout.recovery, `failed-restore-${stamp}`);
    await moveParts(layout.root, failedDir, restoredMoved);
    await moveParts(recoveryDir, layout.root, movedAside);
    await fsp.rmdir(recoveryDir).catch(() => {}); // only succeeds when it is empty
    for (const part of BACKUP_PARTS) await fsp.mkdir(layout[part], { recursive: true });
    ctx.secrets = (await prepareSecrets(layout, ctx.runtime)).secrets;
    throw new LauncherError('RESTORE_ROLLED_BACK', `The restore did not pass its checks and was undone: ${error.message}`, {
      exitCode: EXIT.RESTORE_FAILED,
      hint: `Your previous data is back in place. The data that failed is kept in ${failedDir}.`,
      cause: error,
    });
  }
}

async function chooseBackup(ctx, args) {
  const explicit = args.find((arg) => !arg.startsWith('--'));
  if (explicit) return path.resolve(explicit);
  const backups = await listBackups(ctx.layout.backups);
  if (!backups.length) {
    throw new LauncherError('NO_BACKUPS', `No backups were found in ${ctx.layout.backups}.`, {
      exitCode: EXIT.RESTORE_FAILED, hint: 'Drag a backup folder onto RESTORE.bat to restore it from another location.',
    });
  }
  if (!process.stdin.isTTY) return backups[0];
  console.log('Available backups (newest first):');
  backups.slice(0, 20).forEach((dir, index) => console.log(`  ${index + 1}. ${path.basename(dir)}`));
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = Number((await rl.question('Number of the backup to restore (Enter cancels): ')).trim());
    if (!Number.isInteger(answer) || answer < 1 || answer > Math.min(backups.length, 20)) return null;
    return backups[answer - 1];
  } finally {
    rl.close();
  }
}

async function confirm(backupDir, args) {
  if (args.includes('--yes')) return true;
  if (!process.stdin.isTTY) return false;
  console.log('');
  console.log(`This replaces the application's data with the backup ${path.basename(backupDir)}.`);
  console.log('Your current data is not deleted: it is moved to the "recovery" folder first.');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question('Type RESTORE to continue: ')).trim() === 'RESTORE';
  } finally {
    rl.close();
  }
}

async function main() {
  const { prepare, runCommand, startServices, stopServices } = await import('./launcher.mjs');
  return runCommand('restore', async () => {
    let log = createLog(null);
    const ctx = await prepare({ log });
    log = createLog(path.join(ctx.layout.logs, 'launcher.log'));
    try {
      ctx.secrets = (await prepareSecrets(ctx.layout, ctx.runtime)).secrets;
    } catch (error) {
      // Damaged keys are a reason to restore, not a reason to refuse.
      log.warn(`Current keys are unreadable (${error.message}); continuing with the restore.`);
      ctx.secrets = null;
    }
    const args = process.argv.slice(2);
    const backupDir = await chooseBackup(ctx, args);
    if (!backupDir || !(await confirm(backupDir, args))) {
      log.info('Restore cancelled. Nothing was changed.');
      return EXIT.OK;
    }
    const { recoveryDir } = await restoreBackup(ctx, backupDir, { log, startServices, stopServices });
    log.info('');
    log.info('Restore complete. Run START-HERE.bat to use the application.');
    log.info(`Your previous data is kept in ${recoveryDir}. Delete it yourself once you are sure you do not need it.`);
    return EXIT.OK;
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === SCRIPT) {
  await main();
}
