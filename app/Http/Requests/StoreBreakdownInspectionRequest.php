<?php

namespace App\Http\Requests;

use App\Models\UnitPlanning;
use App\Support\Odometer;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Validator;

class StoreBreakdownInspectionRequest extends FormRequest
{
    /**
     * Determine if the user is authorized to make this request.
     */
    public function authorize(): bool
    {
        return true;
    }

    /**
     * Get the validation rules that apply to the request.
     *
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        return [
            'unit_planning_id' => ['required', 'integer', 'exists:unit_plannings,id'],
            'replaced' => ['sometimes', 'boolean'],
            'completed_odo' => ['exclude_if:replaced,false', 'required', 'integer', 'min:0', ...Odometer::rules()],
        ];
    }

    /**
     * Penggantian tidak boleh tercatat di KM yang lebih kecil dari
     * penggantian sebelumnya.
     *
     * @return array<int, callable(Validator): void>
     */
    public function after(): array
    {
        return [function (Validator $validator): void {
            if (! $this->isReplaced() || $validator->errors()->hasAny(['unit_planning_id', 'completed_odo'])) {
                return;
            }

            $lastDoneKm = UnitPlanning::query()->whereKey($this->integer('unit_planning_id'))->value('last_done_km');

            if ($lastDoneKm !== null && $this->integer('completed_odo') < (int) $lastDoneKm) {
                $validator->errors()->add('completed_odo', sprintf(
                    'KM penggantian tidak boleh lebih kecil dari penggantian sebelumnya (%s).',
                    number_format((int) $lastDoneKm, 0, ',', '.'),
                ));
            }
        }];
    }

    /**
     * Tanpa field `replaced`, inspeksi dianggap mencatat penggantian
     * (perilaku lama form ini).
     */
    public function isReplaced(): bool
    {
        return ! $this->has('replaced') || $this->boolean('replaced');
    }
}
