/**
 * Hero "audit result" mock. ILLUSTRATIVE EXAMPLE DATA, always shown under an
 * "Example audit" badge. The strings (including the numbers) live in en.json
 * under home.report.<id>.*
 */
export const EXAMPLE_REPORT_SIZES = ["small", "team"] as const;
export type ExampleReportSize = (typeof EXAMPLE_REPORT_SIZES)[number];

/** Each size has row1..rowN with Label / Col2 / Col3 keys. */
export const EXAMPLE_REPORT_ROW_COUNT = 3;
