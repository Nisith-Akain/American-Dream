/** Home and office networks, private tunnels, and this computer. Never the open internet. */
export function isLocal(address: string): boolean {
  const parts = address.replace(/^::ffff:/, '').split('.');
  if (parts.length !== 4) return address === '::1';
  const [a, b] = parts.map(Number) as [number, number];
  return (
    a === 127 ||
    a === 10 ||
    (a === 192 && b === 168) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 169 && b === 254) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}
