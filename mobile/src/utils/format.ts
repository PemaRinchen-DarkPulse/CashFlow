export function formatNu(amount: number, decimals = 0): string {
  const sign = amount < 0 ? '-' : '';
  const [int, dec] = Math.abs(amount).toFixed(decimals).split('.');
  const n = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}Nu. ${n}${dec ? `.${dec}` : ''}`;
}
