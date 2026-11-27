<?php

namespace App\Http\Requests;

use App\Enums\VehicleCategory;
use App\Models\Unit;
use App\Support\Odometer;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class StoreUnitRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->can('create', Unit::class) ?? false;
    }

    public function rules(): array
    {
        return [
            'site_id' => ['required', 'exists:sites,id'],
            'customer' => ['required', 'string', 'max:255'],
            'current_plate' => ['required', 'string', 'max:255', Rule::unique('units', 'current_plate')],
            'type' => ['required', 'string', 'max:255'],
            'brand' => ['required', 'string', 'max:255'],
            'vehicle_category' => ['required', Rule::in(array_column(VehicleCategory::cases(), 'value'))],
            'year' => ['required', 'integer', 'min:1900', 'max:'.(now()->year + 1)],
            'current_odo' => ['nullable', 'integer', 'min:0', ...Odometer::rules()],
            'status' => ['required', 'string', Rule::in(['active', 'inactive'])],
        ];
    }
}
