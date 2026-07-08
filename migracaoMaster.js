const db = require('./db');
const bcrypt = require('bcryptjs');

async function executarMigracaoMaster() {
    try {
        console.log("Iniciando a criação da estrutura do Super Admin...");

        // 1. Adiciona os campos de cobrança e bloqueio na tabela de restaurantes
        await db.query(`
            ALTER TABLE empresas 
            ADD COLUMN IF NOT EXISTS plano VARCHAR(50) DEFAULT 'MENSAL_PADRAO',
            ADD COLUMN IF NOT EXISTS dia_vencimento INT DEFAULT 10,
            ADD COLUMN IF NOT EXISTS status_pagamento VARCHAR(20) DEFAULT 'ATIVO'; -- Pode ser 'ATIVO' ou 'BLOQUEADO'
        `);
        console.log("✅ Controle financeiro dos clientes adicionado.");

        // 2. O dono do software (Você) não tem um "restaurante", você é o dono de todos. 
        // Por isso, removemos a obrigatoriedade do Super Admin estar amarrado a um restaurante.
        await db.query(`ALTER TABLE usuarios ALTER COLUMN empresa_id DROP NOT NULL;`).catch(()=>{});

        // 3. Cria a sua conta mestra secreta
        const senhaCriptografada = await bcrypt.hash('master123', 10);
        await db.query(`
            INSERT INTO usuarios (nome, email, senha, cargo) 
            VALUES ('Dono do Sistema', 'master@meusaas.com', $1, 'SUPER_ADMIN')
            ON CONFLICT (email) DO NOTHING;
        `);
        
        console.log("✅ Conta de Super Admin gerada com sucesso!");
        console.log("➡️ E-mail: master@meusaas.com");
        console.log("➡️ Senha: master123");
        console.log("🚀 MUDANÇA MASTER CONCLUÍDA!");
        process.exit(0);
    } catch (err) {
        console.error("❌ ERRO NA MIGRAÇÃO:", err);
        process.exit(1);
    }
}

executarMigracaoMaster();