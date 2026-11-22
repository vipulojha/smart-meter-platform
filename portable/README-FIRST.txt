SMART METER PLATFORM - READ ME FIRST
====================================

What you need
-------------
- A Windows 11 computer with a 64-bit Intel or AMD processor (x64).
  Windows 10 and ARM-based PCs are not supported.
- The "Microsoft Visual C++ 2015-2022 Redistributable (x64)". Most Windows
  11 computers already have it. If the application says it is missing, ask
  your IT administrator to install it from Microsoft's official page:
  https://learn.microsoft.com/cpp/windows/latest-supported-vc-redist
- About 2 GB of free disk space.
- No internet connection is needed to run the application.

Starting for the first time
---------------------------
1. Extract the whole ZIP file to a normal folder, for example
   C:\SmartMeterPlatform  or  a folder in your Documents.
   Avoid OneDrive folders and "Program Files".
2. Open the folder and double-click START-HERE.bat.
   If Windows SmartScreen shows "Windows protected your PC", check that the
   file came from your trusted source, then choose "More info" and
   "Run anyway".
3. The first start asks you to create the administrator account in the
   black window. Type a name, an e-mail address and a password of at least
   12 characters. The password is not shown while you type.
4. Your web browser opens the application at http://127.0.0.1:5000/ .
   Sign in with the administrator account you just created.

Keep the black window open while you use the application.

Stopping
--------
Double-click STOP.bat. It shuts everything down safely and saves your data.
Closing the black window also stops the application safely.
Do not end it with Task Manager: that stops the database abruptly, and it
then has to recover on the next start.

Where your data is kept
-----------------------
Your data is NOT stored in this application folder. It is kept in your
Windows user profile at:

    %LOCALAPPDATA%\SmartMeterPlatform

Only your Windows user account can open that folder. You can delete or
replace the application folder (for example for an update) without losing
your data.

Backups
-------
Double-click BACKUP.bat. The application is stopped for a moment so the copy
is consistent, and a checked backup is saved in
%LOCALAPPDATA%\SmartMeterPlatform\backups . Copy backup folders to a USB drive
or another safe place. A backup contains your keys, so keep it as private as
the data itself.

To go back to a backup, double-click RESTORE.bat and follow the prompts.
Your current data is never deleted: it is moved to the "recovery" folder
first.

If something goes wrong
-----------------------
- Read the message in the black window. It says what happened and what to do.
- Double-click DIAGNOSTICS.bat to create a report you can send to your
  support contact. It contains no passwords or keys.
- The full guides are in the "docs" folder: PORTABLE-INSTALLATION,
  PORTABLE-USER-GUIDE, PORTABLE-BACKUP-RESTORE and PORTABLE-TROUBLESHOOTING.
  They open in Notepad or any web browser.

Files in this folder
--------------------
  START-HERE.bat    start the application
  STOP.bat          stop the application
  BACKUP.bat        make a backup
  RESTORE.bat       restore a backup
  DIAGNOSTICS.bat   create a support report
  VERSION.txt       application version
  CHANGELOG.txt     what changed in each version
  docs\             user guides
  licenses\         licences of the included third-party software
  app\, runtime\, scripts\, config\   program files - do not change them
