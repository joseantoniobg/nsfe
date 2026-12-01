"use client";

import { useSearchParams } from "next/navigation";
import { useActionState } from "react";
import { loginAction } from "./actions";

export function FormLogin() {
  const [estado, acao, enviando] = useActionState(loginAction, {});
  const de = useSearchParams().get("de") ?? "/";
  return (
    <form action={acao} className="space-y-4">
      <input type="hidden" name="de" value={de} />
      <div>
        <label className="rotulo" htmlFor="email">
          E-mail
        </label>
        <input id="email" name="email" type="email" autoComplete="username" required autoFocus className="campo w-full" />
      </div>
      <div>
        <label className="rotulo" htmlFor="senha">
          Senha
        </label>
        <input id="senha" name="senha" type="password" autoComplete="current-password" required className="campo w-full" />
      </div>
      <div>
        <label className="rotulo" htmlFor="codigo">
          Código do autenticador
        </label>
        <input
          id="codigo"
          name="codigo"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="\d{6}"
          maxLength={6}
          placeholder="000000"
          required
          className="campo w-full tabular-nums tracking-widest"
        />
      </div>
      {estado.erro && <p role="alert" className="alerta-erro">{estado.erro}</p>}
      <button className="botao w-full" disabled={enviando}>
        {enviando ? "Entrando…" : "Entrar"}
      </button>
    </form>
  );
}
