import { Suspense } from "react";
import { SubNavegacao } from "./componentes";

export default function Layout({ children }: LayoutProps<"/contabilidade">) {
  return (
    <>
      <Suspense fallback={<div className="mb-5 h-8" />}>
        <SubNavegacao />
      </Suspense>
      {children}
    </>
  );
}
