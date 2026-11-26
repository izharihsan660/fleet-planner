# UI/UX Reference — Fleet Maintenance Planner

| | |
|---|---|
| Versi dokumen | 1.0 — 2026-11-26 |
| Basis | `resources/css/app.css`, `resources/js/**` pada `main` commit `8e0256c` |
| Dokumen terkait | [PRD](PRD.md) · [TRD](TRD.md) · [Glosarium](Glosarium-Aturan-Bisnis.md) |

Dokumen ini mencatat **pola yang sudah dipakai** dan **aturan untuk halaman baru**. Bagian "Aturan" bersifat preskriptif. Bagian "Kondisi saat ini" deskriptif dan memuat inkonsistensi yang perlu dibereskan.

---

## 1. Prinsip

1. **Status lewat warna dan ikon, bukan paragraf.** Badge pendek, teks panjang hanya di tooltip/detail (FSD §7.3).
2. **Bahasa sehari-hari, bukan nama status internal.** Pengguna melihat "Terlambat 3 hari", bukan `overdue`. Lihat kamus label di §6.
3. **Setiap halaman sesuai role.** Navigasi dan tombol aksi hanya muncul untuk role yang berhak. Server tetap menegakkan aturan yang sama (jangan mengandalkan UI saja).
4. **Aksi berisiko minta konfirmasi** (approve, reject, breakdown) lewat `ConfirmDialog`.
5. **Mekanik bekerja dari HP.** Halaman mekanik dirancang mobile-first.
6. **Jujur soal data kurang.** Tampilkan peringatan saat data inspeksi/baseline belum cukup, jangan sembunyikan item.

## 2. Fondasi Visual

### 2.1 Stack
- Tailwind CSS v4 (`@import "tailwindcss"`) + `tw-animate-css` + `@tailwindcss/forms`.
- shadcn style **`radix-nova`**, base color **neutral**, CSS variables, ikon **lucide**. Alias: `@/Components/ui`, `@/lib/utils` (`cn`).
- Font: **Geist Variable** (`@fontsource-variable/geist`).
- Chart: Recharts, dengan warna axis/grid/tooltip dari `resources/js/lib/chartTheme.ts`.

### 2.2 Token warna (`resources/css/app.css`)
Semua warna netral dalam OKLCH. Gunakan token semantik, jangan hex:

| Token | Terang | Gelap | Pakai untuk |
|---|---|---|---|
| `background` / `foreground` | `oklch(1 0 0)` / `oklch(0.145 0 0)` | dibalik | Kanvas halaman dan teks utama |
| `card` | putih | `oklch(0.205 0 0)` | Kartu, panel |
| `primary` | `oklch(0.205 0 0)` | `oklch(0.922 0 0)` | Tombol utama |
| `muted` / `muted-foreground` | `0.97` / `0.556` | `0.269` / `0.708` | Latar sekunder, teks bantu |
| `destructive` | `oklch(0.577 0.245 27.3)` | `oklch(0.704 0.191 22.2)` | Error, aksi berbahaya |
| `border` / `input` / `ring` | `0.922` / `0.922` / `0.708` | 10% / 15% putih / `0.556` | Garis, input, fokus |
| `chart-1..5` | abu bertingkat | sama | Seri chart netral |
| `brand` / `brand-foreground` | `oklch(0.488 0.2 264)` / putih | `oklch(0.62 0.19 264)` / putih | Identitas: logo, item navigasi aktif, titik notifikasi belum dibaca, link di menu. **Sementara**, menunggu warna resmi NAJ |
| `success` / `success-foreground` | `oklch(0.527 0.137 150)` / putih | `oklch(0.56 0.14 150)` / putih | **Hanya** untuk aksi keputusan positif (Setuju di Antrian Persetujuan), berpasangan dengan `destructive` untuk Tolak. Status selesai tetap memakai `StatusBadge tone="safe"` |
| `brand-soft` / `brand-soft-foreground` | tint biru muda / biru tua | biru gelap / biru muda | Latar + teks item navigasi aktif, avatar inisial |
| `sidebar-*` | `sidebar-primary` = `brand` | `sidebar-primary` = `brand` | Sidebar |

**Aturan `brand`:** hanya untuk identitas dan penanda navigasi. Tombol aksi utama tetap memakai `primary` (gelap), dan warna status tetap memakai `StatusBadge`. Untuk mengganti warna brand, cukup ubah 4 variabel `--brand*` di `:root` dan `.dark`.

**Radius dasar** `--radius: 0.625rem`. Turunannya `radius-sm` (×0.6) sampai `radius-4xl` (×2.6).

### 2.3 Tema terang/gelap
- Dark mode memakai class `.dark` pada `<html>` (`@custom-variant dark`).
- Preferensi `light | dark | system` disimpan per user (`users.theme_preference`, diubah di Profil) dan di-cache di `localStorage` key `fleet-planner-theme` (`Contexts/ThemeContext.tsx`).
- **Aturan:** setiap warna non-token wajib punya pasangan `dark:` (lihat pola `StatusBadge`).

### 2.4 Warna status (`Components/StatusBadge.tsx`)
Warna status di luar token netral **hanya** lewat `StatusBadge`:

| Tone | Warna | Makna | Contoh label |
|---|---|---|---|
| `safe` | emerald | Selesai / aman | "Selesai 2026-11-20" |
| `info` | sky | Sedang berjalan / menunggu persetujuan | "Sedang dikerjakan", "Menunggu persetujuan" |
| `warning` | amber | Perlu perhatian | "Menunggu part" |
| `danger` | red | Terlambat / rusak | "Terlambat 3 hari", "Unit rusak, belum bisa dikerjakan" |
| `neutral` | slate | Status netral / data kurang | "Belum ada tindakan", "Data awal belum diisi", "Menunggu jadwal mekanik" |
| `blocked` | violet | Terhambat / temuan manual | "Temuan Manual" |
| `rejected` | rose | Ditolak | "Pengajuan ditolak, ajukan ulang" |
| `warranty` | teal | Unit Warranty | "Warranty" |
| `highUsage` | orange | Pemakaian Tinggi jendela 2 (jendela 1 memakai `info`) | "Periode 2 · hari ke-N" |
| `priority` | fuchsia | Item prioritas (PM Check, Service A/B) | "Prioritas" |

## 3. Layout

### 3.1 `AuthenticatedLayout`
- **Desktop (`lg`)**: sidebar kiri `w-64`, sticky setinggi layar. Bisa **diciutkan** ke rail ikon `w-[4.5rem]` (label jadi `sr-only` + `title`). Preferensinya disimpan di `localStorage` key `fleet-planner-sidebar-collapsed`.
- **Sidebar**: logo (kotak `bg-brand` + ikon `Truck`, "Fleet Planner / PT NAJ"), label grup uppercase (`OPERASIONAL`, `MASTER DATA`, `ADMINISTRASI`; mekanik: `PEKERJAAN`), ikon lucide 18px per menu. Item aktif memakai `bg-brand-soft text-brand-soft-foreground` + `aria-current="page"`.
- **Mobile**: sidebar menjadi drawer overlay (`w-72`, `max-w-[85vw]`, selalu lebar penuh), dibuka dari tombol hamburger.
- **Header**: sticky `h-16`, `bg-background/95` + `backdrop-blur`. Kiri: judul halaman. Kanan: lonceng (shadcn `DropdownMenu`, lebar `w-80`, badge jumlah merah maks "99+"), pemisah, lalu blok akun (avatar inisial + nama + label role, disembunyikan di bawah `sm`) dengan menu Profil / Keluar.
- **Konten**: wrapper halaman `py-8` dengan container:

| Jenis halaman | Container |
|---|---|
| Daftar / papan / laporan | `mx-auto max-w-7xl space-y-6 sm:px-6 lg:px-8` |
| Form master data | `mx-auto max-w-3xl sm:px-6 lg:px-8` (atau `max-w-4xl`) |
| Halaman mekanik | `mx-auto max-w-2xl space-y-5 px-4` + `py-6 sm:py-10` |

- **Judul halaman**: prop `header` = `<h2 className="text-xl font-semibold leading-tight text-foreground">`. `<Head title>` diisi.

### 3.2 Navigasi per role

| Grup | Menu | Role |
|---|---|---|
| Mekanik (khusus) | Tugas Saya · Input KM · Riwayat Inspeksi | mekanik |
| Operasional | Ringkasan | semua non-mekanik |
| | Input KM | superadmin |
| | Riwayat Inspeksi · Perintah Kerja (PK) | semua non-mekanik |
| | Daftar Kerja | superadmin, spv_ho, planner_area |
| | Antrian Persetujuan | superadmin, spv_ho |
| | Pemakaian Tinggi · Proyeksi | superadmin, spv_ho, planner_area |
| | Laporan | semua non-mekanik |
| Master Data | Lokasi · Wilayah · Unit · Item Perawatan · Pengecualian Interval · Impor Data · Pengaturan Sistem | superadmin, spv_ho |
| Admin | Manajemen Pengguna | superadmin |

> Sumber: `resources/js/Layouts/AuthenticatedLayout.tsx`. Kalau menambah menu, tambahkan juga middleware/policy di server.

## 4. Komponen

### 4.1 Inventaris

| Lapisan | Komponen | Status |
|---|---|---|
| **shadcn `ui/`** (pakai untuk kode baru) | `card` (paling sering), `select`, `table`, `button`, `textarea`, `label`, `checkbox`, `input`, `dialog`, `badge`, `tabs`, `separator`, `dropdown-menu`, `avatar`, `skeleton` | Standar |
| **Komponen domain** | `MaintenanceItemSummary` (`ItemIcon`, `ItemHeading`, `ItemFacts`, `BadgeRow`, `SelectionBar`, `dueSummary`, `formatKm`), `StatusBadge`, `MaintenanceItemFilter`, `UnitFilterCombobox` (combobox cari unit), `UnitPlanningBaselineForm`, `WorkOrderItemActionForms`, `PaginationLinks`, `ConfirmDialog` | Pakai ulang |
| **Warisan Breeze** | `PrimaryButton`, `SecondaryButton`, `DangerButton`, `TextInput`, `InputLabel`, `InputError`, `Modal`, `Dropdown`, `NavLink`, `Checkbox` | Masih dipakai (mis. WO detail, auth). Jangan dipakai di halaman baru, kecuali `InputError` untuk pesan validasi |

### 4.2 Pola halaman

| Pola | Dipakai di | Aturan |
|---|---|---|
| **Kartu ringkasan + chart** | Ringkasan | `Card` + `CardHeader/Title/Description`. Chart Recharts memakai `chartTheme(appliedTheme)` |
| **Kanban 5 kolom** | Perintah Kerja | Kolom: Akan Datang, Ancang-ancang, Menunggu, Sedang Dikerjakan, Selesai, dengan garis aksen atas per kolom (§9.2) dan judul + `(jumlah)`. Desktop: kolom `min-w-[280px] flex-1` dalam kontainer scroll horizontal. Di bawah `md`: satu kolom per tampilan, dipilih lewat chip (`aria-pressed`). **Setiap kolom punya empty state** dengan penjelasan + CTA bila relevan. Pagination per kolom memakai "Muat Lebih Banyak" |
| **Daftar + aksi massal** | Daftar Kerja, Antrian Persetujuan | Filter di atas (grid `grid-cols-1` + Select `w-full min-w-0`, tombol "Terapkan filter"). Desktop (`md+`): tabel dengan checkbox, kolom pertama "Unit & Item" memakai `ItemIcon`, header kolom uppercase kecil. Mobile: daftar kartu (`ItemHeading` + checkbox di slot `menu`) dengan tombol "Pilih semua". Baris terpilih memakai `data-[state=selected]:bg-brand-soft/60`. Setelah ada pilihan muncul `SelectionBar` (sticky di bawah konten, bukan fixed) → panel bawah (bottom sheet) untuk mengisi atau memutuskan. Panel bisa ditutup dengan Escape, kecuali saat dialog konfirmasi terbuka |
| **Tabs** | Proyeksi (Per Unit / Per Item / Kalender / Part / Kebutuhan Manual), Laporan (6 tab) | Tab = sudut pandang data yang sama. Filter dipasang di atas tabs |
| **Detail + aksi per item** | WO detail | Banner kondisi (Rusak merah, Garansi teal) di atas, lalu kartu per item dengan badge, info due, dan tombol aksi sesuai status |
| **Form master data** | Sites/Regions/Units/… `Create`/`Edit` + `Form.tsx` bersama | Satu `Form.tsx` dipakai Create dan Edit. `useForm` Inertia. Error di bawah field |
| **Bottom sheet mobile** | Tugas Saya (selesaikan item) | `fixed inset-0 … items-end` di HP, berubah jadi dialog tengah mulai `sm` |
| **Halaman 403** | `Errors/Forbidden` | Dirender otomatis untuk 403 pada request Inertia |

### 4.3 Pola filter (halaman daftar)

Dipakai di Perintah Kerja, Daftar Kerja, dan Antrian Persetujuan. Komponennya di `resources/js/Components/FilterControls.tsx`.

| Aturan | Detail |
|---|---|
| **Langsung berlaku** | Select, combobox, dan checkbox menerapkan filter saat diubah (`useApplyOnChange`). Pencarian menunggu 300 ms setelah berhenti mengetik (`useDebouncedApply`). Tidak ada tombol "Cari"/"Terapkan". Enter di kolom cari tetap menerapkan langsung |
| **URL = sumber kebenaran** | Filter dikirim lewat `router.get(..., { preserveState, preserveScroll, replace })`, sehingga URL bisa dibagikan dan tombol back tidak menumpuk riwayat |
| **Filter aktif terlihat** | `ActiveFilterChips` menampilkan setiap filter non-default sebagai chip dengan tombol ×. "Hapus semua" muncul bila ada lebih dari satu chip. Urutan (sort) bukan filter, jadi tidak tampil sebagai chip |
| **Filter utama vs sekunder** | Jika filternya banyak (PK), yang sering dipakai (cari, lokasi, urutan) tetap terlihat. Sisanya masuk panel yang dibuka lewat `FilterToggleButton`, yang menampilkan jumlah filter sekunder aktif. Panel otomatis terbuka bila halaman dibuka dengan filter sekunder aktif |
| **Lebar aman** | Grid filter memakai `grid-cols-1` (= `minmax(0,1fr)`) dan trigger Select `w-full min-w-0`, supaya label panjang terpotong, bukan melebarkan form. Grid berisi kontrol beda tinggi memakai `items-center` |
| **Hasil terlihat** | Jumlah hasil ada di judul kolom/bagian, mis. "Menunggu (79)" |

### 4.4 Status loading & kosong
- Empty state: teks singkat yang menjelaskan **kapan data akan muncul**, bukan hanya "Tidak ada data" (contoh di `WorkOrders/Index.tsx`).
- Bila memakai **deferred props** Inertia v2, wajib menampilkan `Skeleton`/`animate-pulse` (aturan `AGENTS.md`). Saat ini `ui/skeleton` tersedia tapi belum dipakai halaman mana pun.

## 5. Format & Copy

| Hal | Aturan |
|---|---|
| Bahasa | **Seluruh teks UI dalam Bahasa Indonesia** (keputusan 2026-11-26). Yang tetap: nama produk (Fleet Planner), nama role (Superadmin, Spv HO, Planner Area, Mekanik), dan kata serapan baku (Filter, Email, Excel). Lihat tabel istilah di bawah |
| Angka & KM | **Selalu** `value.toLocaleString('id-ID')` → `12.500` (jangan `toLocaleString()` tanpa locale). Desimal maksimal 1 digit (`maximumFractionDigits: 1`) |
| Pesan validasi | `lang/en/validation.php` berisi pesan + nama field Bahasa Indonesia (mengikuti konvensi `lang/en/auth.php`; locale `id` jatuh ke `en`). Tambahkan nama field baru di `attributes` |
| Tanggal | Data dikirim `YYYY-MM-DD`. Label bulan di server: `translatedFormat('F Y')` (locale `id`) |
| Zona waktu | `Asia/Makassar` (WITA) |
| Pesan sukses | Flash `status` dari redirect, mis. "Replace berhasil diajukan untuk approval SPV." |
| Pesan error | Validasi di bawah field (`InputError`). Error aksi lewat `errors.action` |
| Tombol | Kata kerja singkat: "Submit Replace", "Approve", "Reject", "Selesaikan", "Koreksi Tanggal Selesai" |

### 5.1 Istilah baku (Inggris → UI)

| Istilah lama | Dipakai di UI |
|---|---|
| Replace / Submit Replace | Penggantian / Ajukan Penggantian |
| Postpone | Penundaan (disetujui: Ditunda) |
| Approve / Approval / Reject | Setujui / Persetujuan / Tolak |
| Due, Due Date, Due KM | Jatuh tempo, Tanggal jatuh tempo, KM jatuh tempo |
| Overdue | Terlambat |
| Baseline | Data awal |
| Breakdown | Rusak |
| Blocked | Terhambat · Menunggu suku cadang (bila karena part) |
| Part | Suku cadang |
| Warranty | Garansi |
| High Usage / Window | Pemakaian Tinggi / Periode |
| Work Order / WO | Perintah Kerja / PK |
| Task / Trigger | Tugas / Pemicu (otomatis) |
| Site / Region | Lokasi / Wilayah |
| Edit / Create / Save / Cancel / Delete | Ubah / Tambah / Simpan / Batal / Hapus |
| Detail / Reset / Export / Import / Preview | Rincian / Hapus (filter) / Ekspor / Impor / Pratinjau |
| Log | Riwayat |

## 6. Kamus Label Status (internal → UI)

Label status di frontend diambil dari **`resources/js/lib/statusLabels.ts`** (`workOrderItemStatusLabel`, `workOrderStatusLabel`, `triggerTypeLabel`, `unitStatusLabel`, `transferStatusLabel`, `itemActionLabel`). Jangan menampilkan nilai status mentah (`{item.status}`).


| Internal | Badge Kanban (`WorkOrderController`) | Label Proyeksi |
|---|---|---|
| `on_hold` | "Belum ada tindakan" / "Menunggu jadwal mekanik" | Menunggu |
| `overdue` | "Terlambat N hari" / "Lewat N KM" (danger) | Terlambat |
| `replace`, `postpone`, `pending_create` | "Menunggu persetujuan" (info) | Penggantian / Penundaan / Menunggu Approval |
| `in_progress` | "Sedang dikerjakan" (info) / "{Mekanik} - {tanggal}" (neutral) / "Terlambat" bila lewat jatuh tempo | Sedang Dikerjakan |
| `rejected` | "Pengajuan ditolak, ajukan ulang" (rejected) | Ditolak |
| `blocked` | — | Terhambat |
| `breakdown` | "Unit rusak, belum bisa dikerjakan" (danger) | Rusak/Mogok |
| `complete` | "Selesai {tanggal}" (safe) | — |
| `postponed` | — | Ditunda |
| baseline kosong | "Data awal belum diisi" (neutral) | (dikecualikan) |

> Label badge papan PK, Daftar Kerja, dan Proyeksi masih dibentuk di controller PHP. Kamus frontend di atas dipakai untuk status yang dirender di React. Menyatukan keduanya (mis. lewat enum PHP) masih jadi pekerjaan lanjutan.

## 7. Aksesibilitas & Responsif — Checklist PR UI

- [ ] Bisa dipakai di lebar 375px tanpa scroll horizontal halaman (tabel lebar dibungkus `overflow-x-auto`)
- [ ] Semua warna punya varian `dark:` atau memakai token
- [ ] Tombol ikon punya `aria-label`/`title`. Status tidak hanya dibedakan warna (ada teks)
- [ ] Fokus terlihat (`focus-visible:ring`)
- [ ] Tombol aksi tersembunyi untuk role tanpa hak, **dan** server menolak (policy)
- [ ] Empty state menjelaskan kapan data muncul
- [ ] Angka diformat `id-ID`
- [ ] `resources/js/types/index.d.ts` di-update bila props berubah

## 8. Inkonsistensi yang Diketahui (backlog UI)

| # | Temuan | Saran |
|---|---|---|
| U1 | `WorkOrders/Show.tsx` merender seluruh halaman dalam satu baris JSX sangat panjang | Format ulang dan pecah jadi komponen (Header, ItemCard, forms) |
| U2 | WO detail memakai warna ad-hoc (`bg-indigo-50` untuk status WO, `bg-green-50` untuk Warranty) yang berbeda dari `StatusBadge` (Warranty = teal) | Ganti dengan `StatusBadge` |
| U3 | Status WO di header detail ditampilkan mentah (`open`, `in_progress`) | Pakai kamus label §6 |
| U4 | Campuran tombol Breeze dan shadcn `Button` | Migrasi bertahap ke `ui/button` |
| ~~U4 (sebagian)~~ | ~~Tombol Breeze di kartu PK, Daftar Kerja, Antrian Persetujuan~~ | **Selesai** untuk tiga halaman itu (tahap 2–3). Form aksi bersama (`WorkOrderItemActionForms`), `ConfirmDialog`, WO detail, dan halaman master data masih memakai tombol Breeze |
| ~~U5~~ | ~~Deklarasi `Figtree` sisa Breeze~~ | **Selesai** (tahap 1, 2026-11-26) |
| U6 | Token `chart-1..5` semuanya abu-abu, sehingga chart multi-seri sulit dibedakan | Definisikan palet chart kategorikal yang aman untuk kedua tema |

## 9. Arah Desain Target (referensi visual)

**Sumber:** screenshot referensi dari user (2026-11-26), berupa dashboard properti "Propertio", halaman *Maintenance → Requests* bertampilan Kanban. Referensi ini dipakai untuk **arah gaya**, bukan untuk ditiru 1:1. Simpan gambar aslinya di `docs/assets/ui-reference-kanban.png` agar bisa dirujuk tim.

### 9.1 Yang diambil dari referensi

| Elemen referensi | Kenapa berguna | Penerapan di Fleet Planner |
|---|---|---|
| Sidebar dengan **label grup** (GENERAL, SUPPORT), ikon per menu, item aktif diberi latar tint warna brand, tombol collapse | Navigasi 15+ menu lebih mudah dipindai | Grup **Operasional / Master Data / Admin**. Ikon lucide per menu. Aktif = `bg-sidebar-accent` + teks `sidebar-primary`. Collapse ke mode ikon (`w-16`) di desktop supaya Kanban dapat ruang |
| Topbar: **search global** + shortcut ⌘K, lonceng, avatar + nama + email | Cari unit lebih cepat dari mana pun | Search plat nomor / WO #. ⚠️ Butuh endpoint pencarian baru, jadi ini **fitur baru**, bukan sekadar restyle. Nama + role (bukan email) di kanan |
| Judul halaman besar + toolbar kanan: **Filter**, **toggle tampilan** (papan/daftar), CTA utama gelap | Aksi utama selalu di posisi yang sama | PK: Filter (sheet/popover berisi filter yang sekarang memenuhi layar), toggle **Papan ↔ Daftar**, CTA "Temuan Manual" (Planner) |
| Kolom Kanban dengan **garis aksen berwarna di atas**, judul + jumlah abu, latar kolom abu muda, kartu putih | Status terbaca sekilas tanpa membaca badge | Lihat pemetaan warna §9.2 |
| **Anatomi kartu**: header (identitas + ID + menu ⋯), baris info berikon, baris status, 2 tombol setara di bawah | Kepadatan informasi konsisten antar kartu | Lihat §9.3 |

### 9.2 Pemetaan warna kolom PK

Warna aksen kolom mengikuti tone `StatusBadge` agar satu warna selalu berarti hal yang sama. **Merah tidak dipakai sebagai warna kolom**, karena merah khusus untuk badge Terlambat.

| Kolom | Aksen atas | Alasan |
|---|---|---|
| Akan Datang | slate (`neutral`) | Belum perlu aksi |
| Ancang-ancang | amber (`warning`) | Mulai siapkan part |
| Menunggu | sky (`info`) | Perlu aksi Planner / Spv HO |
| Sedang Dikerjakan | violet / warna brand | Tahap aktif |
| Selesai | emerald (`safe`) | Tuntas |

### 9.3 Anatomi kartu item PK (target)

```
┌──────────────────────────────────────────┐
│ [ikon item]  KT 8404 YR          ⋯ menu │  ← plat (semibold) + menu aksi sekunder
│              BPN                        │  ← muted: lokasi (nomor PK sengaja TIDAK ditampilkan)
├──────────────────────────────────────────┤
│ Ban Depan                               │  ← item perawatan
│ ⌚ Jatuh tempo 12 Des 2026 · 45.000 KM   │  ← jatuh tempo efektif
│ [Terlambat 3 hari] [Menunggu persetujuan] [Prioritas] │  ← StatusBadge, maks 3 + "+N"
│ Unit ini juga punya 3 item lain yang perlu ditindak │  ← bila ada item aktif lain
├──────────────────────────────────────────┤
│ [ Aksi utama sesuai status      ] [ ↗ ] │  ← aksi utama + tombol ikon Rincian
└──────────────────────────────────────────┘
```

- **Ganti foto avatar dengan ikon item.** Unit tidak punya foto, dan foto orang tidak relevan. Helper bersama: `resources/js/lib/maintenanceItemIcon.ts` (flushing → `Droplets`, ban → `Disc3`, accu → `Battery`, oli → `Droplet`, greasing → `Hammer`, rem → `CircleDot`, kopling → `Cog`, v-belt → `Fan`, jok/karpet → `Armchair`, lainnya → `Wrench`). Dipakai di kartu PK dan Tugas Saya.
- **Tombol aksi utama** mengikuti status dan role, dengan urutan prioritas: *Selesaikan* → *Ajukan Penggantian* → *Ajukan Ulang …* → *Jadwalkan/Ubah Jadwal* → *Tandai Menunggu Part*. Aksi pertama yang tersedia menjadi tombol utama, sisanya masuk menu ⋯ bersama *Detail Perintah Kerja* dan *Riwayat Unit*. Item dengan baseline kosong selalu menampilkan *Isi data awal*. Unit breakdown tidak menampilkan aksi, hanya pesan kunci.
- **Badge** maksimal 3, sisanya digabung jadi "+N" (daftar lengkap di `title`). Badge Prioritas diletakkan paling akhir.
- **Form aksi di dalam kartu** memakai prop `stacked` (`ReplaceForm`, `PostponeForm`, `CompleteItemForm`), karena breakpoint viewport tidak mencerminkan lebar kartu.
- **Status implementasi:** ✅ tahap 2 (2026-11-26), di `resources/js/Pages/WorkOrders/Index.tsx`.
- **Jangan salin tombol "Message".** Aplikasi tidak punya fitur chat.

### 9.4 Risiko & keputusan yang perlu diambil

| # | Isu | Rekomendasi |
|---|---|---|
| R1 | **Warna brand belum resmi.** Tahap 1 memakai token sementara `--brand` (biru-indigo, hue 264). Ungu di referensi adalah brand Propertio, bukan NAJ | Begitu warna resmi NAJ ada, ganti 4 variabel `--brand*` di `app.css`. Jangan memakai ungu hanya karena referensi |
| R2 | **5 kolom tidak muat di laptop.** Di layar 1366px dengan sidebar 288px, tiap kolom sekitar 200px, sehingga teks plat dan item terpotong | Lebar kolom minimum ±280px + scroll horizontal, sidebar bisa di-collapse, dan kolom pratinjau (Akan Datang, Ancang-ancang) bisa disembunyikan lewat toggle |
| R3 | **Kartu tinggi (±230px) × ratusan item** membuat kolom sangat panjang dan render berat | Varian kartu **compact** (1–2 baris) sebagai default untuk Akan Datang/Selesai, batasi item per kolom + "Muat lagi" (Inertia v2 *infinite scroll / merge props*) |
| R4 | **Badge status di referensi sangat kecil** (±10px, kontras rendah) | Tetap `text-xs` minimal dengan kontras tone `StatusBadge` yang sudah ada |
| R5 | **Garis warna saja tidak cukup** sebagai pembeda status (buta warna) | Judul kolom tetap ditulis, dan badge tetap memuat teks |
| R6 | **Mobile**: Kanban 5 kolom tidak cocok untuk layar HP | Di bawah `md`, papan berubah menjadi **tab bersegmen per kolom** dengan daftar kartu vertikal. Mekanik tetap memakai Tugas Saya |
| R7 | Restyle menyentuh banyak halaman | Urutan bertahap: (1) ✅ token brand + sidebar/topbar (2026-11-26), (2) ✅ kartu & kolom PK (2026-11-26), (3) ✅ Daftar Kerja/Antrian Persetujuan memakai kartu atau tabel yang sama (2026-11-26), (4) bersihkan backlog §8 |

### 9.5 Checklist penerimaan desain PK baru

- [ ] Semua warna lewat token atau `StatusBadge`, berfungsi di tema gelap
- [x] Laptop 1366×768: kartu terbaca tanpa teks plat terpotong (kolom scroll horizontal)
- [x] HP 375px: papan tampil sebagai chip per kolom, tanpa scroll horizontal halaman
- [ ] Tombol aksi utama di kartu sama dengan aksi yang diizinkan server untuk role tersebut
- [x] Empty state per kolom tetap ada (teks yang sekarang dipakai ulang)
- [ ] Performa: kolom dengan 200 item tetap responsif. Pagination sudah ada, varian kartu compact belum dibuat
