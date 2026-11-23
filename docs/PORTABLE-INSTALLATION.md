# Smart Meter Platform — Installing the Portable Version

This guide is for the person who sets the application up on a Windows computer. No programming knowledge is needed.

## What you need

| Requirement | Details |
|---|---|
| Windows | Windows 11, 64-bit, on an Intel or AMD processor (x64). Windows 10 and ARM-based PCs (for example Surface Pro X or Snapdragon laptops) are **not supported**. |
| Microsoft Visual C++ Redistributable | "Microsoft Visual C++ 2015–2022 Redistributable (x64)". Most Windows 11 computers already have it. If the application says it is missing, install it from Microsoft. Direct download: <https://aka.ms/vc14/vc_redist.x64.exe> (official Microsoft link, listed on <https://learn.microsoft.com/cpp/windows/latest-supported-vc-redist>). Run the downloaded `VC_redist.x64.exe`. Installing it needs administrator rights, so you may need your IT department. The application never downloads or installs it by itself. |
| Disk space | About 150 MB for the application, about 80 MB for the database program, and at least 2 GB free for your data and backups. The first start needs about 1.5 GB free for a short time while it downloads the database. |
| Internet | **Needed once, for the first start.** The ZIP does not contain the database. The first start downloads MongoDB Community Server 8.0.38 (about 810 MB) directly from MongoDB's official server, `fastdl.mongodb.org`. Nothing is unpacked or run until the file matches MongoDB's official SHA-256 checksum. If the download is interrupted, start again and it continues where it stopped. After that, the application runs entirely on your computer without internet. Behind a proxy or offline, see *Database download* in PORTABLE-TROUBLESHOOTING. |
| Other software | None. You do **not** need to install Node.js, MongoDB, Python, Docker or Git. Node.js is inside the application folder, and the application downloads and installs MongoDB itself. |

## Step 1 — Extract the application

1. Right-click the ZIP file and choose **Extract All…**.
2. Choose a normal folder that you can write to, for example:
   - `C:\SmartMeterPlatform`, or
   - a folder inside your **Documents**.
3. Avoid these locations:
   - **OneDrive** folders. Syncing can interfere with the program while it runs. (Your data is never stored in OneDrive by the application.)
   - **Program Files**. It needs administrator rights and is not needed.
   - Very long folder paths. The application warns you if the path is long.

Always extract the whole ZIP. Do not run the application from inside the ZIP file.

## Step 2 — First start

1. Open the extracted folder.
2. Double-click **START-HERE.bat**.
3. If Windows shows **"Windows protected your PC"** (SmartScreen), it is because this package is not yet digitally signed. Check that the ZIP came from your trusted source, then click **More info** and **Run anyway**.
4. A black window opens. The application checks your system and its own files, then prepares your private data folder.
5. The first time only, it downloads the database (MongoDB, about 810 MB) and shows a progress bar. This takes from about one minute to several minutes, depending on your connection. Leave the window open. Later starts skip this step.

## Step 3 — Create the administrator account

The first start asks you to create the administrator account in the black window:

1. Type the administrator's **name** and press Enter.
2. Type the administrator's **e-mail address** and press Enter. This is the sign-in name.
3. Type a **password** of at least 12 characters and press Enter. **Nothing appears on the screen while you type**; this is normal.
4. Type the same password again to confirm it.

There is no default password and no way to skip this step. If you make a mistake or close the window, nothing is created; just run START-HERE.bat again. Once an administrator exists, this step never appears again and the account is never replaced automatically.

Keep the password safe. The application cannot show it to you later.

## Step 4 — Sign in

Your web browser opens at **http://127.0.0.1:5000/**. Sign in with the e-mail address and password you just created.

The address `127.0.0.1` means "this computer". The application cannot be reached from other computers.

## Where things are stored

| What | Where |
|---|---|
| The program | The folder you extracted. It is never changed while the application runs, so it can even be read-only. |
| Your data (database, uploaded files, reports, keys, logs, backups), and the downloaded database program (`runtime` folder) | `%LOCALAPPDATA%\SmartMeterPlatform` — usually `C:\Users\<your name>\AppData\Local\SmartMeterPlatform`. Only your Windows account can open it. |

Because your data is kept separately, you can move, rename or replace the program folder without losing anything.

## Updating to a new version

1. Run **STOP.bat** in the old version.
2. Run **BACKUP.bat** (recommended, although the new version also makes a safety backup automatically).
3. Extract the new version to a **new** folder.
4. Run **START-HERE.bat** in the new folder. It detects the update, takes a safety backup, and continues with your existing data.
5. When you are happy with the new version, delete the old folder.

A new version never deletes or converts your data in a way that cannot be undone. If a version finds data written by a *newer* version, it refuses to start and changes nothing.

## Uninstalling

1. Run **STOP.bat**.
2. Delete the application folder.
3. Only if you also want to delete all your data: delete `%LOCALAPPDATA%\SmartMeterPlatform`. Make a backup first if you might need the data again.

The application does not change Windows settings, does not install services and does not modify the system PATH, so nothing else needs to be removed.
