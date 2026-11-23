# Smart Meter Platform — Daily Use (Portable Version)

## Starting the application

1. Open the application folder.
2. Double-click **START-HERE.bat**.
3. Wait for the message **"Smart Meter Platform is running at http://127.0.0.1:5000/"**. Your browser opens automatically.
4. Sign in.

**Keep the black window open** while you use the application. You can minimise it.

If you double-click START-HERE.bat while the application is already running, it simply opens the browser again. It never starts a second copy.

## Using the application

Work in your web browser as usual: upload datasets, review data quality, run analytics, drill into meters, generate reports and manage users. Everything stays on this computer; no internet connection is used (only the very first start downloads the database program).

You can close the browser tab and reopen **http://127.0.0.1:5000/** at any time while the black window is open. Bookmarking that address is convenient.

## Stopping the application

Use either method:

- Double-click **STOP.bat** (recommended). It closes the application server and the database in the right order and confirms that your data was saved.
- Close the black window. This also shuts the application down safely.

Do not stop the application with Task Manager. If the computer loses power or crashes, your data is protected by the database's journal and is recovered automatically on the next start.

## Restarting

Run STOP.bat, wait for "Smart Meter Platform has stopped", then run START-HERE.bat again.

## Signing out of Windows or shutting down

Stop the application with STOP.bat first. That is the safest way to make sure everything is written to disk.

## Backups

Run **BACKUP.bat** regularly, for example weekly and before any update. See *PORTABLE-BACKUP-RESTORE* for details.

## Users and passwords

- There is no public sign-up. The administrator creates accounts for other people on the **Users** page.
- An administrator can set a new password for any user on the **Users** page. Password-reset e-mails are not used in the portable version.
- If the only administrator forgets their password, there is no way to recover it from inside the application. Creating a second administrator account early is therefore recommended. Otherwise, restore a backup made when the password was known, or contact your support contact.

## If something goes wrong

Read the message in the black window. Every error says what happened and what to do next. For more help, run **DIAGNOSTICS.bat** and see *PORTABLE-TROUBLESHOOTING*.
