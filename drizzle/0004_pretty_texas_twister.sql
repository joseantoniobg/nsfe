CREATE TYPE "public"."natureza_conta" AS ENUM('D', 'C');--> statement-breakpoint
CREATE TYPE "public"."origem_lancamento" AS ENUM('manual', 'abertura', 'nota', 'recebimento', 'prolabore', 'das', 'pagamento');--> statement-breakpoint
CREATE TYPE "public"."tipo_partida" AS ENUM('D', 'C');--> statement-breakpoint
CREATE TABLE "contas" (
	"id" serial PRIMARY KEY NOT NULL,
	"codigo" text NOT NULL,
	"nome" text NOT NULL,
	"natureza" "natureza_conta" NOT NULL,
	"analitica" boolean NOT NULL,
	"chave" text,
	"ativa" boolean DEFAULT true NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lancamentos" (
	"id" serial PRIMARY KEY NOT NULL,
	"data" date NOT NULL,
	"historico" text NOT NULL,
	"origem" "origem_lancamento" DEFAULT 'manual' NOT NULL,
	"origem_ref" text,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "parametros_contabeis" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"inicio_escrituracao" date DEFAULT '2027-01-01' NOT NULL,
	"pro_labore_salarios" numeric(6, 2) DEFAULT '1' NOT NULL,
	"aliquota_inss" numeric(5, 2) DEFAULT '11' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "partidas" (
	"id" serial PRIMARY KEY NOT NULL,
	"lancamento_id" integer NOT NULL,
	"conta_id" integer NOT NULL,
	"tipo" "tipo_partida" NOT NULL,
	"valor" numeric(15, 2) NOT NULL,
	CONSTRAINT "partidas_valor_positivo" CHECK ("partidas"."valor" > 0)
);
--> statement-breakpoint
CREATE TABLE "periodos_fechados" (
	"competencia" text PRIMARY KEY NOT NULL,
	"fechado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "salarios_minimos" (
	"ano" integer PRIMARY KEY NOT NULL,
	"valor" numeric(15, 2) NOT NULL
);
--> statement-breakpoint
ALTER TABLE "notas" ADD COLUMN "recebido_em" date;--> statement-breakpoint
ALTER TABLE "notas" ADD COLUMN "conta_recebimento_id" integer;--> statement-breakpoint
ALTER TABLE "partidas" ADD CONSTRAINT "partidas_lancamento_id_lancamentos_id_fk" FOREIGN KEY ("lancamento_id") REFERENCES "public"."lancamentos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partidas" ADD CONSTRAINT "partidas_conta_id_contas_id_fk" FOREIGN KEY ("conta_id") REFERENCES "public"."contas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "contas_codigo_idx" ON "contas" USING btree ("codigo");--> statement-breakpoint
CREATE UNIQUE INDEX "contas_chave_idx" ON "contas" USING btree ("chave");--> statement-breakpoint
CREATE UNIQUE INDEX "lancamentos_origem_idx" ON "lancamentos" USING btree ("origem","origem_ref");--> statement-breakpoint
CREATE INDEX "lancamentos_data_idx" ON "lancamentos" USING btree ("data");--> statement-breakpoint
CREATE INDEX "partidas_lancamento_idx" ON "partidas" USING btree ("lancamento_id");--> statement-breakpoint
CREATE INDEX "partidas_conta_idx" ON "partidas" USING btree ("conta_id");--> statement-breakpoint
ALTER TABLE "notas" ADD CONSTRAINT "notas_conta_recebimento_id_contas_id_fk" FOREIGN KEY ("conta_recebimento_id") REFERENCES "public"."contas"("id") ON DELETE no action ON UPDATE no action;