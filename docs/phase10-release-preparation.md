# Phase 10: persiapan rilis katalog CTQ / FTW

Status: paket untuk ditinjau dan dipasang operator. Dokumen ini tidak menyatakan bahwa produksi sudah di-upgrade atau katalog produksi sudah dialihkan. Persiapan dilakukan pada 28 November 2026; bukti paket, versi, SHA-256 dan pemeriksaan isi disimpan di folder `release/` bersama arsip.

## Isi rilis

- Migrasi `0009_ctq_catalogue.sql`, setelah migrasi 0001-0008, menerima ID lama dan FTW; menambah description, arsip, legacy map dan peran admin.
- API dan admin UI: Super Admin, editor katalog, usage, hapus/arsip/pulihkan, pengaturan peran, template impor.
- Tablet: grid area dan Trefoil, modal UPPER, CTQ/FTW, description, kategori, hitungan, riwayat dan ekspor PDF/Excel. SVG diprecache agar tetap tersedia offline.
- `reference/mapping/defect-mapping-ctq.xlsx`, `defect-mapping-template.xlsx`, `legacy-defect-map.csv` dan sumber katalog ikut dalam rilis.
- View laporan mempertahankan snapshot lama dan menambah kolom `catalog_*` untuk menghubungkan D### ke FTW. Temuan FTW memakai identitasnya sendiri. Kategori kosong tetap dihitung; urutan tie kategori: CRITICAL, MAJOR, MINOR, kosong.

Kode paket ditunjukkan oleh `VERSION` (`tanggal-WIB-commit`). Target bawaan `pnpm release` adalah Linux x64 glibc: tar.gz, Nginx, systemd dan argon2 Linux. Laptop pengemas memakai Windows/Node 22; eksekusi native paket pada Linux/Node 26 diperiksa operator setelah pemasangan sesuai ADR-025 dan `deploy-centos-nginx.md`.

## Pemeriksaan sebelum unggah

1. Cocokkan arsip dan berkas `.sha256` yang menyertainya. Simpan keluaran verifikasi paket bersama catatan perubahan.
2. Pastikan paket berasal dari commit bersih, membawa web, admin, API, dependensi produksi, migrasi sampai 0009, workbook katalog dan template, serta runbook ini.
3. Paket tidak membawa `.env`, kunci, folder `secrets`, dependensi development API atau biner argon2 Windows. Skrip Linux harus tetap memakai LF.
4. Pilih pergantian shift dan operator. Minta PSI mengirim antrean terlebih dahulu, tanpa menghapus data situs, mengosongkan IndexedDB atau memasang ulang aplikasi. Pertahankan origin HTTPS yang sama.
5. Periksa instalasi dan versi database yang benar di server. Ambil backup terkoordinasi database, foto dan konfigurasi memakai alat PostgreSQL dengan major yang sesuai; verifikasi restore pada database terpisah menurut recovery runbook. Catat lokasinya sebelum upgrade.

## Upgrade aplikasi oleh operator

Langkah berikut hanya prosedur; tidak dijalankan dari laptop persiapan rilis.

Unggah arsip dan checksum melalui SFTP ke direktori upload operator. Jalankan pemeriksaan checksum dari direktori tersebut:

```bash
sha256sum -c m100-<versi>.tar.gz.sha256
sudo bash /opt/m100/current/deploy/linux/upgrade.sh /home/<operator>/upload/m100-<versi>.tar.gz
sudo bash /opt/m100/current/deploy/linux/m100.sh status
sudo bash /opt/m100/current/deploy/linux/m100.sh health
```

`upgrade.sh` mengambil backup lagi, menjalankan migrasi dan mengganti `current`. Kesehatan `/v1/health` hanya membuktikan proses hidup: periksa juga semua check pada `/v1/system/status` dari tablet terdaftar sebelum memakai SUBMIT PO. Bandingkan file Nginx `.new` dengan konfigurasi terpasang; jika perlu diterapkan, jalankan `nginx -t` sebelum reload. Jangan mengubah konfigurasi aplikasi lain.

Pastikan ada Super Admin yang ditunjuk. Perintah berikut mengangkat akun yang sudah ada tanpa mengubah password:

```bash
sudo bash /opt/m100/current/deploy/linux/m100.sh admin-create --username <akun-yang-ditunjuk> --set-role super_admin
```

Untuk akun baru gunakan `admin-create --username <akun-baru> --role super_admin`; password dimasukkan pada prompt tersembunyi. Periksa login admin, pengenalan peran dan akses foto pada runtime Linux yang terpasang.

## Pergantian katalog pada pergantian shift

Dari instalasi `/opt/m100`, dry run dahulu menggunakan file yang ikut dalam versi baru:

```bash
sudo bash /opt/m100/current/deploy/linux/m100.sh import-master --mapping /opt/m100/current/reference/mapping/defect-mapping-ctq.xlsx --archive-missing --dry-run
```

Periksa tidak ada error, serta jumlah katalog: 10 area, 15 sub-area (6 UPPER dan 9 implisit), 34 CTQ, 109 defect, 109 map dan 98 legacy map. Pada pergantian pertama, daftar arsip harus sesuai katalog lama: A01-A12, sub-area lama, F01-F17, D001-D098 dan 437 map lama. Bila master sudah diedit operator, tinjau setiap perbedaan; jangan menerapkan file sebelum konflik atau arsip yang tidak diinginkan diselesaikan.

Setelah laporan sesuai, jalankan impor nyata:

```bash
sudo bash /opt/m100/current/deploy/linux/m100.sh import-master --mapping /opt/m100/current/reference/mapping/defect-mapping-ctq.xlsx --archive-missing
```

Tidak ada submission yang diubah dan tidak ada katalog lama yang dihapus. Jalankan dry run yang sama sekali lagi: tidak boleh ada perubahan baru atau arsip tambahan. Catat versi master dan audit impor. Gunakan refresh master data pada Pengaturan tablet, lalu periksa:

- [ ] Semua check readiness lulus dan perangkat memakai versi aplikasi/master yang diharapkan.
- [ ] Tablet menampilkan 10 area; UPPER membuka 6 sub-area; 320 / 320.01 mencatat REWORK dan 100 / 100.02 mencatat B-GRADE. Riwayat menampilkan CTQ 51.6 dan 52.2.
- [ ] UNDO, BACK dan reload mempertahankan hasil sesuai aksi. Ketuk baris FTW 1400 untuk mencatat defect tanpa kategori.
- [ ] Satu PO baru berhasil dikirim beserta foto yang diwajibkan; simpan nomor submission dan bukti foto.
- [ ] Submission lama terbuka di admin beserta nama dan foto lama; view laporan menampilkan kolom FTW hasil legacy map.
- [ ] Admin biasa tidak melihat tombol hapus/ubah peran; akun Super Admin dan audit bekerja.
- [ ] Ekspor PDF/Excel menampilkan FTW, description dan CTQ; data lama tetap bisa diekspor.

## Bila pemeriksaan gagal

Hentikan pergantian katalog bila dry run gagal. Setelah migrasi 0009 atau setelah data FTW sudah dipakai, jangan memakai `--rollback` aplikasi secara membabi buta: symlink rollback tidak mengembalikan schema, katalog, sesi tablet atau submission. Pilihan utama adalah perbaikan maju dengan API yang tetap menerima kedua format. Restore hanya memakai backup database, foto dan konfigurasi yang cocok serta prosedur recovery yang ditinjau operator. Simpan paket lama, log, audit dan hasil dry run; jangan menghapus antrean tablet atau mengedit submission.

## Perbaikan yang ditemukan saat regresi

Pengiriman ALL menerima seluruh 109 defect dengan foto, dan koreksi admin menerima kode area numerik FTW serta 109 foto yang dipertahankan. Batas foto mengikuti maksimum 2000 temuan, dengan parser 2002 part; ukuran gabungan tetap 100 MB dan setiap foto maksimum 1 MB. OpenAPI 2.6.1 mencatat batas tersebut. Tes database memastikan koreksi tidak mengubah temuan asli.

Fixture koreksi menunggu readiness sebelum mengirim data; worker browser dan Vitest tablet dibatasi untuk menjaga penggunaan memori. Tes layout mengikuti grid area T10.6 pada tiga ukuran layar.

## Bukti regresi lokal

Hasil lokal: 1.686 tes lulus, 41 tes kondisional dilewati; 88 skenario browser tablet dan 38 admin lulus. Typecheck dan lint lulus. Tes opsional yang dilewati tidak menggantikan pemeriksaan runtime server. Log perintah dan kode keluar disimpan terpisah dari paket di `release/phase10-evidence/`.

Perintah penutup tahap ini adalah `pnpm test`, `pnpm e2e`, `pnpm typecheck`, `pnpm lint` dan `pnpm release`. Tes database membuat database `m100_test_*` sendiri. Pemeriksaan server, pemasangan, pengalihan katalog produksi, validasi Linux/Node 26, dan penerimaan operator tetap terpisah dari hasil lokal ini.

Referensi: `08-implementation-plan.md` T10.7; ADR-025/026; `deploy-centos-nginx.md`; `phase5-recovery-runbook.md`.
