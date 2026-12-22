export const int = (n: number) => Math.round(n).toLocaleString("en-US");
export const num1 = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 1 });
export const usd = (n: number) => (n < 0 ? "-$" : "$") + Math.round(Math.abs(n)).toLocaleString("en-US");
export const usd2 = (n: number) =>
  (n < 0 ? "-$" : "$") + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const pct = (n: number) => (n * 100).toFixed(1) + "%";
