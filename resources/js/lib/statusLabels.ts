/**
 * Kamus label status internal → teks yang dilihat pengguna (Bahasa Indonesia).
 * Satu sumber untuk semua halaman; lihat docs/UI-UX-Reference.md §6.
 */

const workOrderItemStatusLabels: Record<string, string> = {
    on_hold: 'Menunggu',
    overdue: 'Terlambat',
    pending_create: 'Menunggu Persetujuan',
    replace: 'Penggantian Diajukan',
    postpone: 'Penundaan Diajukan',
    in_progress: 'Sedang Dikerjakan',
    blocked: 'Terhambat',
    breakdown: 'Rusak',
    rejected: 'Ditolak',
    complete: 'Selesai',
    postponed: 'Ditunda',
    cancelled: 'Dibatalkan',
};

const workOrderStatusLabels: Record<string, string> = {
    open: 'Terbuka',
    in_progress: 'Sedang Dikerjakan',
    complete: 'Selesai',
    cancelled: 'Dibatalkan',
};

const triggerTypeLabels: Record<string, string> = {
    normal: 'Otomatis',
    high_usage: 'Pemakaian Tinggi',
    manual: 'Temuan Manual',
    breakdown: 'Unit Rusak',
};

const unitStatusLabels: Record<string, string> = {
    active: 'Aktif',
    inactive: 'Nonaktif',
    breakdown: 'Rusak',
};

const itemActionLabels: Record<string, string> = {
    replace: 'Penggantian',
    postpone: 'Penundaan',
    blocked: 'Terhambat',
    breakdown: 'Rusak',
    create_task: 'Buat Tugas',
};

const humanize = (value: string): string => value.replace(/_/g, ' ');

export const workOrderItemStatusLabel = (status: string | null | undefined): string => (status ? workOrderItemStatusLabels[status] ?? humanize(status) : '-');
export const workOrderStatusLabel = (status: string | null | undefined): string => (status ? workOrderStatusLabels[status] ?? humanize(status) : '-');
export const triggerTypeLabel = (triggerType: string | null | undefined): string => (triggerType ? triggerTypeLabels[triggerType] ?? humanize(triggerType) : '-');
export const unitStatusLabel = (status: string | null | undefined): string => (status ? unitStatusLabels[status] ?? humanize(status) : '-');
export const itemActionLabel = (action: string | null | undefined): string => (action ? itemActionLabels[action] ?? humanize(action) : '-');

const transferStatusLabels: Record<string, string> = {
    pending: 'Menunggu Persetujuan',
    approved: 'Disetujui',
    rejected: 'Ditolak',
};

export const transferStatusLabel = (status: string | null | undefined): string => (status ? transferStatusLabels[status] ?? humanize(status) : '-');
