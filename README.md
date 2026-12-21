# Demo passkey

Implementasi tutorial [Corbado](https://www.corbado.com/blog/passkey-tutorial-how-to-implement-passkeys): Express + TypeScript, SimpleWebAuthn, HTML/JavaScript, dan MySQL. Empat endpoint menangani awal/akhir pendaftaran dan login.

## Jalankan

Persyaratan: Docker Desktop yang berjalan. Node.js dan npm tidak perlu diinstal di komputer.

```bash
docker compose up -d --build --wait
```

Buka **http://localhost:8080** (jangan gunakan `127.0.0.1`, karena origin dan RP ID harus cocok). Masukkan nama pengguna, klik **Buat akun & passkey**, selesaikan dialog perangkat, lalu klik **Masuk dengan passkey**. Gunakan browser dan perangkat yang mendukung WebAuthn, atau virtual authenticator di Chrome DevTools. Data tersimpan dalam volume Docker.

Jalankan `docker compose logs -f app` untuk melihat log. `docker compose stop` menghentikan aplikasi dan database tanpa menghapus data. Jalankan kembali dengan `docker compose up -d`. Untuk memeriksa TypeScript: `docker compose exec app npm run build`.

## Konfigurasi

Konfigurasi Docker ada di `docker-compose.yml`. Jika menjalankan Node.js langsung, konfigurasi opsional melalui `.env` atau environment: `PORT` (8080), `RP_ID` (localhost), `ORIGIN` (http://localhost:8080), `DB_HOST` (127.0.0.1), `DB_PORT` (3307), `DB_USER` (root), `DB_PASSWORD` (local-demo-password), `DB_NAME` (webauthn_db), `SESSION_SECRET`. RP ID dan origin harus sesuai dengan alamat yang dibuka. Di luar localhost WebAuthn membutuhkan HTTPS.

Ini contoh pembelajaran, **bukan aplikasi siap produksi**. Session menggunakan MemoryStore, kredensial database dan secret default hanya untuk lokal; belum ada rate limiting, pemulihan akun, pengelolaan passkey, ataupun mekanisme produksi lainnya. Pendaftaran baru tidak menambahkan passkey ke akun yang sudah ada.
