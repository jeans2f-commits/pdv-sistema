const db = require('./db');

async function corrigirSequencias() {
    try {
        console.log("Sincronizando os contadores automáticos do banco...");
        
        // Atualiza o contador de empresas para pegar o maior ID que já existe e somar 1
        await db.query(`
            SELECT setval(pg_get_serial_sequence('empresas', 'id'), coalesce(max(id), 1), max(id) IS NOT null) FROM empresas;
        `);
        
        // Por precaução, já vamos arrumar o contador de usuários também para evitar o mesmo erro lá na frente
        await db.query(`
            SELECT setval(pg_get_serial_sequence('usuarios', 'id'), coalesce(max(id), 1), max(id) IS NOT null) FROM usuarios;
        `);

        console.log("✅ Contadores corrigidos com sucesso! Pode cadastrar novas empresas.");
        process.exit(0);
    } catch (err) {
        console.error("❌ Erro ao corrigir:", err);
        process.exit(1);
    }
}

corrigirSequencias();
