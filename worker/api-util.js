export class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function reject(status, message) { throw new RequestError(status, message); }
export function textValue(value) { return typeof value === "string" ? value : ""; }
export function json(data, status = 200) {
  return Response.json(data, {status, headers: {"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"}});
}

export async function readObject(request) {
  try {
    const value = await request.json();
    if (value && typeof value === "object" && !Array.isArray(value)) return value;
  } catch {}
  reject(400, "입력 내용을 확인해 주세요.");
}

export async function requireUser(context) {
  const user = await context.viewer();
  if (!user) reject(401, "로그인 후 이용할 수 있어요.");
  return user;
}

export function publicPerson(row) {
  return {username: row.username, avatar: row.has_avatar ? "/api/avatars/" + encodeURIComponent(row.username) : ""};
}

export function pageOffset(url) {
  const n = Number(url.searchParams.get("offset") || 0);
  if (!Number.isSafeInteger(n) || n < 0) reject(400, "페이지 번호를 확인해 주세요.");
  return n;
}
