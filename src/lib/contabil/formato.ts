import { formatarMoeda } from "@/lib/nfse/formatos";

export const formatarCentavos = (c: number) => formatarMoeda(c / 100);

/** Valor sem símbolo de moeda: 1.234,56. */
export const numero = (c: number) => (c / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Saldo com indicador de natureza: "1.234,56 D" / "500,00 C". */
export const formatarSaldo = (c: number) => (c === 0 ? "0,00" : `${numero(Math.abs(c))} ${c > 0 ? "D" : "C"}`);

export const dataBr = (d: string) => d.split("-").reverse().join("/");

export const ROTULO_ORIGEM: Record<string, string> = {
  manual: "Manual",
  abertura: "Abertura",
  nota: "NFS-e",
  recebimento: "Recebimento",
  prolabore: "Pró-labore",
  das: "DAS",
  pagamento: "Pagamento",
};
