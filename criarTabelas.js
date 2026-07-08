const db = require('./db');

async function criarTabelas() {
  try {
    // 1. Insumos
    await db.query(`
      CREATE TABLE IF NOT EXISTS insumos (
        id SERIAL PRIMARY KEY,
        nome VARCHAR(100) NOT NULL UNIQUE,
        unidade_medida VARCHAR(20) NOT NULL,
        quantidade_atual NUMERIC(10, 3) DEFAULT 0.000,
        quantidade_minima NUMERIC(10, 3) DEFAULT 0.000,
        preco_custo_unitario NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
        atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // Correção: Padronizando o nome da tabela de fichas para o plural (se existir no singular)
    await db.query(`ALTER TABLE IF EXISTS ficha_tecnica RENAME TO fichas_tecnicas;`).catch(()=> {});

    // 2. Categorias (Gavetas do Cardápio)
    await db.query(`
      CREATE TABLE IF NOT EXISTS categorias (
        id SERIAL PRIMARY KEY,
        nome VARCHAR(100) NOT NULL UNIQUE
      );
    `);

    // 3. Produtos (Cardápio)
    await db.query(`
      CREATE TABLE IF NOT EXISTS produtos (
        id SERIAL PRIMARY KEY,
        nome VARCHAR(100) NOT NULL UNIQUE,
        preco_venda NUMERIC(10, 2) NOT NULL,
        categoria VARCHAR(50),
        categoria_id INT REFERENCES categorias(id) ON DELETE SET NULL,
        margem_esperada_porcentagem NUMERIC(5, 2) DEFAULT 20.00,
        criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // 4. Fichas Técnicas (Receitas - no plural para bater com o servidor)
    await db.query(`
      CREATE TABLE IF NOT EXISTS fichas_tecnicas (
        id SERIAL PRIMARY KEY,
        produto_id INT REFERENCES produtos(id) ON DELETE CASCADE,
        insumo_id INT REFERENCES insumos(id) ON DELETE RESTRICT,
        quantidade_gasta NUMERIC(10, 3) NOT NULL,
        CONSTRAINT produto_insumo_unico UNIQUE(produto_id, insumo_id)
      );
    `);

    // 5. Histórico de Compras (Motor do CMV Dinâmico)
    await db.query(`
      CREATE TABLE IF NOT EXISTS historico_compras (
        id SERIAL PRIMARY KEY,
        insumo_id INT REFERENCES insumos(id) ON DELETE CASCADE,
        quantidade_comprada NUMERIC(10,3) NOT NULL,
        preco_pago NUMERIC(10,2) NOT NULL,
        data_compra TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // 6. Pedidos (Vendas / PDV)
    await db.query(`
      CREATE TABLE IF NOT EXISTS pedidos (
        id SERIAL PRIMARY KEY,
        cliente_id INT,
        total_venda NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
        taxa_entrega NUMERIC(10,2) DEFAULT 0.00,
        forma_pagamento VARCHAR(50),
        troco_para NUMERIC(10,2) DEFAULT 0.00,
        data_pedido TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // 7. Itens do Pedido (Quais lanches foram vendidos)
    await db.query(`
      CREATE TABLE IF NOT EXISTS itens_pedido (
        id SERIAL PRIMARY KEY,
        pedido_id INT REFERENCES pedidos(id) ON DELETE CASCADE,
        produto_id INT REFERENCES produtos(id),
        quantidade INT NOT NULL
      );
    `);

    // 8. Gestão Financeira (Contas a Pagar / Receber)
    await db.query(`
      CREATE TABLE IF NOT EXISTS financeiro (
        id SERIAL PRIMARY KEY,
        tipo VARCHAR(20) NOT NULL,
        descricao VARCHAR(255) NOT NULL,
        valor NUMERIC(10,2) NOT NULL,
        data_vencimento DATE NOT NULL,
        status VARCHAR(20) DEFAULT 'PENDENTE',
        data_pagamento DATE,
        criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // ====================================================================
    // A MÁGICA: TRIGGER DE BAIXA AUTOMÁTICA DE ESTOQUE
    // ====================================================================
    
    // Passo A: Criar a Função Robô que faz a matemática de subtração
    await db.query(`
      CREATE OR REPLACE FUNCTION baixar_estoque_automaticamente()
      RETURNS TRIGGER AS $$
      BEGIN
          -- Atualiza o estoque subtraindo (quantidade na receita * quantidade de lanches vendidos)
          UPDATE insumos
          SET quantidade_atual = quantidade_atual - (ft.quantidade_gasta * NEW.quantidade)
          FROM fichas_tecnicas ft
          WHERE insumos.id = ft.insumo_id
            AND ft.produto_id = NEW.produto_id;
            
          RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
    `);

    // Passo B: Apagar a regra antiga para não duplicar se você rodar o arquivo duas vezes
    await db.query(`DROP TRIGGER IF EXISTS trigger_baixa_estoque ON itens_pedido;`);

    // Passo C: Ativar o Gatilho (Trigger) para disparar SEMPRE que houver uma venda
    await db.query(`
      CREATE TRIGGER trigger_baixa_estoque
      AFTER INSERT ON itens_pedido
      FOR EACH ROW
      EXECUTE FUNCTION baixar_estoque_automaticamente();
    `);

    console.log('✅ Banco de dados atualizado, todas as tabelas sincronizadas e TRIGGER de Estoque Automático ATIVADO!');
    process.exit(0);
  } catch (err) {
    console.error('❌ Erro ao criar as tabelas ou trigger:', err);
    process.exit(1);
  }
}

criarTabelas();