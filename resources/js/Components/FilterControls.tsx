import { Button } from '@/Components/ui/button';
import { SlidersHorizontal, X } from 'lucide-react';
import { DependencyList, useEffect, useRef } from 'react';

/**
 * Pola filter bersama untuk halaman daftar (Perintah Kerja, Daftar Kerja, Antrian Approval):
 * filter langsung berlaku saat diubah, filter yang aktif terlihat sebagai chip yang bisa
 * dihapus satu per satu, dan ada satu tombol untuk mereset semuanya.
 * Lihat docs/UI-UX-Reference.md §4.3.
 */

export type ActiveFilter = {
    key: string;
    label: string;
    onRemove: () => void;
};

export function ActiveFilterChips({ filters, onReset }: { filters: ActiveFilter[]; onReset: () => void }) {
    if (filters.length === 0) {
        return null;
    }

    return (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter aktif">
            <span className="text-xs text-muted-foreground">Filter aktif:</span>
            {filters.map((filter) => (
                <span key={filter.key} className="inline-flex max-w-full items-center gap-1 rounded-full border bg-muted/60 py-0.5 pr-1 pl-2.5 text-xs text-foreground">
                    <span className="truncate">{filter.label}</span>
                    <button
                        type="button"
                        onClick={filter.onRemove}
                        aria-label={`Hapus filter ${filter.label}`}
                        className="rounded-full p-0.5 text-muted-foreground transition hover:bg-background hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    >
                        <X className="size-3" aria-hidden="true" />
                    </button>
                </span>
            ))}
            {filters.length > 1 && (
                <Button type="button" variant="link" size="sm" className="h-auto px-1 text-xs" onClick={onReset}>
                    Reset semua
                </Button>
            )}
        </div>
    );
}

export function FilterToggleButton({ open, activeCount, controls, onToggle }: { open: boolean; activeCount: number; controls: string; onToggle: () => void }) {
    return (
        <Button type="button" variant="outline" aria-expanded={open} aria-controls={controls} onClick={onToggle}>
            <SlidersHorizontal />
            Filter
            {activeCount > 0 && (
                <span className="min-w-4 rounded-full bg-brand px-1.5 text-center text-[11px] font-semibold leading-4 text-brand-foreground tabular-nums" aria-label={`${activeCount} filter aktif`}>
                    {activeCount}
                </span>
            )}
        </Button>
    );
}

/**
 * Menjalankan `apply` setiap kali salah satu dependensi berubah, tapi tidak pada render
 * pertama (nilai awal sudah berasal dari server).
 */
export function useApplyOnChange(apply: () => void, dependencies: DependencyList): void {
    const isFirstRender = useRef(true);

    useEffect(() => {
        if (isFirstRender.current) {
            isFirstRender.current = false;

            return;
        }

        apply();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, dependencies);
}

/**
 * Seperti useApplyOnChange, tetapi menunggu pengguna berhenti mengetik dulu.
 */
export function useDebouncedApply(apply: () => void, value: string, delayMs = 300): void {
    const lastAppliedValue = useRef(value);

    useEffect(() => {
        if (value === lastAppliedValue.current) {
            return;
        }

        const timer = window.setTimeout(() => {
            lastAppliedValue.current = value;
            apply();
        }, delayMs);

        return () => window.clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [value]);
}
