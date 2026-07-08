const express = require('express');
const router = express.Router();
const db = require('./db');
const { verificarToken } = require('./auth'); // 🔒 Importa a catraca de segurança

// ============================================================================
// AUTO-CORREÇÃO DO BANCO: Garante que as colunas extras existam
// ============================================================================
db.query('ALTER TABLE clientes ADD COLUMN IF NOT EXISTS cpf VARCHAR(20)').catch(() => {});
db.query('ALTER TABLE clientes ADD COLUMN IF NOT EXISTS data_nascimento DATE').catch(() => {});

// APLICA A CATRACA: Daqui para baixo, ninguém passa sem o Token JWT válido
router.use(verificarToken);

// ============================================================================
// 1. LISTAR TODOS (Isolado por Filial)
// ============================================================================
router.get('/', async (req, res) => {
    const empresa_id = req.usuario.empresa_id; // Puxa a filial do crachá do usuário
    try {
        const result = await db.query('SELECT * FROM clientes WHERE empresa_id = $1 ORDER BY nome ASC', [empresa_id]);
        res.json(result.rows);
    } catch (err) { res.status(500).json({ erro: "Erro ao listar" }); }
});

// ============================================================================
// 2. BUSCA INTELIGENTE (AUTOCOMPLETE) - Isolado por Filial
// ============================================================================
router.get('/buscar', async (req, res) => {
    const empresa_id = req.usuario.empresa_id;
    const { termo } = req.query;
    try {
        // Os parênteses no WHERE garantem que ele busca o termo (nome ou telefone) DENTRO da empresa correta
        const query = `
            SELECT * FROM clientes 
            WHERE (nome ILIKE $1 OR telefone ILIKE $1) AND empresa_id = $2 
            ORDER BY nome ASC LIMIT 8
        `;
        const result = await db.query(query, [`%${termo}%`, empresa_id]);
        res.json(result.rows); // Agora devolve uma lista (array)
    } catch (err) {
        console.error(err);
        res.status(500).json({ erro: "Erro na busca" });
    }
});

// ============================================================================
// 3. CADASTRAR (Amarrado à Filial)
// ============================================================================
router.post('/', async (req, res) => {
    const empresa_id = req.usuario.empresa_id;
    const { nome, telefone, endereco, cpf, data_nascimento } = req.body;
    try {
        const result = await db.query(
            'INSERT INTO clientes (nome, telefone, endereco, cpf, data_nascimento, empresa_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *',
            [nome, telefone, endereco, cpf, data_nascimento || null, empresa_id]
        );
        res.status(201).json(result.rows[0]);
    } catch (err) { res.status(500).json({ erro: "Erro ao cadastrar" }); }
});

// ============================================================================
// 4. ATUALIZAR (Garante que só edita clientes da própria filial)
// ============================================================================
router.put('/:id', async (req, res) => {
    const empresa_id = req.usuario.empresa_id;
    const { id } = req.params;
    const { nome, telefone, endereco, cpf, data_nascimento } = req.body;
    try {
        const result = await db.query(
            'UPDATE clientes SET nome = $1, telefone = $2, endereco = $3, cpf = $4, data_nascimento = $5 WHERE id = $6 AND empresa_id = $7 RETURNING id',
            [nome, telefone, endereco, cpf, data_nascimento || null, id, empresa_id]
        );

        // Se não retornou ID, é porque o cliente não existe ou pertence a outro CNPJ
        if (result.rows.length === 0) {
            return res.status(404).json({ erro: "Cliente não encontrado nesta filial." });
        }

        res.json({ mensagem: "Cliente atualizado!" });
    } catch (err) { res.status(500).json({ erro: "Erro ao atualizar" }); }
});

module.exports = router;