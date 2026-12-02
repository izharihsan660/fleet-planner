# PRD — Fleet Maintenance Planner

| | |
|---|---|
| Produk | Fleet Maintenance Planner (PT Nirwana Anugerah Jaya / NAJ) |
| Versi dokumen | 1.0 — 2026-11-26 |
| Basis | Kode di `main` (commit `8e0256c`) + perubahan baseline KM `NULL` yang belum di-commit |
| Dokumen terkait | [TRD](TRD.md) · [Glosarium & Aturan Bisnis](Glosarium-Aturan-Bisnis.md) · [UI/UX Reference](UI-UX-Reference.md) · [Runbook](Runbook-Ops.md) · FSD awal: [`../FSD_Fleet_Maintenance_Planner_1.md`](../FSD_Fleet_Maintenance_Planner_1.md) |

> PRD ini menjelaskan **apa yang dibangun dan kenapa**, sesuai perilaku aplikasi saat ini. FSD di root adalah draft Juni 2026; kalau FSD dan PRD ini berbeda, perilaku di kode yang berlaku. Perbedaannya didaftar di §8.

---

## 1. Latar Belakang & Masalah

PT NAJ mengelola perawatan kendaraan operasional di **18 site** yang terbagi ke **2 wilayah** (Kalimantan, Sulawesi). Sebelumnya planner memakai Excel. Masalah yang ingin diselesaikan:

1. **Jadwal servis tidak terpantau.** Due berbasis KM dan tanggal dihitung manual per unit per item, sehingga item terlewat (overdue) atau dikerjakan terlalu awal.
2. **Tidak ada alur persetujuan.** Penggantian/penundaan tidak tercatat siapa yang mengajukan dan menyetujui.
3. **Kebutuhan part tidak terlihat ke depan.** HO tidak bisa menyiapkan part 1–3 bulan sebelumnya.
4. **Kondisi abnormal tidak tertangkap.** Unit dengan pemakaian tinggi, unit rusak (breakdown), atau unit yang tidak bisa dipegang (blocked) membuat jadwal Excel tidak relevan.

## 2. Tujuan & Non-Tujuan

**Tujuan**
- G1 — Setiap unit aktif punya jadwal 20 item perawatan yang dihitung otomatis dari KM dan tanggal.
- G2 — Task muncul otomatis sebelum jatuh tempo, lalu melewati alur Planner → Spv HO → Mekanik yang tercatat.
- G3 — HO bisa melihat proyeksi kebutuhan perawatan dan part 30/60/90 hari ke depan, dan mengekspornya ke Excel.
- G4 — Kondisi abnormal (High Usage, Blocked, Breakdown, kerusakan dini) punya jalur penanganan sendiri.

**Non-tujuan** (dari batasan FSD, masih berlaku)
- Tidak terintegrasi langsung dengan ERP NAJ. Data unit di-sync manual dari CSV/Excel.
- Tidak ada manajemen stok spare part.
- Notifikasi hanya in-app (tanpa push/WhatsApp/email).

## 3. Pengguna & Hak Akses

| Role | Scope data | Tugas utama |
|---|---|---|
| **Superadmin** | Semua site | Kelola user, semua aksi, koreksi tanggal selesai (backdate di atas batas) |
| **Spv HO** | Semua site | Approve/reject pengajuan, master data, proyeksi global, approve pindah site |
| **Planner Area** | Semua site di **wilayah**-nya (`users.region_id`) | Review task, submit Replace/Postpone/Blocked, assign mekanik + tanggal rencana, kebutuhan manual, ajukan pindah site |
| **Mekanik** | Satu **site** (`users.site_id`) | Input KM harian, kerjakan & selesaikan task di Tugas Saya, Blocked/Breakdown |

Matriks lengkap per fitur ada di [TRD §5](TRD.md#5-otorisasi).

## 4. Ruang Lingkup Fitur (sudah dibangun)

### F1. Master Data (Superadmin, Spv HO)
- **Lokasi (Site)** dan **Wilayah (Region)**.
- **Unit**: plat aktif dan riwayat plat, tipe/merk, kategori (`pickup_suv`, `truk_ringan`, `bus`), tahun, customer, site, odometer, status `active`/`breakdown`. Flag **Warranty** otomatis bila unit sudah punya bacaan odometer dan KM < 50.000.
- **Item Perawatan**: 20 item standar dengan `interval_km` + `interval_days` default.
- **Pengecualian Interval**: override interval per kategori kendaraan.
- **Baseline per unit-item**: `last_done_km` + `last_done_date`, bisa diisi atau dikoreksi.
- **Tidak Berlaku (exclusion)**: item tertentu bisa ditandai tidak relevan untuk unit tertentu, dengan alasan.
- **Pengaturan Sistem**: threshold yang bisa dikonfigurasi (lihat [Glosarium §3](Glosarium-Aturan-Bisnis.md#3-threshold-sistem)).
- **Impor Data**: import unit dari CSV (preview → commit) dan import planning unit lewat queue job.

### F2. Input KM Harian (Mekanik, Superadmin)
- Input KM per unit per hari. KM harus lebih besar dari KM terakhir.
- Input hari ini bisa dibatalkan, lalu diinput ulang.
- Setiap input memicu: update odometer → hitung rata-rata KM/hari → buat task yang mendekati due → deteksi High Usage → akhiri Breakdown bila unit sedang breakdown.
- Riwayat Inspeksi.

### F3. Pembuatan Task Otomatis
- Item jatuh ke status **Menunggu** saat KM atau tanggal masuk jendela peringatan (`warning_km` / `warning_days`).
- Satu unit punya satu WO terbuka yang menampung banyak item (satu kunjungan).
- Satu unit-item tidak boleh punya dua task aktif (penjaga anti-duplikat).

### F4. Perintah Kerja (PK) — papan Kanban
Lima kolom: **Akan Datang → Ancang-ancang → Menunggu → Sedang Dikerjakan → Selesai**. Dua kolom pertama berisi pratinjau dari jadwal (belum menjadi task). Filter: lokasi, unit, item, mekanik, status, baseline belum lengkap, dan urutan prioritas.

### F5. Daftar Kerja (Planner, Spv HO, Superadmin)
Daftar per item untuk aksi massal pada item **Menunggu/Terlambat**. Item yang sedang dikerjakan ikut tampil untuk pemantauan. Item PM Check, Service A, dan Service B diprioritaskan. Mengajukan Replace mewajibkan **mekanik penanggung jawab** dan **tanggal rencana**.

### F6. Antrian Persetujuan (Spv HO, Superadmin)
Semua pengajuan (Replace, Postpone, Buat Task Sekarang) lintas site dalam satu antrean, dengan filter wilayah, pencarian, dan lama menunggu. Bisa approve/reject per item atau massal. Item yang disetujui masuk **Sedang Dikerjakan** hanya bila mekanik dan tanggal rencana sudah ada.

### F7. Tugas Saya (Mekanik)
Daftar item Sedang Dikerjakan/Terlambat di site mekanik. Item diselesaikan dengan input KM dan tanggal selesai, lalu siklus item di-reset.

### F8. Kondisi Abnormal
- **Blocked** (per item): unit tidak bisa dipegang. Due tetap berjalan.
- **Breakdown** (per unit): due tanggal dibekukan dan ditambah jumlah hari freeze saat unit aktif kembali (input KM baru). Setelah itu wajib input part yang diganti.
- **Pemakaian Tinggi (High Usage)**: jendela 1 (5 hari) Planner memilih buat task sekarang atau tunda. Jendela 2 Planner wajib menetapkan jadwal baru, yang diajukan ke Spv HO.

### F9. Proyeksi (Spv HO, Superadmin, Planner untuk wilayahnya)
- Periode 1/2/3 bulan, dihitung sebagai 30/60/90 hari.
- Tab: **Per Unit, Per Item, Kalender, Part, Kebutuhan Manual**. Filter wilayah dan lokasi. Badge terlambat dan High Usage.
- Export Excel per kelompok kendaraan dan bulan kalender.

### F10. Kebutuhan Manual (kerusakan dini)
Untuk item yang perlu diganti sebelum jadwal. Alasan: Aus, Rusak, Temuan Mekanik, Keluhan Driver, Lainnya. Sistem otomatis membuat task Replace beserta mekanik dan tanggal target. Kebutuhan baru masuk hitungan setelah disetujui Spv HO, dan otomatis berstatus *fulfilled* saat item selesai.

### F11. Pindah Site
Planner/Superadmin mengajukan, Spv HO/Superadmin menyetujui. Saat unit pindah, WO aktif ikut pindah. Mekanik dan tanggal rencana dilepas, dan item kembali ke Menunggu.

### F12. Koreksi Tanggal Selesai (backdate)
- Tanggal selesai boleh mundur sampai `backdate_max_days` (default 90) lewat form biasa. Di atas `backdate_self_service_days` (default 30), UI menampilkan peringatan yang lebih keras.
- Di atas itu hanya Superadmin lewat form Koreksi Tanggal Selesai, dengan catatan minimal 30 karakter.

### F13. Laporan & Riwayat
- Tab Laporan: **Rekap per Lokasi, per Item, per Unit, Terlambat per Lokasi, Baseline Kosong, Akurasi Proyeksi**. Semua bisa diekspor.
- Riwayat Unit: penggantian, plat, status, penundaan.

### F14. Ringkasan (Dashboard) & Notifikasi
- Ringkasan: banner overdue, input KM hari ini per wilayah, proporsi status item, tren input KM, terlambat per lokasi. Mekanik diarahkan langsung ke Tugas Saya.
- Notifikasi in-app untuk event utama, plus ringkasan input KM periodik (lihat [TRD §8](TRD.md#8-notifikasi)).

## 5. Alur Pengguna Utama

```mermaid
sequenceDiagram
    actor M as Mekanik
    actor P as Planner Area
    actor S as Spv HO
    participant App
    M->>App: Input KM harian
    App->>App: Hitung due, buat task (Menunggu)
    App-->>P: Notifikasi task baru
    P->>App: Submit Replace (+ mekanik, tanggal rencana)
    App-->>S: Notifikasi pengajuan
    S->>App: Approve (Antrian Persetujuan)
    App->>App: Item → Sedang Dikerjakan
    M->>App: Selesaikan (KM + tanggal)
    App->>App: Reset baseline & due berikutnya
```

## 6. Kebutuhan Non-Fungsional

| Area | Kebutuhan |
|---|---|
| Bahasa | UI Bahasa Indonesia, locale `id`, zona waktu `Asia/Makassar` |
| Integritas data | Transaksi DB + row lock untuk pembuatan task. Satu input KM per unit per hari |
| Keamanan | Login wajib. Scope data per role/wilayah/site ditegakkan di server (policy + `AccessScope`) |
| Auditabilitas | Item menyimpan siapa/kapan mengajukan dan menyetujui, due lama vs baru, dan alasan |
| Ketersediaan | Satu VPS (Docker + Traefik). Queue worker dan scheduler berjalan sebagai container terpisah |
| Tema | Terang, gelap, dan ikut sistem (disimpan per user) |

## 7. Metrik Keberhasilan (usulan — perlu konfirmasi PT NAJ)

Belum ada target yang disepakati, dan angka di bawah sengaja dikosongkan.

| Metrik | Definisi | Sumber data | Target |
|---|---|---|---|
| Tingkat overdue | Item `overdue` ÷ item aktif | Laporan Terlambat | TBD |
| Kelengkapan baseline | Unit-item dengan baseline ÷ total unit-item aktif | Laporan Baseline Kosong | TBD |
| Lead time approval | `approved_at − submitted_at` | Antrian Persetujuan / Rapor eksekusi | TBD |
| Akurasi proyeksi | % tebakan due dalam ±7 hari | Laporan Akurasi | TBD |
| Kepatuhan input KM | Unit dengan input KM dalam periode ÷ unit aktif | Ringkasan / notifikasi ringkasan KM | TBD |

## 8. Perbedaan dengan FSD Awal (perlu dikonfirmasi bisnis)

| Topik | FSD (Juni 2026) | Perilaku saat ini |
|---|---|---|
| Scope Planner | Per site | Per **wilayah** (sejak 2026-07-09) |
| Kanban | 3 kolom | 5 kolom (ditambah Akan Datang, Ancang-ancang) |
| Approval Replace | Langsung In Progress | In Progress **hanya** bila mekanik + tanggal rencana ada. Kalau belum, kembali ke Menunggu |
| Estimasi qty part | Contoh ban = 4 pcs | Saat ini **1 per item** (`estimated_quantity = 1`) |
| Warranty | KM < 50.000 | KM < 50.000 **dan** unit sudah punya bacaan odometer |
| Item tanpa riwayat KM | Wajib diisi | Boleh kosong (`NULL`). Item tersebut hanya jatuh due lewat tanggal (perubahan belum di-commit) |
| Input KM | Mekanik + Planner Area | Hanya **Mekanik + Superadmin** (`InspectionPolicy::create`) |
| Kebutuhan Manual, Pindah Site, Backdate, Akurasi Proyeksi | Tidak ada | Ada |

## 9. Pertanyaan Terbuka

1. Target metrik §7.
2. Apakah estimasi qty part perlu per item (mis. ban = 4)?
3. Interval `interval_km` / `interval_days` default: FSD menyebutnya "estimasi awal bengkel, perlu konfirmasi". Apakah sudah dikonfirmasi?
4. Laporan untuk Mekanik saat ini difilter ke item yang **dia submit/selesaikan** (`submitted_by`). Apakah itu definisi yang dimaksud dengan "unit yang pernah ditangani"?
5. Apakah Planner Area perlu bisa input KM (FSD: ya, kode: tidak)?
