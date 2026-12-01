import Link from "next/link";
import { mesAnterior, mesSeguinte, rotuloMes, ultimoDiaDoMes } from "@/lib/contabil/regras";
import { hojeBrasilia } from "@/lib/nfse/formatos";

type Busca = Record<string, string | string[] | undefined>;

export const mesAtual = () => hojeBrasilia().slice(0, 7);

export function lerMes(busca: Busca, padrao = mesAtual()): string {
  const m = busca.mes;
  return typeof m === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? m : padrao;
}

const data = (v: string | string[] | undefined) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);

/** Período de/até da URL; padrão: o mês corrente. */
export function lerPeriodo(busca: Busca): { de: string; ate: string } {
  const mes = mesAtual();
  return { de: data(busca.de) ?? `${mes}-01`, ate: data(busca.ate) ?? ultimoDiaDoMes(mes) };
}

/** Navegação ‹ mês › mantendo os demais parâmetros. */
export function SeletorMes({ caminho, mes, extra = {} }: { caminho: string; mes: string; extra?: Record<string, string> }) {
  const href = (m: string) => `${caminho}?${new URLSearchParams({ ...extra, mes: m })}`;
  return (
    <div className="flex items-center gap-2">
      <Link className="botao-mini" href={href(mesAnterior(mes))} aria-label="Mês anterior">
        ‹
      </Link>
      <span className="min-w-20 text-center text-sm font-medium">{rotuloMes(mes)}</span>
      <Link className="botao-mini" href={href(mesSeguinte(mes))} aria-label="Próximo mês">
        ›
      </Link>
    </div>
  );
}

/** Filtro de período (GET) com atalhos de mês e ano. */
export function FiltroPeriodo({ caminho, de, ate, extra, manter = {} }: { caminho: string; de: string; ate: string; extra?: React.ReactNode; manter?: Record<string, string> }) {
  const mes = mesAtual();
  const ano = mes.slice(0, 4);
  const atalhos: [string, string, string][] = [
    ["Este mês", `${mes}-01`, ultimoDiaDoMes(mes)],
    ["Mês anterior", `${mesAnterior(mes)}-01`, ultimoDiaDoMes(mesAnterior(mes))],
    ["Este ano", `${ano}-01-01`, `${ano}-12-31`],
  ];
  return (
    <form method="get" className="mb-5 flex flex-wrap items-end gap-3">
      {extra}
      <div>
        <label className="rotulo" htmlFor="de">
          De
        </label>
        <input id="de" name="de" type="date" defaultValue={de} className="campo" />
      </div>
      <div>
        <label className="rotulo" htmlFor="ate">
          Até
        </label>
        <input id="ate" name="ate" type="date" defaultValue={ate} className="campo" />
      </div>
      <button className="botao">Ver</button>
      <div className="flex flex-wrap gap-1.5">
        {atalhos.map(([rotulo, d, a]) => (
          <Link key={rotulo} className="botao-mini" href={`${caminho}?${new URLSearchParams({ ...manter, de: d, ate: a })}`}>
            {rotulo}
          </Link>
        ))}
      </div>
    </form>
  );
}
