import { createHash, createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from "node:crypto";

// ---------- Senha (scrypt) ----------

const scrypt = (senha: string, sal: Buffer, tamanho: number, opcoes: ScryptOptions) =>
  new Promise<Buffer>((ok, falha) => scryptCb(senha, sal, tamanho, opcoes, (e, chave) => (e ? falha(e) : ok(chave))));

const PARAMETROS = { N: 2 ** 15, r: 8, p: 1 };
const MAXMEM = 64 * 1024 * 1024;

/** Formato: scrypt$N$r$p$sal$hash (sal e hash em base64). */
export async function gerarHashSenha(senha: string): Promise<string> {
  const sal = randomBytes(16);
  const { N, r, p } = PARAMETROS;
  const hash = await scrypt(senha, sal, 32, { N, r, p, maxmem: MAXMEM });
  return ["scrypt", N, r, p, sal.toString("base64"), hash.toString("base64")].join("$");
}

export async function conferirSenha(senha: string, guardado: string): Promise<boolean> {
  const [algoritmo, N, r, p, sal, hash] = guardado.split("$");
  if (algoritmo !== "scrypt" || !hash) return false;
  const esperado = Buffer.from(hash, "base64");
  const obtido = await scrypt(senha, Buffer.from(sal, "base64"), esperado.length, { N: Number(N), r: Number(r), p: Number(p), maxmem: MAXMEM });
  return timingSafeEqual(obtido, esperado);
}

// ---------- TOTP (RFC 6238: SHA-1, 6 dígitos, passo de 30 s) ----------

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const PASSO_SEGUNDOS = 30;

export function paraBase32(dados: Buffer): string {
  let bits = "";
  for (const b of dados) bits += b.toString(2).padStart(8, "0");
  let saida = "";
  for (let i = 0; i < bits.length; i += 5) saida += BASE32[parseInt(bits.slice(i, i + 5).padEnd(5, "0"), 2)];
  return saida;
}

export function deBase32(texto: string): Buffer {
  let bits = "";
  for (const c of texto.toUpperCase().replace(/=+$/, "")) {
    const v = BASE32.indexOf(c);
    if (v < 0) throw new Error("Segredo TOTP inválido.");
    bits += v.toString(2).padStart(5, "0");
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

export const gerarSegredoTotp = () => paraBase32(randomBytes(20));

export function codigoTotp(segredo: string, passo: number): string {
  const contador = Buffer.alloc(8);
  contador.writeBigUInt64BE(BigInt(passo));
  const mac = createHmac("sha1", deBase32(segredo)).update(contador).digest();
  const deslocamento = mac[mac.length - 1] & 0x0f;
  const numero = (mac.readUInt32BE(deslocamento) & 0x7fffffff) % 1_000_000;
  return String(numero).padStart(6, "0");
}

export const passoAtual = (agora = Date.now()) => Math.floor(agora / 1000 / PASSO_SEGUNDOS);

/**
 * Confere o código aceitando um passo de folga para cada lado (relógio do celular).
 * Devolve o passo usado, ou null. Passos até `ultimoPasso` são recusados (código já usado).
 */
export function conferirTotp(segredo: string, codigo: string, ultimoPasso: number | null, agora = Date.now()): number | null {
  if (!/^\d{6}$/.test(codigo)) return null;
  const atual = passoAtual(agora);
  for (const passo of [atual - 1, atual, atual + 1]) {
    if (ultimoPasso !== null && passo <= ultimoPasso) continue;
    if (timingSafeEqual(Buffer.from(codigoTotp(segredo, passo)), Buffer.from(codigo))) return passo;
  }
  return null;
}

export const uriTotp = (segredo: string, conta: string, emissor = "Emissor NFS-e") =>
  `otpauth://totp/${encodeURIComponent(`${emissor}:${conta}`)}?secret=${segredo}&issuer=${encodeURIComponent(emissor)}&algorithm=SHA1&digits=6&period=30`;

// ---------- Token de sessão ----------

export const gerarToken = () => randomBytes(32).toString("base64url");
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
