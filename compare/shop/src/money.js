/** 1250 -> "$12.50" */
export const money = (cents) => `$${(cents / 100).toFixed(2)}`;
