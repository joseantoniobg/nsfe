/**
 * Montagem dos relatórios a partir dos saldos por conta analítica (puro, sem banco).
 * Saldos com sinal: positivo = devedor, negativo = credor.
 */

export interface ContaPlano {
  id: number;
  codigo: string;
  nome: string;
  natureza: "D" | "C";
  analitica: boolean;
}

export interface Movimento {
  contaId: number;
  anterior: number; // saldo antes do período, em centavos (D - C)
  debitos: number;
  creditos: number;
}

export interface LinhaBalancete extends ContaPlano {
  nivel: number;
  anterior: number;
  debitos: number;
  creditos: number;
  atual: number;
}

const ehFilha = (codigo: string, pai: string) => codigo.startsWith(`${pai}.`);

/** Balancete hierárquico: sintéticas somam as filhas. Omite contas sem saldo nem movimento. */
export function montarBalancete(contas: ContaPlano[], movimentos: Movimento[], incluirZeradas = false): LinhaBalancete[] {
  const porConta = new Map(movimentos.map((m) => [m.contaId, m]));
  const ordenadas = [...contas].sort((a, b) => compararCodigos(a.codigo, b.codigo));
  const analiticas = ordenadas.filter((c) => c.analitica);
  const linhas = ordenadas.map((c) => {
    const base = c.analitica ? [c] : analiticas.filter((a) => ehFilha(a.codigo, c.codigo));
    const soma = { anterior: 0, debitos: 0, creditos: 0 };
    for (const a of base) {
      const m = porConta.get(a.id);
      if (!m) continue;
      soma.anterior += m.anterior;
      soma.debitos += m.debitos;
      soma.creditos += m.creditos;
    }
    return { ...c, nivel: c.codigo.split(".").length, ...soma, atual: soma.anterior + soma.debitos - soma.creditos };
  });
  return incluirZeradas ? linhas : linhas.filter((l) => l.anterior !== 0 || l.debitos !== 0 || l.creditos !== 0);
}

/** Ordena "1.1.10" depois de "1.1.9". */
export function compararCodigos(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? -1) - (pb[i] ?? -1);
    if (d) return d;
  }
  return 0;
}

/** Soma (com sinal D - C) das analíticas sob um prefixo. */
function somaGrupo(contas: ContaPlano[], saldos: Map<number, number>, prefixo: string): number {
  return contas.filter((c) => c.analitica && (c.codigo === prefixo || ehFilha(c.codigo, prefixo))).reduce((s, c) => s + (saldos.get(c.id) ?? 0), 0);
}

function contasDoGrupo(contas: ContaPlano[], saldos: Map<number, number>, prefixo: string, inverter: boolean) {
  return contas
    .filter((c) => c.analitica && ehFilha(c.codigo, prefixo) && (saldos.get(c.id) ?? 0) !== 0)
    .sort((a, b) => compararCodigos(a.codigo, b.codigo))
    .map((c) => ({ codigo: c.codigo, nome: c.nome, valor: (inverter ? -1 : 1) * (saldos.get(c.id) ?? 0) }));
}

export interface LinhaDre {
  rotulo: string;
  valor: number; // positivo = aumenta o resultado
  total?: boolean;
  contas?: { codigo: string; nome: string; valor: number }[];
}

/** DRE do período a partir das variações (D - C) das contas de resultado no período. */
export function montarDre(contas: ContaPlano[], variacao: Map<number, number>): LinhaDre[] {
  const g = (p: string) => 0 - somaGrupo(contas, variacao, p) || 0; // receitas positivas, despesas negativas (sem -0)
  const bruta = g("3.1");
  const deducoes = g("3.2");
  const liquida = bruta + deducoes;
  const operacionais = g("4.1");
  const finReceitas = g("3.3");
  const finDespesas = g("4.2");
  const outrasReceitas = g("3") - bruta - deducoes - finReceitas;
  const outrasDespesas = g("4") - operacionais - finDespesas;
  const resultado = g("3") + g("4");
  const linhas: LinhaDre[] = [
    { rotulo: "Receita bruta de serviços", valor: bruta, contas: contasDoGrupo(contas, variacao, "3.1", true) },
    { rotulo: "(-) Deduções da receita", valor: deducoes, contas: contasDoGrupo(contas, variacao, "3.2", true) },
    { rotulo: "Receita líquida", valor: liquida, total: true },
    { rotulo: "(-) Despesas operacionais", valor: operacionais, contas: contasDoGrupo(contas, variacao, "4.1", true) },
    { rotulo: "Receitas financeiras", valor: finReceitas, contas: contasDoGrupo(contas, variacao, "3.3", true) },
    { rotulo: "(-) Despesas financeiras", valor: finDespesas, contas: contasDoGrupo(contas, variacao, "4.2", true) },
  ];
  if (outrasReceitas || outrasDespesas) linhas.push({ rotulo: "Outros resultados", valor: outrasReceitas + outrasDespesas });
  linhas.push({ rotulo: "Resultado do período", valor: resultado, total: true });
  return linhas;
}

export interface Balanco {
  ativo: { codigo: string; nome: string; valor: number }[];
  totalAtivo: number;
  passivo: { codigo: string; nome: string; valor: number }[];
  totalPassivo: number;
  patrimonio: { codigo: string; nome: string; valor: number }[];
  resultadoEmCurso: number; // receitas - despesas ainda não encerradas
  totalPatrimonio: number;
  diferenca: number; // deve ser zero
}

/** Balanço numa data, a partir dos saldos acumulados (D - C) de todas as contas analíticas. */
export function montarBalanco(contas: ContaPlano[], saldos: Map<number, number>): Balanco {
  const ativo = contasDoGrupo(contas, saldos, "1", false);
  const passivo = [...contasDoGrupo(contas, saldos, "2.1", true), ...contasDoGrupo(contas, saldos, "2.2", true)];
  const patrimonio = contasDoGrupo(contas, saldos, "2.3", true);
  const totalAtivo = somaGrupo(contas, saldos, "1");
  const totalPassivo = -(somaGrupo(contas, saldos, "2.1") + somaGrupo(contas, saldos, "2.2"));
  const resultadoEmCurso = -(somaGrupo(contas, saldos, "3") + somaGrupo(contas, saldos, "4"));
  const totalPatrimonio = -somaGrupo(contas, saldos, "2.3") + resultadoEmCurso;
  return {
    ativo,
    totalAtivo,
    passivo,
    totalPassivo,
    patrimonio,
    resultadoEmCurso,
    totalPatrimonio,
    diferenca: totalAtivo - totalPassivo - totalPatrimonio,
  };
}
