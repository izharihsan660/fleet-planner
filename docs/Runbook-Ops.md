# Runbook Operasional — Fleet Maintenance Planner

| | |
|---|---|
| Versi dokumen | 1.0 — 2026-11-26 |
| Basis | `app/Console/Commands/*`, `routes/console.php`, `docker-compose.yml` |
| Dokumen terkait | [TRD](TRD.md) · [Glosarium](Glosarium-Aturan-Bisnis.md) · [`../DEPLOYMENT.md`](../DEPLOYMENT.md) |

Runbook ini untuk **operator/developer** yang menjalankan command perbaikan data dan memantau proses latar. Langkah deploy dari nol ada di `DEPLOYMENT.md`.

---

## 1. Aturan Emas

1. **Backup DB dulu** sebelum command apa pun yang mengubah data atau sebelum `migrate` di production.
2. **Selalu dry-run dulu**, simpan output-nya, review, baru jalankan mode execute.
3. **Satu command per waktu.** Jangan paralel dengan import atau aktivitas Spv HO yang berat.
4. **Verifikasi setelahnya** dengan menjalankan ulang dry-run (harus 0 perubahan) dan mengecek halaman terkait.
5. Di production semua command dijalankan di dalam container app:

```bash
docker compose exec fleet-planner-app php artisan <command>
```

### Backup MySQL (contoh)

Variabel `$MYSQL_ROOT_PASSWORD` dibaca dari env di dalam container. Sesuaikan bila berbeda.

```bash
docker compose exec fleet-planner-mysql sh -c 'mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" fleet_planner' > backup_$(date +%F_%H%M).sql
```

## 2. Proses Latar

| Proses | Container (production) | Jadwal | Cek kesehatan |
|---|---|---|---|
| Scheduler | `fleet-planner-scheduler` (`schedule:work`) | — | `docker compose logs -f fleet-planner-scheduler` |
| Queue worker | `fleet-planner-worker` (`queue:work --tries=3 --timeout=120`) | — | `php artisan queue:failed` |
| High Usage jendela 2 | scheduler | harian | Notifikasi "Pemakaian Tinggi" muncul |
| `maintenance:check-overdue` | scheduler | harian | Output "N work order item overdue diproses" |
| `notifications:send-km-input-summary` | scheduler | harian (`withoutOverlapping`) | Notifikasi ringkasan KM |

Cek daftar jadwal:

```bash
php artisan schedule:list
```

Ulangi job import yang gagal:

```bash
php artisan queue:retry all
```

Setelah ubah `.env` atau kode di production, cache perlu di-refresh dan worker di-restart supaya memakai kode baru:

```bash
php artisan optimize:clear && php artisan config:cache && php artisan route:cache && php artisan queue:restart
```

## 3. Katalog Command

**Mode** = perilaku bila command dijalankan **tanpa flag**. Konvensi flag belum seragam, jadi periksa kolom ini sebelum menjalankan.

### 3.1 Setup & Import Data

| Command | Fungsi | Mode default | Mode tulis | Catatan |
|---|---|---|---|---|
| `production:seed-master-data` | Seed wilayah, site, 20 item, threshold (tanpa data demo) | **Langsung menulis** | — | ⚠️ `updateOrCreate` **menimpa** `interval_km`/`interval_days` item dan **nilai threshold** ke default seeder. Perubahan yang dibuat Spv HO lewat UI akan hilang. Jangan jalankan ulang di production yang sudah berjalan, kecuali memang ingin reset |
| `units:sync-from-register` | Sync site dan unit dari CSV Register Kendaraan | Dry-run | `--execute` | `--path=` default `data-migration/UNITS_dari_Register_Kendaraan.csv` |
| `maintenance:backfill-unit-plannings` | Buat baris `unit_plannings` yang belum ada untuk unit lama | **Langsung menulis** | — | Aman diulang. Hanya menambah baris yang hilang |
| `planning:import-baseline {file}` | Import baseline dari CSV ke `unit_plannings` | Preview | `--execute` | |
| `planning:import-baseline-sheet {file}` | Import baseline dari XLSX (sheet default "Siap Import") | **Error bila tanpa flag** | `--execute` (satu transaksi) | Wajib pilih tepat satu: `--dry-run` / `--execute`. `--force-overwrite` menimpa baseline yang lebih baru di aplikasi, jadi hati-hati |
| `maintenance:backfill-initial-tasks` | Buat WO awal untuk planning yang sudah due | Dry-run | `--execute` | `--quiet-notifications` untuk satu ringkasan per penerima (disarankan saat backfill besar) |

### 3.2 Audit (read-only)

| Command | Fungsi | Catatan |
|---|---|---|
| `wo:audit-duplicate-items` | Laporan item duplikat per WO + item | `--execute` pun tidak mengubah data |
| `work-orders:audit-statuses` | Cari WO yang statusnya tidak cocok dengan item | `--fix` **mengubah** status WO |

### 3.3 Perbaikan Data

| Command | Masalah yang diperbaiki | Mode default | Mode tulis |
|---|---|---|---|
| `maintenance:check-overdue` | Tandai `on_hold` → `overdue`, kembalikan overdue basi | **Langsung menulis** (ini job harian) | — (`--dry-run` untuk preview) |
| `fleet:recalculate-wo-status` | Status WO tidak sesuai komposisi item | Dry-run | `--execute` |
| `fleet:fix-misclassified-overdue` | Item `overdue` padahal baseline item belum diisi | Dry-run | `--execute` |
| `fleet:restore-scheduled-on-hold` | Item yang sudah disetujui dan dijadwalkan tapi terdampar di `on_hold`/`overdue` | Dry-run | `--execute` |
| `fleet:sync-work-order-sites` | WO aktif masih di site lama setelah unit pindah | Dry-run | `--execute` |
| `maintenance:repair-missing-odometer-baselines` | Due KM dibuat sebelum unit punya bacaan odometer → `next_due_km = NULL` | Dry-run | `--execute` |
| `units:reset-inconsistent-odometer-readings` | Unit ditandai punya odometer tapi tanpa log inspeksi → reset ke 0 / false | Dry-run | `--execute` |
| `planning:clean-placeholder-km` | Placeholder `last_done_km = 1` dan task yang terpicu due KM palsu | Dry-run | `--execute` (satu transaksi) |

### 3.4 Cleanup (menghapus data — paling berisiko)

| Command | Yang dihapus | Mode default | Mode tulis |
|---|---|---|---|
| `wo:cleanup-duplicate-items` | Baris `rejected`/`cancelled` yang sudah punya baris aktif pengganti | Preview | `--execute` (**hard delete**) |
| `wo:cleanup-null-baseline-items` | Item `on_hold` dari planning tanpa baseline, plus WO induk yang jadi kosong | Dry-run | `--execute` (**hard delete**) |

> `wo:cleanup-null-baseline-items` hanya menyasar item yang planning-nya baseline kosong **dan** `next_due_date` NULL, sehingga item jalur tanggal (KM `NULL` tapi tanggal ada) tidak ikut terhapus. Tetap review dry-run sebelum `--execute`.

## 4. Prosedur Umum

### 4.1 Deploy perubahan baseline KM `NULL` (perubahan yang sedang berjalan)

1. Backup DB (§1). Migration `make_unit_plannings_last_done_km_nullable` **tidak bisa di-rollback**.
2. `php artisan migrate --force`
3. `php artisan planning:clean-placeholder-km` → simpan output. Review tabel "Perlu review manual".
4. `php artisan planning:clean-placeholder-km --execute`
5. `php artisan fleet:recalculate-wo-status`, lalu `--execute` bila ada mismatch.
6. `php artisan maintenance:check-overdue --dry-run` untuk memastikan jumlahnya wajar.
7. Cek Laporan → tab Baseline Kosong dan papan PK.

### 4.2 Unit tampil di site yang salah

`fleet:sync-work-order-sites` (dry-run → `--execute`). Penyebab dan latarnya ada di [TRD §7.4](TRD.md#74-dua-sumber-site).

### 4.3 Item muncul ganda di Kanban / Daftar Kerja

1. `wo:audit-duplicate-items`
2. Bila duplikatnya adalah baris rejected/cancelled lama: `wo:cleanup-duplicate-items` → `--execute`.
3. Bila ada **dua item aktif**: ini bug jalur pembuatan yang melewati `WorkOrderItemGuard`. Laporkan ke developer, jangan hapus manual.

### 4.4 Mekanik bilang tugasnya hilang dari Tugas Saya

1. `fleet:restore-scheduled-on-hold` (dry-run).
2. Cek apakah unit baru pindah site. Pindah site memang melepas mekanik dan tanggal, jadi Planner harus assign ulang.

### 4.5 Import XLSX baseline baru

```bash
php artisan planning:import-baseline-sheet data-migration/<file>.xlsx --dry-run
```

Setelah hasil dry-run di-review, jalankan ulang dengan `--execute` (tanpa `--force-overwrite` kecuali disetujui Spv HO).

## 5. Data Sumber Migrasi

Folder `data-migration/` berisi CSV/XLSX sumber (unit, planning, site, interval) serta `IMPORT_ISSUES.md`, `SEEDER_SCENARIOS.md`, dan `UAT_REPORT.md`. Perlakukan file ini sebagai arsip input: jangan diedit untuk "memperbaiki" data production, buat file baru dengan nama bertanggal.
