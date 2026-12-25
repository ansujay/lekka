export type Tokens = Record<string, string>;
export const THEMES: Record<string, { light: Tokens; dark: Tokens }>;
export function themeTokens(): Record<string, { light: Tokens; dark: Tokens }>;
export function themesCss(): string;
export function committedCss(): string;
