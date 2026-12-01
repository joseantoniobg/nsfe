import { desc } from "drizzle-orm";
import { connection } from "next/server";
import { Suspense } from "react";
import { db } from "@/db";
import { salariosMinimos } from "@/db/schema";
import { obterParametros } from "@/lib/contabil/livro";
import { formatarMoeda } from "@/lib/nfse/formatos";
import { salvarParametrosAction, salvarSalarioMinimoAction } from "../actions";
import { FormAcao } from "../componentes";

const br = (v: string) => Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 2 });

async function Parametros() {
  await connection();
  const [p, sms] = await Promise.all([obterParametros(), db.select().from(salariosMinimos).orderBy(desc(salariosMinimos.ano))]);
  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <section className="space-y-3">
        <h2 className="font-semibold">Escrituração e pró-labore</h2>
        <FormAcao acao={salvarParametrosAction} rotulo="Salvar parâmetros">
          <div>
            <label className="rotulo" htmlFor="inicioEscrituracao">
              Início da escrituração
            </label>
            <input id="inicioEscrituracao" name="inicioEscrituracao" type="date" className="campo" defaultValue={p.inicioEscrituracao} />
            <p className="ajuda">Antes desta data vale o saldo de abertura; notas anteriores não geram lançamento de faturamento.</p>
          </div>
          <div>
            <label className="rotulo" htmlFor="proLaboreSalarios">
              Pró-labore (em salários mínimos)
            </label>
            <input id="proLaboreSalarios" name="proLaboreSalarios" inputMode="decimal" className="campo" defaultValue={br(p.proLaboreSalarios)} />
          </div>
          <div>
            <label className="rotulo" htmlFor="aliquotaInss">
              INSS retido do sócio (%)
            </label>
            <input id="aliquotaInss" name="aliquotaInss" inputMode="decimal" className="campo" defaultValue={br(p.aliquotaInss)} />
            <p className="ajuda">Contribuinte individual: 11%. A CPP patronal já vai no DAS (Anexos III e V).</p>
          </div>
        </FormAcao>
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold">Salário mínimo</h2>
        {sms.length ? (
          <table className="tabela">
            <tbody>
              {sms.map((s) => (
                <tr key={s.ano}>
                  <td>{s.ano}</td>
                  <td className="text-right tabular-nums">{formatarMoeda(s.valor)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="text-sm text-aviso">Nenhum ano cadastrado: o pró-labore não é gerado sem o salário mínimo do ano.</p>
        )}
        <FormAcao acao={salvarSalarioMinimoAction} rotulo="Salvar" className="flex flex-wrap items-end gap-3">
          <div>
            <label className="rotulo" htmlFor="ano">
              Ano
            </label>
            <input id="ano" name="ano" inputMode="numeric" className="campo w-24" defaultValue={new Date().getFullYear() + 1} />
          </div>
          <div>
            <label className="rotulo" htmlFor="valorSm">
              Valor (R$)
            </label>
            <input id="valorSm" name="valor" inputMode="decimal" className="campo w-36" />
          </div>
        </FormAcao>
      </section>
    </div>
  );
}

export default function Page() {
  return (
    <div className="cartao">
      <h1 className="mb-4 text-lg font-semibold">Parâmetros</h1>
      <Suspense fallback={<p className="text-sm text-texto-3">Carregando…</p>}>
        <Parametros />
      </Suspense>
    </div>
  );
}
