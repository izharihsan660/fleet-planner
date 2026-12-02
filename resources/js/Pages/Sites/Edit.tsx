import AuthenticatedLayout from '@/Layouts/AuthenticatedLayout';
import { PageProps, Region, Site } from '@/types';
import { Head } from '@inertiajs/react';
import Form from './Form';

export default function Edit({ site, regions }: PageProps<{ site: Site; regions: Region[] }>) {
    return <AuthenticatedLayout header={<h2 className="text-xl font-semibold leading-tight text-foreground">Ubah Lokasi</h2>}><Head title="Ubah Lokasi" /><div className="py-10"><div className="mx-auto max-w-3xl sm:px-6 lg:px-8"><Form site={site} regions={regions} /></div></div></AuthenticatedLayout>;
}
