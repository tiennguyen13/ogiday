import type { Socket } from 'node:net';
import type { HttpBindings } from '@hono/node-server';
import type { Context, MiddlewareHandler } from 'hono';
import type { Config } from '../config.ts';
import { hostnameOf, isAllowedHost, isLoopbackAddress, isLoopbackName } from './network.ts';

export type RemoteAddress = (c: Context) => string | undefined;

/** Kết nối vào cổng quản trị được coi như đến từ chính máy host; xem `adminPort`. */
export function clientAddress(socket: Socket, config: Config): string | undefined {
  return config.adminPort !== null && socket.localPort === config.adminPort
    ? '127.0.0.1'
    : socket.remoteAddress;
}

export const socketAddress =
  (config: Config): RemoteAddress =>
  (c) =>
    clientAddress((c.env as HttpBindings).incoming.socket, config);

export function isKnownHost(host: string | undefined, config: Config): boolean {
  const name = hostnameOf(host);
  return name !== null && isAllowedHost(name, config.extraHosts);
}

export function isSameOrigin(origin: string | undefined, host: string | undefined): boolean {
  if (!origin || !host) return false;
  const expected = URL.parse(`http://${host}`)?.host;
  return expected !== undefined && URL.parse(origin)?.host === expected;
}

export function isLocalRequest(host: string | undefined, address: string | undefined): boolean {
  const name = hostnameOf(host);
  return name !== null && isLoopbackName(name) && isLoopbackAddress(address);
}

/** Chặn DNS rebinding: chỉ nhận request gửi tới địa chỉ thật của máy này. */
export function requireKnownHost(config: Config): MiddlewareHandler {
  return async (c, next) => {
    if (!isKnownHost(c.req.header('host'), config)) {
      return c.json({ error: 'Địa chỉ truy cập không được phép.' }, 421);
    }
    await next();
  };
}

/** Chặn CSRF: request thay đổi dữ liệu phải đến từ chính trang này. */
export const requireSameOrigin: MiddlewareHandler = async (c, next) => {
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
    if (!isSameOrigin(c.req.header('origin'), c.req.header('host'))) {
      return c.json({ error: 'Nguồn gửi yêu cầu không hợp lệ.' }, 403);
    }
  }
  await next();
};

export function isLocal(c: Context, remoteAddress: RemoteAddress): boolean {
  return isLocalRequest(c.req.header('host'), remoteAddress(c));
}

/** Trang và API host chỉ mở từ chính máy chạy server, trừ khi bật ALLOW_LAN_HOST. */
export function requireHostMachine(config: Config, remoteAddress: RemoteAddress): MiddlewareHandler {
  return async (c, next) => {
    if (!config.allowLanHost && !isLocal(c, remoteAddress)) {
      return c.json({ error: 'Trang này chỉ mở được trên máy chạy server.' }, 403);
    }
    await next();
  };
}
