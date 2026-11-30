# Phase 10 + 11: persiapan rilis katalog CTQ / FTW dan area soiling

Status: **terpasang di produksi 30 November 2026** (rilis `2026.11.30-77ba58c`). Dry run menunjukkan katalog CTQ / FTW sudah tersimpan dan katalog lama sudah diarsipkan sebelumnya (semua tabel katalog tidak berubah, tidak ada yang diarsipkan); impor nyata hanya menambah 18 area soiling dan 28 baris peta soiling (`master_version` 37 → 38), dry run kedua tanpa perubahan, dan tablet uji lulus daftar periksa. Teks di bawah adalah prosedur yang dipakai. Produksi belum menerima rilis Phase 10 (T10.7, langkah server, masih terbuka), jadi satu rilis ini membawa Phase 10 (ADR-026) dan Phase 11 (ADR-027) sekaligus. Dokumen ini menggantikan bagian server `phase10-release-preparation.md`; daftar periksa Phase 10 di sana tetap berlaku dan diulang di bawah.

## Isi rilis

- Migrasi `0009_ctq_catalogue.sql` (Phase 10): ID lama dan FTW diterima; description, arsip, legacy map dan peran admin.
- Migrasi `0010_soiling_areas.sql` (Phase 11): tabel `soiling_areas` dan `soiling_area_map`, kolom `soiling_area_id` / `soiling_area_name` pada temuan, kunci unik temuan dengan area soiling, view laporan dengan kolom soiling. Hanya DDL: tidak ada baris submission yang diubah.
- API: `/master-data` membawa `soilingAreas` dan `soilingMap`; temuan boleh membawa `soilingAreaId` (dicek terhadap sub-area dan CTQ, opsional sehingga tablet lama tetap bisa mengirim); endpoint admin `soiling-areas` dan `soiling-map`.
- Admin: tab **Area Soiling** di Defect & area map (Super Admin: tambah, ubah, hapus, arsip, pulihkan), kolom "Area soiling" di detail submission, form koreksi membawa area soiling.
- Tablet: grid area dan Trefoil, modal UPPER, CTQ / FTW (Phase 10); modal pilih area soiling (S6b) untuk 13 defect contamination / over cement, riwayat "… · TOE CAP", ALL DEFECT dan EXPORT PDF / EXCEL satu baris per defect dan area soiling, foto tetap satu per defect (Phase 11).
- `reference/mapping/defect-mapping-ctq.xlsx` dengan tiga sheet (`Defects`, `Legacy Map`, `Soiling Areas`), `defect-mapping-template.xlsx`, `legacy-defect-map.csv`, `soiling-areas.csv`.

Kode paket ditunjukkan oleh `VERSION` (`tanggal-WIB-commit`). Target `pnpm release` adalah Linux x64 glibc (tar.gz, Nginx, systemd, argon2 Linux).

## Pemeriksaan sebelum unggah

1. Cocokkan arsip dengan berkas `.sha256` yang menyertainya.
2. Paket berasal dari commit bersih (nama tanpa `-dirty`), membawa web, admin, API, dependensi produksi, migrasi sampai 0010, workbook katalog dengan sheet `Soiling Areas`, dan runbook ini.
3. Paket tidak membawa `.env`, kunci, folder `secrets` atau biner argon2 Windows. Skrip `deploy/linux` memakai LF.
4. Pilih pergantian shift dan operator. Minta PSI mengirim antrean terlebih dahulu (status kirim di Home kosong), tanpa menghapus data situs, mengosongkan IndexedDB atau memasang ulang aplikasi.
5. Pastikan backup malam terakhir ada dan berhasil (`m100.sh backup` bila ragu). `upgrade.sh` membuat backup `pre-upgrade` lagi.

## Upgrade aplikasi

Unggah arsip dan `.sha256` lewat FileZilla (SFTP) ke `~/upload/`, lalu di server:

```bash
cd ~/upload
sha256sum -c m100-<versi>.tar.gz.sha256
sudo bash /opt/m100/current/deploy/linux/upgrade.sh ~/upload/m100-<versi>.tar.gz
sudo bash /opt/m100/current/deploy/linux/m100.sh status
sudo bash /opt/m100/current/deploy/linux/m100.sh health
```

`upgrade.sh` membuat backup `pre-upgrade`, menerapkan migrasi 0009 dan 0010, memindah `current`, restart, lalu menunggu `/v1/health`. Bandingkan `/etc/nginx/conf.d/m100.conf.new` bila ada; terapkan hanya setelah `nginx -t`.

Tunjuk Super Admin (akun yang sudah ada, password tidak berubah):

```bash
sudo bash /opt/m100/current/deploy/linux/m100.sh admin-create --username <akun-yang-ditunjuk> --set-role super_admin
```

## Pergantian katalog pada pergantian shift

Dry run dahulu dengan file dari versi baru:

```bash
sudo bash /opt/m100/current/deploy/linux/m100.sh import-master --mapping /opt/m100/current/reference/mapping/defect-mapping-ctq.xlsx --archive-missing --dry-run
```

Laporan harus tanpa error dan menunjukkan: 10 area, 15 sub-area (6 UPPER dan 9 implisit), 34 CTQ, 109 defect, 109 baris map, 98 legacy map, **18 area soiling dan 28 baris peta soiling**. Daftar arsip pada pergantian pertama: A01–A12, sub-area lama, F01–F17, D001–D098 dan 437 baris map lama; tidak ada area soiling yang diarsipkan. Bila master sudah diedit operator, tinjau setiap perbedaan dulu.

Setelah laporan sesuai, impor nyata:

```bash
sudo bash /opt/m100/current/deploy/linux/m100.sh import-master --mapping /opt/m100/current/reference/mapping/defect-mapping-ctq.xlsx --archive-missing
```

Jalankan dry run yang sama sekali lagi: tidak boleh ada perubahan atau arsip baru. Tidak ada submission yang diubah dan tidak ada data yang dihapus. Di tablet buka Pengaturan dan refresh master data, lalu periksa:

Phase 10 (katalog CTQ / FTW):

- [ ] Semua check readiness lulus; perangkat memakai versi aplikasi dan master yang baru.
- [ ] Tablet menampilkan 10 area; UPPER membuka 6 sub-area; 320 / 320.01 mencatat REWORK dan 100 / 100.02 mencatat B-GRADE; riwayat menampilkan CTQ 51.6 dan 52.2.
- [ ] UNDO, BACK dan reload sesuai aksi; baris FTW 1400 mencatat defect tanpa kategori.
- [ ] Submission lama terbuka di admin dengan nama dan foto lama.
- [ ] Admin biasa tidak melihat tombol hapus / ubah peran; Super Admin dan audit bekerja.

Phase 11 (area soiling):

- [ ] UPPER › UPPER APPEARANCE › 340.01 membuka "Pilih area soiling" dengan 9 area (TOE CAP … LACE); 340.03 (over cement) hanya 6 area, tanpa COLLAR OUT, QUARTER OUT dan LACE.
- [ ] Pilih TOE CAP, tap lagi, pilih VAMP: dua baris riwayat "UPPER › UPPER APPEARANCE · TOE CAP" dan "… · VAMP", hitungan defect 2. BATAL tidak mencatat apa pun.
- [ ] 350.06 hanya menawarkan LACE; 500.05 dan 1300.02 langsung tercatat tanpa modal.
- [ ] ALL DEFECT menampilkan "… CONTAMINATION — TOE CAP" dan "— VAMP"; PSI lv.2 cukup satu foto untuk defect itu.
- [ ] Satu PO baru berhasil dikirim (PSI lv.2 dengan foto); di admin, detail submission menampilkan kolom "Area soiling" TOE CAP dan VAMP. Catat nomor submission.
- [ ] EXPORT PDF dan EXCEL menampilkan "340.01 … — TOE CAP" dan "— VAMP" dengan satu foto.
- [ ] Admin: tab Area Soiling menampilkan 18 area soiling dan 28 baris peta; admin biasa hanya melihat.

## Bila pemeriksaan gagal

Hentikan pergantian katalog bila dry run gagal. Setelah migrasi 0009 / 0010 atau setelah data FTW / soiling dipakai, jangan memakai `upgrade.sh --rollback` begitu saja: symlink rollback tidak mengembalikan schema, katalog, sesi tablet atau submission. Pilihan utama adalah perbaikan maju; API tetap menerima temuan tanpa area soiling. Restore hanya dengan backup database, foto dan konfigurasi yang cocok menurut `phase5-recovery-runbook.md`. Jangan menghapus antrean tablet atau mengedit submission.

## Bukti regresi lokal

Commit `bed555f` (T11.5), 30 November 2026: `pnpm test` lulus (deploy 28 + 1 dilewati, shared 243, admin 60, API 975 + 40 dilewati, web 436); `pnpm e2e` lulus (tablet 89, admin 40); `pnpm typecheck`, `pnpm lint` dan `pnpm format:check` bersih. Tes yang dilewati bersifat kondisional (S3, `pg_dump`, data master asli, PowerShell) dan tidak menggantikan pemeriksaan runtime di server Linux / Node 26.

Referensi: `08-implementation-plan.md` T10.7 dan T11.6; ADR-025, ADR-026, ADR-027; `deploy-centos-nginx.md`; `phase10-release-preparation.md`; `phase5-recovery-runbook.md`.
