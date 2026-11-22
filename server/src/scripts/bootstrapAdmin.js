import { Buffer } from 'node:buffer';
import { pathToFileURL } from 'node:url';
import User from '../models/User.js';
import { createUser } from '../services/users/userManagementService.js';
import { createAuditLog } from '../services/audit/auditLogService.js';

/**
 * First-run administrator setup for packaged installs. The launcher runs this
 * script in its console when the database has no administrator yet:
 *
 *   node server/src/scripts/bootstrapAdmin.js      (MONGODB_URI in the env)
 *
 * The password is typed without echo, validated, hashed with bcrypt by the
 * normal user service, and never printed, logged, or written anywhere else.
 * When an administrator already exists nothing is changed, so re-running it
 * can never reset or replace an existing account.
 */

export const MIN_ADMIN_PASSWORD_LENGTH = 12;
const MAX_PASSWORD_BYTES = 72; // bcrypt ignores anything longer
const MAX_PASSWORD_ATTEMPTS = 3;

export async function bootstrapAdministrator({ ask, askHidden, log }) {
  if (await User.exists({ role: 'ADMIN' })) {
    log('An administrator account already exists. Nothing was changed.');
    return { created: false };
  }

  log('Create the administrator account for this installation.');
  const name = (await ask('Administrator name: ')).trim();
  const email = (await ask('Administrator email: ')).trim();
  const password = await readNewPassword({ askHidden, log });

  const user = await createUser({ name, email, password, role: 'ADMIN', status: 'ACTIVE' });
  await createAuditLog({
    actorId: user.id,
    actorEmail: user.email,
    action: 'ADMIN_BOOTSTRAPPED',
    entityType: 'User',
    entityId: user.id,
  });
  log(`Administrator account created for ${user.email}.`);
  return { created: true, email: user.email };
}

async function readNewPassword({ askHidden, log }) {
  for (let attempt = 1; attempt <= MAX_PASSWORD_ATTEMPTS; attempt += 1) {
    const password = await askHidden(`Password (at least ${MIN_ADMIN_PASSWORD_LENGTH} characters, not shown): `);
    const problem = describePasswordProblem(password);
    if (problem) {
      log(problem);
      continue;
    }
    if ((await askHidden('Repeat the password: ')) !== password) {
      log('The passwords did not match.');
      continue;
    }
    return password;
  }
  throw new Error('Administrator setup stopped after too many invalid password attempts. Nothing was created.');
}

export function describePasswordProblem(password) {
  if (password.length < MIN_ADMIN_PASSWORD_LENGTH) {
    return `The password must be at least ${MIN_ADMIN_PASSWORD_LENGTH} characters.`;
  }
  if (Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES) {
    return `The password must be at most ${MAX_PASSWORD_BYTES} bytes.`;
  }
  if (password.trim() !== password) {
    return 'The password must not start or end with a space.';
  }
  return null;
}

const ENTER = new Set(['\r', '\n']);
const BACKSPACE = new Set(['\b', '\u007f']);
const CTRL_C = '\u0003';

/**
 * Reads one line from a TTY in raw mode. With hidden (the default) nothing is
 * written for typed characters, not even asterisks; otherwise they are echoed.
 * Backspace edits, Enter submits, Ctrl+C cancels. One reader handles both kinds
 * of prompt, so no other line editor can echo a password typed here.
 */
export function promptLine(question, { input = process.stdin, output = process.stdout, hidden = true } = {}) {
  if (!input.isTTY || typeof input.setRawMode !== 'function') {
    return Promise.reject(new Error('Administrator setup must be run in an interactive console.'));
  }

  return new Promise((resolve, reject) => {
    let value = '';
    output.write(question);
    input.setRawMode(true);
    input.setEncoding('utf8');

    const finish = (error) => {
      input.removeListener('data', onData);
      input.setRawMode(false);
      input.pause();
      output.write('\n');
      if (error) reject(error);
      else resolve(value);
    };

    function onData(chunk) {
      for (const char of chunk) {
        if (ENTER.has(char)) return finish();
        if (char === CTRL_C) return finish(new Error('Administrator setup cancelled. Nothing was created.'));
        if (BACKSPACE.has(char)) {
          if (!hidden && value) output.write('\b \b');
          value = value.slice(0, -1);
        } else if (char >= ' ') {
          value += char;
          if (!hidden) output.write(char);
        }
      }
      return undefined;
    }

    input.on('data', onData);
    input.resume();
  });
}

async function main() {
  if (!process.env.MONGODB_URI) {
    throw new Error('MONGODB_URI is required.');
  }
  if (!process.stdin.isTTY) {
    throw new Error('Administrator setup must be run in an interactive console.');
  }

  const { connectDatabase, disconnectDatabase } = await import('../config/db.js');
  await connectDatabase(process.env.MONGODB_URI);
  try {
    await bootstrapAdministrator({
      ask: (question) => promptLine(question, { hidden: false }),
      askHidden: (question) => promptLine(question),
      log: (message) => process.stdout.write(`${message}\n`),
    });
  } finally {
    await disconnectDatabase();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(
    () => process.exit(0),
    (error) => {
      // Messages here are our own validation texts; they never contain the password.
      process.stderr.write(`${error.message}\n`);
      process.exit(1);
    },
  );
}
