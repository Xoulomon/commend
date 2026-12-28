const locale = 'en-GB';
/** "27 Jan". The same everywhere, because limits reset by UTC too. */
export const day = (iso: string) =>
  new Date(iso).toLocaleDateString(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });
export const dayAndTime = (iso: string) =>
  `${day(iso)}, ${new Date(iso).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })} UTC`;
export const shortAddress = (address: string) => `${address.slice(0, 5)}…${address.slice(-4)}`;
/** For the board: always two decimals, thousands apart, and never rounded up. */
export function onBoard(amount: string): string {
  const [whole = '0', fraction = ''] = amount.split('.');
  return `${whole.replace(/\B(?=(\d{3})+$)/g, ',')}.${fraction.slice(0, 2).padEnd(2, '0')}`;
}
export const networkLabel = (network: string) =>
  network === 'mainnet' ? 'Mainnet: real money' : 'Testnet: play money';
export const count = (number: number, one: string, many: string) =>
  `${number} ${number === 1 ? one : many}`;
