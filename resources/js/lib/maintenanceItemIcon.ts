import { Armchair, Battery, CircleDot, Cog, Disc3, Droplet, Droplets, Fan, Hammer, LucideIcon, Wrench } from 'lucide-react';

/**
 * Ikon per item perawatan, dicocokkan dari nama item (20 item standar).
 * Urutan pengecekan penting: "flushing rem" harus jatuh ke Droplets, bukan ke rem.
 */
const iconRules: Array<{ keywords: string[]; icon: LucideIcon }> = [
    { keywords: ['flushing'], icon: Droplets },
    { keywords: ['ban', 'tire'], icon: Disc3 },
    { keywords: ['accu', 'battery', 'aki'], icon: Battery },
    { keywords: ['oli', 'oil'], icon: Droplet },
    { keywords: ['greasing', 'gemuk'], icon: Hammer },
    { keywords: ['brake', 'rem'], icon: CircleDot },
    { keywords: ['kopling', 'clutch'], icon: Cog },
    { keywords: ['v-belt', 'belt'], icon: Fan },
    { keywords: ['jok', 'karpet'], icon: Armchair },
];

export function maintenanceItemIcon(itemName: string): LucideIcon {
    const normalizedName = itemName.toLowerCase();

    return iconRules.find((rule) => rule.keywords.some((keyword) => normalizedName.includes(keyword)))?.icon ?? Wrench;
}
