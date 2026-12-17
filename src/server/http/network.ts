import { hostname, networkInterfaces } from 'node:os';
import type { Config } from '../config.ts';

export function lanAddresses(): string[] {
  return Object.values(networkInterfaces())
    .flatMap((list) => list ?? [])
    .filter((i) => i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.'))
    .map((i) => i.address);
}

export function isLoopbackAddress(address: string | undefined): boolean {
  if (!address) return false;
  return address === '::1' || /^(::ffff:)?127\./.test(address);
}

/** Các địa chỉ để người chơi vào, dạng `http://<máy>:<cổng>`. */
export function joinUrls({ port, publicHosts }: Config): string[] {
  return (publicHosts.length ? publicHosts : lanAddresses()).map((host) => `http://${host}:${port}`);
}

/** Tách tên máy khỏi header Host, bỏ cổng. Trả về null nếu không hợp lệ. */
export function hostnameOf(hostHeader: string | undefined): string | null {
  if (!hostHeader) return null;
  const url = URL.parse(`http://${hostHeader}`);
  if (!url || url.pathname !== '/' || url.username || url.search || url.hash) return null;
  return url.hostname;
}

export function isLoopbackName(name: string): boolean {
  return name === 'localhost' || name === '[::1]' || /^127\.\d+\.\d+\.\d+$/.test(name);
}

export function isAllowedHost(name: string, extraHosts: string[]): boolean {
  if (isLoopbackName(name)) return true;
  const machine = hostname().toLowerCase();
  return (
    lanAddresses().includes(name) ||
    name === machine ||
    name === `${machine.replace(/\.local$/, '')}.local` ||
    extraHosts.includes(name)
  );
}
