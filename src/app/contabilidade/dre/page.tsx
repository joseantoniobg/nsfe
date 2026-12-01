import { connection } from "next/server";
import { Suspense } from "react";
import { dataBr, formatarCentavos } from "@/lib/contabil/formato";
import { listarContas, saldos } from "@/lib/contabil/livro";
import { montarDre } from "@/lib/contabil/relatorios";
import { FiltroPeriodo, lerPeriodo } from "../periodo";

async function Dre({ de, ate }: { de: string; ate: string }) {
  await connection();
  const [contas, variacao] = await Promise.all([listarContas(), saldos(ate, de)]);
  const linhas = montarDre(contas, variacao);
  return (
    <table className="tabela max-w-2xl">
      <tbody>
        {linhas.flatMap((l) => [
          <tr key={l.rotulo} className={l.total ? "font-semibold" : ""}>
            <td>{l.rotulo}</td>
            <td className="text-right tabular-nums">{formatarCentavos(l.valor)}</td>
          </tr>,
          ...(l.contas ?? []).map((c) => (
            <tr key={`${l.rotulo}-${c.codigo}`} className="text-texto-3">
              <td className="pl-8 text-xs">
                {c.codigo} {c.nome}
              </td>
              <td className="text-right text-xs tabular-nums">{formatarCentavos(c.valor)}</td>
            </tr>
          )),
        ])}
      </tbody>
      <caption className="caption-bottom pt-3 text-left text-xs text-texto-3">
        De {dataBr(de)} a {dataBr(ate)}.
      </caption>
    </table>
  );
}

async function Conteudo({ busca }: { busca: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const { de, ate } = lerPeriodo(await busca);
  return (
    <>
      <FiltroPeriodo caminho="/contabilidade/dre" de={de} ate={ate} />
      <Dre de={de} ate={ate} />
    </>
  );
}

export default function Page(props: PageProps<"/contabilidade/dre">) {
  return (
    <div className="cartao">
      <h1 className="mb-4 text-lg font-semibold">Demonstração do Resultado</h1>
      <Suspense fallback={<p className="text-sm text-texto-3">Carregando…</p>}>
        <Conteudo busca={props.searchParams} />
      </Suspense>
    </div>
  );
}
