import { connection } from "next/server";
import { Suspense } from "react";
import { dataBr, formatarCentavos } from "@/lib/contabil/formato";
import { listarContas, saldos } from "@/lib/contabil/livro";
import { ultimoDiaDoMes } from "@/lib/contabil/regras";
import { montarBalanco } from "@/lib/contabil/relatorios";
import { mesAtual } from "../periodo";

function Grupo({ titulo, itens, total }: { titulo: string; itens: { codigo: string; nome: string; valor: number }[]; total: number }) {
  return (
    <table className="tabela self-start">
      <thead>
        <tr>
          <th colSpan={2}>{titulo}</th>
        </tr>
      </thead>
      <tbody>
        {itens.map((i) => (
          <tr key={i.codigo}>
            <td>
              <span className="mr-2 font-mono text-xs text-texto-3">{i.codigo}</span>
              {i.nome}
            </td>
            <td className="text-right tabular-nums">{formatarCentavos(i.valor)}</td>
          </tr>
        ))}
        <tr className="font-semibold">
          <td>Total</td>
          <td className="text-right tabular-nums">{formatarCentavos(total)}</td>
        </tr>
      </tbody>
    </table>
  );
}

async function Balanco({ data }: { data: string }) {
  await connection();
  const [contas, s] = await Promise.all([listarContas(), saldos(data)]);
  const b = montarBalanco(contas, s);
  const patrimonio = [...b.patrimonio, ...(b.resultadoEmCurso ? [{ codigo: "—", nome: "Resultado do exercício em curso", valor: b.resultadoEmCurso }] : [])];
  return (
    <div className="space-y-4">
      <div className="grid gap-5 lg:grid-cols-2">
        <Grupo titulo="Ativo" itens={b.ativo} total={b.totalAtivo} />
        <div className="space-y-5">
          <Grupo titulo="Passivo" itens={b.passivo} total={b.totalPassivo} />
          <Grupo titulo="Patrimônio líquido" itens={patrimonio} total={b.totalPatrimonio} />
        </div>
      </div>
      <p className={`text-sm ${b.diferenca === 0 ? "text-sucesso" : "text-erro"}`}>
        {b.diferenca === 0
          ? `Ativo = Passivo + PL em ${dataBr(data)}.`
          : `Diferença de ${formatarCentavos(b.diferenca)} entre Ativo e Passivo + PL: confira os saldos de abertura.`}
      </p>
    </div>
  );
}

async function Conteudo({ busca: buscaP }: { busca: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const busca = await buscaP;
  const data = typeof busca.data === "string" && /^\d{4}-\d{2}-\d{2}$/.test(busca.data) ? busca.data : ultimoDiaDoMes(mesAtual());
  return (
    <>
      <form method="get" className="mb-5 flex items-end gap-3">
        <div>
          <label className="rotulo" htmlFor="data">
            Posição em
          </label>
          <input id="data" name="data" type="date" defaultValue={data} className="campo" />
        </div>
        <button className="botao">Ver</button>
      </form>
      <Balanco data={data} />
    </>
  );
}

export default function Page(props: PageProps<"/contabilidade/balanco">) {
  return (
    <div className="cartao">
      <h1 className="mb-4 text-lg font-semibold">Balanço patrimonial</h1>
      <Suspense fallback={<p className="text-sm text-texto-3">Carregando…</p>}>
        <Conteudo busca={props.searchParams} />
      </Suspense>
    </div>
  );
}
