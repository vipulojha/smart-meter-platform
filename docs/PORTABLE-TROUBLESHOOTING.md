# Smart Meter Platform — Troubleshooting (Portable Version)

When something goes wrong, the black window shows **ERROR:** with a short explanation, then **What to do:** with the next step. This page explains each case in more detail.

The application never deletes or resets your data to "fix" a problem. If a step below says to restore a backup, your current data is first moved to the `recovery` folder, not deleted.

## Collecting information

Double-click **DIAGNOSTICS.bat**. It shows, and saves to `%LOCALAPPDATA%\SmartMeterPlatform\logs\diagnostics-<date-time>.txt`:

- Windows version and processor type, and whether the Visual C++ runtime is present
- application, Node.js and MongoDB versions, and whether the program files passed their integrity check
- the data folder: location, whether only your account can open it, free disk space, folder sizes, whether the database was closed cleanly, whether the key file is complete, the newest backup
- whether the application is running, whether it is healthy, and which program is using each port
- the last lines of each log file

The report contains **no passwords, keys or dataset contents**, so you can send it to your support contact.

Log files are in `%LOCALAPPDATA%\SmartMeterPlatform\logs`:

| File | Contents |
|---|---|
| `launcher.log` | What START-HERE, STOP, BACKUP and RESTORE did |
| `backend.log` | The application server |
| `mongod.log` | The database |

## Error codes

The window shows "Finished with error code N".

| Code | Meaning | What to do |
|---|---|---|
| 10 | This computer is not Windows 11 x64 | Use a Windows 11 PC with an Intel or AMD 64-bit processor. Windows 10 and ARM PCs are not supported. |
| 11 | Program files are missing or have been changed, or the downloaded MongoDB archive did not match its official checksum | Extract the ZIP again into a new folder. Do not copy individual files into the `runtime` or `app` folders. Your antivirus may have quarantined a file; see *Antivirus* below. For a download that failed its checksum, see *Database download* below. |
| 12 | The data folder cannot be created or written | Check free disk space. Check that `%LOCALAPPDATA%\SmartMeterPlatform` and its subfolders are not read-only and that your account can write to them. Ask IT if the computer is managed. |
| 13 | Configuration damaged (settings, data version or key file) | See *Damaged configuration or keys* below. |
| 14 | A port is already in use | See *Port in use* below. |
| 15 | Visual C++ runtime missing | Install "Microsoft Visual C++ 2015–2022 Redistributable (x64)" from Microsoft (needs administrator rights), then start again. The message names the Microsoft installer that came inside MongoDB's download, `%LOCALAPPDATA%\SmartMeterPlatform\runtime\mongodb-8.0.38\bin\vc_redist.x64.exe`. Or use the direct download <https://aka.ms/vc14/vc_redist.x64.exe> (details: <https://learn.microsoft.com/cpp/windows/latest-supported-vc-redist>). |
| 16 | The database did not start | See *Database does not start* below. |
| 17 | The database refused the saved credentials | See *Database sign-in failure* below. |
| 18 | Administrator setup not completed | Run START-HERE.bat by double-clicking it and complete the administrator questions. |
| 19 | The application server did not start | Look at `backend.log`. Run DIAGNOSTICS.bat and send the report to support. |
| 21 | The database or the application server stopped unexpectedly while running | Everything else was stopped safely. Start again. If it repeats, send the diagnostics report to support. |
| 22 | STOP could not stop everything, or the application is still starting | If it says "still starting", wait until the browser opens, then run STOP.bat again. Otherwise close the black window or sign out of Windows. |
| 23 | Backup failed | Read the message. Usually disk space. The incomplete copy ends in `.partial` and can be deleted. |
| 24 | Restore failed | Your previous data is back in place. Read the message. Try another backup. |
| 25 | The database server could not be downloaded or installed | See *Database download* below. |
| 30 | Data comes from a newer application version | Use the newer application folder. Nothing was changed. |

## Database download

The ZIP does not contain the database. On the first start, START-HERE.bat downloads MongoDB Community Server 8.0.38 (about 810 MB) from `https://fastdl.mongodb.org/windows/mongodb-windows-x86_64-8.0.38.zip`. The download is accepted only if its SHA-256 is `85147ae32f9bb9a2e5a0a3875b0ffcc4423ab7a49bc4f75cb4bbc9811883d3de`. The application then installs only `mongod.exe`, Microsoft's `vc_redist.x64.exe` and MongoDB's licence files into `%LOCALAPPDATA%\SmartMeterPlatform\runtime\mongodb-8.0.38`. Later starts use that copy without downloading.

- **Interrupted download** (code 25, network lost, window closed): run START-HERE.bat again. The download continues from `runtime\downloads\…zip.partial`. A database that is already installed is never touched by a download.
- **Checksum mismatch** (code 11): the file was deleted and nothing was installed. Run START-HERE.bat again. If it happens again, a proxy or security product on your network is changing the download. Do not use that network for the download.
- **No internet access, or a proxy**: the download uses Windows' own `curl.exe`. A proxy that needs to be named can be set with the `HTTPS_PROXY` environment variable. Alternatively, on any computer, download the file from the address above and check its SHA-256 (`certutil -hashfile <file> SHA256`). Then copy it, keeping its name, to `%LOCALAPPDATA%\SmartMeterPlatform\runtime\downloads\` on this computer and run START-HERE.bat; it is checked again before use.
- **Not enough disk space** (code 25): the download needs about 1.5 GB free for a short time. Afterwards the archive is deleted and about 80 MB remain.
- **Damaged or altered database program**: if `mongod.exe` no longer matches its checksum, the next start reports it, removes that copy and downloads it again.

## Port in use

The application uses two ports on this computer only: **5000** (application) and **27917** (database). The message names the program that is using the port.

1. Close that program, then start again.
2. If you cannot close it, choose other ports. Create the file `%LOCALAPPDATA%\SmartMeterPlatform\config\settings.json` containing, for example:

   ```json
   { "appPort": 5080, "mongoPort": 27918 }
   ```

   Use numbers between 1024 and 65535 and two different numbers. The browser address then becomes `http://127.0.0.1:5080/`.

## Database does not start

- **After a power cut or crash**: the database recovers automatically from its journal on the next start. This can take longer than usual. Try START-HERE.bat again.
- **"Visual C++ Redistributable is not installed"**: see code 15.
- **Another copy is running**: close any other Smart Meter Platform window, or run STOP.bat.
- **Disk full**: free space and start again.
- Otherwise, look at `mongod.log` and send the diagnostics report to support. Do **not** delete files in the `database` folder.

## Database sign-in failure

The key file (`secrets\secrets.json`) and the database belong together. This error means they do not match, usually because one of them was copied or restored without the other.

1. Run RESTORE.bat and restore a backup. A backup always contains a matching database and key file.
2. If you restored only some folders by hand, put the original folders back.

Never edit or delete the key file. A new key file cannot open an existing database.

## Damaged configuration or keys

- **Key file damaged**: the application refuses to start rather than creating new keys, because new keys would lock you out of your data. Restore the newest backup with RESTORE.bat.
- **`config\settings.json` damaged**: fix it, or delete it to return to the default ports.
- **`config\data-version.json` damaged**: restore a backup with RESTORE.bat.

## Interrupted shutdown

If the computer lost power, or the application was ended with Task Manager:

- Just start again. The launcher detects the previous session, safely stops anything left over (only the exact processes it started itself), and the database recovers from its journal.
- STOP.bat also cleans up after an interrupted session.
- BACKUP.bat first lets the database recover and close cleanly before copying anything.

## Insufficient disk space

Backups, restores and the database itself need free space. The application checks before backup and restore and stops with a clear message. Free space by:

- deleting old folders in `%LOCALAPPDATA%\SmartMeterPlatform\backups` (copy the ones you keep to a USB drive first),
- deleting `recovery\pre-restore-…` folders you no longer need,
- deleting `.partial` folders left by an interrupted backup.

## Damaged backup

RESTORE.bat checks every file of a backup before using it. A message such as "content differs" or "missing" means the backup was changed or copied incompletely. Your current data was not changed. Use another backup, or copy the backup again from its original location.

## Missing uploaded files

If a dataset opens but its file is reported missing:

- If you moved or restored the data folder, the application automatically looks for the file by name in the current `uploads` folder.
- If the file is truly gone, restore a backup that contains it, or upload the dataset again.

## Antivirus and SmartScreen

- **SmartScreen "Windows protected your PC"**: this package is not yet signed with a code-signing certificate. Click **More info** → **Run anyway** if the ZIP came from your trusted source. Do not disable SmartScreen.
- **Antivirus quarantine**: if your antivirus removes a file from the `runtime` folder, the application stops with code 11 instead of running modified files. (If it removes `mongod.exe` from the data folder, the next start downloads it again.) Ask IT to allow the application folder, then extract the ZIP again. Do not disable your antivirus.

## The browser does not open

Open your browser yourself and go to **http://127.0.0.1:5000/** (or the port you configured). The application must still be running in the black window.

## OneDrive or a network drive

Move the application folder to a local folder such as `C:\SmartMeterPlatform`. Your data is always stored in `%LOCALAPPDATA%`, which is local.
