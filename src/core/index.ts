// The pure domain core (docs/core-api.md). Free of React, DOM and storage;
// never reads the clock or generates ids except through systemClock().
export const CORE_VERSION = 1;

export * from './types';
export * from './clock';
export * from './money';
export * from './dates';
export * from './periods';
export * from './recurrence';
export * from './index-data';
export * from './figures';
export * from './averages';
export * from './projections';
export * from './insights';
export * from './history';
export * from './tags';
export * from './ops';
export * from './merge';
export * from './backup';
export * from './csv';
export * from './import';
