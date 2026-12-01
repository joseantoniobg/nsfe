import { connection } from "next/server";
import { Suspense } from "react";
import { listarContas } from "@/lib/contabil/livro";
import { compararCodigos } from "@/lib/contabil/relatorios";
import { criarContaAction } from "../actions";
import { AlternarConta, FormAcao, RenomearConta } from "../componentes";

async function Plano() {
  await connection();
  const contas = (await listarContas()).sort((a, b) => compararCodigos(a.codigo, b.codigo));
  const grupos = contas.filter((c) => !c.analitica);
  return (
    <div className="space-y-6">
      <div className="rolagem-tabela">
        <table className="tabela">
          <thead>
            <tr>
              <th>Código</th>
              <th>Nome</th>
              <th>Natureza</th>
              <th>Tipo</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {contas.map((c) => {
              const nivel = c.codigo.split(".").length;
              return (
                <tr key={c.id} className={c.ativa ? "" : "text-texto-4"}>
                  <td className="font-mono text-xs">{c.codigo}</td>
                  <td style={{ paddingLeft: `${nivel * 0.75}rem` }} className={c.analitica ? "" : "font-medium"}>
                    {c.analitica ? <RenomearConta id={c.id} nome={c.nome} /> : c.nome}
                    {c.chave && <span className="ml-1 text-xs text-texto-3">usada nos lançamentos automáticos</span>}
                  </td>
                  <td>{c.natureza === "D" ? "Devedora" : "Credora"}</td>
                  <td>{c.analitica ? "Analítica" : "Sintética"}</td>
                  <td className="text-right">{c.analitica && !c.chave && <AlternarConta id={c.id} ativa={c.ativa} />}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <section className="space-y-3 border-t border-linha pt-5">
        <h2 className="font-semibold">Nova conta</h2>
        <FormAcao acao={criarContaAction} rotulo="Criar conta" className="grid max-w-3xl gap-3 sm:grid-cols-2">
          <div>
            <label className="rotulo" htmlFor="paiId">
              Dentro do grupo
            </label>
            <select id="paiId" name="paiId" className="campo">
              {grupos.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.codigo} - {g.nome}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="rotulo" htmlFor="nome">
              Nome
            </label>
            <input id="nome" name="nome" className="campo" placeholder="Ex.: Inter (conta movimento)" />
          </div>
          <div>
            <label className="rotulo" htmlFor="natureza">
              Natureza
            </label>
            <select id="natureza" name="natureza" className="campo" defaultValue="">
              <option value="">Igual à do grupo</option>
              <option value="D">Devedora</option>
              <option value="C">Credora (ex.: retificadora do ativo)</option>
            </select>
          </div>
          <label className="flex items-center gap-2 self-end pb-2 text-sm">
            <input type="checkbox" name="analitica" defaultChecked /> Analítica (recebe lançamentos)
          </label>
        </FormAcao>
        <p className="ajuda">O código é gerado em sequência dentro do grupo. Contas bancárias ficam no grupo 1.1.1 Disponível.</p>
      </section>
    </div>
  );
}

export default function Page() {
  return (
    <div className="cartao">
      <h1 className="mb-4 text-lg font-semibold">Plano de contas</h1>
      <Suspense fallback={<p className="text-sm text-texto-3">Carregando…</p>}>
        <Plano />
      </Suspense>
    </div>
  );
}
