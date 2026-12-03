# Phase 12 + 13: persiapan rilis SHAS per PO dan 1 defect per inspeksi (PSI lv.2)

Status: **disiapkan 2 Desember 2026, belum dipasang di produksi.** Rilis ini membawa SHAS per PO (ADR-028, FR-18): admin mengimpor daftar PO → Service Identifier → file dan mengunggah PDF-nya; tablet mengunduh PDF untuk PO di PO LIST dan menampilkannya lewat **LIHAT SHAS**, juga saat offline. Rilis yang sama membawa Phase 13 (ADR-029): PSI lv.2 mencatat 1 defect per inspeksi. Paket ini menggantikan paket `2026.12.01-778dcad`, yang hanya berisi Phase 12.

## Isi rilis

**Phase 12 (ADR-028):**

- Migrasi `0013_shas.sql`: tabel `shas_documents` dan `po_shas_map`, grant hanya untuk `m100_app`. Tidak ada tabel submission yang berubah.
- API: `GET /v1/pos/{po}/shas`, `GET /v1/shas/{serviceIdentifier}` (tablet) dan `/v1/admin/shas…` (admin: impor mapping, upload PDF, daftar, cari PO, lihat, hapus). PDF disimpan di folder foto (`PHOTO_DIR`) di bawah `shas/<Service Identifier>/<sha256>.pdf`; `sweep-photos` tidak menyentuh folder itu, backup malam ikut menyalinnya.
- Admin: layar **SHAS** (menu setelah Defect & area map), untuk Admin dan Super Admin.
- Tablet: tombol **LIHAT SHAS** di Info PO (satu sel dengan PO PARTIAL), viewer S10 dengan pdf.js; pdf.js, worker dan font standarnya ikut di-cache (sekitar 2,4 MB), Dexie versi 5.
- `reference/mapping/Mapping_PO_SHAS.csv`: daftar pertama (5.604 baris, 5.540 PO: 5.529 dengan SHAS pada 141 Service Identifier, 11 PO "TIDAK ADA DI SHAS").

**Phase 13 (ADR-029), hanya tablet, tanpa migrasi dan tanpa perubahan API:**

- PSI lv.2: tap defect (setelah memilih area soiling bila ada) langsung mencatat temuan dan **mengakhiri inspeksi**; toast "Inspeksi selesai. 1 defect tercatat"; END INSPECTION tidak perlu ditekan. UNDO sesudahnya membuka inspeksi itu lagi tanpa defect-nya; defect kedua dalam satu inspeksi ditolak.
- PSI lv.2: menaikkan **QTY DEFECT** di ALL DEFECT menambah pasang baru dengan defect itu (sampai maksimum PO).
- PSI lv.1 tidak berubah: banyak defect per inspeksi dan END INSPECTION.
- Inspeksi PSI lv.2 yang masih terbuka dengan beberapa defect dari versi sebelumnya tetap sah, tidak bisa ditambah defect lagi, dan diakhiri dengan END INSPECTION seperti biasa. Sebelum upgrade tetap minta PSI mengakhiri inspeksi yang berjalan dan mengirim antrean.

**Juga ikut bila produksi masih di `2026.11.30-77ba58c` (Phase 11).** Commit sesudah rilis itu, di luar Phase 12, ikut dalam paket ini: kolom CTQ dan Area Soiling di export (`de2f1ba`), perubahan area soiling Upper dan Bottom dengan migrasi `0011_update_soiling_areas.sql` (`802f68d`), hapus submission dengan audit dan migrasi `0012_submission_deletions.sql` (`84eb1af`), Balance Checking (`b5bfe36`), ubah jumlah defect di Home dan di ALL DEFECT (`cd66ce5`, `27e3456`), dan dua perbaikan tablet (`58dac75`, `a4c33f2`). **Pastikan dulu dengan pemilik fitur-fitur itu bahwa semuanya boleh ikut rilis**, dan siapkan pemeriksaan penerimaannya sendiri; daftar periksa di bawah hanya mencakup SHAS dan Phase 13.

Kode paket ditunjukkan oleh `VERSION` (`tanggal-WIB-commit`). Target `pnpm release` adalah Linux x64 glibc (tar.gz, Nginx, systemd, argon2 Linux).

## Pemeriksaan sebelum unggah

1. Cocokkan arsip dengan berkas `.sha256` yang menyertainya.
2. Paket berasal dari commit bersih (nama tanpa `-dirty`), membawa web, admin, API, dependensi produksi, migrasi sampai **0013**, `Mapping_PO_SHAS.csv` dan runbook ini.
3. Paket tidak membawa `.env`, kunci, folder `secrets` atau biner argon2 Windows. Skrip `deploy/linux` memakai LF.
4. Siapkan 141 PDF SHAS asli di laptop admin. Nama file sebaiknya sama dengan kolom `File SHAS` (mis. `SHAS - 600000 - U.S.A.pdf`); nama lain dengan pola `SHAS - <Service Identifier> - ….pdf` juga cocok. Maksimal 20 MB per file.
5. Pilih pergantian shift dan operator. Minta PSI mengirim antrean terlebih dahulu (status kirim di Home kosong), tanpa menghapus data situs, mengosongkan IndexedDB atau memasang ulang aplikasi.
6. Pastikan backup malam terakhir ada dan berhasil (`m100.sh backup` bila ragu). `upgrade.sh` membuat backup `pre-upgrade` lagi. Folder foto akan bertambah sebesar PDF SHAS (perkiraan puluhan sampai ratusan MB); cek ruang disk `PHOTO_DIR` dan tujuan backup.

## Upgrade aplikasi

Unggah arsip dan `.sha256` lewat FileZilla (SFTP) ke `~/upload/`, lalu di server:

```bash
cd ~/upload
sha256sum -c m100-<versi>.tar.gz.sha256
sudo bash /opt/m100/current/deploy/linux/upgrade.sh ~/upload/m100-<versi>.tar.gz
sudo bash /opt/m100/current/deploy/linux/m100.sh status
sudo bash /opt/m100/current/deploy/linux/m100.sh health
```

`upgrade.sh` membuat backup `pre-upgrade`, menerapkan semua migrasi yang belum ada (0011, 0012 dan 0013 bila produksi masih di `77ba58c`; hanya 0013 bila 0011 dan 0012 sudah terpasang), memindah `current`, restart, lalu menunggu `/v1/health`. Bandingkan `/etc/nginx/conf.d/m100.conf.new` bila ada; terapkan hanya setelah `nginx -t`.

## Isi SHAS di admin (A8)

1. Login admin, buka menu **SHAS**.
2. **IMPOR MAPPING**, pilih `Mapping_PO_SHAS.csv` (salinan di `/opt/m100/current/reference/mapping/`, atau versi terbaru dari QIP). Laporan dry run harus tanpa masalah dan, untuk daftar pertama, menunjukkan: Dibaca 5.604, Dilewati (baris ganda) 64, Tanpa SHAS 11, PO baru 5.529, Service Identifier baru 141. Tekan **Terapkan**, lalu konfirmasi "Mapping SHAS akan diganti seluruhnya…".
3. **UPLOAD PDF**, pilih semua PDF sekaligus. Periksa kolom Service Identifier: file "Tidak cocok" tidak dikirim (ganti namanya, atau upload lewat **UPLOAD PDF** di baris dokumennya). **KIRIM** mengirim 10 file per permintaan; tunggu sampai semua baris berstatus Terunggah.
4. Ringkasan harus menunjukkan "141 PDF tersedia · 0 PDF belum ada". Filter **Hanya yang belum ada PDF** menampilkan sisanya bila ada.
5. Buka beberapa PDF dengan **LIHAT** dan bandingkan dengan file aslinya.

Daftar baru dari QIP nanti diimpor dengan cara yang sama: impor **mengganti seluruh mapping** (PO yang tidak ada di file kehilangan SHAS-nya), dokumen dan PDF yang tidak dipakai tetap tersimpan sampai dihapus.

## Daftar periksa di tablet

- [ ] Semua check readiness lulus; tablet memakai versi aplikasi yang baru (Pengaturan).
- [ ] Tambah PO yang punya SHAS (mis. satu PO dari `Mapping_PO_SHAS.csv`): **LIHAT SHAS** aktif; viewer menampilkan PO, Service Identifier, nama file, "Halaman 1 dari N"; SEBELUMNYA / BERIKUTNYA dan PERKECIL / PERBESAR bekerja; tutup kembali ke Home tanpa perubahan pada hasil inspeksi.
- [ ] PO dengan "TIDAK ADA DI SHAS" (mis. `0903650077`) atau PO tanpa mapping: tombol abu-abu dengan "SHAS belum tersedia untuk PO ini."
- [ ] Matikan Wi-Fi, tutup dan buka lagi aplikasi: SHAS PO yang sudah ada di PO LIST tetap terbuka offline.
- [ ] PSI lv.1 dan PSI lv.2 sama-sama melihat tombolnya.
- [ ] Ganti satu PDF di admin (**GANTI PDF**); setelah tablet online dan aplikasi dibuka ulang (atau paling lama 30 menit), viewer menampilkan versi baru.
- [ ] **PDF asli dengan gambar hasil scan:** buka beberapa SHAS yang berisi gambar. Viewer tidak menggambar gambar JBIG2 atau JPEG 2000 (dekoder WebAssembly dimatikan agar CSP tetap ketat). Bila ada PDF yang gambarnya hilang, catat file-nya dan laporkan; jangan mengubah CSP di server.
- [ ] Admin: audit log berisi `shas.import` dan `shas.upload` atas nama admin yang mengisi.

Phase 13 (1 defect per inspeksi, ADR-029):

- [ ] PSI lv.2: REWORK → pilih defect → toast "Inspeksi selesai. 1 defect tercatat", layar kembali ke "Mulai inspeksi", Qty Inspection di Home bertambah 1. Hint selama inspeksi aktif: "Pilih 1 defect; inspeksi selesai otomatis."
- [ ] PSI lv.2: tepat setelah tap defect, UNDO → "Defect terakhir dibatalkan", REWORK aktif lagi tanpa defect; pilih defect lain → selesai lagi. UNDO kedua (sebelum tap defect) membatalkan inspeksi.
- [ ] PSI lv.2: defect dengan area soiling (mis. 340.01) → pilih TOE CAP → inspeksi selesai.
- [ ] PSI lv.2: di ALL DEFECT, ubah QTY DEFECT dari 1 ke 2 → INSPECTION REWORK QTY (atau Qty B-Grade) dan Qty Inspection ikut +1.
- [ ] PSI lv.1: REWORK → dua defect → END INSPECTION → "Inspeksi selesai. 2 defect tercatat" (tidak berubah).
- [ ] Satu PO PSI lv.2 berhasil dikirim (dengan foto); detail submission di admin menunjukkan satu temuan per pasang REWORK / B-GRADE.

## Bila pemeriksaan gagal

SHAS tidak memengaruhi inspeksi, SUBMIT PO, export atau laporan: bila viewer bermasalah, inspeksi tetap berjalan. Phase 13 tidak mengubah API maupun database: submission dari tablet versi lama dan baru sama-sama diterima. Pilihan utama adalah perbaikan maju. Mapping yang salah diperbaiki dengan impor file yang benar; PDF yang salah diganti dengan GANTI PDF. Setelah migrasi 0013 (dan 0011 / 0012) jangan memakai `upgrade.sh --rollback` begitu saja: symlink rollback tidak mengembalikan schema. Restore hanya dengan backup database, foto dan konfigurasi yang cocok menurut `phase5-recovery-runbook.md`. Jangan menghapus antrean tablet atau mengedit submission.

## Bukti regresi lokal

Phase 13, commit `cefd54c`, 1–2 Desember 2026: `pnpm test` (deploy 29 + 1 dilewati, shared 254, admin 68, API 1.056 + 40 dilewati, web 464; `sweep-photos.db.spec.ts` sekali gagal di run penuh karena file `.tmp` Windows dan lulus 3 dari 3 saat dijalankan sendiri, Phase 13 tidak mengubah kode API); `pnpm typecheck`, `pnpm lint`, `pnpm format:check` bersih; `pnpm e2e`: tablet 96 lulus, 1 gagal (AC-10.6, sama seperti di bawah), admin 42 lulus.

Phase 12, commit `7623e37` (T12.5) dan perubahan T12.6, 1 Desember 2026: `pnpm test` lulus (deploy 29 + 1 dilewati, shared 246, admin 68, API 1.056 + 40 dilewati, web 462); `pnpm typecheck`, `pnpm lint` dan `pnpm format:check` bersih. `pnpm e2e`: tablet 95 lulus, 1 gagal; admin 42 lulus. Yang gagal adalah `photos.spec.ts` "PSI lv.1 has no photo control and no camera (AC-10.6)": tes itu mengharapkan ALL DEFECT tanpa tombol, tetapi sejak commit `27e3456` (ubah jumlah di ALL DEFECT) ada tombol ubah di sana. Kegagalan ini sudah ada sebelum Phase 12 (diperiksa tanpa perubahan T12.4) dan bukan bagian dari SHAS; **putuskan bersama pemilik fitur itu sebelum rilis** apakah tes atau fiturnya yang disesuaikan. Tes yang dilewati bersifat kondisional (S3, `pg_dump`, data master asli, PowerShell) dan tidak menggantikan pemeriksaan runtime di server Linux / Node 26.

Referensi: `08-implementation-plan.md` Phase 12 dan 13; ADR-028, ADR-029; `deploy-centos-nginx.md`; `phase11-release-preparation.md`; `phase5-recovery-runbook.md`.
