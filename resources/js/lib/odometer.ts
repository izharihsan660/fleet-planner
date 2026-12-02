/**
 * Speedometer kendaraan menampilkan maksimal 6 digit. Batas yang sama
 * divalidasi ulang di server (App\Support\Odometer::MAX).
 */
export const MAX_ODOMETER = 999999;
export const MAX_ODOMETER_DIGITS = 6;

/**
 * Ambil hanya angka dan potong ke 6 digit, untuk isian KM yang disimpan
 * sebagai teks.
 */
export const limitOdometerInput = (value: string): string => value.replace(/\D/g, '').slice(0, MAX_ODOMETER_DIGITS);
