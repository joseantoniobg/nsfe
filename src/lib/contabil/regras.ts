/**
 * Regras contábeis puras (sem banco): valores em centavos, montagem dos lançamentos automáticos
 * e validação de partidas dobradas. Tudo aqui é testável isoladamente.
 */

/** Chaves das contas usadas pelos lançamentos automáticos (coluna contas.chave). */
export type ChaveConta =
  | "clientes_pais"
  | "clientes_exterior"
  | "receita_interna"
  | "receita_exportacao"
  | "variacao_ativa"
  | "variacao_passiva"
  | "prolabore_despesa"
  | "prolabore_a_pagar"
  | "inss_a_recolher"
  | "irrf_a_recolher"
  | "das_deducao"
  | "das_a_recolher"
  | "lucros_a_distribuir"
  | "lucros_acumulados"
  | "lucros_distribuidos";

/** Conta referida por chave (automáticos) ou por id (contas escolhidas pelo usuário, ex.: banco). */
export type RefConta = { chave: ChaveConta } | { id: number };

export interface PartidaNova {
  conta: RefConta;
  tipo: "D" | "C";
  centavos: number;
}

export interface LancamentoNovo {
  data: string; // AAAA-MM-DD
  historico: string;
  partidas: PartidaNova[];
}

// ---------- Valores ----------

/** "1234.56" | 1234.56 -> 123456. Arredonda meio centavo para cima (valores monetários vêm com 2 casas). */
export function paraCentavos(valor: string | number): number {
  const n = typeof valor === "number" ? valor : Number(valor);
  if (!Number.isFinite(n)) throw new Error(`Valor inválido: ${valor}`);
  return Math.round(n * 100 + (n >= 0 ? 1e-9 : -1e-9));
}

/** 123456 -> "1234.56" (formato do numeric do Postgres). */
export function deCentavos(centavos: number): string {
  const sinal = centavos < 0 ? "-" : "";
  const abs = Math.abs(centavos);
  return `${sinal}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

/** Percentual sobre um valor em centavos, arredondado ao centavo (ex.: 11% do pró-labore). */
export const percentual = (centavos: number, pct: number) => Math.round((centavos * pct) / 100);

// ---------- Datas ----------

/** "2027-02" -> "2027-02-28". */
export function ultimoDiaDoMes(competencia: string): string {
  const [ano, mes] = competencia.split("-").map(Number);
  const dia = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  return `${competencia}-${String(dia).padStart(2, "0")}`;
}

export const competenciaDe = (data: string) => data.slice(0, 7);

export function diaAnterior(data: string): string {
  const d = new Date(`${data}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

export function mesAnterior(competencia: string): string {
  const [ano, mes] = competencia.split("-").map(Number);
  return mes === 1 ? `${ano - 1}-12` : `${ano}-${String(mes - 1).padStart(2, "0")}`;
}

export function mesSeguinte(competencia: string): string {
  const [ano, mes] = competencia.split("-").map(Number);
  return mes === 12 ? `${ano + 1}-01` : `${ano}-${String(mes + 1).padStart(2, "0")}`;
}

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
export const rotuloMes = (competencia: string) => `${MESES[Number(competencia.slice(5, 7)) - 1]}/${competencia.slice(0, 4)}`;

// ---------- Validação ----------

export function validarLancamento(l: LancamentoNovo): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(l.data)) throw new Error("Data do lançamento inválida.");
  if (!l.historico.trim()) throw new Error("Informe o histórico do lançamento.");
  if (l.partidas.length < 2) throw new Error("O lançamento precisa de ao menos duas partidas.");
  for (const p of l.partidas) {
    if (!Number.isInteger(p.centavos) || p.centavos <= 0) throw new Error("Todas as partidas precisam de valor maior que zero.");
  }
  const dif = l.partidas.reduce((s, p) => s + (p.tipo === "D" ? p.centavos : -p.centavos), 0);
  if (dif !== 0) throw new Error(`Débitos e créditos não batem (diferença de ${deCentavos(Math.abs(dif)).replace(".", ",")}).`);
}

// ---------- Lançamentos automáticos ----------

export interface NotaContabil {
  id: number;
  numero: string; // nº da NFS-e (ou da DPS)
  cliente: string;
  competencia: string; // AAAA-MM-DD
  valor: string; // em reais (exportação: pela PTAX da nota)
  exportacao: boolean;
  moeda?: string | null;
  valorMoeda?: string | null;
}

/** Faturamento: D Clientes / C Receita, na data de competência da nota. */
export function lancamentoNota(n: NotaContabil): LancamentoNovo {
  const centavos = paraCentavos(n.valor);
  const moeda = n.exportacao && n.moeda && n.valorMoeda ? ` (${n.moeda} ${Number(n.valorMoeda).toFixed(2)})` : "";
  return {
    data: n.competencia,
    historico: `NFS-e ${n.numero} - ${n.cliente}${moeda}`,
    partidas: [
      { conta: { chave: n.exportacao ? "clientes_exterior" : "clientes_pais" }, tipo: "D", centavos },
      { conta: { chave: n.exportacao ? "receita_exportacao" : "receita_interna" }, tipo: "C", centavos },
    ],
  };
}

export interface RecebimentoContabil extends NotaContabil {
  recebidoEm: string; // AAAA-MM-DD
  contaBancoId: number;
  valorRecebido?: string | null; // reais creditados; vazio = valor da nota
}

/**
 * Recebimento: D Banco (o que entrou) / C Clientes (valor da nota).
 * Na exportação, a diferença entre o câmbio da nota (PTAX) e o do fechamento é variação cambial.
 */
export function lancamentoRecebimento(r: RecebimentoContabil): LancamentoNovo {
  const nota = paraCentavos(r.valor);
  const recebido = r.valorRecebido ? paraCentavos(r.valorRecebido) : nota;
  const dif = recebido - nota;
  const partidas: PartidaNova[] = [
    { conta: { id: r.contaBancoId }, tipo: "D", centavos: recebido },
    { conta: { chave: r.exportacao ? "clientes_exterior" : "clientes_pais" }, tipo: "C", centavos: nota },
  ];
  if (dif > 0) partidas.push({ conta: { chave: "variacao_ativa" }, tipo: "C", centavos: dif });
  if (dif < 0) partidas.push({ conta: { chave: "variacao_passiva" }, tipo: "D", centavos: -dif });
  return { data: r.recebidoEm, historico: `Recebimento NFS-e ${r.numero} - ${r.cliente}`, partidas };
}

/**
 * Pró-labore do mês, no último dia: D Pró-labore / C Pró-labore a pagar, e a retenção do INSS
 * do sócio (D Pró-labore a pagar / C INSS a recolher). A CPP patronal está dentro do DAS (Anexos III e V).
 */
export function lancamentoProLabore(competencia: string, proLaboreCentavos: number, aliquotaInss: number): LancamentoNovo {
  const inss = percentual(proLaboreCentavos, aliquotaInss);
  return {
    data: ultimoDiaDoMes(competencia),
    historico: `Pró-labore ${rotuloMes(competencia)} (INSS ${String(aliquotaInss).replace(".", ",")}% retido)`,
    partidas: [
      { conta: { chave: "prolabore_despesa" }, tipo: "D", centavos: proLaboreCentavos },
      { conta: { chave: "prolabore_a_pagar" }, tipo: "C", centavos: proLaboreCentavos },
      { conta: { chave: "prolabore_a_pagar" }, tipo: "D", centavos: inss },
      { conta: { chave: "inss_a_recolher" }, tipo: "C", centavos: inss },
    ],
  };
}

/** DAS apurado no PGDAS-D, provisionado no último dia da competência. */
export function lancamentoDas(competencia: string, centavos: number): LancamentoNovo {
  return {
    data: ultimoDiaDoMes(competencia),
    historico: `Simples Nacional (DAS) apurado - ${rotuloMes(competencia)}`,
    partidas: [
      { conta: { chave: "das_deducao" }, tipo: "D", centavos },
      { conta: { chave: "das_a_recolher" }, tipo: "C", centavos },
    ],
  };
}

/** Pagamento de uma obrigação (ou distribuição de lucros) pela conta bancária: D obrigação / C Banco. */
export function lancamentoPagamento(p: { data: string; contaDebitoId: number; contaBancoId: number; centavos: number; historico: string }): LancamentoNovo {
  return {
    data: p.data,
    historico: p.historico,
    partidas: [
      { conta: { id: p.contaDebitoId }, tipo: "D", centavos: p.centavos },
      { conta: { id: p.contaBancoId }, tipo: "C", centavos: p.centavos },
    ],
  };
}
