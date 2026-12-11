// The text to show for anything thrown.
export const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));
