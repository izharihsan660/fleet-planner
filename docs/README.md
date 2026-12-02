# Dokumentasi Fleet Maintenance Planner

Indeks dokumen produk dan teknis. Semua dokumen di folder ini disusun dari **kode** per 2026-11-26 (`main` commit `8e0256c` + perubahan baseline KM `NULL` yang belum di-commit).

| Dokumen | Untuk siapa | Isi |
|---|---|---|
| [PRD.md](PRD.md) | Bisnis, PM, Spv HO | Masalah, tujuan, role, fitur F1–F14, metrik (usulan), beda dengan FSD, pertanyaan terbuka |
| [TRD.md](TRD.md) | Developer | Stack, arsitektur, ERD, otorisasi + matriks akses, peta service, aturan teknis kritis, background job, utang teknis |
| [Glosarium-Aturan-Bisnis.md](Glosarium-Aturan-Bisnis.md) | Semua | Istilah, rumus due/proyeksi/High Usage/breakdown, threshold, state machine status item & WO |
| [UI-UX-Reference.md](UI-UX-Reference.md) | Developer frontend, desainer | Prinsip, token warna, tema, tone status, layout, navigasi per role, komponen, copy, checklist PR UI, **arah desain target dari referensi visual (§9)** |
| [Runbook-Ops.md](Runbook-Ops.md) | Operator / developer on-call | Scheduler & queue, katalog 19 artisan command (mode default!), prosedur perbaikan data |

## Dokumen lama di root

| File | Status |
|---|---|
| [`../FSD_Fleet_Maintenance_Planner_1.md`](../FSD_Fleet_Maintenance_Planner_1.md) | Draft Juni 2026. Sebagian sudah usang, dan perbedaannya ada di [PRD §8](PRD.md#8-perbedaan-dengan-fsd-awal-perlu-dikonfirmasi-bisnis) |
| [`../PROJECT_CONTEXT_1.md`](../PROJECT_CONTEXT_1.md) | Konteks awal. Path `~/Herd/...` dan "6 role" sudah tidak berlaku |
| [`../DEPLOYMENT.md`](../DEPLOYMENT.md) | Masih berlaku untuk deploy VPS |
| [`../AGENTS.md`](../AGENTS.md) | Aturan coding untuk agent/developer (Laravel Boost) |

## Aturan pemeliharaan

1. **Kode adalah sumber kebenaran.** Bila dokumen berbeda dengan kode, perbaiki dokumen dalam PR yang sama dengan perubahan kodenya.
2. Perubahan status, rumus, atau threshold → update [Glosarium](Glosarium-Aturan-Bisnis.md).
3. Menu, role, atau komponen baru → update [UI/UX Reference §3–4](UI-UX-Reference.md) dan matriks akses di [TRD §5](TRD.md#5-otorisasi).
4. Command artisan baru → tambahkan ke [Runbook §3](Runbook-Ops.md#3-katalog-command) beserta mode default-nya.
5. Tandai klaim yang belum diverifikasi dengan **[Medium/Low Confidence]** atau **"Perlu verifikasi"**.
