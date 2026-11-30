# COGNIORA LMS V2

Cogniora English Learning & Business Management Platform berbasis Google Apps Script, Google Sheets, Google Drive, dan Vercel.

## Isi paket

- `gas/` — seluruh source backend Apps Script dan frontend utama.
- `public/` — salinan frontend untuk deployment Vercel; dibuat otomatis dari `gas/` ketika `npm run build` dijalankan.
- `api/index.js` — proxy Vercel ke GAS. API key disimpan di environment variable server, bukan di browser.
- `scripts/sync-frontend.js` — sinkronisasi frontend GAS ke direktori Vercel.
- `vercel.json`, `package.json`, `.env.example` — konfigurasi deployment.
- `PANDUAN_GAS_VERCEL.md` — panduan pemasangan, setup database, deployment, pembaruan, dan troubleshooting.
- `CHECKLIST_UJI_COGNIORA.md` — checklist uji sebelum dipakai siswa/tutor.
- `SECURITY_NOTICE.md` — catatan keamanan dan pengelolaan konfigurasi privat.

## Prinsip kompatibilitas

Pengembangan V2 bersifat aditif. Sheet dan modul yang sudah ada dipertahankan. `setupCogniora()` membuat sheet baru yang belum ada dan mengisi header untuk sheet baru. Fungsi ini dirancang idempotent untuk dijalankan ulang, tetapi backup database tetap wajib sebelum update.

## Menjalankan build frontend

```bash
npm run build
```

Perintah tersebut menyalin `gas/index.html` dan `gas/verify.html` ke `public/`.

## Catatan

1. Jangan commit file `.clasp.json`, `.env`, recovery codes, password, token, atau API key.
2. Sebelum dipakai produksi, ikuti `PANDUAN_GAS_VERCEL.md` dan jalankan `CHECKLIST_UJI_COGNIORA.md`.
3. Paket ini belum terhubung atau dideploy ke akun Google/Vercel pengguna. Pengujian statis dilakukan secara lokal; uji runtime harus dilakukan pada spreadsheet dan deployment Cogniora yang sebenarnya.
