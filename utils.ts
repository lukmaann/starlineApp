/**
 * Formats a date string or Date object to DD/MM/YY format.
 * @param dateInput ISO date string or Date object
 * @returns Formatted date string (e.g., 28/01/26)
 */
export const formatDate = (dateInput: string | Date | undefined | null): string => {
    if (!dateInput) return 'N/A';

    // ISO date-only values represent calendar dates, not UTC timestamps. Parse
    // them as local calendar components to avoid a day shift by timezone.
    if (typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput) && !isValidDateOnly(dateInput)) return 'N/A';
    const date = typeof dateInput === 'string' && isValidDateOnly(dateInput)
        ? parseDateOnly(dateInput)
        : typeof dateInput === 'string' ? new Date(dateInput) : dateInput;

    if (isNaN(date.getTime())) return 'N/A';

    const day = String(date.getDate()).padStart(2, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const year = String(date.getFullYear()).slice(-2);

    return `${day}/${month}/${year}`;
};

/** Locale-formats calendar dates without interpreting YYYY-MM-DD as UTC. */
export const formatLocaleDate = (
    dateInput: string | Date | undefined | null,
    locale: string,
    options?: Intl.DateTimeFormatOptions
): string => {
    if (!dateInput) return 'N/A';
    if (typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput) && !isValidDateOnly(dateInput)) return 'N/A';
    const date = typeof dateInput === 'string' && isValidDateOnly(dateInput)
        ? parseDateOnly(dateInput)
        : typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
    if (isNaN(date.getTime())) return 'N/A';
    return date.toLocaleDateString(locale, options);
};

export const parseDateOnly = (value: string): Date => {
    const [year, month, day] = value.split('-').map(Number);
    return new Date(year, month - 1, day);
};

/** True once the full expiry calendar day has passed. */
export const isDateOnlyExpired = (value?: string | null, today = getLocalDate()): boolean =>
    !!value && isValidDateOnly(value) && isValidDateOnly(today) && value < today;

export const addDaysToDateOnly = (value: string, days: number): string => {
    if (!isValidDateOnly(value)) return '';
    const date = parseDateOnly(value);
    date.setDate(date.getDate() + days);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

export const isValidDateOnly = (value: string): boolean => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = parseDateOnly(value);
    return date.getFullYear() === Number(value.slice(0, 4))
        && date.getMonth() === Number(value.slice(5, 7)) - 1
        && date.getDate() === Number(value.slice(8, 10));
};

/** Add calendar months while clamping month-end dates (e.g. Jan 31 + 1 = Feb 28). */
export const addMonthsToDateOnly = (value: string, months: number): string => {
    if (!isValidDateOnly(value)) return '';
    const [year, month, day] = value.split('-').map(Number);
    const targetMonthIndex = month - 1 + months;
    const targetYear = year + Math.floor(targetMonthIndex / 12);
    const normalizedMonth = ((targetMonthIndex % 12) + 12) % 12;
    const lastDay = new Date(targetYear, normalizedMonth + 1, 0).getDate();
    const result = new Date(targetYear, normalizedMonth, Math.min(day, lastDay));
    return `${result.getFullYear()}-${String(result.getMonth() + 1).padStart(2, '0')}-${String(result.getDate()).padStart(2, '0')}`;
};

/**
 * Returns the current date in YYYY-MM-DD format based on local timezone.
 * Uses 'en-CA' locale which naturally outputs YYYY-MM-DD.
 */
export const getLocalDate = (): string => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};
