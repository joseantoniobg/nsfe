import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { dataBr, ROTULO_ORIGEM } from "@/lib/contabil/formato";
import { lancamentosDoPeriodo, mesFechado } from "@/lib/contabil/livro";
import { ultimoDiaDoMes } from "@/lib/contabil/regras";
import { formatarMoeda } from "@/lib/nfse/formatos";
import { ExcluirLancamento } from "../componentes";
import { lerMes, SeletorMes } from "../periodo";

async function Lista({ mes }: { mes: string }) {
  await connection();
  const [lista, fechado] = await Promise.all([lancamentosDoPeriodo(`${mes}-01`, ultimoDiaDoMes(mes)), mesFechado(mes)]);
  if (!lista.length) return <p className="text-sm text-texto-3">Nenhum lançamento neste mês.</p>;
  return (
    <div className="rolagem-tabela">
      <table className="tabela">
        <thead>
          <tr>
            <th>Data</th>
            <th>Histórico / partidas</th>
            <th className="text-right">Débito</th>
            <th className="text-right">Crédito</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {lista.map((l) => (
            <tr key={l.id} className="align-top">
              <td className="whitespace-nowrap">
                {dataBr(l.data)}
                <span className="block text-xs text-texto-3">
                  #{l.id} · {ROTULO_ORIGEM[l.origem]}
                </span>
              </td>
              <td>
                <p className="font-medium">{l.historico}</p>
                <ul className="mt-1 space-y-0.5 text-xs text-texto-2">
                  {l.partidas.map((p) => (
                    <li key={p.id} className={p.tipo === "C" ? "pl-6" : ""}>
                      <Link className="hover:underline" href={`/contabilidade/razao?conta=${p.contaId}&de=${l.data.slice(0, 8)}01&ate=${ultimoDiaDoMes(l.data.slice(0, 7))}`}>
                        {p.tipo === "D" ? "D" : "C"} {p.conta.codigo} {p.conta.nome}
                      </Link>
                    </li>
                  ))}
                </ul>
              </td>
              <td className="text-right text-xs tabular-nums">
                <div className="h-5" />
                {l.partidas.map((p) => (
                  <div key={p.id}>{p.tipo === "D" ? formatarMoeda(p.valor) : " "}</div>
                ))}
              </td>
              <td className="text-right text-xs tabular-nums">
                <div className="h-5" />
                {l.partidas.map((p) => (
                  <div key={p.id}>{p.tipo === "C" ? formatarMoeda(p.valor) : " "}</div>
                ))}
              </td>
              <td className="text-right">{!fechado && <ExcluirLancamento id={l.id} />}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

async function Conteudo({ busca }: { busca: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const mes = lerMes(await busca);
  return (
    <div className="cartao">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-semibold">Lançamentos</h1>
        <div className="flex items-center gap-3">
          <SeletorMes caminho="/contabilidade/lancamentos" mes={mes} />
          <Link className="botao" href={`/contabilidade/lancamentos/novo?mes=${mes}`}>
            Novo lançamento
          </Link>
        </div>
      </div>
      <p className="ajuda mb-4">Lançamentos automáticos excluídos voltam ao gerar os lançamentos do mês de novo.</p>
      <Lista mes={mes} />
    </div>
  );
}

export default function Page(props: PageProps<"/contabilidade/lancamentos">) {
  return (
    <Suspense fallback={<p className="text-sm text-texto-3">Carregando…</p>}>
      <Conteudo busca={props.searchParams} />
    </Suspense>
  );
}
