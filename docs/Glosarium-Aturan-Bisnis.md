# Glosarium & Aturan Bisnis

| | |
|---|---|
| Versi dokumen | 1.0 — 2026-11-26 |
| Basis | `main` commit `8e0256c` + perubahan baseline KM `NULL` yang belum di-commit |
| Dokumen terkait | [PRD](PRD.md) · [TRD](TRD.md) · [UI/UX Reference](UI-UX-Reference.md) |

Dokumen ini adalah **sumber rujukan rumus dan status**. Kalau isinya berbeda dengan kode, kode yang benar dan dokumen ini wajib diperbarui. Setiap aturan mencantumkan lokasi kodenya.

---

## 1. Glosarium

| Istilah (UI) | Istilah teknis | Arti |
|---|---|---|
| Unit | `units` | Satu kendaraan, diidentifikasi plat aktif |
| Item Perawatan | `planning_items` | 20 item standar (PM Check, Service A/B, Ban Depan, dst.) |
| Planning unit / baris planning | `unit_plannings` | Pasangan unit × item, berisi riwayat terakhir dan due berikutnya |
| Baseline | `last_done_km` + `last_done_date` | Kapan dan di KM berapa item terakhir diganti. Titik awal perhitungan due |
| Data awal belum diisi / Baseline kosong | `scopeMissingBaseline` | `last_done_km` NULL atau 0 |
| Due | `next_due_km` / `next_due_date` | Batas KM/tanggal penggantian berikutnya |
| Tidak Berlaku | `is_excluded` | Item tidak relevan untuk unit ini, sehingga diabaikan oleh trigger, proyeksi, dan laporan |
| Pengecualian Interval | `planning_item_overrides` | Interval khusus per kategori kendaraan |
| Input KM / Inspeksi | `inspection_logs` | Bacaan odometer harian |
| Perintah Kerja (PK) / WO | `work_orders` | Satu kunjungan satu unit, berisi beberapa item |
| Task / Item PK | `work_order_items` | Satu item perawatan dalam WO, punya status sendiri |
| Akan Datang | preview `upcoming` | Due masuk jendela `upcoming_*`, belum jadi task |
| Ancang-ancang | preview `preparation` | Due masuk jendela `ancang_ancang_*`, belum jadi task |
| Menunggu | kolom `open` | Task perlu aksi (On Hold, Terlambat, menunggu approval, dll.) |
| Sedang Dikerjakan | `in_progress` | Disetujui, sudah punya mekanik dan tanggal rencana |
| Daftar Kerja | `work-list` | Daftar per item untuk aksi massal Planner |
| Antrian Persetujuan | `approval-queue` | Antrean pengajuan untuk Spv HO |
| Tugas Saya | `mechanic.tasks` | Daftar kerja mekanik |
| Replace | `action = replace` | Pengajuan penggantian |
| Postpone / Tunda | `action = postpone` | Pengajuan penundaan dengan due baru |
| Buat Task Sekarang | `pending_create` | Pengajuan membuat task lebih awal dari kolom Akan Datang/Ancang-ancang |
| Temuan Manual | WO `trigger_type = manual` | Task Replace yang dibuat Planner dari temuan lapangan |
| Kebutuhan Manual | `manual_projections` | Kebutuhan penggantian dini (Aus, Rusak, Temuan Mekanik, Keluhan Driver, Lainnya) |
| Blocked / Terhambat | `blocked` | Unit tidak bisa dipegang. Due tetap berjalan |
| Breakdown / Rusak-Mogok | `units.status = breakdown` | Unit rusak, due tanggal dibekukan |
| Pemakaian Tinggi / High Usage | `high_usage_flags` | Rata-rata KM/hari membuat due KM jauh lebih cepat dari due tanggal |
| Warranty | `is_warranty` | Unit dengan bacaan odometer dan KM < 50.000. Part dari dealer |
| Koreksi Tanggal Selesai | backdate | Tanggal selesai mundur melewati batas, khusus Superadmin |
| Wilayah / Region | `regions` | Kalimantan, Sulawesi. Scope Planner Area |
| Lokasi / Site | `sites` | 18 site operasional. Scope Mekanik |

## 2. Rumus Inti

### 2.1 Interval efektif
`PlanningIntervalResolver::resolve` mengambil override per `vehicle_category` (per field) bila ada, dan jatuh ke default `planning_items` bila tidak.

### 2.2 Due berikutnya
```
next_due_km   = last_done_km + interval_km          # hanya bila last_done_km > 0
next_due_date = last_done_date + interval_days
```
- `last_done_km = NULL` (KM tidak diketahui) → `next_due_km = NULL`. Item hanya jatuh due lewat tanggal.
- Saat **complete**: `last_done_* = completed_*`, due dihitung ulang, `is_estimated = false`, `due_manually_set = false`.
- Saat **Postpone disetujui**: due diganti `new_due_*` dari pengajuan dan `due_manually_set = true`, sehingga perhitungan ulang interval tidak menimpanya.

### 2.3 Kelayakan due (`UnitPlanning::isDueEligible`)
- **Jalur tanggal**: `next_due_date` tidak null.
- **Jalur KM**: `last_done_km > 0` dan `next_due_km` tidak null.
- Item yang tidak punya keduanya tidak pernah di-trigger. Statusnya ditampilkan sebagai "Data awal belum diisi".

### 2.4 Masuk jendela peringatan → task dibuat (`MaintenanceTriggerService::isDueSoon`)
```
current_odo >= next_due_km − warning_km      (jalur KM)
ATAU today >= next_due_date − warning_days   (jalur tanggal)
```
Status awal task: `overdue` bila `current_odo >= next_due_km` atau `today > next_due_date`. Selain itu `on_hold`.

### 2.5 Jendela pratinjau Kanban
`upcoming_* ≥ ancang_ancang_* ≥ warning_*` (urutan ini divalidasi saat threshold disimpan). Default: `warning` = 500 KM / 7 hari, `ancang_ancang` = 2×, `upcoming` = 4×.

### 2.6 Rata-rata KM/hari (`InspectionService`)
```
avg_km_per_day = round((odo_terakhir − odo_pertama) / max(1, hari_antara_inspeksi_pertama_dan_terakhir))
```
Hanya dihitung bila jumlah inspeksi ≥ `min_inspection_data` (default 3). Kalau kurang, UI menampilkan peringatan data belum cukup.

### 2.7 Pemakaian Tinggi (`HighUsageService::shouldFlag`)
```
sisa_hari_normal = next_due_date − today            (harus > 0)
estimasi_hari    = (next_due_km − current_odo) / avg_km_per_day
perubahan_%      = (sisa_hari_normal − estimasi_hari) / sisa_hari_normal × 100
flag bila perubahan_% > high_usage_threshold (default 20)
```
Syarat: baseline lengkap, kedua due terisi, tidak ada task aktif, dan tidak ada flag aktif.
- **Jendela 1**: Planner memilih *Buat task sekarang* (`triggered`) atau *Tunda* (`deferred`).
- **Jendela 2**: setelah 5 hari tanpa aksi, atau 5 hari setelah ditunda, notifikasi dikirim ke Planner dan Spv HO. Planner mengajukan jadwal baru (`available_date`, `new_due_km`, `new_due_date`) untuk approval.

### 2.8 Breakdown (`BlockedBreakdownService`)
- **Tandai**: `units.status = breakdown`. Item `on_hold`/`in_progress`/`overdue` menjadi `breakdown`, dan `freeze_start` dicatat di semua planning.
- **Aktif kembali** (input KM baru): `next_due_date += hari_freeze`, `units.status = active`.
- **Inspeksi breakdown** (per item yang partnya diganti): baseline item di-reset ke KM inspeksi/hari ini, dan item `breakdown` untuk planning itu menjadi `complete` (`action = breakdown`).
- ⚠️ **Perlu verifikasi:** item `breakdown` yang partnya **tidak** diganti tidak terlihat punya jalur keluar dari status `breakdown` di kode yang dibaca.

### 2.9 Proyeksi (`ProjectionService`)
```
periode_hari = bulan × 30          (1/2/3 bulan → 30/60/90 hari)
est_odo_akhir = current_odo + avg_km_per_day × periode_hari
item masuk bila next_due_km <= est_odo_akhir ATAU next_due_date <= today + periode_hari
```
Rata-rata memakai jendela `rolling_window_days` (default 30). Estimasi qty part saat ini **1 per item**.

### 2.10 Mundur tanggal selesai (`CompletionBackdatePolicy`)
| Hari mundur | Siapa / syarat |
|---|---|
| 1 – `backdate_self_service_days` (30) | Form selesai biasa. Muncul peringatan kuning, catatan opsional |
| 31 – `backdate_max_days` (90) | Form selesai biasa. Muncul peringatan oranye, catatan opsional |
| > 90 | Ditolak server. Hanya Superadmin lewat *Koreksi Tanggal Selesai*, catatan ≥ 30 karakter |

Tanggal selesai juga tidak boleh lebih awal dari `last_done_date` sebelumnya. Server hanya menegakkan `backdate_max_days`. `backdate_self_service_days` saat ini hanya membedakan tingkat peringatan di UI (`WorkOrderItemActionForms.tsx`).

Item yang tanggal selesainya mundur ditandai `is_backdated` dan `backdated_days`.

### 2.11 Warranty
`is_warranty = has_odometer_reading && current_odo < 50000`. Nilai 50.000 di-hardcode (tidak bisa diatur). Efeknya: badge/banner Warranty, dan notifikasi koordinasi part ke Spv HO tidak dikirim saat Replace disetujui.

## 3. Threshold Sistem

Disimpan di `system_thresholds` dan bisa diubah lewat menu *Pengaturan Sistem*. Default berasal dari `SystemThresholdSeeder`.

| Key | Default | Dipakai untuk |
|---|---|---|
| `warning_km` / `warning_days` | 500 / 7 | Jendela pembuatan task (§2.4) |
| `ancang_ancang_km` / `ancang_ancang_days` | 1000 / 14 | Kolom Ancang-ancang |
| `upcoming_km` / `upcoming_days` | 2000 / 28 | Kolom Akan Datang |
| `high_usage_threshold` | 20 (%) | §2.7 |
| `min_inspection_data` | 3 | §2.6, §2.7 |
| `rolling_window_days` | 30 | Rata-rata KM untuk proyeksi |
| `km_input_summary_interval_days` | 7 | Interval notifikasi ringkasan input KM |
| `backdate_self_service_days` / `backdate_max_days` | 30 / 90 | §2.10 |

## 4. Status Item PK (`work_order_items.status`)

| Status | Label UI umum | Arti | Memblokir task baru? |
|---|---|---|:-:|
| `on_hold` | Menunggu | Task muncul, belum diaksi / belum ada mekanik+tanggal | ✓ |
| `overdue` | Terlambat | Lewat due tanpa selesai | ✓ |
| `pending_create` | Menunggu Approval | Pengajuan Buat Task Sekarang | ✓ |
| `replace` | Penggantian (menunggu persetujuan) | Replace diajukan | ✓ |
| `postpone` | Penundaan (menunggu persetujuan) | Postpone diajukan | ✓ |
| `in_progress` | Sedang Dikerjakan | Disetujui + mekanik + tanggal rencana | ✓ |
| `blocked` | Terhambat | Unit tidak bisa dipegang | ✓ |
| `breakdown` | Rusak/Mogok | Unit breakdown | ✓ |
| `rejected` | Ditolak | Ditolak Spv HO. Bisa diajukan ulang | ✓ |
| `complete` | Selesai | Dikerjakan, baseline di-reset | – |
| `postponed` | Ditunda | Postpone disetujui, due digeser | – |
| `cancelled` | – | Dibatalkan (kebutuhan manual dibatalkan, cleanup) | – |

### Diagram transisi

```mermaid
stateDiagram-v2
    [*] --> on_hold: trigger (jendela peringatan)
    [*] --> overdue: trigger (sudah lewat due)
    [*] --> pending_create: Buat Task Sekarang
    [*] --> replace: Temuan / Kebutuhan Manual

    on_hold --> overdue: scheduler harian
    overdue --> on_hold: due bergeser (belum terjadwal)
    overdue --> in_progress: due bergeser (sudah terjadwal)
    on_hold --> in_progress: assign mekanik + tanggal

    on_hold --> replace: Submit Replace
    overdue --> replace
    blocked --> replace
    rejected --> replace: ajukan ulang
    on_hold --> postpone: Submit Postpone
    overdue --> postpone
    blocked --> postpone
    rejected --> postpone

    replace --> in_progress: approve (ada mekanik + tanggal)
    replace --> on_hold: approve (belum lengkap)
    pending_create --> in_progress: approve (lengkap)
    pending_create --> on_hold: approve (belum lengkap)
    postpone --> postponed: approve
    replace --> rejected: reject
    postpone --> rejected: reject
    pending_create --> rejected: reject

    on_hold --> blocked: Blocked
    in_progress --> blocked
    overdue --> blocked
    blocked --> on_hold: resolve

    on_hold --> breakdown: unit Breakdown
    in_progress --> breakdown
    overdue --> breakdown
    breakdown --> complete: inspeksi breakdown (part diganti)

    in_progress --> complete: selesaikan
    overdue --> complete: selesaikan
    complete --> [*]
    postponed --> [*]
```

**Aturan penting:**
- Approval hanya memproses item yang **diajukan** (`replace`, `postpone`, `pending_create`). WO hasil trigger yang masih `on_hold` tidak bisa di-approve borongan.
- Item yang disetujui masuk `in_progress` **hanya bila** WO punya `assigned_mechanic_id` dan item punya `scheduled_date`. Kalau belum, item kembali ke `on_hold`.
- Unit yang sedang Breakdown tidak bisa diproses Replace/Postpone sampai unit aktif lagi dan inspeksi breakdown diisi.
- Item dengan baseline kosong tidak bisa Postpone/Blocked/approve normal, kecuali jalur *Replace baseline* (Selesaikan + Set Baseline).
- Pindah site: item aktif kehilangan mekanik dan tanggal, lalu `in_progress` menjadi `on_hold`.

## 5. Status Work Order

`WorkOrderProgressService::statusFor` (tidak berubah bila WO sudah `complete`/`cancelled`):

| Kondisi item (yang applicable) | Status WO |
|---|---|
| Tidak ada item, atau semua `cancelled` | `cancelled` |
| Semua item `complete`/`postponed`/`cancelled` | `complete` |
| Ada item `in_progress` | `in_progress` |
| Semua item aktif `rejected` dengan `action = create_task` | `cancelled` |
| Selain itu | `open` |

## 6. Aturan Data & Integritas

1. **Satu input KM per unit per hari** (unique DB). KM baru harus > `current_odo`.
2. **Satu task aktif per unit-item** (`WorkOrderItemGuard`, lihat [TRD §7.1](TRD.md#71-anti-duplikat-task)).
3. **Satu WO terbuka per unit** menampung item baru (`WorkOrderMerger`). Pengecualian: item pengganti untuk item yang dibatalkan dibuatkan WO baru.
4. **Due KM mustahil diperbaiki otomatis**: kalau `next_due_km ≤ last_done_km`, nilainya dihitung ulang dari interval saat input KM.
5. **Batal input KM hari ini**: odometer dikembalikan ke `previous_odo`. Task `on_hold` (trigger normal) yang tidak lagi masuk jendela peringatan dihapus.
6. **Pergantian plat** menutup riwayat plat lama (`active_until`) dan membuka yang baru (`UnitObserver`).
