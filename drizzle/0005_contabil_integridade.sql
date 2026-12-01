-- Integridade da escrituração, garantida pelo próprio banco (vale também para SQL feito à mão).

-- 1) Partidas dobradas: ao fim de cada transação, débitos = créditos em todo lançamento alterado.
CREATE FUNCTION contabil_verifica_partidas() RETURNS trigger AS $$
DECLARE
  lanc integer := COALESCE(NEW.lancamento_id, OLD.lancamento_id);
  dif numeric;
  qtd integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM lancamentos WHERE id = lanc) THEN
    RETURN NULL; -- lançamento excluído junto com as partidas
  END IF;
  SELECT COALESCE(SUM(CASE WHEN tipo = 'D' THEN valor ELSE -valor END), 0), COUNT(*)
    INTO dif, qtd FROM partidas WHERE lancamento_id = lanc;
  IF qtd < 2 THEN
    RAISE EXCEPTION 'Lançamento % precisa de ao menos duas partidas.', lanc;
  END IF;
  IF dif <> 0 THEN
    RAISE EXCEPTION 'Lançamento % desbalanceado: débitos - créditos = %.', lanc, dif;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER partidas_balanceadas
  AFTER INSERT OR UPDATE OR DELETE ON partidas
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION contabil_verifica_partidas();
--> statement-breakpoint

-- 2) Período fechado: nada entra, sai ou muda em lançamentos com data em mês fechado.
CREATE FUNCTION contabil_periodo_aberto(d date) RETURNS void AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM periodos_fechados WHERE competencia = to_char(d, 'YYYY-MM')) THEN
    RAISE EXCEPTION 'O período % está fechado. Reabra o mês para alterar lançamentos.', to_char(d, 'MM/YYYY');
  END IF;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE FUNCTION contabil_bloqueia_lancamento() RETURNS trigger AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN PERFORM contabil_periodo_aberto(OLD.data); END IF;
  IF TG_OP <> 'DELETE' THEN PERFORM contabil_periodo_aberto(NEW.data); END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER lancamentos_periodo_aberto
  BEFORE INSERT OR UPDATE OR DELETE ON lancamentos
  FOR EACH ROW EXECUTE FUNCTION contabil_bloqueia_lancamento();
--> statement-breakpoint

-- 3) Partidas: só em conta analítica e ativa, e só em lançamento de período aberto.
CREATE FUNCTION contabil_verifica_partida() RETURNS trigger AS $$
DECLARE
  d date;
BEGIN
  IF TG_OP <> 'DELETE' THEN
    IF NOT EXISTS (SELECT 1 FROM contas WHERE id = NEW.conta_id AND analitica AND ativa) THEN
      RAISE EXCEPTION 'A conta % não é analítica ou está inativa.', (SELECT codigo FROM contas WHERE id = NEW.conta_id);
    END IF;
    SELECT data INTO d FROM lancamentos WHERE id = NEW.lancamento_id;
    PERFORM contabil_periodo_aberto(d);
  END IF;
  IF TG_OP <> 'INSERT' THEN
    SELECT data INTO d FROM lancamentos WHERE id = OLD.lancamento_id;
    IF d IS NOT NULL THEN PERFORM contabil_periodo_aberto(d); END IF;
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER partidas_conta_e_periodo
  BEFORE INSERT OR UPDATE OR DELETE ON partidas
  FOR EACH ROW EXECUTE FUNCTION contabil_verifica_partida();
--> statement-breakpoint

-- 4) Plano de contas inicial (ITG 1000, enxuto). Contas novas podem ser criadas na tela.
INSERT INTO contas (codigo, nome, natureza, analitica, chave) VALUES
  ('1', 'ATIVO', 'D', false, NULL),
  ('1.1', 'Ativo circulante', 'D', false, NULL),
  ('1.1.1', 'Disponível', 'D', false, NULL),
  ('1.1.1.01', 'Caixa', 'D', true, NULL),
  ('1.1.1.02', 'Banco 1 (conta movimento)', 'D', true, NULL),
  ('1.1.1.03', 'Banco 2 (conta movimento)', 'D', true, NULL),
  ('1.1.2', 'Clientes', 'D', false, NULL),
  ('1.1.2.01', 'Clientes no país', 'D', true, 'clientes_pais'),
  ('1.1.2.02', 'Clientes no exterior', 'D', true, 'clientes_exterior'),
  ('1.1.3', 'Outros créditos', 'D', false, NULL),
  ('1.1.3.01', 'Tributos a recuperar', 'D', true, NULL),
  ('1.2', 'Ativo não circulante', 'D', false, NULL),
  ('1.2.1', 'Imobilizado', 'D', false, NULL),
  ('1.2.1.01', 'Computadores e periféricos', 'D', true, NULL),
  ('1.2.1.99', '(-) Depreciação acumulada', 'C', true, NULL),
  ('2', 'PASSIVO E PATRIMÔNIO LÍQUIDO', 'C', false, NULL),
  ('2.1', 'Passivo circulante', 'C', false, NULL),
  ('2.1.1', 'Obrigações tributárias', 'C', false, NULL),
  ('2.1.1.01', 'Simples Nacional a recolher', 'C', true, 'das_a_recolher'),
  ('2.1.2', 'Obrigações trabalhistas e previdenciárias', 'C', false, NULL),
  ('2.1.2.01', 'Pró-labore a pagar', 'C', true, 'prolabore_a_pagar'),
  ('2.1.2.02', 'INSS a recolher (sócio)', 'C', true, 'inss_a_recolher'),
  ('2.1.2.03', 'IRRF a recolher', 'C', true, 'irrf_a_recolher'),
  ('2.1.3', 'Outras obrigações', 'C', false, NULL),
  ('2.1.3.01', 'Fornecedores e contas a pagar', 'C', true, NULL),
  ('2.1.3.02', 'Lucros a distribuir', 'C', true, 'lucros_a_distribuir'),
  ('2.3', 'Patrimônio líquido', 'C', false, NULL),
  ('2.3.1', 'Capital social', 'C', false, NULL),
  ('2.3.1.01', 'Capital subscrito', 'C', true, NULL),
  ('2.3.2', 'Lucros ou prejuízos', 'C', false, NULL),
  ('2.3.2.01', 'Lucros ou prejuízos acumulados', 'C', true, 'lucros_acumulados'),
  ('2.3.2.02', '(-) Lucros distribuídos antecipadamente', 'D', true, 'lucros_distribuidos'),
  ('3', 'RECEITAS', 'C', false, NULL),
  ('3.1', 'Receita bruta de serviços', 'C', false, NULL),
  ('3.1.1', 'Serviços prestados', 'C', false, NULL),
  ('3.1.1.01', 'Receita de serviços - mercado interno', 'C', true, 'receita_interna'),
  ('3.1.1.02', 'Receita de serviços - exportação', 'C', true, 'receita_exportacao'),
  ('3.2', 'Deduções da receita bruta', 'D', false, NULL),
  ('3.2.1', 'Tributos sobre a receita', 'D', false, NULL),
  ('3.2.1.01', '(-) Simples Nacional (DAS)', 'D', true, 'das_deducao'),
  ('3.3', 'Receitas financeiras', 'C', false, NULL),
  ('3.3.1', 'Receitas financeiras', 'C', false, NULL),
  ('3.3.1.01', 'Variação cambial ativa', 'C', true, 'variacao_ativa'),
  ('3.3.1.02', 'Rendimentos de aplicações', 'C', true, NULL),
  ('4', 'DESPESAS', 'D', false, NULL),
  ('4.1', 'Despesas operacionais', 'D', false, NULL),
  ('4.1.1', 'Despesas administrativas', 'D', false, NULL),
  ('4.1.1.01', 'Pró-labore', 'D', true, 'prolabore_despesa'),
  ('4.1.1.02', 'Honorários contábeis', 'D', true, NULL),
  ('4.1.1.03', 'Software e assinaturas', 'D', true, NULL),
  ('4.1.1.04', 'Internet e telefone', 'D', true, NULL),
  ('4.1.1.05', 'Certificado digital, taxas e licenças', 'D', true, NULL),
  ('4.1.1.06', 'Depreciação', 'D', true, NULL),
  ('4.1.1.99', 'Outras despesas administrativas', 'D', true, NULL),
  ('4.2', 'Despesas financeiras', 'D', false, NULL),
  ('4.2.1', 'Despesas financeiras', 'D', false, NULL),
  ('4.2.1.01', 'Variação cambial passiva', 'D', true, 'variacao_passiva'),
  ('4.2.1.02', 'Tarifas bancárias', 'D', true, NULL),
  ('4.2.1.03', 'Juros e multas', 'D', true, NULL);
--> statement-breakpoint
INSERT INTO parametros_contabeis (id) VALUES (1);
