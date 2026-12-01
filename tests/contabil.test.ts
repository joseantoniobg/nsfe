import { describe, expect, it } from "vitest";
import {
  deCentavos,
  lancamentoNota,
  lancamentoProLabore,
  lancamentoRecebimento,
  paraCentavos,
  ultimoDiaDoMes,
  validarLancamento,
  type LancamentoNovo,
} from "@/lib/contabil/regras";
import { montarBalancete, montarBalanco, montarDre, type ContaPlano } from "@/lib/contabil/relatorios";

const soma = (l: LancamentoNovo, tipo: "D" | "C") => l.partidas.filter((p) => p.tipo === tipo).reduce((s, p) => s + p.centavos, 0);
const nota = { id: 1, numero: "15", cliente: "Cliente Exterior", competencia: "2027-01-05", valor: "27542.50", exportacao: true, moeda: "USD", valorMoeda: "5000.00" };

describe("valores", () => {
  it("converte centavos sem erro de ponto flutuante", () => {
    expect(paraCentavos("0.29")).toBe(29);
    expect(paraCentavos(1.005)).toBe(101);
    expect(paraCentavos("-12.34")).toBe(-1234);
    expect(deCentavos(123456)).toBe("1234.56");
    expect(deCentavos(-5)).toBe("-0.05");
  });
  it("último dia do mês, inclusive fevereiro bissexto", () => {
    expect(ultimoDiaDoMes("2027-02")).toBe("2027-02-28");
    expect(ultimoDiaDoMes("2028-02")).toBe("2028-02-29");
    expect(ultimoDiaDoMes("2027-12")).toBe("2027-12-31");
  });
});

describe("lançamentos automáticos", () => {
  it("faturamento de exportação: D Clientes no exterior / C Receita de exportação", () => {
    const l = lancamentoNota(nota);
    expect(l.partidas).toEqual([
      { conta: { chave: "clientes_exterior" }, tipo: "D", centavos: 2754250 },
      { conta: { chave: "receita_exportacao" }, tipo: "C", centavos: 2754250 },
    ]);
    expect(l.historico).toContain("USD 5000.00");
  });

  it("recebimento com câmbio maior gera variação cambial ativa", () => {
    const l = lancamentoRecebimento({ ...nota, recebidoEm: "2027-01-08", contaBancoId: 7, valorRecebido: "27700.00" });
    expect(soma(l, "D")).toBe(soma(l, "C"));
    expect(l.partidas).toContainEqual({ conta: { id: 7 }, tipo: "D", centavos: 2770000 });
    expect(l.partidas).toContainEqual({ conta: { chave: "variacao_ativa" }, tipo: "C", centavos: 15750 });
  });

  it("recebimento com câmbio menor gera variação cambial passiva", () => {
    const l = lancamentoRecebimento({ ...nota, recebidoEm: "2027-01-08", contaBancoId: 7, valorRecebido: "27400.00" });
    expect(l.partidas).toContainEqual({ conta: { chave: "variacao_passiva" }, tipo: "D", centavos: 14250 });
    expect(soma(l, "D")).toBe(soma(l, "C"));
  });

  it("recebimento nacional sem valor informado baixa pelo valor da nota", () => {
    const l = lancamentoRecebimento({ ...nota, exportacao: false, valor: "4790.50", recebidoEm: "2027-01-08", contaBancoId: 3 });
    expect(l.partidas).toHaveLength(2);
    expect(l.partidas[1]).toEqual({ conta: { chave: "clientes_pais" }, tipo: "C", centavos: 479050 });
  });

  it("pró-labore com INSS de 11% arredondado ao centavo", () => {
    const l = lancamentoProLabore("2027-01", 162100, 11);
    expect(l.data).toBe("2027-01-31");
    expect(l.partidas).toContainEqual({ conta: { chave: "inss_a_recolher" }, tipo: "C", centavos: 17831 });
    expect(soma(l, "D")).toBe(soma(l, "C"));
  });

  it("rejeita lançamento desbalanceado", () => {
    expect(() =>
      validarLancamento({ data: "2027-01-01", historico: "x", partidas: [{ conta: { id: 1 }, tipo: "D", centavos: 100 }, { conta: { id: 2 }, tipo: "C", centavos: 99 }] }),
    ).toThrow(/não batem/);
  });
});

describe("relatórios", () => {
  const contas: ContaPlano[] = [
    { id: 1, codigo: "1", nome: "ATIVO", natureza: "D", analitica: false },
    { id: 2, codigo: "1.1.1.02", nome: "Banco 1", natureza: "D", analitica: true },
    { id: 3, codigo: "1.1.2.02", nome: "Clientes exterior", natureza: "D", analitica: true },
    { id: 4, codigo: "2", nome: "PASSIVO", natureza: "C", analitica: false },
    { id: 5, codigo: "2.1.2.02", nome: "INSS a recolher", natureza: "C", analitica: true },
    { id: 6, codigo: "2.3.2.01", nome: "Lucros acumulados", natureza: "C", analitica: true },
    { id: 7, codigo: "3.1.1.02", nome: "Receita exportação", natureza: "C", analitica: true },
    { id: 8, codigo: "3.2.1.01", nome: "DAS", natureza: "D", analitica: true },
    { id: 9, codigo: "3.3.1.01", nome: "Variação ativa", natureza: "C", analitica: true },
    { id: 10, codigo: "4.1.1.01", nome: "Pró-labore", natureza: "D", analitica: true },
  ];
  // Abertura: banco 1.000 / lucros 1.000. Mês: receita 10.000 recebida 10.200; DAS 1.500 pago; pró-labore 1.621 (INSS 178,31 em aberto).
  const saldos = new Map([
    [2, 100000 + 1020000 - 150000 - (162100 - 17831)],
    [5, -17831],
    [6, -100000],
    [7, -1000000],
    [8, 150000],
    [9, -20000],
    [10, 162100],
  ]);

  it("DRE separa receita, deduções, despesas e financeiro", () => {
    const dre = montarDre(contas, new Map([...saldos].filter(([id]) => id >= 7)));
    const v = Object.fromEntries(dre.map((l) => [l.rotulo, l.valor]));
    expect(v["Receita bruta de serviços"]).toBe(1000000);
    expect(v["(-) Deduções da receita"]).toBe(-150000);
    expect(v["Receita líquida"]).toBe(850000);
    expect(v["Receitas financeiras"]).toBe(20000);
    expect(v["Resultado do período"]).toBe(1000000 - 150000 + 20000 - 162100);
  });

  it("balanço fecha com o resultado em curso no PL", () => {
    const b = montarBalanco(contas, saldos);
    expect(b.diferenca).toBe(0);
    expect(b.resultadoEmCurso).toBe(707900);
    expect(b.totalPassivo).toBe(17831);
  });

  it("balancete soma as filhas nas sintéticas", () => {
    const linhas = montarBalancete(contas, [
      { contaId: 2, anterior: 100000, debitos: 1020000, creditos: 294269 },
      { contaId: 3, anterior: 0, debitos: 1000000, creditos: 1000000 },
    ]);
    const ativo = linhas.find((l) => l.codigo === "1")!;
    expect(ativo.debitos).toBe(2020000);
    expect(ativo.atual).toBe(100000 + 2020000 - 1294269);
    expect(linhas.find((l) => l.codigo === "1.1.2.02")!.atual).toBe(0);
  });
});
