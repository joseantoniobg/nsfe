import type { Metadata } from "next";
import { Suspense } from "react";
import { FormLogin } from "./form-login";

export const metadata: Metadata = { title: "Entrar · Emissor NFS-e" };

export default function Page() {
  return (
    <div className="cartao mx-auto mt-8 max-w-sm">
      <h1 className="mb-4 text-lg font-semibold">Entrar</h1>
      <Suspense>
        <FormLogin />
      </Suspense>
    </div>
  );
}
