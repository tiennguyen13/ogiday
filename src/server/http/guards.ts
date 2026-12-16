import { getConnInfo } from '@hono/node-server/conninfo';
import type { Context, MiddlewareHandler } from 'hono';
import type { Config } from '../config.ts';
import { hostnameOf, isAllowedHost, isLoopbackAddress, isLoopbackName } from './network.ts';

export type RemoteAddress = (c: Context) => string | undefined;
export const socketAddress: RemoteAddress = (c) => getConnInfo(c).remote.address;

/** Chặn DNS rebinding: chỉ nhận request gửi tới địa chỉ thật của máy này. */
export function requireKnownHost(config: Config): MiddlewareHandler {
  return async (c, next) => {
    const name = hostnameOf(c.req.header('host'));
    if (!name || !isAllowedHost(name, config.extraHosts)) {
      return c.json({ error: 'Địa chỉ truy cập không được phép.' }, 421);
    }
    await next();
  };
}

/** Chặn CSRF: request thay đổi dữ liệu phải đến từ chính trang này. */
export const requireSameOrigin: MiddlewareHandler = async (c, next) => {
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
    const origin = c.req.header('origin');
    const host = c.req.header('host')?.toLowerCase();
    if (!origin || !host || URL.parse(origin)?.host !== URL.parse(`http://${host}`)?.host) {
      return c.json({ error: 'Nguồn gửi yêu cầu không hợp lệ.' }, 403);
    }
  }
  await next();
};

export function isLocal(c: Context, remoteAddress: RemoteAddress): boolean {
  const name = hostnameOf(c.req.header('host'));
  return name !== null && isLoopbackName(name) && isLoopbackAddress(remoteAddress(c));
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
