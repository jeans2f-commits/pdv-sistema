const { Client } = require('pg');

// Usamos o formato de objeto para garantir que caracteres especiais na senha funcionem perfeitamente
const client = new Client({
    host: '35.199.99.153',
    port: 5432,
    user: 'postgres',
    password: 'ySj,g"ODP3T4gK0|',
    database: 'pdv_saas',
    ssl: { rejectUnauthorized: false } // O Google exige SSL
});

async function criarEstruturaNuvem() {
    try {
        console.log("⏳ Conectando ao Google Cloud SQL...");
        await client.connect();
        console.log("✅ Conectado com sucesso! Iniciando criação das tabelas...");

        const sql = `
            CREATE TABLE IF NOT EXISTS empresas (
                id SERIAL PRIMARY KEY,
                nome_fantasia VARCHAR(255) NOT NULL,
                cnpj VARCHAR(20) UNIQUE,
                plano VARCHAR(50) DEFAULT 'BÁSICO (PDV)',
                dia_vencimento INTEGER DEFAULT 10,
                status_pagamento VARCHAR(20) DEFAULT 'ATIVO',
                criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS usuarios (
                id SERIAL PRIMARY KEY,
                nome VARCHAR(255) NOT NULL,
                email VARCHAR(255) UNIQUE NOT NULL,
                senha VARCHAR(255) NOT NULL,
                cargo VARCHAR(50) NOT NULL,
                empresa_id INTEGER REFERENCES empresas(id) ON DELETE CASCADE,
                criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS clientes (
                id SERIAL PRIMARY KEY,
                nome VARCHAR(255) NOT NULL,
                telefone VARCHAR(50),
                cpf VARCHAR(20),
                endereco TEXT,
                data_nascimento DATE,
                empresa_id INTEGER REFERENCES empresas(id) ON DELETE CASCADE,
                criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS categorias (
                id SERIAL PRIMARY KEY,
                nome VARCHAR(100) NOT NULL,
                empresa_id INTEGER REFERENCES empresas(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS produtos (
                id SERIAL PRIMARY KEY,
                nome VARCHAR(255) NOT NULL,
                preco_venda DECIMAL(10,2) NOT NULL,
                margem_esperada_porcentagem DECIMAL(5,2) DEFAULT 20.00,
                custo_total_cmv DECIMAL(10,2) DEFAULT 0.00,
                categoria_id INTEGER REFERENCES categorias(id) ON DELETE SET NULL,
                empresa_id INTEGER REFERENCES empresas(id) ON DELETE CASCADE,
                criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS insumos (
                id SERIAL PRIMARY KEY,
                nome VARCHAR(255) NOT NULL,
                unidade_medida VARCHAR(20) NOT NULL,
                quantidade_atual DECIMAL(10,3) DEFAULT 0,
                preco_custo_unitario DECIMAL(10,2) NOT NULL,
                empresa_id INTEGER REFERENCES empresas(id) ON DELETE CASCADE,
                criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS fichas_tecnicas (
                id SERIAL PRIMARY KEY,
                produto_id INTEGER REFERENCES produtos(id) ON DELETE CASCADE,
                insumo_id INTEGER REFERENCES insumos(id) ON DELETE CASCADE,
                quantidade_gasta DECIMAL(10,3) NOT NULL,
                UNIQUE(produto_id, insumo_id)
            );

            CREATE TABLE IF NOT EXISTS caixas (
                id SERIAL PRIMARY KEY,
                empresa_id INTEGER REFERENCES empresas(id) ON DELETE CASCADE,
                usuario_abertura_id INTEGER REFERENCES usuarios(id),
                valor_inicial DECIMAL(10,2) DEFAULT 0,
                aberto BOOLEAN DEFAULT TRUE,
                criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                fechado_em TIMESTAMP,
                valor_informado DECIMAL(10,2) DEFAULT 0,
                vendas_dinheiro DECIMAL(10,2) DEFAULT 0,
                suprimentos DECIMAL(10,2) DEFAULT 0,
                sangrias DECIMAL(10,2) DEFAULT 0,
                saldo_esperado_dinheiro DECIMAL(10,2) DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS movimentacoes_caixa (
                id SERIAL PRIMARY KEY,
                caixa_id INTEGER REFERENCES caixas(id) ON DELETE CASCADE,
                tipo VARCHAR(20) NOT NULL,
                valor DECIMAL(10,2) NOT NULL,
                descricao TEXT,
                criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS pedidos (
                id SERIAL PRIMARY KEY,
                empresa_id INTEGER REFERENCES empresas(id) ON DELETE CASCADE,
                cliente_id INTEGER REFERENCES clientes(id) ON DELETE SET NULL,
                caixa_id INTEGER REFERENCES caixas(id),
                total DECIMAL(10,2) NOT NULL,
                status VARCHAR(50) DEFAULT 'Recebido',
                forma_pagamento VARCHAR(50) NOT NULL,
                taxa_entrega DECIMAL(10,2) DEFAULT 0,
                troco_para DECIMAL(10,2) DEFAULT 0,
                numero_pedido_cliente INTEGER,
                criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS itens_pedido (
                id SERIAL PRIMARY KEY,
                pedido_id INTEGER REFERENCES pedidos(id) ON DELETE CASCADE,
                produto_id INTEGER REFERENCES produtos(id) ON DELETE SET NULL,
                quantidade INTEGER NOT NULL,
                preco_unitario DECIMAL(10,2) NOT NULL,
                subtotal DECIMAL(10,2) NOT NULL,
                observacao TEXT
            );

            CREATE TABLE IF NOT EXISTS financeiro (
                id SERIAL PRIMARY KEY,
                empresa_id INTEGER REFERENCES empresas(id) ON DELETE CASCADE,
                tipo VARCHAR(20) NOT NULL,
                descricao VARCHAR(255) NOT NULL,
                valor DECIMAL(10,2) NOT NULL,
                data_vencimento DATE NOT NULL,
                status VARCHAR(20) DEFAULT 'PENDENTE',
                criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `;

        await client.query(sql);
        console.log("✅ Todas as tabelas Multi-Tenant foram criadas com sucesso na Nuvem!");
        
        // Vamos recriar o seu usuário Master já no banco novo!
        const bcrypt = require('bcryptjs');
        const salt = await bcrypt.genSalt(10);
        const senhaMaster = await bcrypt.hash('master123', salt);
        
        await client.query(`
            INSERT INTO usuarios (nome, email, senha, cargo) 
            VALUES ('Dono do Sistema', 'master@meusaas.com', $1, 'SUPER_ADMIN')
            ON CONFLICT (email) DO NOTHING;
        `, [senhaMaster]);
        
        console.log("👑 Usuário Master configurado: master@meusaas.com / master123");
        console.log("🚀 Tudo pronto no Banco de Dados!");

    } catch (err) {
        console.error("❌ ERRO:", err);
    } finally {
        await client.end();
        process.exit(0);
    }
}

criarEstruturaNuvem();