// Set CURRENCY in .env (e.g. GHS, USD, TZS). Prices are stored in minor units.
const fmt = new Intl.NumberFormat(undefined, { style: 'currency', currency: process.env.CURRENCY || 'GHS' });
export const money = (minor: number) => fmt.format(minor / 100);
