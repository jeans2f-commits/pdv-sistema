const express = require('express');
const router = express.Router();
const db = require('./db');
const bcrypt = require('bcryptjs'); // Precisamos disso para criptografar a senha do novo cliente
const { verificarSuperAdmin } = require('./auth');

router.use(verificarSuperAdmin);

// ============================================================================
// 1. LISTAR TODOS OS RESTAURANTES
// ============================================================================
router.get('/empresas', async (req, res) => {
    try {
        const query = `
            SELECT e.*, 
                   (SELECT COUNT(*) FROM usuarios WHERE empresa_id = e.id) as total_usuarios,
                   (SELECT COUNT(*) FROM pedidos WHERE empresa_id = e.id) as total_pedidos
            FROM empresas e
            ORDER BY e.criado_em DESC
        `;
        const result = await db.query(query);
        res.json(result.rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ erro: "Erro ao listar as empresas clientes." });
    }
});

// ============================================================================
// 2. CADASTRAR RESTAURANTE + GERAR USUÁRIO ADMIN (Sincronizado)
// ============================================================================
router.post('/empresas', async (req, res) => {
    const { nome_fantasia, cnpj, plano, dia_vencimento, admin_email, admin_senha } = req.body;
    
    if(!admin_email || !admin_senha) {
        return res.status(400).json({ erro: "É necessário informar o e-mail e senha do cliente." });
    }

    // A MÁGICA DA CORREÇÃO: Se o CNPJ vier em branco, transforma em "Nulo" (ignora a trava de duplicidade do banco)
    const cnpjTratado = cnpj && cnpj.trim() !== '' ? cnpj.trim() : null;

    const client = await db.connect();

    try {
        await client.query('BEGIN'); // Inicia a transação segura

        // 1. Cria a nova empresa com o CNPJ tratado
        const novaEmpresa = await client.query(
            `INSERT INTO empresas (nome_fantasia, cnpj, plano, dia_vencimento) 
             VALUES ($1, $2, $3, $4) RETURNING *`,
            [nome_fantasia, cnpjTratado, plano, dia_vencimento]
        );
        const empresaId = novaEmpresa.rows[0].id;

        // 2. Criptografa a senha que você escolheu para o cliente
        const salt = await bcrypt.genSalt(10);
        const senhaCriptografada = await bcrypt.hash(admin_senha, salt);

        // 3. Cria a conta de acesso para o dono daquela empresa
        await client.query(
            `INSERT INTO usuarios (nome, email, senha, cargo, empresa_id) 
             VALUES ('Administrador', $1, $2, 'ADMIN', $3)`,
            [admin_email, senhaCriptografada, empresaId]
        );

        await client.query('COMMIT'); // Salva tudo
        res.status(201).json({ mensagem: "Cliente cadastrado e acesso gerado com sucesso!" });

    } catch (err) {
        await client.query('ROLLBACK'); // Desfaz se der erro
        console.error("ERRO NO CADASTRO DE EMPRESA:", err);
        res.status(500).json({ erro: "Erro ao cadastrar. O CNPJ ou E-mail informados já estão em uso." });
    } finally {
        client.release();
    }
});

// ============================================================================
// 3. BLOQUEAR OU DESBLOQUEAR ACESSO
// ============================================================================
router.put('/empresas/:id/status', async (req, res) => {
    const { id } = req.params;
    const { status_pagamento } = req.body;
    try {
        await db.query(
            'UPDATE empresas SET status_pagamento = $1 WHERE id = $2',
            [status_pagamento, id]
        );
        res.json({ mensagem: `Status da empresa alterado para ${status_pagamento}!` });
    } catch (err) {
        console.error(err);
        res.status(500).json({ erro: "Erro ao alterar o status financeiro." });
    }
});
// ============================================================================
// 4. EDITAR DADOS E PLANO DO CLIENTE (UPGRADE/DOWNGRADE)
// ============================================================================
router.put('/empresas/:id', async (req, res) => {
    const { id } = req.params;
    const { nome_fantasia, cnpj, plano, dia_vencimento } = req.body;
    
    // Tratamento para CNPJ vazio (evitar conflito no banco)
    const cnpjTratado = cnpj && cnpj.trim() !== '' ? cnpj.trim() : null;

    try {
        await db.query(
            `UPDATE empresas 
             SET nome_fantasia = $1, cnpj = $2, plano = $3, dia_vencimento = $4 
             WHERE id = $5`,
            [nome_fantasia, cnpjTratado, plano, dia_vencimento, id]
        );
        res.json({ mensagem: "Dados da empresa atualizados com sucesso!" });
    } catch (err) {
        console.error("ERRO AO EDITAR EMPRESA:", err);
        res.status(500).json({ erro: "Erro ao atualizar. O CNPJ já pode estar em uso." });
    }
});
// ============================================================================
// 5. REDEFINIR SENHA DO ADMINISTRADOR DO RESTAURANTE
// ============================================================================
router.put('/empresas/:id/reset-senha', async (req, res) => {
    const { id } = req.params;
    const { nova_senha } = req.body;

    if (!nova_senha || nova_senha.length < 4) {
        return res.status(400).json({ erro: "A nova senha deve ter pelo menos 4 caracteres." });
    }

    try {
        const salt = await bcrypt.genSalt(10);
        const senhaCriptografada = await bcrypt.hash(nova_senha, salt);

        // Atualiza a senha de quem for 'ADMIN' dentro daquela empresa específica
        const result = await db.query(
            `UPDATE usuarios 
             SET senha = $1 
             WHERE empresa_id = $2 AND cargo = 'ADMIN' RETURNING id`,
            [senhaCriptografada, id]
        );

        if (result.rowCount === 0) {
            return res.status(404).json({ erro: "Nenhum administrador encontrado para esta empresa." });
        }

        res.json({ mensagem: "Senha redefinida com sucesso!" });
    } catch (err) {
        console.error("ERRO AO RESETAR SENHA:", err);
        res.status(500).json({ erro: "Erro ao redefinir a senha do cliente." });
    }
});
module.exports = router;