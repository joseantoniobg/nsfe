import { connection } from "next/server";
import { Suspense } from "react";
import { Voltar } from "@/components/voltar";
import { listarContas } from "@/lib/contabil/livro";
import { ultimoDiaDoMes } from "@/lib/contabil/regras";
import { hojeBrasilia } from "@/lib/nfse/formatos";
import { FormLancamento } from "../../componentes";
import { lerMes } from "../../periodo";

async function Formulario({ mes }: { mes: string }) {
  await connection();
  const contas = (await listarContas()).filter((c) => c.analitica && c.ativa);
  const hoje = hojeBrasilia();
  const data = hoje.startsWith(mes) ? hoje : ultimoDiaDoMes(mes);
  return <FormLancamento contas={contas.map((c) => ({ id: c.id, codigo: c.codigo, nome: c.nome }))} dataPadrao={data} />;
}

async function Conteudo({ busca }: { busca: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const mes = lerMes(await busca);
  return (
    <>
      <Voltar href={`/contabilidade/lancamentos?mes=${mes}`} rotulo="Lançamentos" />
      <div className="cartao">
        <h1 className="mb-4 text-lg font-semibold">Novo lançamento</h1>
        <Formulario mes={mes} />
      </div>
    </>
  );
}

export default function Page(props: PageProps<"/contabilidade/lancamentos/novo">) {
  return (
    <Suspense fallback={<p className="text-sm text-texto-3">Carregando…</p>}>
      <Conteudo busca={props.searchParams} />
    </Suspense>
  );
}
