<?php

namespace App\Http\Requests;

use App\Enums\UserRole;
use App\Models\WorkOrder;
use App\Models\WorkOrderItem;
use App\Support\Odometer;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Support\Facades\Gate;

class CompleteBaselineWorkOrderItemRequest extends FormRequest
{
    /**
     * Determine if the user is authorized to make this request.
     */
    public function authorize(): bool
    {
        $user = $this->user();
        $workOrder = $this->route('wo');
        $item = $this->route('item');

        return $user !== null
            && $workOrder instanceof WorkOrder
            && $item instanceof WorkOrderItem
            && $item->work_order_id === $workOrder->id
            && $user->isOneOf([UserRole::Superadmin, UserRole::PlannerArea, UserRole::SpvHo])
            && Gate::forUser($user)->allows('view', $workOrder);
    }

    /**
     * Get the validation rules that apply to the request.
     *
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        // Riwayat penggantian sebelumnya opsional: siklus berikutnya dihitung
        // dari penyelesaian sekarang. Kalau riwayat diisi, penyelesaian tetap
        // tidak boleh lebih awal/lebih kecil dari riwayat itu.
        $completedOdoRules = ['required', 'integer', 'min:0', ...Odometer::rules()];
        $completedDateRules = ['required', 'date', 'before_or_equal:today'];

        if ($this->filled('last_done_km')) {
            $completedOdoRules[] = 'gte:last_done_km';
        }

        if ($this->filled('last_done_date')) {
            $completedDateRules[] = 'after_or_equal:last_done_date';
        }

        return [
            'last_done_km' => ['nullable', 'integer', 'min:0', ...Odometer::rules()],
            'last_done_date' => ['nullable', 'date', 'before_or_equal:today'],
            'completed_odo' => $completedOdoRules,
            'completed_date' => $completedDateRules,
            'notes' => ['nullable', 'string'],
        ];
    }
}
