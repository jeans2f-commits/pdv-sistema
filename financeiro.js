const express = require('express');
const router = express.Router();
const db = require('./db');

// AUTO-CORREÇÃO DO BANCO: Cria a tabela de gestão financeira automaticamente
db.query(`
    CREATE TABLE IF NOT EXISTS financeiro (
        id SERIAL PRIMARY KEY,
        tipo VARCHAR(20) NOT NULL, -- 'PAGAR' ou 'RECEBER'
        descricao VARCHAR(255) NOT NULL,
        valor NUMERIC(10,2) NOT NULL,
        data_vencimento DATE NOT NULL,
        status VARCHAR(20) DEFAULT 'PENDENTE', -- 'PENDENTE' ou 'PAGO'
        data_pagamento DATE,
        criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
`).catch(err => console.error("Erro ao criar tabela financeira:", err));

// 1. LISTAR LANÇAMENTOS (Ordenado pelo vencimento mais próximo)
router.get('/', async (req, res) => {
    try {
        const result = await db.query('SELECT * FROM financeiro ORDER BY data_vencimento ASC');
        res.json(result.rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ erro: "Erro ao listar finanças." });
    }
});

// 2. CRIAR NOVO LANÇAMENTO (Conta a Pagar ou Receber)
router.post('/', async (req, res) => {
    const { tipo, descricao, valor, data_vencimento } = req.body;
    try {
        const result = await db.query(
            'INSERT INTO financeiro (tipo, descricao, valor, data_vencimento) VALUES ($1, $2, $3, $4) RETURNING *',
            [tipo, descricao, valor, data_vencimento]
        );
        res.status(201).json(result.rows[0]);
    } catch (err) {
        console.error(err);
        res.status(500).json({ erro: "Erro ao registar conta." });
    }
});

// 3. DAR BAIXA NA CONTA (Mudar para PAGO ou voltar para PENDENTE)
router.put('/:id/status', async (req, res) => {
    const { id } = req.params;
    const { status } = req.body; // Recebe 'PAGO' ou 'PENDENTE'
    
    // Se for PAGO, regista a data de hoje. Se for PENDENTE, limpa a data.
    const dataPagamento = status === 'PAGO' ? new Date().toISOString().split('T')[0] : null;

    try {
        await db.query(
            'UPDATE financeiro SET status = $1, data_pagamento = $2 WHERE id = $3',
            [status, dataPagamento, id]
        );
        res.json({ mensagem: `Conta atualizada para ${status}!` });
    } catch (err) {
        console.error(err);
        res.status(500).json({ erro: "Erro ao atualizar status da conta." });
    }
});

// 4. EXCLUIR LANÇAMENTO (Caso tenha sido registado errado)
router.delete('/:id', async (req, res) => {
    const { id } = req.params;
    try {
        await db.query('DELETE FROM financeiro WHERE id = $1', [id]);
        res.json({ mensagem: "Conta excluída com sucesso." });
    } catch (err) {
        console.error(err);
        res.status(500).json({ erro: "Erro ao excluir conta." });
    }
});

module.exports = router;