import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { dataBr, formatarSaldo, numero } from "@/lib/contabil/formato";
import { listarContas, movimentos } from "@/lib/contabil/livro";
import { montarBalancete } from "@/lib/contabil/relatorios";
import { FiltroPeriodo, lerPeriodo } from "../periodo";

async function Tabela({ de, ate }: { de: string; ate: string }) {
  await connection();
  const [contas, movs] = await Promise.all([listarContas(), movimentos(de, ate)]);
  const linhas = montarBalancete(contas, movs);
  if (!linhas.length) return <p className="text-sm text-texto-3">Sem saldos nem movimento no período.</p>;
  const raiz = linhas.filter((l) => l.nivel === 1);
  const totalD = raiz.reduce((s, l) => s + l.debitos, 0);
  const totalC = raiz.reduce((s, l) => s + l.creditos, 0);
  return (
    <div className="rolagem-tabela">
      <table className="tabela">
        <thead>
          <tr>
            <th>Conta</th>
            <th className="text-right">Saldo anterior</th>
            <th className="text-right">Débitos</th>
            <th className="text-right">Créditos</th>
            <th className="text-right">Saldo atual</th>
          </tr>
        </thead>
        <tbody>
          {linhas.map((l) => (
            <tr key={l.id} className={l.analitica ? "" : "font-medium"}>
              <td style={{ paddingLeft: `${l.nivel * 0.75}rem` }}>
                <span className="mr-2 font-mono text-xs text-texto-3">{l.codigo}</span>
                {l.analitica ? (
                  <Link className="hover:underline" href={`/contabilidade/razao?conta=${l.id}&de=${de}&ate=${ate}`}>
                    {l.nome}
                  </Link>
                ) : (
                  l.nome
                )}
              </td>
              <td className="text-right tabular-nums">{formatarSaldo(l.anterior)}</td>
              <td className="text-right tabular-nums">{numero(l.debitos)}</td>
              <td className="text-right tabular-nums">{numero(l.creditos)}</td>
              <td className="text-right tabular-nums">{formatarSaldo(l.atual)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="font-semibold">
            <td className="px-3 py-2.5">Totais do período</td>
            <td />
            <td className="px-3 py-2.5 text-right tabular-nums">{numero(totalD)}</td>
            <td className="px-3 py-2.5 text-right tabular-nums">{numero(totalC)}</td>
            <td className={`px-3 py-2.5 text-right text-xs ${totalD === totalC ? "text-sucesso" : "text-erro"}`}>
              {totalD === totalC ? "débitos = créditos" : "DIVERGÊNCIA"}
            </td>
          </tr>
        </tfoot>
      </table>
      <p className="ajuda mt-3">
        Período de {dataBr(de)} a {dataBr(ate)}. D = saldo devedor, C = saldo credor.
      </p>
    </div>
  );
}

async function Conteudo({ busca }: { busca: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const { de, ate } = lerPeriodo(await busca);
  return (
    <>
      <FiltroPeriodo caminho="/contabilidade/balancete" de={de} ate={ate} />
      <Tabela de={de} ate={ate} />
    </>
  );
}

export default function Page(props: PageProps<"/contabilidade/balancete">) {
  return (
    <div className="cartao">
      <h1 className="mb-4 text-lg font-semibold">Balancete de verificação</h1>
      <Suspense fallback={<p className="text-sm text-texto-3">Carregando…</p>}>
        <Conteudo busca={props.searchParams} />
      </Suspense>
    </div>
  );
}
