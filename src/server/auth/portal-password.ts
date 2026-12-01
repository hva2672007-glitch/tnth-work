import { scrypt, timingSafeEqual } from "node:crypto";

/**
 * Đối chiếu mật khẩu theo định dạng của cổng thông tin: `scrypt:N:r:p:<salt-hex>:<key-hex>`
 * (src/lib/server/auth.ts bên repo cổng thông tin). Đổi định dạng ở đó thì phải đổi ở đây.
 */
export function verifyPortalPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split(":");
  if (parts.length !== 6 || parts[0] !== "scrypt") return Promise.resolve(false);
  const [, n, r, p, saltHex, keyHex] = parts;
  const expected = Buffer.from(keyHex, "hex");
  if (expected.length === 0) return Promise.resolve(false);
  return new Promise((resolve) => {
    try {
      scrypt(
        password,
        Buffer.from(saltHex, "hex"),
        expected.length,
        { N: Number(n), r: Number(r), p: Number(p) },
        (err, key) => resolve(!err && timingSafeEqual(key, expected)),
      );
    } catch {
      resolve(false);
    }
  });
}
