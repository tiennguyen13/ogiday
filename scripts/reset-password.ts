import { loadConfig } from '../src/server/config.ts';
import { openDb } from '../src/server/db/index.ts';
import { hostCredentials, hostSessions } from '../src/server/db/schema.ts';

const db = openDb(loadConfig().dataDir);
db.delete(hostSessions).run();
db.delete(hostCredentials).run();
db.close();
console.log('Đã xóa mật khẩu host. Mở /host để đặt mật khẩu mới.');
