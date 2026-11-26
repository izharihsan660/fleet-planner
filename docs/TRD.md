# TRD — Fleet Maintenance Planner

| | |
|---|---|
| Versi dokumen | 1.0 — 2026-11-26 |
| Basis | `main` commit `8e0256c` + perubahan baseline KM `NULL` yang belum di-commit |
| Dokumen terkait | [PRD](PRD.md) · [Glosarium & Aturan Bisnis](Glosarium-Aturan-Bisnis.md) · [UI/UX Reference](UI-UX-Reference.md) · [Runbook](Runbook-Ops.md) · [`../DEPLOYMENT.md`](../DEPLOYMENT.md) · [`../AGENTS.md`](../AGENTS.md) |

---

## 1. Stack

| Layer | Teknologi | Catatan |
|---|---|---|
| Runtime | PHP 8.4 | `composer.json` mensyaratkan `^8.2` |
| Backend | Laravel 11 (struktur streamlined) | Middleware dan exception di `bootstrap/app.php` |
| SPA bridge | Inertia v2 (`inertia-laravel`, `@inertiajs/react`) + Ziggy v2 | Tanpa API terpisah: semua halaman lewat `Inertia::render` |
| Frontend | React 18 + TypeScript 5, Vite 6 | `npm run build` = `tsc && vite build` |
| Styling | Tailwind CSS v4 + shadcn (`radix-nova`), Radix UI, lucide-react | Detail di [UI/UX Reference](UI-UX-Reference.md) |
| Chart | Recharts 3 | Dipakai di Ringkasan |
| Excel | `maatwebsite/excel` 3.1 | Export proyeksi dan laporan, baca XLSX baseline |
| Auth | Laravel Breeze (session) + Sanctum | |
| DB | MySQL 8.4 (production), SQLite (lokal) | Session, cache, dan queue memakai driver `database` |
| Test | PHPUnit 11 (feature test) | 57 file di `tests/Feature` |
| Format | Laravel Pint | `vendor/bin/pint --dirty --format agent` |
| Lokal | Laravel Herd → `http://fleet-planner.test` | |
| Production | Docker (FrankenPHP) + Traefik di VPS Hostinger | `https://fleet.nusantaraabadijaya.com` |

## 2. Arsitektur

```mermaid
flowchart LR
    B[Browser<br/>React + Inertia] -- HTTP/Inertia --> R[routes/web.php<br/>auth + role middleware]
    R --> C[Controllers<br/>FormRequest + Policy/Gate]
    C --> S[Services<br/>aturan domain]
    S --> M[(Eloquent Models<br/>MySQL)]
    C -- Inertia::render --> B
    O[UnitObserver] --> S
    SCH[Scheduler container<br/>schedule:work] --> S
    Q[Worker container<br/>queue:work] --> J[ImportUnitPlanningsJob]
    S --> N[(notifications)]
```

**Prinsip yang dipakai di kode:**
- **Controller tipis, aturan di Service.** Contoh: `MaintenanceTriggerService`, `WorkOrderItemCompletionService`, `BlockedBreakdownService`. Pengecualian terbesar adalah `WorkOrderController` (±1.400 baris, lihat §12).
- **Status WO diturunkan dari status item** (`WorkOrderProgressService::sync`). Setiap perubahan status item wajib diikuti `sync()` pada WO induknya.
- **Semua penulisan multi-tabel dibungkus `DB::transaction`**. Pembuatan task memakai `lockForUpdate` pada baris `unit_plannings` (`WorkOrderItemGuard`).
- **Threshold dibaca dari DB setiap kali dipakai** (tanpa cache), supaya perubahan di Pengaturan Sistem langsung berlaku.

## 3. Struktur Direktori (yang relevan)

```
app/
  Console/Commands/     # 19 command: import, backfill, audit, repair (lihat Runbook)
  Enums/                # UserRole, VehicleCategory, ManualProjectionReason
  Exports/              # ProjectionExport (+Summary/Detail sheet), ReportExport
  Http/Controllers/     # 1 controller per area menu
  Http/Middleware/      # EnsureUserHasRole ('role:'), HandleInertiaRequests (shared props)
  Http/Requests/        # FormRequest untuk semua validasi
  Http/Resources/       # API Resource untuk props Inertia
  Jobs/                 # ImportUnitPlanningsJob
  Models/               # 17 model
  Observers/            # UnitObserver (riwayat plat, generate planning, relokasi WO)
  Policies/             # policy per model + gate di AuthServiceProvider
  Services/             # aturan domain (lihat §6)
  Support/              # AccessScope, WorkOrderMerger, WorkOrderAssignment, VehicleGroupResolver
config/vehicle_groups.php  # pemetaan tipe kendaraan → kelompok untuk export proyeksi
data-migration/            # file sumber migrasi data (CSV/XLSX) + catatan UAT
resources/js/
  Pages/                # halaman Inertia (per menu)
  Components/ + ui/     # komponen Breeze lama + shadcn
  Layouts/              # AuthenticatedLayout (sidebar), GuestLayout
  Contexts/ThemeContext.tsx
  types/index.d.ts      # tipe props: WAJIB di-update saat model/props berubah
```

## 4. Model Data

### 4.1 ERD (ringkas)

```mermaid
erDiagram
    regions ||--o{ sites : has
    sites ||--o{ units : has
    regions ||--o{ users : "planner scope"
    sites ||--o{ users : "mekanik scope"
    units ||--o{ unit_plate_histories : has
    units ||--o{ unit_plannings : "1 per item"
    planning_items ||--o{ unit_plannings : defines
    planning_items ||--o{ planning_item_overrides : "per kategori"
    units ||--o{ inspection_logs : "1 per hari"
    units ||--o{ work_orders : has
    sites ||--o{ work_orders : located
    work_orders ||--o{ work_order_items : contains
    unit_plannings ||--o{ work_order_items : "maks 1 aktif"
    unit_plannings ||--o{ high_usage_flags : flags
    units ||--o{ manual_projections : has
    work_order_items ||--o| manual_projections : fulfils
    units ||--o{ unit_site_transfers : requests
```

### 4.2 Tabel inti dan kolom penting

| Tabel | Kolom penting | Constraint / catatan |
|---|---|---|
| `users` | `role` (enum `UserRole`), `site_id`, `region_id`, `theme_preference` | Planner: `region_id`. Mekanik: `site_id` |
| `units` | `current_plate`, `vehicle_category`, `current_odo`, `has_odometer_reading`, `avg_km_per_day`, `status` (`active`/`breakdown`), `needs_document_verification` | `current_plate` unique. `is_warranty` = accessor |
| `unit_plannings` | `last_done_km` (**nullable**), `last_done_date`, `next_due_km`, `next_due_date`, `is_estimated`, `due_manually_set`, `is_excluded`, `excluded_reason`, `freeze_start` | unique (`unit_id`, `planning_item_id`) |
| `planning_items` / `planning_item_overrides` | `interval_km`, `interval_days` | override unique (`planning_item_id`, `vehicle_category`) |
| `inspection_logs` | `inspection_date`, `odometer`, `previous_odo`, `mechanic_id` | unique (`unit_id`, `inspection_date`) |
| `work_orders` | `trigger_type` (`normal`/`high_usage`/`manual`/`breakdown`), `status`, `assigned_mechanic_id`, `approved_by/at`, `notes` | `site_id` di-denormalisasi dari unit (lihat §7.4) |
| `work_order_items` | `status`, `action`, `reason`, `previous_due_*`, `new_due_*`, `baseline_last_done_*`, `planned_date`, `scheduled_date`, `available_date`, `freeze_start/end`, `completed_odo/date`, `is_backdated`, `backdated_days`, `backdate_override_by`, `submitted_by/at`, `approved_by/at`, `triggered_by_high_usage` | **Tidak ada unique DB** untuk "1 item aktif per planning". Dijaga di aplikasi (§7.1) |
| `high_usage_flags` | `avg_km_per_day`, `estimated_due_days`, `flagged_at`, `action_taken` (`triggered`/`deferred`/`already_active`), `resolved_at` | |
| `manual_projections` | `target_date`, `reason` (enum), `status` (`active`/`cancelled`/`fulfilled`), `work_order_item_id`, `assigned_mechanic_id` | |
| `unit_site_transfers` | `from_site_id`, `to_site_id`, `status`, `requested_by`, `approved_by` | |
| `system_thresholds` | `key`, `value`, `description` | `key` unique. Daftar key ada di [Glosarium §3](Glosarium-Aturan-Bisnis.md#3-threshold-sistem) |
| `maintenance_imports` | status dan ringkasan import | Dipakai `ImportUnitPlanningsJob` |
| `notifications` | `type`, `title`, `message`, `data` (JSON, berisi `url`), `read_at` | Notifikasi in-app |

### 4.3 Konvensi nilai baseline (penting)

- `last_done_km = NULL` berarti KM penggantian **tidak diketahui**. Item tidak punya jalur due KM dan hanya bisa jatuh due lewat tanggal. Ini berasal dari migration `2026_10_26_062616` yang belum di-commit, dan migration tersebut **tidak bisa di-rollback**.
- `last_done_km = 0` adalah nilai lama yang juga dianggap "baseline kosong" (`scopeMissingBaseline`).
- Placeholder lama `last_done_km = 1` (estimasi) dibersihkan oleh `planning:clean-placeholder-km`.

## 5. Otorisasi

Tiga lapis:
1. **Route middleware** `role:superadmin,spv_ho` untuk master data dan `role:superadmin` untuk user (`routes/web.php`).
2. **Policy/Gate**. Gate yang didefinisikan: `view-projections`, `view-reports[.*]`, `manage-users`, `manage-master-data` (`AuthServiceProvider`).
3. **Scope data** lewat `App\Support\AccessScope`:
   - Superadmin/Spv HO: semua site.
   - Planner Area: site dalam `region_id`-nya (fallback ke `site_id` bila `region_id` kosong).
   - Mekanik: hanya `site_id`-nya.

Error 403 pada request Inertia dirender sebagai halaman `Errors/Forbidden`.

### Matriks hak akses (dari policy dan controller)

| Aksi | Superadmin | Spv HO | Planner Area | Mekanik |
|---|:-:|:-:|:-:|:-:|
| Master data (lokasi, wilayah, unit, item, override, threshold, import, exclusion) | ✓ | ✓ | – | – |
| Manajemen user | ✓ | – | – | – |
| Input KM / batal input hari ini | ✓ | – | – | ✓ |
| Lihat PK (Kanban) / WO detail | ✓ | ✓ | ✓ wilayah | ✓ site |
| Daftar Kerja | ✓ | ✓ | ✓ wilayah | – |
| Submit Replace / Postpone, assign mekanik | ✓ | – | ✓ wilayah | – |
| Approve / reject (WO detail dan Antrian Persetujuan) | ✓ | ✓ | – | – |
| Complete item | ✓ | – | ✓ wilayah | ✓ site |
| Blocked / Breakdown | ✓ | – | ✓ | ✓ |
| Pemakaian Tinggi: lihat / aksi | ✓ / ✓ | ✓ / – | ✓ / ✓ (wilayah) | – |
| Proyeksi + export | ✓ | ✓ | ✓ wilayah | – |
| Kebutuhan Manual | ✓ | ✓ | ✓ wilayah | – |
| Ajukan / putuskan Pindah Site | ✓ / ✓ | – / ✓ | ✓ / – | – |
| Koreksi Tanggal Selesai (> batas) | ✓ | – | – | – |
| Laporan (semua tab) | ✓ | ✓ | ✓ wilayah | ✓ item yang ia submit |

> Matriks ini disusun dari pembacaan kode, bukan dari test otorisasi menyeluruh. [Medium Confidence]: sebagian aturan ada di `FormRequest::authorize()` dan cek `abort_unless` di controller, sehingga bisa ada pengecualian kecil yang terlewat.

## 6. Peta Service Domain

| Service / Support | Tanggung jawab |
|---|---|
| `InspectionService` | Catat/batal input KM → update odo dan `avg_km_per_day` → perbaiki due KM yang mustahil → trigger task → deteksi High Usage → unfreeze breakdown |
| `MaintenanceTriggerService` | Cek item yang masuk jendela peringatan → buat `work_order_items` `on_hold`/`overdue` lewat `WorkOrderItemGuard` |
| `WorkOrderItemGuard` | Lock `unit_plannings` + tolak bila sudah ada item blocking (anti-duplikat) |
| `WorkOrderMerger` | Cari WO terbuka milik unit supaya item baru digabung ke kunjungan yang sama |
| `WorkOrderProgressService` | Turunkan status WO dari komposisi status item, plus breakdown progres |
| `ReplaceTaskSubmissionService` | Buat item `replace` + WO `manual` (dipakai Temuan Manual dan Kebutuhan Manual) |
| `WorkOrderItemCompletionService` | Selesaikan item → reset baseline dan due → fulfil kebutuhan manual → notifikasi |
| `CompletionBackdatePolicy` | Batas hari mundur tanggal selesai |
| `BlockedBreakdownService` | Blocked per item. Breakdown per unit (freeze/unfreeze) |
| `HighUsageService` | Deteksi, aksi Planner, cek jendela kedua (harian) |
| `ProjectionService` | Hitung proyeksi per unit/item/part + kebutuhan manual |
| `ProjectionAccuracyService` | Rapor akurasi rumus dan rapor eksekusi |
| `PlanningIntervalResolver` | Interval efektif (override kategori → default) dan `nextDueKm` |
| `UnitPlanningGenerator` / `UnitPlanningBaselineService` / `UnitPlanningExclusionService` | Generate 20 baris planning per unit, ubah baseline, tandai Tidak Berlaku |
| `RecalculateDueDatesService` | Hitung ulang due saat interval berubah (menghormati `due_manually_set`) |
| `UnitSiteRelocationService` | Pindahkan WO aktif saat `units.site_id` berubah (dipanggil `UnitObserver`) |
| `FleetNotificationService` | Semua notifikasi in-app |
| `KmInputTrendService` | Tren dan ringkasan input KM |
| `MaintenanceImportReader` / `CsvImportReader` / `PlanningBaselineSheetReader` | Parser file import |

## 7. Aturan Teknis Kritis

### 7.1 Anti-duplikat task
Satu `unit_planning` hanya boleh punya **satu** item dengan status di `WorkOrderItem::BLOCKING_STATUSES` (`on_hold`, `overdue`, `pending_create`, `replace`, `postpone`, `in_progress`, `blocked`, `breakdown`, `rejected`). Semua jalur pembuatan item **wajib** lewat `WorkOrderItemGuard::createIfUnblocked()`. Karena tidak ada unique index di DB, jalur yang melewati guard bisa menghasilkan duplikat. Command audit dan cleanup di Runbook ada karena itu pernah terjadi.

### 7.2 Sinkronisasi status WO
Setiap mutasi status item harus diakhiri `WorkOrderProgressService::sync($wo)`. Aturannya ada di [Glosarium §5](Glosarium-Aturan-Bisnis.md#5-status-work-order).

### 7.3 Jadwal yang ditetapkan manual
`unit_plannings.due_manually_set = true` (dari approval Postpone) mencegah perhitungan ulang interval menimpa due. Flag di-reset saat item selesai atau saat due KM tidak masuk akal (≤ `last_done_km`).

### 7.4 Dua sumber "site"
- Halaman PK dan Proyeksi membaca `units.site_id`.
- Daftar Kerja, Ringkasan, Antrian Persetujuan, dan Laporan membaca `work_orders.site_id`.
- `UnitObserver` menyamakan keduanya saat unit pindah. `fleet:sync-work-order-sites` memperbaiki data lama.

## 8. Notifikasi

Notifikasi in-app ditulis ke tabel `notifications` dan dibagikan ke UI lewat shared props `HandleInertiaRequests` (bagian *latest*).

| Event (method `FleetNotificationService`) | Pemicu |
|---|---|
| `taskAutoGenerated` | Task baru dari trigger atau approval Buat Task Sekarang |
| `taskSubmitted` | Replace / Postpone / Blocked diajukan |
| `taskCreationRequested` | Pengajuan Buat Task Sekarang |
| `replaceApprovedForLogistics` | Replace disetujui (siapkan part, kecuali unit Warranty) |
| `workOrderItemCompleted` | Item selesai |
| `unitBreakdown` | Unit ditandai breakdown |
| `unitSiteTransferRequested` / `unitSiteTransferApproved` | Pindah site |
| `maintenanceOverdue` | Scheduler menandai overdue |
| `highUsageSecondWindow` | Flag High Usage > 5 hari tanpa tindakan / ditunda |
| `sendKmInputPeriodicSummaries` | Ringkasan input KM tiap `km_input_summary_interval_days` |

Penerima ditentukan per role dan site/wilayah (`notifyRoles`).

## 9. Background Processing

| Proses | Jadwal / pemicu | Kode |
|---|---|---|
| Cek jendela kedua High Usage | `daily` | `routes/console.php` → `HighUsageService::checkPendingFlags` |
| Tandai overdue + kembalikan overdue basi | `daily` | `maintenance:check-overdue` |
| Ringkasan input KM | `daily`, `withoutOverlapping` | `notifications:send-km-input-summary` |
| Import planning unit | Queue (`database`) saat commit import | `ImportUnitPlanningsJob` |

Production: container `fleet-planner-scheduler` (`schedule:work`) dan `fleet-planner-worker` (`queue:work --tries=3 --timeout=120`). Lokal: `composer run dev` menjalankan server, `queue:listen`, pail, dan vite.

## 10. Import & Export

| Arah | Format | Jalur |
|---|---|---|
| Import unit | CSV | Menu Impor Data (preview → commit) atau `units:sync-from-register` |
| Import planning unit | CSV | Menu Impor Data → queue job |
| Import baseline | CSV / XLSX (sheet "Siap Import") | `planning:import-baseline`, `planning:import-baseline-sheet` |
| Export proyeksi | XLSX (Summary + Detail per kelompok kendaraan & bulan) | `projections.export` → `ProjectionExport` |
| Export laporan | XLSX per tab | `reports.export` → `ReportExport` |

Kelompok kendaraan untuk export dipetakan di `config/vehicle_groups.php`. Tipe yang tidak cocok masuk ke `BELUM DIKELOMPOKKAN`, dan tipe kosong ke `TIDAK DIKETAHUI`.

## 11. Konfigurasi & Lingkungan

| Env | Nilai default di `.env.example` |
|---|---|
| `APP_TIMEZONE` | `Asia/Makassar` |
| `APP_LOCALE` | `id` |
| `DB_CONNECTION` | `mysql` |
| `SESSION_DRIVER` / `CACHE_STORE` / `QUEUE_CONNECTION` | `database` |

Deploy: lihat [`../DEPLOYMENT.md`](../DEPLOYMENT.md). Langkah operasional pasca-deploy ada di [Runbook](Runbook-Ops.md).

## 12. Kualitas, Testing, Konvensi

- **Wajib** (dari `AGENTS.md`): setiap perubahan disertai test PHPUnit, dijalankan dengan `php artisan test --compact --filter=...`, lalu `vendor/bin/pint --dirty --format agent`.
- Validasi lewat FormRequest, otorisasi lewat Policy, dan props lewat Resource.
- `resources/js/types/index.d.ts` di-update saat props atau model berubah.
- Jangan menambah dependency atau folder base baru tanpa persetujuan.

### Utang teknis yang diketahui

| # | Masalah | Dampak | Saran |
|---|---|---|---|
| T1 | `WorkOrderController` ±1.400 baris, campur query board/preview dan aksi | Regresi mudah terjadi, sulit di-review | Pecah per aksi (Approval, Submission, Board) mengikuti pola service yang ada |
| T2 | Anti-duplikat hanya di aplikasi | Duplikat bila ada jalur baru yang tidak lewat guard | Pertimbangkan kolom generated/flag "active" + unique index, atau test arsitektur yang memastikan semua create lewat guard |
| T3 | Dua sentinel baseline kosong (`NULL` dan `0`) | Query yang hanya cek salah satu jadi salah | Migrasikan `0` → `NULL` setelah data production dibersihkan |
| T4 | `site_id` ganda (unit vs WO) | Unit bisa tampil di dua site | Sudah dimitigasi observer. Pertahankan test relokasi |
| T5 | Threshold di-query berulang per item (mis. `dueStatus`) | Query N+1 kecil di loop besar | Cache per-request bila halaman mulai lambat |
| T6 | `ManualProjectionController::store` membuat planning baru dengan `last_done_km = current_odo` | Pada unit tanpa bacaan odometer nilainya 0 dan dianggap baseline kosong | Selaraskan dengan konvensi `NULL` |
| T7 | `WorkOrders/Show.tsx` ditulis sebagai satu baris JSX panjang, dengan warna badge ad-hoc | Sulit dirawat, UI tidak konsisten | Format ulang dan pakai `StatusBadge` |
| T8 | Migration `last_done_km` nullable tidak bisa di-rollback | Rollback deploy tidak mungkin tanpa restore DB | Backup DB sebelum migrate (Runbook) |
