import { and, eq, gte, inArray, lte, or } from "drizzle-orm";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { db } from "@/db";
import { lancamentos, notas } from "@/db/schema";
import { dataBr, formatarCentavos, numero } from "@/lib/contabil/formato";
import { contasDisponivel, listarContas, mesFechado, obrigacoesEmAberto, obterParametros, saldos } from "@/lib/contabil/livro";
import { deCentavos, paraCentavos, rotuloMes, ultimoDiaDoMes } from "@/lib/contabil/regras";
import { montarDre } from "@/lib/contabil/relatorios";
import { formatarMoeda } from "@/lib/nfse/formatos";
import { ExcluirLancamento, FecharMes, FormDas, FormPagamento, GerarLancamentos, RecebimentoNota } from "./componentes";
import { lerMes, SeletorMes } from "./periodo";

async function Fechamento({ mes }: { mes: string }) {
  await connection();
  const inicio = `${mes}-01`;
  const fim = ultimoDiaDoMes(mes);
  const [param, fechado, lista, bancos, obrigacoes, variacao, saldoFim, notasMes, das, pagamentos] = await Promise.all([
    obterParametros(),
    mesFechado(mes),
    listarContas(),
    contasDisponivel(),
    obrigacoesEmAberto(fim),
    saldos(fim, inicio),
    saldos(fim),
    db.query.notas.findMany({
      where: and(
        eq(notas.ambiente, "1"),
        eq(notas.status, "emitida"),
        or(and(gte(notas.competencia, inicio), lte(notas.competencia, fim)), and(gte(notas.recebidoEm, inicio), lte(notas.recebidoEm, fim))),
      ),
      with: { cliente: true, contaRecebimento: true },
      orderBy: notas.competencia,
    }),
    db.query.lancamentos.findFirst({ where: and(eq(lancamentos.origem, "das"), eq(lancamentos.origemRef, mes)), with: { partidas: true } }),
    db.query.lancamentos.findMany({
      where: and(inArray(lancamentos.origem, ["pagamento"]), gte(lancamentos.data, inicio), lte(lancamentos.data, fim)),
      with: { partidas: true },
      orderBy: lancamentos.data,
    }),
  ]);

  const valorDas = das ? numero(das.partidas.filter((p) => p.tipo === "D").reduce((s, p) => s + paraCentavos(p.valor), 0)) : "";
  const dre = montarDre(lista, variacao);
  const lucrosDistribuidos = lista.find((c) => c.chave === "lucros_distribuidos");
  const opcoesPagamento = [
    ...obrigacoes.map((o) => ({ id: o.conta.id, codigo: o.conta.codigo, nome: o.conta.nome, saldo: deCentavos(o.centavos).replace(".", ",") })),
    ...(lucrosDistribuidos ? [{ id: lucrosDistribuidos.id, codigo: lucrosDistribuidos.codigo, nome: "Distribuição de lucros ao sócio" }] : []),
  ];
  const antesDoInicio = fim < param.inicioEscrituracao;

  return (
    <div className="space-y-5">
      <div className="cartao flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">Fechamento de {rotuloMes(mes)}</h1>
          <p className="text-sm text-texto-3">
            {fechado ? "Mês fechado: lançamentos travados." : "Mês aberto."}
            {antesDoInicio && ` A escrituração começa em ${dataBr(param.inicioEscrituracao)}.`}
          </p>
        </div>
        <SeletorMes caminho="/contabilidade" mes={mes} />
      </div>

      <section className="cartao space-y-4">
        <h2 className="font-semibold">1. Notas e recebimentos</h2>
        {notasMes.length ? (
          <div className="rolagem-tabela">
            <table className="tabela">
              <thead>
                <tr>
                  <th>NFS-e</th>
                  <th>Cliente</th>
                  <th>Competência</th>
                  <th className="text-right">Valor</th>
                  <th>Recebimento</th>
                </tr>
              </thead>
              <tbody>
                {notasMes.map((n) => (
                  <tr key={n.id}>
                    <td>
                      <Link className="link" href={`/notas/${n.id}`}>
                        {n.numeroNfse ?? `DPS ${n.numeroDps}`}
                      </Link>
                    </td>
                    <td>{n.cliente.nome}</td>
                    <td>{dataBr(n.competencia)}</td>
                    <td className="text-right tabular-nums">
                      {formatarMoeda(n.valor)}
                      {n.moeda && <span className="block text-xs text-texto-3">{`${n.moeda} ${Number(n.valorMoeda).toFixed(2)}`}</span>}
                    </td>
                    <td>
                      <RecebimentoNota
                        id={n.id}
                        exportacao={!!n.moeda}
                        recebidoEm={n.recebidoEm}
                        contaId={n.contaRecebimentoId}
                        valorRecebido={n.valorRecebido}
                        contas={bancos.map((b) => ({ id: b.id, nome: b.nome }))}
                        desabilitado={fechado}
                      >
                        {n.recebidoEm && (
                          <span>
                            {dataBr(n.recebidoEm)} · {n.contaRecebimento?.nome ?? "sem conta"}
                            {n.valorRecebido && n.valorRecebido !== n.valor && (
                              <span className="block text-xs text-texto-3">recebido {formatarMoeda(n.valorRecebido)}</span>
                            )}
                          </span>
                        )}
                      </RecebimentoNota>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-texto-3">Nenhuma nota de produção com competência ou recebimento neste mês.</p>
        )}
        <p className="ajuda">
          Gera faturamento (D Clientes / C Receita), recebimentos com variação cambial e o pró-labore do mês. Pode rodar quantas vezes quiser: o que não
          mudou fica como está.
        </p>
        <GerarLancamentos competencia={mes} desabilitado={fechado} />
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="cartao space-y-3">
          <h2 className="font-semibold">2. DAS do mês</h2>
          <FormDas competencia={mes} valor={valorDas} desabilitado={fechado} />
        </section>

        <section className="cartao space-y-3">
          <h2 className="font-semibold">3. Pagamentos e distribuição de lucros</h2>
          {bancos.length ? (
            <FormPagamento
              obrigacoes={opcoesPagamento}
              bancos={bancos.map((b) => ({ id: b.id, codigo: b.codigo, nome: b.nome }))}
              dataPadrao={fim}
              desabilitado={fechado}
            />
          ) : (
            <p className="text-sm text-texto-3">Cadastre as contas bancárias no plano de contas (grupo Disponível).</p>
          )}
          {pagamentos.length > 0 && (
            <ul className="space-y-1 border-t border-linha pt-3 text-sm">
              {pagamentos.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3">
                  <span>
                    {dataBr(p.data)} · {p.historico}
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="tabular-nums">{formatarMoeda(p.partidas.find((x) => x.tipo === "D")!.valor)}</span>
                    {!fechado && <ExcluirLancamento id={p.id} />}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="cartao space-y-4">
        <h2 className="font-semibold">4. Conferência e fechamento</h2>
        <div className="grid gap-5 md:grid-cols-2">
          <table className="tabela">
            <tbody>
              {dre.map((l) => (
                <tr key={l.rotulo}>
                  <td className={l.total ? "font-semibold" : ""}>{l.rotulo}</td>
                  <td className={`text-right tabular-nums ${l.total ? "font-semibold" : ""}`}>{formatarCentavos(l.valor)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <table className="tabela">
            <tbody>
              {bancos.map((b) => (
                <tr key={b.id}>
                  <td>Saldo {b.nome}</td>
                  <td className="text-right tabular-nums">{formatarCentavos(saldoFim.get(b.id) ?? 0)}</td>
                </tr>
              ))}
              {obrigacoes.map((o) => (
                <tr key={o.conta.id}>
                  <td>{o.conta.nome} (em aberto)</td>
                  <td className="text-right tabular-nums">{formatarCentavos(o.centavos)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="ajuda">Confira os saldos dos bancos com os extratos de {dataBr(fim)} antes de fechar.</p>
        <FecharMes competencia={mes} fechado={fechado} />
      </section>
    </div>
  );
}

async function Conteudo({ busca }: { busca: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  return <Fechamento mes={lerMes(await busca)} />;
}

export default function Page(props: PageProps<"/contabilidade">) {
  return (
    <Suspense fallback={<p className="text-sm text-texto-3">Carregando…</p>}>
      <Conteudo busca={props.searchParams} />
    </Suspense>
  );
}
