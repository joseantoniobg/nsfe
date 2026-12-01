"use client";

import { useActionState, useState, useTransition } from "react";
import { cancelarAction, reprocessarAction, type EstadoForm } from "../../actions";
import { salvarRecebimentoAction } from "../../contabilidade/actions";

export function Reprocessar({ id }: { id: number }) {
  const [pendente, iniciar] = useTransition();
  const [estado, setEstado] = useState<EstadoForm>({});
  return (
    <div className="space-y-2">
      <button className="botao" disabled={pendente} onClick={() => iniciar(async () => setEstado(await reprocessarAction(id)))}>
        {pendente ? "Consultando…" : "Verificar na Sefin / reenviar"}
      </button>
      {estado.erro && <p role="alert" className="text-sm text-erro">{estado.erro}</p>}
      {estado.ok && <p role="status" className="text-sm text-sucesso">{estado.ok}</p>}
    </div>
  );
}

/**
 * Recebimento: data, conta em que entrou e, na exportação, os reais que de fato entraram
 * (podem diferir do valor da nota pela variação do câmbio). Alimenta a contabilidade.
 */
export function Recebimento(props: {
  id: number;
  exportacao: boolean;
  recebidoEm: string | null;
  contaId: number | null;
  valorRecebido: string | null;
  contas: { id: number; nome: string }[];
}) {
  const [estado, acao, enviando] = useActionState(salvarRecebimentoAction.bind(null, props.id), {});
  return (
    <form action={acao} className="space-y-2">
      {/* A chave recria os campos com o que foi salvo: depois da action o React 19 reseta o form,
          e um <select> não acompanha a mudança de defaultValue sozinho. */}
      <div
        key={`${props.recebidoEm}|${props.contaId}|${props.valorRecebido}`}
        className="grid max-w-2xl gap-2 sm:grid-cols-[150px_1fr_150px_auto]"
      >
        <input name="recebidoEm" type="date" aria-label="Data do recebimento" className="campo" defaultValue={props.recebidoEm ?? ""} />
        <select name="contaRecebimentoId" aria-label="Conta em que entrou" className="campo" defaultValue={props.contaId ?? ""}>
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
          className="campo tabular-nums"
          defaultValue={props.valorRecebido ? Number(props.valorRecebido).toFixed(2).replace(".", ",") : ""}
        />
        <button className="botao-secundario shrink-0" disabled={enviando}>
          {enviando ? "Salvando…" : "Salvar"}
        </button>
      </div>
      {props.exportacao && <p className="ajuda">Valor que caiu na conta (câmbio do fechamento). A diferença para o valor da nota vira variação cambial.</p>}
      {estado.erro && <p role="alert" className="text-sm text-erro">{estado.erro}</p>}
      {estado.ok && <p role="status" className="text-sm text-sucesso">{estado.ok}</p>}
    </form>
  );
}

export function Cancelar({ id }: { id: number }) {
  const [aberto, setAberto] = useState(false);
  const [estado, acao, enviando] = useActionState(cancelarAction.bind(null, id), {});

  if (!aberto) {
    return (
      <button className="botao-secundario text-erro" onClick={() => setAberto(true)}>
        Cancelar nota…
      </button>
    );
  }
  return (
    <form action={acao} className="w-full space-y-3 rounded-lg border border-erro/30 bg-erro-fundo p-4">
      <div>
        <label className="rotulo" htmlFor="codigoMotivo">
          Motivo
        </label>
        <select id="codigoMotivo" name="codigoMotivo" className="campo" defaultValue="1">
          <option value="1">Erro na emissão</option>
          <option value="2">Serviço não prestado</option>
          <option value="9">Outros</option>
        </select>
      </div>
      <div>
        <label className="rotulo" htmlFor="motivo">
          Justificativa (mín. 15 caracteres)
        </label>
        <textarea id="motivo" name="motivo" required minLength={15} rows={2} className="campo" />
      </div>
      {estado.erro && <p role="alert" className="whitespace-pre-line text-sm text-erro">{estado.erro}</p>}
      <div className="flex gap-2">
        <button className="botao-perigo" disabled={enviando}>
          {enviando ? "Cancelando…" : "Confirmar cancelamento"}
        </button>
        <button type="button" className="botao-secundario" onClick={() => setAberto(false)}>
          Voltar
        </button>
      </div>
    </form>
  );
}
