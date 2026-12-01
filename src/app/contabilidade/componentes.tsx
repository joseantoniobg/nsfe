"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useActionState, useMemo, useState, useTransition } from "react";
import type { EstadoForm } from "../actions";
import {
  alternarContaAtivaAction,
  excluirLancamentoAction,
  fecharMesAction,
  registrarPagamentoAction,
  renomearContaAction,
  salvarDasAction,
  salvarRecebimentoAction,
  sincronizarMesAction,
  salvarLancamentoAction,
  type PartidaForm,
} from "./actions";
import type { ResumoSincronizacao } from "@/lib/contabil/livro";

const SUBNAV: [string, string][] = [
  ["/contabilidade", "Fechamento"],
  ["/contabilidade/lancamentos", "Lançamentos"],
  ["/contabilidade/balancete", "Balancete"],
  ["/contabilidade/razao", "Razão"],
  ["/contabilidade/dre", "DRE"],
  ["/contabilidade/balanco", "Balanço"],
  ["/contabilidade/plano", "Plano de contas"],
  ["/contabilidade/abertura", "Abertura"],
  ["/contabilidade/parametros", "Parâmetros"],
];

export function SubNavegacao() {
  const caminho = usePathname();
  return (
    <nav className="mb-5 flex flex-wrap gap-1 text-sm">
      {SUBNAV.map(([href, rotulo]) => {
        const ativo = href === "/contabilidade" ? caminho === href : caminho?.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={ativo ? "page" : undefined}
            className={`rounded-md px-3 py-1.5 ${ativo ? "bg-sutil font-medium text-texto" : "text-texto-3 hover:bg-sutil/60 hover:text-texto"}`}
          >
            {rotulo}
          </Link>
        );
      })}
    </nav>
  );
}

function Mensagens({ estado }: { estado: EstadoForm }) {
  return (
    <>
      {estado.erro && <p role="alert" className="alerta-erro">{estado.erro}</p>}
      {estado.ok && <p role="status" className="text-sm text-sucesso">{estado.ok}</p>}
    </>
  );
}

// ---------- Fechamento ----------

export function GerarLancamentos({ competencia, desabilitado }: { competencia: string; desabilitado?: boolean }) {
  const [pendente, iniciar] = useTransition();
  const [estado, setEstado] = useState<{ resumo?: ResumoSincronizacao; erro?: string }>({});
  const r = estado.resumo;
  return (
    <div className="space-y-3">
      <button className="botao" disabled={pendente || desabilitado} onClick={() => iniciar(async () => setEstado(await sincronizarMesAction(competencia)))}>
        {pendente ? "Gerando…" : "Gerar lançamentos automáticos"}
      </button>
      {estado.erro && <p role="alert" className="alerta-erro">{estado.erro}</p>}
      {r && (
        <div className="space-y-2 text-sm">
          <p className="text-sucesso">
            {r.criados} criado{r.criados === 1 ? "" : "s"}, {r.atualizados} atualizado{r.atualizados === 1 ? "" : "s"}, {r.removidos} removido
            {r.removidos === 1 ? "" : "s"}.
          </p>
          {r.pendencias.length > 0 && (
            <div className="rounded-lg bg-aviso-fundo p-3 text-aviso">
              <p className="mb-1 font-medium">Pendências</p>
              <ul className="list-disc space-y-0.5 pl-5">
                {r.pendencias.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function FormDas({ competencia, valor, desabilitado }: { competencia: string; valor: string; desabilitado?: boolean }) {
  const [estado, acao, enviando] = useActionState(salvarDasAction.bind(null, competencia), {});
  return (
    <form action={acao} className="space-y-2">
      <label className="rotulo" htmlFor="das">
        Valor do DAS (PGDAS-D)
      </label>
      <div className="flex max-w-xs gap-2">
        <input id="das" name="valor" inputMode="decimal" className="campo tabular-nums" defaultValue={valor} placeholder="0,00" disabled={desabilitado} />
        <button className="botao-secundario shrink-0" disabled={enviando || desabilitado}>
          {enviando ? "Salvando…" : "Salvar"}
        </button>
      </div>
      <p className="ajuda">Lança D (-) Simples Nacional / C Simples a recolher no último dia do mês. Deixe vazio para remover.</p>
      <Mensagens estado={estado} />
    </form>
  );
}

/**
 * Recebimento editado na própria tabela do fechamento: mostra o resumo (vindo do servidor)
 * e abre um formulário compacto com data, conta e valor recebido.
 */
export function RecebimentoNota(props: {
  id: number;
  exportacao: boolean;
  recebidoEm: string | null;
  contaId: number | null;
  valorRecebido: string | null;
  contas: { id: number; nome: string }[];
  desabilitado?: boolean;
  children?: React.ReactNode;
}) {
  const [aberto, setAberto] = useState(false);
  const [estado, acao, enviando] = useActionState(async (anterior: EstadoForm, form: FormData) => {
    const r = await salvarRecebimentoAction(props.id, anterior, form);
    if (r.ok) setAberto(false);
    return r;
  }, {});

  if (!aberto) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        {props.children}
        {!props.desabilitado && (
          <button type="button" className={props.recebidoEm ? "botao-mini" : "text-sm text-aviso hover:underline"} onClick={() => setAberto(true)}>
            {props.recebidoEm ? "Editar" : "Informar recebimento"}
          </button>
        )}
        {estado.ok && <span role="status" className="text-xs text-sucesso">Salvo.</span>}
      </div>
    );
  }

  const contaPadrao = props.contaId ?? (props.contas.length === 1 ? props.contas[0].id : "");
  return (
    <form action={acao} className="space-y-1.5">
      <div className="flex flex-wrap gap-1.5">
        <input name="recebidoEm" type="date" aria-label="Data do recebimento" className="campo w-36" defaultValue={props.recebidoEm ?? ""} required autoFocus />
        <select name="contaRecebimentoId" aria-label="Conta em que entrou" className="campo w-40" defaultValue={contaPadrao} required>
          <option value="">Conta…</option>
          {props.contas.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nome}
            </option>
          ))}
        </select>
        <input
          name="valorRecebido"
          inputMode="decimal"
          placeholder={props.exportacao ? "Valor em R$" : "Valor da nota"}
          aria-label="Valor recebido em reais"
          className="campo w-32 tabular-nums"
          defaultValue={props.valorRecebido ? Number(props.valorRecebido).toFixed(2).replace(".", ",") : ""}
        />
      </div>
      <div className="flex gap-1.5">
        <button className="botao-secundario" disabled={enviando}>
          {enviando ? "Salvando…" : "Salvar"}
        </button>
        <button type="button" className="botao-mini" onClick={() => setAberto(false)} disabled={enviando}>
          Cancelar
        </button>
      </div>
      {props.exportacao && <p className="ajuda">Reais que caíram na conta; a diferença para o valor da nota vira variação cambial.</p>}
      {estado.erro && <p role="alert" className="alerta-erro">{estado.erro}</p>}
    </form>
  );
}

export interface OpcaoConta {
  id: number;
  codigo: string;
  nome: string;
  saldo?: string; // saldo em aberto sugerido (ex.: "178,31")
}

export function FormPagamento({ obrigacoes, bancos, dataPadrao, desabilitado }: { obrigacoes: OpcaoConta[]; bancos: OpcaoConta[]; dataPadrao: string; desabilitado?: boolean }) {
  const [estado, acao, enviando] = useActionState(registrarPagamentoAction, {});
  const [debito, setDebito] = useState(String(obrigacoes[0]?.id ?? ""));
  const sugerido = obrigacoes.find((o) => String(o.id) === debito)?.saldo ?? "";
  return (
    <form action={acao} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="rotulo" htmlFor="contaDebitoId">
            O que foi pago
          </label>
          <select id="contaDebitoId" name="contaDebitoId" className="campo" value={debito} onChange={(e) => setDebito(e.target.value)}>
            {obrigacoes.map((o) => (
              <option key={o.id} value={o.id}>
                {o.nome}
                {o.saldo ? ` (em aberto ${o.saldo})` : ""}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="rotulo" htmlFor="contaBancoId">
            Saiu de
          </label>
          <select id="contaBancoId" name="contaBancoId" className="campo">
            {bancos.map((b) => (
              <option key={b.id} value={b.id}>
                {b.nome}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="rotulo" htmlFor="dataPagamento">
            Data
          </label>
          <input id="dataPagamento" name="data" type="date" className="campo" defaultValue={dataPadrao} />
        </div>
        <div>
          <label className="rotulo" htmlFor="valorPagamento">
            Valor (R$)
          </label>
          <input id="valorPagamento" key={debito} name="valor" inputMode="decimal" className="campo tabular-nums" defaultValue={sugerido} />
        </div>
      </div>
      <button className="botao-secundario" disabled={enviando || desabilitado}>
        {enviando ? "Lançando…" : "Lançar pagamento"}
      </button>
      <Mensagens estado={estado} />
    </form>
  );
}

export function FecharMes({ competencia, fechado }: { competencia: string; fechado: boolean }) {
  const [pendente, iniciar] = useTransition();
  const [estado, setEstado] = useState<EstadoForm>({});
  return (
    <div className="space-y-2">
      <button
        className={fechado ? "botao-secundario" : "botao"}
        disabled={pendente}
        onClick={() => iniciar(async () => setEstado(await fecharMesAction(competencia, !fechado)))}
      >
        {pendente ? "Aguarde…" : fechado ? "Reabrir mês" : "Fechar mês"}
      </button>
      <Mensagens estado={estado} />
    </div>
  );
}

// ---------- Lançamentos ----------

export function ExcluirLancamento({ id }: { id: number }) {
  const [pendente, iniciar] = useTransition();
  const [estado, setEstado] = useState<EstadoForm>({});
  return (
    <span>
      <button
        className="botao-mini"
        disabled={pendente}
        onClick={() => {
          if (confirm("Excluir este lançamento?")) iniciar(async () => setEstado(await excluirLancamentoAction(id)));
        }}
      >
        Excluir
      </button>
      {estado.erro && <span className="ml-2 text-xs text-erro">{estado.erro}</span>}
    </span>
  );
}

const centavosDe = (v: string) => {
  const limpo = v.trim();
  if (!limpo) return 0;
  const n = Number(limpo.includes(",") ? limpo.replace(/\./g, "").replace(",", ".") : limpo);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};
const fmt = (c: number) => (c / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 });

export function FormLancamento({ contas, dataPadrao }: { contas: OpcaoConta[]; dataPadrao: string }) {
  const [estado, acao, enviando] = useActionState(salvarLancamentoAction, {});
  const [linhas, setLinhas] = useState<PartidaForm[]>([
    { contaId: 0, tipo: "D", valor: "" },
    { contaId: 0, tipo: "C", valor: "" },
  ]);
  const totais = useMemo(() => {
    const d = linhas.filter((l) => l.tipo === "D").reduce((s, l) => s + centavosDe(l.valor), 0);
    const c = linhas.filter((l) => l.tipo === "C").reduce((s, l) => s + centavosDe(l.valor), 0);
    return { d, c };
  }, [linhas]);
  const alterar = (i: number, campo: Partial<PartidaForm>) => setLinhas((ls) => ls.map((l, j) => (j === i ? { ...l, ...campo } : l)));

  return (
    <form action={acao} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-[180px_1fr]">
        <div>
          <label className="rotulo" htmlFor="data">
            Data
          </label>
          <input id="data" name="data" type="date" className="campo" defaultValue={dataPadrao} required />
        </div>
        <div>
          <label className="rotulo" htmlFor="historico">
            Histórico
          </label>
          <input id="historico" name="historico" className="campo" required />
        </div>
      </div>

      <div className="space-y-2">
        {linhas.map((l, i) => (
          <div key={i} className="grid grid-cols-[1fr_90px_140px_auto] gap-2">
            <select aria-label="Conta" className="campo" value={l.contaId || ""} onChange={(e) => alterar(i, { contaId: Number(e.target.value) })}>
              <option value="">Conta…</option>
              {contas.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.codigo} - {c.nome}
                </option>
              ))}
            </select>
            <select aria-label="Débito ou crédito" className="campo" value={l.tipo} onChange={(e) => alterar(i, { tipo: e.target.value as "D" | "C" })}>
              <option value="D">Débito</option>
              <option value="C">Crédito</option>
            </select>
            <input aria-label="Valor" inputMode="decimal" className="campo tabular-nums" value={l.valor} onChange={(e) => alterar(i, { valor: e.target.value })} placeholder="0,00" />
            <button type="button" className="botao-mini" disabled={linhas.length <= 2} onClick={() => setLinhas((ls) => ls.filter((_, j) => j !== i))}>
              Remover
            </button>
          </div>
        ))}
        <button type="button" className="botao-mini" onClick={() => setLinhas((ls) => [...ls, { contaId: 0, tipo: totais.d > totais.c ? "C" : "D", valor: "" }])}>
          + Partida
        </button>
      </div>

      <p className={`text-sm tabular-nums ${totais.d === totais.c && totais.d > 0 ? "text-sucesso" : "text-texto-3"}`}>
        Débitos {fmt(totais.d)} · Créditos {fmt(totais.c)}
        {totais.d !== totais.c && ` · diferença ${fmt(Math.abs(totais.d - totais.c))}`}
      </p>
      <input type="hidden" name="partidas" value={JSON.stringify(linhas)} />
      <button className="botao" disabled={enviando}>
        {enviando ? "Salvando…" : "Salvar lançamento"}
      </button>
      <Mensagens estado={estado} />
    </form>
  );
}

// ---------- Plano de contas ----------

export function RenomearConta({ id, nome }: { id: number; nome: string }) {
  const [estado, acao, enviando] = useActionState(renomearContaAction.bind(null, id), {});
  return (
    <form action={acao} className="flex gap-2">
      <input name="nome" aria-label="Nome da conta" defaultValue={nome} className="campo py-1" />
      <button className="botao-mini shrink-0" disabled={enviando}>
        Salvar
      </button>
      {estado.erro && <span className="text-xs text-erro">{estado.erro}</span>}
    </form>
  );
}

export function AlternarConta({ id, ativa }: { id: number; ativa: boolean }) {
  const [pendente, iniciar] = useTransition();
  return (
    <button className="botao-mini" disabled={pendente} onClick={() => iniciar(() => alternarContaAtivaAction(id, !ativa))}>
      {ativa ? "Desativar" : "Ativar"}
    </button>
  );
}

/** Formulário simples ligado a uma server action (useActionState) com mensagens. */
export function FormAcao({
  acao: acaoServidor,
  children,
  rotulo,
  className = "space-y-3",
}: {
  acao: (estado: EstadoForm, form: FormData) => Promise<EstadoForm>;
  children: React.ReactNode;
  rotulo: string;
  className?: string;
}) {
  const [estado, acao, enviando] = useActionState(acaoServidor, {});
  return (
    <form action={acao} className={className}>
      {children}
      <div>
        <button className="botao" disabled={enviando}>
          {enviando ? "Salvando…" : rotulo}
        </button>
      </div>
      <Mensagens estado={estado} />
    </form>
  );
}

export interface ContaAbertura {
  id: number;
  codigo: string;
  nome: string;
  natureza: "D" | "C";
  nivel: number;
  analitica: boolean;
  valor: string; // saldo atual, no lado da natureza (negativo = saldo invertido)
}

/** Saldos de abertura: um campo por conta analítica do Balanço, com débitos x créditos ao vivo. */
export function FormAbertura({ contas, acao: acaoServidor }: { contas: ContaAbertura[]; acao: (e: EstadoForm, f: FormData) => Promise<EstadoForm> }) {
  const [estado, acao, enviando] = useActionState(acaoServidor, {});
  const [valores, setValores] = useState<Record<number, string>>(() => Object.fromEntries(contas.map((c) => [c.id, c.valor])));
  let d = 0;
  let c = 0;
  for (const conta of contas) {
    if (!conta.analitica) continue;
    const v = centavosDe(valores[conta.id] ?? "");
    if ((v > 0) === (conta.natureza === "D")) d += Math.abs(v);
    else c += Math.abs(v);
  }
  return (
    <form action={acao} className="space-y-4">
      <table className="tabela">
        <tbody>
          {contas.map((conta) => (
            <tr key={conta.id}>
              <td className="w-28 font-mono text-xs text-texto-3">{conta.codigo}</td>
              <td className={conta.analitica ? "" : "font-medium"} style={{ paddingLeft: `${conta.nivel * 0.75}rem` }}>
                {conta.nome} <span className="text-xs text-texto-4">({conta.natureza === "D" ? "devedora" : "credora"})</span>
              </td>
              <td className="w-44">
                {conta.analitica && (
                  <input
                    name={`conta-${conta.id}`}
                    aria-label={`Saldo de ${conta.nome}`}
                    inputMode="decimal"
                    className="campo py-1 text-right tabular-nums"
                    value={valores[conta.id] ?? ""}
                    placeholder="0,00"
                    onChange={(e) => setValores((v) => ({ ...v, [conta.id]: e.target.value }))}
                  />
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className={`text-sm tabular-nums ${d === c ? "text-sucesso" : "text-aviso"}`}>
        Débitos {fmt(d)} · Créditos {fmt(c)}
        {d !== c && ` · diferença ${fmt(Math.abs(d - c))}`}
      </p>
      <button className="botao" disabled={enviando || d !== c}>
        {enviando ? "Salvando…" : "Salvar saldos de abertura"}
      </button>
      {estado.erro && <p role="alert" className="alerta-erro">{estado.erro}</p>}
      {estado.ok && <p role="status" className="text-sm text-sucesso">{estado.ok}</p>}
    </form>
  );
}
