/**
 * Testes contra um Postgres de verdade (triggers, sincronização do mês, fechamento).
 * Rodam só com TEST_DATABASE_URL definido, ex.:
 *   TEST_DATABASE_URL=postgres://nfe:nfe@localhost:5433/nfe pnpm test
 * Cria um banco temporário, aplica as migrations e apaga no fim.
 */
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const URL_BASE = process.env.TEST_DATABASE_URL;
const nomeBanco = `nfe_teste_${Date.now()}`;

describe.skipIf(!URL_BASE)("contabilidade no banco", () => {
  let admin: ReturnType<typeof postgres>;
  let livro: typeof import("@/lib/contabil/livro");
  let banco: typeof import("@/db");

  beforeAll(async () => {
    admin = postgres(URL_BASE!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`create database ${nomeBanco}`);
    const url = new URL(URL_BASE!);
    url.pathname = `/${nomeBanco}`;
    const conexao = postgres(url.toString(), { max: 1, onnotice: () => {} });
    await migrate(drizzle(conexao), { migrationsFolder: "drizzle" });
    await conexao.end();
    process.env.DATABASE_URL = url.toString();
    banco = await import("@/db");
    livro = await import("@/lib/contabil/livro");
  });

  afterAll(async () => {
    const g = globalThis as unknown as { conexao?: ReturnType<typeof postgres> };
    await g.conexao?.end();
    await admin?.unsafe(`drop database if exists ${nomeBanco} with (force)`);
    await admin?.end();
  });

  const conta = async (codigo: string) => (await livro.listarContas()).find((c) => c.codigo === codigo)!;

  it("banco recusa lançamento desbalanceado e conta sintética", async () => {
    const { db, schema } = banco;
    const contaBanco = await conta("1.1.1.02");
    const ativo = await conta("1.1");
    await expect(
      db.transaction(async (tx) => {
        const [l] = await tx.insert(schema.lancamentos).values({ data: "2027-01-10", historico: "x" }).returning();
        await tx.insert(schema.partidas).values([
          { lancamentoId: l.id, contaId: contaBanco.id, tipo: "D", valor: "10.00" },
          { lancamentoId: l.id, contaId: (await conta("4.2.1.02")).id, tipo: "C", valor: "9.99" },
        ]);
      }),
    ).rejects.toThrow();
    await expect(
      livro.registrarLancamento({
        data: "2027-01-10",
        historico: "sintética",
        partidas: [
          { conta: { id: ativo.id }, tipo: "D", centavos: 100 },
          { conta: { id: contaBanco.id }, tipo: "C", centavos: 100 },
        ],
      }),
    ).rejects.toThrow();
  });

  it("gera faturamento, recebimento com variação, pró-labore e DAS; fechamento trava o mês", async () => {
    const { db, schema } = banco;
    const contaBanco = await conta("1.1.1.02");
    await db.insert(schema.salariosMinimos).values({ ano: 2027, valor: "1621.00" });
    const [cliente] = await db.insert(schema.clientes).values({ documento: "12-3456789", nome: "Cliente Exterior", pais: "US" }).returning();
    const base = { clienteId: cliente.id, descricao: "Dev", ambiente: "1", serie: "1", status: "emitida" as const, moeda: "USD", valorMoeda: "5000.00" };
    const [n1] = await db
      .insert(schema.notas)
      .values({ ...base, valor: "27542.50", competencia: "2027-01-05", numeroDps: 1, idDps: "DPS1", numeroNfse: "15", recebidoEm: "2027-01-08", contaRecebimentoId: contaBanco.id, valorRecebido: "27700.00" })
      .returning();
    // Nota de 2026 recebida em janeiro: só o recebimento entra (o faturamento está no saldo de abertura).
    await db.insert(schema.notas).values({ ...base, valor: "26000.00", competencia: "2026-12-05", numeroDps: 2, idDps: "DPS2", numeroNfse: "14", recebidoEm: "2027-01-02", contaRecebimentoId: contaBanco.id, valorRecebido: "25900.00" });
    // Produção restrita: ignorada.
    await db.insert(schema.notas).values({ ...base, ambiente: "2", valor: "1.00", competencia: "2027-01-05", numeroDps: 3, idDps: "DPS3" });

    const r = await livro.sincronizarMes("2027-01");
    expect(r.criados).toBe(4); // faturamento n1, 2 recebimentos, pró-labore
    expect(r.pendencias.some((p) => p.includes("saldo de abertura"))).toBe(true);
    expect(r.pendencias.some((p) => p.includes("DAS"))).toBe(true);

    // Idempotente
    const r2 = await livro.sincronizarMes("2027-01");
    expect(r2.criados + r2.atualizados + r2.removidos).toBe(0);

    await livro.registrarDas("2027-01", 150000);
    const s = await livro.saldos("2027-01-31");
    const val = async (codigo: string) => s.get((await conta(codigo)).id) ?? 0;
    expect(await val("1.1.1.02")).toBe(2770000 + 2590000);
    expect(await val("1.1.2.02")).toBe(2754250 - 2754250 - 2600000); // saldo de 2026 virá da abertura
    expect(await val("3.3.1.01")).toBe(-15750);
    expect(await val("4.2.1.01")).toBe(10000);
    expect(await val("2.1.2.02")).toBe(-17831);
    expect(await val("2.1.1.01")).toBe(-150000);

    // Recebimento alterado: o lançamento é substituído.
    await livro.salvarRecebimento(n1.id, { recebidoEm: "2027-01-09", contaId: contaBanco.id, valorRecebido: "27500.00" });
    const r3 = await livro.sincronizarMes("2027-01");
    expect(r3.atualizados).toBe(1);

    await livro.fecharMes("2027-01");
    await expect(livro.sincronizarMes("2027-01")).rejects.toThrow(/fechado/);
    await expect(livro.registrarDas("2027-01", 1)).rejects.toThrow();
    await expect(livro.salvarRecebimento(n1.id, { recebidoEm: "2027-02-01", contaId: contaBanco.id, valorRecebido: null })).rejects.toThrow(/fechado/);
    await livro.reabrirMes("2027-01");
  });

  it("saldos de abertura fecham o balanço", async () => {
    const { montarBalanco } = await import("@/lib/contabil/relatorios");
    const id = async (c: string) => (await conta(c)).id;
    await livro.salvarAbertura([
      { contaId: await id("1.1.2.02"), centavos: 2600000 },
      { contaId: await id("1.1.1.03"), centavos: 50000 },
      { contaId: await id("2.3.1.01"), centavos: 100000 },
      { contaId: await id("2.3.2.01"), centavos: 2550000 },
    ]);
    const abertura = await livro.lancamentoDeAbertura();
    expect(abertura?.data).toBe("2026-12-31");
    const b = montarBalanco(await livro.listarContas(), await livro.saldos("2027-01-31"));
    expect(b.diferenca).toBe(0);
    expect(b.ativo.find((a) => a.codigo === "1.1.2.02")).toBeUndefined(); // clientes zerado após os recebimentos
  });
});
