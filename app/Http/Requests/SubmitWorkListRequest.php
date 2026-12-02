<?php

namespace App\Http\Requests;

use App\Enums\UserRole;
use App\Models\User;
use App\Models\WorkOrderItem;
use Carbon\CarbonImmutable;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Validator;

class SubmitWorkListRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->isOneOf([UserRole::Superadmin, UserRole::PlannerArea]) ?? false;
    }

    /**
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        return [
            'groups' => ['required', 'array', 'min:1'],
            'groups.*.site_id' => ['required', 'integer', Rule::exists('sites', 'id')],
            'groups.*.action' => ['required', 'string', Rule::in(['replace', 'postpone', 'blocked'])],
            'groups.*.item_ids' => ['required', 'array', 'min:1'],
            'groups.*.item_ids.*' => ['required', 'integer', 'distinct', Rule::exists('work_order_items', 'id')],
            'groups.*.assigned_mechanic_id' => ['nullable', 'integer', Rule::exists('users', 'id')->where('role', UserRole::Mekanik->value)],
            'groups.*.scheduled_date' => ['nullable', 'date'],
            'groups.*.reason' => ['nullable', 'string', 'max:1000'],
            'groups.*.postpone_km' => ['nullable', 'integer', 'min:1', 'max:1000000'],
        ];
    }

    /**
     * @return array<int, callable(Validator): void>
     */
    public function after(): array
    {
        return [
            function (Validator $validator): void {
                foreach ((array) $this->input('groups', []) as $index => $group) {
                    if (! is_array($group)) {
                        continue;
                    }

                    $action = $group['action'] ?? null;

                    if ($action === 'postpone' || $action === 'blocked') {
                        $this->validateReason($validator, $index, $group, $action);
                    }

                    if ($action === 'postpone') {
                        $this->validatePostpone($validator, $index, $group);

                        continue;
                    }

                    if ($action !== 'replace') {
                        continue;
                    }

                    if (blank($group['scheduled_date'] ?? null)) {
                        $validator->errors()->add("groups.{$index}.scheduled_date", 'Pilih tanggal rencana penggantian.');
                    }

                    if (blank($group['assigned_mechanic_id'] ?? null)) {
                        $validator->errors()->add("groups.{$index}.assigned_mechanic_id", 'Pilih mekanik untuk Ajukan Ganti.');

                        continue;
                    }

                    $mechanicMatchesSite = User::query()
                        ->whereKey($group['assigned_mechanic_id'])
                        ->where('role', UserRole::Mekanik->value)
                        ->where('site_id', $group['site_id'] ?? null)
                        ->exists();

                    if (! $mechanicMatchesSite) {
                        $validator->errors()->add("groups.{$index}.assigned_mechanic_id", 'Mekanik harus sesuai dengan lokasi yang dipilih.');
                    }
                }
            },
        ];
    }

    /**
     * Penundaan dan Blokir dari Daftar Kerja memakai aturan yang sama dengan
     * form di halaman Rincian PK: alasan wajib diisi.
     *
     * @param  array<string, mixed>  $group
     */
    private function validateReason(Validator $validator, int|string $index, array $group, string $action): void
    {
        if (filled(trim((string) ($group['reason'] ?? '')))) {
            return;
        }

        $validator->errors()->add("groups.{$index}.reason", $action === 'postpone'
            ? 'Isi alasan penundaan.'
            : 'Isi alasan item terhambat.');
    }

    /**
     * Tanggal jatuh tempo baru tidak boleh di masa lalu, dan item yang
     * jatuh temponya dihitung dari KM wajib diberi tambahan KM supaya tidak
     * langsung terlambat lagi setelah penundaan disetujui.
     *
     * @param  array<string, mixed>  $group
     */
    private function validatePostpone(Validator $validator, int|string $index, array $group): void
    {
        $scheduledDate = $group['scheduled_date'] ?? null;

        if (blank($scheduledDate)) {
            $validator->errors()->add("groups.{$index}.scheduled_date", 'Pilih tanggal jatuh tempo baru.');
        } elseif (strtotime((string) $scheduledDate) !== false && CarbonImmutable::parse((string) $scheduledDate)->startOfDay()->lt(CarbonImmutable::today())) {
            $validator->errors()->add("groups.{$index}.scheduled_date", 'Tanggal jatuh tempo baru tidak boleh sebelum hari ini.');
        }

        if (filled($group['postpone_km'] ?? null)) {
            return;
        }

        $itemIds = array_filter((array) ($group['item_ids'] ?? []), 'is_numeric');
        $hasKmBasedItem = WorkOrderItem::query()
            ->whereKey($itemIds)
            ->with('unitPlanning')
            ->get()
            ->contains(fn (WorkOrderItem $item): bool => $item->unitPlanning?->isDueByKm() ?? false);

        if ($hasKmBasedItem) {
            $validator->errors()->add("groups.{$index}.postpone_km", 'Isi berapa KM item ditunda.');
        }
    }
}
