import { and, eq, gt, lt } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { sessoes } from "@/db/schema";
import { gerarToken, hashToken } from "./criptografia";

export const COOKIE_SESSAO = "sessao";
const DURACAO_MS = 30 * 24 * 60 * 60 * 1000;

/** Cookie só por HTTPS em produção. SESSAO_SEM_HTTPS=1 libera `next start` local em http. */
const cookieSeguro = () => process.env.NODE_ENV === "production" && process.env.SESSAO_SEM_HTTPS !== "1";

/** Usuário dono do token, se a sessão existir e não tiver expirado. */
export async function usuarioDoToken(token: string | undefined): Promise<number | null> {
  if (!token) return null;
  const [sessao] = await db
    .select({ usuarioId: sessoes.usuarioId })
    .from(sessoes)
    .where(and(eq(sessoes.tokenHash, hashToken(token)), gt(sessoes.expiraEm, new Date())));
  return sessao?.usuarioId ?? null;
}

export async function lerSessao(): Promise<number | null> {
  return usuarioDoToken((await cookies()).get(COOKIE_SESSAO)?.value);
}

/** Para Server Actions e Route Handlers: o proxy já barra, mas cada ponto de acesso confere de novo. */
export async function exigirSessao(): Promise<number> {
  const usuarioId = await lerSessao();
  if (!usuarioId) redirect("/login");
  return usuarioId;
}

export async function criarSessao(usuarioId: number) {
  const token = gerarToken();
  const expiraEm = new Date(Date.now() + DURACAO_MS);
  await db.delete(sessoes).where(lt(sessoes.expiraEm, new Date()));
  await db.insert(sessoes).values({ tokenHash: hashToken(token), usuarioId, expiraEm });
  (await cookies()).set(COOKIE_SESSAO, token, { httpOnly: true, secure: cookieSeguro(), sameSite: "lax", path: "/", expires: expiraEm });
}

export async function encerrarSessao() {
  const jar = await cookies();
  const token = jar.get(COOKIE_SESSAO)?.value;
  if (token) await db.delete(sessoes).where(eq(sessoes.tokenHash, hashToken(token)));
  jar.delete(COOKIE_SESSAO);
}
