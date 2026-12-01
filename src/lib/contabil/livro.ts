import "server-only";
import { and, asc, eq, gte, inArray, isNotNull, lt, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  clientes,
  contas,
  lancamentos,
  notas,
  parametrosContabeis,
  partidas,
  periodosFechados,
  salariosMinimos,
  servicos,
  type Conta,
  type ParametrosContabeis,
} from "@/db/schema";
import {
  competenciaDe,
  deCentavos,
  diaAnterior,
  lancamentoDas,
  lancamentoNota,
  lancamentoProLabore,
  lancamentoRecebimento,
  paraCentavos,
  percentual,
  rotuloMes,
  ultimoDiaDoMes,
  validarLancamento,
  type ChaveConta,
  type LancamentoNovo,
  type NotaContabil,
} from "./regras";
import type { Movimento } from "./relatorios";

type Origem = NonNullable<(typeof lancamentos.$inferInsert)["origem"]>;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Executor = typeof db | Tx;

/** Prefixo do grupo "Disponível" (caixa e bancos). */
export const PREFIXO_DISPONIVEL = "1.1.1.";

// ---------- Cadastros ----------

export async function obterParametros(): Promise<ParametrosContabeis> {
  const p = await db.query.parametrosContabeis.findFirst();
  if (p) return p;
  const [criado] = await db.insert(parametrosContabeis).values({ id: 1 }).onConflictDoNothing().returning();
  return criado ?? (await db.query.parametrosContabeis.findFirst())!;
}

export async function listarContas(): Promise<Conta[]> {
  return db.query.contas.findMany({ orderBy: asc(contas.codigo) });
}

/** Contas do disponível (caixa e bancos) para escolher onde o dinheiro entrou ou saiu. */
export async function contasDisponivel(): Promise<Conta[]> {
  const lista = (await listarContas()).filter((c) => c.analitica && c.ativa && c.codigo.startsWith(PREFIXO_DISPONIVEL));
  // Bancos primeiro; o caixa (1.1.1.01) quase não é usado numa empresa só de serviços.
  return [...lista.filter((c) => c.codigo !== "1.1.1.01"), ...lista.filter((c) => c.codigo === "1.1.1.01")];
}

export async function salarioMinimo(ano: number): Promise<number | null> {
  const s = await db.query.salariosMinimos.findFirst({ where: eq(salariosMinimos.ano, ano) });
  return s ? paraCentavos(s.valor) : null;
}

// ---------- Gravação ----------

async function resolverContas(ex: Executor, l: LancamentoNovo): Promise<{ contaId: number; tipo: "D" | "C"; valor: string }[]> {
  const chaves = l.partidas.flatMap((p) => ("chave" in p.conta ? [p.conta.chave] : []));
  const porChave = new Map<string, number>();
  if (chaves.length) {
    const rows = await ex.select({ id: contas.id, chave: contas.chave }).from(contas).where(inArray(contas.chave, chaves));
    for (const r of rows) porChave.set(r.chave!, r.id);
  }
  return l.partidas.map((p) => {
    const contaId = "id" in p.conta ? p.conta.id : porChave.get(p.conta.chave);
    if (!contaId) throw new Error(`Conta do plano não encontrada para a chave "${(p.conta as { chave: ChaveConta }).chave}".`);
    return { contaId, tipo: p.tipo, valor: deCentavos(p.centavos) };
  });
}

/** Grava um lançamento validado. Os triggers do banco conferem débito = crédito e período aberto. */
export async function registrarLancamento(l: LancamentoNovo, origem: Origem = "manual", origemRef: string | null = null, ex: Executor = db) {
  validarLancamento(l);
  const itens = await resolverContas(ex, l);
  const gravar = async (tx: Executor) => {
    const [criado] = await tx.insert(lancamentos).values({ data: l.data, historico: l.historico.trim(), origem, origemRef }).returning();
    await tx.insert(partidas).values(itens.map((i) => ({ ...i, lancamentoId: criado.id })));
    return criado;
  };
  return ex === db ? db.transaction(gravar) : gravar(ex);
}

/** Assinatura do conteúdo, para não regravar um lançamento automático que não mudou. */
function assinatura(data: string, historico: string, itens: { contaId: number; tipo: string; valor: string }[]) {
  const ps = itens.map((i) => `${i.contaId}${i.tipo}${Number(i.valor).toFixed(2)}`).sort();
  return `${data}|${historico}|${ps.join(",")}`;
}

type Resultado = "criado" | "atualizado" | "igual";

/** Cria ou substitui o lançamento automático de uma origem (idempotente). */
async function sincronizar(origem: Origem, ref: string, l: LancamentoNovo): Promise<Resultado> {
  validarLancamento(l);
  return db.transaction(async (tx) => {
    const itens = await resolverContas(tx, l);
    const atual = await tx.query.lancamentos.findFirst({
      where: and(eq(lancamentos.origem, origem), eq(lancamentos.origemRef, ref)),
      with: { partidas: true },
    });
    if (atual) {
      if (assinatura(atual.data, atual.historico, atual.partidas) === assinatura(l.data, l.historico, itens)) return "igual";
      await tx.delete(lancamentos).where(eq(lancamentos.id, atual.id));
    }
    await registrarLancamento(l, origem, ref, tx);
    return atual ? "atualizado" : "criado";
  });
}

async function removerOrigem(origem: Origem, ref: string): Promise<boolean> {
  const r = await db
    .delete(lancamentos)
    .where(and(eq(lancamentos.origem, origem), eq(lancamentos.origemRef, ref)))
    .returning({ id: lancamentos.id });
  return r.length > 0;
}

export async function excluirLancamento(id: number) {
  await db.delete(lancamentos).where(eq(lancamentos.id, id));
}

// ---------- Lançamentos automáticos do mês ----------

export interface ResumoSincronizacao {
  criados: number;
  atualizados: number;
  removidos: number;
  pendencias: string[];
}

const numeroNota = (n: { numeroNfse: string | null; numeroDps: number }) => n.numeroNfse ?? `DPS ${n.numeroDps}`;

/**
 * Gera (ou atualiza) os lançamentos automáticos de uma competência AAAA-MM:
 * faturamento das notas, recebimentos e pró-labore. Só considera notas de produção.
 */
export async function sincronizarMes(competencia: string): Promise<ResumoSincronizacao> {
  if (await mesFechado(competencia)) throw new Error(`${rotuloMes(competencia)} está fechado. Reabra o mês para regerar os lançamentos.`);
  const param = await obterParametros();
  const resumo: ResumoSincronizacao = { criados: 0, atualizados: 0, removidos: 0, pendencias: [] };
  const conta = (r: Resultado) => {
    if (r === "criado") resumo.criados++;
    if (r === "atualizado") resumo.atualizados++;
  };
  const inicio = `${competencia}-01`;
  const fim = ultimoDiaDoMes(competencia);
  if (fim < param.inicioEscrituracao) {
    resumo.pendencias.push(`A escrituração começa em ${param.inicioEscrituracao.split("-").reverse().join("/")}.`);
    return resumo;
  }
  const desde = inicio < param.inicioEscrituracao ? param.inicioEscrituracao : inicio;

  const colunas = {
    id: notas.id,
    numeroNfse: notas.numeroNfse,
    numeroDps: notas.numeroDps,
    status: notas.status,
    competencia: notas.competencia,
    valor: notas.valor,
    moeda: notas.moeda,
    valorMoeda: notas.valorMoeda,
    valorRecebido: notas.valorRecebido,
    recebidoEm: notas.recebidoEm,
    contaRecebimentoId: notas.contaRecebimentoId,
    cliente: clientes.nome,
    comExt: servicos.comExt,
  };
  const base = () =>
    db
      .select(colunas)
      .from(notas)
      .innerJoin(clientes, eq(notas.clienteId, clientes.id))
      .leftJoin(servicos, eq(notas.servicoId, servicos.id));
  const paraContabil = (n: Awaited<ReturnType<typeof base>>[number]): NotaContabil => ({
    id: n.id,
    numero: numeroNota(n),
    cliente: n.cliente,
    competencia: n.competencia,
    valor: n.valor,
    exportacao: !!(n.moeda || n.comExt),
    moeda: n.moeda,
    valorMoeda: n.valorMoeda,
  });

  // 1) Faturamento: notas com competência no mês.
  const doMes = await base().where(
    and(eq(notas.ambiente, "1"), inArray(notas.status, ["emitida", "cancelada"]), gte(notas.competencia, desde), lte(notas.competencia, fim)),
  );
  for (const n of doMes) {
    const ref = `nota:${n.id}`;
    if (n.status === "cancelada") {
      if (await removerOrigem("nota", ref)) resumo.removidos++;
      continue;
    }
    conta(await sincronizar("nota", ref, lancamentoNota(paraContabil(n))));
  }

  // 2) Recebimentos com data no mês. Nota cancelada não tem recebimento.
  const recebidas = await base().where(
    and(eq(notas.ambiente, "1"), isNotNull(notas.recebidoEm), gte(notas.recebidoEm, desde), lte(notas.recebidoEm, fim)),
  );
  for (const n of recebidas) {
    const ref = `nota:${n.id}`;
    if (n.status !== "emitida" || !n.contaRecebimentoId) {
      if (await removerOrigem("recebimento", ref)) resumo.removidos++;
      if (n.status === "emitida") resumo.pendencias.push(`NFS-e ${numeroNota(n)}: recebimento sem conta bancária.`);
      continue;
    }
    if (n.competencia < param.inicioEscrituracao) {
      resumo.pendencias.push(`NFS-e ${numeroNota(n)} é anterior ao início da escrituração: confira se ela está no saldo de abertura de Clientes.`);
    }
    conta(
      await sincronizar(
        "recebimento",
        ref,
        lancamentoRecebimento({ ...paraContabil(n), recebidoEm: n.recebidoEm!, contaBancoId: n.contaRecebimentoId, valorRecebido: n.valorRecebido }),
      ),
    );
  }
  // Recebimentos que saíram do mês (data alterada ou apagada) deixam de valer aqui.
  const refsRecebidas = new Set(recebidas.map((n) => `nota:${n.id}`));
  const antigos = await db
    .select({ id: lancamentos.id, ref: lancamentos.origemRef })
    .from(lancamentos)
    .where(and(eq(lancamentos.origem, "recebimento"), gte(lancamentos.data, desde), lte(lancamentos.data, fim)));
  for (const a of antigos) {
    if (a.ref && !refsRecebidas.has(a.ref)) {
      await db.delete(lancamentos).where(eq(lancamentos.id, a.id));
      resumo.removidos++;
    }
  }

  // Notas do mês ainda sem recebimento informado.
  const semRecebimento = doMes.filter((n) => n.status === "emitida" && !n.recebidoEm);
  for (const n of semRecebimento) resumo.pendencias.push(`NFS-e ${numeroNota(n)} (${n.cliente}) sem data de recebimento.`);

  // 3) Pró-labore.
  const sm = await salarioMinimo(Number(competencia.slice(0, 4)));
  if (sm === null) {
    resumo.pendencias.push(`Cadastre o salário mínimo de ${competencia.slice(0, 4)} em Parâmetros para gerar o pró-labore.`);
  } else {
    const proLabore = percentual(sm, Number(param.proLaboreSalarios) * 100);
    conta(await sincronizar("prolabore", competencia, lancamentoProLabore(competencia, proLabore, Number(param.aliquotaInss))));
  }

  // 4) DAS: depende do valor apurado no PGDAS-D.
  const das = await db.query.lancamentos.findFirst({ where: and(eq(lancamentos.origem, "das"), eq(lancamentos.origemRef, competencia)) });
  if (!das) resumo.pendencias.push(`Informe o DAS de ${rotuloMes(competencia)} apurado no PGDAS-D.`);

  return resumo;
}

export async function registrarDas(competencia: string, centavos: number) {
  if (centavos <= 0) {
    await removerOrigem("das", competencia);
    return;
  }
  await sincronizar("das", competencia, lancamentoDas(competencia, centavos));
}

// ---------- Fechamento ----------

export async function mesFechado(competencia: string): Promise<boolean> {
  return !!(await db.query.periodosFechados.findFirst({ where: eq(periodosFechados.competencia, competencia) }));
}

export async function mesesFechados(): Promise<string[]> {
  return (await db.select().from(periodosFechados).orderBy(asc(periodosFechados.competencia))).map((p) => p.competencia);
}

export async function fecharMes(competencia: string) {
  await db.insert(periodosFechados).values({ competencia }).onConflictDoNothing();
}

export async function reabrirMes(competencia: string) {
  await db.delete(periodosFechados).where(eq(periodosFechados.competencia, competencia));
}

// ---------- Consultas ----------

const sinal = sql<string>`case when ${partidas.tipo} = 'D' then ${partidas.valor} else -${partidas.valor} end`;

/** Movimento por conta: saldo antes de `de` e débitos/créditos entre `de` e `ate` (inclusive). */
export async function movimentos(de: string, ate: string): Promise<Movimento[]> {
  const rows = await db
    .select({
      contaId: partidas.contaId,
      anterior: sql<string>`coalesce(sum(${sinal}) filter (where ${lancamentos.data} < ${de}), 0)`,
      debitos: sql<string>`coalesce(sum(${partidas.valor}) filter (where ${partidas.tipo} = 'D' and ${lancamentos.data} >= ${de}), 0)`,
      creditos: sql<string>`coalesce(sum(${partidas.valor}) filter (where ${partidas.tipo} = 'C' and ${lancamentos.data} >= ${de}), 0)`,
    })
    .from(partidas)
    .innerJoin(lancamentos, eq(partidas.lancamentoId, lancamentos.id))
    .where(lte(lancamentos.data, ate))
    .groupBy(partidas.contaId);
  return rows.map((r) => ({ contaId: r.contaId, anterior: paraCentavos(r.anterior), debitos: paraCentavos(r.debitos), creditos: paraCentavos(r.creditos) }));
}

/** Saldo (D - C) por conta: acumulado até `ate`, ou só a variação entre `de` e `ate`. */
export async function saldos(ate: string, de?: string): Promise<Map<number, number>> {
  const rows = await db
    .select({ contaId: partidas.contaId, saldo: sql<string>`sum(${sinal})` })
    .from(partidas)
    .innerJoin(lancamentos, eq(partidas.lancamentoId, lancamentos.id))
    .where(and(lte(lancamentos.data, ate), de ? gte(lancamentos.data, de) : undefined))
    .groupBy(partidas.contaId);
  return new Map(rows.map((r) => [r.contaId, paraCentavos(r.saldo)]));
}

export async function razao(contaId: number, de: string, ate: string) {
  const [{ anterior }] = await db
    .select({ anterior: sql<string>`coalesce(sum(${sinal}), 0)` })
    .from(partidas)
    .innerJoin(lancamentos, eq(partidas.lancamentoId, lancamentos.id))
    .where(and(eq(partidas.contaId, contaId), lt(lancamentos.data, de)));
  const linhas = await db
    .select({
      lancamentoId: lancamentos.id,
      data: lancamentos.data,
      historico: lancamentos.historico,
      origem: lancamentos.origem,
      tipo: partidas.tipo,
      valor: partidas.valor,
    })
    .from(partidas)
    .innerJoin(lancamentos, eq(partidas.lancamentoId, lancamentos.id))
    .where(and(eq(partidas.contaId, contaId), gte(lancamentos.data, de), lte(lancamentos.data, ate)))
    .orderBy(asc(lancamentos.data), asc(lancamentos.id), asc(partidas.id));
  let saldo = paraCentavos(anterior);
  const inicial = saldo;
  return {
    anterior: inicial,
    linhas: linhas.map((l) => {
      const v = paraCentavos(l.valor);
      saldo += l.tipo === "D" ? v : -v;
      return { ...l, centavos: v, saldo };
    }),
    final: saldo,
  };
}

export async function lancamentosDoPeriodo(de: string, ate: string) {
  return db.query.lancamentos.findMany({
    where: and(gte(lancamentos.data, de), lte(lancamentos.data, ate)),
    with: { partidas: { with: { conta: true } } },
    orderBy: [asc(lancamentos.data), asc(lancamentos.id)],
  });
}

/** Obrigações (passivo circulante e lucros a distribuir) com saldo credor numa data. */
export async function obrigacoesEmAberto(ate: string) {
  const [lista, s] = await Promise.all([listarContas(), saldos(ate)]);
  return lista
    .filter((c) => c.analitica && c.codigo.startsWith("2.1."))
    .map((c) => ({ conta: c, centavos: -(s.get(c.id) ?? 0) }))
    .filter((o) => o.centavos > 0);
}

// ---------- Saldos de abertura ----------

/** Data do lançamento de abertura: véspera do início da escrituração. */
export async function dataAbertura() {
  return diaAnterior((await obterParametros()).inicioEscrituracao);
}

export async function lancamentoDeAbertura() {
  return db.query.lancamentos.findFirst({
    where: and(eq(lancamentos.origem, "abertura"), eq(lancamentos.origemRef, "abertura")),
    with: { partidas: true },
  });
}

/** Grava (ou substitui) os saldos de abertura. Valores positivos no lado da natureza da conta. */
export async function salvarAbertura(valores: { contaId: number; centavos: number }[]) {
  const lista = await listarContas();
  const porId = new Map(lista.map((c) => [c.id, c]));
  const itens = valores
    .filter((v) => v.centavos !== 0)
    .map((v) => {
      const c = porId.get(v.contaId);
      if (!c?.analitica || !(c.codigo.startsWith("1.") || c.codigo.startsWith("2."))) throw new Error("Saldo de abertura só em contas analíticas do Balanço.");
      const tipo = (v.centavos > 0) === (c.natureza === "D") ? ("D" as const) : ("C" as const);
      return { conta: { id: c.id }, tipo, centavos: Math.abs(v.centavos) };
    });
  if (!itens.length) {
    await removerOrigem("abertura", "abertura");
    return;
  }
  const data = await dataAbertura();
  await sincronizar("abertura", "abertura", { data, historico: `Saldos de abertura em ${data.split("-").reverse().join("/")}`, partidas: itens });
}

// ---------- Recebimento da nota ----------

export async function salvarRecebimento(notaId: number, dados: { recebidoEm: string | null; contaId: number | null; valorRecebido: string | null }) {
  const nota = await db.query.notas.findFirst({ where: eq(notas.id, notaId) });
  if (!nota) throw new Error("Nota não encontrada.");
  // Período fechado: o recebimento contabilizado não pode mudar silenciosamente.
  for (const d of [nota.recebidoEm, dados.recebidoEm]) {
    if (d && (await mesFechado(competenciaDe(d)))) throw new Error(`${rotuloMes(competenciaDe(d))} está fechado. Reabra o mês para alterar o recebimento.`);
  }
  await db
    .update(notas)
    .set({ recebidoEm: dados.recebidoEm, contaRecebimentoId: dados.contaId, valorRecebido: dados.valorRecebido })
    .where(eq(notas.id, notaId));
}
