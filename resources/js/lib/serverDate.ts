import { usePage } from '@inertiajs/react';

/**
 * Tanggal hari ini menurut jam perangkat (YYYY-MM-DD). Hanya cadangan kalau
 * props `today` dari server tidak ada.
 */
export const localToday = (): string => {
    const now = new Date();

    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

/**
 * Tanggal hari ini menurut zona waktu aplikasi (APP_TIMEZONE). Validasi
 * "tidak boleh setelah hari ini" dan batas mundur dihitung di server, jadi
 * nilai bawaan form harus memakai tanggal yang sama. `toISOString()` memakai
 * UTC dan membuat tanggal jatuh ke kemarin pada dini hari WIB/WITA.
 */
export function useServerToday(): string {
    const today = (usePage().props as { today?: string }).today;

    return today ?? localToday();
}

/**
 * Selisih hari antara dua tanggal YYYY-MM-DD (from → to), tidak pernah negatif.
 */
export const daysBetween = (from: string, to: string): number => {
    if (!from || !to) {
        return 0;
    }

    const diff = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);

    return Number.isNaN(diff) ? 0 : Math.max(0, diff);
};
