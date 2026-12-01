import { connection } from "next/server";
import { Suspense } from "react";
import { dataBr, formatarSaldo, numero, ROTULO_ORIGEM } from "@/lib/contabil/formato";
import { listarContas, razao } from "@/lib/contabil/livro";
import { FiltroPeriodo, lerPeriodo } from "../periodo";

async function Razao({ contaId, de, ate }: { contaId: number; de: string; ate: string }) {
  await connection();
  const r = await razao(contaId, de, ate);
  return (
    <div className="rolagem-tabela">
      <table className="tabela">
        <thead>
          <tr>
            <th>Data</th>
            <th>Histórico</th>
            <th className="text-right">Débito</th>
            <th className="text-right">Crédito</th>
            <th className="text-right">Saldo</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>{dataBr(de)}</td>
            <td className="text-texto-3">Saldo anterior</td>
            <td />
            <td />
            <td className="text-right tabular-nums">{formatarSaldo(r.anterior)}</td>
          </tr>
          {r.linhas.map((l, i) => (
            <tr key={i}>
              <td className="whitespace-nowrap">{dataBr(l.data)}</td>
              <td>
                {l.historico}
                <span className="ml-2 text-xs text-texto-3">
                  #{l.lancamentoId} · {ROTULO_ORIGEM[l.origem]}
                </span>
              </td>
              <td className="text-right tabular-nums">{l.tipo === "D" ? numero(l.centavos) : ""}</td>
              <td className="text-right tabular-nums">{l.tipo === "C" ? numero(l.centavos) : ""}</td>
              <td className="text-right tabular-nums">{formatarSaldo(l.saldo)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="font-semibold">
            <td className="px-3 py-2.5" colSpan={4}>
              Saldo em {dataBr(ate)}
            </td>
            <td className="px-3 py-2.5 text-right tabular-nums">{formatarSaldo(r.final)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

async function Conteudo({ busca: buscaP }: { busca: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const busca = await buscaP;
  const { de, ate } = lerPeriodo(busca);
  const contas = (await listarContas()).filter((c) => c.analitica);
  const contaId = Number(busca.conta) || contas[0]?.id;
  const seletor = (
    <div>
      <label className="rotulo" htmlFor="conta">
        Conta
      </label>
      <select id="conta" name="conta" className="campo" defaultValue={contaId}>
        {contas.map((c) => (
          <option key={c.id} value={c.id}>
            {c.codigo} - {c.nome}
          </option>
        ))}
      </select>
    </div>
  );
  return (
    <>
      <FiltroPeriodo caminho="/contabilidade/razao" de={de} ate={ate} extra={seletor} manter={{ conta: String(contaId) }} />
      {contaId && <Razao contaId={contaId} de={de} ate={ate} />}
    </>
  );
}

export default function Page(props: PageProps<"/contabilidade/razao">) {
  return (
    <div className="cartao">
      <h1 className="mb-4 text-lg font-semibold">Razão</h1>
      <Suspense fallback={<p className="text-sm text-texto-3">Carregando…</p>}>
        <Conteudo busca={props.searchParams} />
      </Suspense>
    </div>
  );
}
