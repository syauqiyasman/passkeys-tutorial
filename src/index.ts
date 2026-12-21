import 'dotenv/config';
import express from 'express';
import session from 'express-session';
import mysql, { RowDataPacket } from 'mysql2/promise';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import {
  generateRegistrationOptions, verifyRegistrationResponse,
  generateAuthenticationOptions, verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import type { AuthenticatorTransport } from '@simplewebauthn/server';

declare module 'express-session' {
  interface SessionData {
    pending?: { challenge: string; kind: 'register' | 'login'; username: string; userId: string; createdAt: number };
    user?: { id: string; username: string };
  }
}
interface User extends RowDataPacket { id: string; username: string }
interface Credential extends RowDataPacket {
  user_id: string; credential_id: string; public_key: string; counter: number; transports: string | null;
}

const port = Number(process.env.PORT || 8080);
const rpID = process.env.RP_ID || 'localhost';
const origin = process.env.ORIGIN || `http://localhost:${port}`;
const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1', port: Number(process.env.DB_PORT || 3307),
  user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || 'local-demo-password',
  database: process.env.DB_NAME || 'webauthn_db', connectionLimit: 10,
  // Allow unencrypted key retrieval only when explicitly opted in or using the local demo database.
  allowPublicKeyRetrieval: process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL === 'true' || !process.env.DB_HOST || process.env.DB_HOST === '127.0.0.1' || process.env.DB_HOST === 'localhost',
});
const app = express();
app.set("trust proxy", 1);
app.use(express.json({ limit: '64kb' }));
app.use(session({
  secret: process.env.SESSION_SECRET || 'local-demo-only-change-this-session-secret',
  resave: false, saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: origin.startsWith('https://'), maxAge: 86400000 },
}));
app.use('/vendor', express.static(path.join(process.cwd(), 'node_modules/@simplewebauthn/browser/dist/bundle')));
app.use(express.static(path.join(process.cwd(), 'src/public')));
const usernameOf = (value: unknown) => {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 191) throw new Error('Masukkan nama pengguna (maksimal 191 karakter).');
  return value.trim();
};
const findUser = async (username: string) => {
  const [rows] = await pool.execute<User[]>('SELECT * FROM users WHERE username = ?', [username]);
  return rows[0];
};
const pendingOf = (req: express.Request, kind: 'register' | 'login') => {
  const pending = req.session.pending;
  delete req.session.pending;
  if (!pending || pending.kind !== kind || Date.now() - pending.createdAt > 120000) throw new Error('Permintaan sudah kedaluwarsa. Silakan coba lagi.');
  return pending;
};
const route = (fn: (req: express.Request, res: express.Response) => Promise<void>): express.RequestHandler =>
  (req, res) => { void fn(req, res).catch((error: unknown) => {
    console.error(error);
    res.status(400).json({ error: error instanceof Error ? error.message : 'Terjadi kesalahan.' });
  }); };

app.post('/api/passkey/registerStart', route(async (req, res) => {
  const username = usernameOf(req.body.username);
  if (await findUser(username)) throw new Error('Nama pengguna sudah terdaftar. Silakan masuk.');
  const userId = randomUUID();
  const options = await generateRegistrationOptions({
    rpName: 'Passkeys Tutorial', rpID, userID: new TextEncoder().encode(userId),
    userName: username, timeout: 60000, attestationType: 'none',
    authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
  });
  req.session.pending = { challenge: options.challenge, kind: 'register', username, userId, createdAt: Date.now() };
  res.json(options);
}));
app.post('/api/passkey/registerFinish', route(async (req, res) => {
  const pending = pendingOf(req, 'register');
  const verification = await verifyRegistrationResponse({
    response: req.body, expectedChallenge: pending.challenge, expectedOrigin: origin,
    expectedRPID: rpID, requireUserVerification: true,
  });
  if (!verification.verified || !verification.registrationInfo) throw new Error('Verifikasi pendaftaran gagal.');
  const { credential } = verification.registrationInfo;
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute('INSERT INTO users (id, username) VALUES (?, ?)', [pending.userId, pending.username]);
    await connection.execute('INSERT INTO credentials (user_id, credential_id, public_key, counter, transports) VALUES (?, ?, ?, ?, ?)',
      [pending.userId, credential.id, Buffer.from(credential.publicKey).toString('base64url'), credential.counter, (credential.transports || []).join(',')]);
    await connection.commit();
  } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
  res.json({ verified: true });
}));
app.post('/api/passkey/loginStart', route(async (req, res) => {
  const username = usernameOf(req.body.username);
  const user = await findUser(username);
  if (!user) throw new Error('Nama pengguna tidak ditemukan.');
  const [credentials] = await pool.execute<Credential[]>('SELECT * FROM credentials WHERE user_id = ?', [user.id]);
  const options = await generateAuthenticationOptions({
    rpID, timeout: 60000, userVerification: 'required',
    allowCredentials: credentials.map(c => ({ id: c.credential_id, transports: c.transports ? c.transports.split(',') as AuthenticatorTransport[] : [] })),
  });
  req.session.pending = { challenge: options.challenge, kind: 'login', username: user.username, userId: user.id, createdAt: Date.now() };
  res.json(options);
}));
app.post('/api/passkey/loginFinish', route(async (req, res) => {
  const pending = pendingOf(req, 'login');
  const [rows] = await pool.execute<Credential[]>('SELECT * FROM credentials WHERE credential_id = ? AND user_id = ?', [req.body.id, pending.userId]);
  const c = rows[0];
  if (!c) throw new Error('Passkey tidak cocok dengan akun ini.');
  const verification = await verifyAuthenticationResponse({
    response: req.body, expectedChallenge: pending.challenge, expectedOrigin: origin, expectedRPID: rpID,
    requireUserVerification: true,
    credential: { id: c.credential_id, publicKey: new Uint8Array(Buffer.from(c.public_key, 'base64url')), counter: Number(c.counter),
      transports: c.transports ? c.transports.split(',') as AuthenticatorTransport[] : [] },
  });
  if (!verification.verified) throw new Error('Verifikasi login gagal.');
  await pool.execute('UPDATE credentials SET counter = ? WHERE credential_id = ?', [verification.authenticationInfo.newCounter, c.credential_id]);
  await new Promise<void>((resolve, reject) => req.session.regenerate(err => err ? reject(err) : resolve()));
  req.session.user = { id: pending.userId, username: pending.username };
  res.json({ verified: true, username: pending.username });
}));
app.get('/api/session', (req, res) => { res.json({ user: req.session.user || null }); });
app.post('/api/logout', (req, res) => { req.session.destroy(() => res.clearCookie('connect.sid').json({ ok: true })); });

pool.query('SELECT 1').then(() => app.listen(port, () => console.log(`Aplikasi siap di ${origin}`)))
  .catch(error => { console.error('Koneksi MySQL gagal:', error.message); process.exitCode = 1; });
