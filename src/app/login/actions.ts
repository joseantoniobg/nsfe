"use server";

import { and, count, eq, gte, isNull, lt, or } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { tentativasLogin, usuarios } from "@/db/schema";
import { conferirSenha, conferirTotp, gerarHashSenha } from "@/lib/auth/criptografia";
import { criarSessao, encerrarSessao } from "@/lib/auth/sessao";
import type { EstadoForm } from "../actions";

const LIMITE_IP = { falhas: 5, minutos: 15 };
const LIMITE_GLOBAL = { falhas: 30, minutos: 60 };
const ERRO = "E-mail, senha ou código inválidos.";

const desde = (minutos: number) => new Date(Date.now() - minutos * 60_000);

/** IP do cliente. Atrás de um proxy reverso, ele precisa sobrescrever o X-Forwarded-For. */
async function ipCliente() {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0].trim() || h.get("x-real-ip") || "local";
}

async function falhas(minutos: number, ip?: string) {
  const [r] = await db
    .select({ n: count() })
    .from(tentativasLogin)
    .where(and(eq(tentativasLogin.sucesso, false), gte(tentativasLogin.criadoEm, desde(minutos)), ip ? eq(tentativasLogin.ip, ip) : undefined));
  return r.n;
}

/** Só aceita voltar para um caminho interno ("/notas", nunca "//site" ou "https://..."). */
const destinoSeguro = (de: string) => (/^\/(?![/\\])/.test(de) ? de : "/");

export async function loginAction(_: EstadoForm, form: FormData): Promise<EstadoForm> {
  const ip = await ipCliente();
  if ((await falhas(LIMITE_IP.minutos, ip)) >= LIMITE_IP.falhas || (await falhas(LIMITE_GLOBAL.minutos)) >= LIMITE_GLOBAL.falhas) {
    return { erro: "Muitas tentativas. Aguarde alguns minutos e tente de novo." };
  }

  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const senha = String(form.get("senha") ?? "");
  const codigo = String(form.get("codigo") ?? "").replace(/\s/g, "");

  const usuario = await db.query.usuarios.findFirst({ where: eq(usuarios.email, email) });
  // Sem usuário, gasta o mesmo tempo do scrypt para não revelar se o e-mail existe.
  const senhaOk = usuario ? await conferirSenha(senha, usuario.senhaHash) : (await gerarHashSenha(senha), false);
  const passo = usuario && senhaOk ? conferirTotp(usuario.totpSegredo, codigo, usuario.totpUltimoPasso) : null;

  // Grava o passo usado só se for maior que o último: o mesmo código não serve duas vezes.
  const aceito =
    usuario && passo !== null
      ? (
          await db
            .update(usuarios)
            .set({ totpUltimoPasso: passo })
            .where(and(eq(usuarios.id, usuario.id), or(isNull(usuarios.totpUltimoPasso), lt(usuarios.totpUltimoPasso, passo))))
            .returning({ id: usuarios.id })
        ).length > 0
      : false;

  await db.insert(tentativasLogin).values({ ip, sucesso: aceito });
  if (!aceito || !usuario) return { erro: ERRO };

  await db.delete(tentativasLogin).where(lt(tentativasLogin.criadoEm, desde(24 * 60)));
  await criarSessao(usuario.id);
  redirect(destinoSeguro(String(form.get("de") ?? "/")));
}

export async function sairAction() {
  await encerrarSessao();
  redirect("/login");
}
