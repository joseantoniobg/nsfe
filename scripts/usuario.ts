/**
 * Cria (ou substitui) o usuário da plataforma: e-mail, senha e 2FA (TOTP).
 * Uso: pnpm usuario
 */
import { existsSync } from "node:fs";
import { createInterface } from "node:readline";
import QRCode from "qrcode";

if (existsSync(".env")) process.loadEnvFile(".env");

/** Sem terminal (entrada redirecionada), lê as respostas linha a linha da entrada padrão. */
let linhas: AsyncIterator<string> | undefined;
async function proximaLinha() {
  linhas ??= createInterface({ input: process.stdin })[Symbol.asyncIterator]();
  const { value, done } = await linhas.next();
  if (done) throw new Error("Entrada terminou antes do fim. Rode `pnpm usuario` num terminal.");
  return String(value).trim();
}

/** Lê uma linha do terminal; com `oculto`, não mostra o que é digitado. */
function perguntar(pergunta: string, oculto = false): Promise<string> {
  const { stdin, stdout } = process;
  stdout.write(pergunta);
  if (!stdin.isTTY) return proximaLinha().then((l) => (stdout.write("\n"), l));
  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding("utf8");
  return new Promise((resolve) => {
    let texto = "";
    const aoDigitar = (dados: string) => {
      for (const c of dados) {
        if (c === "\r" || c === "\n") {
          stdin.off("data", aoDigitar);
          stdin.setRawMode(false);
          stdin.pause();
          stdout.write("\n");
          return resolve(texto.trim());
        }
        if (c === "\u0003") process.exit(130); // Ctrl+C
        if (c === "\u007f") {
          if (texto) {
            texto = texto.slice(0, -1);
            if (!oculto) stdout.write("\b \b");
          }
          continue;
        }
        texto += c;
        if (!oculto) stdout.write(c);
      }
    };
    stdin.on("data", aoDigitar);
  });
}

async function main() {
  const { db } = await import("../src/db");
  const { usuarios } = await import("../src/db/schema");
  const { conferirTotp, gerarHashSenha, gerarSegredoTotp, uriTotp } = await import("../src/lib/auth/criptografia");

  const existentes = await db.select({ email: usuarios.email }).from(usuarios);
  if (existentes.length) {
    const r = await perguntar(`Já existe o usuário ${existentes[0].email}. Substituir (encerra as sessões abertas)? [s/N] `);
    if (r.toLowerCase() !== "s") process.exit(0);
  }

  const email = (await perguntar("E-mail: ")).toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("E-mail inválido.");

  const senha = await perguntar("Senha (mín. 12 caracteres): ", true);
  if (senha.length < 12) throw new Error("A senha precisa ter ao menos 12 caracteres.");
  if ((await perguntar("Repita a senha: ", true)) !== senha) throw new Error("As senhas não conferem.");

  const segredo = gerarSegredoTotp();
  console.log("\nEscaneie no app autenticador (Google Authenticator, 1Password, Authy…):\n");
  console.log(await QRCode.toString(uriTotp(segredo, email), { type: "terminal", small: true }));
  console.log(`Ou digite o segredo manualmente: ${segredo}\n`);

  const codigo = await perguntar("Código de 6 dígitos que apareceu no app: ");
  const passo = conferirTotp(segredo, codigo, null);
  if (passo === null) throw new Error("Código não confere. Rode o comando de novo.");

  const senhaHash = await gerarHashSenha(senha);
  await db.transaction(async (tx) => {
    await tx.delete(usuarios); // sessões caem junto (cascade)
    await tx.insert(usuarios).values({ email, senhaHash, totpSegredo: segredo, totpUltimoPasso: passo });
  });
  console.log(`\nUsuário ${email} salvo. Entre em /login.`);
  process.exit(0);
}

main().catch((e) => {
  console.error(`\n${(e as Error).message}`);
  process.exit(1);
});
