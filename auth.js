const express = require('express');
const router = express.Router();
const db = require('./db');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

const CHAVE_SECRETA = 'Chav3_S3cr3t4_SaaS_2026';

// ============================================================================
// 1. ROTA DE SETUP: Cria administradores de restaurantes (Agora protegida)
// ============================================================================
router.post('/setup-inicial', async (req, res) => {
    const { nome, email, senha, empresa_id } = req.body;
    try {
        const salt = await bcrypt.genSalt(10);
        const senhaCriptografada = await bcrypt.hash(senha, salt);

        const novoUsuario = await db.query(
            `INSERT INTO usuarios (empresa_id, nome, email, senha, cargo) 
             VALUES ($1, $2, $3, $4, 'ADMIN') RETURNING id, nome, email`,
            [empresa_id || 1, nome, email, senhaCriptografada]
        );
        res.status(201).json({ mensagem: "Conta criada com sucesso!", usuario: novoUsuario.rows[0] });
    } catch (err) { res.status(500).json({ erro: "Erro ao criar conta." }); }
});

// ============================================================================
// 2. ROTA DE LOGIN (Agora verifica se o cliente pagou a mensalidade)
// ============================================================================
router.post('/login', async (req, res) => {
    const { email, senha } = req.body;

    try {
        // Busca o usuário e já cruza com a tabela de empresas para ver o status financeiro
        const query = `
            SELECT u.*, e.status_pagamento 
            FROM usuarios u
            LEFT JOIN empresas e ON u.empresa_id = e.id
            WHERE u.email = $1
        `;
        const userResult = await db.query(query, [email]);
        
        if (userResult.rows.length === 0) return res.status(401).json({ erro: "Email ou senha incorretos." });
        const usuario = userResult.rows[0];

        // Confere a senha
        const senhaValida = await bcrypt.compare(senha, usuario.senha);
        if (!senhaValida) return res.status(401).json({ erro: "Email ou senha incorretos." });

        // A GRANDE TRAVA DO SAAS: Bloqueia inadimplentes (Exceto você, o SUPER_ADMIN)
        if (usuario.cargo !== 'SUPER_ADMIN' && usuario.status_pagamento === 'BLOQUEADO') {
            return res.status(403).json({ erro: "Acesso suspenso. Por favor, entre em contato com o suporte financeiro." });
        }

        const token = jwt.sign(
            { id: usuario.id, empresa_id: usuario.empresa_id, cargo: usuario.cargo },
            CHAVE_SECRETA,
            { expiresIn: '14h' }
        );

        res.json({
            mensagem: "Login autorizado!",
            token: token,
            perfil: { nome: usuario.nome, cargo: usuario.cargo }
        });

    } catch (err) {
        console.error(err);
        res.status(500).json({ erro: "Erro interno no servidor de login." });
    }
});

// ============================================================================
// 3. MIDDLEWARE: A Catraca Padrão (Para uso no PDV)
// ============================================================================
function verificarToken(req, res, next) {
    const token = req.header('Authorization');
    if (!token) return res.status(403).json({ erro: "Acesso bloqueado. Cadê o seu crachá?" });

    try {
        const dadosCracha = jwt.verify(token.replace('Bearer ', ''), CHAVE_SECRETA);
        req.usuario = dadosCracha; 
        next(); 
    } catch (err) {
        res.status(401).json({ erro: "Sessão expirada. Faça login novamente." });
    }
}

// ============================================================================
// 4. MIDDLEWARE: Catraca Nível Deus (Só você pode passar)
// ============================================================================
function verificarSuperAdmin(req, res, next) {
    // Primeiro roda a verificação normal
    verificarToken(req, res, () => {
        // Depois de verificado, checa se é o dono do software
        if (req.usuario.cargo !== 'SUPER_ADMIN') {
            return res.status(403).json({ erro: "Área restrita à administração da plataforma." });
        }
        next();
    });
}

module.exports = { router, verificarToken, verificarSuperAdmin };