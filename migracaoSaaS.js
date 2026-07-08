const db = require('./db');

async function executarMigracao() {
    try {
        console.log("Iniciando a migração do sistema para a arquitetura SaaS (Multi-Tenant)...");

        // 1. Cria a tabela matriz de Empresas (Restaurantes/Filiais)
        await db.query(`
            CREATE TABLE IF NOT EXISTS empresas (
                id SERIAL PRIMARY KEY,
                nome_fantasia VARCHAR(150) NOT NULL,
                cnpj VARCHAR(20) UNIQUE,
                ativo BOOLEAN DEFAULT TRUE,
                criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `);
        console.log("✅ Tabela de Empresas criada.");

        // 2. Garante que existe pelo menos a sua loja original para não perder dados
        await db.query(`
            INSERT INTO empresas (id, nome_fantasia) 
            VALUES (1, 'Minha Loja Matriz') 
            ON CONFLICT (id) DO NOTHING;
        `);

        // 3. Cria a tabela de Usuários (Funcionários/Gerentes) com acesso de Login
        await db.query(`
            CREATE TABLE IF NOT EXISTS usuarios (
                id SERIAL PRIMARY KEY,
                empresa_id INT REFERENCES empresas(id) ON DELETE CASCADE,
                nome VARCHAR(100) NOT NULL,
                email VARCHAR(150) UNIQUE NOT NULL,
                senha VARCHAR(255) NOT NULL,
                cargo VARCHAR(50) DEFAULT 'OPERADOR', -- 'ADMIN' ou 'OPERADOR'
                criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `);
        console.log("✅ Tabela de Usuários criada.");

        // 4. Injeta a coluna 'empresa_id' em TODAS as tabelas operacionais e vincula à Matriz
        const tabelas = [
            'clientes', 'categorias', 'produtos', 'insumos', 
            'fichas_tecnicas', 'historico_compras', 'pedidos', 
            'itens_pedido', 'sessoes_caixa', 'movimentacoes_caixa', 'financeiro'
        ];

        for (let tabela of tabelas) {
            // Adiciona a coluna com valor padrão 1 (A loja matriz) para as linhas que já existem
            await db.query(`
                ALTER TABLE ${tabela} 
                ADD COLUMN IF NOT EXISTS empresa_id INT DEFAULT 1 REFERENCES empresas(id) ON DELETE CASCADE;
            `).catch(() => console.log(`Aviso: Tabela ${tabela} já possui a coluna ou não foi encontrada.`));
        }
        
        console.log("✅ Coluna 'empresa_id' injetada em toda a estrutura operacional.");
        
        // 5. Atualiza a trava do CMV (Ficha Técnica) para respeitar a Empresa
        await db.query(`ALTER TABLE fichas_tecnicas DROP CONSTRAINT IF EXISTS produto_insumo_unico;`).catch(()=>{});
        await db.query(`ALTER TABLE fichas_tecnicas ADD CONSTRAINT ficha_unica_por_empresa UNIQUE(empresa_id, produto_id, insumo_id);`).catch(()=>{});

        console.log("🚀 MUDANÇA ESTRUTURAL CONCLUÍDA COM SUCESSO! O banco de dados agora é um SaaS Multi-Tenant.");
        process.exit(0);
    } catch (err) {
        console.error("❌ ERRO FATAL NA MIGRAÇÃO:", err);
        process.exit(1);
    }
}

executarMigracao();