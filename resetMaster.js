const db = require('./db');
const bcrypt = require('bcryptjs');

async function resetarSenha() {
    try {
        console.log("Forçando a atualização da conta Master...");
        
        // Criptografa a nova senha
        const salt = await bcrypt.genSalt(10);
        const senhaCriptografada = await bcrypt.hash('master123', salt);

        // Primeiro, tenta atualizar a senha de quem já existe
        const result = await db.query(
            "UPDATE usuarios SET senha = $1, cargo = 'SUPER_ADMIN' WHERE email = 'master@meusaas.com'",
            [senhaCriptografada]
        );

        // Se não existir ninguém com esse e-mail, ele cria do zero
        if (result.rowCount === 0) {
            await db.query(
                "INSERT INTO usuarios (nome, email, senha, cargo) VALUES ('Dono do Sistema', 'master@meusaas.com', $1, 'SUPER_ADMIN')",
                [senhaCriptografada]
            );
        }

        console.log("✅ Sucesso! A conta Master está pronta para uso.");
        console.log("➡️ E-mail: master@meusaas.com");
        console.log("➡️ Senha: master123");
        process.exit(0);
    } catch (err) {
        console.error("❌ Erro:", err);
        process.exit(1);
    }
}

resetarSenha();