"use server";

import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { exigirSessao } from "@/lib/auth/sessao";
import { contas, parametrosContabeis, salariosMinimos } from "@/db/schema";
import { lerValor } from "@/lib/nfse/formatos";
import {
  excluirLancamento,
  fecharMes,
  listarContas,
  reabrirMes,
  registrarDas,
  registrarLancamento,
  salvarAbertura,
  salvarRecebimento,
  sincronizarMes,
  type ResumoSincronizacao,
} from "@/lib/contabil/livro";
import { compararCodigos } from "@/lib/contabil/relatorios";
import { deCentavos, lancamentoPagamento, paraCentavos } from "@/lib/contabil/regras";
import type { EstadoForm } from "../actions";

const texto = (f: FormData, nome: string) => String(f.get(nome) ?? "").trim();
const competenciaValida = (c: string) => {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(c)) throw new Error("Competência inválida.");
  return c;
};
const dataValida = (d: string, rotulo = "data") => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error(`Informe a ${rotulo}.`);
  return d;
};
/** Mensagens do banco (triggers) chegam embrulhadas; mostra só o texto útil. */
const mensagem = (e: unknown) => {
  const err = e as { message?: string; cause?: { message?: string } };
  return err.cause?.message ?? err.message ?? String(e);
};

// ---------- Fechamento do mês ----------

export async function sincronizarMesAction(competencia: string): Promise<{ resumo?: ResumoSincronizacao; erro?: string }> {
  await exigirSessao();
  try {
    const resumo = await sincronizarMes(competenciaValida(competencia));
    refresh();
    return { resumo };
  } catch (e) {
    return { erro: mensagem(e) };
  }
}

export async function salvarDasAction(competencia: string, _: EstadoForm, form: FormData): Promise<EstadoForm> {
  await exigirSessao();
  try {
    const v = texto(form, "valor");
    await registrarDas(competenciaValida(competencia), v ? paraCentavos(lerValor(v)) : 0);
  } catch (e) {
    return { erro: mensagem(e) };
  }
  refresh();
  return { ok: "DAS salvo." };
}

export async function registrarPagamentoAction(_: EstadoForm, form: FormData): Promise<EstadoForm> {
  await exigirSessao();
  try {
    const contaDebitoId = Number(form.get("contaDebitoId"));
    const contaBancoId = Number(form.get("contaBancoId"));
    const centavos = paraCentavos(lerValor(texto(form, "valor")));
    if (!contaDebitoId || !contaBancoId) throw new Error("Escolha a obrigação e a conta bancária.");
    const lista = await listarContas();
    const debito = lista.find((c) => c.id === contaDebitoId)!;
    const banco = lista.find((c) => c.id === contaBancoId)!;
    const historico = texto(form, "historico") || `${debito.chave === "lucros_distribuidos" ? "Distribuição de lucros" : `Pagamento: ${debito.nome}`} (${banco.nome})`;
    await registrarLancamento(
      lancamentoPagamento({ data: dataValida(texto(form, "data")), contaDebitoId, contaBancoId, centavos, historico }),
      "pagamento",
    );
  } catch (e) {
    return { erro: mensagem(e) };
  }
  refresh();
  return { ok: "Pagamento lançado." };
}

export async function fecharMesAction(competencia: string, fechar: boolean): Promise<EstadoForm> {
  await exigirSessao();
  try {
    if (fechar) await fecharMes(competenciaValida(competencia));
    else await reabrirMes(competenciaValida(competencia));
  } catch (e) {
    return { erro: mensagem(e) };
  }
  refresh();
  return { ok: fechar ? "Mês fechado." : "Mês reaberto." };
}

// ---------- Lançamentos ----------

export interface PartidaForm {
  contaId: number;
  tipo: "D" | "C";
  valor: string;
}

export async function salvarLancamentoAction(_: EstadoForm, form: FormData): Promise<EstadoForm> {
  await exigirSessao();
  let data: string;
  try {
    data = dataValida(texto(form, "data"));
    const itens = JSON.parse(texto(form, "partidas") || "[]") as PartidaForm[];
    await registrarLancamento({
      data,
      historico: texto(form, "historico"),
      partidas: itens
        .filter((p) => p.contaId && p.valor)
        .map((p) => ({ conta: { id: Number(p.contaId) }, tipo: p.tipo, centavos: paraCentavos(lerValor(p.valor)) })),
    });
  } catch (e) {
    return { erro: mensagem(e) };
  }
  redirect(`/contabilidade/lancamentos?mes=${data.slice(0, 7)}`);
}

export async function excluirLancamentoAction(id: number): Promise<EstadoForm> {
  await exigirSessao();
  try {
    await excluirLancamento(id);
  } catch (e) {
    return { erro: mensagem(e) };
  }
  refresh();
  return { ok: "Lançamento excluído." };
}

// ---------- Plano de contas ----------

export async function criarContaAction(_: EstadoForm, form: FormData): Promise<EstadoForm> {
  await exigirSessao();
  try {
    const paiId = Number(form.get("paiId"));
    const nome = texto(form, "nome");
    if (!nome) throw new Error("Informe o nome da conta.");
    const lista = await listarContas();
    const pai = lista.find((c) => c.id === paiId);
    if (!pai || pai.analitica) throw new Error("Escolha um grupo (conta sintética).");
    const filhas = lista.filter((c) => c.codigo.startsWith(`${pai.codigo}.`) && c.codigo.split(".").length === pai.codigo.split(".").length + 1);
    const analitica = form.get("analitica") === "on";
    const ultimo = filhas.sort((a, b) => compararCodigos(a.codigo, b.codigo)).at(-1);
    const proximo = (ultimo ? Number(ultimo.codigo.split(".").at(-1)) : 0) + 1;
    const codigo = `${pai.codigo}.${analitica ? String(proximo).padStart(2, "0") : proximo}`;
    const natureza = form.get("natureza") === "C" ? "C" : form.get("natureza") === "D" ? "D" : pai.natureza;
    await db.insert(contas).values({ codigo, nome, natureza, analitica });
  } catch (e) {
    return { erro: mensagem(e) };
  }
  refresh();
  return { ok: "Conta criada." };
}

export async function renomearContaAction(id: number, _: EstadoForm, form: FormData): Promise<EstadoForm> {
  await exigirSessao();
  const nome = texto(form, "nome");
  if (!nome) return { erro: "Informe o nome." };
  await db.update(contas).set({ nome }).where(eq(contas.id, id));
  refresh();
  return { ok: "Salvo." };
}

export async function alternarContaAtivaAction(id: number, ativa: boolean) {
  await exigirSessao();
  await db.update(contas).set({ ativa }).where(eq(contas.id, id));
  refresh();
}

// ---------- Abertura e parâmetros ----------

export async function salvarAberturaAction(_: EstadoForm, form: FormData): Promise<EstadoForm> {
  await exigirSessao();
  try {
    const valores = [...form.entries()]
      .filter(([k, v]) => k.startsWith("conta-") && String(v).trim())
      .map(([k, v]) => ({ contaId: Number(k.slice(6)), centavos: paraCentavos(lerValor(String(v))) }));
    await salvarAbertura(valores);
  } catch (e) {
    return { erro: mensagem(e) };
  }
  refresh();
  return { ok: "Saldos de abertura salvos." };
}

export async function salvarParametrosAction(_: EstadoForm, form: FormData): Promise<EstadoForm> {
  await exigirSessao();
  try {
    const dados = {
      inicioEscrituracao: dataValida(texto(form, "inicioEscrituracao"), "data de início"),
      proLaboreSalarios: lerValor(texto(form, "proLaboreSalarios")).toFixed(2),
      aliquotaInss: lerValor(texto(form, "aliquotaInss")).toFixed(2),
    };
    if (!(Number(dados.proLaboreSalarios) > 0)) throw new Error("Pró-labore deve ser maior que zero.");
    await db.insert(parametrosContabeis).values({ id: 1, ...dados }).onConflictDoUpdate({ target: parametrosContabeis.id, set: dados });
  } catch (e) {
    return { erro: mensagem(e) };
  }
  refresh();
  return { ok: "Parâmetros salvos." };
}

export async function salvarSalarioMinimoAction(_: EstadoForm, form: FormData): Promise<EstadoForm> {
  await exigirSessao();
  try {
    const ano = Number(texto(form, "ano"));
    if (!(ano >= 2000 && ano <= 2100)) throw new Error("Ano inválido.");
    const valor = deCentavos(paraCentavos(lerValor(texto(form, "valor"))));
    if (!(Number(valor) > 0)) throw new Error("Informe o valor.");
    await db.insert(salariosMinimos).values({ ano, valor }).onConflictDoUpdate({ target: salariosMinimos.ano, set: { valor } });
  } catch (e) {
    return { erro: mensagem(e) };
  }
  refresh();
  return { ok: "Salário mínimo salvo." };
}

// ---------- Recebimento (tela da nota) ----------

export async function salvarRecebimentoAction(notaId: number, _: EstadoForm, form: FormData): Promise<EstadoForm> {
  await exigirSessao();
  try {
    const recebidoEm = texto(form, "recebidoEm") || null;
    const contaId = Number(form.get("contaRecebimentoId")) || null;
    const v = texto(form, "valorRecebido");
    const valor = v ? lerValor(v) : null;
    if (valor !== null && !(valor > 0)) throw new Error("Informe um valor maior que zero (ou deixe em branco).");
    if (recebidoEm && !contaId) throw new Error("Escolha a conta em que o dinheiro entrou.");
    await salvarRecebimento(notaId, { recebidoEm, contaId, valorRecebido: valor?.toFixed(2) ?? null });
  } catch (e) {
    return { erro: mensagem(e) };
  }
  refresh();
  return { ok: "Recebimento salvo. Ele entra na contabilidade ao gerar os lançamentos do mês." };
}
