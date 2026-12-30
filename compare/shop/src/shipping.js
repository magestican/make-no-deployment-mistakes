const FLAT = 900;
const FREE_FROM = 5000;

export const shipping = (cents) => (cents === 0 || cents >= FREE_FROM ? 0 : FLAT);
