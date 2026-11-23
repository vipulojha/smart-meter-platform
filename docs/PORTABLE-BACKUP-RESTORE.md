# Smart Meter Platform — Backup and Restore (Portable Version)

## Making a backup

1. Double-click **BACKUP.bat**.
2. If the application is running, it is stopped first. This is required: the database is copied only after it has been shut down cleanly, so the backup is always consistent.
3. The backup is copied, then every file is checked again against a list of checksums.
4. When you see **"Backup saved and verified"**, the backup is complete.
5. Run START-HERE.bat to continue working.

Backups are saved in `%LOCALAPPDATA%\SmartMeterPlatform\backups`, in folders named like `smp-backup-20261120-174404`. Each one contains:

| Folder | Contents |
|---|---|
| `database` | The complete database |
| `uploads` | Uploaded datasets and generated datasets |
| `reports` | Saved reports |
| `secrets` | The application's private keys (needed to open the database) |
| `config` | Settings and the data version |
| `manifest.json` | Application version, database version, date, and a checksum for every file |

Logs and temporary files are not included.

### Keep backups safe

- Copy backup folders to a USB drive or another safe place. A backup that only exists on the same computer does not protect you if the disk fails.
- **A backup contains the database keys.** Anyone who has the backup folder can read your data. Store it as carefully as the computer itself.
- A backup is about the size of your database plus your uploaded files. An empty installation is already about 200 MB because the database pre-allocates its journal.
- Old backups are never deleted automatically. Delete old backup folders yourself when you no longer need them.

### Automatic safety backups

When you start a new version of the application for the first time, it automatically makes a backup named `…-pre-update-<old version>` before it uses your data.

## Restoring a backup

1. Double-click **RESTORE.bat**.
2. Choose a backup from the numbered list (newest first), or drag a backup folder from a USB drive onto RESTORE.bat.
3. Type **RESTORE** to confirm.

What happens:

1. The backup is checked. A damaged or incomplete backup is refused and nothing changes.
2. The application checks that the backup was made by a compatible version.
3. It checks there is enough free disk space.
4. The application is stopped if it is running.
5. The backup is copied into a new working folder and checked again.
6. **Your current data is moved to** `%LOCALAPPDATA%\SmartMeterPlatform\recovery\pre-restore-<date-time>`. It is never deleted.
7. The restored data is put in place, and the database and the application are started once to prove they work.
8. If anything fails, the restore is undone automatically: your previous data goes back in place, and the data that failed is kept in `recovery\failed-restore-<date-time>`.

When you see **"Restore complete"**, run START-HERE.bat and sign in with the accounts and passwords that existed when the backup was made.

### Cleaning up after a restore

The `recovery` folder keeps your previous data until you delete it. Once you are sure the restored data is correct, you can delete the `pre-restore-…` folder to free disk space.

## Moving to another computer

1. On the old computer: run BACKUP.bat and copy the newest backup folder to a USB drive.
2. On the new computer: extract the application. Do not create an administrator yet. The new computer needs internet access once: RESTORE.bat (or the first start) downloads the database program, which is not part of a backup.
3. Drag the backup folder from the USB drive onto RESTORE.bat and confirm.
4. Run START-HERE.bat.

The restored database brings its own keys and user accounts, so you sign in exactly as before.
