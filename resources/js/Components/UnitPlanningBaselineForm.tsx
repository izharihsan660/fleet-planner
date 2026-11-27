import InputError from '@/Components/InputError';
import PrimaryButton from '@/Components/PrimaryButton';
import SecondaryButton from '@/Components/SecondaryButton';
import { Input } from '@/Components/ui/input';
import { Label } from '@/Components/ui/label';
import { useServerToday } from '@/lib/serverDate';
import { useForm } from '@inertiajs/react';
import { FormEvent } from 'react';

type UnitPlanningBaselineFormProps = {
    unitId: number;
    unitPlanningId: number;
    onCancel?: () => void;
    onSuccess?: () => void;
};

type UnitPlanningBaselineFormData = {
    next_due_date: string;
};

/**
 * Riwayat penggantian sering tidak diketahui, jadi form ini cukup menanyakan
 * kapan item diganti berikutnya. Tanggal terakhir diganti diestimasi dari
 * interval; jadwal KM baru berlaku setelah penggantian pertama dicatat.
 */
export default function UnitPlanningBaselineForm({ unitId, unitPlanningId, onCancel, onSuccess }: UnitPlanningBaselineFormProps) {
    const today = useServerToday();
    const form = useForm<UnitPlanningBaselineFormData>({ next_due_date: '' });

    const submit = (event: FormEvent) => {
        event.preventDefault();

        if (form.data.next_due_date === '') {
            form.setError('next_due_date', 'Isi kapan item ini diganti berikutnya.');

            return;
        }

        form.patch(route('units.plannings.baseline.update', [unitId, unitPlanningId]), {
            preserveScroll: true,
            onSuccess: () => {
                form.reset();
                onSuccess?.();
            },
        });
    };

    return (
        <form onSubmit={submit} className="mt-4 grid gap-3 border-t border-border pt-4 sm:max-w-md">
            <div className="space-y-2">
                <Label htmlFor={`next-due-date-${unitPlanningId}`}>Ganti berikutnya kapan?</Label>
                <Input
                    id={`next-due-date-${unitPlanningId}`}
                    type="date"
                    min={today}
                    value={form.data.next_due_date}
                    onChange={(event) => {
                        form.setData('next_due_date', event.target.value);
                        form.clearErrors('next_due_date');
                    }}
                    aria-invalid={Boolean(form.errors.next_due_date)}
                />
                <InputError message={form.errors.next_due_date} />
                <p className="text-xs text-muted-foreground">Jatuh tempo memakai tanggal ini. Jadwal KM mulai berlaku setelah penggantian pertama dicatat dengan KM.</p>
            </div>
            <div className="flex flex-wrap gap-2">
                <PrimaryButton disabled={form.processing}>Simpan Jadwal</PrimaryButton>
                {onCancel && <SecondaryButton type="button" onClick={onCancel}>Batal</SecondaryButton>}
            </div>
        </form>
    );
}
