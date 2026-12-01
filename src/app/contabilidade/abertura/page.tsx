import { connection } from "next/server";
import { Suspense } from "react";
import { dataBr } from "@/lib/contabil/formato";
import { dataAbertura, lancamentoDeAbertura, listarContas } from "@/lib/contabil/livro";
import { paraCentavos } from "@/lib/contabil/regras";
import { compararCodigos } from "@/lib/contabil/relatorios";
import { salvarAberturaAction } from "../actions";
import { FormAbertura } from "../componentes";

async function Abertura() {
  await connection();
  const [contas, lanc, data] = await Promise.all([listarContas(), lancamentoDeAbertura(), dataAbertura()]);
  const atual = new Map<number, number>();
  for (const p of lanc?.partidas ?? []) atual.set(p.contaId, (atual.get(p.contaId) ?? 0) + (p.tipo === "D" ? 1 : -1) * paraCentavos(p.valor));
  const balanco = contas
    .filter((c) => (c.codigo === "1" || c.codigo.startsWith("1.") || c.codigo === "2" || c.codigo.startsWith("2.")) && (c.ativa || atual.has(c.id)))
    .sort((a, b) => compararCodigos(a.codigo, b.codigo))
    .map((c) => {
      const s = atual.get(c.id) ?? 0;
      const naNatureza = c.natureza === "D" ? s : -s;
      return {
        id: c.id,
        codigo: c.codigo,
        nome: c.nome,
        natureza: c.natureza,
        nivel: c.codigo.split(".").length,
        analitica: c.analitica,
        valor: naNatureza ? (naNatureza / 100).toFixed(2).replace(".", ",") : "",
      };
    });
  return (
    <>
      <p className="mb-4 text-sm text-texto-2">
        Saldos em {dataBr(data)}, do balanço que o escritório entregar. Informe cada valor no lado da natureza da conta (valores positivos); use negativo só
        para saldo invertido. O resultado de 2026 entra em Lucros ou prejuízos acumulados.
      </p>
      <FormAbertura contas={balanco} acao={salvarAberturaAction} />
    </>
  );
}

export default function Page() {
  return (
    <div className="cartao">
      <h1 className="mb-4 text-lg font-semibold">Saldos de abertura</h1>
      <Suspense fallback={<p className="text-sm text-texto-3">Carregando…</p>}>
        <Abertura />
      </Suspense>
    </div>
  );
}
