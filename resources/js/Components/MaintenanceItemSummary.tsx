import StatusBadge from '@/Components/StatusBadge';
import { Button } from '@/Components/ui/button';
import { maintenanceItemIcon } from '@/lib/maintenanceItemIcon';
import { cn } from '@/lib/utils';
import { BoardItemBadge } from '@/types';
import { CalendarClock } from 'lucide-react';
import { ReactNode } from 'react';

/**
 * Potongan tampilan item perawatan yang dipakai bersama oleh papan Perintah Kerja,
 * Daftar Kerja, dan Antrian Approval supaya ketiganya terbaca sama.
 * Lihat docs/UI-UX-Reference.md §9.3.
 */

export const MAX_VISIBLE_BADGES = 3;

export function formatKm(value: number | null): string | null {
    return value === null ? null : `${value.toLocaleString('id-ID')} KM`;
}

export function dueSummary(dueDate: string | null, dueKm: number | null): string {
    const parts = [dueDate, formatKm(dueKm)].filter(Boolean);

    return parts.length > 0 ? `Jatuh tempo ${parts.join(' · ')}` : 'Jatuh tempo belum dihitung';
}

export function ItemIcon({ itemName, className }: { itemName: string; className?: string }) {
    const Icon = maintenanceItemIcon(itemName);

    return (
        <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground', className)} aria-hidden="true">
            <Icon className="size-[18px]" />
        </span>
    );
}

export function ItemHeading({ itemName, plate, subtitle, menu }: { itemName: string; plate: string; subtitle: string; menu?: ReactNode }) {
    return (
        <div className="flex items-start gap-3">
            <ItemIcon itemName={itemName} />
            <div className="min-w-0 flex-1">
                <p className="truncate font-semibold leading-tight text-foreground" title={plate}>{plate}</p>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">{subtitle || '-'}</p>
            </div>
            {menu}
        </div>
    );
}

export function ItemFacts({ itemName, dueText }: { itemName: string; dueText: string }) {
    return (
        <div className="space-y-1.5 text-sm">
            <p className="font-medium text-foreground">{itemName}</p>
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <CalendarClock className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{dueText}</span>
            </p>
        </div>
    );
}

export function BadgeRow({ badges, max = MAX_VISIBLE_BADGES }: { badges: BoardItemBadge[]; max?: number }) {
    if (badges.length === 0) {
        return null;
    }

    const visibleBadges = badges.slice(0, max);
    const hiddenBadges = badges.slice(max);

    return (
        <div className="flex flex-wrap gap-1.5">
            {visibleBadges.map((badge) => <StatusBadge key={badge.key} tone={badge.tone} className="h-auto max-w-full whitespace-normal text-left">{badge.label}</StatusBadge>)}
            {hiddenBadges.length > 0 && (
                <StatusBadge tone="neutral" className="cursor-help">
                    <span title={hiddenBadges.map((badge) => badge.label).join(', ')}>+{hiddenBadges.length}</span>
                </StatusBadge>
            )}
        </div>
    );
}

/**
 * Bar pilihan untuk aksi massal. Menempel di bawah area konten (sticky, bukan fixed)
 * supaya tidak menutupi sidebar dan tidak butuh spacer.
 */
export function SelectionBar({ summary, hint, continueLabel, onContinue, onClear }: { summary: string; hint: string; continueLabel: string; onContinue: () => void; onClear: () => void }) {
    return (
        <div className="sticky bottom-0 z-20 -mx-4 border-t bg-background/95 px-4 py-3 shadow-[0_-8px_24px_-12px_rgb(0_0_0/0.25)] backdrop-blur supports-[backdrop-filter]:bg-background/80 sm:mx-0 sm:rounded-xl sm:border">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                    <p className="font-semibold text-foreground">{summary}</p>
                    <p className="text-xs text-muted-foreground">{hint}</p>
                </div>
                <div className="flex gap-2">
                    <Button type="button" variant="outline" onClick={onClear}>Batal pilih</Button>
                    <Button type="button" onClick={onContinue}>{continueLabel}</Button>
                </div>
            </div>
        </div>
    );
}
