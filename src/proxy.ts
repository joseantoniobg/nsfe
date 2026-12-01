import { NextResponse, type NextRequest } from "next/server";
import { COOKIE_SESSAO, usuarioDoToken } from "@/lib/auth/sessao";

const PUBLICAS = new Set(["/login"]);

/** Barra tudo sem sessão válida (conferida no banco): páginas, Server Actions e rotas de PDF/XML. */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (PUBLICAS.has(pathname)) return NextResponse.next();

  if (await usuarioDoToken(request.cookies.get(COOKIE_SESSAO)?.value)) return NextResponse.next();

  if (request.method !== "GET" && request.method !== "HEAD") return new NextResponse("Não autenticado", { status: 401 });
  const login = new URL("/login", request.url);
  if (pathname !== "/") login.searchParams.set("de", pathname + search);
  return NextResponse.redirect(login);
}

export const config = {
  // Arquivos estáticos e o ícone ficam de fora.
  matcher: ["/((?!_next/static|_next/image|icon\\.svg|favicon\\.ico).*)"],
};
