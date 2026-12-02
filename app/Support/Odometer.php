<?php

namespace App\Support;

/**
 * Batas pembacaan odometer: speedometer kendaraan menampilkan maksimal 6 digit.
 */
class Odometer
{
    public const MAX = 999999;

    /**
     * Aturan validasi tambahan untuk isian pembacaan odometer.
     *
     * @return array<int, string>
     */
    public static function rules(): array
    {
        return ['max:'.self::MAX];
    }
}
