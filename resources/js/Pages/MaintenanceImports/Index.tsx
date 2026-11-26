import InputError from '@/Components/InputError';
import InputLabel from '@/Components/InputLabel';
import PrimaryButton from '@/Components/PrimaryButton';
import StatusBadge from '@/Components/StatusBadge';
import { Card, CardContent } from '@/Components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/Components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/Components/ui/table';
import AuthenticatedLayout from '@/Layouts/AuthenticatedLayout';
import { PageProps } from '@/types';
import { Head, router, useForm } from '@inertiajs/react';
import { FormEvent } from 'react';

type MaintenanceImport = { id: number; type: string; status: string; original_filename: string | null; total_rows: number; success_rows: number; failed_rows: number; estimated_rows: number; created_at: string; finished_at: string | null; summary?: Record<string, unknown> | null };
type PreviewRow = { line: number; valid: boolean; errors: string[]; is_estimated: boolean; is_excluded: boolean; excluded_reason: string | null; data: Record<string, string> };
type Preview = { type: 'units' | 'unit_plannings'; path: string; original_filename: string; total_rows: number; valid_rows: number; invalid_rows: number; estimated_rows: number; excluded_rows: number; rows: PreviewRow[] };

const importTypeLabels: Record<string, string> = { units: 'Unit', unit_plannings: 'Rencana Perawatan Unit' };
const importStatusLabels: Record<string, string> = { processing: 'Diproses', finished: 'Selesai', failed: 'Gagal' };

export default function Index({ imports, preview }: PageProps<{ imports: MaintenanceImport[]; preview?: Preview }>) {
    const form = useForm<{ type: 'units' | 'unit_plannings'; file: File | null }>({ type: 'units', file: null });
    const submitPreview = (event: FormEvent) => { event.preventDefault(); form.post(route('maintenance-imports.preview'), { forceFormData: true }); };
    const commit = () => preview && router.post(route('maintenance-imports.commit'), { type: preview.type, path: preview.path, original_filename: preview.original_filename });

    return (
        <AuthenticatedLayout header={<h2 className="text-xl font-semibold leading-tight text-foreground">Impor Data yang Sudah Ada</h2>}>
            <Head title="Impor Data yang Sudah Ada" />
            <div className="py-10">
                <div className="mx-auto max-w-7xl space-y-6 sm:px-6 lg:px-8">
                    <Card>
                        <CardContent>
                            <form onSubmit={submitPreview} className="space-y-6">
                                <div className="grid gap-6 sm:grid-cols-2">
                                    <div className="space-y-2">
                                        <InputLabel value="Jenis Impor" />
                                        <Select value={form.data.type} onValueChange={(value) => form.setData('type', value as 'units' | 'unit_plannings')}>
                                            <SelectTrigger><SelectValue /></SelectTrigger>
                                            <SelectContent>
                                                <SelectItem value="units">Impor Unit</SelectItem>
                                                <SelectItem value="unit_plannings">Impor Rencana Perawatan Unit</SelectItem>
                                            </SelectContent>
                                        </Select>
                                        <InputError message={form.errors.type} />
                                    </div>
                                    <div className="space-y-2">
                                        <InputLabel value="File CSV / Excel" />
                                        <input
                                            type="file"
                                            accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                                            onChange={(event) => form.setData('file', event.target.files?.[0] ?? null)}
                                            className="block w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground file:text-foreground dark:bg-input/30"
                                        />
                                        <InputError message={form.errors.file} />
                                    </div>
                                </div>
                                <PrimaryButton disabled={form.processing}>Pratinjau File</PrimaryButton>
                            </form>
                        </CardContent>
                    </Card>

                    {preview && (
                        <Card>
                            <CardContent>
                                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                                    <div>
                                        <h3 className="text-lg font-semibold text-foreground">Preview {preview.original_filename}</h3>
                                        <p className="text-sm text-muted-foreground">
                                            Total {preview.total_rows} baris, valid {preview.valid_rows}, gagal {preview.invalid_rows}, estimated {preview.estimated_rows}, tidak berlaku {preview.excluded_rows}.
                                        </p>
                                    </div>
                                    <PrimaryButton onClick={commit} disabled={preview.invalid_rows > 0}>Simpan Impor</PrimaryButton>
                                </div>

                                <div className="mt-6 overflow-x-auto">
                                    <Table>
                                        <TableHeader>
                                            <TableRow><TableHead>Line</TableHead><TableHead>Status</TableHead><TableHead>Catatan</TableHead><TableHead>Data</TableHead></TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {preview.rows.map((row) => (
                                                <TableRow key={row.line}>
                                                    <TableCell>{row.line}</TableCell>
                                                    <TableCell>
                                                        <div className="flex flex-wrap gap-2">
                                                            <StatusBadge tone={row.valid ? 'safe' : 'danger'}>{row.valid ? 'Valid' : 'Invalid'}</StatusBadge>
                                                            {row.is_excluded && <StatusBadge tone="danger">Tidak Berlaku</StatusBadge>}
                                                            {row.is_estimated && <StatusBadge tone="warning">Estimated</StatusBadge>}
                                                        </div>
                                                    </TableCell>
                                                    <TableCell>{row.is_excluded ? (row.excluded_reason ?? 'Tidak Berlaku') : (row.errors.join(', ') || '-')}</TableCell>
                                                    <TableCell className="max-w-xl truncate">{JSON.stringify(row.data)}</TableCell>
                                                </TableRow>
                                            ))}
                                        </TableBody>
                                    </Table>
                                </div>
                            </CardContent>
                        </Card>
                    )}

                    <Card>
                        <CardContent>
                            <h3 className="mb-4 text-lg font-semibold text-foreground">Riwayat Impor</h3>
                            <div className="overflow-x-auto">
                                <Table>
                                    <TableHeader>
                                        <TableRow>{['ID', 'Jenis', 'Status', 'File', 'Total', 'Berhasil', 'Gagal', 'Estimasi', 'Selesai'].map((head) => <TableHead key={head}>{head}</TableHead>)}</TableRow>
                                    </TableHeader>
                                    <TableBody>
                                        {imports.map((item) => (
                                            <TableRow key={item.id}>
                                                <TableCell>{item.id}</TableCell><TableCell>{importTypeLabels[item.type] ?? item.type}</TableCell><TableCell>{importStatusLabels[item.status] ?? item.status}</TableCell><TableCell>{item.original_filename ?? '-'}</TableCell><TableCell>{item.total_rows}</TableCell><TableCell>{item.success_rows}</TableCell><TableCell>{item.failed_rows}</TableCell><TableCell>{item.estimated_rows}</TableCell><TableCell>{item.finished_at ?? '-'}</TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                            </div>
                        </CardContent>
                    </Card>
                </div>
            </div>
        </AuthenticatedLayout>
    );
}
