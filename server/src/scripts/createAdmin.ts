/**
 * Create or reset an admin account from the command line.
 *   npm run admin:create -- <username> [displayName]
 * The password is read from the ADMIN_PASSWORD environment variable or prompted for (hidden).
 */
import 'dotenv/config';
import readline from 'node:readline';
import { loadEnv, setEnv } from '../config/env.js';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { Admin } from '../models/Admin.js';
import { hashPassword } from '../services/crypto.js';
import { password as passwordSchema } from '../validators/schemas.js';

function promptHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const out = rl as unknown as { _writeToOutput: (s: string) => void; output: NodeJS.WriteStream };
    let muted = false;
    out._writeToOutput = (s: string) => {
      if (!muted) out.output.write(s);
    };
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write('\n');
      resolve(answer);
    });
    muted = true;
  });
}

async function main() {
  const [username, displayName = ''] = process.argv.slice(2);
  if (!username || !/^[a-z0-9._-]{3,40}$/i.test(username)) {
    console.error('Usage: npm run admin:create -- <username> [displayName]');
    process.exit(1);
  }
  const env = loadEnv();
  setEnv(env);
  const pw = process.env.ADMIN_PASSWORD || (await promptHidden('Password (min 12 chars, letters + numbers): '));
  const parsed = passwordSchema.safeParse(pw);
  if (!parsed.success) {
    console.error(parsed.error.issues[0]?.message);
    process.exit(1);
  }
  await connectDatabase(env.MONGODB_URI);
  const passwordHash = await hashPassword(pw);
  const existing = await Admin.findOne({ username: username.toLowerCase() });
  if (existing) {
    existing.passwordHash = passwordHash;
    existing.failedAttempts = 0;
    existing.lockedUntil = null;
    if (displayName) existing.displayName = displayName;
    await existing.save();
    console.log(`Updated password for admin "${existing.username}".`);
  } else {
    await Admin.create({ username: username.toLowerCase(), displayName, passwordHash, role: 'owner' });
    console.log(`Created admin "${username.toLowerCase()}".`);
  }
  await disconnectDatabase();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
