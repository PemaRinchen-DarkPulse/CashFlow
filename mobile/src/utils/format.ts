// pema@gmail.com -> pexxxx@gmail.com. A fixed run of x, so the length is not given away.
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  return `${email.slice(0, Math.min(2, at))}xxxx${email.slice(at)}`;
}

export function formatNu(amount: number, decimals = 0): string {
  const sign = amount < 0 ? '-' : '';
  const [int, dec] = Math.abs(amount).toFixed(decimals).split('.');
  const n = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}Nu. ${n}${dec ? `.${dec}` : ''}`;
}
