import { describe, expect, it } from "vitest";
import { codigoTotp, conferirSenha, conferirTotp, deBase32, gerarHashSenha, paraBase32 } from "../src/lib/auth/criptografia";

// Vetor do RFC 6238 (SHA-1): segredo ASCII "12345678901234567890", T = 59 s → 94287082 (6 últimos dígitos).
const SEGREDO = paraBase32(Buffer.from("12345678901234567890"));

describe("TOTP", () => {
  it("base32 ida e volta", () => {
    expect(SEGREDO).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(deBase32(SEGREDO).toString()).toBe("12345678901234567890");
  });

  it("bate com o vetor do RFC 6238", () => {
    expect(codigoTotp(SEGREDO, 1)).toBe("287082");
    expect(codigoTotp(SEGREDO, Math.floor(1111111109 / 30))).toBe("081804");
  });

  it("aceita um passo de folga e recusa código já usado", () => {
    const agora = 1111111109_000;
    const passo = Math.floor(1111111109 / 30);
    expect(conferirTotp(SEGREDO, codigoTotp(SEGREDO, passo - 1), null, agora)).toBe(passo - 1);
    expect(conferirTotp(SEGREDO, codigoTotp(SEGREDO, passo - 2), null, agora)).toBeNull();
    expect(conferirTotp(SEGREDO, codigoTotp(SEGREDO, passo), passo, agora)).toBeNull();
    expect(conferirTotp(SEGREDO, "12345", null, agora)).toBeNull();
  });
});

describe("senha", () => {
  it("confere a senha certa e recusa a errada", async () => {
    const hash = await gerarHashSenha("senha bem comprida");
    expect(hash).toMatch(/^scrypt\$32768\$8\$1\$/);
    expect(await conferirSenha("senha bem comprida", hash)).toBe(true);
    expect(await conferirSenha("senha bem comprid", hash)).toBe(false);
  });
});
